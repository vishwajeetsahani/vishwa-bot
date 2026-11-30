/**
 * QuestEngine.js
 * -----------------------------------------------------------------------
 * Event-Driven Quest Engine & Voice Activity Tracker (Vishwa Bot v2.0)
 *
 * Listens for bot events (chat messages, voice activity, XP earnings,
 * shop purchases, coin spending) and automatically updates user quest
 * progress. Extensible via pluggable objective handlers.
 * -----------------------------------------------------------------------
 */

const eventBus = require('../../../utils/eventBus');
const container = require('../../../utils/container');

class QuestEngine {
  constructor() {
    this.voiceSessions = new Map(); // Key: `${guildId}:${userId}`, Value: timestamp (ms)
    this.initialized = false;
    this.sweepInterval = null;
  }

  getQuestService() {
    return container.has('questService')
      ? container.resolve('questService')
      : require('./QuestService');
  }

  /**
   * Initializes event subscriptions and periodic timers.
   */
  init(client) {
    if (this.initialized) return;
    this.client = client;
    this.initialized = true;

    console.log('[QuestEngine] Initializing event listeners & voice activity tracker...');

    // 1. Subscribe to EventBus events
    // earn_xp is tracked from xpGained (published by EconomyService.awardXp
    // for every XP gain). Do NOT also track it from userLevelUp: that
    // payload has no xp amount, so it used to count +1 per level-up.
    eventBus.subscribe('xpGained', ({ guildId, userId, amount }) => {
      this.handleEvent(guildId, userId, 'earn_xp', amount || 1);
    });

    eventBus.subscribe('shopPurchase', ({ guildId, userId, cost }) => {
      this.handleEvent(guildId, userId, 'buy_item', 1);
      if (cost && cost > 0) {
        this.handleEvent(guildId, userId, 'spend_coins', cost);
      }
    });

    eventBus.subscribe('tradeComplete', ({ guildId, senderId, amount }) => {
      if (amount && amount > 0) {
        this.handleEvent(guildId, senderId, 'spend_coins', amount);
      }
    });

    eventBus.subscribe('economyLog', ({ guildId, type, userId, amount }) => {
      if (type === 'xp_added' && amount > 0) {
        this.handleEvent(guildId, userId, 'earn_xp', amount);
      } else if (type === 'coins_removed' && amount > 0) {
        this.handleEvent(guildId, userId, 'spend_coins', amount);
      } else if (type === 'daily_reward') {
        // v4: "Daily Bounty" quest (custom / claim_daily).
        this.handleEvent(guildId, userId, 'custom', 1, 'claim_daily');
      }
    });

    // v4: "Level Up!" quest (custom / level_up). userLevelUp carries
    // guildId + userId (no xp amount needed here — it is 1 level-up).
    eventBus.subscribe('userLevelUp', ({ guildId, userId }) => {
      this.handleEvent(guildId, userId, 'custom', 1, 'level_up');
    });

    // v4: "Shop Window" quest (custom / open_shop). Published by the
    // Shop Panel, Economy Panel and /marketplace when a user opens the shop.
    eventBus.subscribe('shopOpened', ({ guildId, userId }) => {
      this.handleEvent(guildId, userId, 'custom', 1, 'open_shop');
    });

    // 2. Register Discord Client events if client is provided
    if (client) {
      client.on('messageCreate', (message) => {
        if (!message.guild || message.author.bot || message.system) return;
        this.handleEvent(message.guild.id, message.author.id, 'message_count', 1);
      });

      // v4: "Social React" quest (custom / react_message). One count per
      // user per message (deduped in the DB) so re-reacting the same
      // message cannot farm it. Needs the GuildMessageReactions intent
      // + Reaction partial (see index.js).
      client.on('messageReactionAdd', (reaction, user) => {
        this.handleReactionAdd(reaction, user).catch(err =>
          console.error('[QuestEngine] Reaction tracking error:', err.message));
      });

      client.on('voiceStateUpdate', (oldState, newState) => {
        this.handleVoiceStateUpdate(oldState, newState);
      });

      // v4: restore in-progress voice sessions after a restart, so
      // minutes are not lost. Registered here (before login) so it
      // fires on the first ready.
      client.once('ready', () => {
        this.restoreVoiceSessions(client).catch(err =>
          console.error('[QuestEngine] Voice restore error:', err.message));
      });
    }

    // 3. Start 60-second periodic voice minute flush timer
    this.sweepInterval = setInterval(() => this.flushVoiceMinutes(), 60 * 1000);
    this.sweepInterval.unref();

    console.log('[QuestEngine] Quest Engine initialized successfully.');
  }

  /**
   * Generic Handler to trigger progress update for an objective type.
   * @param {string|null} customType — only used for objectiveType 'custom'.
   */
  async handleEvent(guildId, userId, objectiveType, amount = 1, customType = null) {
    try {
      if (!guildId || !userId || !objectiveType) return;
      const questService = this.getQuestService();
      await questService.trackProgress(guildId, userId, objectiveType, amount, customType);
    } catch (err) {
      console.error(`[QuestEngine] Error processing objective "${objectiveType}" for user ${userId}:`, err.message);
    }
  }

  /**
   * v4: reaction tracking for the "Social React" quest.
   * Counts a reaction only the first time a user reacts to a message.
   */
  async handleReactionAdd(reaction, user) {
    try {
      if (!reaction || !user || user.bot) return;
      if (reaction.partial) {
        try { await reaction.fetch(); } catch (e) { return; }
      }
      const message = reaction.message;
      if (!message || !message.guildId || !message.id) return;
      if (message.partial) {
        try { await message.fetch(); } catch (e) { return; }
      }
      const db = container.has('db') ? container.resolve('db') : require('../../../utils/database');
      if (!db.questReactions) return;
      const isNew = db.questReactions.record(message.guildId, user.id, message.id);
      if (isNew) {
        await this.handleEvent(message.guildId, user.id, 'custom', 1, 'react_message');
      }
    } catch (err) {
      console.error('[QuestEngine] Reaction tracking error:', err.message);
    }
  }

  /**
   * v4: restore voice sessions persisted in the DB across a restart.
   * Only sessions where the member is STILL in a voice channel are
   * restored; anyone who left while the bot was down is dropped (their
   * unflushed minutes were < 1 min — the flush runs every 60s — and the
   * downtime minutes were never observed, so they cannot be credited).
   * Stale rows older than 24h are clamped to now.
   */
  async restoreVoiceSessions(client) {
    try {
      const db = container.has('db') ? container.resolve('db') : require('../../../utils/database');
      if (!db.voiceSessions) return;
      const rows = db.voiceSessions.getAll();
      if (!rows || rows.length === 0) return;
      const now = Date.now();
      let restored = 0;
      for (const row of rows) {
        const guild = client.guilds?.cache?.get(row.guildId);
        if (!guild) { db.voiceSessions.remove(row.guildId, row.userId); continue; }
        let member = guild.members?.cache?.get(row.userId);
        if (!member) {
          try { member = await guild.members.fetch(row.userId); } catch (e) { member = null; }
        }
        const channelId = member?.voice?.channelId;
        if (!channelId) { db.voiceSessions.remove(row.guildId, row.userId); continue; }
        const startedAt = row.startedAt < now - 24 * 60 * 60 * 1000 ? now : row.startedAt;
        this.voiceSessions.set(`${row.guildId}:${row.userId}`, startedAt);
        db.voiceSessions.save(row.guildId, row.userId, startedAt);
        restored++;
      }
      if (restored > 0) console.log(`[QuestEngine] Restored ${restored} voice session(s) after restart.`);
    } catch (err) {
      console.error('[QuestEngine] Voice restore error:', err.message);
    }
  }

  /**
   * Handles Voice State updates for voice minutes tracking.
   */
  handleVoiceStateUpdate(oldState, newState) {
    try {
      const guildId = newState.guild.id || oldState.guild.id;
      const userId = newState.id || oldState.id;
      if (!guildId || !userId) return;

      const member = newState.member || oldState.member;
      if (member && member.user.bot) return;

      const key = `${guildId}:${userId}`;
      const now = Date.now();

      const joinedVoice = !oldState.channelId && newState.channelId;
      const leftVoice = oldState.channelId && !newState.channelId;
      const switchedVoice = oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId;

      if (joinedVoice) {
        // User joined a voice channel
        this.voiceSessions.set(key, now);
        // v4: persist so a restart does not lose the session.
        try {
          const db = container.has('db') ? container.resolve('db') : require('../../../utils/database');
          if (db.voiceSessions) db.voiceSessions.save(guildId, userId, now);
        } catch (e) { /* in-memory session still works */ }
      } else if (leftVoice || switchedVoice) {
        // User left or switched voice channel -> calculate elapsed minutes
        const startTime = this.voiceSessions.get(key);
        if (startTime) {
          const elapsedMs = now - startTime;
          const minutes = Math.floor(elapsedMs / (60 * 1000));
          if (minutes >= 1) {
            this.handleEvent(guildId, userId, 'voice_minutes', minutes);
          }
        }

        if (leftVoice) {
          this.voiceSessions.delete(key);
          try {
            const db = container.has('db') ? container.resolve('db') : require('../../../utils/database');
            if (db.voiceSessions) db.voiceSessions.remove(guildId, userId);
          } catch (e) { /* already gone from memory */ }
        } else if (switchedVoice) {
          this.voiceSessions.set(key, now);
          try {
            const db = container.has('db') ? container.resolve('db') : require('../../../utils/database');
            if (db.voiceSessions) db.voiceSessions.save(guildId, userId, now);
          } catch (e) { /* in-memory session still works */ }
        }
      }
    } catch (err) {
      console.error('[QuestEngine] VoiceStateUpdate processing error:', err.message);
    }
  }

  /**
   * Periodically flushes active voice sessions to award voice minutes incrementally.
   */
  flushVoiceMinutes() {
    const now = Date.now();
    for (const [key, startTime] of this.voiceSessions.entries()) {
      const elapsedMs = now - startTime;
      const minutes = Math.floor(elapsedMs / (60 * 1000));
      if (minutes >= 1) {
        const [guildId, userId] = key.split(':');
        this.handleEvent(guildId, userId, 'voice_minutes', minutes);
        // Reset timestamp for the remaining fractional time
        const remainderMs = elapsedMs % (60 * 1000);
        const newStart = now - remainderMs;
        this.voiceSessions.set(key, newStart);
        // v4: persist the new start so a restart resumes from here.
        try {
          const db = container.has('db') ? container.resolve('db') : require('../../../utils/database');
          if (db.voiceSessions) db.voiceSessions.save(guildId, userId, newStart);
        } catch (e) { /* in-memory session still works */ }
      }
    }
  }

  /**
   * Shuts down periodic sweep timers.
   */
  shutdown() {
    if (this.sweepInterval) {
      clearInterval(this.sweepInterval);
      this.sweepInterval = null;
    }
    this.voiceSessions.clear();
  }
}

module.exports = new QuestEngine();
