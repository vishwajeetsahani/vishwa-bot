const express = require('express');
const router = express.Router({ mergeParams: true });
const db = require('../../utils/database');
const container = require('../../utils/container');
const { authenticateToken } = require('../middleware/auth');

// Helper to determine status by checking Discord directly
async function checkPanelStatus(guildId, type) {
  const client = container.has('client') ? container.resolve('client') : null;
  const panel = db.persistentPanels.get(guildId, type);

  if (!panel || !panel.channelId || !panel.messageId) {
    return {
      channelId: panel ? panel.channelId : null,
      messageId: panel ? panel.messageId : null,
      status: '🔴 Missing',
      createdAt: panel ? panel.createdAt : null,
      updatedAt: panel ? panel.updatedAt : null
    };
  }

  if (!client || !client.isReady()) {
    return panel; // return cached if client not ready
  }

  try {
    const channel = client.channels.cache.get(panel.channelId) || 
      await client.channels.fetch(panel.channelId).catch(() => null);

    if (!channel) {
      db.persistentPanels.set(guildId, type, panel.channelId, null, '🔴 Missing');
      return { ...panel, messageId: null, status: '🔴 Missing' };
    }

    const message = await channel.messages.fetch(panel.messageId).catch(() => null);
    if (!message) {
      db.persistentPanels.set(guildId, type, panel.channelId, null, '🔴 Missing');
      return { ...panel, messageId: null, status: '🔴 Missing' };
    }

    // Status check passes - it's active
    if (panel.status !== '🟢 Active') {
      db.persistentPanels.set(guildId, type, panel.channelId, panel.messageId, '🟢 Active');
    }
    return { ...panel, status: '🟢 Active' };
  } catch (err) {
    console.error(`[Panels Route] Error checking status for ${type}:`, err);
    return panel;
  }
}

// 1. GET /api/v1/guilds/:guildId/panels
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;

    const quest = await checkPanelStatus(guildId, 'quest');
    const economy = await checkPanelStatus(guildId, 'economy');
    const shop = await checkPanelStatus(guildId, 'shop');

    res.json({
      success: true,
      panels: { quest, economy, shop }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. POST /api/v1/guilds/:guildId/panels/:panelType/create
router.post('/:panelType/create', authenticateToken, async (req, res) => {
  try {
    const { guildId, panelType } = req.params;
    const { channelId } = req.body || {};

    if (!channelId) {
      return res.status(400).json({ success: false, error: 'Channel ID is required' });
    }

    if (panelType === 'quest') {
      const questPanel = container.resolve('questPanel');
      db.questSettings.update(guildId, { questChannelId: channelId });
      await questPanel.sendOrUpdatePanel(guildId);
      
      const settings = db.questSettings.get(guildId);
      const messageId = settings.questPanelMessageId;
      if (messageId) {
        db.persistentPanels.set(guildId, 'quest', channelId, messageId, '🟢 Active');
      } else {
        throw new Error('Failed to create Quest Board message in Discord.');
      }
    } else if (panelType === 'economy') {
      const economyPanel = container.resolve('economyPanel');
      await economyPanel.sendOrUpdatePanel(guildId, channelId);
    } else if (panelType === 'shop') {
      const shopPanel = container.resolve('shopPanel');
      db.configs.update(guildId, { shopChannel: channelId });
      await shopPanel.sendOrUpdatePanel(guildId, channelId);
    } else {
      return res.status(400).json({ success: false, error: `Unknown panel type: ${panelType}` });
    }

    const panel = await checkPanelStatus(guildId, panelType);
    res.json({ success: true, panel });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. POST /api/v1/guilds/:guildId/panels/:panelType/refresh
router.post('/:panelType/refresh', authenticateToken, async (req, res) => {
  try {
    const { guildId, panelType } = req.params;

    const panel = db.persistentPanels.get(guildId, panelType);
    if (!panel || !panel.channelId) {
      return res.status(400).json({ success: false, error: 'Panel has not been deployed yet' });
    }

    if (panelType === 'quest') {
      const questPanel = container.resolve('questPanel');
      await questPanel.sendOrUpdatePanel(guildId);
    } else if (panelType === 'economy') {
      const economyPanel = container.resolve('economyPanel');
      await economyPanel.sendOrUpdatePanel(guildId);
    } else if (panelType === 'shop') {
      const shopPanel = container.resolve('shopPanel');
      await shopPanel.sendOrUpdatePanel(guildId);
    } else {
      return res.status(400).json({ success: false, error: `Unknown panel type: ${panelType}` });
    }

    const updated = await checkPanelStatus(guildId, panelType);
    res.json({ success: true, panel: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 4. POST /api/v1/guilds/:guildId/panels/:panelType/delete
router.post('/:panelType/delete', authenticateToken, async (req, res) => {
  try {
    const { guildId, panelType } = req.params;
    const client = container.resolve('client');

    const panel = db.persistentPanels.get(guildId, panelType);
    if (panel && panel.channelId && panel.messageId) {
      try {
        const channel = client.channels.cache.get(panel.channelId) || 
          await client.channels.fetch(panel.channelId).catch(() => null);
        if (channel) {
          const message = await channel.messages.fetch(panel.messageId).catch(() => null);
          if (message) {
            await message.delete().catch(() => null);
          }
        }
      } catch (err) {
        console.warn('[Panels Route] Error deleting Discord panel message:', err);
      }
    }

    // Clear settings representation
    if (panelType === 'quest') {
      db.questSettings.update(guildId, { questPanelMessageId: null });
    }

    db.persistentPanels.delete(guildId, panelType);

    res.json({
      success: true,
      panel: {
        channelId: panel ? panel.channelId : null,
        messageId: null,
        status: '🔴 Missing'
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
