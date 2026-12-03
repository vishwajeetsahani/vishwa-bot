/**
 * BoardRepostService.js
 * -----------------------------------------------------------------------
 * Board reposts (Vishwa Bot v6.19, reworked v6.27).
 *
 * v6.19 (2 Dec 2026): the user asked for the boards in #daily, #shop,
 * #leaderboard and #quest to be sent fresh every 1–2 hours so the
 * channels never feel empty. A 30-min sweep reposted all four boards
 * at most once per 2 hours (post fresh copy, pin it, delete the old
 * one) — and every repost left a "pinned a message" system notice.
 *
 * v6.27 (2 Dec 2026): the user came back — "why the bot always
 * sending message and pinning the message? ... many of the things
 * are pinned" across all the chats. The 2h timed repost was the
 * spam: 4 boards x 12 reposts a day = 48 fresh board messages +
 * 48 pin notices a day, and the v6.24 counter counted the bot's own
 * reminders and reposts, so its own traffic triggered even more
 * reposts. So the TIMED repost is REMOVED entirely: no sweep, no
 * timer, no timed pinning. What stays:
 *   - The hourly SILENT edit-in-place refresh (EconomyPanel,
 *     ShopPanel, LeaderboardService, QuestPanel via quest activity)
 *     keeps every board's numbers fresh without posting anything.
 *   - The v6.24 activity counter: when 5 REAL activity messages
 *     (purchases, claims, quest announcements, leaderboard posts)
 *     bury a board, it is reposted fresh at the bottom and pinned
 *     exactly once — so there is still exactly one pinned board
 *     per channel, but only when real activity earned it.
 *   - The counter counts ONLY real activity now. Excluded: the
 *     bot's own daily reminder (every 2h — the main self-feeding
 *     source), the board message itself, board reposts, and pin /
 *     system notices. The counter can no longer feed on the bot's
 *     own timer traffic.
 *
 * v6.29 (3 Dec 2026): the counter is now PERSISTENT (table
 * board_message_counts). The v6.24 counter lived in a Map, so every
 * restart/deploy reset every channel to 0 — with ~1 counted message
 * per 2h in a quiet server it almost never reached 5, so the board
 * never reposted even after 10+ messages (verified live 3 Dec 2026
 * in #quest: 9 nudges + 1 reset announcement, no repost, no pin).
 * Counts now survive restarts; the row is deleted when the board
 * reposts. The counter also logs each counted message (N/5) so a
 * future non-repost is diagnosable from the console instead of
 * silent.
 *
 * Post-first ordering is deliberate: if the send fails, the old
 * board stays in place and the counter simply retries on the next
 * 5 activity messages; deleting first would risk leaving the
 * channel board-less.
 *
 * Counters are in-memory (Map, key `guildId:channelId`) — a
 * restart starts them at 0, which is always safe. A per-channel
 * in-flight Set stops concurrent 5th messages double-reposting:
 * count + threshold check + in-flight claim happen synchronously
 * with no await between them. A failed repost also resets the
 * counter and only logs — no retry storm.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const database = require('../../../utils/database');
const { findChannelByName } = require('../../../utils/channelLock');

// v6.27: repost a board after this many REAL activity messages
// arrive in its channel (the board itself, the daily reminder and
// board reposts excluded — see onMessage).
const BOARD_REPOST_MESSAGE_THRESHOLD = 5;

class BoardRepostService {
  constructor() {
    // v6.29: the per-channel count is PERSISTENT (board_message_counts
    // table) — the v6.24 in-memory Map reset to 0 on every restart, so
    // the threshold of 5 was almost never reached in a quiet server.
    // The Map below is only a fallback when the DB repo is unavailable
    // (e.g. an older DB without the table) — the DB is the source of
    // truth whenever it answers.
    this._boardMessageCounts = new Map();
    // v6.24: channels with a count-triggered repost currently running.
    // Same key format. Stops concurrent 5th messages double-reposting.
    this._repostingChannels = new Set();
  }

  /** v6.29: messages counted for a channel since its current board (DB-backed). */
  getMessageCount(guildId, channelId) {
    try {
      const db = this.getDb();
      if (db && db.boardMessageCounts && typeof db.boardMessageCounts.get === 'function') {
        return db.boardMessageCounts.get(guildId, channelId) || 0;
      }
    } catch (e) { /* fall through to the in-memory Map */ }
    return this._boardMessageCounts.get(`${guildId}:${channelId}`) || 0;
  }

  /** v6.29: persist a channel's count (DB first, Map as fallback). */
  setMessageCount(guildId, channelId, count) {
    this._boardMessageCounts.set(`${guildId}:${channelId}`, count);
    try {
      const db = this.getDb();
      if (db && db.boardMessageCounts && typeof db.boardMessageCounts.set === 'function') {
        db.boardMessageCounts.set(guildId, channelId, count);
      }
    } catch (e) { /* Map above already holds the count */ }
  }

  /** v6.24: reset a channel's counter (fresh board just posted). */
  resetMessageCount(guildId, channelId) {
    this._boardMessageCounts.delete(`${guildId}:${channelId}`);
    try {
      const db = this.getDb();
      if (db && db.boardMessageCounts && typeof db.boardMessageCounts.reset === 'function') {
        db.boardMessageCounts.reset(guildId, channelId);
      }
    } catch (e) { /* Map above already cleared */ }
  }
  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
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
   * so the sweep and the message-count trigger shared one source of
   * truth; v6.27 — the sweep is gone, only the activity counter
   * uses these now). Each entry: key, exact embed title, a resolver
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
   * v6.24 — "board stays at the bottom" (user, 2 Dec 2026 ~14:11 IST),
   * reworked v6.27 — activity-only counting (user, 2 Dec 2026
   * ~18:58 IST: the bot was always sending + pinning).
   * Called from the messageCreate flow for EVERY message. Only
   * REAL ACTIVITY counts: a bot-authored channel message in a board
   * channel that is a purchase, a claim, a quest announcement or a
   * leaderboard post. The board message itself is excluded twice
   * (stored message ID, and exact embed title) — without this the
   * fresh board the bot just posted would count towards the next
   * repost. The bot's own daily reminder is excluded (it fires
   * every 2h and was the main self-feeding source: reminders
   * counted towards 5, which reposted boards, which posted pin
   * notices, which...). Pin / system notices never reach here
   * (`message.system` returns early) and ephemeral follow-ups
   * never fire messageCreate so they cannot count either. User
   * messages do not count, other bots do not count.
   * At BOARD_REPOST_MESSAGE_THRESHOLD the board is reposted via
   * its panel's repostBoard path (post fresh copy, pin it once,
   * delete the old board, update the stored ID) and the counter
   * resets to 0. The 5 intervening messages are NOT deleted — the
   * repost only replaces the old board, so they stay visible above
   * the fresh one. A failed repost also resets the counter (no
   * retry storm — the next 5 activity messages trigger again).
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

      // v6.27: never count the bot's own daily reminder. It fires
      // every 2h in #daily and was counting towards the threshold,
      // so the bot reposted boards because of its own timer traffic.
      // Single source of truth is ReminderService.DAILY_REMINDER_MARKER
      // (lazy require — same defensive pattern as the panel requires
      // below); the literal fallback keeps the exclusion working even
      // if that module ever fails to load.
      let reminderMarker = 'Daily rewards are ready';
      try {
        const reminderService = require('./ReminderService');
        if (reminderService && reminderService.DAILY_REMINDER_MARKER) {
          reminderMarker = reminderService.DAILY_REMINDER_MARKER;
        }
      } catch (e) { /* fall back to the literal marker above */ }
      const content = typeof message.content === 'string' ? message.content : '';
      if (reminderMarker && content.includes(reminderMarker)) return;

      // Count + threshold check + in-flight set happen synchronously
      // (no await between them), so concurrent messages cannot
      // double-trigger: the first one to hit the threshold resets the
      // counter and claims the repost before any other resumes.
      // v6.29: the count is persisted (DB) so a restart no longer
      // strands it, and every counted message is logged (N/5) so a
      // future non-repost is visible in the console instead of silent.
      const key = `${guild.id}:${channel.id}`;
      const count = this.getMessageCount(guild.id, channel.id) + 1;
      console.log(`[BoardRepost] Counted ${count}/${BOARD_REPOST_MESSAGE_THRESHOLD} in #${channel.name} (guild ${guild.id}).`);
      if (count < BOARD_REPOST_MESSAGE_THRESHOLD) {
        this.setMessageCount(guild.id, channel.id, count);
        return;
      }
      this.resetMessageCount(guild.id, channel.id);
      if (this._repostingChannels.has(key)) return;
      this._repostingChannels.add(key);
      try {
        const newMsg = await board.repost();
        if (newMsg) {
          console.log(`[BoardRepost] Reposted #${channel.name} board after ${BOARD_REPOST_MESSAGE_THRESHOLD} activity messages (guild ${guild.id}).`);
        } else {
          console.warn(`[BoardRepost] Message-count repost returned nothing in #${channel.name} (guild ${guild.id}) — counter reset, the next ${BOARD_REPOST_MESSAGE_THRESHOLD} activity messages will try again.`);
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

}

module.exports = new BoardRepostService();
module.exports.BOARD_REPOST_MESSAGE_THRESHOLD = BOARD_REPOST_MESSAGE_THRESHOLD;
