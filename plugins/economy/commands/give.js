const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const currencyService = require('../../../utils/currencyService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('give')
    .setDescription('Give some of your wallet coins to another member.')
    .addUserOption(option =>
      option.setName('user')
        .setDescription('Who to give coins to')
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName('amount')
        .setDescription('Coins to give')
        .setMinValue(1)
        .setRequired(true)
    ),

  async execute(interaction, client) {
    try {
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;
      const target = interaction.options.getUser('user');
      const amount = interaction.options.getInteger('amount');

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');

      if (target.id === userId) {
        return interaction.reply({ content: '❌ You cannot give coins to yourself.', ephemeral: true });
      }
      if (target.bot) {
        return interaction.reply({ content: '❌ You cannot give coins to a bot.', ephemeral: true });
      }

      const wallet = economyService.getBalance(guildId, userId);
      if (amount > wallet) {
        return interaction.reply({ content: `❌ You only have ${currencyService.format(guildId, wallet)} in your wallet.`, ephemeral: true });
      }

      const res = economyService.transferCoins(guildId, userId, target.id, amount, `Gift from ${interaction.user.tag}`);

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('🎁 Coins Sent!')
        .setDescription(`${interaction.user} gave ${currencyService.format(guildId, amount)} to ${target}.`)
        .addFields(
          { name: '💰 Your New Balance', value: `\`${currencyService.format(guildId, res.senderBalance)}\``, inline: true },
          { name: '💰 Their New Balance', value: `\`${currencyService.format(guildId, res.receiverBalance)}\``, inline: true }
        )
        .setFooter({ text: 'Economy System • Vishwa Bot' })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:give');
      } else {
        console.error('[Give Command] Error executing command:', error);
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
