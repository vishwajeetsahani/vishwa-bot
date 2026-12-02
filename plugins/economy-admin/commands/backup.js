const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder } = require('discord.js');
const { enforceEconomyManager } = require('../middleware');
const discordBackup = require('../../../utils/discordBackup');
const eventBus = require('../../../utils/eventBus');

// v6.25: manual backup controls. The automatic system (v6.22) uploads
// the database to the private #vishwa-backups channel every hour and
// on shutdown, and restores it on boot — but until now there was no
// way for the user to check it or trigger one by hand. This command
// adds exactly that: /backup now (upload immediately) and
// /backup status (what is backed up, when the next upload is due).
// Both subcommands are admin-only and neither deletes anything,
// resets anything, or triggers a restore.

function formatBytes(n) {
  if (n === null || n === undefined) return 'unknown size';
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function discordTs(date, style = 'F') {
  if (!date) return '—';
  return `<t:${Math.floor(new Date(date).getTime() / 1000)}:${style}>`;
}

function shortSha(sha) {
  if (!sha || typeof sha !== 'string') return '—';
  return `\`${sha.slice(0, 12)}\``;
}

/** Plain-words explanation for an upload result that is not a success. */
function uploadFailureText(reason) {
  switch (reason) {
    case 'already-running':
      return '⏳ A backup is already running — try again in a moment.';
    case 'client-not-ready':
    case 'db-not-ready':
      return '❌ The bot isn\'t fully started yet — try again in a moment.';
    case 'no-local-db':
      return '❌ There is no database file to back up yet.';
    case 'local-db-empty':
      return '⏸️ Didn\'t upload — your database has no user data in it yet, and a good backup already exists, so I left that backup alone to protect it. Nothing was lost.';
    case 'too-large':
      return '❌ The database is bigger than Discord\'s 25 MB upload limit, so it can\'t be backed up to Discord.';
    case 'no-channel':
      return '❌ Discord backups are off — there is no #vishwa-backups channel and no #admin-log to fall back to, and I couldn\'t create the channel. Backups will stay off until the channel exists.';
    case 'timeout':
      return '❌ The upload timed out — nothing was uploaded. Try again.';
    default:
      if (reason && reason.startsWith('error:')) {
        const msg = reason.slice('error:'.length).trim().slice(0, 200);
        return `❌ The upload failed: ${msg}`;
      }
      return '❌ The upload failed — try again.';
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('backup')
    .setDescription('Check or trigger a database backup.')
    .addSubcommand(sub =>
      sub.setName('now')
        .setDescription('Upload the database to Discord right now.')
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Show the backup status.')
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
      // 1. Enforce permission middleware (same gate as /eco and /xp)
      const hasPermission = await enforceEconomyManager(interaction);
      if (!hasPermission) return;

      const subcommand = interaction.options.getSubcommand();
      const guildId = interaction.guild.id;
      const moderatorId = interaction.user.id;

      if (subcommand === 'now') {
        // Same upload path as the hourly worker — same message format,
        // same sha256, same keep-newest-3 pruning. Never uploads an
        // empty DB over a good backup (guard lives in uploadBackup).
        const result = await discordBackup.uploadBackup(client, 'manual');

        if (result.ok) {
          const status = await discordBackup.getBackupStatus(client).catch(() => null);
          const channelName = status && status.channelName ? `#${status.channelName}` : '#vishwa-backups';
          const kept = status ? `${status.keptCount} of ${discordBackup.KEEP_BACKUPS}` : '—';
          const embed = new EmbedBuilder()
            .setColor(0x57F287)
            .setTitle('✅ Backup uploaded')
            .setDescription(`Your database is now saved in ${channelName} — if the bot restarts or redeploys, it will be restored from this backup.`)
            .addFields(
              { name: '🕐 Time', value: `${discordTs(new Date())} (${discordTs(new Date(), 'R')})`, inline: true },
              { name: '📦 Size', value: `\`${formatBytes(result.bytes)}\``, inline: true },
              { name: '🔑 Backup code', value: shortSha(result.sha), inline: true },
              { name: '🗄️ Backups kept', value: `\`${kept}\``, inline: true }
            )
            .setTimestamp();
          eventBus.publish('adminLog', {
            guildId,
            type: 'admin_backup_command',
            adminId: moderatorId,
            context: { reward: `Manual backup uploaded (${formatBytes(result.bytes)}, sha ${String(result.sha || '').slice(0, 12)}).` }
          });
          return interaction.editReply({ embeds: [embed] });
        }

        if (result.reason === 'unchanged') {
          const status = await discordBackup.getBackupStatus(client).catch(() => null);
          const last = status && status.lastBackup;
          const when = last ? `${discordTs(last.time)} (${discordTs(last.time, 'R')})` : 'unknown';
          const detail = last ? ` Last backup: ${when}, ${formatBytes(last.bytes)}, code ${shortSha(last.sha)}.` : '';
          eventBus.publish('adminLog', {
            guildId,
            type: 'admin_backup_command',
            adminId: moderatorId,
            context: { reward: 'Manual backup skipped — nothing changed since the last backup.' }
          });
          return interaction.editReply({
            content: `✅ Already backed up — nothing has changed since the last backup, so I didn't upload a duplicate.${detail}`,
            ephemeral: true
          });
        }

        eventBus.publish('adminLog', {
          guildId,
          type: 'admin_backup_command',
          adminId: moderatorId,
          context: { reward: `Manual backup did not upload (${result.reason}).` }
        });
        return interaction.editReply({
          content: uploadFailureText(result.reason),
          ephemeral: true
        });
      }

      if (subcommand === 'status') {
        const status = await discordBackup.getBackupStatus(client);

        let backupsLine;
        if (!status.enabled) {
          backupsLine = status.reason === 'client-not-ready'
            ? '❌ Off — the bot isn\'t fully started yet, so I can\'t check the backup channel right now.'
            : '❌ Off — there is no #vishwa-backups channel and no #admin-log to fall back to. The next hourly upload will try to create #vishwa-backups.';
        } else if (status.isFallback) {
          backupsLine = `✅ On — saving to #${status.channelName} in **${status.guildName || 'this server'}** (fallback: the dedicated #vishwa-backups channel could not be created).`;
        } else {
          backupsLine = `✅ On — saving to #${status.channelName} in **${status.guildName || 'this server'}**.`;
        }

        const last = status.lastBackup;
        const lastLine = last
          ? `${discordTs(last.time)} (${discordTs(last.time, 'R')}) — ${formatBytes(last.bytes)}, code ${shortSha(last.sha)}`
          : 'No backup yet — the first upload happens within the first hour after the bot starts.';

        const nextLine = status.nextDue
          ? `${discordTs(status.nextDue)} (${discordTs(status.nextDue, 'R')})`
          : 'The hourly backup worker isn\'t running right now — restart the bot to start it.';

        const local = status.local || {};
        let localLine;
        if (!local.newestAt) {
          localLine = 'No local backups yet — they are made every 6 hours on this server and do not survive a redeploy.';
        } else {
          localLine = `Newest: \`${local.newestName}\` — ${discordTs(local.newestAt)} (${discordTs(local.newestAt, 'R')}), ${formatBytes(local.newestBytes)} — ${local.count} file${local.count === 1 ? '' : 's'} kept (newest 20).`;
        }

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('🗄️ Database Backup Status')
          .addFields(
            { name: '💾 Discord backups', value: backupsLine },
            { name: '🕐 Last backup', value: lastLine },
            { name: '🗄️ Backups kept', value: `\`${status.keptCount} of ${discordBackup.KEEP_BACKUPS}\`` },
            { name: '⏰ Next automatic backup', value: nextLine },
            { name: '💽 Local backups (this server)', value: localLine }
          )
          .setTimestamp();

        if (status.lastAttempt && !status.lastAttempt.ok) {
          embed.addFields({
            name: '⚠️ Last upload attempt',
            value: `Failed ${discordTs(status.lastAttempt.at)} (${discordTs(status.lastAttempt.at, 'R')}): ${uploadFailureText(status.lastAttempt.reason)}`
          });
        }

        embed.setFooter({ text: 'Tip: /backup now uploads one right now. To start completely fresh, delete the backup messages in #vishwa-backups first — otherwise the next restart restores the latest one.' });

        return interaction.editReply({ embeds: [embed] });
      }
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
