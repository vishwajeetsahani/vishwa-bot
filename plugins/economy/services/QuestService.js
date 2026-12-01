/**
 * QuestService.js
 * -----------------------------------------------------------------------
 * Core Quest Manager Service & Extensible Objective Handler Engine
 *
 * Implements:
 *   - Search, Filter, Sort, Pagination for Quests
 *   - Quest CRUD operations & Duplicate / Toggle
 *   - User progress tracking and completion checking
 *   - Multi-reward delivery (Coins, XP, Inventory Item, Role, Badge, Title)
 *   - Pluggable objective handler system (register custom handlers for YouTube, Twitch, etc.)
 * -----------------------------------------------------------------------
 */

const database = require('../../../utils/database');
const container = require('../../../utils/container');
const currencyService = require('../../../utils/currencyService');
const eventBus = require('../../../utils/eventBus');

class QuestService {
  constructor() {
    this.objectiveHandlers = new Map();
    this._registerDefaultObjectiveHandlers();
    // In-memory claim locks, keyed `${guildId}:${userId}:${questId}`.
    // Abuse fix (v6.1): claimQuest used to check `claimed`, then AWAIT
    // deliverQuestRewards, then save claimed=true. Two concurrent claims
    // (double-clicking the claim button, or two claim calls at once) both
    // passed the check before either saved, and the quest paid out once
    // per call — 10 concurrent claims paid 10x. The lock is checked
    // synchronously at entry (before the first await), so a second claim
    // for the same quest is rejected while the first is still in flight.
    // The lock is per-process; a bot restart clears it, and the DB
    // `claimed` flag is still the durable guard for sequential claims.
    this._claimLocks = new Set();
  }

  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  /**
   * Register a custom objective handler dynamically.
   * Enables future quest types (YouTube, Twitch, Website, Social Media) without modifying core code.
   * @param {string} objectiveType 
   * @param {Function} handlerFn (guildId, userId, quest, progressData, amount) => { progress, completed }
   */
  registerObjectiveHandler(objectiveType, handlerFn) {
    this.objectiveHandlers.set(objectiveType, handlerFn);
    console.log(`[QuestService] Registered objective handler for: "${objectiveType}"`);
  }

  _registerDefaultObjectiveHandlers() {
    const defaultIncrementHandler = (guildId, userId, quest, currentProgress, amount = 1) => {
      const target = quest.targetValue || 1;
      const newProgress = Math.min(target, currentProgress + amount);
      const completed = newProgress >= target;
      return { progress: newProgress, completed };
    };

    const types = [
      'message_count', 'voice_minutes', 'earn_xp', 'spend_coins',
      'buy_item', 'invite_members', 'manual', 'custom'
    ];

    for (const t of types) {
      this.registerObjectiveHandler(t, defaultIncrementHandler);
    }
  }

  /**
   * List Quests with Search, Filtering, Sorting, and Pagination
   */
  listQuests(guildId, options = {}) {
    const db = this.getDb();
    let quests = db.quests.getAll(guildId);

    const {
      search = '',
      category = 'all',
      questType = 'all',
      objectiveType = 'all',
      enabled = 'all',
      sortBy = 'createdAt',
      sortOrder = 'desc',
      page = 1,
      limit = 10
    } = options;

    // 1. Search Filter
    if (search.trim()) {
      const query = search.toLowerCase().trim();
      quests = quests.filter(q =>
        q.name.toLowerCase().includes(query) ||
        (q.description && q.description.toLowerCase().includes(query)) ||
        q.category.toLowerCase().includes(query)
      );
    }

    // 2. Category Filter
    if (category && category !== 'all') {
      quests = quests.filter(q => q.category.toLowerCase() === category.toLowerCase());
    }

    // 3. Quest Type Filter
    if (questType && questType !== 'all') {
      quests = quests.filter(q => q.questType.toLowerCase() === questType.toLowerCase());
    }

    // 4. Objective Type Filter
    if (objectiveType && objectiveType !== 'all') {
      quests = quests.filter(q => q.objectiveType.toLowerCase() === objectiveType.toLowerCase());
    }

    // 5. Enabled/Disabled Status Filter
    if (enabled !== 'all') {
      const isEnabled = enabled === 'true' || enabled === true;
      quests = quests.filter(q => q.enabled === isEnabled);
    }

    // 6. Sorting
    quests.sort((a, b) => {
      let valA = a[sortBy];
      let valB = b[sortBy];

      if (sortBy === 'name') {
        valA = a.name.toLowerCase();
        valB = b.name.toLowerCase();
      } else if (sortBy === 'targetValue') {
        valA = a.targetValue;
        valB = b.targetValue;
      } else if (sortBy === 'createdAt') {
        valA = new Date(a.createdAt).getTime();
        valB = new Date(b.createdAt).getTime();
      }

      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    // 7. Pagination
    const totalCount = quests.length;
    const totalPages = Math.ceil(totalCount / limit) || 1;
    const currentPage = Math.max(1, Math.min(page, totalPages));
    const startIndex = (currentPage - 1) * limit;
    const paginatedQuests = quests.slice(startIndex, startIndex + limit);

    return {
      quests: paginatedQuests,
      pagination: {
        totalCount,
        totalPages,
        currentPage,
        limit
      }
    };
  }

  getQuest(guildId, questId) {
    const db = this.getDb();
    const quest = db.quests.get(questId);
    if (!quest || quest.guildId !== guildId) return null;
    return quest;
  }

  createQuest(guildId, questData) {
    const db = this.getDb();
    return db.quests.add(guildId, questData);
  }

  updateQuest(guildId, questId, updates) {
    const db = this.getDb();
    return db.quests.update(guildId, questId, updates);
  }

  deleteQuest(guildId, questId) {
    const db = this.getDb();
    return db.quests.delete(guildId, questId);
  }

  duplicateQuest(guildId, questId) {
    const db = this.getDb();
    return db.quests.duplicate(guildId, questId);
  }

  toggleQuest(guildId, questId, enabled) {
    const db = this.getDb();
    return db.quests.toggle(guildId, questId, enabled);
  }

  /**
   * Get User Quests with Live Progress and Completion Status
   */
  getUserQuests(guildId, userId) {
    const db = this.getDb();
    const allQuests = db.quests.getAll(guildId).filter(q => q.enabled);
    const userProgressList = db.userQuests.getUserProgress(guildId, userId);
    const progressMap = new Map(userProgressList.map(p => [p.questId, p]));

    return allQuests.map(q => {
      const p = progressMap.get(q.id) || {
        currentProgress: 0,
        completed: false,
        completionCount: 0,
        lastCompletedAt: null,
        claimed: false,
        claimedAt: null
      };

      return {
        ...q,
        userProgress: p
      };
    });
  }

  /**
   * Track Progress Pipeline & Trigger Quest Completion + Multi-Reward Delivery
   * @param {string|null} customType — for objectiveType 'custom' only:
   *   which custom quest this event is for ('open_shop', 'claim_daily',
   *   'level_up', 'react_message', 'complete_daily', 'complete_weekly').
   *   Quests with no customType (legacy, pre-v4) match any custom event.
   */
  async trackProgress(guildId, userId, objectiveType, amount = 1, customType = null) {
    const db = this.getDb();
    const activeQuests = db.quests.getAll(guildId).filter(q =>
      q.enabled &&
      q.objectiveType === objectiveType &&
      (customType == null || !q.customType || q.customType === customType)
    );

    const results = [];

    for (const quest of activeQuests) {
      const existingProgress = db.userQuests.get(guildId, userId, quest.id) || {
        currentProgress: 0,
        completed: false,
        completionCount: 0,
        lastCompletedAt: null,
        claimed: false,
        claimedAt: null
      };

      // If already completed and not repeatable, skip
      if (existingProgress.completed && !quest.repeatable) {
        continue;
      }

      const handler = this.objectiveHandlers.get(objectiveType) || this.objectiveHandlers.get('message_count');
      const { progress, completed } = handler(guildId, userId, quest, existingProgress.currentProgress, amount);

      const now = new Date().toISOString();
      const isNewCompletion = completed && !existingProgress.completed;

      const updatedProgress = db.userQuests.saveProgress(guildId, userId, quest.id, {
        currentProgress: progress,
        completed,
        completionCount: isNewCompletion ? existingProgress.completionCount + 1 : existingProgress.completionCount,
        lastCompletedAt: isNewCompletion ? now : existingProgress.lastCompletedAt
      });

      // Deliver Multi-Rewards on Completion — NO, rewards are delivered
      // ONLY on claim (claimQuest). Previously this block also called
      // deliverQuestRewards here, so every auto-tracked quest paid out
      // TWICE: once on completion and once on claim. Completion now only
      // notifies / logs / refreshes the panel; claimQuest pays out.
      if (isNewCompletion) {
        // Dispatch Notification if notification service is registered
        try {
          const client = container.has('client') ? container.resolve('client') : null;
          const notifications = container.has('notifications') ? container.resolve('notifications') : null;
          if (client && notifications) {
            const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
            const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
            if (guild && user) {
              const rewardText = Array.isArray(quest.rewards)
                ? quest.rewards.map(r => {
                    const type = (r.rewardType || r.type || '').toLowerCase();
                    const val = r.rewardValue || r.value;
                    if (type === 'coins' || type === 'currency') {
                      return `+${currencyService.format(guildId, val)}`;
                    }
                    return `+${val} ${type.toUpperCase()}`;
                  }).join('\n')
                : 'None';
              const textMessage = `\n**User:** ${user.toString()}\n**Quest:** ${quest.name}\n**Reward:**\n${rewardText}\n**Completed:** Today at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
              await notifications.sendQuestNotification(guild, 'COMPLETED', user, {
                reward: textMessage
              });
            }
          }
        } catch (e) {
          console.error('[QuestService] Notification error:', e);
        }

        // Emit Events to EventBus
        eventBus.publish('questComplete', {
          guildId,
          userId,
          questId: quest.id,
          questName: quest.name,
          reward: Array.isArray(quest.rewards) ? quest.rewards.map(r => {
            const type = (r.rewardType || r.type || '').toLowerCase();
            const val = r.rewardValue || r.value;
            if (type === 'coins' || type === 'currency') {
              return `${currencyService.getName(guildId)}: ${val}`;
            }
            return `${type}: ${val}`;
          }).join(', ') : 'Rewards'
        });
        eventBus.publish('questCompleted', {
          guildId,
          userId,
          questId: quest.id,
          questName: quest.name,
          rewards: quest.rewards
        });

        // Quest Log Embed and Quest Panel refresh
        try {
          const questPanel = container.has('questPanel') ? container.resolve('questPanel') : null;
          const client = container.has('client') ? container.resolve('client') : null;
          if (questPanel && client) {
            const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
            if (user) {
              await questPanel.sendLogEmbed(guildId, 'Quest Completed', { user, quest });
            }
            await questPanel.sendOrUpdatePanel(guildId);
          }
        } catch (err) {
          console.error('[QuestService] Error updating panel/log on completion:', err);
        }
      }

      results.push({
        quest,
        progress: updatedProgress,
        isNewCompletion
      });
    }

    return results;
  }

  /**
   * Claim manual quest reward.
   * Abuse guard: concurrent claims for the same quest are serialised by
   * an in-memory lock (see constructor). Without it, 10 concurrent
   * claims all passed the `claimed` check below and paid out 10x.
   */
  async claimQuest(guildId, userId, questId) {
    const lockKey = `${guildId}:${userId}:${questId}`;
    if (this._claimLocks.has(lockKey)) {
      throw new Error('Quest reward claim is already in progress. Please try again in a moment.');
    }
    this._claimLocks.add(lockKey);
    try {
      return await this._claimQuestLocked(guildId, userId, questId);
    } finally {
      this._claimLocks.delete(lockKey);
    }
  }

  async _claimQuestLocked(guildId, userId, questId) {
    const db = this.getDb();
    const quest = this.getQuest(guildId, questId);
    if (!quest) {
      throw new Error('Quest not found.');
    }

    const progress = db.userQuests.get(guildId, userId, questId);
    if (!progress || !progress.completed) {
      throw new Error('Quest is not completed yet.');
    }

    if (progress.claimed) {
      throw new Error('Quest rewards have already been claimed.');
    }

    // Deliver rewards
    await this.deliverQuestRewards(guildId, userId, quest.rewards);

    // Save claim status
    const now = new Date().toISOString();
    const updatedProgress = db.userQuests.saveProgress(guildId, userId, questId, {
      claimed: true,
      claimedAt: now
    });

    // v4 — meta quests: claiming a quest counts toward "complete N quests"
    // quests. Daily claim -> Daily Devotee (complete_daily), Weekly claim ->
    // Weekly Crusader (complete_weekly). The claimed quest itself can never
    // count toward itself: it is already completed (non-repeatable quests
    // are skipped by trackProgress) and for repeatable ones the reset
    // below runs after this, with progress capped at target.
    const metaType = quest.questType === 'Daily' ? 'complete_daily'
      : quest.questType === 'Weekly' ? 'complete_weekly' : null;
    if (metaType) {
      try {
        await this.trackProgress(guildId, userId, 'custom', 1, metaType);
      } catch (e) {
        console.error('[QuestService] Meta-quest tracking error:', e.message);
      }
    }

    // v4 — repeatable quests reset after claiming so they can be earned
    // again. Non-repeatable quests stay claimed (unchanged behaviour).
    if (quest.repeatable) {
      try {
        db.sqlite.prepare(
          'UPDATE user_quest_progress SET current_progress = 0, completed = 0, claimed = 0, claimed_at = NULL WHERE guild_id = ? AND user_id = ? AND quest_id = ?'
        ).run(guildId, userId, questId);
        return { quest, progress: db.userQuests.get(guildId, userId, questId) };
      } catch (e) {
        console.error('[QuestService] Repeatable-quest reset error:', e.message);
      }
    }

    return {
      quest,
      progress: updatedProgress
    };
  }

  /**
   * Multi-Reward Delivery Engine
   * Supports: Coins, XP, Inventory Item, Discord Role, Badge, Title
   */
  async deliverQuestRewards(guildId, userId, rewards = []) {
    const db = this.getDb();
    if (!Array.isArray(rewards) || rewards.length === 0) return;

    for (const r of rewards) {
      const type = (r.rewardType || r.type || '').toLowerCase();
      const val = r.rewardValue || r.value || r.amount;

      try {
        if (type === 'coins' || type === 'currency') {
          const amount = parseInt(val) || 0;
          if (amount > 0) {
            // Abuse fix (v6.1): credit with a single atomic SQL increment
            // (`coins = coins + ?`) instead of read-then-write. Two quests
            // claimed at the same moment used to both read the same balance
            // and overwrite each other, losing one reward.
            const before = (db.economy.get(guildId, userId)?.coins || 0);
            db.sqlite.prepare(
              'UPDATE economy SET coins = coins + ? WHERE guild_id = ? AND user_id = ?'
            ).run(amount, guildId, userId);
            try {
              db.transactions.create(guildId, userId, amount, before, before + amount, 'QUEST_REWARD', 'QUEST', 'Quest reward');
            } catch (e) { /* reward is already credited; log must not fail the claim */ }
          }
        } else if (type === 'xp') {
          const amount = parseInt(val) || 0;
          if (amount > 0) {
            // v5: the old fallback wrote the XP with the STALE level, so a
            // quest XP reward that crossed a level threshold never levelled
            // the user up (and never fired userLevelUp). Recompute the level
            // from the new total with the same formula as
            // EconomyService.calculateLevel: level = floor(sqrt(xp/100)) + 1.
            const newTotalXp = (db.levels.get(guildId, userId)?.xp || 0) + amount;
            const newLevel = Math.floor(Math.sqrt(newTotalXp / 100)) + 1;
            if (container.has('xp')) {
              const xpService = container.resolve('xp');
              if (xpService && typeof xpService.awardXp === 'function') {
                await xpService.awardXp(guildId, userId, amount, 'QUEST');
              } else {
                db.levels.updateXp(guildId, userId, newTotalXp, newLevel);
              }
            } else {
              db.levels.updateXp(guildId, userId, newTotalXp, newLevel);
            }
          }
        } else if (type === 'item' || type === 'inventory_item') {
          db.inventory.addItem(guildId, userId, String(val), 1);
        } else if (type === 'role' || type === 'discord_role') {
          const client = container.has('client') ? container.resolve('client') : null;
          if (client) {
            const guild = client.guilds.cache.get(guildId);
            if (guild) {
              const member = await guild.members.fetch(userId).catch(() => null);
              if (member) {
                await member.roles.add(String(val)).catch(() => null);
              }
            }
          }
        } else if (type === 'badge' || type === 'title') {
          db.inventory.addItem(guildId, userId, `${type}:${val}`, 1);
        }
      } catch (err) {
        console.error(`[QuestService] Error delivering reward ${type}:`, err.message);
      }
    }
  }
}

module.exports = new QuestService();
