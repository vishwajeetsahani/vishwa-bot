const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('inventory')
    .setDescription('View your owned shop items and recent orders.')
    .addUserOption(option =>
      option.setName('user')
        .setDescription('The user to view the inventory for')
        .setRequired(false)
    ),

  async execute(interaction, client) {
    try {
      const targetUser = interaction.options.getUser('user') || interaction.user;
      const guildId = interaction.guild.id;
      const userId = targetUser.id;

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');
      economyService.createAccount(guildId, userId);

      // Owned items from the inventory table; resolve display names/icons
      // from the live shop catalogue (items removed from the shop still show
      // by their stored item id).
      const owned = db.inventory.get(guildId, userId);
      const itemLines = owned.slice(0, 15).map(row => {
        const shopItem = db.shopItems.get(row.item_id);
        const name = shopItem ? shopItem.name : row.item_id;
        const icon = shopItem ? (shopItem.icon || '📦') : '📦';
        return `${icon} **${name}** — x${row.quantity}`;
      });

      // Recent shop orders for this user.
      const { orders } = db.orders.list(guildId, { userId, limit: 5 });
      const orderLines = orders.map(o => {
        const statusEmoji = { completed: '✅', pending: '⏳', rejected: '❌', refunded: '↩️' }[o.status] || '•';
        return `${statusEmoji} **${o.itemName}** — ${currencyService.format(guildId, o.price)} (\`${o.status}\`, \`${o.id}\`)`;
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('🎒 Inventory')
        .setDescription(`Showing owned items and recent orders for ${targetUser}`)
        .setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
        .addFields(
          {
            name: `📦 Owned Items (${owned.length})`,
            value: itemLines.length > 0 ? itemLines.join('\n') : 'No items yet. Buy something from the shop with `/marketplace`!',
            inline: false
          },
          {
            name: '🧾 Recent Orders',
            value: orderLines.length > 0 ? orderLines.join('\n') : 'No orders yet.',
            inline: false
          }
        )
        .setFooter({ text: 'Economy System • Vishwa Bot' })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:inventory');
      } else {
        console.error('[Inventory Command] Error executing command:', error);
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
