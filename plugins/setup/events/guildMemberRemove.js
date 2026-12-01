/**
 * guildMemberRemove.js
 * -----------------------------------------------------------------------
 * Member Leave Event Listener for Setup Plugin (Vishwa Bot v2.0)
 *
 * Dispatches customized goodbye notifications to designated leaving
 * notification channels.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');

module.exports = {
  name: 'guildMemberRemove',

  async execute(member, client) {
    const db = container.resolve('db');
    const errors = container.resolve('errors');
    
    const guild = member.guild;

    // v6.10: forget the member's verification when they leave. Discord
    // strips all roles on leave, so a stale verified_members row would
    // make a rejoining member look "already verified" while they have
    // no role. Best-effort and first, so it runs even if the goodbye
    // message below fails.
    try {
      const { removeVerified } = require('../../../utils/verificationService');
      if (typeof removeVerified === 'function') {
        removeVerified(db, guild.id, member.id);
      }
    } catch (e) { /* cleanup is best-effort */ }

    try {
      const config = db.configs.get(guild.id);

      // v6.4: farewell channel = configured ID first (cache, else
      // fetch); if not configured, fall back to the channel named
      // 'farewell' (normalized) and persist it. Never fail silently.
      const { findChannelByName } = require('../../../utils/channelLock');
      let goodbyeChannel = null;
      if (config.goodbyeChannel) {
        goodbyeChannel = guild.channels.cache.get(config.goodbyeChannel)
          || await guild.channels.fetch(config.goodbyeChannel).catch(() => null);
      }
      if (!goodbyeChannel) {
        const byName = findChannelByName(guild, 'farewell');
        if (byName) {
          goodbyeChannel = byName;
          db.configs.update(guild.id, { goodbyeChannel: byName.id });
        }
      }
      if (goodbyeChannel) {
          const rawMessage = config.goodbyeMessage || "👋 {user} left **{server}**. Thanks for being part of the squad — you're always welcome back! We're now at {membercount} members.";
          const formattedMessage = rawMessage
            .replace(/{user}/g, `**${member.user.tag}**`)
            .replace(/{server}/g, guild.name)
            .replace(/{membercount}/g, guild.memberCount.toString());

          // Render goodbye card image using ImageService
          const cardConfig = db.cards.get(guild.id);
          const imageService = container.resolve('image');
          let fileAttachment = null;

          try {
            const buffer = await imageService.generateGoodbyeCard(member.user, guild, {
              ...(cardConfig.goodbyeConfig || {}),
              theme: cardConfig.goodbyeTheme,
              bgType: cardConfig.goodbyeBgType,
              bgValue: cardConfig.goodbyeBgValue,
              customText: cardConfig.goodbyeCustomText,
              mode: cardConfig.goodbyeMode
            });
            const { AttachmentBuilder } = require('discord.js');
            fileAttachment = new AttachmentBuilder(buffer, { name: 'goodbye.png' });
          } catch (canvasErr) {
            errors.log(canvasErr, `guildMemberRemove:goodbye_image_render:${guild.id}`);
          }

          const sendPayload = { content: formattedMessage };
          if (fileAttachment) {
            sendPayload.files = [fileAttachment];
          }

          await goodbyeChannel.send(sendPayload).catch(err => {
            errors.log(err, `guildMemberRemove:goodbye_send:${guild.id}`);
          });
      }
    } catch (err) {
      errors.log(err, `guildMemberRemove:main:${guild.id}`);
    }
  }
};
