/**
 * ActivityFeedService.js
 * -----------------------------------------------------------------------
 * Economy Activity Feed Service (Vishwa Bot)
 *
 * Posts privacy-safe, plain-text activity announcements to a configured
 * guild channel whenever an economy action occurs.
 *
 * PRIVACY CONTRACT:
 *   - This service only ever receives a pre-formatted string message.
 *   - It NEVER receives coin amounts, balances, reward values, or any
 *     personal financial statistics.
 *   - The message always describes only the action taken (e.g. "claimed
 *     Daily Reward") and never the outcome (e.g. "+250 Coins").
 * -----------------------------------------------------------------------
 */

'use strict';

const container = require('./container');
const database  = require('./database');

class ActivityFeedService {
  constructor() {
    this.postsCount = 0;
  }

  /**
   * Resolves the database instance from the container or falls back to
   * the direct database module (consistent with all other services).
   * @returns {object}
   */
  _getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  /**
   * Resolves the Discord client from the service container.
   * @returns {import('discord.js').Client|null}
   */
  _getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /**
   * Posts a privacy-safe activity message to the guild's configured
   * Economy Activity Feed channel, if one is configured and the feed
   * is enabled.
   *
   * This method is fire-and-forget — it never throws. All errors are
   * logged and swallowed so a feed failure never disrupts bot operation.
   *
   * @param {string} guildId   The Discord guild ID.
   * @param {string} message   A pre-formatted, privacy-safe message string.
   *                           Must NOT contain coin amounts or balances.
   */
  async post(guildId, message) {
    try {
      const db     = this._getDb();
      const client = this._getClient();

      if (!client || !guildId || !message) return;

      // 1. Load guild config
      const config = db.guildConfigs.get(guildId);
      if (!config) return;

      // 2. Check feed is enabled
      if (config.economyActivityFeedEnabled === false || config.economyActivityFeedEnabled === 0) {
        return;
      }

      // 3. Resolve configured channel
      const channelId = config.economyActivityChannel;
      if (!channelId) return;

      let channel = client.channels.cache.get(channelId);
      if (!channel) {
        channel = await client.channels.fetch(channelId).catch(() => null);
      }

      if (!channel || typeof channel.send !== 'function') {
        console.warn(`[ActivityFeed] Configured activity channel ${channelId} not found for guild ${guildId}.`);
        return;
      }

      // 4. Confirm channel belongs to this guild
      if (channel.guildId && channel.guildId !== guildId) {
        console.warn(`[ActivityFeed] Channel ${channelId} does not belong to guild ${guildId}. Skipping.`);
        return;
      }

      // 5. Check bot permissions
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const botMember = guild.members.me;
        if (botMember) {
          const perms = channel.permissionsFor(botMember);
          if (perms && !perms.has('SendMessages')) {
            console.warn(`[ActivityFeed] Missing SendMessages permission in channel ${channel.name} (guild ${guildId}).`);
            return;
          }
        }
      }

      // 6. Post or Compile message
      const autoRepost = !!config.economyActivityAutoRepost;
      if (!autoRepost) {
        await channel.send({ content: message, allowedMentions: { parse: ['users'] } });
        this.postsCount++;
        return;
      }

      // Auto Repost Behavior: Compile events in a single message
      const threshold = parseInt(config.economyActivityRepostThreshold) || 25;
      const deletePrev = !!config.economyActivityDeletePrevious;

      let cache = [];
      try {
        cache = JSON.parse(config.economyActivityCache || '[]');
      } catch (e) {
        cache = [];
      }

      cache.push(message);

      let panelRecord = db.persistentPanels.get(guildId, 'activity_feed');
      let feedMsgId = panelRecord ? panelRecord.messageId : null;
      let feedMsg = null;

      if (feedMsgId) {
        feedMsg = await channel.messages.fetch(feedMsgId).catch(() => null);
      }

      const formattedContent = cache.join('\n');

      if (cache.length >= threshold || !feedMsg) {
        // Post a fresh message
        const newMsg = await channel.send({ content: formattedContent, allowedMentions: { parse: ['users'] } });
        
        // Delete previous if enabled and exists
        if (feedMsg && deletePrev) {
          await feedMsg.delete().catch(() => null);
        }

        // Store new message ID and reset cache to empty
        db.persistentPanels.set(guildId, 'activity_feed', channelId, newMsg.id, '🟢 Active');
        db.guildConfigs.update(guildId, {
          economyActivityCache: JSON.stringify([])
        });
      } else {
        // Edit existing message
        await feedMsg.edit({ content: formattedContent, allowedMentions: { parse: ['users'] } });
        
        // Save updated cache
        db.guildConfigs.update(guildId, {
          economyActivityCache: JSON.stringify(cache)
        });
      }

      this.postsCount++;
    } catch (err) {
      // Never throw — a feed failure must never disrupt bot operation.
      console.error(`[ActivityFeed] Error posting activity message for guild ${guildId}:`, err.message);
    }
  }
}

module.exports = new ActivityFeedService();
