const { ChannelType } = require('discord.js');
const db = require('../utils/database');
const container = require('../utils/container');

module.exports = {
  name: 'messageCreate',
  /**
   * @param {import('discord.js').Message} message
   * @param {import('discord.js').Client} client
   */
  async execute(message, client) {
    // Only handle DMs from non-bots
    if (message.guild || message.author?.bot) return;

    try {
      const userId = message.author.id;
      const session = db.pendingDmSessions.get(userId);
      if (!session) return;

      const { guildId, questType } = session;

      // 6. Bot validates:
      // ✓ Image exists
      const attachment = message.attachments.first();
      if (!attachment) {
        return message.reply('❌ Please upload a screenshot image directly in this DM. No usernames, image links, or external websites are allowed.');
      }

      // ✓ Valid format: PNG, JPG, JPEG, WEBP (case-insensitive)
      const allowedExtensions = ['png', 'jpg', 'jpeg', 'webp'];
      const filename = attachment.name?.toLowerCase() || '';
      const extension = filename.split('.').pop();
      const contentType = attachment.contentType?.toLowerCase() || '';
      const isValidFormat = allowedExtensions.includes(extension) || contentType.startsWith('image/');

      if (!isValidFormat) {
        return message.reply('❌ Invalid image format. Accepted formats are: PNG, JPG, JPEG, WEBP.');
      }

      // ✓ User has not completed or already submitted the quest
      const currentSub = db.socialSubmissions.getUserSubmission(guildId, userId, questType);
      if (currentSub) {
        if (currentSub.status === 'approved') {
          db.pendingDmSessions.delete(userId);
          return message.reply('❌ You have already completed this quest and received your reward.');
        }
        if (currentSub.status === 'pending') {
          db.pendingDmSessions.delete(userId);
          return message.reply('❌ You already have a pending submission for this quest. Please wait for the moderators to review it.');
        }
      }

      // Fetch quest settings to get correct title and reward
      const socialQuests = db.socialQuests.get(guildId);
      const quest = socialQuests.find(q => q.questType === questType);
      if (!quest || !quest.enabled) {
        db.pendingDmSessions.delete(userId);
        return message.reply('❌ This quest is no longer active on the server.');
      }

      // 7. Save the submission to SQLite immediately
      const displayUsername = `@${message.author.username}`;
      db.socialSubmissions.submit(
        guildId,
        userId,
        questType,
        displayUsername,
        attachment.url,
        attachment.name || 'screenshot.png',
        message.id
      );

      // Log the Submission Created event
      const questPanel = container.has('questPanel') ? container.resolve('questPanel') : null;
      if (questPanel) {
        const icon = questType === 'youtube' ? '📺' : (questType === 'instagram' ? '📷' : '⭐');
        await questPanel.sendLogEmbed(guildId, 'Submission Created', {
          user: message.author,
          questTitle: `${icon} ${quest.title}`,
          rewardCoins: quest.rewardCoins || 200,
          timestamp: Math.floor(Date.now() / 1000)
        });

        // Update Quest Panel message state
        await questPanel.sendOrUpdatePanel(guildId).catch(() => null);
      }

      // Delete the active DM session
      db.pendingDmSessions.delete(userId);

      // 8. Player receives confirmation
      return message.reply('✅ Your proof has been submitted successfully.\n\nOur moderators will review it shortly.');

    } catch (err) {
      if (container.has('errors')) {
        container.resolve('errors').log(err, 'event:messageCreate:dm_social_proof');
      } else {
        console.error('[messageCreate DM] Error handling social quest proof submission:', err);
      }
      return message.reply('⚠️ An error occurred while processing your submission. Please try again later.');
    }
  }
};
