/**
 * leaderboard.js
 * -----------------------------------------------------------------------
 * Shared leaderboard logic (Vishwa Bot v5).
 * Used by both the /leaderboard command and the auto-leaderboard board
 * service, so the command reply and the hourly board always agree.
 * -----------------------------------------------------------------------
 */

const { EmbedBuilder } = require('discord.js');
const currencyService = require('./currencyService');

/**
 * Fetch the top-10 rows for coins (wallet + bank) and XP.
 * @param {object} db database module (db.sqlite)
 * @param {string} guildId
 * @returns {{ topCoins: Array, topXp: Array }}
 */
function getLeaderboardData(db, guildId) {
  const topCoins = db.sqlite.prepare(`
    SELECT user_id, coins, bank, (coins + bank) AS total
    FROM economy WHERE guild_id = ? ORDER BY total DESC LIMIT 10
  `).all(guildId);

  const topXp = db.sqlite.prepare(`
    SELECT user_id, xp, level FROM levels
    WHERE guild_id = ? ORDER BY xp DESC LIMIT 10
  `).all(guildId);

  return { topCoins, topXp };
}

/**
 * Format one board section. Users who left the server show by ID.
 * @param {import('discord.js').Client} client
 * @param {Array} rows
 * @param {Function} valueFn row -> display string
 * @returns {Promise<string>}
 */
async function formatRows(client, rows, valueFn) {
  if (!rows || rows.length === 0) return 'Nobody on the board yet.';
  const lines = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let name = row.user_id;
    try {
      const member = client && client.users ? await client.users.fetch(row.user_id).catch(() => null) : null;
      if (member) name = member.tag;
    } catch (e) {
      // keep the raw user ID
    }
    const medal = ['🥇', '🥈', '🥉'][i] || `#${i + 1}`;
    lines.push(`${medal} **${name}** — ${valueFn(row)}`);
  }
  return lines.join('\n');
}

/**
 * Build the leaderboard embed for a guild.
 * @param {import('discord.js').Client} client
 * @param {object} db database module
 * @param {string} guildId
 * @param {string} guildName
 * @returns {Promise<EmbedBuilder>}
 */
async function buildLeaderboardEmbed(client, db, guildId, guildName) {
  const { topCoins, topXp } = getLeaderboardData(db, guildId);
  return new EmbedBuilder()
    .setColor(0xFFD700)
    .setTitle(`🏆 Leaderboard — ${guildName || 'Server'}`)
    .addFields(
      {
        name: '💰 Richest (wallet + bank)',
        value: await formatRows(client, topCoins, (r) => currencyService.format(guildId, r.total)),
        inline: false
      },
      {
        name: '⭐ Most XP',
        value: await formatRows(client, topXp, (r) => `Level ${r.level} — ${r.xp.toLocaleString()} XP`),
        inline: false
      }
    )
    .setFooter({ text: 'Economy System • Vishwa Bot • Updates every hour' })
    .setTimestamp();
}

module.exports = { getLeaderboardData, formatRows, buildLeaderboardEmbed };
