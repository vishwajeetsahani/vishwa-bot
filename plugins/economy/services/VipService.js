/**
 * VipService.js
 * -----------------------------------------------------------------------
 * VIP Membership Service (Vishwa Bot)
 *
 * Automatically monitors, updates, and handles VIP memberships,
 * roles, profiles, and expirations.
 * -----------------------------------------------------------------------
 */

'use strict';

const db = require('../../../utils/database');
const container = require('../../../utils/container');

class VipService {
  /**
   * Starts the recurring expiration scheduler worker.
   * @param {import('discord.js').Client} client
   */
  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) {
      console.warn('[VipService] Scheduler service not found in container. Expiration checks will not run automatically.');
      return;
    }

    // v6.20: heal missing VIP role links on boot (and on every expiry
    // tick, cheaply) — the DB is wiped on redeploy, so vipSettings role
    // IDs come back null while the roles still exist in Discord. Without
    // this, VIP purchases would charge coins and grant no role.
    this.resolveVipRoles(client).catch(() => null);

    // v6.20: temp-role expiry worker lives here so no other boot file
    // needs editing — same scheduler, same 1-minute cadence.
    try {
      const tempRoleService = require('./TempRoleService');
      tempRoleService.startSchedulerWorker(client);
    } catch (e) {
      console.warn('[VipService] TempRoleService worker could not start:', e.message);
    }

    // Run expiration check every 1 minute (60,000 ms)
    scheduler.schedule('vip-expiry-worker', 60 * 1000, async () => {
      await this.checkExpirations(client);
    }, true); // Run immediately on startup
  }

  /**
   * v6.20: fill in any VIP tier role ID that is null by finding the role
   * with the tier's exact name in the guild (case-insensitive, exactly
   * one match). Only touches tiers whose role ID is missing, and only
   * persists when a match is found. Re-reading the settings afterwards
   * re-seeds the tier shop items with the resolved role IDs.
   * @param {import('discord.js').Client} client
   */
  async resolveVipRoles(client) {
    const TIERS = [
      { key: 'vipRoleId', name: 'VIP' },
      { key: 'vipPlusRoleId', name: 'VIP+' },
      { key: 'mvpRoleId', name: 'MVP' },
      { key: 'eliteRoleId', name: 'Elite' },
      { key: 'legendRoleId', name: 'Legend' }
    ];
    for (const [, guild] of client.guilds.cache) {
      try {
        const settings = db.vipSettings.get(guild.id);
        const missing = TIERS.filter(t => !settings[t.key]);
        if (missing.length === 0) continue;
        const updates = {};
        for (const tier of missing) {
          const matches = guild.roles.cache.filter(
            r => r.name.trim().toLowerCase() === tier.name.toLowerCase()
          );
          if (matches.size === 1) {
            updates[tier.key] = matches.first().id;
          }
        }
        if (Object.keys(updates).length > 0) {
          db.vipSettings.update(guild.id, updates);
          // Re-reading re-seeds the tier shop items with the new role IDs.
          db.vipSettings.get(guild.id);
          console.log(`[VipService] Resolved VIP role IDs by name in guild ${guild.id}:`, updates);
        }
      } catch (err) {
        console.error(`[VipService] Failed to resolve VIP roles in guild ${guild.id}:`, err.message);
      }
    }
  }

  /**
   * Queries the database for expired memberships and processes each.
   * @param {import('discord.js').Client} client
   */
  async checkExpirations(client) {
    try {
      // v6.20: re-run the role resolve each tick (early-returns when all
      // five IDs are set) so roles created after boot still get linked.
      await this.resolveVipRoles(client).catch(() => null);
      const expiredMemberships = db.userVipMemberships.getActiveExpiredMemberships();
      if (expiredMemberships.length === 0) return;

      console.log(`[VipService] Found ${expiredMemberships.length} expired VIP memberships.`);

      for (const membership of expiredMemberships) {
        try {
          await this.expireMembership(client, membership.guildId, membership.userId, membership.vipTier);
        } catch (err) {
          console.error(`[VipService] Failed to expire membership for user ${membership.userId} in guild ${membership.guildId}:`, err);
        }
      }
    } catch (err) {
      console.error('[VipService] Error during expiration checks:', err);
    }
  }

  /**
   * Processes the expiration of a VIP membership.
   * @param {import('discord.js').Client} client
   * @param {string} guildId
   * @param {string} userId
   * @param {number} vipTier
   */
  async expireMembership(client, guildId, userId, vipTier) {
    console.log(`[VipService] Expiring VIP membership for user ${userId} in guild ${guildId} (Tier ${vipTier}).`);

    // 1. Mark membership as inactive in database
    db.userVipMemberships.updateStatus(guildId, userId, false);

    // 2. Set VIP tier to 0 in economy
    db.economy.updateVipTier(guildId, userId, 0);

    // 3. Remove VIP rank item from inventory
    db.sqlite.prepare('DELETE FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id LIKE "vip_role_tier_%"').run(guildId, userId);

    // 4. Remove VIP role from member on Discord
    try {
      const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
      if (guild) {
        const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
        if (member) {
          const vipSettings = db.vipSettings.get(guildId);
          const allVipRoleIds = [
            vipSettings.vipRoleId,
            vipSettings.vipPlusRoleId,
            vipSettings.mvpRoleId,
            vipSettings.eliteRoleId,
            vipSettings.legendRoleId
          ].filter(Boolean);

          for (const roleId of allVipRoleIds) {
            if (member.roles.cache.has(roleId)) {
              await member.roles.remove(roleId).catch(err => {
                console.error(`[VipService] Failed to remove role ${roleId} from user ${userId} in guild ${guildId}:`, err.message);
              });
            }
          }
        }
      }
    } catch (roleErr) {
      console.error(`[VipService] Discord role cleanup failed for user ${userId} in guild ${guildId}:`, roleErr.message);
    }

    // 5. Send Activity Feed Notification
    try {
      const activityFeed = container.has('activityFeed') ? container.resolve('activityFeed') : null;
      if (activityFeed) {
        await activityFeed.post(guildId, `⏳ **<@${userId}>**'s VIP membership has expired.`);
      }
    } catch (feedErr) {
      console.error(`[VipService] Failed to post activity feed notification for user ${userId} in guild ${guildId}:`, feedErr.message);
    }
  }
}

module.exports = new VipService();
