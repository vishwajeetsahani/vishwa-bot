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

    // Run expiration check every 1 minute (60,000 ms)
    scheduler.schedule('vip-expiry-worker', 60 * 1000, async () => {
      await this.checkExpirations(client);
    }, true); // Run immediately on startup
  }

  /**
   * Queries the database for expired memberships and processes each.
   * @param {import('discord.js').Client} client
   */
  async checkExpirations(client) {
    try {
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
