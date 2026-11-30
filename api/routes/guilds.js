/**
 * api/routes/guilds.js
 * -----------------------------------------------------------------------
 * Guilds Management API Endpoint
 * -----------------------------------------------------------------------
 */

const express = require('express');
const container = require('../../utils/container');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

/**
 * GET /api/v1/guilds
 * List all Discord servers where the bot exists
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const client = container.has('client') ? container.resolve('client') : null;
    if (!client || !client.isReady()) {
      return res.json({
        success: true,
        guilds: []
      });
    }

    const guilds = [];
    for (const [id, guild] of client.guilds.cache) {
      let ownerTag = 'Unknown Owner';
      try {
        const owner = await guild.fetchOwner().catch(() => null);
        if (owner) ownerTag = owner.user.tag;
      } catch {}

      guilds.push({
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ dynamic: true, size: 128 }),
        memberCount: guild.memberCount,
        ownerId: guild.ownerId,
        ownerTag,
        botStatus: 'Online',
        joinedAt: guild.joinedAt
      });
    }

    return res.json({
      success: true,
      guilds
    });
  } catch (err) {
    console.error('[API guilds error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/guilds/:guildId
 * Fetch specific guild details
 */
router.get('/:guildId', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = container.has('client') ? container.resolve('client') : null;
    if (!client) return res.status(503).json({ success: false, error: 'Discord client offline' });

    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return res.status(404).json({ success: false, error: 'Guild not found' });

    let ownerTag = 'Unknown Owner';
    try {
      const owner = await guild.fetchOwner().catch(() => null);
      if (owner) ownerTag = owner.user.tag;
    } catch {}

    return res.json({
      success: true,
      guild: {
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ dynamic: true, size: 256 }),
        memberCount: guild.memberCount,
        ownerId: guild.ownerId,
        ownerTag,
        botStatus: 'Online'
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/guilds/:guildId/channels
 * Fetch text channels for channel dropdowns
 */
router.get('/:guildId/channels', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = container.has('client') ? container.resolve('client') : null;
    if (!client) return res.status(503).json({ success: false, error: 'Discord client offline' });

    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return res.status(404).json({ success: false, error: 'Guild not found' });

    const channels = guild.channels.cache
      .filter(c => c.isTextBased())
      .map(c => ({
        id: c.id,
        name: c.name,
        type: c.type
      }));

    return res.json({
      success: true,
      channels
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/guilds/:guildId/roles
 * Fetch roles for role dropdowns
 */
router.get('/:guildId/roles', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const client = container.has('client') ? container.resolve('client') : null;
    if (!client) return res.status(503).json({ success: false, error: 'Discord client offline' });

    const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return res.status(404).json({ success: false, error: 'Guild not found' });

    const roles = guild.roles.cache
      .filter(r => r.name !== '@everyone')
      .map(r => ({
        id: r.id,
        name: r.name,
        color: r.hexColor
      }));

    return res.json({
      success: true,
      roles
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
