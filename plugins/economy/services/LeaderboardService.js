/**
 * LeaderboardService.js
 * -----------------------------------------------------------------------
 * Auto-leaderboard board (Vishwa Bot v5).
 *
 * Keeps ONE persistent leaderboard message in the guild's #leaderboard
 * channel, edited in place every hour (never a new message each hour).
 * Reuses the same embed as /leaderboard (utils/leaderboard.js).
 *
 * Channel resolution: guild_configs.leaderboardChannel override first,
 * otherwise the channel named 'leaderboard'. If the channel is missing,
 * or the bot lacks Send Messages / Embed Links there, it logs and skips
 * that guild — never crashes the bot.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const database = require('../../../utils/database');
const { findChannelByName } = require('../../../utils/channelLock');
const { buildLeaderboardEmbed } = require('../../../utils/leaderboard');

/** How often the board is edited. 1 hour (user said "one hours or two hours"). */
const LEADERBOARD_UPDATE_INTERVAL_MS = 60 * 60 * 1000;
const PANEL_TYPE = 'leaderboard';
const DEFAULT_CHANNEL_NAME = 'leaderboard';

class LeaderboardService {
  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /**
   * Resolve the #leaderboard channel for a guild: override ID, else name.
   * @param {import('discord.js').Guild} guild
   * @returns {Promise<import('discord.js').TextChannel|null>}
   */
  async resolveChannel(guild) {
    const db = this.getDb();
    let overrideId = null;
    try {
      const config = db.configs.get(guild.id);
      overrideId = config ? config.leaderboardChannel : null;
    } catch (e) {
      overrideId = null;
    }

    if (overrideId) {
      const ch = guild.channels.cache.get(overrideId)
        || await guild.channels.fetch(overrideId).catch(() => null);
      if (ch) return ch;
      console.warn(`[Leaderboard] Configured leaderboard channel ${overrideId} not found in guild ${guild.id}`);
    }

    const byName = findChannelByName(guild, DEFAULT_CHANNEL_NAME);
    if (byName) return byName;
    return null;
  }

  /**
   * Update (edit or create) the board message for one guild.
   * @param {import('discord.js').Client} client
   * @param {string} guildId
   */
  async updateBoard(client, guildId) {
    const db = this.getDb();
    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;

    const channel = await this.resolveChannel(guild);
    if (!channel) {
      console.log(`[Leaderboard] No #leaderboard channel in guild ${guildId} — skipping board update.`);
      return;
    }

    // Permission check — log and skip, never crash.
    try {
      const botMember = guild.members && guild.members.me;
      if (botMember && channel.permissionsFor) {
        const perms = channel.permissionsFor(botMember);
        if (perms && (!perms.has('SendMessages') || !perms.has('EmbedLinks'))) {
          console.warn(`[Leaderboard] Missing SendMessages/EmbedLinks in #${channel.name} (guild ${guildId}) — skipping.`);
          return;
        }
      }
    } catch (e) {
      // fall through and try anyway
    }

    const embed = await buildLeaderboardEmbed(client, db, guildId, guild.name);

    // v6.4: board follows the configured channel — if the stored board
    // lives in a different channel, delete the stale board there so the
    // server never ends up with two leaderboard boards.
    const staleRecord = db.persistentPanels.get(guildId, PANEL_TYPE);
    if (staleRecord && staleRecord.messageId && staleRecord.channelId && staleRecord.channelId !== channel.id) {
      try {
        const oldChannel = guild.channels.cache.get(staleRecord.channelId)
          || await guild.channels.fetch(staleRecord.channelId).catch(() => null)
          || client.channels.cache.get(staleRecord.channelId)
          || await client.channels.fetch(staleRecord.channelId).catch(() => null);
        const oldMsg = oldChannel && oldChannel.messages
          ? await oldChannel.messages.fetch(staleRecord.messageId).catch(() => null) : null;
        if (oldMsg) await oldMsg.delete().catch(() => null);
      } catch (e) { /* best effort — stale board stays, new one still posts */ }
    }

    const panelRecord = db.persistentPanels.get(guildId, PANEL_TYPE);
    let message = null;
    if (panelRecord && panelRecord.messageId) {
      message = await channel.messages.fetch(panelRecord.messageId).catch(() => null);
    }

    // v6.4: the stored message ID is lost when the live DB is wiped on
    // redeploy — without this the board would post a DUPLICATE message
    // on every boot (same defect class as the stat channels, fixed the
    // same way). Adopt the board the bot already posted (pinned first,
    // then recent messages, matched by bot author + embed title) and
    // edit it in place instead of posting a new one.
    if (!message) {
      const { adoptPinnedBoard } = require('../../../utils/panelAdopt');
      message = await adoptPinnedBoard(channel, client, 'Leaderboard');
      if (message) {
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, message.id, '🟢 Active');
        console.log(`[Leaderboard] Adopted existing board message ${message.id} in guild ${guildId}`);
      }
    }

    try {
      if (message) {
        await message.edit({ embeds: [embed] });
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, message.id, '🟢 Active');
      } else {
        const newMsg = await channel.send({ embeds: [embed] });
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, newMsg.id, '🟢 Active');
      }
    } catch (err) {
      console.error(`[Leaderboard] Failed to send/edit board in guild ${guildId}:`, err.message);
      db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, null, '🔴 Missing');
    }
  }

  /** Update the board for every guild the bot is in. */
  async updateAllBoards(client) {
    if (!client || !client.guilds) return;
    for (const [guildId] of client.guilds.cache) {
      try {
        await this.updateBoard(client, guildId);
      } catch (err) {
        console.error(`[Leaderboard] Board update failed for guild ${guildId}:`, err.message);
      }
    }
  }

  /**
   * Start the hourly worker. Runs once immediately on startup, then
   * every LEADERBOARD_UPDATE_INTERVAL_MS.
   */
  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) return;

    // Immediate first update so the board exists right after startup.
    this.updateAllBoards(client).catch((err) => {
      console.error('[Leaderboard] Initial board update failed:', err.message);
    });

    scheduler.schedule('leaderboard-board-worker', LEADERBOARD_UPDATE_INTERVAL_MS, async () => {
      await this.updateAllBoards(client).catch((err) => {
        console.error('[Leaderboard] Scheduled board update failed:', err.message);
      });
    }, false);
  }
}

module.exports = new LeaderboardService();
module.exports.LEADERBOARD_UPDATE_INTERVAL_MS = LEADERBOARD_UPDATE_INTERVAL_MS;
