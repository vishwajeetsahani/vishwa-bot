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
  async execute(client) {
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

    // Start Economy Board Worker (v6.17, 1 hour, edits the board in #daily)
    const economyPanel = container.has('economyPanel') ? container.resolve('economyPanel') : require('../plugins/economy/services/EconomyPanel');
    if (economyPanel && typeof economyPanel.startSchedulerWorker === 'function') {
      economyPanel.startSchedulerWorker(client);
    }

    // Start Daily / Quest Reminder Worker (v6.17, sweep every 30 min,
    // posts at most once per guild interval — default 2 hours)
    try {
      const reminderService = require('../plugins/economy/services/ReminderService');
      if (reminderService && typeof reminderService.startSchedulerWorker === 'function') {
        reminderService.startSchedulerWorker(client);
      }
    } catch (err) {
      console.error('[Ready] Reminder worker failed to start:', err.message);
    }

    // v6.27: the timed board-repost worker (v6.19 — 30-min sweep,
    // fresh board + pin at most once per 2h) is REMOVED. It was the
    // spam the user reported (48 board messages + 48 pin notices a
    // day across the 4 board channels). Boards now refresh silently
    // in place (hourly workers above) and repost fresh ONLY after
    // 5 real activity messages, via BoardRepostService.onMessage
    // (plugins/economy/events/boardMessageCounter.js). No worker
    // to start here anymore.

    // Start Discord Database Backup Worker (v6.22, hourly upload of
    // data/vishwa.db to the private #vishwa-backups channel, so a
    // redeploy wipe is healed from the latest Discord backup on boot)
    try {
      const discordBackup = require('../utils/discordBackup');
      if (discordBackup && typeof discordBackup.startSchedulerWorker === 'function') {
        discordBackup.startSchedulerWorker(client);
      }
    } catch (err) {
      console.error('[Ready] Discord backup worker failed to start:', err.message);
    }

    // Start Fun Worker (v6.31 jokes + quiz; v6.40: no scheduled jokes
    // any more — quiz every 20–30 min in #quiz + lootbox drops in
    // #general, Vyntrix Plays only). First quiz 20–30 min after boot.
    try {
      const funService = require('../plugins/community/services/FunService');
      if (funService && typeof funService.start === 'function') {
        funService.start(client);
      }
    } catch (err) {
      console.error('[Ready] Fun worker failed to start:', err.message);
    }

    // Resume active giveaways (v6.38) — re-schedules the end timer
    // for every giveaway that was still running when the bot stopped,
    // so a deploy mid-giveaway does not kill it. One that already
    // ended while the bot was down ends immediately.
    try {
      const giveawayService = require('../plugins/community/services/GiveawayService');
      if (giveawayService && typeof giveawayService.resumeAll === 'function') {
        await giveawayService.resumeAll(client);
      }
    } catch (err) {
      console.error('[Ready] Giveaway resume failed:', err.message);
    }

    // Start YouTube Auto-Notifier (v6.11) — polls the @vyntrixplays RSS
    // feed every 15 min and posts new videos to #youtube (fallback
    // #updates). First run seeds silently, so no old-video spam.
    try {
      const youtubeNotifier = require('../utils/youtubeNotifier');
      youtubeNotifier.start(client);
    } catch (err) {
      console.error('[Ready] YouTube notifier failed to start:', err.message);
    }

    // v6: startup self-heal — seeds the shop, refreshes the Shop and
    // Quest boards IN PLACE (adopting the pinned boards), creates the
    // auto-leaderboard message and the stat pack if missing. This is
    // what actually makes the v5 features appear live after a redeploy:
    // before v6 none of this ran on boot unless channel IDs were already
    // configured in the DB (they weren't after the DB was wiped).
    try {
      const { runStartupSync } = require('../utils/startupSync');
      await runStartupSync(client);
    } catch (err) {
      console.error('[Ready] Startup sync failed:', err.message);
    }

    // Initialize Quest Panels on startup (kept for compatibility —
    // runStartupSync above already refreshed them; this is a no-op
    // second pass if the board is already up to date).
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
