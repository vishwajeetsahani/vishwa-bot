const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

// v1 clans ("guilds" in the command name): one clan per user, created for
// 1,000 coins by any member. The owner can disband; members can leave.
// No clan bank, clan wars, or role sync yet — membership + info only.
const CREATE_COST = 1000;

function newClanId() {
  return 'CLAN-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('guild')
    .setDescription('Create, join, and manage a clan (server guild).')
    .addSubcommand(sub =>
      sub.setName('create')
        .setDescription(`Create a clan (costs ${CREATE_COST} coins).`)
        .addStringOption(opt =>
          opt.setName('name')
            .setDescription('Clan name')
            .setMaxLength(32)
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt.setName('description')
            .setDescription('Short clan description')
            .setMaxLength(150)
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('list')
        .setDescription('List all clans in this server.')
    )
    .addSubcommand(sub =>
      sub.setName('info')
        .setDescription('Show a clan and its members.')
        .addStringOption(opt =>
          opt.setName('clan')
            .setDescription('Clan name or ID (default: your clan)')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('join')
        .setDescription('Join a clan.')
        .addStringOption(opt =>
          opt.setName('clan')
            .setDescription('Clan name or ID')
            .setRequired(true)
        )
    )
    .addSubcommand(sub =>
      sub.setName('leave')
        .setDescription('Leave your current clan.')
    )
    .addSubcommand(sub =>
      sub.setName('disband')
        .setDescription('Disband your clan (owner only).')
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

      const findClan = (query) => db.sqlite.prepare(`
        SELECT * FROM clans WHERE guild_id = ? AND (clan_id = ? OR LOWER(name) = LOWER(?))
      `).get(guildId, query, query);

      const myMembership = () => db.sqlite.prepare(`
        SELECT cm.*, c.name AS clan_name, c.owner_id FROM clan_members cm
        JOIN clans c ON cm.clan_id = c.clan_id
        WHERE cm.guild_id = ? AND cm.user_id = ?
      `).get(guildId, userId);

      const clanMembers = (clanId) => db.sqlite.prepare(`
        SELECT user_id, role, joined_at FROM clan_members
        WHERE guild_id = ? AND clan_id = ? ORDER BY joined_at ASC LIMIT 25
      `).all(guildId, clanId);

      if (subcommand === 'create') {
        if (myMembership()) {
          return interaction.reply({ content: '❌ You are already in a clan. Leave it first with `/guild leave`.', ephemeral: true });
        }
        const name = interaction.options.getString('name').trim();
        const description = interaction.options.getString('description') || '';
        if (findClan(name)) {
          return interaction.reply({ content: `❌ A clan named **${name}** already exists in this server.`, ephemeral: true });
        }
        const wallet = economyService.getBalance(guildId, userId);
        if (wallet < CREATE_COST) {
          return interaction.reply({ content: `❌ Creating a clan costs ${currencyService.format(guildId, CREATE_COST)} — you have ${currencyService.format(guildId, wallet)}.`, ephemeral: true });
        }
        const clanId = newClanId();
        db.sqlite.transaction(() => {
          economyService.removeCoins(guildId, userId, CREATE_COST, 'GUILD', `Created clan ${name}`);
          db.sqlite.prepare(`
            INSERT INTO clans (clan_id, guild_id, name, description, owner_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(clanId, guildId, name, description, userId, new Date().toISOString());
          db.sqlite.prepare(`
            INSERT INTO clan_members (guild_id, clan_id, user_id, role, joined_at)
            VALUES (?, ?, ?, 'owner', ?)
          `).run(guildId, clanId, userId, new Date().toISOString());
        })();
        return interaction.reply({ content: `🎉 Clan **${name}** created! (ID: \`${clanId}\`) You are its owner. Invite others with \`/guild join\` + the clan name.`, ephemeral: true });
      }

      if (subcommand === 'list') {
        const clans = db.sqlite.prepare(`
          SELECT c.*, (SELECT COUNT(*) FROM clan_members m WHERE m.clan_id = c.clan_id) AS member_count
          FROM clans c WHERE c.guild_id = ? ORDER BY member_count DESC, c.created_at ASC LIMIT 15
        `).all(guildId);
        if (clans.length === 0) {
          return interaction.reply({ content: `🏰 No clans exist yet in **${interaction.guild.name}**. Create one with \`/guild create\` (${CREATE_COST} coins).`, ephemeral: true });
        }
        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`🏰 Clans in ${interaction.guild.name}`)
          .setFooter({ text: 'Economy System • Vishwa Bot' })
          .setTimestamp();
        for (const c of clans) {
          const owner = await client.users.fetch(c.owner_id).catch(() => null);
          embed.addFields({
            name: `🏰 ${c.name} — ${c.member_count} member(s)`,
            value: `${c.description || 'No description.'}\nOwner: ${owner ? owner.tag : c.owner_id} • ID: \`${c.clan_id}\``,
            inline: false
          });
        }
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (subcommand === 'info') {
        const query = interaction.options.getString('clan');
        let clan = query ? findClan(query) : null;
        if (!clan && !query) {
          const mine = myMembership();
          if (!mine) {
            return interaction.reply({ content: '❌ You are not in a clan. Pass a clan name/ID, or join one with `/guild join`.', ephemeral: true });
          }
          clan = db.sqlite.prepare('SELECT * FROM clans WHERE clan_id = ?').get(mine.clan_id);
        }
        if (!clan) {
          return interaction.reply({ content: `❌ No clan found matching \`${query}\`.`, ephemeral: true });
        }
        const members = clanMembers(clan.clan_id);
        const memberLines = [];
        for (const m of members.slice(0, 10)) {
          const member = await client.users.fetch(m.user_id).catch(() => null);
          memberLines.push(`${m.role === 'owner' ? '👑' : '•'} ${member ? member.tag : m.user_id} (${m.role})`);
        }
        const owner = await client.users.fetch(clan.owner_id).catch(() => null);
        const embed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`🏰 ${clan.name}`)
          .setDescription(clan.description || 'No description.')
          .addFields(
            { name: '👑 Owner', value: owner ? owner.tag : clan.owner_id, inline: true },
            { name: '👥 Members', value: `${members.length}`, inline: true },
            { name: '🆔 Clan ID', value: `\`${clan.clan_id}\``, inline: true },
            { name: '📅 Created', value: `${new Date(clan.created_at).toLocaleDateString()}`, inline: true },
            { name: '👥 Member List', value: memberLines.length > 0 ? memberLines.join('\n') : 'No members.', inline: false }
          )
          .setFooter({ text: 'Economy System • Vishwa Bot' })
          .setTimestamp();
        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      if (subcommand === 'join') {
        if (myMembership()) {
          return interaction.reply({ content: '❌ You are already in a clan. Leave it first with `/guild leave`.', ephemeral: true });
        }
        const clan = findClan(interaction.options.getString('clan'));
        if (!clan) {
          return interaction.reply({ content: `❌ No clan found matching \`${interaction.options.getString('clan')}\`. See \`/guild list\`.`, ephemeral: true });
        }
        db.sqlite.prepare(`
          INSERT INTO clan_members (guild_id, clan_id, user_id, role, joined_at)
          VALUES (?, ?, ?, 'member', ?)
        `).run(guildId, clan.clan_id, userId, new Date().toISOString());
        return interaction.reply({ content: `✅ Welcome to **${clan.name}**!`, ephemeral: true });
      }

      if (subcommand === 'leave') {
        const mine = myMembership();
        if (!mine) {
          return interaction.reply({ content: '❌ You are not in a clan.', ephemeral: true });
        }
        if (mine.role === 'owner') {
          return interaction.reply({ content: '❌ You own this clan — you cannot leave it. Use `/guild disband` to delete it, or hand it over later (ownership transfer is not built yet).', ephemeral: true });
        }
        db.sqlite.prepare('DELETE FROM clan_members WHERE guild_id = ? AND clan_id = ? AND user_id = ?')
          .run(guildId, mine.clan_id, userId);
        return interaction.reply({ content: `👋 You left **${mine.clan_name}**.`, ephemeral: true });
      }

      if (subcommand === 'disband') {
        const mine = myMembership();
        if (!mine) {
          return interaction.reply({ content: '❌ You are not in a clan.', ephemeral: true });
        }
        if (mine.role !== 'owner') {
          return interaction.reply({ content: '❌ Only the clan owner can disband it.', ephemeral: true });
        }
        db.sqlite.prepare('DELETE FROM clans WHERE clan_id = ? AND guild_id = ?').run(mine.clan_id, guildId);
        return interaction.reply({ content: `💥 Clan **${mine.clan_name}** has been disbanded. All members were removed.`, ephemeral: true });
      }
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:guild');
      } else {
        console.error('[Guild Command] Error executing command:', error);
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
