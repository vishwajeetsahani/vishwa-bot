const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { enforceEconomyManager } = require('../middleware');
const container = require('../../../utils/container');
const { ensureVerifyPanel, MAINTENANCE_NOTICE } = require('../../../utils/verificationService');
const eventBus = require('../../../utils/eventBus');

// v6.26: maintenance mode. The user is introducing the server in a
// video, so new players will join while it is still being improved.
// This is a NOTICE ONLY — it never locks anyone out and never changes
// what the Verify button does:
//   - /maintenance on  — new joiners see a maintenance banner at the
//     top of the #verify panel (the first and only channel they see)
//     and a matching line appended to their welcome message.
//   - /maintenance off — both texts revert to exactly what they were.
//   - /maintenance status — what new joiners currently see.
// The setting is stored per guild in guild_configs (maintenance_mode)
// so it survives restarts and redeploys, and the panel render on boot
// reads it. Default is OFF — nothing changes live until an admin
// runs /maintenance on. No role is created; the notice is the whole
// mechanism.

module.exports = {
  data: new SlashCommandBuilder()
    .setName('maintenance')
    .setDescription('Show new joiners that the server is under maintenance (notice only — nobody is locked out).')
    .addSubcommand(sub =>
      sub.setName('on')
        .setDescription('Turn the maintenance notice ON for new joiners.')
    )
    .addSubcommand(sub =>
      sub.setName('off')
        .setDescription('Turn the maintenance notice OFF.')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show whether the maintenance notice is on, and what new joiners see.')
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.UseApplicationCommands),
  modOnly: true,

  async execute(interaction, client) {
    await interaction.deferReply({
      ephemeral: true
    });

    const originalReply = interaction.reply;
    interaction.reply = async (options) => {
      return await interaction.editReply(options);
    };

    try {
      // 1. Enforce permission middleware (same gate as /eco, /xp, /backup)
      const hasPermission = await enforceEconomyManager(interaction);
      if (!hasPermission) return;

      const subcommand = interaction.options.getSubcommand();
      const guildId = interaction.guild.id;
      const moderatorId = interaction.user.id;
      const db = container.resolve('db');

      if (subcommand === 'status') {
        const on = !!(db.configs.get(guildId).maintenanceMode);
        const embed = new EmbedBuilder()
          .setColor(on ? 0xFEE75C : 0x57F287)
          .setTitle(on ? '🛠️ Maintenance notice: ON' : '✅ Maintenance notice: OFF')
          .setDescription(on
            ? `New joiners currently see this at the top of the #verify panel, and as an extra line in their welcome message:\n\n${MAINTENANCE_NOTICE}\n\nThey can still verify and look around — nothing is locked.`
            : 'New joiners currently see the normal #verify panel and welcome message — no maintenance notice.')
          .setFooter({ text: 'Tip: /maintenance on shows the notice, /maintenance off removes it.' })
          .setTimestamp();
        return interaction.editReply({ embeds: [embed] });
      }

      const turnOn = subcommand === 'on';
      db.configs.update(guildId, { maintenanceMode: turnOn });

      // Refresh the #verify panel in place (same message, edited) so
      // the banner appears / disappears immediately. ensureVerifyPanel
      // reads the stored setting itself; a restart does the same.
      const panel = await ensureVerifyPanel(client, interaction.guild);
      const panelNote = panel
        ? 'The #verify panel was updated in place — new joiners see it right away.'
        : 'I could not update the #verify panel right now (no #verify channel found) — the setting is saved and the panel will show it on the next restart.';

      eventBus.publish('adminLog', {
        guildId,
        type: 'admin_maintenance_command',
        adminId: moderatorId,
        context: { reward: turnOn ? 'Maintenance notice turned ON.' : 'Maintenance notice turned OFF.' }
      });

      const embed = new EmbedBuilder()
        .setColor(turnOn ? 0xFEE75C : 0x57F287)
        .setTitle(turnOn ? '🛠️ Maintenance notice: ON' : '✅ Maintenance notice: OFF')
        .setDescription(turnOn
          ? `New joiners will now see this at the top of the #verify panel, and as an extra line in their welcome message:\n\n${MAINTENANCE_NOTICE}\n\nThey can still verify and look around — nothing is locked.\n\n${panelNote}`
          : `The maintenance notice is removed. New joiners see the normal #verify panel and welcome message again.\n\n${panelNote}`)
        .setTimestamp();
      return interaction.editReply({ embeds: [embed] });
    } catch (error) {
      console.error(error);
      try {
        await interaction.editReply({
          content: '❌ An error occurred while executing this command.',
          ephemeral: true
        });
      } catch (err) {
        console.error('Failed to send error reply:', err);
      }
    } finally {
      interaction.reply = originalReply;
    }
  }
};
