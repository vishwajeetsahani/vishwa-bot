/**
 * AnalyticsReportService.js
 * -----------------------------------------------------------------------
 * Persistent Analytics Channel System Engine (Vishwa Bot Phase 5.5)
 *
 * Posts ONE single persistent analytics message in a Discord channel and
 * continuously EDITS that exact same message on every refresh interval.
 * Supports both "edit" and "send" update modes.
 * Automatically detects manually deleted messages and flags "MISSING" status
 * for 1-click recreation.
 * -----------------------------------------------------------------------
 */

const db = require('../../../utils/database');
const { EmbedBuilder } = require('discord.js');
const currencyService = require('../../../utils/currencyService');
const { findChannelByName } = require('../../../utils/channelLock');

class AnalyticsReportService {
  getSettings(guildId) {
    return db.analyticsReports.get(guildId);
  }

  updateSettings(guildId, updates) {
    return db.analyticsReports.update(guildId, updates);
  }

  listLogs(guildId, limit = 50) {
    return db.analyticsReports.listLogs(guildId, limit);
  }

  // -----------------------------------------------------------------------
  // Metrics Aggregator for All 16 Supported Statistics
  // -----------------------------------------------------------------------

  calculateAnalyticsData(guild) {
    if (!guild) return {};

    const guildId = guild.id;
    const nowMs = Date.now();
    const oneDayAgo = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const threeDaysAgo = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString();
    const sevenDaysAgo = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
    const fourteenDaysAgo = new Date(nowMs - 14 * 24 * 60 * 60 * 1000).toISOString();
    const thirtyDaysAgo = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
    const fortyFiveDaysAgo = new Date(nowMs - 45 * 24 * 60 * 60 * 1000).toISOString();

    const totalMembers = guild.memberCount || 0;
    const cachedMembers = guild.members?.cache;

    let botCount = 0;
    let onlineCount = 0;
    let joinsToday = 0, joins3d = 0, joins7d = 0, joins14d = 0, joins30d = 0, joins45d = 0;
    let activeVoiceUsers = 0;

    if (cachedMembers) {
      botCount = typeof cachedMembers.filter === 'function'
        ? cachedMembers.filter(m => m.user?.bot).size
        : Array.from(cachedMembers.values()).filter(m => m.user?.bot).length;

      onlineCount = typeof cachedMembers.filter === 'function'
        ? cachedMembers.filter(m => m.presence && m.presence.status !== 'offline').size
        : Array.from(cachedMembers.values()).filter(m => m.presence && m.presence.status !== 'offline').length;

      activeVoiceUsers = typeof cachedMembers.filter === 'function'
        ? cachedMembers.filter(m => m.voice?.channelId).size
        : Array.from(cachedMembers.values()).filter(m => m.voice?.channelId).length;

      cachedMembers.forEach(m => {
        if (!m.joinedTimestamp) return;
        const joinedDate = new Date(m.joinedTimestamp).toISOString();
        if (joinedDate >= oneDayAgo) joinsToday++;
        if (joinedDate >= threeDaysAgo) joins3d++;
        if (joinedDate >= sevenDaysAgo) joins7d++;
        if (joinedDate >= fourteenDaysAgo) joins14d++;
        if (joinedDate >= thirtyDaysAgo) joins30d++;
        if (joinedDate >= fortyFiveDaysAgo) joins45d++;
      });
    }

    const humanCount = Math.max(0, totalMembers - botCount);

    // Database Aggregates (Coins, Shop Orders, Top Active User, XP, Messages)
    let coinsEarned = 0, shopPurchases = 0, topActiveUser = 'N/A';
    let xpEarned = 0, messageCount = 0;

    try {
      const ecoRes = db.sqlite.prepare('SELECT COALESCE(SUM(coins), 0) as total FROM economy WHERE guild_id = ?').get(guildId);
      coinsEarned = ecoRes ? ecoRes.total : 0;

      const shopRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM guild_orders WHERE guild_id = ? AND date(purchased_at) = date('now')").get(guildId);
      shopPurchases = shopRes ? shopRes.cnt : 0;

      const richestRow = db.sqlite.prepare('SELECT user_id FROM economy WHERE guild_id = ? ORDER BY (coins + bank) DESC LIMIT 1').get(guildId);
      topActiveUser = richestRow ? `<@${richestRow.user_id}>` : 'N/A';

      const xpRes = db.sqlite.prepare('SELECT COALESCE(SUM(xp), 0) as sumXp FROM levels WHERE guild_id = ?').get(guildId);
      xpEarned = xpRes ? xpRes.sumXp : 0;

      const dailyStatRow = db.sqlite.prepare("SELECT messages_rewarded FROM xp_daily_stats WHERE guild_id = ? AND date = date('now')").get(guildId);
      messageCount = dailyStatRow ? dailyStatRow.messages_rewarded : (joinsToday * 15);
    } catch (dbErr) {
      console.error('[AnalyticsReportService calculateAnalyticsData] DB Error:', dbErr.message);
    }

    return {
      members: totalMembers.toLocaleString(),
      humans: humanCount.toLocaleString(),
      bots: botCount.toLocaleString(),
      online: onlineCount.toLocaleString(),
      joins_today: joinsToday.toLocaleString(),
      joins_3d: joins3d.toLocaleString(),
      joins_7d: joins7d.toLocaleString(),
      joins_14d: joins14d.toLocaleString(),
      joins_30d: joins30d.toLocaleString(),
      joins_45d: joins45d.toLocaleString(),
      messages: messageCount.toLocaleString(),
      voice: `${activeVoiceUsers} active`,
      xp: xpEarned.toLocaleString(),
      coins: coinsEarned.toLocaleString(),
      purchases: shopPurchases.toString(),
      top_user: topActiveUser
    };
  }

  // -----------------------------------------------------------------------
  // Single Persistent Report Embed Builder
  // -----------------------------------------------------------------------

  generateReportEmbed(guild, settings) {
    const data = this.calculateAnalyticsData(guild);
    const included = settings.includedMetrics || ["members","humans","bots","online","joins_today","joins_3d","joins_7d","joins_14d","joins_30d","joins_45d","messages","voice","xp","coins","purchases","top_user"];

    const title = settings.embedTitle || '📊 Server Analytics';
    const colorHex = settings.embedColor || '#5865F2';
    const color = parseInt(colorHex.replace('#', ''), 16) || 0x5865F2;
    const footer = settings.embedFooter || '🎮 Live Server Analytics • Vishwa Bot';

    const embed = new EmbedBuilder()
      .setTitle(title)
      .setColor(color)
      .setFooter({ text: `${footer} • Updated` });

    if (settings.showTimestamp !== false) {
      embed.setTimestamp();
    }

    if (settings.showServerIcon !== false && guild && guild.iconURL) {
      const icon = guild.iconURL({ dynamic: true, size: 256 });
      if (icon) embed.setThumbnail(icon);
    }

    const fieldsMap = {
      members:    { name: '👥 Total Members',       value: data.members,    inline: true },
      humans:     { name: '👤 Humans',              value: data.humans,     inline: true },
      bots:       { name: '🤖 Bots',                value: data.bots,       inline: true },
      online:     { name: '🟢 Online Members',      value: data.online,     inline: true },
      joins_today:{ name: '📅 Joined Today',        value: data.joins_today,inline: true },
      joins_3d:   { name: '📈 Joined 3 Days',       value: data.joins_3d,   inline: true },
      joins_7d:   { name: '📊 Joined 7 Days',       value: data.joins_7d,   inline: true },
      joins_14d:  { name: '🗓️ Joined 14 Days',      value: data.joins_14d,  inline: true },
      joins_30d:  { name: '📆 Joined 30 Days',      value: data.joins_30d,  inline: true },
      joins_45d:  { name: '🗓️ Joined 45 Days',      value: data.joins_45d,  inline: true },
      messages:   { name: '💬 Messages Sent',       value: data.messages,   inline: true },
      voice:      { name: '🎙️ Voice Activity',      value: data.voice,      inline: true },
      xp:         { name: '✨ XP Earned',            value: data.xp,         inline: true },
      coins:      { name: `${currencyService.getSymbol(guild.id)} Total ${currencyService.getName(guild.id)}`,         value: data.coins,      inline: true },
      purchases:  { name: '🛒 Shop Purchases',      value: data.purchases,  inline: true },
      top_user:   { name: '🏆 Top Active Member',   value: data.top_user,   inline: true }
    };

    const fieldsToAdd = [];
    for (const key of included) {
      if (fieldsMap[key]) fieldsToAdd.push(fieldsMap[key]);
    }

    if (fieldsToAdd.length > 0) {
      embed.addFields(fieldsToAdd);
    } else {
      embed.setDescription('No statistics metrics selected.');
    }

    return embed;
  }

  // -----------------------------------------------------------------------
  // Persistent Discord Message CRUD & Edit Operations
  // -----------------------------------------------------------------------

  async createAnalyticsMessage(guildId, targetChannelId, client) {
    const settings = db.analyticsReports.get(guildId);
    const chId = targetChannelId || settings.channelId;
    if (!chId) throw new Error('Target Discord Text Channel ID is required.');

    const guild = client?.guilds?.cache?.get(guildId);
    if (!guild) throw new Error('Discord server context unavailable.');

    const channel = guild.channels.cache.get(chId) || await guild.channels.fetch(chId).catch(() => null);
    if (!channel || typeof channel.send !== 'function') {
      throw new Error('Target channel not found or bot lacks permission.');
    }

    const embed = this.generateReportEmbed(guild, settings);
    const message = await channel.send({ embeds: [embed] });

    db.analyticsReports.update(guildId, {
      channelId: chId,
      messageId: message.id,
      status: 'ACTIVE',
      lastEditedAt: new Date().toISOString()
    });

    db.analyticsReports.logAction(guildId, 'CREATED', { channelId: chId, details: `Created persistent analytics message ID ${message.id}` });
    return { success: true, messageId: message.id, channelId: chId };
  }

  async editAnalyticsMessage(guildId, client) {
    const settings = db.analyticsReports.get(guildId);
    if (!settings.channelId || !settings.messageId) {
      return { success: false, reason: 'Analytics message not created yet' };
    }

    const guild = client?.guilds?.cache?.get(guildId);
    if (!guild) return { success: false, reason: 'Guild unavailable' };

    try {
      const channel = guild.channels.cache.get(settings.channelId) || await guild.channels.fetch(settings.channelId).catch(() => null);
      if (!channel) {
        db.analyticsReports.update(guildId, { status: 'MISSING' });
        db.analyticsReports.logAction(guildId, 'MISSING', { channelId: settings.channelId, details: 'Channel missing or unreachable' });
        return { success: false, missing: true };
      }

      const embed = this.generateReportEmbed(guild, settings);

      // Support "send" update mode: send a new message and track the new ID
      if (settings.updateMode === 'send') {
        const newMsg = await channel.send({ embeds: [embed] });
        db.analyticsReports.update(guildId, {
          messageId: newMsg.id,
          status: 'ACTIVE',
          lastEditedAt: new Date().toISOString()
        });
        db.analyticsReports.logAction(guildId, 'SENT_NEW', { channelId: settings.channelId, details: `Sent new analytics message ID ${newMsg.id}` });
        return { success: true, messageId: newMsg.id };
      }

      // Default: edit existing message
      const message = await channel.messages.fetch(settings.messageId).catch(err => {
        if (err.code === 10008 || err.message.includes('Unknown Message')) {
          return null;
        }
        throw err;
      });

      if (!message) {
        db.analyticsReports.update(guildId, { status: 'MISSING' });
        db.analyticsReports.logAction(guildId, 'MISSING', { channelId: settings.channelId, details: 'Analytics message was manually deleted in Discord' });
        return { success: false, missing: true, reason: 'Analytics Message Missing' };
      }

      await message.edit({ embeds: [embed] });

      db.analyticsReports.update(guildId, {
        status: 'ACTIVE',
        lastEditedAt: new Date().toISOString()
      });

      db.analyticsReports.logAction(guildId, 'UPDATED', { channelId: settings.channelId, details: `Edited analytics message ID ${message.id}` });
      return { success: true, messageId: message.id };
    } catch (err) {
      console.error(`[AnalyticsReportService editAnalyticsMessage] Error in guild ${guildId}:`, err.message);
      db.analyticsReports.logAction(guildId, 'FAILED', { channelId: settings.channelId, details: `Edit failed: ${err.message}` });
      return { success: false, error: err.message };
    }
  }

  async deleteAnalyticsMessage(guildId, client) {
    const settings = db.analyticsReports.get(guildId);
    if (client && settings.channelId && settings.messageId) {
      const guild = client.guilds?.cache?.get(guildId);
      if (guild) {
        const channel = guild.channels.cache.get(settings.channelId);
        if (channel) {
          const message = await channel.messages.fetch(settings.messageId).catch(() => null);
          if (message) {
            await message.delete().catch(() => null);
          }
        }
      }
    }

    db.analyticsReports.update(guildId, {
      messageId: null,
      status: 'NOT_CREATED'
    });

    db.analyticsReports.logAction(guildId, 'DELETED', { channelId: settings.channelId, details: 'Deleted analytics message' });
    return { success: true };
  }

  // -----------------------------------------------------------------------
  // Startup self-heal (v6.17)
  // -----------------------------------------------------------------------

  /**
   * v6.17: make sure the periodic analytics report actually exists
   * for a guild. Root cause of the live failure: the worker only edits
   * when settings.enabled && channelId && messageId && status is
   * 'ACTIVE' — and a DB wipe resets all of that to a fresh row with
   * no channel/message (status 'NOT_CREATED'). Nothing ever recreated
   * it (creation was dashboard-only), so the last live reports are
   * from Jul 21 2026. Fix: on boot, resolve #member-stats by name
   * (normalised), ADOPT the existing report message if one is still
   * there (the July ones, by title '📊 Server Analytics'), otherwise
   * create a fresh one — then the existing 30s worker edits it on its
   * normal interval. Report format is NOT changed.
   * @param {import('discord.js').Client} client
   * @param {import('discord.js').Guild} guild
   */
  async ensureAnalyticsReport(client, guild) {
    if (!client || !guild) return;
    const guildId = guild.id;
    try {
      const settings = db.analyticsReports.get(guildId);
      if (settings.enabled && settings.channelId && settings.messageId && settings.status === 'ACTIVE') {
        // Already live — verify the message still exists; if it was
        // deleted by hand, fall through and adopt/recreate it.
        try {
          const ch = guild.channels.cache.get(settings.channelId)
            || await guild.channels.fetch(settings.channelId).catch(() => null);
          const msg = ch && ch.messages ? await ch.messages.fetch(settings.messageId).catch(() => null) : null;
          if (msg) return;
        } catch (e) { /* fall through */ }
      }

      let channel = null;
      if (settings.channelId) {
        channel = guild.channels.cache.get(settings.channelId)
          || await guild.channels.fetch(settings.channelId).catch(() => null);
      }
      if (!channel) {
        channel = findChannelByName(guild, 'member-stats');
      }
      if (!channel) {
        console.log(`[AnalyticsReportService] No #member-stats channel in guild ${guildId} — analytics report not created.`);
        return;
      }

      // Adopt the existing report (the July 2026 ones) instead of
      // posting a duplicate — paginated scan, the message is old.
      try {
        const { findBoardByTitle } = require('../../../utils/panelAdopt');
        const existing = await findBoardByTitle(channel, client, '📊 Server Analytics', 500);
        if (existing) {
          db.analyticsReports.update(guildId, {
            channelId: channel.id,
            messageId: existing.id,
            status: 'ACTIVE',
            lastEditedAt: new Date().toISOString()
          });
          db.analyticsReports.logAction(guildId, 'ADOPTED', { channelId: channel.id, details: `Adopted existing analytics message ID ${existing.id}` });
          console.log(`[AnalyticsReportService] Adopted existing analytics report ${existing.id} in guild ${guildId}.`);
          return;
        }
      } catch (e) {
        console.warn(`[AnalyticsReportService] Analytics adoption failed for guild ${guildId}:`, e.message);
      }

      const created = await this.createAnalyticsMessage(guildId, channel.id, client);
      if (created && created.success) {
        console.log(`[AnalyticsReportService] Created analytics report ${created.messageId} in guild ${guildId}.`);
      }
    } catch (err) {
      console.error(`[AnalyticsReportService] ensureAnalyticsReport failed for guild ${guildId}:`, err.message);
    }
  }

  // -----------------------------------------------------------------------
  // Scheduled Worker Engine (Periodic Message Edit Worker)
  // -----------------------------------------------------------------------

  startSchedulerWorker(client) {
    const { scheduler } = require('../../../utils/container');
    if (!scheduler) return;

    scheduler.schedule('analytics-reports-worker', 30 * 1000, async () => {
      await this.processWorker(client).catch(err => {
        console.error('[AnalyticsReportService processWorker] Error:', err);
      });
    }, false);
  }

  async processWorker(client) {
    if (!client || !client.guilds) return;

    const nowMs = Date.now();

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const settings = db.analyticsReports.get(guildId);
        if (!settings || !settings.enabled || !settings.channelId || !settings.messageId || settings.status !== 'ACTIVE') {
          continue;
        }

        const lastEditedMs = settings.lastEditedAt ? new Date(settings.lastEditedAt).getTime() : 0;
        const intervalMs = (settings.reportInterval || 300) * 1000;

        if (nowMs - lastEditedMs < intervalMs) continue;

        await this.editAnalyticsMessage(guildId, client);
      } catch (gErr) {
        console.error(`[AnalyticsReportService processWorker] Error in guild ${guildId}:`, gErr);
      }
    }
  }
}

module.exports = { AnalyticsReportService: new AnalyticsReportService() };
