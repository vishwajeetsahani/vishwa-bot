/**
 * StatChannelService.js
 * -----------------------------------------------------------------------
 * Statistics Channel System Engine (Vishwa Bot Phase 5)
 *
 * Automatically creates and updates Discord voice/text channels with
 * live server metrics using single-scheduler batching, value-change
 * skip protection, and permission validation.
 * -----------------------------------------------------------------------
 */

const db = require('../../../utils/database');
const { ChannelType, PermissionsBitField } = require('discord.js');

// Default Pack Templates — each stat gets its own distinct icon so the
// SERVER STATS category reads at a glance. Positions order the channels.
const DEFAULT_PACK_TEMPLATES = [
  { statType: 'members', nameTemplate: '👥 Members: {members}', channelType: 'GUILD_VOICE', position: 0 },
  { statType: 'humans', nameTemplate: '👤 Humans: {humans}', channelType: 'GUILD_VOICE', position: 1 },
  { statType: 'bots', nameTemplate: '🤖 Bots: {bots}', channelType: 'GUILD_VOICE', position: 2 },
  { statType: 'online', nameTemplate: '🟢 Online: {online}', channelType: 'GUILD_VOICE', position: 3 },
  { statType: 'joins_today', nameTemplate: '📆 Joined Today: {joins_today}', channelType: 'GUILD_VOICE', position: 4 },
  { statType: 'joins_week', nameTemplate: '🗓️ Joined This Week: {joins_week}', channelType: 'GUILD_VOICE', position: 5 },
  { statType: 'joins_month', nameTemplate: '📅 Joined This Month: {joins_month}', channelType: 'GUILD_VOICE', position: 6 },
  { statType: 'boosters', nameTemplate: '💎 Boosters: {boost_count}', channelType: 'GUILD_VOICE', position: 7 },
  { statType: 'boost_level', nameTemplate: '🚀 Boost Level: {boost_level}', channelType: 'GUILD_VOICE', position: 8 },
  { statType: 'highest_level', nameTemplate: '⭐ Highest Level: {highest_level}', channelType: 'GUILD_VOICE', position: 9 },
  { statType: 'active_users', nameTemplate: '🔥 Active This Week: {active_users}', channelType: 'GUILD_VOICE', position: 10 },
  { statType: 'level_ups_today', nameTemplate: '🎉 Level-Ups Today: {level_ups_today}', channelType: 'GUILD_VOICE', position: 11 }
];

class StatChannelService {
  // -----------------------------------------------------------------------
  // Permission Checker
  // -----------------------------------------------------------------------

  checkPermissions(guild) {
    if (!guild || !guild.members || !guild.members.me) {
      return { valid: false, reason: 'Guild or Bot Member unavailable' };
    }
    const me = guild.members.me;
    const required = [
      PermissionsBitField.Flags.ManageChannels,
      PermissionsBitField.Flags.ViewChannel,
      PermissionsBitField.Flags.Connect
    ];
    const missing = required.filter(p => !me.permissions.has(p));
    if (missing.length > 0) {
      return { valid: false, reason: `Missing required permissions: ${missing.join(', ')}` };
    }
    return { valid: true };
  }

  // -----------------------------------------------------------------------
  // Metrics & Placeholder Resolution Engine
  // -----------------------------------------------------------------------

  evaluatePlaceholders(guild, nameTemplate) {
    if (!nameTemplate) return 'Stat Channel';
    if (!guild) return nameTemplate;

    const guildId = guild.id;
    const nowMs = Date.now();
    const oneDayAgo = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const oneWeekAgo = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
    const oneMonthAgo = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
    const oneYearAgo = new Date(nowMs - 365 * 24 * 60 * 60 * 1000).toISOString();

    // Guild Members breakdown
    const totalMembers = guild.memberCount || 0;
    const cachedMembers = guild.members?.cache;
    const botCount = cachedMembers ? (typeof cachedMembers.filter === 'function' ? cachedMembers.filter(m => m.user?.bot).size : Array.from(cachedMembers.values()).filter(m => m.user?.bot).length) : 0;
    const humanCount = Math.max(0, totalMembers - botCount);

    const onlineCount = cachedMembers
      ? (typeof cachedMembers.filter === 'function'
          ? cachedMembers.filter(m => m.presence && m.presence.status !== 'offline').size
          : Array.from(cachedMembers.values()).filter(m => m.presence && m.presence.status !== 'offline').length)
      : 0;

    // Join Stats
    let joinsToday = 0, joinsWeek = 0, joinsMonth = 0, joinsYear = 0;
    if (cachedMembers) {
      cachedMembers.forEach(m => {
        if (!m.joinedTimestamp) return;
        const joinedDate = new Date(m.joinedTimestamp).toISOString();
        if (joinedDate >= oneDayAgo) joinsToday++;
        if (joinedDate >= oneWeekAgo) joinsWeek++;
        if (joinedDate >= oneMonthAgo) joinsMonth++;
        if (joinedDate >= oneYearAgo) joinsYear++;
      });
    }

    // Server Date & Attributes
    const createdDate = guild.createdTimestamp ? new Date(guild.createdTimestamp).toLocaleDateString() : 'N/A';
    const boostCount = guild.premiumSubscriptionCount || 0;
    const boostLevel = guild.premiumTier || 0;
    const roleCount = guild.roles?.cache?.size || 0;
    const channelCount = guild.channels?.cache?.size || 0;
    const emojiCount = guild.emojis?.cache?.size || 0;
    const stickerCount = guild.stickers?.cache?.size || 0;

    // Database Aggregates (Economy, XP, Moderation, Orders)
    let coins = 0, shopPurchasesToday = 0, richestUser = 'N/A', txToday = 0;
    let highestLevel = 1, totalXp = 0, activeUsers = 0, levelUpsToday = 0;
    let warnings = 0, bans = 0, timeouts = 0, openTickets = 0;

    try {
      // Economy
      const ecoRes = db.sqlite.prepare('SELECT COALESCE(SUM(coins), 0) as total FROM economy WHERE guild_id = ?').get(guildId);
      coins = ecoRes ? ecoRes.total : 0;

      const shopRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM guild_orders WHERE guild_id = ? AND date(purchased_at) = date('now')").get(guildId);
      shopPurchasesToday = shopRes ? shopRes.cnt : 0;

      const richestRow = db.sqlite.prepare('SELECT user_id, (coins + bank) as tot FROM economy WHERE guild_id = ? ORDER BY tot DESC LIMIT 1').get(guildId);
      richestUser = richestRow ? richestRow.user_id : 'N/A';

      const txRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM economy_transactions WHERE guild_id = ? AND date(created_at) = date('now')").get(guildId);
      txToday = txRes ? txRes.cnt : 0;

      // XP & Levels
      const xpRes = db.sqlite.prepare('SELECT MAX(level) as maxLvl, COALESCE(SUM(xp), 0) as sumXp FROM levels WHERE guild_id = ?').get(guildId);
      if (xpRes) {
        highestLevel = xpRes.maxLvl || 1;
        totalXp = xpRes.sumXp || 0;
      }

      const activeRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM levels WHERE guild_id = ? AND date(updated_at) >= date('now', '-7 days')").get(guildId);
      activeUsers = activeRes ? activeRes.cnt : 0;

      const lvlUpRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM levels WHERE guild_id = ? AND date(updated_at) = date('now')").get(guildId);
      levelUpsToday = lvlUpRes ? lvlUpRes.cnt : 0;

      // Moderation
      const warnRes = db.sqlite.prepare('SELECT COUNT(*) as cnt FROM warnings WHERE guild_id = ?').get(guildId);
      warnings = warnRes ? warnRes.cnt : 0;

      // Bans & Timeouts
      bans = guild.bans?.cache?.size || 0;
      if (cachedMembers) {
        timeouts = typeof cachedMembers.filter === 'function'
          ? cachedMembers.filter(m => m.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > nowMs).size
          : Array.from(cachedMembers.values()).filter(m => m.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > nowMs).length;
      }

      // Open Tickets
      if (guild.channels?.cache) {
        const cCache = guild.channels.cache;
        openTickets = typeof cCache.filter === 'function'
          ? cCache.filter(c => c.name && c.name.startsWith('ticket-')).size
          : Array.from(cCache.values()).filter(c => c.name && c.name.startsWith('ticket-')).length;
      }
    } catch (dbErr) {
      console.error('[StatChannelService evaluatePlaceholders] Error fetching DB metrics:', dbErr);
    }

    // Placeholders mapping dictionary
    const replacements = {
      '{members}': totalMembers.toLocaleString(),
      '{humans}': humanCount.toLocaleString(),
      '{bots}': botCount.toLocaleString(),
      '{online}': onlineCount.toLocaleString(),
      '{joins_today}': joinsToday.toLocaleString(),
      '{joins_week}': joinsWeek.toLocaleString(),
      '{joins_month}': joinsMonth.toLocaleString(),
      '{joins_year}': joinsYear.toLocaleString(),
      '{leaves_today}': '0',
      '{leaves_week}': '0',
      '{leaves_month}': '0',
      '{created_date}': createdDate,
      '{boost_count}': boostCount.toString(),
      '{boost_level}': boostLevel.toString(),
      '{role_count}': roleCount.toString(),
      '{channel_count}': channelCount.toString(),
      '{emoji_count}': emojiCount.toString(),
      '{sticker_count}': stickerCount.toString(),
      '{coins}': coins.toLocaleString(),
      '{shop_purchases_today}': shopPurchasesToday.toString(),
      '{richest_user}': richestUser,
      '{tx_today}': txToday.toString(),
      '{highest_level}': highestLevel.toString(),
      '{total_xp}': totalXp.toLocaleString(),
      '{active_users}': activeUsers.toString(),
      '{level_ups_today}': levelUpsToday.toString(),
      '{warnings}': warnings.toString(),
      '{bans}': bans.toString(),
      '{timeouts}': timeouts.toString(),
      '{open_tickets}': openTickets.toString(),
      '{closed_tickets_today}': '0'
    };

    let result = nameTemplate;
    for (const [key, value] of Object.entries(replacements)) {
      result = result.replaceAll(key, value);
    }

    return result;
  }

  // -----------------------------------------------------------------------
  // Channel CRUD Operations
  // -----------------------------------------------------------------------

  listStatChannels(guildId) {
    return db.statChannels.list(guildId);
  }

  getStatChannel(guildId, id) {
    return db.statChannels.get(guildId, id);
  }

  async createStatChannel(guildId, data, client) {
    let createdDiscordChannelId = data.channelId || null;
    let formattedName = data.nameTemplate;

    if (client && client.guilds) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const permCheck = this.checkPermissions(guild);
        if (!permCheck.valid) {
          db.statChannels.logAction(guildId, 'PERMISSION_ERROR', { statType: data.statType, details: permCheck.reason });
          throw new Error(permCheck.reason);
        }

        formattedName = this.evaluatePlaceholders(guild, data.nameTemplate);
        const cType = data.channelType === 'GUILD_TEXT' ? ChannelType.GuildText : ChannelType.GuildVoice;

        const discordChannel = await guild.channels.create({
          name: formattedName,
          type: cType,
          parent: data.categoryId || null,
          position: parseInt(data.position) || 0,
          reason: 'Vishwa Bot Statistics Channel Creation'
        }).catch(err => {
          db.statChannels.logAction(guildId, 'FAILED', { statType: data.statType, details: `Discord channel creation failed: ${err.message}` });
          throw err;
        });

        if (discordChannel) {
          createdDiscordChannelId = discordChannel.id;
        }
      }
    }

    return db.statChannels.create(guildId, {
      ...data,
      channelId: createdDiscordChannelId,
      lastValue: formattedName
    });
  }

  async createDefaultPack(guildId, client) {
    const guild = client?.guilds?.cache?.get(guildId);
    let categoryId = null;

    if (guild) {
      const permCheck = this.checkPermissions(guild);
      if (!permCheck.valid) {
        throw new Error(permCheck.reason);
      }

      // Check if Category already exists (name normalized: the live
      // category is stylised, e.g. "📊┃𝖲𝖤𝖱𝖵𝖤𝖱 𝖲𝖳𝖠𝖳𝖲").
      const { normalizeChannelName } = require('../../../utils/channelLock');
      const existingCategory = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && normalizeChannelName(c.name) === 'server-stats');
      if (existingCategory) {
        categoryId = existingCategory.id;
      } else {
        const category = await guild.channels.create({
          name: '📊 SERVER STATS',
          type: ChannelType.GuildCategory,
          position: 0,
          reason: 'Default Statistics Pack Category'
        }).catch(() => null);
        if (category) categoryId = category.id;
      }
    }

    // Dedupe: skip templates whose statType already exists for this guild,
    // so re-running "create default pack" only adds NEW stats (e.g. the
    // booster / level stats added in v5) instead of duplicating the old ones.
    const existingTypes = new Set(db.statChannels.list(guildId).map(i => i.statType));

    const createdItems = [];
    for (const t of DEFAULT_PACK_TEMPLATES) {
      if (existingTypes.has(t.statType)) continue;
      try {
        const item = await this.createStatChannel(guildId, {
          statType: t.statType,
          nameTemplate: t.nameTemplate,
          channelType: t.channelType,
          position: t.position,
          categoryId: categoryId,
          refreshInterval: 300,
          enabled: true,
          autoUpdate: true
        }, client);
        createdItems.push(item);
      } catch (err) {
        console.error(`[StatChannelService defaultPack] Failed template ${t.statType}:`, err.message);
      }
    }

    db.statChannels.logAction(guildId, 'DEFAULT_PACK_CREATED', { details: `Created default statistics pack with ${createdItems.length} channels` });
    return createdItems;
  }

  /**
   * v6: make sure the default stat pack exists for a guild, creating it
   * if the guild has no stat-channel configs at all. The sweep worker
   * only renames channels that are already configured, so without this
   * the pack never appeared live — the user had to find a dashboard
   * button. Called automatically on startup (utils/startupSync.js).
   * @returns {Promise<number>} number of channels created (0 if already set up)
   */
  async ensureDefaultPack(guildId, client) {
    const existing = db.statChannels.list(guildId);
    if (existing && existing.length > 0) return 0;
    try {
      const created = await this.createDefaultPack(guildId, client);
      console.log(`[StatChannelService] Auto-created default stat pack (${created.length} channels) for guild ${guildId}`);
      return created.length;
    } catch (err) {
      console.error(`[StatChannelService] Auto-create default pack failed for guild ${guildId}:`, err.message);
      return 0;
    }
  }

  async updateStatChannel(guildId, id, updates, client) {
    const current = db.statChannels.get(guildId, id);
    if (!current) throw new Error('Stat channel configuration not found');

    if (client && client.guilds && current.channelId) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const discordChannel = guild.channels.cache.get(current.channelId);
        if (discordChannel) {
          const newTemplate = updates.nameTemplate !== undefined ? updates.nameTemplate : current.nameTemplate;
          const formattedName = this.evaluatePlaceholders(guild, newTemplate);

          if (formattedName !== current.lastValue) {
            await discordChannel.setName(formattedName, 'Vishwa Bot Stat Channel Template Update').catch(() => null);
            updates.lastValue = formattedName;
            updates.lastUpdatedAt = new Date().toISOString();
          }
        }
      }
    }

    return db.statChannels.update(guildId, id, updates);
  }

  async deleteStatChannel(guildId, id, client) {
    const current = db.statChannels.get(guildId, id);
    if (!current) return false;

    if (client && client.guilds && current.channelId) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const discordChannel = guild.channels.cache.get(current.channelId);
        if (discordChannel) {
          await discordChannel.delete('Vishwa Bot Stat Channel Deletion').catch(() => null);
        }
      }
    }

    return db.statChannels.delete(guildId, id);
  }

  async duplicateStatChannel(guildId, id, client) {
    const current = db.statChannels.get(guildId, id);
    if (!current) throw new Error('Stat channel configuration not found');

    return this.createStatChannel(guildId, {
      statType: current.statType,
      nameTemplate: `${current.nameTemplate} (Copy)`,
      channelType: current.channelType,
      categoryId: current.categoryId,
      position: current.position + 1,
      refreshInterval: current.refreshInterval,
      enabled: current.enabled,
      autoUpdate: current.autoUpdate
    }, client);
  }

  listLogs(guildId, limit = 50) {
    return db.statChannels.listLogs(guildId, limit);
  }

  // -----------------------------------------------------------------------
  // Batch Worker & Rate Limit Protection Engine
  // -----------------------------------------------------------------------

  startSchedulerWorker(client) {
    const { scheduler } = require('../../../utils/container');
    if (!scheduler) return;

    // Run central sweep worker every 30 seconds
    scheduler.schedule('stat-channels-worker', 30 * 1000, async () => {
      await this.processSweepWorker(client).catch(err => {
        console.error('[StatChannelService processSweepWorker] Error:', err);
      });
    }, false);
  }

  async processSweepWorker(client) {
    if (!client || !client.guilds) return;

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const configs = db.statChannels.list(guildId);
        if (!configs || configs.length === 0) continue;

        const now = Date.now();

        for (const item of configs) {
          if (!item.enabled || !item.autoUpdate || !item.channelId) continue;

          const lastUpdatedMs = item.lastUpdatedAt ? new Date(item.lastUpdatedAt).getTime() : 0;
          const intervalMs = (item.refreshInterval || 300) * 1000;

          if (now - lastUpdatedMs < intervalMs) continue; // Not due yet

          const discordChannel = guild.channels.cache.get(item.channelId);
          if (!discordChannel) continue;

          const formattedName = this.evaluatePlaceholders(guild, item.nameTemplate);

          // VALUE-CHANGE PROTECTION: Do not rename if value hasn't changed!
          if (formattedName === item.lastValue && formattedName === discordChannel.name) {
            // Update last_updated_at in DB without calling Discord API
            db.statChannels.update(guildId, item.id, { lastUpdatedAt: new Date().toISOString() });
            continue;
          }

          // Value changed! Execute Discord API rename with error boundary
          try {
            await discordChannel.setName(formattedName, 'Vishwa Bot Auto-Stat Update');
            db.statChannels.update(guildId, item.id, {
              lastValue: formattedName,
              lastUpdatedAt: new Date().toISOString()
            });
            db.statChannels.logAction(guildId, 'UPDATED', {
              channelId: item.channelId,
              statType: item.statType,
              details: `Auto-updated channel name to "${formattedName}"`
            });
          } catch (apiErr) {
            console.error(`[StatChannelService worker] Rate limit or API error on channel ${item.channelId}:`, apiErr.message);
            db.statChannels.logAction(guildId, 'FAILED', {
              channelId: item.channelId,
              statType: item.statType,
              details: `Failed to rename channel: ${apiErr.message}`
            });
          }
        }
      } catch (gErr) {
        console.error(`[StatChannelService worker] Guild ${guildId} error:`, gErr);
      }
    }
  }
}

module.exports = { StatChannelService: new StatChannelService() };
