const express = require('express');
const router = express.Router({ mergeParams: true });
const { XpService } = require('../../plugins/economy/services/XpService');

// 1. GET /api/v1/guilds/:guildId/xp - Full XP Dashboard Aggregated Payload
router.get('/', (req, res) => {
  try {
    const { guildId } = req.params;
    const settings = XpService.getSettings(guildId);
    const ignored = XpService.listIgnoredEntities(guildId);
    const multipliers = XpService.listMultipliers(guildId);
    const levelRewards = XpService.listLevelRewards(guildId);
    const analytics = XpService.getAnalytics(guildId);
    const logs = XpService.getAntiFarmLogs(guildId, { limit: 50 });

    res.json({
      success: true,
      guildId,
      settings,
      ignored,
      multipliers,
      levelRewards,
      analytics,
      logs
    });
  } catch (err) {
    console.error('[API XP] GET / error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch XP data' });
  }
});

// 2. GET & POST Settings
router.get('/settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const settings = XpService.getSettings(guildId);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch XP settings' });
  }
});

router.post('/settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const updates = req.body || {};
    const settings = XpService.updateSettings(guildId, updates);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update XP settings' });
  }
});

// 3. Ignored Entities Management
router.get('/ignored', (req, res) => {
  try {
    const { guildId } = req.params;
    const ignored = XpService.listIgnoredEntities(guildId);
    res.json({ success: true, ignored });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch ignored entities' });
  }
});

router.post('/ignored', (req, res) => {
  try {
    const { guildId } = req.params;
    const { entityType, entityId } = req.body || {};
    if (!entityType || !entityId) {
      return res.status(400).json({ success: false, error: 'entityType and entityId are required' });
    }
    const item = XpService.addIgnoredEntity(guildId, entityType, entityId);
    res.json({ success: true, item });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to add ignored entity' });
  }
});

router.delete('/ignored/:id', (req, res) => {
  try {
    const { guildId, id } = req.params;
    XpService.removeIgnoredEntity(guildId, id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to remove ignored entity' });
  }
});

// 4. Multipliers Management
router.get('/multipliers', (req, res) => {
  try {
    const { guildId } = req.params;
    const multipliers = XpService.listMultipliers(guildId);
    res.json({ success: true, multipliers });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch multipliers' });
  }
});

router.post('/multipliers', (req, res) => {
  try {
    const { guildId } = req.params;
    const data = req.body || {};
    if (!data.multiplierType) {
      return res.status(400).json({ success: false, error: 'multiplierType is required' });
    }
    const item = XpService.saveMultiplier(guildId, data);
    res.json({ success: true, item });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to save multiplier' });
  }
});

router.delete('/multipliers/:id', (req, res) => {
  try {
    const { guildId, id } = req.params;
    XpService.removeMultiplier(guildId, id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to remove multiplier' });
  }
});

// 5. Level Rewards Management
router.get('/level-rewards', (req, res) => {
  try {
    const { guildId } = req.params;
    const levelRewards = XpService.listLevelRewards(guildId);
    res.json({ success: true, levelRewards });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch level rewards' });
  }
});

router.post('/level-rewards', (req, res) => {
  try {
    const { guildId } = req.params;
    const data = req.body || {};
    if (!data.level || !data.rewardType || !data.rewardValue) {
      return res.status(400).json({ success: false, error: 'level, rewardType, and rewardValue are required' });
    }
    const item = XpService.addLevelReward(guildId, data);
    res.json({ success: true, item });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to add level reward' });
  }
});

router.delete('/level-rewards/:id', (req, res) => {
  try {
    const { guildId, id } = req.params;
    XpService.removeLevelReward(guildId, id);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to remove level reward' });
  }
});

// 6. Analytics Endpoint
router.get('/analytics', (req, res) => {
  try {
    const { guildId } = req.params;
    const analytics = XpService.getAnalytics(guildId);
    res.json({ success: true, analytics });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch analytics' });
  }
});

// 7. Anti-Abuse Logs Endpoint
router.get('/logs', (req, res) => {
  try {
    const { guildId } = req.params;
    const { reason, userId, limit } = req.query;
    const logs = XpService.getAntiFarmLogs(guildId, { reason, userId, limit });
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch anti-farm logs' });
  }
});

// 8. POST /test-level-up-notification - Send Test Level-Up Notification
router.post('/test-level-up-notification', async (req, res) => {
  try {
    const { guildId } = req.params;
    const result = await XpService.sendTestLevelUpNotification(guildId);
    res.json({ success: true, result });
  } catch (err) {
    console.error('[API XP] POST /test-level-up-notification error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to send test level-up notification' });
  }
});

module.exports = router;
