const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');

function buildDepositModal() {
  const modal = new ModalBuilder()
    .setCustomId('hub_modal_deposit')
    .setTitle('Deposit Coins to Bank Vault');

  const amountInput = new TextInputBuilder()
    .setCustomId('hub_input_deposit_amount')
    .setLabel('Deposit Amount')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Enter amount to deposit (e.g. 500)')
    .setRequired(true)
    .setMinLength(1)
    .setMaxLength(15);

  const row = new ActionRowBuilder().addComponents(amountInput);
  modal.addComponents(row);
  return modal;
}

function buildWithdrawModal() {
  const modal = new ModalBuilder()
    .setCustomId('hub_modal_withdraw')
    .setTitle('Withdraw Coins from Bank Vault');

  const amountInput = new TextInputBuilder()
    .setCustomId('hub_input_withdraw_amount')
    .setLabel('Withdraw Amount')
    .setStyle(TextInputStyle.Short)
    .setPlaceholder('Enter amount to withdraw (e.g. 500)')
    .setRequired(true)
    .setMinLength(1)
    .setMaxLength(15);

  const row = new ActionRowBuilder().addComponents(amountInput);
  modal.addComponents(row);
  return modal;
}

module.exports = {
  buildDepositModal,
  buildWithdrawModal
};
