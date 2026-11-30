const express = require('express');
const router = express.Router({ mergeParams: true });
const { AnalyticsReportService } = require('../../plugins/community/services/AnalyticsReportService');
const container = require('../../utils/container');

function getDiscordClient() {
  return container.has('client') ? container.resolve('client') : null;
}

// 1. GET /api/v1/guilds/:guildId/analytics-reports - Aggregated Data
router.get('/', async (req, res) => {
  try {
    const { guildId } = req.params;
    const settings = AnalyticsReportService.getSettings(guildId);
    const logs = AnalyticsReportService.listLogs(guildId, 50);

    res.json({
      success: true,
      guildId,
      overview: {
        enabled: settings.enabled,
        channelId: settings.channelId,
        messageId: settings.messageId,
        status: settings.status,
        reportInterval: settings.reportInterval,
        lastEditedAt: settings.lastEditedAt || 'Never'
      },
      settings,
      logs
    });
  } catch (err) {
    console.error('[API AnalyticsReports] GET / error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch analytics report settings' });
  }
});

// 2. POST /settings - Update Settings & Included Metrics
router.post('/settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const updates = req.body || {};
    const settings = AnalyticsReportService.updateSettings(guildId, updates);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update settings' });
  }
});

// 3. POST /create-message - Create Initial Persistent Message
router.post('/create-message', async (req, res) => {
  try {
    const { guildId } = req.params;
    const { channelId } = req.body || {};
    const client = getDiscordClient();
    const result = await AnalyticsReportService.createAnalyticsMessage(guildId, channelId, client);
    const updatedSettings = AnalyticsReportService.getSettings(guildId);
    res.json({ success: true, result, settings: updatedSettings });
  } catch (err) {
    console.error('[API AnalyticsReports] POST /create-message error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to create analytics message' });
  }
});

// 4. POST /refresh-now - Edit Existing Persistent Message
router.post('/refresh-now', async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = getDiscordClient();
    const result = await AnalyticsReportService.editAnalyticsMessage(guildId, client);
    const updatedSettings = AnalyticsReportService.getSettings(guildId);
    res.json({ success: true, result, settings: updatedSettings });
  } catch (err) {
    console.error('[API AnalyticsReports] POST /refresh-now error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to refresh analytics message' });
  }
});

// 5. DELETE /message - Delete Persistent Message
router.delete('/message', async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = getDiscordClient();
    const result = await AnalyticsReportService.deleteAnalyticsMessage(guildId, client);
    const updatedSettings = AnalyticsReportService.getSettings(guildId);
    res.json({ success: true, result, settings: updatedSettings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to delete analytics message' });
  }
});

// 6. POST /recreate - One-Click Re-create Missing Message
router.post('/recreate', async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = getDiscordClient();
    const settings = AnalyticsReportService.getSettings(guildId);
    const result = await AnalyticsReportService.createAnalyticsMessage(guildId, settings.channelId, client);
    const updatedSettings = AnalyticsReportService.getSettings(guildId);
    res.json({ success: true, result, settings: updatedSettings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to recreate analytics message' });
  }
});

// 7. GET /logs - Fetch Audit Logs
router.get('/logs', (req, res) => {
  try {
    const { guildId } = req.params;
    const logs = AnalyticsReportService.listLogs(guildId, 50);
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch analytics logs' });
  }
});

module.exports = router;
