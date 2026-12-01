/**
 * startupSync.js
 * -----------------------------------------------------------------------
 * Startup self-heal (Vishwa Bot v6).
 *
 * Root cause of the live failures (30 Nov 23:01 IST): NONE of the
 * v5 boards/workers ran on startup unless a channel ID was already
 * configured in the database — and on the live server (DB wiped on
 * redeploy) nothing was configured. So after every redeploy:
 *   - the Shop Board and Quest Board were never edited (stuck on Aug),
 *   - the auto-leaderboard never created its message (name lookup
 *     failed on the stylised channel names — now fixed in channelLock),
 *   - the stat channels never existed (createDefaultPack was dashboard-
 *     only; the sweep worker only renames already-configured channels),
 *   - the shop stayed empty (VIP tier items are only seeded when
 *     vipSettings.get() is called somewhere — nothing called it on boot).
 *
 * runStartupSync(client) fixes all of that on EVERY boot, per guild,
 * each step guarded so one failure never stops the others or the boot:
 *   1. Seed the shop: vipSettings.get() (creates the VIP tier items)
 *      + sanitizeShopItems() (hides junk 'test', backfills VIP descs).
 *   2. Refresh the Shop Board in place (adopts the pinned board).
 *   3. Refresh the Quest Board in place (adopts the pinned board,
 *      live-computed next reset — never a past date).
 *   4. Update the auto-leaderboard board (creates it if missing).
 *   5. Ensure the single Members stat channel exists (v6.5: the pack
 *      is now ONE channel only — "Members: N" — the other 11 stats
 *      were retired and are deleted on boot).
 *   6. (v6.3) Turn anti-link / anti-invite / anti-spam ON.
 *   7. (v6.3) Raise guild verification level to HIGH.
 *   8. (v6.3) Ensure the persistent verify panel exists.
 *   9. (v6.3) Resolve #admin-log as the log channel if none set.
 *   10. (v6.9) Seed the MLBB-rank level-perk ladder (8 tiers, role +
 *       coins) into xp_level_rewards if missing.
 *   11. (v6.13) Ensure the single #role-pick reaction-role panel
 *       (19 pickable roles); creates the channel if missing.
 * Nothing here needs a setup command or a dashboard toggle.
 * -----------------------------------------------------------------------
 */

const container = require('./container');

function getDb() {
  return container.has('db') ? container.resolve('db') : require('./database');
}

/**
 * Run the startup self-heal for every guild the bot is in.
 * Never throws — per-guild errors are logged and skipped.
 * @param {import('discord.js').Client} client
 */
async function runStartupSync(client) {
  if (!client || !client.guilds) return;
  const db = getDb();

  for (const [guildId, guild] of client.guilds.cache) {
    // 1. Seed + clean the shop.
    try {
      if (db.vipSettings && typeof db.vipSettings.get === 'function') {
        db.vipSettings.get(guildId);
      }
      if (db.shopItems && typeof db.shopItems.sanitizeShopItems === 'function') {
        db.shopItems.sanitizeShopItems(guildId);
      }
    } catch (err) {
      console.error(`[StartupSync] Shop seed/sanitize failed for guild ${guildId}:`, err.message);
    }

    // 2. Shop Board (edits the pinned board in place, adopts it if needed).
    try {
      const shopPanel = container.has('shopPanel') ? container.resolve('shopPanel') : require('../plugins/economy/services/ShopPanel');
      if (shopPanel && typeof shopPanel.sendOrUpdatePanel === 'function') {
        await shopPanel.sendOrUpdatePanel(guildId);
      }
    } catch (err) {
      console.error(`[StartupSync] Shop Board refresh failed for guild ${guildId}:`, err.message);
    }

    // 3. Quest Board (edits the pinned board in place, adopts it if needed).
    try {
      const questPanel = container.has('questPanel') ? container.resolve('questPanel') : require('../plugins/economy/services/QuestPanel');
      if (questPanel && typeof questPanel.sendOrUpdatePanel === 'function') {
        await questPanel.sendOrUpdatePanel(guildId);
      }
    } catch (err) {
      console.error(`[StartupSync] Quest Board refresh failed for guild ${guildId}:`, err.message);
    }

    // 4. Auto-leaderboard (creates the board message if missing).
    try {
      const leaderboardService = require('../plugins/economy/services/LeaderboardService');
      if (leaderboardService && typeof leaderboardService.updateBoard === 'function') {
        await leaderboardService.updateBoard(client, guildId);
      }
    } catch (err) {
      console.error(`[StartupSync] Leaderboard board failed for guild ${guildId}:`, err.message);
    }

    // 5. Stat channel (v6.5: only the single "Members: N" channel; the
    //    other 11 stats are retired and deleted on boot if present).
    try {
      const { StatChannelService } = require('../plugins/community/services/StatChannelService');
      if (StatChannelService && typeof StatChannelService.ensureDefaultPack === 'function') {
        await StatChannelService.ensureDefaultPack(guildId, client);
      }
    } catch (err) {
      console.error(`[StartupSync] Stat pack failed for guild ${guildId}:`, err.message);
    }

    // 6. Anti-Link / Anti-Invite / Anti-Spam ON by default (v6.3).
    //    The DB migration turns existing guilds on once; this self-heal
    //    keeps them on after every boot/redeploy. NOTE: this means
    //    /antilink false is re-enabled on the next boot — that is
    //    deliberate while the user wants the server locked down; if he
    //    later wants a real off-switch, add a separate flag.
    try {
      const cfg = db.configs.get(guildId);
      const updates = {};
      if (!cfg.antiLink) updates.antiLink = true;
      if (!cfg.antiInvite) updates.antiInvite = true;
      if (!cfg.antiSpam) updates.antiSpam = true;
      if (Object.keys(updates).length > 0) {
        db.configs.update(guildId, updates);
        console.log(`[StartupSync] AutoMod enabled for guild ${guildId}:`, Object.keys(updates).join(', '));
      }
    } catch (err) {
      console.error(`[StartupSync] AutoMod enable failed for guild ${guildId}:`, err.message);
    }

    // 7. Guild verification level HIGH (v6.3): Discord's own gate —
    //    members need a verified email + 5 min on Discord before they
    //    can send messages. Stops fresh-browser / unverified accounts.
    try {
      const { ensureGuildVerificationLevel } = require('./verificationService');
      await ensureGuildVerificationLevel(guild);
    } catch (err) {
      console.error(`[StartupSync] Verification level failed for guild ${guildId}:`, err.message);
    }

    // 8. Verify panel (v6.3): one persistent "✅ Verify Me" message in
    //    #verify (else #general), adopted in place, never duplicated.
    try {
      const { ensureVerifyPanel } = require('./verificationService');
      await ensureVerifyPanel(client, guild);
    } catch (err) {
      console.error(`[StartupSync] Verify panel failed for guild ${guildId}:`, err.message);
    }

    // 9. Log channel: resolve #admin-log by name if none configured,
    //    so AutoMod/verify logs have somewhere to go.
    try {
      const cfg = db.configs.get(guildId);
      if (!cfg.logChannel) {
        const { findChannelByName } = require('./channelLock');
        const adminLog = findChannelByName(guild, 'admin-log');
        if (adminLog) {
          db.configs.update(guildId, { logChannel: adminLog.id });
          console.log(`[StartupSync] Log channel resolved to #${adminLog.name} in guild ${guildId}.`);
        }
      }
    } catch (err) {
      console.error(`[StartupSync] Log channel resolve failed for guild ${guildId}:`, err.message);
    }

    // 10. Level-perk ladder: seed the 8 MLBB-rank tiers (role + coins)
    //     into xp_level_rewards if missing — idempotent, so a DB wipe
    //     re-seeds the ladder on the next boot.
    try {
      const { XpService } = require('../plugins/economy/services/XpService');
      if (XpService && typeof XpService.ensureLevelPerkLadder === 'function') {
        XpService.ensureLevelPerkLadder(guildId);
      }
    } catch (err) {
      console.error(`[StartupSync] Level-perk ladder seed failed for guild ${guildId}:`, err.message);
    }

    // 11. Role-pick panels (v6.14): one #role-pick channel with THREE
    //     reaction-role panels (Games / MLBB Roles / Ping Roles).
    //     Creates the channel if missing, adopts the panels in place,
    //     never duplicates; deletes the old v6.13 combined panel.
    try {
      const { ensureRolePickPanel } = require('./reactionRoles');
      await ensureRolePickPanel(client, guild);
    } catch (err) {
      console.error(`[StartupSync] Role-pick panel failed for guild ${guildId}:`, err.message);
    }

    // 12. (v6.17) Economy Board in #daily: adopts the July 2026 board
    //     in place (it had no refresh timer and no by-name fallback,
    //     so it sat stale for months) and refreshes it; posts a fresh
    //     one if none exists. The hourly worker keeps it fresh after.
    try {
      const economyPanel = container.has('economyPanel') ? container.resolve('economyPanel') : require('../plugins/economy/services/EconomyPanel');
      if (economyPanel && typeof economyPanel.sendOrUpdatePanel === 'function') {
        await economyPanel.sendOrUpdatePanel(guildId);
      }
    } catch (err) {
      console.error(`[StartupSync] Economy Board refresh failed for guild ${guildId}:`, err.message);
    }

    // 13. (v6.17) Analytics report in #member-stats: adopts the July
    //     2026 report in place (or creates one) so the 30s worker has
    //     something to edit again. Nothing to do if it is already live.
    try {
      const { AnalyticsReportService } = require('../plugins/community/services/AnalyticsReportService');
      if (AnalyticsReportService && typeof AnalyticsReportService.ensureAnalyticsReport === 'function') {
        await AnalyticsReportService.ensureAnalyticsReport(client, guild);
      }
    } catch (err) {
      console.error(`[StartupSync] Analytics report ensure failed for guild ${guildId}:`, err.message);
    }

    console.log(`[StartupSync] Guild ${guild.name || guildId}: shop seeded, boards refreshed, leaderboard + stat pack checked.`);
  }
}

module.exports = { runStartupSync };
