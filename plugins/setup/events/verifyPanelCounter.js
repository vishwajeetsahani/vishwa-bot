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

      const count = (await getCount(db, guild.id, channel.id)) + 1;
      await setCount(db, guild.id, channel.id, count);
      console.log(`[VerifyPanel] Counted ${count}/${VERIFY_PANEL_REPOST_THRESHOLD} in #${channel.name}`);

      if (count >= VERIFY_PANEL_REPOST_THRESHOLD) {
        const { repostVerifyPanel } = require('../../../utils/verificationService');
        await repostVerifyPanel(client, guild);
        await resetCount(db, guild.id, channel.id);
      }
    } catch (err) {
      console.error('[VerifyPanelCounter] Error:', err);
    }
  }
};
