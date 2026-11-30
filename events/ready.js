/**
 * ready.js
 * -----------------------------------------------------------------------
 * Fires once when the bot successfully logs in and is ready to operate.
 * Sets the bot's presence/activity and logs startup info to console.
 * -----------------------------------------------------------------------
 */

const { ActivityType } = require('discord.js');
const container = require('../utils/container');

module.exports = {
  name: 'ready',
  once: true,
  /**
   * @param {import('discord.js').Client} client
   */
  execute(client) {
    console.log('========================================');
    console.log(`  Vishwa Bot is online!`);
    console.log(`  Logged in as: ${client.user.tag}`);
    console.log(`  Serving ${client.guilds.cache.size} guild(s)`);
    console.log('========================================');

    // Set a simple rotating-style presence (static here, but easy to extend)
    client.user.setPresence({
      activities: [
        {
          name: `${client.guilds.cache.size} servers | /help`,
          type: ActivityType.Watching
        }
      ],
      status: 'online'
    });

    // Register slash commands dynamically on startup
    const slashCommands = Array.from(client.commands.values())
      .filter(cmd => cmd.data)
      .map(cmd => cmd.data.toJSON());

    if (slashCommands.length > 0) {
      console.log(`[Slash Commands] Registering ${slashCommands.length} commands...`);
      client.application.commands.set(slashCommands)
        .then(() => console.log(`[Slash Commands] Successfully registered ${slashCommands.length} global commands.`))
        .catch((err) => console.error('[Slash Commands] Failed to register global commands:', err));
    }

    // Start Phase 4 XP & Voice Reward Worker
    const { XpService } = require('../plugins/economy/services/XpService');
    XpService.startVoiceWorker(client);

    // Start Phase 5 Statistics Channel Batch Worker
    const { StatChannelService } = require('../plugins/community/services/StatChannelService');
    StatChannelService.startSchedulerWorker(client);

    // Start Analytics Reports Scheduled Worker
    const { AnalyticsReportService } = require('../plugins/community/services/AnalyticsReportService');
    AnalyticsReportService.startSchedulerWorker(client);

    // Start Shop Panel Auto-Refresh Scheduler
    const shopPanel = container.has('shopPanel') ? container.resolve('shopPanel') : require('../plugins/economy/services/ShopPanel');
    if (shopPanel) {
      shopPanel.startSchedulerWorker(client);
    }

    // Start VIP Expiry Scheduler Worker
    const vipService = container.has('vipService') ? container.resolve('vipService') : require('../plugins/economy/services/VipService');
    if (vipService) {
      vipService.startSchedulerWorker(client);
    }

    // Start Auto-Leaderboard Worker (1 hour, edits one board message in #leaderboard)
    const leaderboardService = require('../plugins/economy/services/LeaderboardService');
    if (leaderboardService) {
      leaderboardService.startSchedulerWorker(client);
    }

    // Initialize Quest Panels on startup
    const questPanel = container.has('questPanel') ? container.resolve('questPanel') : null;
    if (questPanel) {
      console.log('[QuestPanel] Initializing and updating quest panels for all guilds...');
      client.guilds.cache.forEach(guild => {
        questPanel.sendOrUpdatePanel(guild.id).catch(err => {
          console.error(`[QuestPanel] Failed to initialize panel for guild ${guild.id}:`, err);
        });
      });
    }
  }
};
