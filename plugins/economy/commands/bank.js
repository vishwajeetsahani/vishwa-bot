const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

function buildBankEmbed(guildId, user, coins, bank) {
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('🏦 Bank')
    .setDescription(`Bank status for ${user}`)
    .addFields(
      { name: '💰 Wallet', value: `\`${currencyService.format(guildId, coins)}\``, inline: true },
      { name: '🏦 Bank', value: `\`${currencyService.format(guildId, bank)}\``, inline: true },
      { name: '💎 Total', value: `\`${currencyService.format(guildId, coins + bank)}\``, inline: true }
    )
    .setFooter({ text: 'Economy System • Vishwa Bot' })
    .setTimestamp();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('bank')
    .setDescription('Move coins between your wallet and your bank.')
    .addSubcommand(sub =>
      sub.setName('balance')
        .setDescription('Show your wallet and bank balances.')
    )
    .addSubcommand(sub =>
      sub.setName('deposit')
        .setDescription('Deposit coins from your wallet into your bank.')
        .addIntegerOption(opt =>
          opt.setName('amount')
            .setDescription('Coins to deposit (omit when using all=true)')
            .setMinValue(1)
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt.setName('all')
            .setDescription('Deposit your entire wallet balance')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('withdraw')
        .setDescription('Withdraw coins from your bank into your wallet.')
        .addIntegerOption(opt =>
          opt.setName('amount')
            .setDescription('Coins to withdraw (omit when using all=true)')
            .setMinValue(1)
            .setRequired(false)
        )
        .addBooleanOption(opt =>
          opt.setName('all')
            .setDescription('Withdraw your entire bank balance')
            .setRequired(false)
        )
    ),

  async execute(interaction, client) {
    try {
      const subcommand = interaction.options.getSubcommand();
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');
      economyService.createAccount(guildId, userId);

      const eco = db.economy.get(guildId, userId);
      const wallet = eco ? eco.coins : 0;
      const bank = eco ? eco.bank : 0;

      if (subcommand === 'balance') {
        return interaction.reply({ embeds: [buildBankEmbed(guildId, interaction.user, wallet, bank)], ephemeral: true });
      }

      const amountOpt = interaction.options.getInteger('amount');
      const all = interaction.options.getBoolean('all') || false;

      if (!all && (amountOpt === null || amountOpt === undefined)) {
        return interaction.reply({ content: '❌ Provide an `amount`, or set `all` to true to move your whole balance.', ephemeral: true });
      }

      if (subcommand === 'deposit') {
        const amount = all ? wallet : amountOpt;
        if (amount <= 0) {
          return interaction.reply({ content: '❌ Your wallet is empty — nothing to deposit.', ephemeral: true });
        }
        if (amount > wallet) {
          return interaction.reply({ content: `❌ You only have ${currencyService.format(guildId, wallet)} in your wallet.`, ephemeral: true });
        }
        const res = economyService.deposit(guildId, userId, amount);
        const embed = buildBankEmbed(guildId, interaction.user, res.coins, res.bank)
          .setTitle('🏦 Deposit Successful')
          .setDescription(`Deposited ${currencyService.format(guildId, amount)} into your bank.`);
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (subcommand === 'withdraw') {
        const amount = all ? bank : amountOpt;
        if (amount <= 0) {
          return interaction.reply({ content: '❌ Your bank is empty — nothing to withdraw.', ephemeral: true });
        }
        if (amount > bank) {
          return interaction.reply({ content: `❌ You only have ${currencyService.format(guildId, bank)} in your bank.`, ephemeral: true });
        }
        const res = economyService.withdraw(guildId, userId, amount);
        const embed = buildBankEmbed(guildId, interaction.user, res.coins, res.bank)
          .setTitle('🏦 Withdrawal Successful')
          .setDescription(`Withdrew ${currencyService.format(guildId, amount)} from your bank.`);
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:bank');
      } else {
        console.error('[Bank Command] Error executing command:', error);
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
