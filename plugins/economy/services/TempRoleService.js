/**
 * TempRoleService.js
 * -----------------------------------------------------------------------
 * Temporary-role expiry service (Vishwa Bot).
 *
 * Shop items with rewardType 'temp_role' and a duration grant a Discord
 * role that must be REMOVED again when the duration runs out. Previously
 * deliverReward added the role and nothing ever removed it, so a
 * "temporary" role was permanent. This service records each grant and a
 * 1-minute worker removes expired roles (same pattern as VipService).
 *
 * Duration unit: DAYS (consistent with vipDurationDays). A duration of
 * 0 / missing means "no expiry configured" and the role is left alone.
 * -----------------------------------------------------------------------
 */

'use strict';

const db = require('../../../utils/database');
const container = require('../../../utils/container');

class TempRoleService {
  /** Record a temporary role grant. durationDays > 0 only. */
  recordGrant(guildId, userId, roleId, itemId, durationDays) {
    if (!durationDays || durationDays <= 0) return null;
    const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const row = db.sqlite.prepare(`
      INSERT INTO temp_role_grants (guild_id, user_id, role_id, item_id, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(guildId, userId, roleId, itemId, expiresAt);
    return { id: row.lastInsertRowid, guildId, userId, roleId, itemId, expiresAt };
  }

  /** Remove one expired grant: delete the row, remove the Discord role. */
  async expireGrant(client, grant) {
    db.sqlite.prepare('DELETE FROM temp_role_grants WHERE id = ?').run(grant.id);
    try {
      const guild = client.guilds.cache.get(grant.guild_id)
        || await client.guilds.fetch(grant.guild_id).catch(() => null);
      if (!guild) return;
      const member = guild.members.cache.get(grant.user_id)
        || await guild.members.fetch(grant.user_id).catch(() => null);
      if (member && member.roles.cache.has(grant.role_id)) {
        await member.roles.remove(grant.role_id).catch(err => {
          console.error(`[TempRoleService] Failed to remove expired temp role ${grant.role_id} from ${grant.user_id}:`, err.message);
        });
      }
    } catch (err) {
      console.error('[TempRoleService] Error expiring temp role grant:', err.message);
    }
  }

  /** Process every grant whose expiry has passed. */
  async checkExpirations(client) {
    try {
      const expired = db.sqlite.prepare(
        'SELECT * FROM temp_role_grants WHERE expires_at <= ?'
      ).all(new Date().toISOString());
      if (expired.length === 0) return;
      console.log(`[TempRoleService] Found ${expired.length} expired temp role grant(s).`);
      for (const grant of expired) {
        try { await this.expireGrant(client, grant); } catch (err) {
          console.error('[TempRoleService] Failed to expire grant:', err.message);
        }
      }
    } catch (err) {
      console.error('[TempRoleService] Error during expiration checks:', err);
    }
  }

  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) {
      console.warn('[TempRoleService] Scheduler service not found in container. Temp-role expiration checks will not run automatically.');
      return;
    }
    scheduler.schedule('temp-role-expiry-worker', 60 * 1000, async () => {
      await this.checkExpirations(client);
    }, true); // Run immediately on startup
  }
}

module.exports = new TempRoleService();
