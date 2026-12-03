/**
 * ReminderService.js
 * -----------------------------------------------------------------------
 * Daily + quest reminders (Vishwa Bot v6.17).
 *
 * One scheduler job (every 30 minutes) that posts, at most once per
 * configured interval (default 2 hours, per-guild toggle in
 * guild_configs.daily_reminder_enabled / daily_reminder_interval_minutes):
 *   - in #daily:  "🎁 Daily rewards are ready — use /daily to claim
 *     yours! Streaks grow if you claim every day."
 *   - in #quest:  a nudge when at least one member has completed-but-
 *     unclaimed quests ("… unclaimed quest rewards — check the Quest
 *     Board and hit Claim!").
 *
 * Both messages are PLAIN (no pings, no @role, no DMs). The
 * anti-duplicate guard is the channel's own history — the newest
 * matching reminder must be older than the interval, otherwise this
 * tick is skipped. A DB wipe on redeploy therefore can never cause a
 * burst of reminders, and a history-fetch failure skips the tick
 * (a reminder is never urgent enough to post blind).
 *
 * v6.29 — same delete-previous treatment for the QUEST NUDGE: it
 * was posting a fresh identical nudge every 2h with no cleanup, so
 * #quest piled up 9 identical nudges in 18h (3 Dec 2026) while the
 * same member's quest sat unclaimed. The nudge now deletes the
 * previous one first (stored ID + 50-message sweep), so at most one
 * nudge is ever visible — same as the daily reminder. Schedule and
 * text unchanged.
 * -----------------------------------------------------------------------
 */

const container = require('../../../utils/container');
const database = require('../../../utils/database');
const { findChannelByName } = require('../../../utils/channelLock');

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // sweep every 30 minutes
const HISTORY_FETCH_LIMIT = 50; // max messages scanned per channel per check
const STALE_SWEEP_LIMIT = 50; // v6.28: messages swept for stray reminders on EVERY run
const DEFAULT_INTERVAL_MINUTES = 120;
const MIN_INTERVAL_MINUTES = 30;
const MAX_INTERVAL_MINUTES = 1440;

const DAILY_REMINDER_TEXT = '🎁 Daily rewards are ready — use /daily to claim yours! Streaks grow if you claim every day.';
const DAILY_REMINDER_MARKER = 'Daily rewards are ready';
const QUEST_NUDGE_MARKER = 'unclaimed quest rewards';

class ReminderService {
  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /**
   * Resolve #daily for a guild: configured override first, else the
   * channel named 'daily' (normalised, so a stylised name matches).
   */
  async resolveDailyChannel(guild) {
    const db = this.getDb();
    let overrideId = null;
    try {
      const config = db.configs.get(guild.id);
      overrideId = config ? config.dailyChannel : null;
    } catch (e) { overrideId = null; }
    if (overrideId) {
      const ch = guild.channels.cache.get(overrideId)
        || await guild.channels.fetch(overrideId).catch(() => null);
      if (ch) return ch;
    }
    return findChannelByName(guild, 'daily');
  }

  /**
   * Resolve #quest for a guild: configured override first, else the
   * quest settings channel, else the channel named 'quest'.
   */
  async resolveQuestChannel(guild) {
    const db = this.getDb();
    const conf = db.configs.get(guild.id);
    let channelId = (conf && conf.questChannel) || null;
    if (!channelId) {
      try {
        const settings = db.questSettings.get(guild.id);
        channelId = settings ? settings.questChannelId : null;
      } catch (e) { channelId = null; }
    }
    if (channelId) {
      const ch = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
      if (ch) return ch;
    }
    return findChannelByName(guild, 'quest');
  }

  /**
   * Newest timestamp (ms) of a bot-authored message in the channel
   * containing `marker` (content or first-embed title/description).
   * Returns -1 when no such message is found in the last
   * HISTORY_FETCH_LIMIT messages, null when the history could not be
   * read at all (caller must skip the tick, never post blind).
   * @param {import('discord.js').TextChannel} channel
   * @param {string} marker
   * @returns {Promise<number|null>}
   */
  async newestMarkerTimestamp(channel, marker) {
    const client = this.getClient();
    const botId = client && client.user ? client.user.id : null;
    try {
      if (!channel || !channel.messages || typeof channel.messages.fetch !== 'function') return null;
      const fetched = await channel.messages.fetch({ limit: HISTORY_FETCH_LIMIT });
      const values = fetched && typeof fetched.values === 'function' ? [...fetched.values()] : (Array.isArray(fetched) ? fetched : []);
      let newest = -1;
      for (const msg of values) {
        if (!msg) continue;
        if (botId && msg.author && msg.author.id !== botId) continue;
        const parts = [];
        if (typeof msg.content === 'string') parts.push(msg.content);
        const emb = msg.embeds && msg.embeds[0];
        if (emb) {
          if (emb.title) parts.push(emb.title);
          if (emb.description) parts.push(emb.description);
        }
        if (parts.some((p) => typeof p === 'string' && p.includes(marker))) {
          const ts = msg.createdTimestamp || 0;
          if (ts > newest) newest = ts;
        }
      }
      return newest;
    } catch (err) {
      console.warn(`[Reminder] History check failed in "#${channel && channel.name}":`, err.message);
      return null;
    }
  }

  /** Does the bot have permission to send in this channel? */
  canSend(guild, channel) {
    try {
      const botMember = guild && guild.members ? guild.members.me : null;
      if (botMember && channel.permissionsFor) {
        const perms = channel.permissionsFor(botMember);
        if (perms && !perms.has('SendMessages')) return false;
      }
    } catch (e) { /* fall through and try anyway */ }
    return true;
  }

  /**
   * v6.26 + v6.28: delete the previous daily reminder so at most one is
   * ever visible. v6.29: generalised — the same delete-previous is now
   * used for the quest nudge too (pass QUEST_NUDGE_MARKER), which was
   * piling up a fresh identical nudge every 2h in #quest. Two steps,
   * in order, on EVERY run:
   *   1. Stored ID (guild_configs.daily_reminder_message_id for the
   *      daily reminder, quest_nudge_message_id for the nudge): fetch
   *      that one message and delete it. A missing message (already
   *      deleted) or a permission error is ignored — the run goes on.
   *   2. Sweep (v6.28): scan the last STALE_SWEEP_LIMIT messages and
   *      delete any OTHER of the bot's own messages matching the
   *      marker text. v6.26 only scanned 10 messages and only when
   *      no ID was stored, which stranded older reminders (verified
   *      live 2 Dec 2026: the 6:56 PM run deleted the 4 recent ones
   *      but left 4 from earlier in the day). The sweep now runs every
   *      time, so strays are caught on the next run after the push.
   *      A stored message whose first delete failed is simply retried
   *      here; one already deleted is gone from history, so it is
   *      never double-counted.
   * Never deletes anything else: user messages are skipped (author
   * check) and the boards have no matching content, so they are
   * never candidates. Returns how many messages were deleted.
   * @param {import('discord.js').TextChannel} channel
   * @param {string|null} storedId
   * @param {string} marker — message text to match (default: daily reminder)
   * @returns {Promise<number>}
   */
  async deletePreviousReminder(channel, storedId, marker = DAILY_REMINDER_MARKER) {
    if (!channel || !channel.messages || typeof channel.messages.fetch !== 'function') return 0;
    const client = this.getClient();
    const botId = client && client.user ? client.user.id : null;
    let deleted = 0;

    // 1. Fast path: delete the stored previous reminder.
    if (storedId) {
      try {
        const prev = await channel.messages.fetch(storedId).catch(() => null);
        if (prev) {
          await prev.delete().catch(() => null);
          deleted += 1;
        }
      } catch (e) { /* already gone / no permission — ignore, the sweep below retries it */ }
    }

    // 2. Sweep (v6.28): every run, look back 50 messages for any other
    // of the bot's own messages matching the marker and delete them.
    try {
      const fetched = await channel.messages.fetch({ limit: STALE_SWEEP_LIMIT });
      const values = fetched && typeof fetched.values === 'function' ? [...fetched.values()] : (Array.isArray(fetched) ? fetched : []);
      for (const msg of values) {
        if (!msg) continue;
        if (botId && msg.author && msg.author.id !== botId) continue;
        if (typeof msg.content !== 'string' || !msg.content.includes(marker)) continue;
        try {
          await msg.delete();
          deleted += 1;
        } catch (e) { /* one stubborn message must not stop the rest */ }
      }
    } catch (err) {
      console.warn(`[Reminder] Stale-reminder sweep failed in "#${channel && channel.name}":`, err.message);
    }
    return deleted;
  }

  /**
   * One sweep over all guilds: daily reminder + quest nudge, each at
   * most once per the guild's configured interval.
   * @param {import('discord.js').Client} client
   */
  async runReminders(client) {
    if (!client || !client.guilds) return;
    const db = this.getDb();
    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const config = db.configs.get(guildId);
        if (!config || config.dailyReminderEnabled === false) continue;
        const intervalMinutes = Math.max(
          MIN_INTERVAL_MINUTES,
          Math.min(MAX_INTERVAL_MINUTES, parseInt(config.dailyReminderIntervalMinutes) || DEFAULT_INTERVAL_MINUTES)
        );
        const intervalMs = intervalMinutes * 60 * 1000;
        const now = Date.now();

        // 1. Daily reminder in #daily.
        try {
          const dailyChannel = await this.resolveDailyChannel(guild);
          if (dailyChannel && this.canSend(guild, dailyChannel)) {
            const lastTs = await this.newestMarkerTimestamp(dailyChannel, DAILY_REMINDER_MARKER);
            if (lastTs === null) {
              console.log(`[Reminder] #daily history unreadable in guild ${guildId} — skipping this tick.`);
            } else if (lastTs === -1 || now - lastTs >= intervalMs) {
              // v6.26 + v6.28: delete the previous reminder FIRST (stored
              // ID, then a 50-message sweep for strays) so at most one
              // is ever visible, then post and store the new ID.
              const storedId = config ? config.dailyReminderMessageId : null;
              const cleaned = await this.deletePreviousReminder(dailyChannel, storedId);
              if (cleaned > 0) console.log(`[Reminder] Deleted ${cleaned} previous daily reminder(s) in guild ${guildId}.`);
              const sent = await dailyChannel.send({ content: DAILY_REMINDER_TEXT });
              try {
                if (sent && sent.id) db.configs.update(guildId, { dailyReminderMessageId: sent.id });
              } catch (e) { /* storing the ID is best-effort; next run self-heals via the scan */ }
              console.log(`[Reminder] Posted daily reminder in guild ${guildId}.`);
            }
          }
        } catch (err) {
          console.error(`[Reminder] Daily reminder failed for guild ${guildId}:`, err.message);
        }

        // 2. Quest nudge in #quest — only when someone actually has
        // completed-but-unclaimed quests (db.userQuests query added
        // v6.17; no ready-made query existed before).
        try {
          let unclaimedMembers = [];
          try {
            unclaimedMembers = db.userQuests.getUnclaimedCompleted(guildId) || [];
          } catch (err) {
            console.warn(`[Reminder] Unclaimed-quest query failed for guild ${guildId}:`, err.message);
          }
          if (unclaimedMembers.length > 0) {
            const questChannel = await this.resolveQuestChannel(guild);
            if (questChannel && this.canSend(guild, questChannel)) {
              const lastTs = await this.newestMarkerTimestamp(questChannel, QUEST_NUDGE_MARKER);
              if (lastTs === null) {
                console.log(`[Reminder] #quest history unreadable in guild ${guildId} — skipping this tick.`);
              } else if (lastTs === -1 || now - lastTs >= intervalMs) {
                // v6.29: delete the previous nudge FIRST (stored ID,
                // then a 50-message sweep for strays) so at most one
                // nudge is ever visible, then post and store the new ID.
                const storedNudgeId = config ? config.questNudgeMessageId : null;
                const cleaned = await this.deletePreviousReminder(questChannel, storedNudgeId, QUEST_NUDGE_MARKER);
                if (cleaned > 0) console.log(`[Reminder] Deleted ${cleaned} previous quest nudge(s) in guild ${guildId}.`);
                const n = unclaimedMembers.length;
                const text = `🎁 ${n} member${n === 1 ? '' : 's'} ${n === 1 ? 'has' : 'have'} unclaimed quest rewards — check the Quest Board and hit Claim!`;
                const sent = await questChannel.send({ content: text });
                try {
                  if (sent && sent.id) db.configs.update(guildId, { questNudgeMessageId: sent.id });
                } catch (e) { /* storing the ID is best-effort; next run self-heals via the scan */ }
                console.log(`[Reminder] Posted quest nudge in guild ${guildId} (${n} member(s) with unclaimed rewards).`);
              }
            }
          }
        } catch (err) {
          console.error(`[Reminder] Quest nudge failed for guild ${guildId}:`, err.message);
        }
      } catch (err) {
        console.error(`[Reminder] Reminder sweep failed for guild ${guildId}:`, err.message);
      }
    }
  }

  /**
   * Start the reminder worker. Runs once immediately on startup (the
   * history guard makes a restart safe — no burst after a redeploy),
   * then every CHECK_INTERVAL_MS.
   */
  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) return;

    this.runReminders(client).catch((err) => {
      console.error('[Reminder] Initial reminder sweep failed:', err.message);
    });

    scheduler.schedule('reminder-worker', CHECK_INTERVAL_MS, async () => {
      await this.runReminders(client).catch((err) => {
        console.error('[Reminder] Scheduled reminder sweep failed:', err.message);
      });
    }, false);
  }
}

module.exports = new ReminderService();
module.exports.DAILY_REMINDER_TEXT = DAILY_REMINDER_TEXT;
module.exports.DAILY_REMINDER_MARKER = DAILY_REMINDER_MARKER;
module.exports.QUEST_NUDGE_MARKER = QUEST_NUDGE_MARKER;
module.exports.CHECK_INTERVAL_MS = CHECK_INTERVAL_MS;
module.exports.DEFAULT_INTERVAL_MINUTES = DEFAULT_INTERVAL_MINUTES;
