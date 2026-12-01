/**
 * QuestGenerator.js
 * -----------------------------------------------------------------------
 * Automatic Quest Generator & Rotation Scheduler (Vishwa Bot v2.0)
 *
 * Randomizes and schedules Daily, Weekly, and Monthly quests. Keeps the
 * economy balanced by observing reward bounds, persisting state to SQLite,
 * and recovering gracefully from crashes.
 * -----------------------------------------------------------------------
 */

const database = require('../../../utils/database');
const container = require('../../../utils/container');
const currencyService = require('../../../utils/currencyService');

// Pool of Quest Templates
const QUEST_POOLS = {
  Daily: [
    { name: 'Chatter', description: 'Send 20 chat messages.', icon: '💬', objectiveType: 'message_count', targetValue: 20, category: 'Social' },
    { name: 'Active Chatter', description: 'Send 50 chat messages.', icon: '💬', objectiveType: 'message_count', targetValue: 50, category: 'Social' },
    { name: 'Vocalist', description: 'Stay in voice channels for 15 minutes.', icon: '🎙️', objectiveType: 'voice_minutes', targetValue: 15, category: 'Voice' },
    { name: 'Podcast Listener', description: 'Stay in voice channels for 30 minutes.', icon: '🎙️', objectiveType: 'voice_minutes', targetValue: 30, category: 'Voice' },
    { name: 'XP Collector', description: 'Earn 100 XP from chat/voice activity.', icon: '✨', objectiveType: 'earn_xp', targetValue: 100, category: 'Leveling' },
    { name: 'XP Miner', description: 'Earn 250 XP from chat/voice activity.', icon: '✨', objectiveType: 'earn_xp', targetValue: 250, category: 'Leveling' },
    { name: 'Shop Window', description: 'Visit the shop dashboard or open shop details.', icon: '🛒', objectiveType: 'custom', targetValue: 1, category: 'Economy', customType: 'open_shop' },
    { name: 'Shopper', description: 'Buy 1 item from the shop.', icon: '🛍️', objectiveType: 'buy_item', targetValue: 1, category: 'Economy' },
    { name: 'Daily Bounty', description: 'Claim your daily reward using `/daily`.', icon: '🎁', objectiveType: 'custom', targetValue: 1, category: 'Economy', customType: 'claim_daily' },
    { name: 'Level Up!', description: 'Level up your profile card.', icon: '⚡', objectiveType: 'custom', targetValue: 1, category: 'Leveling', customType: 'level_up' },
    { name: 'Social React', description: 'React to 5 messages with emojis.', icon: '👍', objectiveType: 'custom', targetValue: 5, category: 'Social', customType: 'react_message' },
    // v4: "Recruiter" (invite_members) was replaced — Discord invites are
    // not tracked anywhere in the bot and invite attribution is fragile
    // (needs invite caching + Manage Guild). "Chatty" is the same
    // difficulty/reward band, using the tracked message_count objective.
    { name: 'Chatty', description: 'Send 100 chat messages.', icon: '💬', objectiveType: 'message_count', targetValue: 100, category: 'Social' }
  ],
  Weekly: [
    { name: 'Weekly Chatterbox', description: 'Send 500 chat messages.', icon: '💬', objectiveType: 'message_count', targetValue: 500, category: 'Social' },
    { name: 'Voice Enthusiast', description: 'Spend 5 hours in voice channels.', icon: '🎙️', objectiveType: 'voice_minutes', targetValue: 300, category: 'Voice' },
    { name: 'XP Overload', description: 'Accumulate 3,000 XP in a week.', icon: '✨', objectiveType: 'earn_xp', targetValue: 3000, category: 'Leveling' },
    { name: 'Big Spender', description: 'Spend 1,000 coins in the shop or on transfers.', icon: '🪙', objectiveType: 'spend_coins', targetValue: 1000, category: 'Economy' },
    { name: 'Daily Devotee', description: 'Complete 5 Daily Quests.', icon: '🗺️', objectiveType: 'custom', targetValue: 5, category: 'Completion', customType: 'complete_daily' },
    { name: 'Wholesale Buyer', description: 'Purchase 5 shop items.', icon: '🛍️', objectiveType: 'buy_item', targetValue: 5, category: 'Economy' }
  ],
  Monthly: [
    { name: 'Monthly Super Chatter', description: 'Send 3,000 chat messages.', icon: '💬', objectiveType: 'message_count', targetValue: 3000, category: 'Social' },
    { name: 'Voice Resident', description: 'Spend 20 hours in voice channels.', icon: '🎙️', objectiveType: 'voice_minutes', targetValue: 1200, category: 'Voice' },
    { name: 'XP Grandmaster', description: 'Accumulate 15,000 XP.', icon: '✨', objectiveType: 'earn_xp', targetValue: 15000, category: 'Leveling' },
    { name: 'Daily Champion', description: 'Complete 20 Daily Quests.', icon: '🗺️', objectiveType: 'custom', targetValue: 20, category: 'Completion', customType: 'complete_daily' },
    { name: 'Weekly Crusader', description: 'Complete 10 Weekly Quests.', icon: '🗺️', objectiveType: 'custom', targetValue: 10, category: 'Completion', customType: 'complete_weekly' }
  ]
};

class QuestGenerator {
  constructor() {
    this.workerInterval = null;
  }

  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  /**
   * Calculates the rotation boundaries (start & next resets)
   */
  getRotationPeriod(type, resetHour = 0) {
    // Clamp: an out-of-range reset hour used to silently produce wrong
    // boundaries (e.g. hour 25 rolls the date forward a day).
    resetHour = Number.isFinite(resetHour) ? Math.max(0, Math.min(23, Math.floor(resetHour))) : 0;
    const now = new Date();
    const start = new Date(now);
    const next = new Date(now);

    start.setUTCHours(resetHour, 0, 0, 0);
    next.setUTCHours(resetHour, 0, 0, 0);

    if (type === 'Daily') {
      if (now.getUTCHours() < resetHour) {
        start.setUTCDate(start.getUTCDate() - 1);
      } else {
        next.setUTCDate(next.getUTCDate() + 1);
      }
    } else if (type === 'Weekly') {
      // Find previous Monday for start
      const day = now.getUTCDay();
      const diffToMonday = day === 0 ? 6 : day - 1; // 0 = Sun, 1 = Mon
      start.setUTCDate(start.getUTCDate() - diffToMonday);
      if (now.getUTCHours() < resetHour && day === 1) {
        start.setUTCDate(start.getUTCDate() - 7);
      }
      // Next Monday: 7 days after the Monday `start` lands on.
      // v6.2 FIX: the old code did next.setUTCDate(start.getUTCDate() + 7),
      // which pastes start's day-of-month number onto `next` (a copy of
      // `now`, i.e. a different month at month boundaries). E.g. week
      // starting Mon 30 Nov -> setUTCDate(37) on a December date ->
      // 2027-01-06 instead of 2026-12-07. Add 7 days to `next` itself.
      next.setTime(start.getTime());
      next.setUTCDate(next.getUTCDate() + 7);
    } else if (type === 'Monthly') {
      start.setUTCDate(1);
      if (now.getUTCHours() < resetHour && now.getUTCDate() === 1) {
        start.setUTCMonth(start.getUTCMonth() - 1);
      }
      // v6.2 FIX (same class as the weekly bug): the old code did
      // next.setUTCMonth(start.getUTCMonth() + 1) while `next` still held
      // `now`'s day (29-31) — e.g. Jan 31 -> Feb 31 rolls to Mar 3, then
      // setUTCDate(1) -> Mar 1 instead of Feb 1. Pin the day to the 1st
      // first, then move the month.
      next.setUTCDate(1);
      next.setUTCMonth(start.getUTCMonth() + 1);
    }

    return {
      startDate: start.toISOString(),
      nextReset: next.toISOString()
    };
  }

  /**
   * Helper to random-pick unique items from a pool
   */
  getRandomSubarray(arr, size) {
    const shuffled = arr.slice(0);
    let i = arr.length;
    const min = i - size;
    while (i-- > min) {
      const index = Math.floor((i + 1) * Math.random());
      const temp = shuffled[index];
      shuffled[index] = shuffled[i];
      shuffled[i] = temp;
    }
    return shuffled.slice(min);
  }

  /**
   * Performs automatic rotation checking and generation
   */
  async checkAndRotateQuests(guildId) {
    const db = this.getDb();
    const settings = db.questSettings.get(guildId);
    if (!settings || !settings.autoGeneration) return;

    const rotationTypes = ['Daily', 'Weekly', 'Monthly'];
    const nowStr = new Date().toISOString();

    for (const rType of rotationTypes) {
      const currentRotation = db.questRotations.get(guildId, rType);
      const isExpired = !currentRotation || new Date(nowStr) >= new Date(currentRotation.nextReset);
      // v6.10: first-ever generation (no rotation row at all — e.g. a
      // fresh DB after a redeploy wiped data/vishwa.db) is a SILENT
      // seed, not a "Reset". Before this, every redeploy re-rolled all
      // quests and posted "🔄 Daily/Weekly/Monthly Reset" to #quest-log,
      // so the log always ended with reset messages from boot time and
      // it looked like quests "restarted" on every GitHub pull. A real
      // rotation (an existing row that actually expired) still announces.
      const isFirstGeneration = !currentRotation;

      if (isExpired) {
        console.log(`[QuestGenerator] Rotating "${rType}" quests for guild ${guildId}...`);

        const period = this.getRotationPeriod(rType, settings.resetHour);
        const templates = QUEST_POOLS[rType];
        
        let questCount = settings.dailyQuestCount;
        if (rType === 'Weekly') questCount = settings.weeklyQuestCount;
        if (rType === 'Monthly') questCount = settings.monthlyQuestCount;

        const countToGenerate = Math.min(templates.length, questCount);
        const selectedTemplates = this.getRandomSubarray(templates, countToGenerate);

        const tx = db.sqlite.transaction(() => {
          // 1. Disable active generated quests of this category
          const activeQuests = db.quests.getAll(guildId).filter(
            q => q.questType === rType && q.enabled && q.startDate && q.endDate
          );
          for (const q of activeQuests) {
            db.quests.toggle(guildId, q.id, false);
          }

          // 2. Generate and insert new ones
          for (const t of selectedTemplates) {
            // Determine rewards within min-max bounds
            let minCoins = settings.dailyRewardCoinsMin;
            let maxCoins = settings.dailyRewardCoinsMax;
            let minXp = settings.dailyRewardXpMin;
            let maxXp = settings.dailyRewardXpMax;

            if (rType === 'Weekly') {
              minCoins = settings.weeklyRewardCoinsMin;
              maxCoins = settings.weeklyRewardCoinsMax;
              minXp = settings.weeklyRewardXpMin;
              maxXp = settings.weeklyRewardXpMax;
            } else if (rType === 'Monthly') {
              minCoins = settings.monthlyRewardCoinsMin;
              maxCoins = settings.monthlyRewardCoinsMax;
              minXp = settings.monthlyRewardXpMin;
              maxXp = settings.monthlyRewardXpMax;
            }

            const coinReward = Math.floor(Math.random() * (maxCoins - minCoins + 1)) + minCoins;
            const xpReward = Math.floor(Math.random() * (maxXp - minXp + 1)) + minXp;

            const rewards = [
              { type: 'coins', value: coinReward },
              { type: 'xp', value: xpReward }
            ];

            // Monthly quests optional rewards (Role or Item/Badge)
            if (rType === 'Monthly' && Math.random() > 0.5) {
              rewards.push({ type: 'badge', value: 'Monthly Veteran' });
            }

            db.quests.add(guildId, {
              name: t.name,
              description: t.description.replace(/\bcoins?\b/gi, currencyService.getName(guildId)),
              icon: t.icon,
              category: t.category,
              questType: rType,
              objectiveType: t.objectiveType,
              customType: t.customType || null,
              targetValue: t.targetValue,
              rewards: rewards,
              startDate: period.startDate,
              endDate: period.nextReset,
              repeatable: false,
              enabled: true
            });
          }

          // 3. Save rotation timestamp
          db.questRotations.saveRotation(guildId, rType, period.startDate, period.nextReset);
        });

        tx();
        console.log(`[QuestGenerator] Generated ${countToGenerate} new "${rType}" quests for guild ${guildId}. Next reset: ${period.nextReset}`);

        // Update Quest Log Channel and Quest Panel. The board is always
        // refreshed so it shows the new quests; the "Reset" log embed
        // is only posted for a genuine rotation (see isFirstGeneration
        // above) — a first seed after a fresh DB must not announce a
        // reset that never happened.
        try {
          const questPanel = container.has('questPanel') ? container.resolve('questPanel') : null;
          if (questPanel) {
            if (!isFirstGeneration) {
              await questPanel.sendLogEmbed(guildId, `${rType} Reset`, { questCount: countToGenerate });
              // v6.17: user-facing announcement in #quest on a real
              // rotation only — the silent first seed stays silent.
              if (typeof questPanel.sendQuestAnnouncement === 'function') {
                await questPanel.sendQuestAnnouncement(guildId, rType);
              }
            }
            await questPanel.sendOrUpdatePanel(guildId);
          }
        } catch (err) {
          console.error('[QuestGenerator] Error updating panel/log after rotation:', err);
        }
      }
    }
  }

  /**
   * Starts background sweep worker scanning all guilds
   */
  startRotationWorker(client) {
    if (this.workerInterval) return;

    this.workerInterval = setInterval(() => {
      try {
        const guilds = client.guilds.cache.map(g => g.id);
        for (const guildId of guilds) {
          this.checkAndRotateQuests(guildId);
        }
      } catch (err) {
        console.error('[QuestGenerator] Error running rotation worker:', err.message);
      }
    }, 5 * 60 * 1000); // Check every 5 minutes

    this.workerInterval.unref();

    // Trigger immediate check on startup for active guilds
    setTimeout(() => {
      try {
        const guilds = client.guilds.cache.map(g => g.id);
        for (const guildId of guilds) {
          this.checkAndRotateQuests(guildId);
        }
      } catch (err) {
        console.error('[QuestGenerator] Immediate rotation sweep error:', err.message);
      }
    }, 5000);
  }

  /**
   * Cleans up worker interval.
   */
  shutdown() {
    if (this.workerInterval) {
      clearInterval(this.workerInterval);
      this.workerInterval = null;
    }
  }
}

module.exports = new QuestGenerator();
