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
 *
 * v6.24 — "board stays at the bottom": the 2h sweep is not enough
 * when a channel is busy. Every shop purchase posts a confirmation,
 * every quest claim posts a message, and after a few of those the
 * board (with its Browse buttons) is buried — users have to scroll
 * up to find the shop/quest options. So, per board channel, this
 * service also counts bot-authored channel messages that arrive
 * AFTER the current board was posted; when the count reaches
 * BOARD_REPOST_MESSAGE_THRESHOLD (5), it reposts that channel's
 * board fresh via the SAME repostBoard path as the sweep, then
 * resets the counter. The board message itself is never counted
 * (stored message ID + exact embed title are both excluded), user
 * messages do not count, and ephemeral follow-ups never fire
 * messageCreate so they cannot count either. The 2h sweep resets
 * the counter whenever it reposts; counters are in-memory, so a
 * restart starts them at 0 (boot adopt/refresh resets them too).
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const database = require('../../../utils/database');
const { findChannelByName } = require('../../../utils/channelLock');

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // sweep every 30 minutes
const REPOST_INTERVAL_MS = 2 * 60 * 60 * 1000; // repost at most once per 2h
const FRESH_WINDOW_MS = 90 * 60 * 1000; // a board posted <90 min ago is fresh
const HISTORY_FETCH_LIMIT = 50; // max messages scanned per channel per check
// v6.24: repost a board after this many bot-authored messages arrive
// in its channel (the board itself excluded — see onMessage).
const BOARD_REPOST_MESSAGE_THRESHOLD = 5;

class BoardRepostService {
  constructor() {
    // v6.24: per-channel count of bot messages since the current board
    // was posted. Key: `${guildId}:${channelId}`. In-memory on purpose:
    // a restart (or a DB wipe) starts every counter at 0, which is
    // always safe — the board just waits for 5 fresh messages.
    this._boardMessageCounts = new Map();
    // v6.24: channels with a count-triggered repost currently running.
    // Same key format. Stops concurrent 5th messages double-reposting.
    this._repostingChannels = new Set();
  }

  /** v6.24: messages counted for a channel since its current board. */
  getMessageCount(guildId, channelId) {
    return this._boardMessageCounts.get(`${guildId}:${channelId}`) || 0;
  }

  /** v6.24: reset a channel's counter (fresh board just posted). */
  resetMessageCount(guildId, channelId) {
    this._boardMessageCounts.delete(`${guildId}:${channelId}`);
  }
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
   * v6.24: the stored message ID of a board, or null when unknown
   * (never posted, or the DB was wiped). Economy/shop/leaderboard
   * live in persistentPanels; the quest board lives in questSettings.
   * Used to exclude the board message itself from the v6.24 count.
   * @param {string} guildId
   * @param {'economy'|'shop'|'leaderboard'|'quest'} key
   * @returns {string|null}
   */
  storedBoardMessageId(guildId, key) {
    const db = this.getDb();
    try {
      if (key === 'quest') {
        const settings = db.questSettings ? db.questSettings.get(guildId) : null;
        return settings ? settings.questPanelMessageId || null : null;
      }
      const record = db.persistentPanels ? db.persistentPanels.get(guildId, key) : null;
      return record ? record.messageId || null : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * The four board definitions for a guild (v6.19, extracted v6.24
   * so the 30-min sweep and the message-count trigger share one
   * source of truth). Each entry: key, exact embed title, a resolver
   * returning the channel, and a repost() that posts a FRESH board
   * via that panel's own repostBoard (post-first, pin, dedupe).
   * @param {import('discord.js').Guild} guild
   * @param {import('discord.js').Client} client
   */
  getBoardDefinitions(guild, client) {
    let leaderboardService = null;
    let shopPanel = null;
    let questPanel = null;
    let economyPanel = null;
    try { leaderboardService = require('./LeaderboardService'); } catch (e) { leaderboardService = null; }
    try { shopPanel = require('./ShopPanel'); } catch (e) { shopPanel = null; }
    try { questPanel = require('./QuestPanel'); } catch (e) { questPanel = null; }
    try { economyPanel = require('./EconomyPanel'); } catch (e) { economyPanel = null; }

    const guildId = guild.id;
    return [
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
  }

  /**
   * v6.24: which board (if any) lives in this channel? Resolves all
   * four board channels for the guild and matches by channel ID —
   * never by name, so a renamed channel still counts. Returns null
   * for any channel that is not a board channel.
   * @param {import('discord.js').Guild} guild
   * @param {import('discord.js').TextChannel} channel
   * @param {import('discord.js').Client} client
   * @returns {Promise<{key:string, exactTitle:string, resolve:Function, repost:Function}|null>}
   */
  async resolveBoardForChannel(guild, channel, client) {
    const boards = this.getBoardDefinitions(guild, client);
    for (const board of boards) {
      let resolved = null;
      try {
        resolved = await board.resolve();
      } catch (e) {
        resolved = null;
      }
      if (resolved && resolved.id === channel.id) return board;
    }
    return null;
  }

  /**
   * v6.24 — "board stays at the bottom" (user, 2 Dec 2026 ~14:11 IST).
   * Called from the messageCreate flow for EVERY message. Only
   * bot-authored channel messages in a board channel count: user
   * messages do not, other bots do not, DMs/system messages do not,
   * and ephemeral follow-ups never fire messageCreate so they cannot
   * count. The board message itself is excluded twice (stored
   * message ID, and exact embed title) — without this the fresh
   * board the bot just posted would count towards the next repost.
   * At BOARD_REPOST_MESSAGE_THRESHOLD the board is reposted via the
   * same repostBoard path as the 2h sweep and the counter resets to
   * 0. The 5 intervening messages are NOT deleted — the repost only
   * replaces the old board, so they stay visible above the fresh one.
   * A failed repost also resets the counter (no retry storm — the
   * 2h sweep retries, and the next 5 messages trigger again).
   * @param {import('discord.js').Message} message
   * @param {import('discord.js').Client} client
   */
  async onMessage(message, client) {
    try {
      if (!message || !message.guild || !message.channel) return;
      if (message.system) return;

      const botId = (client && client.user && client.user.id)
        || (this.getClient() && this.getClient().user && this.getClient().user.id);
      if (!botId || !message.author || message.author.id !== botId) return;

      const guild = message.guild;
      const channel = message.channel;
      const board = await this.resolveBoardForChannel(guild, channel, client);
      if (!board) return;

      // Never count the board message itself (both checks — the
      // stored ID can lag a wipe, the title cannot).
      const storedId = this.storedBoardMessageId(guild.id, board.key);
      if (storedId && message.id === storedId) return;
      const firstEmbed = message.embeds && message.embeds[0];
      if (firstEmbed && firstEmbed.title && String(firstEmbed.title) === board.exactTitle) return;

      // Count + threshold check + in-flight set happen synchronously
      // (no await between them), so concurrent messages cannot
      // double-trigger: the first one to hit the threshold resets the
      // counter and claims the repost before any other resumes.
      const key = `${guild.id}:${channel.id}`;
      const count = (this._boardMessageCounts.get(key) || 0) + 1;
      if (count < BOARD_REPOST_MESSAGE_THRESHOLD) {
        this._boardMessageCounts.set(key, count);
        return;
      }
      this._boardMessageCounts.set(key, 0);
      if (this._repostingChannels.has(key)) return;
      this._repostingChannels.add(key);
      try {
        const newMsg = await board.repost();
        if (newMsg) {
          console.log(`[BoardRepost] Reposted #${channel.name} board after ${BOARD_REPOST_MESSAGE_THRESHOLD} bot messages (guild ${guild.id}).`);
        } else {
          console.warn(`[BoardRepost] Message-count repost returned nothing in #${channel.name} (guild ${guild.id}) — counter reset, the next ${BOARD_REPOST_MESSAGE_THRESHOLD} bot messages will try again.`);
        }
      } catch (err) {
        console.error(`[BoardRepost] Message-count repost failed in #${channel.name} (guild ${guild.id}):`, err.message);
      } finally {
        this._repostingChannels.delete(key);
      }
    } catch (err) {
      console.error('[BoardRepost] onMessage error:', err.message);
    }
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

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        let lastRepost = null;
        try {
          const config = db.configs.get(guildId);
          lastRepost = config ? config.boardRepostLastAt : null;
        } catch (e) { lastRepost = null; }
        if (lastRepost && now - lastRepost < REPOST_INTERVAL_MS) continue;

        const boards = this.getBoardDefinitions(guild, client);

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
              // v6.24: a fresh board just posted — the message count
              // since it starts over at 0.
              this.resetMessageCount(guildId, channel.id);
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
module.exports.BOARD_REPOST_MESSAGE_THRESHOLD = BOARD_REPOST_MESSAGE_THRESHOLD;
