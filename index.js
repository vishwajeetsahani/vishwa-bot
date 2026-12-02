/**
 * index.js
 * -----------------------------------------------------------------------
 * Vishwa Bot — Main Entry Point
 *
 * A professional, production-ready Discord.js v14 moderation bot.
 * This file:
 *   1. Loads environment variables.
 *   2. Initializes the Discord client with required intents.
 *   3. Ensures local JSON data files exist.
 *   4. Loads all commands and events via their respective handlers.
 *   5. Sets up global error handlers so the process never silently dies.
 *   6. Logs in to Discord.
 *
 * Compatible with free hosting platforms (e.g. WispByte) — no database,
 * no external services required beyond the Discord API itself.
 * -----------------------------------------------------------------------
 */

require('dotenv').config();

const { Client, GatewayIntentBits, Partials } = require('discord.js');
const database = require('./utils/database');
const { loadEvents } = require('./utils/eventHandler');
const { migrate } = require('./utils/migrate');
const { loadPlugins } = require('./utils/pluginManager');

const container = require('./utils/container');
const eventBus = require('./utils/eventBus');
const scheduler = require('./utils/scheduler');
const cache = require('./utils/cache');
const metrics = require('./utils/metrics');
const errorManager = require('./utils/errorManager');
const embedBuilder = require('./utils/embedBuilder');
const componentBuilder = require('./utils/componentBuilder');
const imageService = require('./utils/imageService');
const notificationService = require('./utils/notificationService');
const templateEngine = require('./utils/templateEngine');
const { ModerationService } = require('./utils/moderationService');
const { EconomyService } = require('./plugins/economy/services/EconomyService');
const questService = require('./plugins/economy/services/QuestService');
const questEngine = require('./plugins/economy/services/QuestEngine');
const questGenerator = require('./plugins/economy/services/QuestGenerator');
const questPanel = require('./plugins/economy/services/QuestPanel');
const economyPanel = require('./plugins/economy/services/EconomyPanel');
const shopPanel = require('./plugins/economy/services/ShopPanel');
const activityFeedService = require('./utils/ActivityFeedService');
const vipService = require('./plugins/economy/services/VipService');

// ---------------------------------------------------------------------
// Register all core services in Service Container on bootstrap
// ---------------------------------------------------------------------
container.register('db', database);
container.register('eventBus', eventBus);
container.register('scheduler', scheduler);
container.register('cache', cache);
container.register('metrics', metrics);
container.register('errors', errorManager);
container.register('embeds', embedBuilder);
container.register('components', componentBuilder);
container.register('image', imageService);
container.register('notifications', notificationService);
const currencyService = require('./utils/currencyService');
container.register('currencyService', currencyService);
container.register('templates', templateEngine);
container.register('moderation', ModerationService);
container.register('economy', EconomyService);
container.register('questService', questService);
container.register('questEngine', questEngine);
container.register('questGenerator', questGenerator);
container.register('questPanel', questPanel);
container.register('economyPanel', economyPanel);
container.register('shopPanel', shopPanel);
container.register('activityFeed', activityFeedService);
container.register('vipService', vipService);

// ---------------------------------------------------------------------
// Validate required environment variables before doing anything else
// ---------------------------------------------------------------------
if (!process.env.DISCORD_TOKEN) {
  console.error('[Startup] Missing DISCORD_TOKEN in environment variables. Please check your .env file.');
  process.exit(1);
}

// ---------------------------------------------------------------------
// Initialize the Discord Client
// ---------------------------------------------------------------------
// Intents required:
//  - Guilds: basic guild data, channels, roles
//  - GuildMembers: required for welcome/goodbye/auto-role (PRIVILEGED — must be enabled in Dev Portal)
//  - GuildMessages: required to receive message content events
//  - MessageContent: required to read message text for commands/automod (PRIVILEGED)
//  - GuildModeration: ban/kick related events
//  - GuildVoiceStates: voice activity tracking for quests
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.DirectMessages
  ],
  partials: [Partials.Message, Partials.Channel, Partials.GuildMember, Partials.Reaction]
});

container.register('client', client);

const { startApiServer } = require('./api');

(async () => {
  try {
    // v6.22: if the local DB was wiped by a redeploy (Wispbyte replaces
    // the server files with a fresh repo copy on every push), restore the
    // latest Discord backup BEFORE the database initialises — otherwise
    // init() creates a fresh empty DB and the data is lost. Never throws;
    // a failed restore just boots fresh like today.
    try {
      const discordBackup = require('./utils/discordBackup');
      const res = await discordBackup.restoreFromDiscordIfNeeded();
      if (res.restored) {
        console.log(`[Startup] Restored database from Discord backup (message ${res.messageId}, ${res.bytes} bytes, ${res.tables} tables).`);
      } else {
        console.log(`[Startup] No Discord restore needed/available (${res.reason}).`);
      }
    } catch (err) {
      console.warn('[Startup] Discord restore check failed, booting fresh:', err.message);
    }

    // Initialize WebAssembly sql.js database first
    await database.init();

    // Start 6-hour automatic database backup worker
    const backupManager = require('./utils/backupManager');
    backupManager.startAutoBackupWorker(6);

    // Ensure data files exist (fresh deployments won't crash)
    database.ensureDataFiles();
    migrate();

    // Start Dashboard REST API Server
    const apiServer = startApiServer(process.env.API_PORT || 3001);
    container.register('apiServer', apiServer);

    // Load commands and events
    loadEvents(client);
    loadPlugins(client);

    // Initialize Quest Engine & Generator
    questEngine.init(client);
    questGenerator.startRotationWorker(client);

    // Centralized entity resolvers
    const resolveGuild = async (guildId) => {
      return client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    };

    const resolveUser = async (userId) => {
      if (!userId) return null;
      return client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
    };

    // Register global Level Up notification subscriber
    //
    // v5: this is the SINGLE level-up announcement path. It posts ONE public
    // message via XpService.sendLevelUpNotification, which resolves the
    // channel named 'level-up' when no level-up channel ID is configured
    // (and dedupes repeat fires for the same level). Previously this
    // subscriber ALSO posted via notificationService.sendAnnouncement while
    // awardXp posted via XpService directly — and awardXp published the
    // event twice — so a level-up could produce several messages.
    eventBus.subscribe('userLevelUp', async ({ guildId, userId, oldLevel, newLevel, xp }) => {
      console.log(`[TRACE] Event Received: userLevelUp. guildId: ${guildId}, userId: ${userId}, oldLevel: ${oldLevel}, newLevel: ${newLevel}`);
      try {
        const { XpService } = require('./plugins/economy/services/XpService');
        const result = await XpService.sendLevelUpNotification(guildId, userId, newLevel, oldLevel);
        if (result && result.success) {
          console.log(`[TRACE] Level-up announcement sent to channel ${result.channelId}`);
        } else if (result && result.deduped) {
          console.log(`[TRACE] Level-up announcement deduped for user ${userId} (Level ${newLevel})`);
        } else {
          console.log(`[TRACE] Level-up announcement skipped (no #level-up channel found or notifications disabled)`);
        }

        // Dispatch level rewards (Coins, Roles, Items, Badges) — once.
        // oldLevel is passed so a jump of two levels pays both tiers.
        const guild = await resolveGuild(guildId);
        const user = await resolveUser(userId);
        if (guild && user) {
          await XpService.processLevelUpRewards(guild, user, newLevel, oldLevel);
        }
      } catch (err) {
        console.log('[TRACE] Error in userLevelUp subscriber:', err);
        errorManager.log(err, 'eventBus_userLevelUp_handler');
      }
    });

    eventBus.subscribe('economyLog', async ({ guildId, type, userId, amount, context }) => {
      console.log(`[TRACE] Event Received: economyLog. Type: ${type}, Guild: ${guildId}, User: ${userId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) {
          console.log(`[TRACE] Guild ${guildId} not found/resolved. Returning.`);
          return;
        }
        console.log(`[TRACE] Config Loaded for guild: ${guild.name}`);
        const user = await resolveUser(userId);
        if (!user) {
          console.log(`[TRACE] User ${userId} not found/resolved. Returning.`);
          return;
        }
        console.log(`[TRACE] Notification Received: Calling notificationService.sendEconomyLog`);
        const result = await notificationService.sendEconomyLog(guild, type, user, amount, context);
        if (result) {
          console.log(`[TRACE] Message Sent: Economy log message ID ${result.id}`);
        } else {
          console.log(`[TRACE] Message Skipped/Failed in NotificationService`);
        }
      } catch (err) {
        console.log('[TRACE] Error in economyLog subscriber:', err);
        errorManager.log(err, 'eventBus_economyLog_handler');
      }
    });

    eventBus.subscribe('adminLog', async ({ guildId, type, adminId, targetId, context }) => {
      console.log(`[TRACE] Event Received: adminLog. Type: ${type}, Guild: ${guildId}, Admin: ${adminId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) {
          console.log(`[TRACE] Guild ${guildId} not found/resolved. Returning.`);
          return;
        }
        console.log(`[TRACE] Config Loaded for guild: ${guild.name}`);
        const admin = await resolveUser(adminId);
        if (!admin) {
          console.log(`[TRACE] Admin ${adminId} not found/resolved. Returning.`);
          return;
        }
        const target = targetId ? await resolveUser(targetId) : null;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendAdminLog`);
        const result = await notificationService.sendAdminLog(guild, type, admin, target, context);
        if (result) {
          console.log(`[TRACE] Message Sent: Admin log message ID ${result.id}`);
        } else {
          console.log(`[TRACE] Message Skipped/Failed in NotificationService`);
        }
      } catch (err) {
        console.log('[TRACE] Error in adminLog subscriber:', err);
        errorManager.log(err, 'eventBus_adminLog_handler');
      }
    });

    eventBus.subscribe('questComplete', async ({ guildId, userId, questName, reward }) => {
      console.log(`[TRACE] Event Received: questComplete. Guild: ${guildId}, User: ${userId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        const user = await resolveUser(userId);
        if (!user) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendQuestNotification`);
        const result = await notificationService.sendQuestNotification(guild, 'quest_complete', user, { reward: `${questName} (Reward: ${reward})` });
        if (result) console.log(`[TRACE] Message Sent: Quest Complete ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in questComplete subscriber:', err);
      }
    });

    eventBus.subscribe('achievementUnlock', async ({ guildId, userId, achievementId, reward }) => {
      console.log(`[TRACE] Event Received: achievementUnlock. Guild: ${guildId}, User: ${userId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        const user = await resolveUser(userId);
        if (!user) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendAchievement`);
        const result = await notificationService.sendAchievement(guild, achievementId, user, { reward });
        if (result) console.log(`[TRACE] Message Sent: Achievement Unlock ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in achievementUnlock subscriber:', err);
      }
    });

    eventBus.subscribe('rareDrop', async ({ guildId, userId, itemName, reward }) => {
      console.log(`[TRACE] Event Received: rareDrop. Guild: ${guildId}, User: ${userId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        const user = await resolveUser(userId);
        if (!user) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendRareDrop`);
        const result = await notificationService.sendRareDrop(guild, itemName, user, { reward });
        if (result) console.log(`[TRACE] Message Sent: Rare Drop ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in rareDrop subscriber:', err);
      }
    });

    eventBus.subscribe('shopPurchase', async ({ guildId, userId, itemName, cost, reward }) => {
      console.log(`[TRACE] Event Received: shopPurchase. Guild: ${guildId}, User: ${userId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        const user = await resolveUser(userId);
        if (!user) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendShopNotification`);
        const result = await notificationService.sendShopNotification(guild, itemName, user, { reward });
        if (result) console.log(`[TRACE] Message Sent: Shop Purchase ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in shopPurchase subscriber:', err);
      }
    });

    eventBus.subscribe('tradeComplete', async ({ guildId, senderId, receiverId, amount, reason }) => {
      console.log(`[TRACE] Event Received: tradeComplete. Guild: ${guildId}, Sender: ${senderId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        const sender = await resolveUser(senderId);
        if (!sender) return;
        const receiver = await resolveUser(receiverId);
        const receiverTag = receiver ? receiver.toString() : `<@${receiverId}>`;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendEconomyLog`);
        const result = await notificationService.sendEconomyLog(guild, 'trade', sender, amount, { target: receiverTag, reason });
        if (result) console.log(`[TRACE] Message Sent: Trade Complete ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in tradeComplete subscriber:', err);
      }
    });

    eventBus.subscribe('leaderboardUpdate', async ({ guildId, type, reward }) => {
      console.log(`[TRACE] Event Received: leaderboardUpdate. Guild: ${guildId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendLeaderboard`);
        const result = await notificationService.sendLeaderboard(guild, type, { reward });
        if (result) console.log(`[TRACE] Message Sent: Leaderboard Update ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in leaderboardUpdate subscriber:', err);
      }
    });

    eventBus.subscribe('eventUpdate', async ({ guildId, type, reward }) => {
      console.log(`[TRACE] Event Received: eventUpdate. Guild: ${guildId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendEvent`);
        const result = await notificationService.sendEvent(guild, type, { reward });
        if (result) console.log(`[TRACE] Message Sent: Event Update ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in eventUpdate subscriber:', err);
      }
    });

    eventBus.subscribe('inventoryUpdate', async ({ guildId, userId, itemId, quantity, action }) => {
      console.log(`[TRACE] Event Received: inventoryUpdate. Guild: ${guildId}, User: ${userId}`);
      try {
        const guild = await resolveGuild(guildId);
        if (!guild) return;
        const user = await resolveUser(userId);
        if (!user) return;
        console.log(`[TRACE] Notification Received: Calling notificationService.sendEconomyLog`);
        const result = await notificationService.sendEconomyLog(guild, 'inventory_item', user, quantity, { item: itemId, quantity, action });
        if (result) console.log(`[TRACE] Message Sent: Inventory Update ID ${result.id}`);
      } catch (err) {
        console.log('[TRACE] Error in inventoryUpdate subscriber:', err);
      }
    });

    // -----------------------------------------------------------------------
    // Economy Activity Feed — privacy-safe public announcements
    // Posts ONLY the action name. Never posts amounts, balances, or stats.
    // -----------------------------------------------------------------------
    const activityFeed = container.resolve('activityFeed');

    // Daily / Weekly / Monthly reward claims
    eventBus.subscribe('economyLog', async ({ guildId, type, userId, amount }) => {
      try {
        if (!['daily_reward', 'weekly_reward', 'monthly_reward'].includes(type)) return;
        const user = await resolveUser(userId);
        if (!user) return;
        const coinSuffix = amount !== undefined ? `\n+${amount} Coins` : '';
        const messages = {
          daily_reward:   `📅 ${user} claimed their Daily Reward!${coinSuffix}`,
          weekly_reward:  `🎉 ${user} claimed their Weekly Reward!${coinSuffix}`,
          monthly_reward: `🏆 ${user} claimed their Monthly Reward!${coinSuffix}`
        };
        await activityFeed.post(guildId, messages[type]);
      } catch (err) {
        console.error('[ActivityFeed] Error in economyLog feed subscriber:', err.message);
      }
    });

    // Shop purchase
    eventBus.subscribe('shopPurchase', async ({ guildId, userId, itemName }) => {
      try {
        const user = await resolveUser(userId);
        if (!user) return;
        const name = itemName || 'an item';
        await activityFeed.post(guildId, `🛒 ${user} purchased **${name}**.`);
      } catch (err) {
        console.error('[ActivityFeed] Error in shopPurchase feed subscriber:', err.message);
      }
    });

    // Quest completion
    eventBus.subscribe('questComplete', async ({ guildId, userId, questName, isSocial }) => {
      try {
        const user = await resolveUser(userId);
        if (!user) return;
        const name = questName || 'a quest';
        const emoji = isSocial ? '🎯' : '⚔️';
        await activityFeed.post(guildId, `${emoji} ${user} completed **${name}**.`);
      } catch (err) {
        console.error('[ActivityFeed] Error in questComplete feed subscriber:', err.message);
      }
    });

    // Level up
    eventBus.subscribe('userLevelUp', async ({ guildId, userId, newLevel }) => {
      try {
        const user = await resolveUser(userId);
        if (!user) return;
        await activityFeed.post(guildId, `🏆 ${user} reached Level **${newLevel}**!`);
      } catch (err) {
        console.error('[ActivityFeed] Error in userLevelUp feed subscriber:', err.message);
      }
    });

    // v6.22: graceful shutdown — Docker/Wispbyte sends SIGTERM on
    // stop/restart. Flush the DB and upload one last Discord backup so
    // the next boot restores it, capped at 8s so shutdown never hangs.
    let shuttingDown = false;
    const gracefulShutdown = async (signal) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`[Shutdown] ${signal} received — saving database and uploading a final backup...`);
      try { database.sqlite.save(); } catch (err) {
        console.warn('[Shutdown] DB flush failed:', err.message);
      }
      try {
        const discordBackup = require('./utils/discordBackup');
        const res = await discordBackup.uploadNow(client);
        console.log(`[Shutdown] Final backup: ${res.ok ? `uploaded (message ${res.messageId})` : `skipped (${res.reason})`}.`);
      } catch (err) {
        console.warn('[Shutdown] Final backup failed:', err.message);
      }
      process.exit(0);
    };
    process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.once('SIGINT', () => gracefulShutdown('SIGINT'));

    // Global safety nets
    process.on('unhandledRejection', (reason) => {
      errorManager.log(reason instanceof Error ? reason : new Error(String(reason)), 'process_unhandledRejection');
    });

    process.on('uncaughtException', (err) => {
      errorManager.log(err, 'process_uncaughtException');
    });

    // Login
    client.login(process.env.DISCORD_TOKEN).catch((err) => {
      console.error('[Startup] Failed to log in to Discord. Check your DISCORD_TOKEN.', err.message);
      process.exit(1);
    });
  } catch (initErr) {
    console.error('[Startup] Critical error during bootstrap:', initErr);
    process.exit(1);
  }
})();
