const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const enforceEconomyManager = require('../middleware').enforceEconomyManager;
const eventBus = require('../../../utils/eventBus');
const currencyService = require('../../../utils/currencyService');

// v6.20: sane per-command cap for admin coin grants — the service-level
// max is 999 trillion, so a typo (e.g. an extra zero) used to be able to
// destroy the economy. 1,000,000 coins = 100 diamonds, far above any
// legitimate grant; larger grants can be repeated.
const ADMIN_COIN_CAP = 1000000;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('eco')
    .setDescription('Manage user economy coins.')
    .addSubcommand(sub =>
      sub.setName('add')
        .setDescription('Add coins to a user.')
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addIntegerOption(option => option.setName('amount').setDescription('The amount of coins to add (max 1,000,000)').setRequired(true).setMinValue(1).setMaxValue(ADMIN_COIN_CAP))
        .addStringOption(option => option.setName('reason').setDescription('The reason for adding coins').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('remove')
        .setDescription('Remove coins from a user.')
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addIntegerOption(option => option.setName('amount').setDescription('The amount of coins to remove (max 1,000,000)').setRequired(true).setMinValue(1).setMaxValue(ADMIN_COIN_CAP))
        .addStringOption(option => option.setName('reason').setDescription('The reason for removing coins').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('set')
        .setDescription("Set a user's wallet coins.")
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addIntegerOption(option => option.setName('amount').setDescription('The coin amount to set (max 1,000,000)').setRequired(true).setMinValue(0).setMaxValue(ADMIN_COIN_CAP))
        .addStringOption(option => option.setName('reason').setDescription('The reason for setting coins').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('reset')
        .setDescription("Reset a user's wallet and bank coins to 0.")
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addStringOption(option => option.setName('reason').setDescription('The reason for resetting coins').setRequired(false))
    )
    .addSubcommand(sub =>
      sub.setName('give-item')
        .setDescription('Give a shop item to a user for free, with full delivery.')
        .addUserOption(option => option.setName('user').setDescription('The target user').setRequired(true))
        .addStringOption(option => option.setName('item').setDescription('Shop item ID or exact name (e.g. VIP, or vip_role_tier_1_...)').setRequired(true))
        .addStringOption(option => option.setName('reason').setDescription('The reason for giving the item').setRequired(false))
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

      const previousValue = economyService.getBalance(guildId, targetUser.id);
      let newValue = previousValue;

      if (subcommand === 'add') {
        const amount = interaction.options.getInteger('amount');
        newValue = economyService.addCoins(guildId, targetUser.id, amount, 'ADMIN', reason);

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'COINS_ADD', reason);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`💰 ${currencyService.getName(guildId)} Added`)
          .setDescription(`Successfully added ${currencyService.getName(guildId)} to ${targetUser}'s wallet.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: `💵 Amount Added`, value: `\`${currencyService.format(guildId, amount)}\``, inline: true },
            { name: '📈 Old Balance', value: `\`${currencyService.format(guildId, previousValue)}\``, inline: true },
            { name: '📉 New Balance', value: `\`${currencyService.format(guildId, newValue)}\``, inline: true },
            { name: '📝 Reason', value: reason }
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'coins_added',
          userId: targetUser.id,
          amount,
          context: { source: 'ADMIN', reason }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_economy_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Added ${currencyService.format(guildId, amount)}. Reason: ${reason}` }
        });

        // v6.20: tell the recipient — previously only the admin saw the
        // grant. Best effort: closed DMs just skip it.
        try {
          await targetUser.send(
            `💰 An admin gave you **${currencyService.format(guildId, amount)}** in **${interaction.guild?.name || 'the server'}**` +
            (reason && reason !== 'No reason provided' ? ` — ${reason}` : '') +
            `. Your new balance is **${currencyService.format(guildId, newValue)}**.`
          );
        } catch (e) { /* DMs closed — the grant itself already succeeded */ }

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'remove') {
        const amount = interaction.options.getInteger('amount');
        if (previousValue < amount) {
          return interaction.editReply({
            content: `❌ Target user only has **${currencyService.format(guildId, previousValue)}**. Cannot remove **${currencyService.format(guildId, amount)}**.`,
            ephemeral: true
          });
        }
        newValue = economyService.removeCoins(guildId, targetUser.id, amount, 'ADMIN', reason);

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'COINS_REMOVE', reason);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`💰 ${currencyService.getName(guildId)} Removed`)
          .setDescription(`Successfully removed ${currencyService.getName(guildId)} from ${targetUser}'s wallet.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: `💵 Amount Removed`, value: `\`${currencyService.format(guildId, amount)}\``, inline: true },
            { name: '📈 Old Balance', value: `\`${currencyService.format(guildId, previousValue)}\``, inline: true },
            { name: '📉 New Balance', value: `\`${currencyService.format(guildId, newValue)}\``, inline: true },
            { name: '📝 Reason', value: reason }
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'coins_removed',
          userId: targetUser.id,
          amount,
          context: { source: 'ADMIN', reason }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_economy_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Removed ${currencyService.format(guildId, amount)}. Reason: ${reason}` }
        });

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'set') {
        const amount = interaction.options.getInteger('amount');
        newValue = economyService.setCoins(guildId, targetUser.id, amount, 'ADMIN', reason);

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue, newValue, 'COINS_SET', reason);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`💰 ${currencyService.getName(guildId)} Set`)
          .setDescription(`Successfully set ${targetUser}'s wallet balance.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '📈 Old Balance', value: `\`${currencyService.format(guildId, previousValue)}\``, inline: true },
            { name: '📉 New Balance', value: `\`${currencyService.format(guildId, newValue)}\``, inline: true },
            { name: '📝 Reason', value: reason }
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'coins_set',
          userId: targetUser.id,
          amount,
          context: { source: 'ADMIN', reason }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_economy_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Set wallet balance to ${currencyService.format(guildId, amount)}. Reason: ${reason}` }
        });

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'reset') {
        // Get bank coins for accurate logs
        const eco = db.economy.get(guildId, targetUser.id);
        const bankCoins = eco ? eco.bank : 0;
        
        newValue = 0;
        economyService.setCoins(guildId, targetUser.id, 0, 'ADMIN', reason);
        db.economy.updateBank(guildId, targetUser.id, 0);

        // Log to database (combining wallet + bank previous value)
        db.economyLogs.create(guildId, moderatorId, targetUser.id, previousValue + bankCoins, 0, 'COINS_RESET', reason);

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`💰 ${currencyService.getName(guildId)} Reset`)
          .setDescription(`Successfully reset all wallet and bank balances for ${targetUser}.`)
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '📈 Previous Wallet', value: `\`${currencyService.format(guildId, previousValue)}\``, inline: true },
            { name: '🏦 Previous Bank', value: `\`${currencyService.format(guildId, bankCoins)}\``, inline: true },
            { name: '📝 Reason', value: reason }
          )
          .setTimestamp();

        eventBus.publish('economyLog', {
          guildId,
          type: 'coins_reset',
          userId: targetUser.id,
          amount: 0,
          context: { source: 'ADMIN', reason }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_economy_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Reset wallet and bank balances to 0. Reason: ${reason}` }
        });

        return interaction.editReply({ embeds: [embed] });
      }

      if (subcommand === 'give-item') {
        // v6.21: admin give — same pipeline as a shop purchase, minus
        // payment. Roles are really granted, temp roles recorded with
        // expiry, VIP tiers + badges applied, custom items go to approval.
        const input = interaction.options.getString('item').trim();

        // Resolve by exact shop item ID first, then by exact name
        // (case-insensitive, this guild only). The bot has no slash
        // autocomplete, so the ID (dashboard shop list) or the exact name
        // as shown in the shop is the way to pick an item.
        let item = null;
        const byId = db.shopItems.get(input);
        if (byId && byId.guildId === guildId) {
          item = byId;
        } else {
          const matches = db.shopItems.getAll(guildId)
            .filter(i => i.name.toLowerCase() === input.toLowerCase());
          if (matches.length === 1) {
            item = matches[0];
          } else if (matches.length > 1) {
            return interaction.editReply({
              content: `❌ Multiple shop items are named "${input}" — use the item ID instead (see the dashboard shop list).`,
              ephemeral: true
            });
          }
        }
        if (!item) {
          return interaction.editReply({
            content: `❌ No shop item found for "${input}". Use the item ID (dashboard shop list) or its exact name as shown in the shop.`,
            ephemeral: true
          });
        }

        let result;
        try {
          result = await economyService.giveShopItem(guildId, targetUser.id, item.id, moderatorId, reason);
        } catch (err) {
          return interaction.editReply({
            content: `❌ Could not give **${item.name}**: ${err.message}`,
            ephemeral: true
          });
        }

        // Log to database
        db.economyLogs.create(guildId, moderatorId, targetUser.id, 0, 0, 'ITEM_GIVE', `Gave ${item.name} (${item.id}). Reason: ${reason}`);

        eventBus.publish('economyLog', {
          guildId,
          type: 'item_given',
          userId: targetUser.id,
          amount: 0,
          context: { source: 'ADMIN', reason, itemId: item.id, itemName: item.name }
        });
        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_economy_command',
          adminId: moderatorId,
          targetId: targetUser.id,
          context: { reward: `Gave item ${item.name}. Reason: ${reason}` }
        });

        const granted = result.status === 'completed' && !result.deliveryError;
        const embed = new EmbedBuilder()
          .setColor(granted ? 0x57F287 : 0xFEE75C)
          .setTitle('🎁 Item Given')
          .setDescription(
            granted
              ? `Successfully gave **${item.name}** to ${targetUser} for free.`
              : result.requiresApproval
                ? `**${item.name}** was recorded for ${targetUser}, but it needs admin approval first — the order is pending in the dashboard. Nothing was granted yet.`
                : `**${item.name}** was recorded for ${targetUser}, but delivery failed: ${result.deliveryError || 'unknown error'} — the order is pending, fix the cause and approve it from the dashboard.`
          )
          .addFields(
            { name: '👤 Moderator', value: `<@${moderatorId}>`, inline: true },
            { name: '🎯 Target', value: `<@${targetUser.id}>`, inline: true },
            { name: '📦 Item', value: `\`${item.name}\``, inline: true },
            { name: '💵 Price', value: `\`${currencyService.format(guildId, item.price)} (free — admin give)\``, inline: true },
            { name: '🧾 Order', value: result.order ? `\`${result.order.id}\`` : '`—`', inline: true },
            { name: '📝 Reason', value: reason }
          )
          .setTimestamp();

        // v6.21: tell the recipient what they got (or that it is pending).
        try {
          await targetUser.send(
            granted
              ? `🎁 An admin gave you **${item.name}** in **${interaction.guild?.name || 'the server'}**` +
                (reason && reason !== 'No reason provided' ? ` — ${reason}` : '') +
                `. Enjoy!`
              : `🎁 An admin recorded **${item.name}** for you in **${interaction.guild?.name || 'the server'}**, but it is pending (needs approval / delivery fix) — you'll get it once an admin approves it.`
          );
        } catch (e) { /* DMs closed — the give itself already succeeded */ }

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
