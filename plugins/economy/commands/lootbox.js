const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

// One lootbox open per hour per user (tracked in lootbox_claims).
const COOLDOWN_MS = 60 * 60 * 1000;

// Reward tiers: mostly small, sometimes big. Expected value ~165 coins.
const REWARD_TIERS = [
  { name: 'Common', emoji: '📦', weight: 55, min: 50, max: 150 },
  { name: 'Rare', emoji: '💠', weight: 30, min: 150, max: 350 },
  { name: 'Epic', emoji: '💎', weight: 12, min: 350, max: 700 },
  { name: 'Legendary', emoji: '👑', weight: 3, min: 700, max: 1500 }
];

function rollReward() {
  const totalWeight = REWARD_TIERS.reduce((s, t) => s + t.weight, 0);
  let roll = Math.floor(Math.random() * totalWeight);
  for (const tier of REWARD_TIERS) {
    roll -= tier.weight;
    if (roll < 0) {
      const amount = tier.min + Math.floor(Math.random() * (tier.max - tier.min + 1));
      return { tier, amount };
    }
  }
  const tier = REWARD_TIERS[0];
  return { tier, amount: tier.min };
}

// A shop item counts as a lootbox when its item_type is "lootbox" or its
// category is "Lootbox". Admins create those in the shop the same way as
// any other item; buying one puts it in the buyer's inventory.
function findLootboxes(guildId, userId) {
  const owned = db.inventory.get(guildId, userId);
  return owned
    .map(row => ({ row, shopItem: db.shopItems.get(row.item_id) }))
    .filter(({ shopItem }) =>
      shopItem && (
        (shopItem.itemType || '').toLowerCase() === 'lootbox' ||
        (shopItem.category || '').toLowerCase() === 'lootbox'
      )
    )
    .map(({ row, shopItem }) => ({ itemId: row.item_id, quantity: row.quantity, name: shopItem.name, icon: shopItem.icon || '🎁' }));
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('lootbox')
    .setDescription('Open a lootbox from your inventory for a random coin reward.')
    .addStringOption(option =>
      option.setName('box')
        .setDescription('Specific lootbox item ID to open (default: your first lootbox)')
        .setRequired(false)
    ),

  async execute(interaction, client) {
    try {
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');
      economyService.createAccount(guildId, userId);

      // Cooldown check (1 open per hour).
      const claimRow = db.sqlite.prepare(
        'SELECT last_opened_at FROM lootbox_claims WHERE guild_id = ? AND user_id = ?'
      ).get(guildId, userId);
      if (claimRow && claimRow.last_opened_at) {
        const elapsed = Date.now() - new Date(claimRow.last_opened_at).getTime();
        if (elapsed < COOLDOWN_MS) {
          const remainingMin = Math.ceil((COOLDOWN_MS - elapsed) / 60000);
          return interaction.reply({ content: `⏳ You already opened a lootbox recently. Try again in **${remainingMin} minute(s)**.`, ephemeral: true });
        }
      }

      const boxes = findLootboxes(guildId, userId);
      if (boxes.length === 0) {
        const shopBoxes = db.shopItems.getAll(guildId).filter(i =>
          !i.isHidden && (
            (i.itemType || '').toLowerCase() === 'lootbox' ||
            (i.category || '').toLowerCase() === 'lootbox'
          )
        );
        const hint = shopBoxes.length > 0
          ? `Lootboxes on sale right now: ${shopBoxes.map(b => `**${b.name}** (${currencyService.format(guildId, b.price)})`).join(', ')}. Buy one from the shop, then open it here.`
          : 'No lootboxes exist in this server yet — an admin needs to add a shop item with item type "lootbox".';
        return interaction.reply({ content: `🎁 You don't own any lootbox.\n${hint}`, ephemeral: true });
      }

      const requestedId = interaction.options.getString('box');
      const chosen = requestedId
        ? boxes.find(b => b.itemId === requestedId)
        : boxes[0];
      if (!chosen) {
        return interaction.reply({ content: `❌ You don't own a lootbox with ID \`${requestedId}\`. Your lootboxes: ${boxes.map(b => `\`${b.itemId}\` (${b.name} x${b.quantity})`).join(', ')}`, ephemeral: true });
      }

      const { tier, amount } = rollReward();
      const nowIso = new Date().toISOString();

      db.sqlite.transaction(() => {
        db.inventory.removeItem(guildId, userId, chosen.itemId, 1);
        economyService.addCoins(guildId, userId, amount, 'LOOTBOX', `Opened lootbox ${chosen.name} (${tier.name})`);
        db.sqlite.prepare(`
          INSERT INTO lootbox_claims (guild_id, user_id, last_opened_at)
          VALUES (?, ?, ?)
          ON CONFLICT(guild_id, user_id) DO UPDATE SET last_opened_at = excluded.last_opened_at
        `).run(guildId, userId, nowIso);
      })();

      const newBalance = economyService.getBalance(guildId, userId);

      const embed = new EmbedBuilder()
        .setColor(tier.name === 'Legendary' ? 0xFFD700 : tier.name === 'Epic' ? 0x9B59B6 : 0x5865F2)
        .setTitle(`${tier.emoji} ${tier.name} Lootbox!`)
        .setDescription(`You opened **${chosen.name}** and found…`)
        .addFields(
          { name: '🎉 Reward', value: `\`${currencyService.format(guildId, amount)}\``, inline: true },
          { name: '💰 New Balance', value: `\`${currencyService.format(guildId, newBalance)}\``, inline: true },
          { name: '📦 Lootboxes Left', value: `\`${chosen.quantity - 1} x ${chosen.name}\``, inline: true }
        )
        .setFooter({ text: 'You can open another lootbox in 1 hour • Economy System • Vishwa Bot' })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:lootbox');
      } else {
        console.error('[Lootbox Command] Error executing command:', error);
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

// v6.34: shared with FunService — lootbox drops in #general roll the
// exact same reward table as /lootbox (one source of truth, EV ~165).
module.exports.rollReward = rollReward;
module.exports.REWARD_TIERS = REWARD_TIERS;
