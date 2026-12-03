/**
 * verifyPanelCounter.js
 * -----------------------------------------------------------------------
 * v6.30 — "the verify panel should resend after five or ten messages
 * when it gets long" (user, 3 Dec 2026). #verify is a chat channel
 * (open by the user's choice, with the 10-minute mute trap), so the
 * "✅ Verify Me" panel gets buried under chat and new joiners cannot
 * find the button. This handler counts messages in #verify and
 * re-posts the panel fresh at the bottom after 5 of them — the same
 * threshold as the economy boards, and the same persistent counter
 * (board_message_counts, v6.29) so a restart does not reset it.
 *
 * What counts: every message in #verify except the panel itself and
 * system/pin notices. Unlike the economy board counter (bot activity
 * only), user chats count here — they are what buries the panel.
 * The mute trap deletes a chatter's message after it arrives, but
 * it still counted: the panel re-posting a little eagerly is
 * harmless, and #verify traffic is tiny anyway (1 chat message
 * since Dec 1, 2026).
 *
 * Auto-loaded by the plugin manager from plugins/setup/events/
 * like guildMemberAdd.js. Never touches user messages, the mute
 * trap, automod or XP — it only counts and, at 5, re-posts the
 * panel via verificationService.repostVerifyPanel.
 *
 * v6.35 (3 Dec 2026) — the cascade fix. The bot posted the panel
 * FOUR times at 5:30 PM on 3 Dec 2026 (user: "in verify many
 * message the bot sending"). Root cause, found in code (not
 * guessed): this counter had no in-flight guard, unlike the economy
 * board counter (BoardRepostService._repostingChannels). When the
 * count hit 5, repostVerifyPanel (an async send + pin + delete +
 * DB update, ~1s of Discord API calls) had not returned — and the
 * count had not been reset — when the next #verify messages arrived
 * (greager_np26's 5:30 PM message, its 60s mute warning, the
 * reposted panel itself). Each read a count still >= 5 from the DB
 * and fired ANOTHER repost, and each repost's panel counted itself
 * and fired yet another one. The fix mirrors the board counter:
 * reset the count FIRST, claim an in-flight key synchronously
 * (no await between the check and the add), await the repost,
 * release the key in a finally. Plus: the panel itself is never
 * counted (its embed title), because repostVerifyPanel posts the
 * fresh panel BEFORE storing the new ID, so the stored-ID check
 * alone could not exclude it.
 * -----------------------------------------------------------------------
 */

const VERIFY_PANEL_REPOST_THRESHOLD = 5;

function getDb() {
  try {
    const container = require('../../../utils/container');
    if (container.has('db')) return container.resolve('db');
  } catch (e) { /* fall through */ }
  return require('../../../utils/database');
}

// In-memory fallback when the DB counter repo is unavailable
// (same pattern as BoardRepostService). Keyed guild:channel.
const fallbackCounts = new Map();

// v6.35: channels with a count-triggered panel repost currently
// running. Keyed guild:channel. This is the guard the economy board
// counter already has (BoardRepostService._repostingChannels) and
// this counter was missing — without it, the 5th message's repost
// (an async send + pin + delete + DB update, ~1s of Discord API
// calls) had not returned — and the count had not been reset —
// when the next #verify messages arrived (the mute warning, the
// reposted panel itself, more chat). Each of them read a count still
// >= 5 from the DB and fired ANOTHER repost, and each repost's panel
// counted itself and fired yet another one: a cascade that posted
// 4 identical panels at 5:30 PM on 3 Dec 2026. The claim below is
// synchronous (a Set add with no await before it), so only the first
// handler to hit the threshold reposts; the rest see the key and
// return. The count is reset BEFORE the repost (same as the board
// counter), so a failed repost does not retry-storm either.
const repostingChannels = new Set();

async function getCount(db, guildId, channelId) {
  const repo = db && db.boardMessageCounts;
  if (repo && typeof repo.get === 'function') {
    const v = await repo.get(guildId, channelId);
    return typeof v === 'number' ? v : 0;
  }
  return fallbackCounts.get(`${guildId}:${channelId}`) || 0;
}

async function setCount(db, guildId, channelId, count) {
  const repo = db && db.boardMessageCounts;
  if (repo && typeof repo.set === 'function') {
    await repo.set(guildId, channelId, count);
    return;
  }
  fallbackCounts.set(`${guildId}:${channelId}`, count);
}

async function resetCount(db, guildId, channelId) {
  const repo = db && db.boardMessageCounts;
  if (repo && typeof repo.reset === 'function') {
    await repo.reset(guildId, channelId);
    return;
  }
  fallbackCounts.delete(`${guildId}:${channelId}`);
}

module.exports = {
  name: 'messageCreate',

  async execute(message, client) {
    try {
      if (!message || !message.guild || message.system) return;
      const guild = message.guild;
      const db = getDb();
      let config = null;
      try { config = db.configs.get(guild.id); } catch (e) { return; }

      let channel = null;
      try {
        if (config && config.verifyChannel && guild.channels && guild.channels.cache) {
          channel = guild.channels.cache.get(config.verifyChannel) || null;
        }
      } catch (e) { channel = null; }
      if (!channel) {
        const { findChannelByName } = require('../../../utils/channelLock');
        channel = findChannelByName(guild, 'verify');
      }
      if (!channel || message.channelId !== channel.id) return;
      if (config && config.verifyMessageId && message.id === config.verifyMessageId) return;
      // v6.35: never count the panel itself. repostVerifyPanel posts
      // the fresh panel BEFORE it stores the new ID, so when the new
      // panel's own messageCreate arrives the stored ID is still the
      // old one — the ID check above does not exclude it, and the
      // panel counted itself (leaving the counter at 1 after every
      // repost, and feeding the cascade). The panel's embed title is
      // the reliable marker.
      if (message.author && message.author.bot && message.embeds && message.embeds.length > 0) {
        const { VERIFY_EMBED_TITLE } = require('../../../utils/verificationService');
        if (message.embeds.some((e) => e && e.title === VERIFY_EMBED_TITLE)) return;
      }

      const count = (await getCount(db, guild.id, channel.id)) + 1;
      await setCount(db, guild.id, channel.id, count);
      console.log(`[VerifyPanel] Counted ${count}/${VERIFY_PANEL_REPOST_THRESHOLD} in #${channel.name}`);

      if (count < VERIFY_PANEL_REPOST_THRESHOLD) return;

      // Threshold hit. Reset the count FIRST and claim the repost
      // (synchronously — no await between the check and the add),
      // then await the repost. A concurrent handler that also hit the
      // threshold sees the key and returns instead of posting a
      // second panel. The key is always released in the finally.
      const key = `${guild.id}:${channel.id}`;
      await resetCount(db, guild.id, channel.id);
      if (repostingChannels.has(key)) return;
      repostingChannels.add(key);
      try {
        const { repostVerifyPanel } = require('../../../utils/verificationService');
        await repostVerifyPanel(client, guild);
      } finally {
        repostingChannels.delete(key);
      }
    } catch (err) {
      console.error('[VerifyPanelCounter] Error:', err);
    }
  }
};
