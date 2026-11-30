const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const interactionReply = require('../../../utils/interactionReply');
const currencyService = require('../../../utils/currencyService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('daily')
    .setDescription('Claim your daily coin reward.'),

  async execute(interaction, client) {
    try {
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');

      const res = economyService.claimDaily(guildId, userId);
      if (!res.success) {
        if (res.cooldown) {
          const remainingMs = res.remainingMs;
          const hours = Math.floor(remainingMs / (60 * 60 * 1000));
          const minutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));

          const embed = new EmbedBuilder()
            .setColor(0xFF5555)
            .setTitle('🎁 Daily Reward Cooldown')
            .setDescription(`⏳ You've already claimed your daily reward today!\n\nYou can claim it again in **${hours}h ${minutes}m**.`);

          return interactionReply.reply(interaction, { embeds: [embed], ephemeral: true });
        }
        // claimDaily only returns success or cooldown today, but never
        // show a success embed for a failed claim.
        return interactionReply.reply(interaction, { content: '❌ Could not claim your daily reward. Please try again.', ephemeral: true });
      }

      // Format progress bars for the response
      const makeProgressBar = (value, max, length = 10) => {
        const percent = Math.min(1, Math.max(0, value / max));
        const filledLength = Math.round(percent * length);
        const emptyLength = length - filledLength;
        return '█'.repeat(filledLength) + '░'.repeat(emptyLength);
      };

      const weeklyBar = makeProgressBar(res.weeklyProgress, 7, 7);
      const monthlyBar = makeProgressBar(res.monthlyProgress, 30, 15);

      const embed = new EmbedBuilder()
        .setColor(0x55FF55)
        .setTitle(`🎁 Daily ${currencyService.getName(guildId)} Claimed`)
        .setDescription(`You successfully claimed your daily reward for today!`)
        .addFields(
          { name: '🎁 Reward', value: `\`+${currencyService.format(guildId, res.reward)}\``, inline: true },
          { name: '💰 New Balance', value: `\`${currencyService.format(guildId, res.newCoins)}\``, inline: true },
          { name: '🔥 Streak', value: `\`${res.currentStreak || 1} day(s)\` (best: ${res.highestStreak || 1})`, inline: true },
          { name: '📅 Weekly Progress', value: `\`${weeklyBar}\` (${res.weeklyProgress}/7)`, inline: false },
          { name: '🌟 Monthly Progress', value: `\`${monthlyBar}\` (${res.monthlyProgress}/30)`, inline: false },
          { name: '🏆 Lifetime Claims', value: `\`${res.lifetimeDailyClaims} total claims\``, inline: true }
        )
        .setFooter({ text: 'Economy System • Vishwa Bot' })
        .setTimestamp();

      await interactionReply.reply(interaction, { embeds: [embed], ephemeral: true });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:daily');
      } else {
        console.error('[Daily Command] Error executing command:', error);
      }

      const replyContent = `❌ There was an error executing this command.${errorId ? ` Reference ID: \`${errorId}\`` : ''}`;
      if (interaction.replied || interaction.deferred) {
        await interactionReply.followUp(interaction, { content: replyContent, ephemeral: true });
      } else {
        await interactionReply.reply(interaction, { content: replyContent, ephemeral: true });
      }
    }
  }
};
