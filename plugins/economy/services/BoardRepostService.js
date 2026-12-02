/**
 * BoardRepostService.js
 * -----------------------------------------------------------------------
 * Fresh board reposts (Vishwa Bot v6.19).
 *
 * The user asked (2 Dec 2026, with screenshots): in #daily, #shop,
 * #leaderboard and #quest the BOARD ITSELF should be sent fresh every
 * 1–2 hours, so the channels never feel empty and the board never sits
 * scrolled-up and stale. The v6.17 plain-text reminders in #daily /
 * #quest stay as they are — this repost is IN ADDITION to them.
 *
 * One scheduler job (every 30 minutes, same sweep cadence as the
 * ReminderService) that, at most once per 2 hours per guild, reposts
 * all four boards: post a FRESH copy of the current board (same embed
 * + same buttons), pin it, then delete the previous board message(s)
 * so there is exactly one board per channel. The stored board message
 * ID is updated by the repost, so the existing hourly edit-in-place
 * refresh keeps working on the new message.
 *
 * Post-first ordering is deliberate (same reasoning as the services
 * below): if the send fails, the old board stays in place and the
 * repost simply retries on the next sweep; deleting first would risk
 * leaving the channel board-less.
 *
 * Two guards stop bursts and duplicates (same bug class as the
 * pre-v6.16 YouTube re-posts — the DB is wiped on every redeploy):
 *   1. Stored timestamp `guild_configs.board_repost_last_at` — the
 *      sweep reposts a guild at most once per 2 hours.
 *   2. Channel history — if a board with the exact title was posted
 *      in the last ~90 minutes, that board is already fresh and is
 *      skipped. History unreadable → skip that board this tick,
 *      never post blind.
 * A failed board (missing channel/permissions) logs a warning and
 * the other three still repost — never a crash, never a retry storm.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const database = require('../../../utils/database');
const { findChannelByName } = require('../../../utils/channelLock');

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // sweep every 30 minutes
const REPOST_INTERVAL_MS = 2 * 60 * 60 * 1000; // repost at most once per 2h
const FRESH_WINDOW_MS = 90 * 60 * 1000; // a board posted <90 min ago is fresh
const HISTORY_FETCH_LIMIT = 50; // max messages scanned per channel per check

class BoardRepostService {
  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /** Does the bot have permission to send embeds in this channel? */
  canSend(guild, channel) {
    try {
      const botMember = guild && guild.members ? guild.members.me : null;
      if (botMember && channel.permissionsFor) {
        const perms = channel.permissionsFor(botMember);
        if (perms && (!perms.has('SendMessages') || !perms.has('EmbedLinks'))) return false;
      }
    } catch (e) { /* fall through and try anyway */ }
    return true;
  }

  /**
   * Newest timestamp (ms) of a bot-authored message in the channel
   * whose first embed title EXACTLY equals `exactTitle`.
   * Returns -1 when no such message is found in the last
   * HISTORY_FETCH_LIMIT messages, null when the history could not be
   * read at all (caller must skip the tick, never post blind).
   * @param {import('discord.js').TextChannel} channel
   * @param {string} exactTitle
   * @returns {Promise<number|null>}
   */
  async newestBoardTimestamp(channel, exactTitle) {
    const client = this.getClient();
    const botId = client && client.user ? client.user.id : null;
    try {
      if (!channel || !channel.messages || typeof channel.messages.fetch !== 'function') return null;
      const fetched = await channel.messages.fetch({ limit: HISTORY_FETCH_LIMIT });
      const values = fetched && typeof fetched.values === 'function' ? [...fetched.values()] : (Array.isArray(fetched) ? fetched : []);
      let newest = -1;
      for (const msg of values) {
        if (!msg) continue;
        if (botId && msg.author && msg.author.id !== botId) continue;
        const emb = msg.embeds && msg.embeds[0];
        if (emb && emb.title && String(emb.title) === exactTitle) {
          const ts = msg.createdTimestamp || 0;
          if (ts > newest) newest = ts;
        }
      }
      return newest;
    } catch (err) {
      console.warn(`[BoardRepost] History check failed in "#${channel && channel.name}":`, err.message);
      return null;
    }
  }

  /**
   * Resolve the #daily (economy board) channel for a guild, mirroring
   * EconomyPanel.sendOrUpdatePanel's own resolution: stored panel
   * record → economy purchase-log channel → channel named 'daily'.
   */
  async resolveEconomyChannel(guild) {
    const db = this.getDb();
    let channelId = null;
    try {
      const panelRecord = db.persistentPanels.get(guild.id, 'economy');
      channelId = panelRecord ? panelRecord.channelId : null;
    } catch (e) { channelId = null; }
    if (!channelId) {
      try {
        const ecoSettings = db.economySettings.get(guild.id);
        if (ecoSettings && ecoSettings.purchaseLogChannelId) channelId = ecoSettings.purchaseLogChannelId;
      } catch (e) { /* fall through to by-name */ }
    }
    if (channelId) {
      const ch = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
      if (ch) return ch;
    }
    return findChannelByName(guild, 'daily');
  }

  /**
   * Resolve the #shop channel for a guild, mirroring
   * ShopPanel.sendOrUpdatePanel's own resolution: configured shop
   * channel → stored panel record → channel named 'shop'.
   */
  async resolveShopChannel(guild) {
    const db = this.getDb();
    let channelId = null;
    try {
      const conf = db.configs.get(guild.id);
      channelId = conf ? conf.shopChannel : null;
    } catch (e) { channelId = null; }
    if (!channelId) {
      try {
        const panelRecord = db.persistentPanels.get(guild.id, 'shop');
        channelId = panelRecord ? panelRecord.channelId : null;
      } catch (e) { channelId = null; }
    }
    if (channelId) {
      const ch = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
      if (ch) return ch;
    }
    return findChannelByName(guild, 'shop');
  }

  /**
   * One sweep over all guilds: repost the four boards at most once
   * per REPOST_INTERVAL_MS per guild. `now` is injectable for tests.
   * @param {import('discord.js').Client} client
   * @param {number} [now=Date.now()]
   * @returns {Promise<{reposted:number, skipped:number, failed:number}>}
   */
  async runBoardReposts(client, now = Date.now()) {
    const result = { reposted: 0, skipped: 0, failed: 0 };
    if (!client || !client.guilds) return result;
    const db = this.getDb();

    let leaderboardService = null;
    let shopPanel = null;
    let questPanel = null;
    let economyPanel = null;
    try { leaderboardService = require('./LeaderboardService'); } catch (e) { leaderboardService = null; }
    try { shopPanel = require('./ShopPanel'); } catch (e) { shopPanel = null; }
    try { questPanel = require('./QuestPanel'); } catch (e) { questPanel = null; }
    try { economyPanel = require('./EconomyPanel'); } catch (e) { economyPanel = null; }

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        let lastRepost = null;
        try {
          const config = db.configs.get(guildId);
          lastRepost = config ? config.boardRepostLastAt : null;
        } catch (e) { lastRepost = null; }
        if (lastRepost && now - lastRepost < REPOST_INTERVAL_MS) continue;

        const boards = [
          {
            key: 'economy',
            exactTitle: '🏦 Server Economy Board',
            resolve: () => this.resolveEconomyChannel(guild),
            repost: () => economyPanel && typeof economyPanel.repostBoard === 'function'
              ? economyPanel.repostBoard(guildId) : Promise.resolve(null),
          },
          {
            key: 'shop',
            exactTitle: '🛒 Server Shop Board',
            resolve: () => this.resolveShopChannel(guild),
            repost: () => shopPanel && typeof shopPanel.repostBoard === 'function'
              ? shopPanel.repostBoard(guildId) : Promise.resolve(null),
          },
          {
            key: 'leaderboard',
            exactTitle: `🏆 Leaderboard — ${guild.name || 'Server'}`,
            resolve: () => leaderboardService && typeof leaderboardService.resolveChannel === 'function'
              ? leaderboardService.resolveChannel(guild) : Promise.resolve(null),
            repost: () => leaderboardService && typeof leaderboardService.repostBoard === 'function'
              ? leaderboardService.repostBoard(client, guildId) : Promise.resolve(null),
          },
          {
            key: 'quest',
            exactTitle: '⚔️ Server Quest Board',
            resolve: () => questPanel && typeof questPanel.resolveQuestChannel === 'function'
              ? questPanel.resolveQuestChannel(guildId) : Promise.resolve(null),
            repost: () => questPanel && typeof questPanel.repostBoard === 'function'
              ? questPanel.repostBoard(guildId) : Promise.resolve(null),
          },
        ];

        let repostedAny = false;
        for (const board of boards) {
          try {
            const channel = await board.resolve();
            if (!channel) {
              console.warn(`[BoardRepost] No #${board.key} channel in guild ${guildId} — skipping ${board.key} repost.`);
              result.failed += 1;
              continue;
            }
            if (!this.canSend(guild, channel)) {
              console.warn(`[BoardRepost] Missing SendMessages/EmbedLinks in #${channel.name} (guild ${guildId}) — skipping ${board.key} repost.`);
              result.failed += 1;
              continue;
            }
            const lastTs = await this.newestBoardTimestamp(channel, board.exactTitle);
            if (lastTs === null) {
              console.log(`[BoardRepost] #${channel.name} history unreadable in guild ${guildId} — skipping ${board.key} repost this tick.`);
              result.skipped += 1;
              continue;
            }
            if (lastTs !== -1 && now - lastTs < FRESH_WINDOW_MS) {
              result.skipped += 1;
              continue;
            }
            const newMsg = await board.repost();
            if (newMsg) {
              repostedAny = true;
              result.reposted += 1;
            } else {
              result.failed += 1;
            }
          } catch (err) {
            console.error(`[BoardRepost] ${board.key} repost failed for guild ${guildId}:`, err.message);
            result.failed += 1;
          }
        }

        if (repostedAny) {
          try { db.configs.update(guildId, { boardRepostLastAt: now }); } catch (e) { /* best effort */ }
        }
      } catch (err) {
        console.error(`[BoardRepost] Board repost sweep failed for guild ${guildId}:`, err.message);
      }
    }
    return result;
  }

  /**
   * Start the board-repost worker. Runs once immediately on startup
   * (the two guards make a restart safe — an old board is reposted
   * once, a fresh board is left alone), then every CHECK_INTERVAL_MS.
   */
  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) return;

    this.runBoardReposts(client).catch((err) => {
      console.error('[BoardRepost] Initial board repost sweep failed:', err.message);
    });

    scheduler.schedule('board-repost-worker', CHECK_INTERVAL_MS, async () => {
      await this.runBoardReposts(client).catch((err) => {
        console.error('[BoardRepost] Scheduled board repost sweep failed:', err.message);
      });
    }, false);
  }
}

module.exports = new BoardRepostService();
module.exports.CHECK_INTERVAL_MS = CHECK_INTERVAL_MS;
module.exports.REPOST_INTERVAL_MS = REPOST_INTERVAL_MS;
module.exports.FRESH_WINDOW_MS = FRESH_WINDOW_MS;
module.exports.HISTORY_FETCH_LIMIT = HISTORY_FETCH_LIMIT;
