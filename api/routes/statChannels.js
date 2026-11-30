const express = require('express');
const router = express.Router({ mergeParams: true });
const { StatChannelService } = require('../../plugins/community/services/StatChannelService');
const container = require('../../utils/container');

function getDiscordClient() {
  return container.has('client') ? container.resolve('client') : null;
}

// 1. GET /api/v1/guilds/:guildId/stat-channels - Aggregated Dashboard Data
router.get('/', (req, res) => {
  try {
    const { guildId } = req.params;
    const channels = StatChannelService.listStatChannels(guildId);
    const logs = StatChannelService.listLogs(guildId, 50);

    const voiceCount = channels.filter(c => c.channelType === 'GUILD_VOICE').length;
    const textCount = channels.filter(c => c.channelType === 'GUILD_TEXT').length;
    const lastUpdate = channels.reduce((latest, c) => {
      if (!c.lastUpdatedAt) return latest;
      return !latest || new Date(c.lastUpdatedAt) > new Date(latest) ? c.lastUpdatedAt : latest;
    }, null);

    res.json({
      success: true,
      guildId,
      overview: {
        totalChannels: channels.length,
        voiceCount,
        textCount,
        lastUpdate: lastUpdate || 'Never',
        refreshInterval: 300,
        systemStatus: 'ACTIVE'
      },
      channels,
      logs
    });
  } catch (err) {
    console.error('[API StatChannels] GET / error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch statistics channels' });
  }
});

// 2. POST / - Create Statistic Channel
router.post('/', async (req, res) => {
  try {
    const { guildId } = req.params;
    const data = req.body || {};
    if (!data.statType || !data.nameTemplate) {
      return res.status(400).json({ success: false, error: 'statType and nameTemplate are required' });
    }
    const client = getDiscordClient();
    const item = await StatChannelService.createStatChannel(guildId, data, client);
    res.json({ success: true, item });
  } catch (err) {
    console.error('[API StatChannels] POST / error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to create statistic channel' });
  }
});

// 3. POST /default-pack - Create Default Pack
router.post('/default-pack', async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = getDiscordClient();
    const createdItems = await StatChannelService.createDefaultPack(guildId, client);
    res.json({ success: true, createdItems });
  } catch (err) {
    console.error('[API StatChannels] POST /default-pack error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to create default statistics pack' });
  }
});

// 4. POST /refresh-now - Trigger Immediate Manual Refresh
router.post('/refresh-now', async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = getDiscordClient();
    if (client) {
      await StatChannelService.processSweepWorker(client);
    }
    res.json({ success: true, message: 'Refresh sweep triggered' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to refresh statistics channels' });
  }
});

// 5. PUT /:id - Update Statistic Channel Configuration
router.put('/:id', async (req, res) => {
  try {
    const { guildId, id } = req.params;
    const updates = req.body || {};
    const client = getDiscordClient();
    const updated = await StatChannelService.updateStatChannel(guildId, id, updates, client);
    res.json({ success: true, item: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update statistic channel' });
  }
});

// 6. DELETE /:id - Delete Statistic Channel
router.delete('/:id', async (req, res) => {
  try {
    const { guildId, id } = req.params;
    const client = getDiscordClient();
    await StatChannelService.deleteStatChannel(guildId, id, client);
    res.json({ success: true, id });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to delete statistic channel' });
  }
});

// 7. POST /:id/duplicate - Duplicate Statistic Channel
router.post('/:id/duplicate', async (req, res) => {
  try {
    const { guildId, id } = req.params;
    const client = getDiscordClient();
    const duplicated = await StatChannelService.duplicateStatChannel(guildId, id, client);
    res.json({ success: true, item: duplicated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to duplicate statistic channel' });
  }
});

module.exports = router;
