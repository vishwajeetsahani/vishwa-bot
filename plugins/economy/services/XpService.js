/**
 * XpService.js
 * -----------------------------------------------------------------------
 * XP + Coin Reward & Anti-Farm Protection Engine (Vishwa Bot Phase 4)
 *
 * Implements:
 *   - Independent Configurable XP & Coin Rewards
 *   - Anti-Farm Protections (Cooldown, Min Length, Duplicate, Similarity, Emoji Spam, Command/Attachment Mode)
 *   - Deleted Message Reward Rollback
 *   - Ignored Channels / Categories / Roles / Users
 *   - Booster, VIP & Custom Role Multipliers
 *   - Voice Channel Activity Rewards Worker
 *   - Level-Up Reward Execution (Coins, Roles, Items, Badges)
 *   - Analytics & Anti-Abuse Logging
 * -----------------------------------------------------------------------
 */

const db = require('../../../utils/database');
const cache = require('../../../utils/cache');
const container = require('../../../utils/container');
const { EconomyService } = require('./EconomyService');
const { LEVEL_PERK_GUILD_ID, LEVEL_PERK_LADDER, getTier } = require('../../../utils/levelPerkLadder');

// In-memory buffer for user message history per guild (kept for similarity/duplicate checks & deletion rollbacks)
// Key: `${guildId}:${userId}` -> Array of { id, content, timestamp, xpGranted, coinsGranted }
const userMessageBuffers = new Map();
const MAX_BUFFER_PER_USER = 10;
const BUFFER_TTL_MS = 10 * 60 * 1000; // 10 minutes

// v5 level-up dedupe: one announcement per (guild, user, level) per window,
// even if several code paths fire for the same level-up.
const recentLevelUpPosts = new Map(); // key `${guildId}:${userId}:${level}` -> sentAtMs
const LEVEL_UP_DEDUPE_MS = 60 * 1000;

/**
 * Calculates Levenshtein similarity between two strings (0.0 to 1.0)
 */
function levenshteinSimilarity(s1, s2) {
  if (!s1 || !s2) return s1 === s2 ? 1 : 0;
  const str1 = s1.toLowerCase().trim();
  const str2 = s2.toLowerCase().trim();
  if (str1 === str2) return 1.0;
  const len1 = str1.length;
  const len2 = str2.length;
  const maxLen = Math.max(len1, len2);
  if (maxLen === 0) return 1.0;

  const matrix = Array.from({ length: len1 + 1 }, () => new Array(len2 + 1).fill(0));
  for (let i = 0; i <= len1; i++) matrix[i][0] = i;
  for (let j = 0; j <= len2; j++) matrix[0][j] = j;

  for (let i = 1; i <= len1; i++) {
    for (let j = 1; j <= len2; j++) {
      const cost = str1[i - 1] === str2[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return 1 - matrix[len1][len2] / maxLen;
}

/**
 * Checks if a message consists exclusively of emojis (Unicode + Discord custom emojis)
 */
function isEmojiOnly(content) {
  if (!content) return false;
  const cleaned = content
    .replace(/<a?:[a-zA-Z0-9_]+:[0-9]+>/g, '')
    .replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F600}-\u{1F64F}]|[\u{1F680}-\u{1F6FF}]/gu, '')
    .trim();
  return cleaned.length === 0;
}

class XpService {
  constructor() {
    this.voiceTimer = null;
  }

  awardXp(guildId, userId, amount, source = 'API', recordDaily = true) {
    return EconomyService.awardXp(guildId, userId, amount, source, recordDaily);
  }

  // -----------------------------------------------------------------------
  // Settings & Ignored Entities Management
  // -----------------------------------------------------------------------

  getSettings(guildId) {
    return db.xpSettings.get(guildId);
  }

  updateSettings(guildId, updates) {
    return db.xpSettings.update(guildId, updates);
  }

  listIgnoredEntities(guildId) {
    return db.xpIgnored.list(guildId);
  }

  addIgnoredEntity(guildId, entityType, entityId) {
    return db.xpIgnored.add(guildId, entityType, entityId);
  }

  removeIgnoredEntity(guildId, id) {
    return db.xpIgnored.remove(guildId, id);
  }

  // -----------------------------------------------------------------------
  // Multipliers & Level Rewards Management
  // -----------------------------------------------------------------------

  listMultipliers(guildId) {
    return db.xpMultipliers.list(guildId);
  }

  saveMultiplier(guildId, data) {
    return db.xpMultipliers.save(guildId, data);
  }

  removeMultiplier(guildId, id) {
    return db.xpMultipliers.remove(guildId, id);
  }

  listLevelRewards(guildId) {
    return db.xpLevelRewards.list(guildId);
  }

  addLevelReward(guildId, data) {
    return db.xpLevelRewards.add(guildId, data);
  }

  removeLevelReward(guildId, id) {
    return db.xpLevelRewards.remove(guildId, id);
  }

  // -----------------------------------------------------------------------
  // MLBB Rank Level-Perk Ladder (seeded on startup)
  // -----------------------------------------------------------------------
  // Inserts the 8 ladder tiers (role + coins each) into xp_level_rewards
  // for the Vyntrix Plays guild if they are not already there. Idempotent:
  // a second run finds the existing rows and inserts nothing. Only the
  // guild that owns the rank roles gets seeded — the role IDs do not
  // exist in any other guild.
  ensureLevelPerkLadder(guildId) {
    if (guildId !== LEVEL_PERK_GUILD_ID) return { seeded: 0, skipped: true };
    const existing = db.xpLevelRewards.list(guildId);
    const has = (level, rewardType) => existing.some(r => r.level === level && r.rewardType === rewardType);
    let seeded = 0;
    for (const tier of LEVEL_PERK_LADDER) {
      if (!has(tier.level, 'role')) {
        db.xpLevelRewards.add(guildId, {
          level: tier.level,
          rewardType: 'role',
          rewardValue: tier.roleId,
          description: `Rank role: ${tier.rank}`,
        });
        seeded++;
      }
      if (!has(tier.level, 'coins')) {
        db.xpLevelRewards.add(guildId, {
          level: tier.level,
          rewardType: 'coins',
          rewardValue: String(tier.coins),
          description: `Level ${tier.level} coin bonus`,
        });
        seeded++;
      }
    }
    if (seeded > 0) {
      console.log(`[XpService] Seeded ${seeded} level-perk ladder reward(s) for guild ${guildId}`);
    }
    return { seeded, skipped: false };
  }

  // -----------------------------------------------------------------------
  // Multiplier Calculation Helper
  // -----------------------------------------------------------------------

  calculateMultipliers(guildId, member) {
    let xpMultiplier = 1.0;
    let coinMultiplier = 1.0;

    if (!member) {
      return { xpMultiplier, coinMultiplier };
    }

    const multipliers = db.xpMultipliers.list(guildId);
    const dayOfWeek = new Date().getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6; // Sunday or Saturday

    for (const m of multipliers) {
      if (!m.enabled) continue;

      let applies = false;
      if (m.multiplierType === 'booster' && member.premiumSince) {
        applies = true;
      } else if (m.multiplierType === 'weekend' && isWeekend) {
        applies = true;
      } else if (m.multiplierType === 'event') {
        applies = true;
      } else if ((m.multiplierType === 'vip' || m.multiplierType === 'role') && m.targetId) {
        if (member.roles && member.roles.cache && member.roles.cache.has(m.targetId)) {
          applies = true;
        }
      }

      if (applies) {
        xpMultiplier *= (m.xpMultiplier || 1.0);
        coinMultiplier *= (m.coinMultiplier || 1.0);
      }
    }

    return {
      xpMultiplier: Number(xpMultiplier.toFixed(2)),
      coinMultiplier: Number(coinMultiplier.toFixed(2))
    };
  }

  // -----------------------------------------------------------------------
  // Message Processing & Anti-Farm Pipeline
  // -----------------------------------------------------------------------

  async processChatMessage(message) {
    try {
      // 1. Ignore bots, system messages, webhooks, non-guild messages
      if (!message || message.author?.bot || message.system || message.webhookId || !message.guild) {
        return { rewarded: false, reason: 'SYSTEM_SKIP' };
      }

      const guildId = message.guild.id;
      const userId = message.author.id;
      const channelId = message.channel.id;
      const settings = db.xpSettings.get(guildId);

      // If both XP and Coins disabled for server, skip silently
      if (!settings.enableXp && !settings.enableCoins) {
        return { rewarded: false, reason: 'DISABLED' };
      }

      // 2. Check Ignored Channels / Categories / Roles / Users
      const ignored = db.xpIgnored.list(guildId);
      const isChannelIgnored = ignored.some(e => e.entityType === 'channel' && e.entityId === channelId);
      const isCategoryIgnored = message.channel.parentId && ignored.some(e => e.entityType === 'category' && e.entityId === message.channel.parentId);
      const isUserIgnored = ignored.some(e => e.entityType === 'user' && e.entityId === userId);
      const isRoleIgnored = message.member?.roles?.cache && ignored.some(e => e.entityType === 'role' && message.member.roles.cache.has(e.entityId));

      if (isChannelIgnored || isCategoryIgnored || isUserIgnored || isRoleIgnored) {
        db.xpStats.incrementStats(guildId, { ignoredMessages: 1 });
        return { rewarded: false, reason: 'IGNORED_ENTITY' };
      }

      const content = message.content ? message.content.trim() : '';

      // 3. Command Message Check
      const config = db.configs.get(guildId);
      const prefix = config ? config.prefix : '!';
      const isCommand = message.interaction || content.startsWith(prefix) || content.startsWith('/') || content.startsWith('!');

      if (isCommand && settings.commandRewardMode === 'IGNORE') {
        db.xpAntiFarmLogs.log(guildId, userId, 'command_message', { channelId, details: `Command message ignored: "${content.slice(0, 30)}"` });
        db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
        return { rewarded: false, reason: 'COMMAND_IGNORED' };
      }

      // 4. Attachment Only Check
      const hasAttachments = message.attachments && message.attachments.size > 0;
      if (hasAttachments && content.length === 0) {
        if (settings.attachmentRewardMode === 'IGNORE') {
          db.xpAntiFarmLogs.log(guildId, userId, 'attachment_only', { channelId, details: 'Attachment-only message ignored' });
          db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
          return { rewarded: false, reason: 'ATTACHMENT_IGNORED' };
        }
      }

      // 5. Minimum Character Length Check (unless attachment is allowed)
      if (content.length < settings.minMessageLength && !(hasAttachments && settings.attachmentRewardMode === 'REWARD')) {
        db.xpAntiFarmLogs.log(guildId, userId, 'min_length', { channelId, details: `Message too short (${content.length} < ${settings.minMessageLength})` });
        db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
        return { rewarded: false, reason: 'MIN_LENGTH' };
      }

      // 6. Emoji Spam Check
      if (settings.blockEmojiSpam && isEmojiOnly(content)) {
        db.xpAntiFarmLogs.log(guildId, userId, 'emoji_spam', { channelId, details: `Emoji-only spam detected: "${content.slice(0, 30)}"` });
        db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
        return { rewarded: false, reason: 'EMOJI_SPAM' };
      }

      // 7. Message Cooldown Check (Memory Cache)
      const cooldownKey = `xp-cd:${guildId}:${userId}`;
      if (cache.get(cooldownKey)) {
        db.xpAntiFarmLogs.log(guildId, userId, 'cooldown', { channelId, details: `Cooldown violation (${settings.messageCooldown}s active)` });
        db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
        return { rewarded: false, reason: 'COOLDOWN' };
      }

      // 8. Duplicate & Similarity Detection (In-Memory Buffer)
      const bufferKey = `${guildId}:${userId}`;
      const now = Date.now();
      let userBuffer = userMessageBuffers.get(bufferKey) || [];

      // Clean old items outside TTL
      userBuffer = userBuffer.filter(item => now - item.timestamp < BUFFER_TTL_MS);

      // A) Exact duplicate check
      const exactDuplicate = userBuffer.find(item => item.content.toLowerCase() === content.toLowerCase());
      if (exactDuplicate) {
        db.xpAntiFarmLogs.log(guildId, userId, 'duplicate', { channelId, details: `Exact duplicate message: "${content.slice(0, 30)}"` });
        db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
        cache.set(cooldownKey, true, settings.messageCooldown * 1000);
        return { rewarded: false, reason: 'DUPLICATE' };
      }

      // B) String Similarity check (>80%)
      const similarMatch = userBuffer.find(item => levenshteinSimilarity(content, item.content) >= 0.80);
      if (similarMatch) {
        db.xpAntiFarmLogs.log(guildId, userId, 'similarity', { channelId, details: `High similarity (${Math.round(levenshteinSimilarity(content, similarMatch.content)*100)}%) to prior message` });
        db.xpStats.incrementStats(guildId, { spamBlocked: 1 });
        cache.set(cooldownKey, true, settings.messageCooldown * 1000);
        return { rewarded: false, reason: 'SIMILARITY' };
      }

      // 9. Daily Limit Check
      const userDaily = db.xpStats.getUserDaily(guildId, userId);
      const isXpCapped = settings.dailyXpLimit > 0 && userDaily.xpEarned >= settings.dailyXpLimit;
      const isCoinCapped = settings.dailyCoinLimit > 0 && userDaily.coinsEarned >= settings.dailyCoinLimit;

      if (isXpCapped && isCoinCapped) {
        return { rewarded: false, reason: 'DAILY_LIMIT_REACHED' };
      }

      // 10. Calculate Multipliers & Grant Rewards
      const { xpMultiplier, coinMultiplier } = this.calculateMultipliers(guildId, message.member);

      const rawXp = Math.floor(Math.random() * (settings.xpMax - settings.xpMin + 1)) + settings.xpMin;
      const rawCoins = Math.floor(Math.random() * (settings.coinsPerMessageMax - settings.coinsPerMessageMin + 1)) + settings.coinsPerMessageMin;

      let finalXp = settings.enableXp && !isXpCapped ? Math.round(rawXp * xpMultiplier) : 0;
      let finalCoins = settings.enableCoins && !isCoinCapped ? Math.round(rawCoins * coinMultiplier) : 0;

      // Respect daily limit caps
      if (settings.dailyXpLimit > 0 && userDaily.xpEarned + finalXp > settings.dailyXpLimit) {
        finalXp = Math.max(0, settings.dailyXpLimit - userDaily.xpEarned);
      }
      if (settings.dailyCoinLimit > 0 && userDaily.coinsEarned + finalCoins > settings.dailyCoinLimit) {
        finalCoins = Math.max(0, settings.dailyCoinLimit - userDaily.coinsEarned);
      }

      // Perform updates
      if (finalXp > 0) {
        // v6.17: recordDaily=false — the incrementUserDaily call just
        // below already records this chat XP (with coins). Letting
        // awardXp record it too would double-count it in the
        // weekly/monthly leaderboard windows and break the daily caps.
        EconomyService.awardXp(guildId, userId, finalXp, 'MESSAGE', false);
      }
      if (finalCoins > 0) {
        EconomyService.addCoins(guildId, userId, finalCoins, 'CHAT', 'Chat activity reward');
      }

      // Set cooldown in memory cache
      cache.set(cooldownKey, true, settings.messageCooldown * 1000);

      // Save message into user history buffer
      userBuffer.unshift({
        id: message.id,
        content,
        timestamp: now,
        xpGranted: finalXp,
        coinsGranted: finalCoins
      });
      if (userBuffer.length > MAX_BUFFER_PER_USER) userBuffer.pop();
      userMessageBuffers.set(bufferKey, userBuffer);

      // Record daily stats
      db.xpStats.incrementStats(guildId, {
        coins: finalCoins,
        xp: finalXp,
        rewardedMessages: 1
      });
      db.xpStats.incrementUserDaily(guildId, userId, finalXp, finalCoins);

      return {
        rewarded: true,
        xp: finalXp,
        coins: finalCoins
      };
    } catch (err) {
      console.error('[XpService processChatMessage] Error:', err);
      if (container.has('errors')) {
        container.resolve('errors').log(err, 'XpService.processChatMessage');
      }
      return { rewarded: false, error: err.message };
    }
  }

  // -----------------------------------------------------------------------
  // Deleted Message Reward Rollback
  // -----------------------------------------------------------------------

  processMessageDelete(message) {
    try {
      if (!message || !message.guild || !message.author || message.author.bot) return;

      const guildId = message.guild.id;
      const userId = message.author.id;
      const settings = db.xpSettings.get(guildId);

      if (!settings.deleteRollbackEnabled || settings.deleteRollbackWindow <= 0) return;

      const bufferKey = `${guildId}:${userId}`;
      let userBuffer = userMessageBuffers.get(bufferKey);
      if (!userBuffer || userBuffer.length === 0) return;

      const msgIndex = userBuffer.findIndex(item => item.id === message.id);
      if (msgIndex === -1) return;

      const [deletedItem] = userBuffer.splice(msgIndex, 1);
      userMessageBuffers.set(bufferKey, userBuffer);

      const elapsedSec = (Date.now() - deletedItem.timestamp) / 1000;
      if (elapsedSec <= settings.deleteRollbackWindow) {
        if (deletedItem.xpGranted > 0) {
          EconomyService.removeXP(userId, guildId, deletedItem.xpGranted, 'ROLLBACK');
        }
        if (deletedItem.coinsGranted > 0) {
          EconomyService.removeCoins(guildId, userId, deletedItem.coinsGranted, 'ROLLBACK', `Message deleted within ${settings.deleteRollbackWindow}s`);
        }

        db.xpAntiFarmLogs.log(guildId, userId, 'rollback_deleted', {
          channelId: message.channel.id,
          details: `Rolled back ${deletedItem.xpGranted} XP and ${deletedItem.coinsGranted} Coins for deleted message ${message.id}`
        });
      }
    } catch (err) {
      console.error('[XpService processMessageDelete] Error:', err);
    }
  }

  // -----------------------------------------------------------------------
  // Voice Rewards Worker
  // -----------------------------------------------------------------------

  startVoiceWorker(client) {
    if (this.voiceTimer) clearInterval(this.voiceTimer);

    // Run voice check every 60 seconds
    this.voiceTimer = setInterval(() => {
      this.processVoiceRewards(client).catch(err => {
        console.error('[XpService VoiceWorker] Error:', err);
      });
    }, 60 * 1000);

    if (this.voiceTimer.unref) this.voiceTimer.unref();
  }

  async processVoiceRewards(client) {
    if (!client || !client.guilds) return;

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const settings = db.xpSettings.get(guildId);
        if (!settings.enableXp && !settings.enableCoins) continue;
        if (settings.voiceXpPerMinute <= 0 && settings.voiceCoinReward <= 0) continue;

        const afkChannelId = guild.afkChannelId;
        const ignored = db.xpIgnored.list(guildId);

        for (const [channelId, channel] of guild.channels.cache) {
          if (channel.type !== 2 && channel.type !== 'GUILD_VOICE' && channel.type !== 'GUILD_STAGE_VOICE') continue;
          if (afkChannelId && channelId === afkChannelId) continue; // Skip AFK channel

          // Check if channel/category ignored
          const isChannelIgnored = ignored.some(e => e.entityType === 'channel' && e.entityId === channelId);
          const isCategoryIgnored = channel.parentId && ignored.some(e => e.entityType === 'category' && e.entityId === channel.parentId);
          if (isChannelIgnored || isCategoryIgnored) continue;

          // Filter eligible members in voice
          const activeMembers = channel.members.filter(m => !m.user.bot);
          if (activeMembers.size < settings.voiceMinUsers) continue;

          for (const [userId, member] of activeMembers) {
            // Anti-deaf farming check
            if (!settings.voiceAllowDeaf && (member.voice.deaf || member.voice.selfDeaf)) {
              continue;
            }
            // Anti-mute farming check
            if (!settings.voiceAllowMuted && (member.voice.mute || member.voice.selfMute)) {
              continue;
            }
            // User / Role ignored check
            const isUserIgnored = ignored.some(e => e.entityType === 'user' && e.entityId === userId);
            const isRoleIgnored = member.roles?.cache && ignored.some(e => e.entityType === 'role' && member.roles.cache.has(e.entityId));
            if (isUserIgnored || isRoleIgnored) continue;

            const { xpMultiplier, coinMultiplier } = this.calculateMultipliers(guildId, member);

            const vXp = settings.enableXp ? Math.round(settings.voiceXpPerMinute * xpMultiplier) : 0;
            const vCoins = settings.enableCoins ? Math.round(settings.voiceCoinReward * coinMultiplier) : 0;

            if (vXp > 0) EconomyService.awardXp(guildId, userId, vXp, 'VOICE', false); // v6.17: recordDaily=false — incrementUserDaily below records it (with coins); awardXp recording too would double it.
            if (vCoins > 0) EconomyService.addCoins(guildId, userId, vCoins, 'VOICE', 'Voice activity reward');

            db.xpStats.incrementStats(guildId, { coins: vCoins, xp: vXp });
            db.xpStats.incrementUserDaily(guildId, userId, vXp, vCoins);
          }
        }
      } catch (err) {
        console.error(`[XpService VoiceWorker] Error in guild ${guildId}:`, err);
      }
    }
  }

  // -----------------------------------------------------------------------
  // Level Up Reward Execution
  // -----------------------------------------------------------------------

  // Grants the rewards for EVERY level crossed (oldLevel, newLevel] —
  // a single big XP gain that jumps two levels pays both tiers, not just
  // the final one. Each (user, reward) is granted at most once ever
  // (xp_level_rewards_granted), so a re-fired event never double-pays.
  async processLevelUpRewards(guild, user, newLevel, oldLevel) {
    if (!guild || !user || !newLevel) return [];

    try {
      const guildId = guild.id;
      const fromLevel = (typeof oldLevel === 'number' && oldLevel >= 0) ? oldLevel : newLevel - 1;
      const rewards = db.xpLevelRewards.list(guildId)
        .filter(r => r.level > fromLevel && r.level <= newLevel)
        .sort((a, b) => a.level - b.level);
      if (rewards.length === 0) return [];

      const member = await guild.members.fetch(user.id).catch(() => null);
      const granted = [];

      for (const reward of rewards) {
        try {
          if (db.xpLevelRewardsGranted.has(guildId, user.id, reward.id)) {
            continue; // already paid for this tier — never pay twice
          }
          switch (reward.rewardType) {
            case 'coins': {
              const amount = parseInt(reward.rewardValue) || 0;
              if (amount > 0) {
                EconomyService.addCoins(guildId, user.id, amount, 'LEVEL_REWARD', `Reached Level ${reward.level}`);
                granted.push(reward);
              }
              break;
            }
            case 'role': {
              if (member && reward.rewardValue) {
                await member.roles.add(reward.rewardValue).catch(() => null);
                granted.push(reward);
              }
              break;
            }
            case 'item': {
              if (reward.rewardValue) {
                db.inventory.addItem(guildId, user.id, reward.rewardValue, 1);
                granted.push(reward);
              }
              break;
            }
            case 'badge': {
              if (reward.rewardValue) {
                db.achievements.add(guildId, user.id, reward.rewardValue);
                granted.push(reward);
              }
              break;
            }
            case 'command': {
              // Custom notification or command payload dispatch
              break;
            }
          }
          // Mark as granted after the attempt (role adds are best-effort:
          // a missing role must not leave the row retryable forever).
          if (granted.includes(reward)) {
            db.xpLevelRewardsGranted.mark(guildId, user.id, reward.id, reward.level);
          }
        } catch (rErr) {
          console.error(`[XpService LevelUpReward] Error processing reward ${reward.id}:`, rErr);
        }
      }
      return granted;
    } catch (err) {
      console.error('[XpService processLevelUpRewards] Error:', err);
      return [];
    }
  }

  // -----------------------------------------------------------------------
  // Level-Down Revocation (v6.21)
  // -----------------------------------------------------------------------

  // Called when an admin demotes a user (/xp remove, /xp set to a lower
  // value, /xp reset). A rank role is the visible "tag" for a level, so a
  // user demoted below a tier must lose that tier's role — otherwise the
  // tag lies about the level. Coins already paid are NOT clawed back
  // (they may already be spent); 'item'/'badge' rewards stay in the
  // inventory/achievements because they cannot be cleanly revoked. The
  // granted marks for those tiers are cleared, so climbing back re-grants
  // the role (and the coins) — the slate for those levels is wiped.
  async revokeRewardsAboveLevel(guild, user, newLevel) {
    if (!guild || !user) return { rolesRemoved: [], marksCleared: 0 };
    const guildId = guild.id;
    try {
      const rewards = db.xpLevelRewards.list(guildId).filter(r => r.level > newLevel);
      if (rewards.length === 0) return { rolesRemoved: [], marksCleared: 0 };

      const member = await guild.members.fetch(user.id).catch(() => null);
      const rolesRemoved = [];
      for (const reward of rewards) {
        if (!db.xpLevelRewardsGranted.has(guildId, user.id, reward.id)) continue;
        if (reward.rewardType === 'role' && member && reward.rewardValue) {
          if (member.roles.cache.has(reward.rewardValue)) {
            try {
              await member.roles.remove(reward.rewardValue);
              rolesRemoved.push(reward.rewardValue);
            } catch (e) {
              console.error(`[XpService revokeRewards] Could not remove role ${reward.rewardValue} from ${user.id}:`, e.message);
            }
          }
        }
      }
      const marksCleared = db.xpLevelRewardsGranted.clearAboveLevel(guildId, user.id, newLevel);
      return { rolesRemoved, marksCleared };
    } catch (err) {
      console.error('[XpService revokeRewardsAboveLevel] Error:', err);
      return { rolesRemoved: [], marksCleared: 0 };
    }
  }

  // Builds the "what you won" lines for the level-up announcement, one
  // line per level crossed: custom rank emoji (falls back to the Unicode
  // animal emoji), the rank role name, and the coin bonus.
  _formatLevelRewardLines(guild, guildId, oldLevel, newLevel) {
    const fromLevel = (typeof oldLevel === 'number' && oldLevel >= 0) ? oldLevel : newLevel - 1;
    const rewards = db.xpLevelRewards.list(guildId)
      .filter(r => r.level > fromLevel && r.level <= newLevel)
      .sort((a, b) => a.level - b.level);
    if (rewards.length === 0) return '';

    const byLevel = new Map();
    for (const r of rewards) {
      if (!byLevel.has(r.level)) byLevel.set(r.level, []);
      byLevel.get(r.level).push(r);
    }

    const lines = [];
    for (const [level, levelRewards] of [...byLevel.entries()].sort((a, b) => a[0] - b[0])) {
      const tier = getTier(level);
      let emoji = tier ? tier.unicodeEmoji : '🎁';
      if (tier && guild && guild.emojis && guild.emojis.cache) {
        const custom = guild.emojis.cache.find(e => e.name === tier.customEmojiName);
        if (custom) emoji = `<:${custom.name}:${custom.id}>`;
      }
      const parts = [];
      const roleReward = levelRewards.find(r => r.rewardType === 'role');
      if (roleReward) {
        let roleName = tier ? tier.rank : null;
        if (guild && guild.roles && guild.roles.cache) {
          const role = guild.roles.cache.get(roleReward.rewardValue);
          if (role) roleName = role.name;
        }
        if (roleName) parts.push(`**${roleName}** role`);
      }
      const coinReward = levelRewards.find(r => r.rewardType === 'coins');
      if (coinReward) {
        const amount = parseInt(coinReward.rewardValue) || 0;
        if (amount > 0) parts.push(`+${amount} coins`);
      }
      if (parts.length > 0) {
        lines.push(`${emoji} **Level ${level} reward:** ${parts.join(' + ')}`);
      }
    }
    return lines.length > 0 ? `\n\n🎁 **Level rewards:**\n${lines.join('\n')}` : '';
  }

  // -----------------------------------------------------------------------
  // Level-Up Announcement Notifications
  // -----------------------------------------------------------------------

  _formatLevelUpText(template, { isMentionEnabled, username, level, serverName }) {
    let raw = template || '🎉 Congratulations!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!';

    let text;
    if (isMentionEnabled) {
      // When mention is enabled:
      // Strip any user mention tag from inside the embed text (never mention twice)
      text = raw
        .replace(/\s*{user}/g, '')
        .replace(/<@!?[0-9]+>/g, '')
        .replace(/@User/g, '')
        .replace(/@SampleUser/g, '')
        .replace(/Congratulations\s*!/gi, 'Congratulations!');
    } else {
      // When mention is disabled:
      // Include username inside embed text
      if (raw.includes('{user}')) {
        text = raw.replace(/{user}/g, username);
      } else if (/🎉\s*Congratulations\s*!/i.test(raw)) {
        text = raw.replace(/🎉\s*Congratulations\s*!/i, `🎉 Congratulations ${username}!`);
      } else {
        text = raw;
      }
    }

    text = text
      .replace(/{level}/g, String(level))
      .replace(/{server}/g, serverName);

    return text;
  }

  async sendLevelUpNotification(guildId, userId, newLevel, oldLevel) {
    try {
      const settings = db.xpSettings.get(guildId);
      if (!settings || !settings.enableLevelUpNotifications) return;

      // DEDUPE (v5): awardXp used to fire userLevelUp twice (once from
      // levels.updateXp, once from awardXp itself), so two announcements
      // — and two sets of level rewards — went out for one level-up.
      // One message per (guild, user, level) per 60s, no matter how many
      // code paths fire for the same level-up.
      const dedupeKey = `${guildId}:${userId}:${newLevel}`;
      const nowMs = Date.now();
      const lastSent = recentLevelUpPosts.get(dedupeKey);
      if (lastSent && nowMs - lastSent < LEVEL_UP_DEDUPE_MS) {
        console.log(`[XpService] Level-up notification deduped for user ${userId} in guild ${guildId} (Level ${newLevel})`);
        return { success: false, deduped: true };
      }
      recentLevelUpPosts.set(dedupeKey, nowMs);

      const client = container.has('client') ? container.resolve('client') : null;
      if (!client) return { success: false };

      let guild = client.guilds?.cache?.get(guildId) || await client.guilds?.fetch(guildId).catch(() => null);

      // Resolve the destination channel: configured ID first, otherwise the
      // channel NAMED 'level-up' (v5 fallback — the user's server already
      // has #level-up, but levelUpChannelId was never configured, so no
      // level-up post ever went out). A name-resolved channel is saved back
      // to settings so later posts use the ID directly.
      let levelUpChannelId = settings.levelUpChannelId || '';
      let channel = null;
      if (levelUpChannelId) {
        if (guild) {
          channel = guild.channels?.cache?.get(levelUpChannelId) || await guild.channels?.fetch(levelUpChannelId).catch(() => null);
        }
        if (!channel && client.channels) {
          channel = await client.channels.fetch(levelUpChannelId).catch(() => null);
          if (channel && channel.guild) guild = channel.guild;
        }
      }
      if (!channel && guild) {
        const { findChannelByName } = require('../../../utils/channelLock');
        const named = findChannelByName(guild, 'level-up');
        if (named) {
          channel = named;
          levelUpChannelId = named.id;
          try {
            db.xpSettings.update(guildId, { levelUpChannelId: named.id });
            console.log(`[XpService] Level-up channel auto-resolved to #level-up (${named.id}) in guild ${guildId}`);
          } catch (e) { /* best effort — posting still works without persisting */ }
        }
      }

      if (!channel || typeof channel.send !== 'function') {
        console.warn(`[XpService] Level-up notification skipped for user ${userId} in guild ${guildId}: No notification channel configured or found (looked for a channel named 'level-up')`);
        db.xpAntiFarmLogs.log(guildId, userId, 'no_level_channel', { details: 'Level-up notification skipped: No notification channel configured' });
        return { success: false };
      }

      let username = 'User';
      if (guild) {
        const member = guild.members?.cache?.get(userId) || await guild.members?.fetch(userId).catch(() => null);
        if (member) {
          username = member.displayName || member.user?.displayName || member.user?.username || 'User';
        }
      }
      if (username === 'User' && client) {
        const userObj = client.users?.cache?.get(userId) || await client.users?.fetch(userId).catch(() => null);
        if (userObj) {
          username = userObj.displayName || userObj.username || 'User';
        }
      }

      const serverName = (guild && guild.name) ? guild.name : 'Server';
      const isMentionEnabled = !!settings.levelUpMention;

      let rawMessage = settings.levelUpMessage || '🎉 Congratulations!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!';

      let formattedText = this._formatLevelUpText(rawMessage, {
        isMentionEnabled,
        username,
        level: newLevel,
        serverName
      });

      // Name what the member won, so the level-up post is also the
      // reward announcement (previously it never mentioned the reward).
      const rewardText = this._formatLevelRewardLines(guild, guildId, oldLevel, newLevel);
      if (rewardText) formattedText += rewardText;

      if (settings.levelUpSendAsEmbed) {
        const { EmbedBuilder } = require('discord.js');
        const colorHex = settings.levelUpEmbedColor || '#5865F2';
        const color = parseInt(colorHex.replace('#', ''), 16) || 0x5865F2;

        const embed = new EmbedBuilder()
          .setDescription(formattedText)
          .setColor(color);

        if (settings.levelUpEmbedFooter) {
          embed.setFooter({ text: settings.levelUpEmbedFooter });
        }

        if (settings.levelUpShowTimestamp) {
          embed.setTimestamp();
        }

        if (settings.levelUpShowServerIcon && guild && guild.iconURL) {
          const icon = typeof guild.iconURL === 'function' ? guild.iconURL({ dynamic: true, size: 256 }) : null;
          if (icon) embed.setThumbnail(icon);
        }

        const payload = { embeds: [embed] };
        if (isMentionEnabled) {
          payload.content = `<@${userId}>`;
        }
        await channel.send(payload);
      } else {
        let content = formattedText;
        if (isMentionEnabled) {
          content = `<@${userId}>\n\n${formattedText}`;
        }
        await channel.send({ content });
      }

      // v6.9: report success (previously this fell off the end returning
      // undefined, so the subscriber logged every sent post as "skipped").
      return { success: true, channelId: levelUpChannelId };
    } catch (err) {
      console.error('[XpService sendLevelUpNotification] Error:', err);
    }
  }

  async sendTestLevelUpNotification(guildId) {
    const settings = db.xpSettings.get(guildId);

    const client = container.has('client') ? container.resolve('client') : null;
    if (!client) throw new Error('Discord bot client unavailable.');

    let guild = client.guilds?.cache?.get(guildId) || await client.guilds?.fetch(guildId).catch(() => null);
    let channel = null;

    if (settings.levelUpChannelId) {
      if (guild) {
        channel = guild.channels?.cache?.get(settings.levelUpChannelId) || await guild.channels?.fetch(settings.levelUpChannelId).catch(() => null);
      }

      if (!channel && client.channels) {
        channel = await client.channels.fetch(settings.levelUpChannelId).catch(() => null);
        if (channel && channel.guild) {
          guild = channel.guild;
        }
      }
    }

    // v5: same 'level-up' name fallback as the live notification, so the
    // dashboard test button works even before a channel ID is saved.
    if (!channel && guild) {
      const { findChannelByName } = require('../../../utils/channelLock');
      channel = findChannelByName(guild, 'level-up');
    }

    if (!channel || typeof channel.send !== 'function') {
      throw new Error('No Level-Up Channel selected and no channel named #level-up found. Please select a channel and save settings first.');
    }

    const username = 'SampleUser';
    const serverName = (guild && guild.name) ? guild.name : 'Server';
    const isMentionEnabled = !!settings.levelUpMention;

    let rawMessage = settings.levelUpMessage || '🎉 Congratulations!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!';

    let formattedText = this._formatLevelUpText(rawMessage, {
      isMentionEnabled,
      username,
      level: 25,
      serverName
    });

    if (settings.levelUpSendAsEmbed) {
      const { EmbedBuilder } = require('discord.js');
      const colorHex = settings.levelUpEmbedColor || '#5865F2';
      const color = parseInt(colorHex.replace('#', ''), 16) || 0x5865F2;

      const embed = new EmbedBuilder()
        .setDescription(formattedText)
        .setColor(color);

      if (settings.levelUpEmbedFooter) {
        embed.setFooter({ text: settings.levelUpEmbedFooter });
      }

      if (settings.levelUpShowTimestamp) {
        embed.setTimestamp();
      }

      if (settings.levelUpShowServerIcon && guild && guild.iconURL) {
        const icon = typeof guild.iconURL === 'function' ? guild.iconURL({ dynamic: true, size: 256 }) : null;
        if (icon) embed.setThumbnail(icon);
      }

      const payload = { embeds: [embed] };
      if (isMentionEnabled) {
        payload.content = '@SampleUser';
      }
      await channel.send(payload);
    } else {
      let content = formattedText;
      if (isMentionEnabled) {
        content = `@SampleUser\n\n${formattedText}`;
      }
      await channel.send({ content });
    }

    return { success: true, channelId: levelUpChannelId };
  }

  // -----------------------------------------------------------------------
  // Analytics & Anti-Abuse Logs
  // -----------------------------------------------------------------------

  getAnalytics(guildId) {
    return db.xpStats.getAnalytics(guildId);
  }

  getAntiFarmLogs(guildId, options = {}) {
    return db.xpAntiFarmLogs.list(guildId, options);
  }
}

module.exports = { XpService: new XpService() };
