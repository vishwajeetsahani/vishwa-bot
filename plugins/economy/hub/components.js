const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');

function buildNavigationRow(activeTab = 'home') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_nav_home')
      .setLabel('Home')
      .setEmoji('🏠')
      .setStyle(activeTab === 'home' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('hub_nav_shop')
      .setLabel('Shop')
      .setEmoji('🛒')
      .setStyle(activeTab === 'shop' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('hub_nav_inventory')
      .setLabel('Inventory')
      .setEmoji('🎒')
      .setStyle(activeTab === 'inventory' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('hub_nav_bank')
      .setLabel('Bank')
      .setEmoji('🏦')
      .setStyle(activeTab === 'bank' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('hub_nav_close')
      .setLabel('Close')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
  );
}

function buildSecondaryNavigationRow(activeTab = 'home') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_nav_leaderboard')
      .setLabel('Leaderboard')
      .setEmoji('🏆')
      .setStyle(activeTab === 'leaderboard' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('hub_nav_rewards')
      .setLabel('Rewards')
      .setEmoji('🎁')
      .setStyle(activeTab === 'rewards' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );
}

function buildCategorySelectRow(categories) {
  const options = categories.map((cat) => ({
    label: cat.name,
    value: cat.name,
    description: `${cat.count} items available`,
    emoji: cat.icon || '📦'
  }));

  const select = new StringSelectMenuBuilder()
    .setCustomId('hub_select_category')
    .setPlaceholder('Select a Shop Category...')
    .addOptions(options);

  return new ActionRowBuilder().addComponents(select);
}

function buildItemSelectRow(items) {
  const options = items.map((item) => ({
    label: item.name.slice(0, 25),
    value: item.id,
    description: `Price: ${item.price} coins | Stock: ${item.stock === -1 ? '∞' : item.stock}`.slice(0, 50),
    emoji: item.icon || '📦'
  }));

  const select = new StringSelectMenuBuilder()
    .setCustomId('hub_select_item')
    .setPlaceholder('Select an item to view details...')
    .addOptions(options);

  return new ActionRowBuilder().addComponents(select);
}

function buildPaginationRow(page, totalPages) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_btn_prev_page')
      .setLabel('Previous')
      .setEmoji('◀')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page <= 1),
    new ButtonBuilder()
      .setCustomId('hub_btn_next_page')
      .setLabel('Next')
      .setEmoji('▶')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(page >= totalPages),
    new ButtonBuilder()
      .setCustomId('hub_btn_back')
      .setLabel('Back')
      .setEmoji('↩')
      .setStyle(ButtonStyle.Secondary)
  );
}

function buildItemDetailsActionRow(canBuy) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_btn_buy_item')
      .setLabel('Buy Item')
      .setEmoji('🛒')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!canBuy),
    new ButtonBuilder()
      .setCustomId('hub_btn_back')
      .setLabel('Back')
      .setEmoji('↩')
      .setStyle(ButtonStyle.Secondary)
  );
}

function buildBuyConfirmActionRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_btn_confirm_buy')
      .setLabel('Confirm Purchase')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('hub_btn_cancel_buy')
      .setLabel('Cancel')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Secondary)
  );
}

function buildBankActionRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_btn_deposit_modal')
      .setLabel('Deposit')
      .setEmoji('📥')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('hub_btn_withdraw_modal')
      .setLabel('Withdraw')
      .setEmoji('📤')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('hub_btn_deposit_all')
      .setLabel('Deposit All')
      .setEmoji('💰')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('hub_btn_withdraw_all')
      .setLabel('Withdraw All')
      .setEmoji('💸')
      .setStyle(ButtonStyle.Success)
  );
}

function buildRewardsActionRow(rewardStatus) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('hub_btn_claim_daily')
      .setLabel('Claim Daily')
      .setEmoji('☀️')
      .setStyle(rewardStatus.dailyReady ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setDisabled(!rewardStatus.dailyReady),
    new ButtonBuilder()
      .setCustomId('hub_btn_claim_weekly')
      .setLabel('Claim Weekly')
      .setEmoji('📅')
      .setStyle(rewardStatus.weeklyReady ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setDisabled(!rewardStatus.weeklyReady),
    new ButtonBuilder()
      .setCustomId('hub_btn_claim_monthly')
      .setLabel('Claim Monthly')
      .setEmoji('🗓️')
      .setStyle(rewardStatus.monthlyReady ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setDisabled(!rewardStatus.monthlyReady)
  );
}

function buildOrderNotificationActionRow(orderId, isPending = true) {
  if (!isPending) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`order_view:${orderId}`)
        .setLabel('View Order Details')
        .setEmoji('🔍')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`order_approve:${orderId}`)
      .setLabel('Approve')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`order_reject:${orderId}`)
      .setLabel('Reject')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`order_view:${orderId}`)
      .setLabel('View Details')
      .setEmoji('🔍')
      .setStyle(ButtonStyle.Secondary)
  );
}

module.exports = {
  buildNavigationRow,
  buildSecondaryNavigationRow,
  buildCategorySelectRow,
  buildItemSelectRow,
  buildPaginationRow,
  buildItemDetailsActionRow,
  buildBuyConfirmActionRow,
  buildBankActionRow,
  buildRewardsActionRow,
  buildOrderNotificationActionRow
};
