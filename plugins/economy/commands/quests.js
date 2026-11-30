const { SlashCommandBuilder, EmbedBuilder, ButtonStyle } = require('discord.js');
const container = require('../../../utils/container');
const currencyService = require('../../../utils/currencyService');
const interactionReply = require('../../../utils/interactionReply');

function buildProgressBar(current, target, length = 10) {
  if (target <= 0) target = 1;
  const ratio = Math.min(Math.max(current / target, 0), 1);
  const filled = Math.round(ratio * length);
  const empty = length - filled;
  const fillChar = '█';
  const emptyChar = '░';
  const percent = Math.round(ratio * 100);
  return `[\`${fillChar.repeat(filled)}${emptyChar.repeat(empty)}\`] ${percent}% (${current}/${target})`;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('quests')
    .setDescription('View active quests, check live progress, and claim rewards.')
    .addSubcommand(sub =>
      sub.setName('list')
        .setDescription('List all available quests and your live progress.')
        .addStringOption(opt =>
          opt.setName('category')
            .setDescription('Filter quests by category')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('progress')
        .setDescription('Check detailed progress for a specific quest.')
        .addStringOption(opt =>
          opt.setName('quest_id')
            .setDescription('The ID of the quest')
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('claim')
        .setDescription('Claim rewards for a completed quest.')
        .addStringOption(opt =>
          opt.setName('quest_id')
            .setDescription('The ID of the completed quest')
            .setRequired(true)
        )
    ),

  async execute(interaction, client) {
    const subcommand = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;
    const userId = interaction.user.id;

    const questService = container.has('questService')
      ? container.resolve('questService')
      : require('../services/QuestService');

    const questGenerator = container.has('questGenerator')
      ? container.resolve('questGenerator')
      : require('../services/QuestGenerator');

    const embeds = container.has('embeds') ? container.resolve('embeds') : null;

    // Auto-rotate/generate quests if needed
    try {
      await questGenerator.checkAndRotateQuests(guildId);
    } catch (err) {
      console.error('[Quests Command] Error rotating quests:', err.message);
    }

    if (subcommand === 'list') {
      const categoryFilter = interaction.options.getString('category');
      let userQuests = questService.getUserQuests(guildId, userId);

      if (categoryFilter && categoryFilter.toLowerCase() !== 'all') {
        userQuests = userQuests.filter(q => q.category.toLowerCase() === categoryFilter.toLowerCase());
      }

      if (!userQuests || userQuests.length === 0) {
        const emptyEmbed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('🗺️ Quests Dashboard')
          .setDescription('There are currently no active quests available in this server.')
          .setTimestamp();
        return interactionReply.reply(interaction, { embeds: [emptyEmbed], ephemeral: true });
      }

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`🗺️ Active Quests — ${interaction.guild.name}`)
        .setDescription(`Showing available quests for ${interaction.user}:`)
        .setThumbnail(interaction.user.displayAvatarURL({ dynamic: true }))
        .setTimestamp();

      for (const quest of userQuests.slice(0, 15)) {
        const p = quest.userProgress;
        let statusBadge = '🟢 In Progress';
        if (p.claimed) {
          statusBadge = '🎁 Claimed';
        } else if (p.completed) {
          statusBadge = '✨ Completed (Ready to Claim)';
        }

        const progressBar = buildProgressBar(p.currentProgress, quest.targetValue);
        const rewardText = Array.isArray(quest.rewards) && quest.rewards.length > 0
          ? quest.rewards.map(r => {
              const type = (r.rewardType || r.type || '').toLowerCase();
              const val = r.rewardValue || r.value;
              if (type === 'coins' || type === 'currency') {
                return `${currencyService.format(guildId, val)}`;
              }
              return `${type}: **${val}**`;
            }).join(', ')
          : 'None';

        embed.addFields({
          name: `${quest.icon || '🗺️'} ${quest.name} \`[${quest.questType || 'Daily'}]\``,
          value: `${quest.description || 'No description'}\n**Status:** ${statusBadge}\n**Progress:** ${progressBar}\n**Rewards:** ${rewardText}\n**Quest ID:** \`${quest.id}\`\n`,
          inline: false
        });
      }

      return interactionReply.reply(interaction, { embeds: [embed], ephemeral: true });
    }

    if (subcommand === 'progress') {
      const questId = interaction.options.getString('quest_id');
      const quest = questService.getQuest(guildId, questId);

      if (!quest) {
        return interactionReply.reply(interaction, { content: `❌ Quest with ID \`${questId}\` not found in this server.`, ephemeral: true });
      }

      const userQuests = questService.getUserQuests(guildId, userId);
      const questData = userQuests.find(q => q.id === questId);
      const p = questData ? questData.userProgress : { currentProgress: 0, completed: false, claimed: false };

      const progressBar = buildProgressBar(p.currentProgress, quest.targetValue);
      const rewardText = Array.isArray(quest.rewards) && quest.rewards.length > 0
        ? quest.rewards.map(r => {
            const type = (r.rewardType || r.type || '').toLowerCase();
            const val = r.rewardValue || r.value;
            if (type === 'coins' || type === 'currency') {
              return `${currencyService.format(guildId, val)}`;
            }
            return `${type}: **${val}**`;
          }).join('\n• ')
        : 'None';

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`${quest.icon || '🗺️'} ${quest.name}`)
        .setDescription(quest.description || 'No description provided.')
        .addFields(
          { name: '📂 Category', value: quest.category || 'General', inline: true },
          { name: '🔄 Type', value: quest.questType || 'Daily', inline: true },
          { name: '🎯 Objective', value: `\`${quest.objectiveType}\``, inline: true },
          { name: '📈 Progress', value: progressBar, inline: false },
          { name: '🎁 Rewards', value: `• ${rewardText}`, inline: false },
          { name: '✅ Status', value: p.claimed ? '🎁 Claimed' : (p.completed ? '✨ Completed' : '🟢 In Progress'), inline: true },
          { name: '🆔 Quest ID', value: `\`${quest.id}\``, inline: true }
        )
        .setTimestamp();

      return interactionReply.reply(interaction, { embeds: [embed], ephemeral: true });
    }

    if (subcommand === 'claim') {
      const questId = interaction.options.getString('quest_id');

      try {
        const result = await questService.claimQuest(guildId, userId, questId);
        const quest = result.quest;

        const rewardText = Array.isArray(quest.rewards) && quest.rewards.length > 0
          ? quest.rewards.map(r => {
              const type = (r.rewardType || r.type || '').toLowerCase();
              const val = r.rewardValue || r.value;
              if (type === 'coins' || type === 'currency') {
                return `${currencyService.format(guildId, val)}`;
              }
              return `${type}: **${val}**`;
            }).join(', ')
          : 'Rewards';

        const embed = new EmbedBuilder()
          .setColor(0x2ECC71)
          .setTitle('🎉 Quest Reward Claimed!')
          .setDescription(`Successfully claimed rewards for **${quest.name}**!\n\n**Rewards Received:** ${rewardText}`)
          .setTimestamp();

        return interactionReply.reply(interaction, { embeds: [embed], ephemeral: true });
      } catch (err) {
        return interactionReply.reply(interaction, { content: `❌ ${err.message}`, ephemeral: true });
      }
    }
  }
};
