const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const eventBus = require('../../../utils/eventBus');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('marketplace')
    .setDescription('Browse the server shop — items for sale.')
    .addStringOption(option =>
      option.setName('category')
        .setDescription('Filter items by category name')
        .setRequired(false)
    ),

  async execute(interaction, client) {
    try {
      const guildId = interaction.guild.id;
      const categoryFilter = interaction.options.getString('category');

      // v4: visiting the shop counts toward the "Shop Window" quest
      // (custom / open_shop).
      try { eventBus.publish('shopOpened', { guildId, userId: interaction.user.id }); } catch (e) {}

      let items = db.shopItems.getAll(guildId);
      // Hidden items are not for sale.
      items = items.filter(i => !i.isHidden);

      if (categoryFilter) {
        items = items.filter(i => (i.category || 'General').toLowerCase() === categoryFilter.toLowerCase());
      }

      // Featured first, then by price.
      items.sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0) || a.price - b.price);

      if (items.length === 0) {
        return interaction.reply({
          content: categoryFilter
            ? `❌ No shop items found in category \`${categoryFilter}\`.`
            : '🛒 The shop is empty right now. Check back later!',
          ephemeral: true
        });
      }

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('🛒 Marketplace')
        .setDescription(categoryFilter ? `Items in **${categoryFilter}**` : `Items for sale in **${interaction.guild.name}** — buy from the shop panel or with the Economy Hub (\`/economy\`).`)
        .setFooter({ text: `Showing ${Math.min(items.length, 10)} of ${items.length} items • Economy System • Vishwa Bot` })
        .setTimestamp();

      for (const item of items.slice(0, 10)) {
        const finalPrice = item.discount > 0 ? Math.round(item.price * (1 - item.discount / 100)) : item.price;
        const priceText = item.discount > 0
          ? `~~${currencyService.format(guildId, item.price)}~~ → **${currencyService.format(guildId, finalPrice)}** (-${item.discount}%)`
          : `**${currencyService.format(guildId, finalPrice)}**`;
        const stockText = item.unlimitedStock || item.stock === -1 ? '∞ in stock' : `${item.stock} left`;
        const badge = item.isFeatured ? ' ⭐ Featured' : '';
        embed.addFields({
          name: `${item.icon || '📦'} ${item.name}${badge}`,
          value: `${item.description || 'No description.'}\n${priceText} • ${stockText} • ${item.rarity || 'Common'} • ID: \`${item.id}\``,
          inline: false
        });
      }

      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:marketplace');
      } else {
        console.error('[Marketplace Command] Error executing command:', error);
      }

      const replyContent = `❌ There was an error executing this command.${errorId ? ` Reference ID: \`${errorId}\`` : ''}`;
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: replyContent, ephemeral: true });
      } else {
        await interaction.reply({ content: replyContent, ephemeral: true });
      }
    }
  }
};
