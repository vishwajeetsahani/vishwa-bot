/**
 * api/routes/socialQuests.js
 * -----------------------------------------------------------------------
 * Social Media Quests REST API Router
 * -----------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router({ mergeParams: true });
const db = require('../../utils/database');
const container = require('../../utils/container');
const { authenticateToken } = require('../middleware/auth');

/**
 * GET /api/v1/guilds/:guildId/social-quests
 * Fetch social quests settings and submissions list
 */
router.get('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    if (!guildId) {
      return res.status(400).json({ success: false, error: 'Guild ID is required.' });
    }

    const quests = db.socialQuests.get(guildId);
    const submissions = db.socialSubmissions.getAll(guildId);
    const ecoSettings = db.economySettings.get(guildId);
    const currencySymbol = ecoSettings ? ecoSettings.currencySymbol : '🪙';
    const currencyName = ecoSettings ? ecoSettings.currencyName : 'Coins';

    res.json({
      success: true,
      quests,
      submissions,
      currencySymbol,
      currencyName
    });
  } catch (err) {
    console.error('[API Social Quests Get Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/social-quests/settings
 * Save social media quests configurations
 */
router.post('/settings', authenticateToken, async (req, res) => {
  try {
    const { guildId } = req.params;
    const { type, title, description, enabled, rewardCoins, targetUrl } = req.body || {};

    if (!guildId || !type) {
      return res.status(400).json({ success: false, error: 'Guild ID and Quest Type are required.' });
    }

    const updated = db.socialQuests.update(guildId, type, {
      title,
      description,
      enabled,
      rewardCoins,
      targetUrl
    });

    // Update main panel immediately if registered
    const questPanel = container.has('questPanel') ? container.resolve('questPanel') : null;
    if (questPanel) {
      await questPanel.sendOrUpdatePanel(guildId).catch(() => null);
    }

    res.json({
      success: true,
      quest: updated,
      message: 'Quest settings updated successfully!'
    });
  } catch (err) {
    console.error('[API Social Quests Update Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/guilds/:guildId/social-quests/submissions/:submissionId/review
 * Approve or Reject social media quest submission
 */
router.post('/submissions/:submissionId/review', authenticateToken, async (req, res) => {
  try {
    const { guildId, submissionId } = req.params;
    const { status, reason, adminName } = req.body || {};

    if (!guildId || !submissionId || !status) {
      return res.status(400).json({ success: false, error: 'Parameters missing.' });
    }

    // Retrieve submission
    const submission = db.socialSubmissions.get(submissionId);
    if (!submission) {
      return res.status(404).json({ success: false, error: 'Submission not found.' });
    }

    if (submission.status !== 'pending') {
      return res.status(400).json({ success: false, error: 'Submission has already been reviewed.' });
    }

    const quest = db.socialQuests.getType(guildId, submission.questType);
    if (!quest) {
      return res.status(404).json({ success: false, error: 'Social media quest configuration not found.' });
    }

    const client = container.has('client') ? container.resolve('client') : null;
    const questPanel = container.has('questPanel') ? container.resolve('questPanel') : null;
    const user = client ? (client.users.cache.get(submission.userId) || await client.users.fetch(submission.userId).catch(() => null)) : null;

    if (status === 'approved') {
      // Award configured coins
      const rewardCoins = quest.rewardCoins || 200;
      const currEco = db.economy.get(guildId, submission.userId);
      const currentCoins = currEco ? (currEco.coins || 0) : 0;
      db.economy.updateCoins(guildId, submission.userId, currentCoins + rewardCoins);

      // Review submission status in SQLite
      db.socialSubmissions.review(submissionId, 'approved', adminName || 'Admin', reason);

      const icon = submission.questType === 'youtube' ? '📺' : (submission.questType === 'instagram' ? '📷' : '⭐');

      // Log success alerts
      if (questPanel) {
        await questPanel.sendLogEmbed(guildId, 'Submission Approved', {
          user: user || { toString: () => `<@${submission.userId}>` },
          questTitle: `${icon} ${quest.title}`,
          rewardCoins,
          moderator: adminName || 'Administrator'
        });

        await questPanel.sendLogEmbed(guildId, 'Reward Granted', {
          user: user || { toString: () => `<@${submission.userId}>` },
          questTitle: `${icon} ${quest.title}`,
          rewardCoins,
          moderator: adminName || 'Administrator'
        });
      }

      // Try sending a DM notification to the user
      if (user) {
        await user.send(`🎉 Quest Approved!\n\nReward:\n💰 ${rewardCoins} Coins\n\nCongratulations!`).catch(() => null);
      }
    } else {
      // Reject submission
      db.socialSubmissions.review(submissionId, 'rejected', adminName || 'Admin', reason);

      const icon = submission.questType === 'youtube' ? '📺' : (submission.questType === 'instagram' ? '📷' : '⭐');

      // Log rejection alert
      if (questPanel) {
        await questPanel.sendLogEmbed(guildId, 'Submission Rejected', {
          user: user || { toString: () => `<@${submission.userId}>` },
          questTitle: `${icon} ${quest.title}`,
          moderator: adminName || 'Administrator',
          reason
        });
      }

      // Try sending a DM notification to the user
      if (user) {
        await user.send(`❌ Quest Rejected\n\nReason:\n${reason || 'No reason provided.'}\n\nPlease submit a new screenshot.`).catch(() => null);
      }
    }

    // Refresh main panel UI state
    if (questPanel) {
      await questPanel.sendOrUpdatePanel(guildId).catch(() => null);
    }

    res.json({
      success: true,
      message: `Submission successfully ${status}!`
    });
  } catch (err) {
    console.error('[API Social Quests Review Error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
