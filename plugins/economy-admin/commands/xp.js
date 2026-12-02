const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const { enforceEconomyManager } = require('../middleware');
const { XpService } = require('../../economy/services/XpService');
const eventBus = require('../../../utils/eventBus');

// v6.21: sane per-command cap for admin XP grants — same 1,000,000 as the
// /eco coin cap (v6.20). Without it a typo could grant up to ~2.1 billion
// XP (Discord's integer max) and jump a user to level ~145 in one command.
const ADMIN_XP_CAP = 1000000;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('xp')
    .setDescription('Manage user XP and level.')
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add XP to a user.')
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addIntegerOption(option => option.setName('amount').setDescription('The amount of XP to add (max 1,000,000)').setRequired(true).setMinValue(1).setMaxValue(ADMIN_XP_CAP))
        .addStringOption(option => option.setName('reason').setDescription('The reason for adding XP').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove XP from a user.')
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addIntegerOption(option => option.setName('amount').setDescription('The amount of XP to remove (max 1,000,000)').setRequired(true).setMinValue(1).setMaxValue(ADMIN_XP_CAP))
        .addStringOption(option => option.setName('reason').setDescription('The reason for removing XP').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('set')
        .setDescription("Set a user's XP.")
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addIntegerOption(option => option.setName('amount').setDescription('The XP amount to set (max 1,000,000)').setRequired(true).setMinValue(0).setMaxValue(ADMIN_XP_CAP))
        .addStringOption(option => option.setName('reason').setDescription('The reason for setting XP').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('reset')
        .setDescription("Reset a user's XP and Level.")
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addStringOption(option => option.setName('reason').setDescription('The reason for resetting XP').setRequired(false))
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.UseApplicationCommands),
  modOnly: true,

  async execute(interaction, client) {
    await interaction.deferReply({
      ephemeral: true
    });

    const originalReply = interaction.reply;
    interaction.reply = async (options) => {
      return await interaction.editReply(options);
    };

    try {
      // 1. Enforce permission middleware
      const hasPermission = await enforceEconomyManager(interaction);
      if (!hasPermission) return;

      const subcommand = interaction.options.getSubcommand();
      const targetUser = interaction.options.getUser('user');
      const reason = interaction.options.getString('reason') || 'No reason provided';
      const guildId = interaction.guild.id;
      const moderatorId = interaction.user.id;

      const db = container.resolve('db');
      const economyService = container.resolve('economy');

      // Automatically create accounts
      economyService.createAccount(guildId, targetUser.id);
      economyService.createAccount(guildId, moderatorId);

      const previousValue = economyService.getProgress(targetUser.id, guildId).xp;
      let newValue = previousValue;

      if (subcommand === 'add') {
        const amount = interaction.options.getInteger('amount');
        const xpResult = economyService.awardXp(guildId, targetUser.id, amount, 'ADMIN_COMMAND');
        newValue = xpResult.newXp;

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'XP_ADD', `Added ${amount} XP`);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('⭐ XP Added')
          .setDescription(`Successfully added XP to ${targetUser}.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '✨ XP Added', value: `\`${amount.toLocaleString()} XP\``, inline: true },
            { name: '📈 Old XP', value: `\`${previousValue.toLocaleString()} XP\``, inline: true },
            { name: '📉 New XP', value: `\`${newValue.toLocaleString()} XP\``, inline: true },
            { name: '⭐ New Level', value: `\`Level ${xpResult.newLevel}\``, inline: true },
            { name: '📝 Reason', value: reason }
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'xp_added',
          userId: targetUser.id,
          amount,
          context: { source: 'ADMIN', reason: `Added ${amount} XP. Reason: ${reason}` }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_xp_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Added ${amount} XP. Reason: ${reason}` }
        });

        // v6.21: tell the recipient — previously only the admin saw the
        // grant (same gap /eco add had before v6.20). Best effort: closed
        // DMs just skip it.
        try {
          await targetUser.send(
            `⭐ An admin gave you **${amount.toLocaleString()} XP** in **${interaction.guild?.name || 'the server'}**` +
            (reason && reason !== 'No reason provided' ? ` — ${reason}` : '') +
            `. You're now **Level ${xpResult.newLevel}**${xpResult.leveledUp ? ` (leveled up from Level ${xpResult.oldLevel}!)` : ''}.`
          );
        } catch (e) { /* DMs closed — the grant itself already succeeded */ }

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'remove') {
        const amount = interaction.options.getInteger('amount');
        if (previousValue < amount) {
          return interaction.editReply({
            content: `❌ Target user only has **${previousValue.toLocaleString()} XP**. Cannot remove **${amount.toLocaleString()} XP**.`,
            ephemeral: true
          });
        }
        const xpResult = economyService.removeXP(targetUser.id, guildId, amount, 'ADMIN');
        newValue = xpResult.newXp;

        // v6.21: a demoted user must lose the rank roles of the tiers they
        // no longer qualify for — otherwise the role tag lies about the
        // level. Coins already paid are NOT clawed back.
        let rolesRemovedNames = [];
        if (xpResult.leveledDown) {
          const revoked = await XpService.revokeRewardsAboveLevel(interaction.guild, targetUser, xpResult.newLevel);
          rolesRemovedNames = revoked.rolesRemoved.map(id => interaction.guild.roles.cache.get(id)?.name || id);
        }

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'XP_REMOVE', `Removed ${amount} XP. Reason: ${reason}`);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('⭐ XP Removed')
          .setDescription(`Successfully removed XP from ${targetUser}.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '✨ XP Removed', value: `\`${amount.toLocaleString()} XP\``, inline: true },
            { name: '📈 Old XP', value: `\`${previousValue.toLocaleString()} XP\``, inline: true },
            { name: '📉 New XP', value: `\`${newValue.toLocaleString()} XP\``, inline: true },
            { name: '⭐ New Level', value: `\`Level ${xpResult.newLevel}\``, inline: true },
            { name: '📝 Reason', value: reason },
            ...(rolesRemovedNames.length > 0 ? [{ name: '🏷️ Rank Roles Removed', value: rolesRemovedNames.map(n => `\`${n}\``).join(', ') }] : [])
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'xp_removed',
          userId: targetUser.id,
          amount,
          context: { source: 'ADMIN', reason: `Removed ${amount} XP. Reason: ${reason}` }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_xp_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Removed ${amount} XP. Reason: ${reason}` }
        });

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'set') {
        const amount = interaction.options.getInteger('amount');
        // v6.21: route through the award/remove pipeline instead of writing
        // the levels row directly. The old direct updateXp bypassed daily
        // XP stats and the xpGained quest event on the way up, and never
        // revoked rank roles on the way down. A delta of 0 is a no-op.
        let newLevel = economyService.calculateLevel(amount);
        let rolesRemovedNames = [];
        if (amount > previousValue) {
          const xpResult = economyService.awardXp(guildId, targetUser.id, amount - previousValue, 'ADMIN_COMMAND');
          newLevel = xpResult.newLevel;
        } else if (amount < previousValue) {
          const xpResult = economyService.removeXP(targetUser.id, guildId, previousValue - amount, 'ADMIN');
          newLevel = xpResult.newLevel;
          if (xpResult.leveledDown) {
            const revoked = await XpService.revokeRewardsAboveLevel(interaction.guild, targetUser, xpResult.newLevel);
            rolesRemovedNames = revoked.rolesRemoved.map(id => interaction.guild.roles.cache.get(id)?.name || id);
          }
        }
        newValue = amount;

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'XP_SET', `Set XP to ${amount}. Reason: ${reason}`);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('⭐ XP Set')
          .setDescription(`Successfully set XP for ${targetUser}.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '📈 Old XP', value: `\`${previousValue.toLocaleString()} XP\``, inline: true },
            { name: '📉 New XP', value: `\`${newValue.toLocaleString()} XP\``, inline: true },
            { name: '⭐ New Level', value: `\`Level ${newLevel}\``, inline: true },
            { name: '📝 Reason', value: reason },
            ...(rolesRemovedNames.length > 0 ? [{ name: '🏷️ Rank Roles Removed', value: rolesRemovedNames.map(n => `\`${n}\``).join(', ') }] : [])
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'xp_set',
          userId: targetUser.id,
          amount,
          context: { source: 'ADMIN', reason: `Set XP to ${amount}. Reason: ${reason}` }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_xp_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Set XP to ${amount}. Reason: ${reason}` }
        });

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'reset') {
        // v6.21: go through removeXP (recalculates the level) instead of
        // writing the row directly, then revoke the rank roles of the
        // tiers the user no longer qualifies for.
        let rolesRemovedNames = [];
        if (previousValue > 0) {
          const xpResult = economyService.removeXP(targetUser.id, guildId, previousValue, 'ADMIN');
          if (xpResult.leveledDown) {
            const revoked = await XpService.revokeRewardsAboveLevel(interaction.guild, targetUser, xpResult.newLevel);
            rolesRemovedNames = revoked.rolesRemoved.map(id => interaction.guild.roles.cache.get(id)?.name || id);
          }
        } else {
          db.levels.updateXp(guildId, targetUser.id, 0, 1);
        }
        newValue = 0;

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'XP_RESET', `Reset XP and level. Reason: ${reason}`);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('⭐ XP Reset')
          .setDescription(`Successfully reset XP and level for ${targetUser}.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '📈 Previous XP', value: `\`${previousValue.toLocaleString()} XP\``, inline: true },
            { name: '📝 Reason', value: reason },
            ...(rolesRemovedNames.length > 0 ? [{ name: '🏷️ Rank Roles Removed', value: rolesRemovedNames.map(n => `\`${n}\``).join(', ') }] : [])
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'xp_reset',
          userId: targetUser.id,
          amount: 0,
          context: { source: 'ADMIN', reason: `Reset XP and level. Reason: ${reason}` }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_xp_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Reset XP and level. Reason: ${reason}` }
        });

        return interaction.editReply({ embeds: [embed] });
      }
    } catch (error) {
      console.error(error);
      try {
        await interaction.editReply({
          content: '❌ An error occurred while executing this command.',
          ephemeral: true
        });
      } catch (err) {
        console.error('Failed to send error reply:', err);
      }
    } finally {
      interaction.reply = originalReply;
    }
  }
};
