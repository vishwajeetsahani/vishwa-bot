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
 * v6.17: top XP earners inside a rolling window, from the per-day
 * table (xp_user_daily is written on every rewarded message, every
 * voice minute, and — since v6.17 — every quest/admin/pet XP award
 * via EconomyService.awardXp). `days` counts back from today (UTC);
 * dates are stored as YYYY-MM-DD, so SQLite date('now') matches.
 * @param {object} db database module (db.sqlite)
 * @param {string} guildId
 * @param {number} days window length (7 = weekly, 30 = monthly)
 * @returns {Array<{user_id:string, xp:number}>}
 */
function getWindowTopXp(db, guildId, days) {
  const n = Math.max(1, Math.floor(days) || 7);
  return db.sqlite.prepare(`
    SELECT user_id, SUM(xp_earned) AS xp
    FROM xp_user_daily
    WHERE guild_id = ? AND date >= date('now', ?)
    GROUP BY user_id ORDER BY xp DESC LIMIT 10
  `).all(guildId, `-${n} days`);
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

/**
 * v6.17: build the weekly / monthly leaderboard post embed. Unlike
 * the hourly board (all-time, edited in place) this is a NEW message
 * each week/month. The title carries the period label ("Week of
 * 2026-12-07" / "December 2026") — the history anti-duplicate guard
 * in LeaderboardService matches on that label, so a redeploy wipe
 * can never re-post the same week/month.
 * @param {import('discord.js').Client} client
 * @param {object} db database module
 * @param {string} guildId
 * @param {string} guildName
 * @param {'weekly'|'monthly'} kind
 * @param {string} label period label, e.g. '2026-12-07' or 'December 2026'
 * @returns {Promise<EmbedBuilder>}
 */
async function buildWindowLeaderboardEmbed(client, db, guildId, guildName, kind, label) {
  const days = kind === 'weekly' ? 7 : 30;
  const rows = getWindowTopXp(db, guildId, days);
  const periodText = kind === 'weekly'
    ? `Top XP earners this week (Week of ${label})`
    : `Top XP earners this month (${label})`;
  return new EmbedBuilder()
    .setColor(0xFFD700)
    .setTitle(kind === 'weekly'
      ? `🏆 Weekly Leaderboard — Week of ${label}`
      : `🏆 Monthly Leaderboard — ${label}`)
    .setDescription(`${periodText} in **${guildName || 'Server'}**! 🎉\nKeep grinding — the board resets every ${kind === 'weekly' ? 'Monday' : 'month'}.`)
    .addFields({
      name: '⭐ Most XP',
      value: await formatRows(client, rows, (r) => `${(r.xp || 0).toLocaleString()} XP`),
      inline: false
    })
    .setFooter({ text: `Vyntrix Plays MLBB • ${kind === 'weekly' ? 'Weekly' : 'Monthly'} Leaderboard • Vishwa Bot` })
    .setTimestamp();
}

module.exports = { getLeaderboardData, getWindowTopXp, formatRows, buildLeaderboardEmbed, buildWindowLeaderboardEmbed };
