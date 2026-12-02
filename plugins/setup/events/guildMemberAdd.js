/**
 * guildMemberAdd.js
 * -----------------------------------------------------------------------
 * Member Join Event Listener for Setup Plugin (Vishwa Bot v2.0)
 *
 * Automatically assigns configured auto-roles and dispatches customized
 * welcome alerts to designated greeting channels.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const { MAINTENANCE_NOTICE } = require('../../../utils/verificationService');

module.exports = {
  name: 'guildMemberAdd',

  async execute(member, client) {
    const db = container.resolve('db');
    const errors = container.resolve('errors');
    
    const guild = member.guild;

    try {
      const config = db.configs.get(guild.id);

      // -----------------------------------------------------------------
      // Dispatch Welcome Alert Message
      // -----------------------------------------------------------------
      // v6.4: welcome channel = configured ID first (cache, else fetch);
      // if not configured, fall back to the channel named 'welcome'
      // (normalized — matches the stylised name) and persist it, so the
      // next join uses it directly. Never fail silently.
      const { findChannelByName } = require('../../../utils/channelLock');
      let welcomeChannel = null;
      if (config.welcomeChannel) {
        welcomeChannel = guild.channels.cache.get(config.welcomeChannel)
          || await guild.channels.fetch(config.welcomeChannel).catch(() => null);
      }
      if (!welcomeChannel) {
        const byName = findChannelByName(guild, 'welcome');
        if (byName) {
          welcomeChannel = byName;
          db.configs.update(guild.id, { welcomeChannel: byName.id });
        }
      }
      if (welcomeChannel) {
          const rawMessage = config.welcomeMessage || "🎮 Welcome {user} to **{server}** — you're member #{membercount}!\nFirst: click ✅ Verify in <#1577318996716290179> to unlock the server, then pick your roles in <#1577389339581612163> and check <#1529121896602533888> for the latest MLBB leaks & events. GLHF! 🏆";
          let formattedMessage = rawMessage
            .replace(/{user}/g, member.toString())
            .replace(/{server}/g, guild.name)
            .replace(/{membercount}/g, guild.memberCount.toString());

          // v6.26: maintenance notice — same words as the #verify panel
          // banner. Appended only while maintenance is ON; the Option A
          // welcome text itself is never edited, so turning maintenance
          // off restores the exact original message.
          if (config.maintenanceMode) {
            formattedMessage += `\n\n${MAINTENANCE_NOTICE}`;
          }

          // Render welcome card image using ImageService
          const cardConfig = db.cards.get(guild.id);
          const imageService = container.resolve('image');
          let fileAttachment = null;

          try {
            const buffer = await imageService.generateWelcomeCard(member.user, guild, {
              ...(cardConfig.welcomeConfig || {}),
              theme: cardConfig.welcomeTheme,
              bgType: cardConfig.welcomeBgType,
              bgValue: cardConfig.welcomeBgValue,
              customText: cardConfig.welcomeCustomText,
              mode: cardConfig.welcomeMode
            });
            const { AttachmentBuilder } = require('discord.js');
            fileAttachment = new AttachmentBuilder(buffer, { name: 'welcome.png' });
          } catch (canvasErr) {
            errors.log(canvasErr, `guildMemberAdd:welcome_image_render:${guild.id}`);
          }

          const sendPayload = { content: formattedMessage };
          if (fileAttachment) {
            sendPayload.files = [fileAttachment];
          }

          await welcomeChannel.send(sendPayload).catch(err => {
            errors.log(err, `guildMemberAdd:welcome_send:${guild.id}`);
          });
      }

      // -----------------------------------------------------------------
      // Assign Configured Auto-Role
      // v6.3: when the verification gate is ON (the default), do NOT
      // hand out the auto-role on join — the member gets it only by
      // clicking ✅ Verify (utils/verificationService.js). Giving it
      // here would let anyone straight into every room without
      // verifying, defeating the gate.
      // -----------------------------------------------------------------
      if (config.verificationEnabled !== false && config.autoRole) {
        // Verification gate is on: role is granted by the Verify button.
      } else if (config.autoRole) {
        const role = guild.roles.cache.get(config.autoRole);
        if (role) {
          const botMe = guild.members.me;
          
          // Verify role hierarchy before attempting to add role
          if (botMe && botMe.roles.highest.position > role.position) {
            await member.roles.add(role, 'Auto-role on member join').catch(err => {
              errors.log(err, `guildMemberAdd:autorole_assign:${guild.id}`);
            });
          } else {
            console.warn(`[Auto-Role] Skipped assigning "${role.name}" in "${guild.name}" — role position exceeds bot hierarchy.`);
          }
        }
      }
    } catch (err) {
      errors.log(err, `guildMemberAdd:main:${guild.id}`);
    }
  }
};
