const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

// Trade offers live for 5 minutes. No escrow: coins/items only move at the
// moment the target clicks Accept, inside one DB transaction, after balances
// and item ownership are re-checked. If the bot restarts, a pending offer
// simply expires — nothing was taken from either side.
const OFFER_TIMEOUT_MS = 5 * 60 * 1000;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('trading')
    .setDescription('Offer a coin/item trade to another user (they accept or decline).')
    .addSubcommand(sub =>
      sub.setName('offer')
        .setDescription('Send a trade offer to another user.')
        .addUserOption(opt =>
          opt.setName('user')
            .setDescription('The user to trade with')
            .setRequired(true)
        )
        .addIntegerOption(opt =>
          opt.setName('coins')
            .setDescription('Coins you offer (0 for an item-only trade)')
            .setMinValue(0)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('item_id')
            .setDescription('Optional item from your inventory to include (see /inventory for item IDs)')
            .setRequired(false)
        )
    ),

  async execute(interaction, client) {
    try {
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;
      const target = interaction.options.getUser('user');
      const coins = interaction.options.getInteger('coins');
      const itemId = interaction.options.getString('item_id');

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');

      if (target.id === userId) {
        return interaction.reply({ content: '❌ You cannot trade with yourself.', ephemeral: true });
      }
      if (target.bot) {
        return interaction.reply({ content: '❌ You cannot trade with a bot.', ephemeral: true });
      }

      economyService.createAccount(guildId, userId);
      economyService.createAccount(guildId, target.id);

      let itemName = null;
      if (itemId) {
        const owned = db.inventory.getItem(guildId, userId, itemId);
        if (!owned || owned.quantity < 1) {
          return interaction.reply({ content: `❌ You do not own an item with ID \`${itemId}\`. Check \`/inventory\` for the exact item ID.`, ephemeral: true });
        }
        const shopItem = db.shopItems.get(itemId);
        itemName = shopItem ? shopItem.name : itemId;
      }

      if (coins <= 0 && !itemId) {
        return interaction.reply({ content: '❌ Offer something: at least 1 coin or an item.', ephemeral: true });
      }

      const wallet = economyService.getBalance(guildId, userId);
      if (coins > wallet) {
        return interaction.reply({ content: `❌ You only have ${currencyService.format(guildId, wallet)} in your wallet.`, ephemeral: true });
      }

      const offerText = [
        `${interaction.user} offers ${target} a trade:`,
        coins > 0 ? `• 💰 ${currencyService.format(guildId, coins)}` : null,
        itemId ? `• 📦 ${itemName} (x1)` : null
      ].filter(Boolean).join('\n');

      const embed = new EmbedBuilder()
        .setColor(0xFEE75C)
        .setTitle('🤝 Trade Offer')
        .setDescription(offerText)
        .setFooter({ text: `Offer expires in 5 minutes • ${target.tag} can Accept or Decline` })
        .setTimestamp();

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('trading_accept').setLabel('✅ Accept').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('trading_decline').setLabel('❌ Decline').setStyle(ButtonStyle.Danger)
      );

      // The offer must be visible to the target, so it goes out as a normal
      // channel message (slash replies for /trading are forced ephemeral by
      // events/interactionCreate.js and only the offerer would see them).
      let offerMessage;
      try {
        offerMessage = await interaction.channel.send({ content: `${target}`, embeds: [embed], components: [row] });
      } catch (sendErr) {
        return interaction.reply({ content: '❌ I could not post the trade offer in this channel (missing Send Messages permission?).', ephemeral: true });
      }

      await interaction.reply({ content: `✅ Trade offer sent to ${target} in ${interaction.channel}. It expires in 5 minutes.`, ephemeral: true });

      const collector = offerMessage.createMessageComponentCollector({
        filter: i => i.customId === 'trading_accept' || i.customId === 'trading_decline',
        time: OFFER_TIMEOUT_MS
      });

      // Abuse fix (v6.1): double-clicking Accept fired the collect handler
      // twice — both invocations passed the balance/item re-check (they
      // run before the first one's transfer, at the first await) and the
      // coins + item moved TWICE. `settled` is claimed synchronously at
      // collect time, before any await, so a duplicate delivery is a
      // no-op. It is only set for the target user; a stranger's click
      // returns before it and never settles the offer.
      let settled = false;

      const disabledRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('trading_accept').setLabel('✅ Accept').setStyle(ButtonStyle.Success).setDisabled(true),
        new ButtonBuilder().setCustomId('trading_decline').setLabel('❌ Decline').setStyle(ButtonStyle.Danger).setDisabled(true)
      );

      collector.on('collect', async (buttonInteraction) => {
        // Only the trade target may answer.
        if (buttonInteraction.user.id !== target.id) {
          await buttonInteraction.reply({ content: `❌ Only ${target} can respond to this trade offer.`, ephemeral: true }).catch(() => null);
          return;
        }

        // Duplicate-delivery guard (see `settled` above).
        if (settled) return;
        settled = true;

        if (buttonInteraction.customId === 'trading_decline') {
          collector.stop('declined');
          await buttonInteraction.update({
            embeds: [embed.setColor(0xED4245).setTitle('🤝 Trade Declined').setDescription(`${target} declined the trade offer from ${interaction.user}.`)],
            components: [disabledRow]
          }).catch(() => null);
          return;
        }

        // Accept: re-validate everything, then move coins + item atomically.
        await buttonInteraction.deferUpdate().catch(() => null);
        try {
          const currentWallet = economyService.getBalance(guildId, userId);
          if (coins > currentWallet) {
            await offerMessage.edit({
              embeds: [embed.setColor(0xED4245).setTitle('🤝 Trade Failed').setDescription(`${interaction.user} no longer has enough coins for this trade.`)],
              components: [disabledRow]
            }).catch(() => null);
            collector.stop('failed');
            return;
          }
          if (itemId) {
            const stillOwned = db.inventory.getItem(guildId, userId, itemId);
            if (!stillOwned || stillOwned.quantity < 1) {
              await offerMessage.edit({
                embeds: [embed.setColor(0xED4245).setTitle('🤝 Trade Failed').setDescription(`${interaction.user} no longer owns the offered item.`)],
                components: [disabledRow]
              }).catch(() => null);
              collector.stop('failed');
              return;
            }
          }

          const tradeTx = db.sqlite.transaction(() => {
            if (itemId) {
              db.inventory.removeItem(guildId, userId, itemId, 1);
              db.inventory.addItem(guildId, target.id, itemId, 1);
            }
            if (coins > 0) {
              economyService.transferCoins(guildId, userId, target.id, coins, `Trade with ${target.tag}`);
            }
          });
          tradeTx();

          const doneText = [
            `✅ **Trade complete!** ${target} accepted ${interaction.user}'s offer.`,
            coins > 0 ? `• 💰 ${currencyService.format(guildId, coins)} → ${target}` : null,
            itemId ? `• 📦 ${itemName} (x1) → ${target}` : null
          ].filter(Boolean).join('\n');

          await offerMessage.edit({
            embeds: [embed.setColor(0x57F287).setTitle('🤝 Trade Complete').setDescription(doneText)],
            components: [disabledRow]
          }).catch(() => null);
          collector.stop('accepted');
        } catch (tradeErr) {
          console.error('[Trading] Error completing trade:', tradeErr);
          await offerMessage.edit({
            embeds: [embed.setColor(0xED4245).setTitle('🤝 Trade Failed').setDescription('Something went wrong while completing the trade. No coins or items were moved twice — please check `/balance` and `/inventory`.')],
            components: [disabledRow]
          }).catch(() => null);
          collector.stop('failed');
        }
      });

      collector.on('end', async (collected, reason) => {
        if (reason === 'time' && collected.size === 0) {
          await offerMessage.edit({
            embeds: [embed.setColor(0x99AAB5).setTitle('🤝 Trade Expired').setDescription(`The trade offer from ${interaction.user} to ${target} expired after 5 minutes with no response.`)],
            components: [disabledRow]
          }).catch(() => null);
        }
      });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:trading');
      } else {
        console.error('[Trading Command] Error executing command:', error);
      }

      const replyContent = `❌ ${error.message || 'There was an error executing this command.'}${errorId ? ` Reference ID: \`${errorId}\`` : ''}`;
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: replyContent, ephemeral: true });
      } else {
        await interaction.reply({ content: replyContent, ephemeral: true });
      }
    }
  }
};
