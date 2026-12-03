/**
 * api/routes/management.js
 * -----------------------------------------------------------------------
 * Guild Management REST API Route (Moderation / AutoMod / Roles /
 * Notifications / Community / Logs / Analytics / Settings)
 *
 * Backs the 9 dashboard pages that previously fell through to the
 * "scheduled for connection" placeholder. All data comes from the real
 * SQLite repositories in utils/database.js (guild_configs, warnings,
 * moderation_logs, notification_settings, level_role_rewards,
 * xp_daily_stats, economy_logs, xp_anti_farm_logs) plus the live
 * ErrorManager crash-log store. No invented data anywhere.
 * -----------------------------------------------------------------------
 */

const express = require('express');
const container = require('../../utils/container');
const database = require('../../utils/database');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

function getDb() {
  return container.has('db') ? container.resolve('db') : database;
}

function requireGuild(req, res) {
  const { guildId } = req.params;
  if (!guildId) {
    res.status(400).json({ success: false, error: 'Guild ID is required.' });
    return null;
  }
  return guildId;
}

/** Notification categories the bot actually routes (see
 *  utils/notificationService.js categoryMapping). Each maps to a
 *  destination channel key in guild_configs. */
const NOTIFICATION_CATEGORIES = [
  { key: 'level_up', label: 'Level-Up Announcements', channelKey: 'announcementChannel' },
  { key: 'economy_log', label: 'Economy Logs', channelKey: 'economyLogChannel' },
  { key: 'admin_log', label: 'Admin Action Logs', channelKey: 'adminLogChannel' },
  { key: 'quest', label: 'Quest Announcements', channelKey: 'questChannel' },
  { key: 'shop', label: 'Shop Announcements', channelKey: 'shopChannel' },
  { key: 'rare_drop', label: 'Rare Drop Alerts', channelKey: 'rareDropChannel' },
  { key: 'achievement', label: 'Achievement Announcements', channelKey: 'achievementChannel' },
  { key: 'leaderboard', label: 'Leaderboard Posts', channelKey: 'leaderboardChannel' },
  { key: 'event', label: 'Event Announcements', channelKey: 'eventChannel' }
];

/** Plugin toggles exposed on the Settings page. Names match the
 *  plugin directories / guild_plugins rows used across the codebase. */
const MANAGED_PLUGINS = [
  { name: 'welcome', label: 'Welcome System' },
  { name: 'goodbye', label: 'Goodbye System' },
  { name: 'economy', label: 'Economy & Shop' },
  { name: 'xp', label: 'XP & Levels' },
  { name: 'quests', label: 'Quests' },
  { name: 'moderation', label: 'Moderation' },
  { name: 'community', label: 'Community (Stat Channels & Reports)' }
];

// ---------------------------------------------------------------------------
// Moderation
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/guilds/:guildId/management/moderation
 * Warnings grouped by user + recent moderation log entries + counts.
 */
router.get('/moderation', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();

    const warnedUsers = db.sqlite.prepare(`
      SELECT user_id AS userId, COUNT(*) AS count,
             MAX(timestamp) AS latestAt,
             (SELECT reason FROM warnings w2
               WHERE w2.guild_id = warnings.guild_id AND w2.user_id = warnings.user_id
               ORDER BY timestamp DESC LIMIT 1) AS latestReason
      FROM warnings WHERE guild_id = ?
      GROUP BY user_id ORDER BY count DESC, latestAt DESC
    `).all(guildId);

    const recentWarnings = db.sqlite.prepare(`
      SELECT warning_id AS id, user_id AS userId, moderator_id AS moderatorId,
             reason, timestamp
      FROM warnings WHERE guild_id = ?
      ORDER BY timestamp DESC LIMIT 100
    `).all(guildId);

    const modLogs = db.sqlite.prepare(`
      SELECT log_id AS id, action_type AS actionType, moderator_id AS moderatorId,
             target_id AS targetId, reason, timestamp
      FROM moderation_logs WHERE guild_id = ?
      ORDER BY timestamp DESC LIMIT 100
    `).all(guildId);

    const byAction = {};
    for (const log of modLogs) {
      byAction[log.actionType] = (byAction[log.actionType] || 0) + 1;
    }
    const totalActionsRow = db.sqlite.prepare(
      'SELECT COUNT(*) AS c FROM moderation_logs WHERE guild_id = ?'
    ).get(guildId);

    return res.json({
      success: true,
      guildId,
      overview: {
        totalWarnings: recentWarnings.length,
        warnedUsers: warnedUsers.length,
        totalActions: totalActionsRow ? totalActionsRow.c : 0,
        actionsByType: byAction
      },
      warnedUsers,
      recentWarnings,
      logs: modLogs
    });
  } catch (err) {
    console.error('[API management/moderation GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/v1/guilds/:guildId/management/moderation/warnings/:userId
 * Clears every warning for one user (same repository the /warnings
 * command uses).
 */
router.delete('/moderation/warnings/:userId', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const { userId } = req.params;
    const db = getDb();
    const cleared = db.warnings.clear(guildId, userId);
    return res.json({ success: true, cleared });
  } catch (err) {
    console.error('[API management/moderation DELETE warnings error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// AutoMod
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/guilds/:guildId/management/automod
 * Reads the real filter flags from guild_configs (anti_link,
 * anti_invite, anti_spam, spam_threshold, spam_interval, log_channel).
 */
router.get('/automod', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const config = db.configs.get(guildId);
    return res.json({
      success: true,
      guildId,
      automod: {
        antiLink: config.antiLink,
        antiInvite: config.antiInvite,
        antiSpam: config.antiSpam,
        spamThreshold: config.spamThreshold,
        spamInterval: config.spamInterval,
        logChannel: config.logChannel
      }
    });
  } catch (err) {
    console.error('[API management/automod GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/v1/guilds/:guildId/management/automod — same fields. */
router.post('/automod', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const { antiLink, antiInvite, antiSpam, spamThreshold, spamInterval, logChannel } = req.body || {};
    const updates = {};
    if (antiLink !== undefined) updates.antiLink = !!antiLink;
    if (antiInvite !== undefined) updates.antiInvite = !!antiInvite;
    if (antiSpam !== undefined) updates.antiSpam = !!antiSpam;
    if (spamThreshold !== undefined) {
      const v = parseInt(spamThreshold, 10);
      if (!Number.isFinite(v) || v < 1 || v > 50) {
        return res.status(400).json({ success: false, error: 'spamThreshold must be between 1 and 50.' });
      }
      updates.spamThreshold = v;
    }
    if (spamInterval !== undefined) {
      const v = parseInt(spamInterval, 10);
      if (!Number.isFinite(v) || v < 1000 || v > 60000) {
        return res.status(400).json({ success: false, error: 'spamInterval must be between 1000 and 60000 ms.' });
      }
      updates.spamInterval = v;
    }
    if (logChannel !== undefined) updates.logChannel = logChannel || null;

    const config = db.configs.update(guildId, updates);
    return res.json({
      success: true,
      automod: {
        antiLink: config.antiLink,
        antiInvite: config.antiInvite,
        antiSpam: config.antiSpam,
        spamThreshold: config.spamThreshold,
        spamInterval: config.spamInterval,
        logChannel: config.logChannel
      }
    });
  } catch (err) {
    console.error('[API management/automod POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

/** GET /api/v1/guilds/:guildId/management/roles — auto-role + level rewards. */
router.get('/roles', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const config = db.configs.get(guildId);
    const levelRewards = db.roleRewards.getAll(guildId);
    return res.json({
      success: true,
      guildId,
      autoRole: config.autoRole || null,
      levelRewards: (levelRewards || []).map((r) => ({
        level: r.level,
        roleId: r.role_id
      }))
    });
  } catch (err) {
    console.error('[API management/roles GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/v1/guilds/:guildId/management/roles/auto-role */
router.post('/roles/auto-role', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const { roleId } = req.body || {};
    // v6.30: a missing/empty roleId must never wipe the autorole.
    // Only an EXPLICIT null clears it (the dashboard sends null
    // when "No auto-role" is picked and saved on purpose). A request
    // with no roleId field at all is a client bug, not a clear.
    if (roleId === undefined || roleId === '') {
      return res.status(400).json({ success: false, error: 'roleId is required (send null to clear the auto-role).' });
    }
    const config = db.configs.update(guildId, { autoRole: roleId || null });
    return res.json({ success: true, autoRole: config.autoRole || null });
  } catch (err) {
    console.error('[API management/roles auto-role POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/v1/guilds/:guildId/management/roles/level-rewards */
router.post('/roles/level-rewards', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const { level, roleId } = req.body || {};
    const lvl = parseInt(level, 10);
    if (!Number.isFinite(lvl) || lvl < 1 || lvl > 200) {
      return res.status(400).json({ success: false, error: 'Level must be between 1 and 200.' });
    }
    if (!roleId) {
      return res.status(400).json({ success: false, error: 'roleId is required.' });
    }
    const row = db.roleRewards.add(guildId, lvl, roleId);
    return res.json({ success: true, reward: { level: row.level, roleId: row.role_id } });
  } catch (err) {
    console.error('[API management/roles level-rewards POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/** DELETE /api/v1/guilds/:guildId/management/roles/level-rewards/:level */
router.delete('/roles/level-rewards/:level', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const lvl = parseInt(req.params.level, 10);
    if (!Number.isFinite(lvl)) {
      return res.status(400).json({ success: false, error: 'Invalid level.' });
    }
    db.roleRewards.remove(guildId, lvl);
    return res.json({ success: true, removedLevel: lvl });
  } catch (err) {
    console.error('[API management/roles level-rewards DELETE error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

/** GET /api/v1/guilds/:guildId/management/notifications */
router.get('/notifications', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const config = db.configs.get(guildId);
    const stored = db.notificationSettings.getAll(guildId);
    const categories = NOTIFICATION_CATEGORIES.map((c) => ({
      key: c.key,
      label: c.label,
      channelKey: c.channelKey,
      channelId: config[c.channelKey] || null,
      enabled: stored[c.key] ? stored[c.key].enabled : true,
      mentionType: stored[c.key] ? stored[c.key].mentionType : 'none',
      mentionRoleId: stored[c.key] ? stored[c.key].mentionRoleId : null
    }));
    return res.json({ success: true, guildId, categories });
  } catch (err) {
    console.error('[API management/notifications GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/management/notifications
 * Body: { key, enabled, mentionType, mentionRoleId }
 */
router.post('/notifications', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const { key, enabled, mentionType, mentionRoleId } = req.body || {};
    const known = NOTIFICATION_CATEGORIES.find((c) => c.key === key);
    if (!known) {
      return res.status(400).json({ success: false, error: `Unknown notification category: ${key}` });
    }
    const allowedMentions = ['none', 'everyone', 'here', 'role'];
    const mention = allowedMentions.includes(mentionType) ? mentionType : 'none';
    const saved = db.notificationSettings.set(
      guildId,
      key,
      enabled !== false,
      mention,
      mention === 'role' ? (mentionRoleId || null) : null
    );
    return res.json({
      success: true,
      category: {
        key,
        label: known.label,
        channelKey: known.channelKey,
        enabled: saved.enabled,
        mentionType: saved.mentionType,
        mentionRoleId: saved.mentionRoleId
      }
    });
  } catch (err) {
    console.error('[API management/notifications POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Community
// ---------------------------------------------------------------------------

/** GET /api/v1/guilds/:guildId/management/community */
router.get('/community', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const config = db.configs.get(guildId);
    return res.json({
      success: true,
      guildId,
      community: {
        communityChannel: config.communityChannel || null,
        announcementChannel: config.announcementChannel || null,
        eventChannel: config.eventChannel || null,
        leaderboardChannel: config.leaderboardChannel || null
      }
    });
  } catch (err) {
    console.error('[API management/community GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/v1/guilds/:guildId/management/community */
router.post('/community', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const { communityChannel, announcementChannel, eventChannel, leaderboardChannel } = req.body || {};
    const updates = {};
    if (communityChannel !== undefined) updates.communityChannel = communityChannel || null;
    if (announcementChannel !== undefined) updates.announcementChannel = announcementChannel || null;
    if (eventChannel !== undefined) updates.eventChannel = eventChannel || null;
    if (leaderboardChannel !== undefined) updates.leaderboardChannel = leaderboardChannel || null;
    const config = db.configs.update(guildId, updates);
    return res.json({
      success: true,
      community: {
        communityChannel: config.communityChannel || null,
        announcementChannel: config.announcementChannel || null,
        eventChannel: config.eventChannel || null,
        leaderboardChannel: config.leaderboardChannel || null
      }
    });
  } catch (err) {
    console.error('[API management/community POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/guilds/:guildId/management/logs?type=errors|moderation|economy|antifarm
 * Errors come from the live ErrorManager crash dumps (data/errors/crash_*.json);
 * the rest are real rows from the matching tables.
 */
router.get('/logs', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const type = (req.query.type || 'all').toString();
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const out = {};

    if (type === 'all' || type === 'errors') {
      let errors = [];
      try {
        const errorsSvc = container.has('errors') ? container.resolve('errors') : null;
        if (errorsSvc && typeof errorsSvc.getRecentLogs === 'function') {
          errors = errorsSvc.getRecentLogs(limit).map((e) => ({
            errorId: e.errorId || null,
            timestamp: e.timestamp || null,
            context: e.context || 'global',
            name: e.name || 'Error',
            message: e.message || 'No message provided'
          }));
        }
      } catch {}
      out.errors = errors;
    }

    if (type === 'all' || type === 'moderation') {
      out.moderation = db.sqlite.prepare(`
        SELECT log_id AS id, action_type AS actionType, moderator_id AS moderatorId,
               target_id AS targetId, reason, timestamp
        FROM moderation_logs WHERE guild_id = ?
        ORDER BY timestamp DESC LIMIT ?
      `).all(guildId, limit);
    }

    if (type === 'all' || type === 'economy') {
      out.economy = (db.economyLogs.list(guildId) || []).slice(0, limit).map((r) => ({
        id: r.log_id,
        moderatorId: r.moderator_id,
        targetId: r.target_id,
        action: r.action,
        previousValue: r.previous_value,
        newValue: r.new_value,
        reason: r.reason,
        timestamp: r.timestamp
      }));
    }

    if (type === 'all' || type === 'antifarm') {
      out.antifarm = (db.xpAntiFarmLogs.list(guildId, { limit }) || []).map((r) => ({
        id: r.id || null,
        userId: r.user_id || r.userId || null,
        channelId: r.channel_id || r.channelId || null,
        reason: r.reason || null,
        timestamp: r.timestamp || r.created_at || null
      }));
    }

    return res.json({ success: true, guildId, ...out });
  } catch (err) {
    console.error('[API management/logs GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Analytics (daily series for charts)
// ---------------------------------------------------------------------------

/**
 * GET /api/v1/guilds/:guildId/management/analytics?days=14
 * Real per-day rows from xp_daily_stats. No synthetic series: days with
 * no row are returned as zeros so the chart is honest about gaps.
 */
router.get('/analytics', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 14, 1), 60);

    const rows = db.sqlite.prepare(`
      SELECT date, coins_given AS coinsGiven, xp_given AS xpGiven,
             messages_rewarded AS messagesRewarded,
             messages_ignored AS messagesIgnored,
             spam_blocked AS spamBlocked
      FROM xp_daily_stats WHERE guild_id = ? AND date >= date('now', ?)
      ORDER BY date ASC
    `).all(guildId, `-${days - 1} days`);

    const byDate = {};
    for (const r of rows) byDate[r.date] = r;
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const r = byDate[iso];
      series.push({
        date: iso,
        coinsGiven: r ? r.coinsGiven : 0,
        xpGiven: r ? r.xpGiven : 0,
        messagesRewarded: r ? r.messagesRewarded : 0,
        messagesIgnored: r ? r.messagesIgnored : 0,
        spamBlocked: r ? r.spamBlocked : 0
      });
    }

    const totals = series.reduce(
      (acc, s) => ({
        coinsGiven: acc.coinsGiven + s.coinsGiven,
        xpGiven: acc.xpGiven + s.xpGiven,
        messagesRewarded: acc.messagesRewarded + s.messagesRewarded,
        messagesIgnored: acc.messagesIgnored + s.messagesIgnored,
        spamBlocked: acc.spamBlocked + s.spamBlocked
      }),
      { coinsGiven: 0, xpGiven: 0, messagesRewarded: 0, messagesIgnored: 0, spamBlocked: 0 }
    );

    return res.json({ success: true, guildId, days, series, totals });
  } catch (err) {
    console.error('[API management/analytics GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Settings (bot-wide guild settings + plugin toggles)
// ---------------------------------------------------------------------------

/** GET /api/v1/guilds/:guildId/management/settings */
router.get('/settings', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const config = db.configs.get(guildId);
    const plugins = MANAGED_PLUGINS.map((p) => ({
      name: p.name,
      label: p.label,
      enabled: db.plugins.isEnabled(guildId, p.name, true)
    }));
    return res.json({
      success: true,
      guildId,
      settings: {
        prefix: config.prefix || '!',
        logChannel: config.logChannel || null,
        autoDeleteEnabled: config.autoDeleteEnabled,
        autoDeleteDelay: config.autoDeleteDelay
      },
      plugins
    });
  } catch (err) {
    console.error('[API management/settings GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/** POST /api/v1/guilds/:guildId/management/settings */
router.post('/settings', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const { prefix, logChannel, autoDeleteEnabled, autoDeleteDelay, plugins } = req.body || {};
    const updates = {};
    if (prefix !== undefined) {
      const p = String(prefix).trim();
      if (!p || p.length > 5) {
        return res.status(400).json({ success: false, error: 'Prefix must be 1-5 characters.' });
      }
      updates.prefix = p;
    }
    if (logChannel !== undefined) updates.logChannel = logChannel || null;
    if (autoDeleteEnabled !== undefined) updates.autoDeleteEnabled = !!autoDeleteEnabled;
    if (autoDeleteDelay !== undefined) {
      const v = parseInt(autoDeleteDelay, 10);
      if (!Number.isFinite(v) || v < 0 || v > 3600) {
        return res.status(400).json({ success: false, error: 'Auto-delete delay must be 0-3600 seconds.' });
      }
      updates.autoDeleteDelay = v;
    }
    const config = db.configs.update(guildId, updates);

    let savedPlugins = null;
    if (plugins && typeof plugins === 'object') {
      for (const p of MANAGED_PLUGINS) {
        if (plugins[p.name] !== undefined) {
          db.plugins.setState(guildId, p.name, !!plugins[p.name]);
        }
      }
      savedPlugins = MANAGED_PLUGINS.map((p) => ({
        name: p.name,
        label: p.label,
        enabled: db.plugins.isEnabled(guildId, p.name, true)
      }));
    }

    return res.json({
      success: true,
      settings: {
        prefix: config.prefix || '!',
        logChannel: config.logChannel || null,
        autoDeleteEnabled: config.autoDeleteEnabled,
        autoDeleteDelay: config.autoDeleteDelay
      },
      plugins: savedPlugins
    });
  } catch (err) {
    console.error('[API management/settings POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Channel locks
// ---------------------------------------------------------------------------

/** Channel-lock defaults (see utils/channelLock.js). */
const CHANNEL_LOCK_DEFS = [
  { key: 'daily', label: 'Daily', commands: ['/daily'], channelName: 'daily', configKey: 'dailyChannel' },
  { key: 'shop', label: 'Shop', commands: ['/economy', '/marketplace', '/inventory', '/bank'], channelName: 'shop', configKey: 'shopChannel' },
  { key: 'leaderboard', label: 'Leaderboard', commands: ['/leaderboard'], channelName: 'leaderboard', configKey: 'leaderboardChannel' },
  { key: 'quest', label: 'Quests', commands: ['/quests'], channelName: 'quest', configKey: 'questChannel' }
];

/**
 * GET /api/v1/guilds/:guildId/management/channel-locks
 * Current lock mapping: per lock, the default channel name and the
 * optional channel-ID override (null = look the channel up by name).
 */
router.get('/channel-locks', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const config = db.configs.get(guildId);
    return res.json({
      success: true,
      guildId,
      bypassChannels: ['bot-commands'],
      questLogChannelName: 'quest-log',
      leaderboardUpdateIntervalMs: 60 * 60 * 1000,
      locks: CHANNEL_LOCK_DEFS.map((d) => ({
        key: d.key,
        label: d.label,
        commands: d.commands,
        channelName: d.channelName,
        channelId: config[d.configKey] || null
      }))
    });
  } catch (err) {
    console.error('[API management/channel-locks GET error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/management/channel-locks
 * Body: { dailyChannel, shopChannel, questChannel, leaderboardChannel }
 * Each value is a Discord channel ID string, '' or null to clear the
 * override (back to name lookup). Unknown keys are ignored.
 */
router.post('/channel-locks', authenticateToken, (req, res) => {
  try {
    const guildId = requireGuild(req, res);
    if (!guildId) return;
    const db = getDb();
    const body = req.body || {};
    const updates = {};
    for (const d of CHANNEL_LOCK_DEFS) {
      const raw = body[d.configKey];
      if (raw === undefined) continue;
      const val = raw === null || raw === '' ? null : String(raw).trim();
      if (val !== null && !/^[0-9]+$/.test(val)) {
        return res.status(400).json({ success: false, error: `${d.configKey} must be a channel ID (digits only) or empty to clear.` });
      }
      updates[d.configKey] = val;
    }
    const config = db.configs.update(guildId, updates);
    return res.json({
      success: true,
      locks: CHANNEL_LOCK_DEFS.map((d) => ({
        key: d.key,
        label: d.label,
        commands: d.commands,
        channelName: d.channelName,
        channelId: config[d.configKey] || null
      }))
    });
  } catch (err) {
    console.error('[API management/channel-locks POST error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
