const { SlashCommandBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const { buildLeaderboardEmbed } = require('../../../utils/leaderboard');

// NOTE: /leaderboard IS in the privateCommands list in
// events/interactionCreate.js, so its command reply is ephemeral (only
// the invoker sees it). The public board is the auto-updated message in
// #leaderboard (plugins/economy/services/LeaderboardService.js).
module.exports = {
  data: new SlashCommandBuilder()
    .setName('leaderboard')
    .setDescription('Show the top members by coins and by XP.'),

  async execute(interaction, client) {
    try {
      const guildId = interaction.guild.id;
      const embed = await buildLeaderboardEmbed(client, db, guildId, interaction.guild.name);
      await interaction.reply({ embeds: [embed] });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:leaderboard');
      } else {
        console.error('[Leaderboard Command] Error executing command:', error);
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
