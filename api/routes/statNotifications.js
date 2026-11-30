const express = require('express');
const router = express.Router({ mergeParams: true });
const { StatNotificationService } = require('../../plugins/community/services/StatNotificationService');
const container = require('../../utils/container');

function getDiscordClient() {
  return container.has('client') ? container.resolve('client') : null;
}

// 1. GET /api/v1/guilds/:guildId/stat-notifications - Dashboard Aggregated Data
router.get('/', (req, res) => {
  try {
    const { guildId } = req.params;
    const settings = StatNotificationService.getSettings(guildId);
    const logs = StatNotificationService.listLogs(guildId, 50);

    const sentLogs = logs.filter(l => l.status === 'SENT');
    const lastNotification = sentLogs.length > 0 ? sentLogs[0].timestamp : 'Never';
    const sentToday = logs.filter(l => l.status === 'SENT' && new Date(l.timestamp).toDateString() === new Date().toDateString()).length;

    res.json({
      success: true,
      guildId,
      overview: {
        enabled: settings.enabled,
        channelId: settings.channelId,
        lastNotification,
        sentToday,
        queueStatus: 'IDLE'
      },
      settings,
      logs
    });
  } catch (err) {
    console.error('[API StatNotifications] GET / error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch notification settings' });
  }
});

// 2. POST /settings - Update Settings & Embed Options
router.post('/settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const updates = req.body || {};
    const settings = StatNotificationService.updateSettings(guildId, updates);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update settings' });
  }
});

// 3. POST /milestones - Add Custom Member Milestone
router.post('/milestones', (req, res) => {
  try {
    const { guildId } = req.params;
    const { milestone } = req.body || {};
    const val = parseInt(milestone);
    if (!val || val <= 0) {
      return res.status(400).json({ success: false, error: 'Valid positive milestone number is required' });
    }

    const settings = StatNotificationService.getSettings(guildId);
    const custom = new Set(settings.customMilestones || []);
    custom.add(val);

    const updated = StatNotificationService.updateSettings(guildId, {
      customMilestones: Array.from(custom).sort((a,b) => a - b)
    });
    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to add milestone' });
  }
});

// 4. DELETE /milestones/:value - Remove Member Milestone
router.delete('/milestones/:value', (req, res) => {
  try {
    const { guildId, value } = req.params;
    const val = parseInt(value);

    const settings = StatNotificationService.getSettings(guildId);
    const custom = (settings.customMilestones || []).filter(m => m !== val);

    const updated = StatNotificationService.updateSettings(guildId, { customMilestones: custom });
    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to remove milestone' });
  }
});

// 5. POST /test - Trigger Sample Test Notification
router.post('/test', async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = getDiscordClient();
    const result = await StatNotificationService.sendTestNotification(guildId, client);
    res.json({ success: true, result });
  } catch (err) {
    console.error('[API StatNotifications] POST /test error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to send test notification' });
  }
});

// 6. GET /logs - Fetch Audit Logs
router.get('/logs', (req, res) => {
  try {
    const { guildId } = req.params;
    const logs = StatNotificationService.listLogs(guildId, 50);
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch notification logs' });
  }
});

module.exports = router;
