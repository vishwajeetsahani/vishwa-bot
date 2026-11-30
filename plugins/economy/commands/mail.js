const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');

function newMailId() {
  return 'MAIL-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('mail')
    .setDescription('Send and read mail between server members.')
    .addSubcommand(sub =>
      sub.setName('send')
        .setDescription('Send mail to another member.')
        .addUserOption(opt =>
          opt.setName('user')
            .setDescription('Who to send mail to')
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('subject')
            .setDescription('Mail subject')
            .setMaxLength(100)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('message')
            .setDescription('Mail body')
            .setMaxLength(500)
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('inbox')
        .setDescription('List your received mail (newest first).')
    )
    .addSubcommand(sub =>
      sub.setName('read')
        .setDescription('Read one mail and mark it as read.')
        .addStringOption(opt =>
          opt.setName('mail_id')
            .setDescription('The mail ID from /mail inbox')
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('delete')
        .setDescription('Delete one of your received mails.')
        .addStringOption(opt =>
          opt.setName('mail_id')
            .setDescription('The mail ID from /mail inbox')
            .setRequired(true)
        )
    ),

  async execute(interaction, client) {
    try {
      const subcommand = interaction.options.getSubcommand();
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;

      if (subcommand === 'send') {
        const recipient = interaction.options.getUser('user');
        const subject = interaction.options.getString('subject');
        const body = interaction.options.getString('message');

        if (recipient.id === userId) {
          return interaction.reply({ content: '❌ You cannot send mail to yourself.', ephemeral: true });
        }
        if (recipient.bot) {
          return interaction.reply({ content: '❌ You cannot send mail to a bot.', ephemeral: true });
        }

        // Ensure both users exist so the FK on user_mail is satisfied.
        db.users.get(guildId, userId);
        db.users.get(guildId, recipient.id);

        const mailId = newMailId();
        db.sqlite.prepare(`
          INSERT INTO user_mail (mail_id, guild_id, sender_id, recipient_id, subject, body, is_read, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 0, ?)
        `).run(mailId, guildId, userId, recipient.id, subject, body, new Date().toISOString());

        return interaction.reply({ content: `✉️ Mail sent to ${recipient} — subject **${subject}** (ID: \`${mailId}\`).`, ephemeral: true });
      }

      if (subcommand === 'inbox') {
        const rows = db.sqlite.prepare(`
          SELECT mail_id, sender_id, subject, is_read, created_at
          FROM user_mail WHERE guild_id = ? AND recipient_id = ?
          ORDER BY created_at DESC LIMIT 10
        `).all(guildId, userId);

        const unread = db.sqlite.prepare(
          'SELECT COUNT(*) AS cnt FROM user_mail WHERE guild_id = ? AND recipient_id = ? AND is_read = 0'
        ).get(guildId, userId);

        if (rows.length === 0) {
          return interaction.reply({ content: '📭 Your inbox is empty. No mail yet!', ephemeral: true });
        }

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle('📬 Inbox')
          .setDescription(`You have **${unread ? unread.cnt : 0} unread** mail(s). Read one with \`/mail read <mail_id>\`.`)
          .setFooter({ text: 'Economy System • Vishwa Bot' })
          .setTimestamp();

        for (const row of rows) {
          const sender = await client.users.fetch(row.sender_id).catch(() => null);
          const senderName = sender ? sender.tag : row.sender_id;
          embed.addFields({
            name: `${row.is_read ? '📨' : '✉️'} ${row.subject}`,
            value: `From: **${senderName}** • ${new Date(row.created_at).toLocaleString()}\nID: \`${row.mail_id}\``,
            inline: false
          });
        }

        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (subcommand === 'read' || subcommand === 'delete') {
        const mailId = interaction.options.getString('mail_id');
        const row = db.sqlite.prepare(
          'SELECT * FROM user_mail WHERE mail_id = ? AND guild_id = ? AND recipient_id = ?'
        ).get(mailId, guildId, userId);

        if (!row) {
          return interaction.reply({ content: `❌ No mail with ID \`${mailId}\` in your inbox.`, ephemeral: true });
        }

        if (subcommand === 'delete') {
          db.sqlite.prepare('DELETE FROM user_mail WHERE mail_id = ?').run(mailId);
          return interaction.reply({ content: `🗑️ Deleted mail **${row.subject}** (\`${mailId}\`).`, ephemeral: true });
        }

        db.sqlite.prepare('UPDATE user_mail SET is_read = 1 WHERE mail_id = ?').run(mailId);
        const sender = await client.users.fetch(row.sender_id).catch(() => null);
        const senderName = sender ? sender.tag : row.sender_id;

        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`✉️ ${row.subject}`)
          .setDescription(row.body)
          .addFields(
            { name: 'From', value: `${senderName}`, inline: true },
            { name: 'Received', value: `${new Date(row.created_at).toLocaleString()}`, inline: true },
            { name: 'Mail ID', value: `\`${row.mail_id}\``, inline: true }
          )
          .setFooter({ text: 'Economy System • Vishwa Bot' })
          .setTimestamp();

        return interaction.reply({ embeds: [embed], ephemeral: true });
      }
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:mail');
      } else {
        console.error('[Mail Command] Error executing command:', error);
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
