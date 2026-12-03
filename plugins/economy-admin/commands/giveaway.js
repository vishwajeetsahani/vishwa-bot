// giveaway.js — Vishwa Bot v6.38
// /giveaway — admin-only (enforceEconomyManager, same gate as /backup).
// start: post a fancy timed giveaway in #giveaway (or a picked channel)
//   with a mission (quest) requirement the admin sets.
// end: end one early and pick the winners now. cancel: cancel one.
// list: show the active giveaways.
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { enforceEconomyManager } = require('../middleware');
const giveawayService = require('../../community/services/GiveawayService');
const { parseDuration, MAX_MISSIONS, MAX_WINNERS } = require('../../community/services/GiveawayService');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Run a fancy timed giveaway with a quest requirement (admin only).')
    .addSubcommand((sub) => sub
      .setName('start')
      .setDescription('Start a new giveaway.')
      .addStringOption((o) => o.setName('prize').setDescription('What the winner gets, e.g. "1,000 diamonds"').setRequired(true))
      .addStringOption((o) => o.setName('duration').setDescription('How long it runs, e.g. 30m, 2h, 3d, 1w (max 30d)').setRequired(true))
      .addIntegerOption((o) => o.setName('missions').setDescription(`How many quests a member must complete to enter (0 = anyone, default 1, max ${MAX_MISSIONS})`).setRequired(false).setMinValue(0).setMaxValue(MAX_MISSIONS))
      .addIntegerOption((o) => o.setName('winners').setDescription(`How many winners (default 1, max ${MAX_WINNERS})`).setRequired(false).setMinValue(1).setMaxValue(MAX_WINNERS))
      .addChannelOption((o) => o.setName('channel').setDescription('Where to post it (default: #giveaway)').setRequired(false)))
    .addSubcommand((sub) => sub
      .setName('end')
      .setDescription('End a giveaway now and pick the winners.')
      .addStringOption((o) => o.setName('id').setDescription('Giveaway ID, e.g. gv-a1b2').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('cancel')
      .setDescription('Cancel a giveaway with no winners.')
      .addStringOption((o) => o.setName('id').setDescription('Giveaway ID, e.g. gv-a1b2').setRequired(true)))
    .addSubcommand((sub) => sub
      .setName('list')
      .setDescription('Show the active giveaways.')),

  async execute(interaction, client) {
    try {
      const hasPermission = await enforceEconomyManager(interaction);
      if (!hasPermission) return;
      const sub = interaction.options.getSubcommand();
      const container = require('../../../utils/container');
      const db = container.resolve('db');

      if (sub === 'start') {
        const prize = interaction.options.getString('prize').trim();
        const durationText = interaction.options.getString('duration').trim();
        const durationMs = parseDuration(durationText);
        if (!durationMs) {
          await interaction.reply({ content: '⚠️ That duration does not work. Use something like `30m`, `2h`, `3d` or `1w` (between 1 minute and 30 days).', ephemeral: true });
          return;
        }
        const missions = interaction.options.getInteger('missions') ?? 1;
        const winners = interaction.options.getInteger('winners') ?? 1;
        const pickedChannel = interaction.options.getChannel('channel');
        const channel = await giveawayService.resolveChannel(interaction.guild, pickedChannel, interaction.channel);
        if (!channel || typeof channel.send !== 'function') {
          await interaction.reply({ content: '⚠️ I could not find a text channel to post the giveaway in.', ephemeral: true });
          return;
        }
        const giveaway = await giveawayService.start(client, interaction.guild, {
          prize, durationMs, missionsRequired: missions, winnersCount: winners,
          channel, createdBy: interaction.user.id,
        });
        await interaction.reply({
          content: `🎁 Giveaway started in <#${channel.id}>!\n**${prize}** — ends <t:${Math.floor(giveaway.endsAt / 1000)}:R>, **${missions} quest${missions === 1 ? '' : 's'}** required to enter, **${winners} winner${winners === 1 ? '' : 's'}**.\nGiveaway ID: \`${giveaway.id}\``,
          ephemeral: true,
        });
        return;
      }

      if (sub === 'end') {
        const id = interaction.options.getString('id').trim();
        const result = await giveawayService.endGiveaway(client, interaction.guild, id);
        if (!result) {
          await interaction.reply({ content: `⚠️ No active giveaway with ID \`${id}\`. Use /giveaway list to see the active ones.`, ephemeral: true });
          return;
        }
        await interaction.reply({
          content: `🏆 Giveaway \`${id}\` ended — **${result.giveaway.prize}**.\n${result.entryCount} entr${result.entryCount === 1 ? 'y' : 'ies'}, winner${result.winners.length === 1 ? '' : 's'}: ${result.winners.length ? result.winners.map((w) => `<@${w}>`).join(', ') : 'nobody entered'}.`,
          ephemeral: true,
        });
        return;
      }

      if (sub === 'cancel') {
        const id = interaction.options.getString('id').trim();
        const giveaway = await giveawayService.cancelGiveaway(client, interaction.guild, id);
        if (!giveaway) {
          await interaction.reply({ content: `⚠️ No active giveaway with ID \`${id}\`. Use /giveaway list to see the active ones.`, ephemeral: true });
          return;
        }
        await interaction.reply({ content: `🎁 Giveaway \`${id}\` (**${giveaway.prize}**) cancelled — no winners.`, ephemeral: true });
        return;
      }

      if (sub === 'list') {
        const actives = db.giveaways.listActive(interaction.guild.id);
        if (!actives.length) {
          await interaction.reply({ content: 'No active giveaways right now.', ephemeral: true });
          return;
        }
        const embed = new EmbedBuilder()
          .setColor(0xFFD700)
          .setTitle('🎁 Active Giveaways')
          .setDescription(actives.map((g) => {
            const entries = db.giveaways.getEntries(g.id).length;
            return `**${g.prize}** — \`${g.id}\`\nEnds <t:${Math.floor(g.endsAt / 1000)}:R> • ${g.missionsRequired} quest${g.missionsRequired === 1 ? '' : 's'} required • ${entries} entr${entries === 1 ? 'y' : 'ies'} • ${g.winnersCount} winner${g.winnersCount === 1 ? '' : 's'} • <#${g.channelId}>`;
          }).join('\n\n'))
          .setTimestamp();
        await interaction.reply({ embeds: [embed], ephemeral: true });
        return;
      }
    } catch (err) {
      console.error('[Giveaway] Command failed:', err.message);
      try {
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({ content: '⚠️ Something went wrong with the giveaway. Try again.', ephemeral: true });
        } else {
          await interaction.followUp({ content: '⚠️ Something went wrong with the giveaway. Try again.', ephemeral: true });
        }
      } catch { /* ignore */ }
    }
  },
};
