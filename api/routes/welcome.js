/**
 * api/routes/welcome.js
 * -----------------------------------------------------------------------
 * Welcome System REST API Route
 * Reads and updates welcome settings via existing DB repositories & services.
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

/**
 * GET /api/v1/guilds/:guildId/welcome
 */
router.get('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;

    if (!guildId) {
      return res.status(400).json({ success: false, error: 'Guild ID is required.' });
    }

    const db = getDb();
    const config = db.configs.get(guildId);
    const card = db.cards.get(guildId);
    const isPluginEnabled = db.plugins.isEnabled(guildId, 'welcome', true);

    if (!config) {
      return res.status(404).json({ success: false, error: 'Guild configuration not found.' });
    }

    return res.json({
      success: true,
      welcome: {
        enabled: isPluginEnabled,
        channelId: config.welcomeChannel,
        message: config.welcomeMessage,
        theme: card.welcomeTheme || 'minimal',
        bgType: card.welcomeBgType || 'theme',
        bgValue: card.welcomeBgValue || 'discord',
        customText: card.welcomeCustomText || 'Welcome to the server!',
        mode: card.welcomeMode || 'dark',
        cardConfig: card.welcomeConfig || null
      }
    });
  } catch (err) {
    console.error('[API welcome get error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/welcome
 */
router.post('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const { enabled, channelId, message, theme, bgType, bgValue, customText, mode, cardConfig } = req.body || {};

    console.log('--- Incoming Welcome Save Request ---');
    console.log('Guild ID:', guildId);
    console.log('Channel ID:', channelId);
    console.log('Theme:', theme);

    if (!guildId) {
      return res.status(400).json({ success: false, error: 'Guild ID is required.' });
    }

    if (enabled && !channelId) {
      return res.status(400).json({ success: false, error: 'Welcome Channel ID is required when Welcome System is enabled.' });
    }

    const db = getDb();

    if (enabled !== undefined) {
      db.plugins.setState(guildId, 'welcome', !!enabled);
    }

    db.configs.update(guildId, {
      welcomeChannel: channelId !== undefined ? channelId : undefined,
      welcomeMessage: message !== undefined ? message : undefined
    });

    db.cards.update(guildId, {
      welcomeTheme: theme,
      welcomeBgType: bgType,
      welcomeBgValue: bgValue,
      welcomeCustomText: customText,
      welcomeMode: mode,
      welcomeConfig: cardConfig !== undefined ? cardConfig : undefined
    });

    // Re-fetch persisted state
    const updatedConfig = db.configs.get(guildId);
    const updatedCard = db.cards.get(guildId);
    const updatedPluginState = db.plugins.isEnabled(guildId, 'welcome', true);

    const responseData = {
      success: true,
      message: 'Welcome settings saved successfully!',
      welcome: {
        enabled: updatedPluginState,
        channelId: updatedConfig.welcomeChannel,
        message: updatedConfig.welcomeMessage,
        theme: updatedCard.welcomeTheme || 'minimal',
        bgType: updatedCard.welcomeBgType || 'theme',
        bgValue: updatedCard.welcomeBgValue || 'discord',
        customText: updatedCard.welcomeCustomText || 'Welcome to the server!',
        mode: updatedCard.welcomeMode || 'dark',
        cardConfig: updatedCard.welcomeConfig || null
      }
    };

    return res.json(responseData);
  } catch (err) {
    console.error('[API welcome post error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
