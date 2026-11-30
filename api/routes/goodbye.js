/**
 * api/routes/goodbye.js
 * -----------------------------------------------------------------------
 * Goodbye System REST API Route
 * Reads and updates goodbye settings via existing DB repositories & services.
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
 * GET /api/v1/guilds/:guildId/goodbye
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
    const isPluginEnabled = db.plugins.isEnabled(guildId, 'goodbye', true);

    if (!config) {
      return res.status(404).json({ success: false, error: 'Guild configuration not found.' });
    }

    return res.json({
      success: true,
      goodbye: {
        enabled: isPluginEnabled,
        channelId: config.goodbyeChannel,
        message: config.goodbyeMessage,
        theme: card.goodbyeTheme || 'minimal',
        bgType: card.goodbyeBgType || 'theme',
        bgValue: card.goodbyeBgValue || 'discord',
        customText: card.goodbyeCustomText || 'Hope to see you again!',
        mode: card.goodbyeMode || 'dark',
        cardConfig: card.goodbyeConfig || null
      }
    });
  } catch (err) {
    console.error('[API goodbye get error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/goodbye
 */
router.post('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const { enabled, channelId, message, theme, bgType, bgValue, customText, mode, cardConfig } = req.body || {};

    console.log('--- Incoming Goodbye Save Request ---');
    console.log('Guild ID:', guildId);
    console.log('Channel ID:', channelId);
    console.log('Theme:', theme);

    if (!guildId) {
      return res.status(400).json({ success: false, error: 'Guild ID is required.' });
    }

    if (enabled && !channelId) {
      return res.status(400).json({ success: false, error: 'Goodbye Channel ID is required when Goodbye System is enabled.' });
    }

    const db = getDb();

    if (enabled !== undefined) {
      db.plugins.setState(guildId, 'goodbye', !!enabled);
    }

    db.configs.update(guildId, {
      goodbyeChannel: channelId !== undefined ? channelId : undefined,
      goodbyeMessage: message !== undefined ? message : undefined
    });

    db.cards.update(guildId, {
      goodbyeTheme: theme,
      goodbyeBgType: bgType,
      goodbyeBgValue: bgValue,
      goodbyeCustomText: customText,
      goodbyeMode: mode,
      goodbyeConfig: cardConfig !== undefined ? cardConfig : undefined
    });

    // Re-fetch persisted state
    const updatedConfig = db.configs.get(guildId);
    const updatedCard = db.cards.get(guildId);
    const updatedPluginState = db.plugins.isEnabled(guildId, 'goodbye', true);

    const responseData = {
      success: true,
      message: 'Goodbye settings saved successfully!',
      goodbye: {
        enabled: updatedPluginState,
        channelId: updatedConfig.goodbyeChannel,
        message: updatedConfig.goodbyeMessage,
        theme: updatedCard.goodbyeTheme || 'minimal',
        bgType: updatedCard.goodbyeBgType || 'theme',
        bgValue: updatedCard.goodbyeBgValue || 'discord',
        customText: updatedCard.goodbyeCustomText || 'Hope to see you again!',
        mode: updatedCard.goodbyeMode || 'dark',
        cardConfig: updatedCard.goodbyeConfig || null
      }
    };

    return res.json(responseData);
  } catch (err) {
    console.error('[API goodbye post error]', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
