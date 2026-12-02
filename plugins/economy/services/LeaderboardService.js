/**
 * LeaderboardService.js
 * -----------------------------------------------------------------------
 * Auto-leaderboard board (Vishwa Bot v5).
 *
 * Keeps ONE persistent leaderboard message in the guild's #leaderboard
 * channel, edited in place every hour (never a new message each hour).
 * Reuses the same embed as /leaderboard (utils/leaderboard.js).
 *
 * Channel resolution: guild_configs.leaderboardChannel override first,
 * otherwise the channel named 'leaderboard'. If the channel is missing,
 * or the bot lacks Send Messages / Embed Links there, it logs and skips
 * that guild — never crashes the bot.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const database = require('../../../utils/database');
const { findChannelByName } = require('../../../utils/channelLock');
const { buildLeaderboardEmbed, buildWindowLeaderboardEmbed } = require('../../../utils/leaderboard');

/** How often the board is edited. 1 hour (user said "one hours or two hours"). */
const LEADERBOARD_UPDATE_INTERVAL_MS = 60 * 60 * 1000;
/** How often the weekly/monthly due-check runs. The check itself is
 *  cheap (date math + a history scan only when a post is actually
 *  due), so hourly is plenty for a Monday-00:00 / 1st-00:00 cadence. */
const PERIOD_POST_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const HISTORY_FETCH_LIMIT = 50; // max messages scanned per period-post check
const PANEL_TYPE = 'leaderboard';
const DEFAULT_CHANNEL_NAME = 'leaderboard';
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Monday (UTC) of the week `now` is in, as YYYY-MM-DD. Used as the
 * weekly post's label — the history guard matches on it.
 * @param {Date} now
 * @returns {string}
 */
function getWeekLabel(now) {
  const d = new Date(now.getTime());
  const day = d.getUTCDay(); // 0 = Sunday
  const diffToMonday = day === 0 ? 6 : day - 1;
  d.setUTCDate(d.getUTCDate() - diffToMonday);
  return d.toISOString().slice(0, 10);
}

/**
 * Month label, e.g. 'December 2026'. Used as the monthly post's label.
 * @param {Date} now
 * @returns {string}
 */
function getMonthLabel(now) {
  return `${MONTH_NAMES[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
}

class LeaderboardService {
  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /**
   * Resolve the #leaderboard channel for a guild: override ID, else name.
   * @param {import('discord.js').Guild} guild
   * @returns {Promise<import('discord.js').TextChannel|null>}
   */
  async resolveChannel(guild) {
    const db = this.getDb();
    let overrideId = null;
    try {
      const config = db.configs.get(guild.id);
      overrideId = config ? config.leaderboardChannel : null;
    } catch (e) {
      overrideId = null;
    }

    if (overrideId) {
      const ch = guild.channels.cache.get(overrideId)
        || await guild.channels.fetch(overrideId).catch(() => null);
      if (ch) return ch;
      console.warn(`[Leaderboard] Configured leaderboard channel ${overrideId} not found in guild ${guild.id}`);
    }

    const byName = findChannelByName(guild, DEFAULT_CHANNEL_NAME);
    if (byName) return byName;
    return null;
  }

  /**
   * Update (edit or create) the board message for one guild.
   * @param {import('discord.js').Client} client
   * @param {string} guildId
   */
  async updateBoard(client, guildId) {
    const db = this.getDb();
    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;

    const channel = await this.resolveChannel(guild);
    if (!channel) {
      console.log(`[Leaderboard] No #leaderboard channel in guild ${guildId} — skipping board update.`);
      return;
    }

    // Permission check — log and skip, never crash.
    try {
      const botMember = guild.members && guild.members.me;
      if (botMember && channel.permissionsFor) {
        const perms = channel.permissionsFor(botMember);
        if (perms && (!perms.has('SendMessages') || !perms.has('EmbedLinks'))) {
          console.warn(`[Leaderboard] Missing SendMessages/EmbedLinks in #${channel.name} (guild ${guildId}) — skipping.`);
          return;
        }
      }
    } catch (e) {
      // fall through and try anyway
    }

    const embed = await buildLeaderboardEmbed(client, db, guildId, guild.name);

    // v6.4: board follows the configured channel — if the stored board
    // lives in a different channel, delete the stale board there so the
    // server never ends up with two leaderboard boards.
    const staleRecord = db.persistentPanels.get(guildId, PANEL_TYPE);
    if (staleRecord && staleRecord.messageId && staleRecord.channelId && staleRecord.channelId !== channel.id) {
      try {
        const oldChannel = guild.channels.cache.get(staleRecord.channelId)
          || await guild.channels.fetch(staleRecord.channelId).catch(() => null)
          || client.channels.cache.get(staleRecord.channelId)
          || await client.channels.fetch(staleRecord.channelId).catch(() => null);
        const oldMsg = oldChannel && oldChannel.messages
          ? await oldChannel.messages.fetch(staleRecord.messageId).catch(() => null) : null;
        if (oldMsg) await oldMsg.delete().catch(() => null);
      } catch (e) { /* best effort — stale board stays, new one still posts */ }
    }

    const panelRecord = db.persistentPanels.get(guildId, PANEL_TYPE);
    let message = null;
    if (panelRecord && panelRecord.messageId) {
      message = await channel.messages.fetch(panelRecord.messageId).catch(() => null);
    }

    // v6.4: the stored message ID is lost when the live DB is wiped on
    // redeploy — without this the board would post a DUPLICATE message
    // on every boot (same defect class as the stat channels, fixed the
    // same way). Adopt the board the bot already posted (pinned first,
    // then recent messages, matched by bot author + embed title) and
    // edit it in place instead of posting a new one.
    if (!message) {
      const { adoptPinnedBoard } = require('../../../utils/panelAdopt');
      message = await adoptPinnedBoard(channel, client, 'Leaderboard');
      if (message) {
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, message.id, '🟢 Active');
        console.log(`[Leaderboard] Adopted existing board message ${message.id} in guild ${guildId}`);
      }
    }

    // v6.17: delete any duplicate board messages in this channel
    // (the live server had TWO identical boards). Keeps the board we
    // just resolved/adopted; only bot-authored messages with the exact
    // board title are ever deleted — weekly/monthly posts have
    // different titles and are never touched.
    try {
      const { deleteDuplicateBoards } = require('../../../utils/panelAdopt');
      const boardTitle = `🏆 Leaderboard — ${guild.name || 'Server'}`;
      const cleanup = await deleteDuplicateBoards(channel, client, boardTitle, message ? message.id : null);
      if (!message && cleanup.kept) {
        message = cleanup.kept;
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, message.id, '🟢 Active');
      }
    } catch (e) {
      console.warn(`[Leaderboard] Duplicate-board cleanup failed for guild ${guildId}:`, e.message);
    }

    try {
      if (message) {
        await message.edit({ embeds: [embed] });
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, message.id, '🟢 Active');
      } else {
        const newMsg = await channel.send({ embeds: [embed] });
        db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, newMsg.id, '🟢 Active');
      }
    } catch (err) {
      console.error(`[Leaderboard] Failed to send/edit board in guild ${guildId}:`, err.message);
      db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, null, '🔴 Missing');
    }
  }

  /**
   * v6.19: repost the board FRESH — post a brand-new board message,
   * store its ID, pin it, then delete the previous board message(s).
   * Post-first ordering is deliberate: if the send fails, the old
   * board stays in place and nothing is lost (the repost simply
   * retries on the next sweep); deleting first would risk leaving
   * the channel board-less. The hourly edit-in-place refresh keeps
   * working on the new message because the stored ID is updated.
   * Weekly/monthly posts are never touched — they have different
   * titles and deleteDuplicateBoards only matches the exact board
   * title. Returns the new message, or null when it could not post.
   * @param {import('discord.js').Client} client
   * @param {string} guildId
   * @returns {Promise<import('discord.js').Message|null>}
   */
  async repostBoard(client, guildId) {
    const db = this.getDb();
    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return null;

    const channel = await this.resolveChannel(guild);
    if (!channel) {
      console.log(`[Leaderboard] No #leaderboard channel in guild ${guildId} — skipping board repost.`);
      return null;
    }

    try {
      const botMember = guild.members && guild.members.me;
      if (botMember && channel.permissionsFor) {
        const perms = channel.permissionsFor(botMember);
        if (perms && (!perms.has('SendMessages') || !perms.has('EmbedLinks'))) {
          console.warn(`[Leaderboard] Missing SendMessages/EmbedLinks in #${channel.name} (guild ${guildId}) — skipping board repost.`);
          return null;
        }
      }
    } catch (e) { /* fall through and try anyway */ }

    const embed = await buildLeaderboardEmbed(client, db, guildId, guild.name);
    let newMsg = null;
    try {
      newMsg = await channel.send({ embeds: [embed] });
    } catch (err) {
      console.error(`[Leaderboard] Failed to post fresh board in guild ${guildId}:`, err.message);
      return null;
    }
    db.persistentPanels.set(guildId, PANEL_TYPE, channel.id, newMsg.id, '🟢 Active');
    try { await newMsg.pin().catch(() => null); } catch (e) { /* pin is best effort */ }

    try {
      const { deleteDuplicateBoards } = require('../../../utils/panelAdopt');
      const boardTitle = `🏆 Leaderboard — ${guild.name || 'Server'}`;
      await deleteDuplicateBoards(channel, client, boardTitle, newMsg.id);
    } catch (e) {
      console.warn(`[Leaderboard] Post-repost duplicate cleanup failed for guild ${guildId}:`, e.message);
    }
    console.log(`[Leaderboard] Reposted fresh board ${newMsg.id} in guild ${guildId}.`);
    return newMsg;
  }

  /**
   * v6.17: has this period's leaderboard already been posted in the
   * channel? Scans the last HISTORY_FETCH_LIMIT messages for a
   * bot-authored embed whose title contains the period label
   * ("Week of 2026-12-07" / "December 2026"). Same safety-net class
   * as the YouTube notifier: the DB is wiped on every redeploy, so
   * #leaderboard itself is the source of truth — a wiped DB can never
   * cause the same week/month to be posted twice.
   * Returns true = already posted (skip), false = safe to post,
   * null = history unreadable (caller must skip this tick, never post
   * blind — a leaderboard post is never urgent).
   * @param {import('discord.js').TextChannel} channel
   * @param {string} label period label, e.g. 'Week of 2026-12-07'
   * @returns {Promise<boolean|null>}
   */
  async periodAlreadyPosted(channel, label) {
    const client = this.getClient();
    const botId = client && client.user ? client.user.id : null;
    try {
      if (!channel || !channel.messages || typeof channel.messages.fetch !== 'function') return null;
      const fetched = await channel.messages.fetch({ limit: HISTORY_FETCH_LIMIT });
      const values = fetched && typeof fetched.values === 'function' ? [...fetched.values()] : (Array.isArray(fetched) ? fetched : []);
      for (const msg of values) {
        if (!msg) continue;
        if (botId && msg.author && msg.author.id !== botId) continue;
        const emb = msg.embeds && msg.embeds[0];
        if (emb && emb.title && String(emb.title).includes(label)) return true;
      }
      return false;
    } catch (err) {
      console.warn(`[Leaderboard] Period history check failed in "#${channel && channel.name}":`, err.message);
      return null;
    }
  }

  /**
   * v6.17: post the weekly (Monday) and/or monthly (1st) leaderboard
   * when due. `now` is injectable for tests. Weekly posts on Monday
   * (UTC), monthly on the 1st (UTC); the hourly worker means the post
   * lands on the first tick after 00:00 UTC. Each post is a NEW
   * message (never an edit of the hourly board) and only goes to
   * guilds where the #leaderboard channel exists.
   * @param {import('discord.js').Client} client
   * @param {Date} [now=new Date()]
   * @returns {Promise<{weekly:number, monthly:number, skipped:number}>}
   */
  async maybePostPeriodBoards(client, now = new Date()) {
    const db = this.getDb();
    const result = { weekly: 0, monthly: 0, skipped: 0 };
    const weeklyDue = now.getUTCDay() === 1;
    const monthlyDue = now.getUTCDate() === 1;
    if (!weeklyDue && !monthlyDue) return result;

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const channel = await this.resolveChannel(guild);
        if (!channel) continue;
        const kinds = [];
        if (weeklyDue) kinds.push(['weekly', `Week of ${getWeekLabel(now)}`]);
        if (monthlyDue) kinds.push(['monthly', getMonthLabel(now)]);
        for (const [kind, label] of kinds) {
          const already = await this.periodAlreadyPosted(channel, label);
          if (already === true) {
            result.skipped += 1;
            console.log(`[Leaderboard] ${kind} board for "${label}" already posted in guild ${guildId} — skipping.`);
            continue;
          }
          if (already === null) {
            result.skipped += 1;
            console.log(`[Leaderboard] ${kind} board for "${label}" in guild ${guildId} — history unreadable, skipping this tick.`);
            continue;
          }
          const embed = await buildWindowLeaderboardEmbed(client, db, guildId, guild.name, kind, label);
          await channel.send({ embeds: [embed] });
          result[kind] += 1;
          console.log(`[Leaderboard] Posted ${kind} board ("${label}") in guild ${guildId}.`);
        }
      } catch (err) {
        console.error(`[Leaderboard] Period board failed for guild ${guildId}:`, err.message);
      }
    }
    return result;
  }

  /** Update the board for every guild the bot is in. */
  async updateAllBoards(client) {
    if (!client || !client.guilds) return;
    for (const [guildId] of client.guilds.cache) {
      try {
        await this.updateBoard(client, guildId);
      } catch (err) {
        console.error(`[Leaderboard] Board update failed for guild ${guildId}:`, err.message);
      }
    }
  }

  /**
   * Start the hourly worker. Runs once immediately on startup, then
   * every LEADERBOARD_UPDATE_INTERVAL_MS.
   */
  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) return;

    // Immediate first update so the board exists right after startup.
    this.updateAllBoards(client).catch((err) => {
      console.error('[Leaderboard] Initial board update failed:', err.message);
    });

    scheduler.schedule('leaderboard-board-worker', LEADERBOARD_UPDATE_INTERVAL_MS, async () => {
      await this.updateAllBoards(client).catch((err) => {
        console.error('[Leaderboard] Scheduled board update failed:', err.message);
      });
    }, false);

    // v6.17: weekly (Monday 00:00 UTC) + monthly (1st 00:00 UTC)
    // leaderboard posts. Runs an immediate due-check on startup (the
    // history guard makes a restart safe), then every hour.
    this.maybePostPeriodBoards(client).catch((err) => {
      console.error('[Leaderboard] Initial period-board check failed:', err.message);
    });
    scheduler.schedule('leaderboard-period-post-worker', PERIOD_POST_CHECK_INTERVAL_MS, async () => {
      await this.maybePostPeriodBoards(client).catch((err) => {
        console.error('[Leaderboard] Scheduled period-board check failed:', err.message);
      });
    }, false);
  }
}

module.exports = new LeaderboardService();
module.exports.LEADERBOARD_UPDATE_INTERVAL_MS = LEADERBOARD_UPDATE_INTERVAL_MS;
module.exports.PERIOD_POST_CHECK_INTERVAL_MS = PERIOD_POST_CHECK_INTERVAL_MS;
module.exports.getWeekLabel = getWeekLabel;
module.exports.getMonthLabel = getMonthLabel;
