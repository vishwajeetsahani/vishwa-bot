const { SlashCommandBuilder } = require('discord.js');
const economyHubManager = require('../hub/EconomyHubManager');
const container = require('../../../utils/container');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('economy')
    .setDescription('Open the interactive Vishwa Economy Hub (Shop, Bank, Inventory, Leaderboard, Rewards).'),

  async execute(interaction, client) {
    try {
      if (!interaction.guild) {
        return interaction.reply({
          content: '❌ The Economy Hub can only be used inside a Discord server.',
          ephemeral: true
        });
      }

      await economyHubManager.startSession(interaction);
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:economy');
      } else {
        console.error('[Economy Command] Error starting hub session:', error);
      }

      const replyContent = `❌ Failed to open Economy Hub.${errorId ? ` Reference ID: \`${errorId}\`` : ''}`;
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: replyContent, ephemeral: true });
      } else {
        await interaction.reply({ content: replyContent, ephemeral: true });
      }
    }
  }
};
