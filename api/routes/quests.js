/**
 * api/routes/quests.js
 * -----------------------------------------------------------------------
 * Quest Manager REST API Route (v1 Versioned)
 * Exposes Search, Filtering, Sorting, Pagination, CRUD, Duplicate, Toggle,
 * and User Progress Tracking.
 * -----------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const questService = require('../../plugins/economy/services/QuestService');
const { authenticateToken } = require('../middleware/auth');

/**
 * GET /api/v1/guilds/:guildId/quests
 * Search, Filter, Sort, Paginate Quests
 */
router.get('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    if (!guildId) {
      return res.status(400).json({ success: false, error: 'Guild ID is required.' });
    }

    const options = {
      search: req.query.search || '',
      category: req.query.category || 'all',
      questType: req.query.questType || 'all',
      objectiveType: req.query.objectiveType || 'all',
      enabled: req.query.enabled || 'all',
      sortBy: req.query.sortBy || 'createdAt',
      sortOrder: req.query.sortOrder || 'desc',
      page: parseInt(req.query.page) || 1,
      limit: parseInt(req.query.limit) || 10
    };

    const result = questService.listQuests(guildId, options);
    res.json({
      success: true,
      ...result
    });
  } catch (err) {
    console.error('[API Quests List Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/guilds/:guildId/quests/:questId
 */
router.get('/:questId', authenticateToken, (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const quest = questService.getQuest(guildId, questId);
    if (!quest) {
      return res.status(404).json({ success: false, error: 'Quest not found.' });
    }
    res.json({ success: true, quest });
  } catch (err) {
    console.error('[API Quest Get Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests
 * Create a New Quest
 */
router.post('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const questData = req.body || {};

    if (!questData.name || !questData.name.trim()) {
      return res.status(400).json({ success: false, error: 'Quest name is required.' });
    }

    const quest = questService.createQuest(guildId, questData);
    res.json({
      success: true,
      message: 'Quest created successfully!',
      quest
    });
  } catch (err) {
    console.error('[API Quest Create Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PUT /api/v1/guilds/:guildId/quests/:questId
 * Update an existing Quest
 */
router.put('/:questId', authenticateToken, (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const updates = req.body || {};

    const updatedQuest = questService.updateQuest(guildId, questId, updates);
    if (!updatedQuest) {
      return res.status(404).json({ success: false, error: 'Quest not found.' });
    }

    res.json({
      success: true,
      message: 'Quest updated successfully!',
      quest: updatedQuest
    });
  } catch (err) {
    console.error('[API Quest Update Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * DELETE /api/v1/guilds/:guildId/quests/:questId
 */
router.delete('/:questId', authenticateToken, (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const deleted = questService.deleteQuest(guildId, questId);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Quest not found or already deleted.' });
    }
    res.json({
      success: true,
      message: 'Quest deleted successfully!'
    });
  } catch (err) {
    console.error('[API Quest Delete Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/:questId/duplicate
 */
router.post('/:questId/duplicate', authenticateToken, (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const duplicated = questService.duplicateQuest(guildId, questId);
    if (!duplicated) {
      return res.status(404).json({ success: false, error: 'Quest not found to duplicate.' });
    }
    res.json({
      success: true,
      message: 'Quest duplicated successfully!',
      quest: duplicated
    });
  } catch (err) {
    console.error('[API Quest Duplicate Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * PATCH /api/v1/guilds/:guildId/quests/:questId/toggle
 */
router.patch('/:questId/toggle', authenticateToken, (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const { enabled } = req.body || {};

    const quest = questService.toggleQuest(guildId, questId, !!enabled);
    if (!quest) {
      return res.status(404).json({ success: false, error: 'Quest not found.' });
    }

    res.json({
      success: true,
      message: `Quest ${quest.enabled ? 'enabled' : 'disabled'} successfully!`,
      quest
    });
  } catch (err) {
    console.error('[API Quest Toggle Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/guilds/:guildId/quests/user/:userId
 * Fetch User Progress
 */
router.get('/user/:userId', authenticateToken, (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const quests = questService.getUserQuests(guildId, userId);
    res.json({
      success: true,
      quests
    });
  } catch (err) {
    console.error('[API User Quests Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/:questId/claim
 * Claim Quest Reward via API / Dashboard
 */
router.post('/:questId/claim', authenticateToken, async (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const { userId } = req.body || {};

    if (!userId) {
      return res.status(400).json({ success: false, error: 'User ID is required to claim quest.' });
    }

    const result = await questService.claimQuest(guildId, userId, questId);
    res.json({
      success: true,
      message: 'Quest rewards claimed successfully!',
      quest: result.quest,
      progress: result.progress
    });
  } catch (err) {
    console.error('[API Quest Claim Error]', err);
    res.status(400).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/guilds/:guildId/quests/settings
 * Fetch Quest Generator Settings
 */
router.get('/settings', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const db = require('../../utils/database');
    const settings = db.questSettings.get(guildId);
    res.json({
      success: true,
      settings
    });
  } catch (err) {
    console.error('[API Quest Settings GET Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/settings
 * Update Quest Generator Settings
 */
router.post('/settings', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const db = require('../../utils/database');
    const settings = db.questSettings.update(guildId, req.body);
    res.json({
      success: true,
      message: 'Quest settings updated successfully!',
      settings
    });
  } catch (err) {
    console.error('[API Quest Settings POST Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/rotate
 * Force manual trigger of Quest Rotation
 */
router.post('/rotate', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const db = require('../../utils/database');
    
    // Clear last rotation history to force re-generation
    db.sqlite.exec(`DELETE FROM quest_rotations WHERE guild_id = '${guildId}'`);
    
    const questGenerator = require('../../plugins/economy/services/QuestGenerator');
    await questGenerator.checkAndRotateQuests(guildId);
    
    res.json({
      success: true,
      message: 'Quests successfully rotated and re-generated!'
    });
  } catch (err) {
    console.error('[API Quest Rotate Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/panel/create
 * Create Quest Panel Message
 */
router.post('/panel/create', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const questPanel = container.resolve('questPanel');
    
    await questPanel.sendOrUpdatePanel(guildId);
    
    res.json({ success: true, message: 'Quest Panel created successfully!' });
  } catch (err) {
    console.error('[API Quest Panel Create Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/panel/recreate
 * Recreate Quest Panel Message
 */
router.post('/panel/recreate', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const db = require('../../utils/database');
    const container = require('../../utils/container');
    const questPanel = container.resolve('questPanel');
    
    const settings = db.questSettings.get(guildId);
    if (settings && settings.questChannelId && settings.questPanelMessageId) {
      const client = container.resolve('client');
      const channel = client.channels.cache.get(settings.questChannelId) || 
        await client.channels.fetch(settings.questChannelId).catch(() => null);
      if (channel) {
        const msg = await channel.messages.fetch(settings.questPanelMessageId).catch(() => null);
        if (msg) {
          await msg.delete().catch(() => null);
        }
      }
    }
    
    db.questSettings.update(guildId, { questPanelMessageId: null });
    await questPanel.sendOrUpdatePanel(guildId);
    
    res.json({ success: true, message: 'Quest Panel recreated successfully!' });
  } catch (err) {
    console.error('[API Quest Panel Recreate Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/panel/delete
 * Delete Quest Panel Message
 */
router.post('/panel/delete', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const db = require('../../utils/database');
    const container = require('../../utils/container');
    
    const settings = db.questSettings.get(guildId);
    if (settings && settings.questChannelId && settings.questPanelMessageId) {
      const client = container.resolve('client');
      const channel = client.channels.cache.get(settings.questChannelId) || 
        await client.channels.fetch(settings.questChannelId).catch(() => null);
      if (channel) {
        const msg = await channel.messages.fetch(settings.questPanelMessageId).catch(() => null);
        if (msg) {
          await msg.delete().catch(() => null);
        }
      }
    }
    
    db.questSettings.update(guildId, { questPanelMessageId: null });
    res.json({ success: true, message: 'Quest Panel message deleted.' });
  } catch (err) {
    console.error('[API Quest Panel Delete Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/panel/test-log
 * Test Quest Log message dispatch
 */
router.post('/panel/test-log', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const questPanel = container.resolve('questPanel');
    
    await questPanel.sendLogEmbed(guildId, 'Test Log');
    res.json({ success: true, message: 'Test log alert dispatched!' });
  } catch (err) {
    console.error('[API Quest Panel Test Log Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/quests/:questId/verify
 * Admin approval or rejection for manual verification quests
 */
router.post('/:questId/verify', authenticateToken, async (req, res) => {
  try {
    const { guildId, questId } = req.params;
    const { userId, status, reason, adminName } = req.body || {};
    
    if (!userId) {
      return res.status(400).json({ success: false, error: 'User ID is required.' });
    }
    
    const db = require('../../utils/database');
    const container = require('../../utils/container');
    const questService = require('../../plugins/economy/services/QuestService');
    const questPanel = container.resolve('questPanel');
    const client = container.resolve('client');
    
    const quest = questService.getQuest(guildId, questId);
    if (!quest) {
      return res.status(404).json({ success: false, error: 'Quest not found.' });
    }
    
    const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
    if (!user) {
      return res.status(404).json({ success: false, error: 'Discord user not resolved.' });
    }
    
    if (status === 'approved') {
      // Complete quest immediately by tracking progress to target value
      await questService.trackProgress(guildId, userId, quest.objectiveType, quest.targetValue);
      await questPanel.sendLogEmbed(guildId, 'Manual Quest Approved', {
        user,
        quest,
        approver: adminName || 'Administrator',
        reason
      });
    } else {
      await questPanel.sendLogEmbed(guildId, 'Manual Quest Rejected', {
        user,
        quest,
        rejecter: adminName || 'Administrator',
        reason
      });
    }
    
    res.json({ success: true, message: `Quest progress verification ${status} successfully!` });
  } catch (err) {
    console.error('[API Quest Manual Verification Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
