const { EmbedBuilder } = require('discord.js');
const currencyService = require('../../../utils/currencyService');

const RARITY_COLORS = {
  Common: 0x94A3B8,
  Rare: 0x38BDF8,
  Epic: 0xA855F7,
  Legendary: 0xF59E0B,
  Mythic: 0xEC4899
};

const DEFAULT_COLOR = 0x5865F2; // Blurple

function renderStockBar(stock) {
  if (stock === -1 || stock === undefined || stock === null) {
    return '`∞ Unlimited`';
  }
  if (stock <= 0) {
    return '`░░░░░░░░░░ 0 Out of Stock` 🔴';
  }

  const maxVis = 10;
  const filled = Math.min(maxVis, Math.max(1, Math.round((stock / 20) * maxVis)));
  const empty = maxVis - filled;
  const bar = '█'.repeat(filled) + '░'.repeat(empty);

  let statusEmoji = '🟢';
  if (stock <= 3) statusEmoji = '🔴 (Critical Stock)';
  else if (stock <= 7) statusEmoji = '🟡 (Low Stock)';

  return `\`${bar} ${stock} remaining\` ${statusEmoji}`;
}

function buildHomeEmbed(user, guild, ecoProfile, settings) {
  const wallet = ecoProfile.coins || 0;
  const bank = ecoProfile.bank || 0;
  const netWorth = wallet + bank;
  const vipRank = ecoProfile.vipTier === 1 ? 'VIP' :
                  ecoProfile.vipTier === 2 ? 'VIP+' :
                  ecoProfile.vipTier === 3 ? 'MVP' :
                  ecoProfile.vipTier === 4 ? 'Elite' :
                  ecoProfile.vipTier === 5 ? 'Legend' : 'None';

  return new EmbedBuilder()
    .setColor(DEFAULT_COLOR)
    .setTitle(`💰 ${guild.name} • Economy Hub`)
    .setDescription(`Welcome back, **${user.username}**! Manage your wallet, shop items, bank vault, and daily rewards directly below.`)
    .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 256 }))
    .addFields(
      { name: '👛 Wallet Balance', value: `\`${currencyService.format(guild.id, wallet)}\``, inline: true },
      { name: '🏦 Bank Vault', value: `\`${currencyService.format(guild.id, bank)}\``, inline: true },
      { name: '💎 Net Worth', value: `\`${currencyService.format(guild.id, netWorth)}\``, inline: true },
      { name: '⭐ Level & XP', value: `\`Level ${ecoProfile.level || 1} (${(ecoProfile.xp || 0).toLocaleString()} XP)\``, inline: true },
      { name: '👑 VIP Rank', value: `\`${vipRank}\``, inline: true },
      { name: '⚙️ System Status', value: settings.enabled ? '`🟢 Online`' : '`🔴 Maintenance`', inline: true }
    )
    .setFooter({ text: 'Vishwa Interactive Economy Hub • Select a section below' })
    .setTimestamp();
}

function buildShopCategoriesEmbed(guild, settings, categories) {
  const embed = new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle(`🛒 ${guild.name} • Server Store`)
    .setDescription(`Browse exclusive roles, cosmetics, consumables, and premium items available for purchase in **${guild.name}**.\n\nSelect a category from the menu below to view items:`)
    .setThumbnail(guild.iconURL({ dynamic: true, size: 256 }) || null);

  const categoryDescMap = {
    'Roles': '🛡️ Discord Role Rewards & Privileges',
    'Cosmetics': '🎨 Custom Badges, Titles & Profile Aesthetics',
    'Consumables': '🎁 XP Boosters, Keys & One-Time Items',
    'Premium': '💎 Exclusive Server Perks & VIP Passes',
    'Event Items': '🎟️ Special Seasonal & Limited Edition Rewards',
    'Bundles': '📦 Discounted Item Bundles'
  };

  categories.forEach((cat) => {
    embed.addFields({
      name: `${cat.icon || '📦'} ${cat.name}`,
      value: `${categoryDescMap[cat.name] || 'Custom shop category'} (${cat.count} items available)`,
      inline: true
    });
  });

  return embed.setFooter({ text: 'Vishwa Shop • Choose a category below' }).setTimestamp();
}

function buildCategoryItemListEmbed(guild, category, items, page, totalPages, userInventoryMap, settings) {
  const embed = new EmbedBuilder()
    .setColor(DEFAULT_COLOR)
    .setTitle(`🛒 Store Category: ${category}`)
    .setDescription(items.length === 0 ? '_No items available in this category._' : `Select an item using the dropdown menu below to view details and purchase.`)
    .setFooter({ text: `Page ${page} of ${totalPages} • Vishwa Store` })
    .setTimestamp();

  // Get current VIP tier from inventory map
  let currentVipTier = 0;
  for (let t = 1; t <= 5; t++) {
    if (userInventoryMap[`vip_role_tier_${t}_${guild.id}`] > 0) {
      currentVipTier = t;
    }
  }

  items.forEach((item) => {
    const isOwned = (userInventoryMap[item.id] || 0) > 0;
    const finalPrice = item.discount > 0 ? Math.round(item.price * (1 - item.discount / 100)) : item.price;
    const priceText = item.discount > 0
      ? `~~${currencyService.format(guild.id, item.price)}~~ **${currencyService.format(guild.id, finalPrice)}** (-${item.discount}%)`
      : `**${currencyService.format(guild.id, finalPrice)}**`;

    let statusText = '';
    const isVip = item.id.startsWith('vip_role_tier_');
    if (isVip) {
      const targetTier = parseInt(item.id.replace('vip_role_tier_', ''), 10) || 0;
      if (targetTier <= currentVipTier) {
        statusText = ' `[✅ Owned]`';
      } else if (targetTier === currentVipTier + 1) {
        statusText = ' `[💰 Purchase]`';
      } else {
        statusText = ' `[🔒 Locked]`';
      }
    } else {
      statusText = isOwned ? ' `[OWNED]`' : '';
    }

    const badgeTag = item.badge ? ` \`[${item.badge.toUpperCase()}]\`` : '';
    const stockBar = renderStockBar(item.stock);

    embed.addFields({
      name: `${item.icon || '📦'} ${item.name}${badgeTag}${statusText}`,
      value: `Price: ${priceText} | Rarity: \`${item.rarity}\` | Type: \`${item.itemType}\`\nStock: ${stockBar}\n_${item.description || 'No description'}_`,
      inline: false
    });
  });

  return embed;
}

function buildItemDetailsEmbed(guild, item, userWallet, userInventoryCount, settings, vipTier = 0, activeMembership = null) {
  const color = RARITY_COLORS[item.rarity] || DEFAULT_COLOR;
  const finalPrice = item.discount > 0 ? Math.round(item.price * (1 - item.discount / 100)) : item.price;
  const canAfford = Number(userWallet) >= Number(finalPrice);
  const isOwnedPermanent = item.itemType === 'Permanent' && userInventoryCount > 0;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${item.icon || '📦'} ${item.name}`);

  // Only add description when it has content
  if (item.description && item.description.trim()) {
    embed.setDescription(item.description.trim());
  }

  embed.addFields(
      { name: '🏷️ Price', value: item.discount > 0
          ? `~~${currencyService.format(guild.id, item.price)}~~ **${currencyService.format(guild.id, finalPrice)}**`
          : currencyService.format(guild.id, finalPrice), inline: true },
      { name: '👛 Your Wallet', value: currencyService.format(guild.id, userWallet), inline: true },
      { name: '✨ Rarity', value: `\`${item.rarity}\``, inline: true },
      { name: '📦 Category', value: `\`${item.category}\``, inline: true },
      { name: '🏷️ Type', value: `\`${item.itemType}\``, inline: true },
      { name: '🎒 You Own', value: item.id.startsWith('vip_role_tier_')
          ? (parseInt(item.id.replace('vip_role_tier_', ''), 10) <= vipTier ? '`1 (Highest tier active)`' : '`0`')
          : `\`${userInventoryCount}\``, inline: true },
      { name: '📊 Stock Status', value: renderStockBar(item.stock), inline: false }
    )
    .setFooter({ text: 'Vishwa Shop Item Details' })
    .setTimestamp();

  if (item.roleId) {
    embed.addFields({ name: '🛡️ Role Reward', value: `<@&${item.roleId}>`, inline: false });
  }

  if (item.image) {
    embed.setImage(item.image);
  }

  const isVip = item.id.startsWith('vip_role_tier_');
  if (isVip) {
    const targetTier = parseInt(item.id.replace('vip_role_tier_', ''), 10) || 0;
    if (activeMembership && activeMembership.activeStatus) {
      const exp = new Date(activeMembership.expirationDate);
      const diffMs = exp.getTime() - Date.now();
      const diffDays = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      embed.addFields({
        name: '⚠️ Notice',
        value: `❌ You already have an active VIP membership.\nIt expires in ${diffDays} days.\nYou cannot purchase another VIP membership until it expires.`,
        inline: false
      });
    } else if (targetTier <= vipTier) {
      embed.addFields({ name: '⚠️ Notice', value: '`✅ You already own this VIP tier or a higher one.`', inline: false });
    } else if (targetTier > vipTier + 1) {
      embed.addFields({ name: '⚠️ Notice', value: '`🔒 This VIP tier is locked. Purchase the previous tier first.`', inline: false });
    } else if (!canAfford) {
      const shortfall = Number(finalPrice) - Number(userWallet);
      embed.addFields({ name: '⚠️ Notice', value: `\`⏳ Insufficient funds to purchase. You need ${currencyService.format(guild.id, shortfall)} more.\``, inline: false });
    } else {
      embed.addFields({ name: '⚠️ Notice', value: '`💰 This VIP tier is available for purchase!`', inline: false });
    }
  } else {
    if (isOwnedPermanent) {
      embed.addFields({ name: '⚠️ Notice', value: '`You already own this permanent item.`', inline: false });
    } else if (!canAfford) {
      const shortfall = Number(finalPrice) - Number(userWallet);
      embed.addFields({ name: '⚠️ Notice', value: `\`Insufficient funds. You need ${currencyService.format(guild.id, shortfall)} more.\``, inline: false });
    }
  }

  return embed;
}

function buildBuyConfirmEmbed(guild, item, userWallet, settings) {
  const finalPrice = item.discount > 0 ? Math.round(item.price * (1 - item.discount / 100)) : item.price;
  const walletAfter = userWallet - finalPrice;

  return new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle(`⚠️ Confirm Purchase: ${item.name}`)
    .setDescription(`Are you sure you want to purchase **${item.icon || '📦'} ${item.name}**?`)
    .addFields(
      { name: '🏷️ Total Price', value: `**${currencyService.format(guild.id, finalPrice)}**`, inline: true },
      { name: '👛 Wallet Before', value: `\`${currencyService.format(guild.id, userWallet)}\``, inline: true },
      { name: '👛 Wallet After', value: `\`${currencyService.format(guild.id, walletAfter)}\``, inline: true }
    )
    .setFooter({ text: 'Click Confirm Purchase to complete transaction' })
    .setTimestamp();
}

function buildPurchaseSuccessEmbed(guild, item, newWallet, roleGranted, settings) {
  const embed = new EmbedBuilder()
    .setColor(0x10B981)
    .setTitle(`🎉 Purchase Successful!`)
    .setDescription(`You successfully bought **${item.icon || '📦'} ${item.name}**!`)
    .addFields(
      { name: '👛 Updated Wallet', value: `\`${currencyService.format(guild.id, newWallet)}\``, inline: true }
    )
    .setFooter({ text: 'Item added to your inventory' })
    .setTimestamp();

  if (roleGranted) {
    embed.addFields({ name: '🛡️ Role Granted', value: `<@&${item.roleId}> has been assigned to you!`, inline: false });
  }

  return embed;
}

function buildInventoryEmbed(user, guild, inventoryItems, itemsMap, page, totalPages, settings) {
  const embed = new EmbedBuilder()
    .setColor(DEFAULT_COLOR)
    .setTitle(`🎒 ${user.username}'s Backpack & Inventory`)
    .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 256 }))
    .setFooter({ text: `Page ${page} of ${totalPages} • Vishwa Inventory` })
    .setTimestamp();

  if (inventoryItems.length === 0) {
    embed.setDescription('_Your inventory is currently empty. Visit the `/economy` shop to buy items!_');
    return embed;
  }

  embed.setDescription(`Showing your owned collectibles, consumables, and badges in **${guild.name}**:`);

  inventoryItems.forEach((inv) => {
    const shopItem = itemsMap[inv.itemId] || { name: inv.itemId, icon: '📦', itemType: 'Item', rarity: 'Common', description: '' };
    embed.addFields({
      name: `${shopItem.icon || '📦'} ${shopItem.name} \`x${inv.quantity}\``,
      value: `Type: \`${shopItem.itemType || 'Item'}\` | Rarity: \`${shopItem.rarity || 'Common'}\`\n_${shopItem.description || 'No description'}_`,
      inline: false
    });
  });

  return embed;
}

function buildBankEmbed(user, guild, wallet, bank, maxBank, settings) {
  const pct = maxBank > 0 ? Math.round((bank / maxBank) * 100) : 0;

  return new EmbedBuilder()
    .setColor(0x3B82F6)
    .setTitle(`🏦 ${guild.name} • First National Bank`)
    .setDescription(`Securely deposit your cash to protect it against theft or loss in **${guild.name}**.`)
    .setThumbnail(guild.iconURL({ dynamic: true, size: 256 }) || null)
    .addFields(
      { name: '👛 Wallet (Cash)', value: `\`${currencyService.format(guild.id, wallet)}\``, inline: true },
      { name: '🏦 Bank Vault', value: `\`${currencyService.getSymbol(guild.id)} ${bank.toLocaleString()} / ${maxBank.toLocaleString()}\``, inline: true },
      { name: '📊 Vault Capacity', value: `\`${pct}% Capacity Filled\``, inline: true }
    )
    .setFooter({ text: 'Use the buttons below to Deposit or Withdraw funds' })
    .setTimestamp();
}

function buildLeaderboardEmbed(user, guild, topUsers, userRank, userNetWorth, settings) {
  const embed = new EmbedBuilder()
    .setColor(0xF59E0B)
    .setTitle(`🏆 ${guild.name} • Richest Members Leaderboard`)
    .setDescription(`Top 10 wealthiest players in **${guild.name}**:`)
    .setThumbnail(guild.iconURL({ dynamic: true, size: 256 }) || null)
    .setFooter({ text: `Your Rank: #${userRank} • Net Worth: ${currencyService.format(guild.id, userNetWorth)}` })
    .setTimestamp();

  topUsers.slice(0, 10).forEach((u, i) => {
    const medal = i === 0 ? '🥇' : (i === 1 ? '🥈' : (i === 2 ? '🥉' : `\`#${i + 1}\``));
    const isSelf = u.userId === user.id ? ' `(You)`' : '';
    embed.addFields({
      name: `${medal} User ID: ${u.userId}${isSelf}`,
      value: `Net Worth: \`${currencyService.format(guild.id, u.totalBalance)}\` (Wallet: ${u.coins.toLocaleString()} | Bank: ${u.bank.toLocaleString()})`,
      inline: false
    });
  });

  return embed;
}

function buildRewardsEmbed(user, guild, rewardStatus, settings, vipTier = 0) {
  const dailyBase = settings.dailyReward || 250;
  const weeklyBase = settings.weeklyReward || 1000;
  const monthlyBase = settings.monthlyReward || 5000;

  const getVipBonusPercent = (tier) => {
    const map = { 1: 10, 2: 15, 3: 20, 4: 25, 5: 30 };
    return map[tier] || 0;
  };

  const vipBonus = getVipBonusPercent(vipTier);

  const dailyRewardVal = dailyBase + Math.floor(dailyBase * (vipBonus / 100));
  const weeklyRewardVal = weeklyBase + Math.floor(weeklyBase * (vipBonus / 100));
  const monthlyRewardVal = monthlyBase + Math.floor(monthlyBase * (vipBonus / 100));

  const vipBonusText = vipBonus > 0 ? ` (includes +${vipBonus}% VIP bonus)` : '';

  return new EmbedBuilder()
    .setColor(0x10B981)
    .setTitle(`🎁 Daily & Recurring Rewards`)
    .setDescription(`Claim free ${currencyService.getName(guild.id)} periodically to build your wealth!`)
    .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 256 }))
    .addFields(
      { name: '☀️ Daily Reward', value: `Reward: \`${currencyService.format(guild.id, dailyRewardVal)}\`${vipBonusText}\nStatus: ${rewardStatus.dailyReady ? '`🟢 Ready to Claim`' : `\`⏳ Cooldown: ${rewardStatus.dailyCooldown}\``}`, inline: false },
      { name: '📅 Weekly Reward', value: `Reward: \`${currencyService.format(guild.id, weeklyRewardVal)}\`${vipBonusText}\nStatus: ${rewardStatus.weeklyReady ? '`🟢 Ready to Claim`' : `\`⏳ Progress: ${rewardStatus.weeklyCooldown}\``}`, inline: false },
      { name: '🗓️ Monthly Reward', value: `Reward: \`${currencyService.format(guild.id, monthlyRewardVal)}\`${vipBonusText}\nStatus: ${rewardStatus.monthlyReady ? '`🟢 Ready to Claim`' : `\`⏳ Progress: ${rewardStatus.monthlyCooldown}\``}`, inline: false }
    )
    .setFooter({ text: 'Click a claim button below' })
    .setTimestamp();
}

function buildPurchaseLogEmbed(guild, user, item, order, settings) {
  const isPending = order.status === 'pending';

  const embed = new EmbedBuilder()
    .setColor(isPending ? 0xF59E0B : 0x10B981)
    .setTitle(isPending ? '🛒 New Purchase • Approval Required' : '🛒 New Purchase Completed')
    .setDescription(`**${user.username}** (${user}) purchased an item from the server store.`)
    .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 256 }))
    .addFields(
      { name: '👤 Buyer', value: `<@${user.id}> (\`${user.id}\`)`, inline: true },
      { name: '📦 Item Purchased', value: `**${item.icon || '📦'} ${item.name}**`, inline: true },
      { name: '🏷️ Price Paid', value: `\`${currencyService.format(guild.id, order.price)}\``, inline: true },
      { name: '🆔 Order ID', value: `\`${order.id}\``, inline: true },
      { name: '🎁 Reward Type', value: `\`${order.rewardType}\``, inline: true },
      { name: '📊 Status', value: isPending ? '`⏳ Pending Approval`' : (order.status === 'rejected' ? '`🔴 Rejected`' : (order.status === 'refunded' ? '`🟡 Refunded`' : '`🟢 Completed`')), inline: true }
    )
    .setFooter({ text: `Vishwa Order System • Order ID: ${order.id}` })
    .setTimestamp();

  if (order.approvedBy) {
    embed.addFields({ name: '👮 Handled By', value: order.approvedBy === 'DashboardAdmin' ? '`Dashboard Admin`' : `<@${order.approvedBy}>`, inline: true });
  }
  if (order.rejectionReason) {
    embed.addFields({ name: '❌ Rejection / Refund Reason', value: `_${order.rejectionReason}_`, inline: false });
  }

  return embed;
}

function buildExpiredEmbed() {
  return new EmbedBuilder()
    .setColor(0x64748B)
    .setTitle('⌛ Economy Session Expired')
    .setDescription('This Economy session has expired due to 5 minutes of inactivity.\n\nRun `/economy` again to start a new interactive session.')
    .setFooter({ text: 'Session Timed Out • Vishwa Bot' })
    .setTimestamp();
}

module.exports = {
  buildHomeEmbed,
  buildShopCategoriesEmbed,
  buildCategoryItemListEmbed,
  buildItemDetailsEmbed,
  buildBuyConfirmEmbed,
  buildPurchaseSuccessEmbed,
  buildPurchaseLogEmbed,
  buildInventoryEmbed,
  buildBankEmbed,
  buildLeaderboardEmbed,
  buildRewardsEmbed,
  buildExpiredEmbed
};
