/**
 * panelAdopt.js
 * -----------------------------------------------------------------------
 * Pinned-board adoption (Vishwa Bot v6).
 *
 * The live Shop Board and Quest Board are PINNED messages created in
 * July/August 2026. The bot's stored message IDs for them were lost when
 * the live database was wiped on redeploy, so v5's panels could only
 * ever post a NEW board — and only when a channel ID was configured,
 * which it wasn't. Result live 30 Nov 23:01 IST: both boards still
 * showed the August text ("Next Daily Reset: 4 months ago", "test: 100
 * vy Coin — No description.").
 *
 * Fix: on startup, look for the board the bot already posted — first in
 * the channel's pinned messages, then in the last 50 messages — match
 * it by author (the bot itself) + embed title, and ADOPT it: return the
 * message so the caller can edit it IN PLACE. Never post a duplicate
 * board when one already exists.
 * -----------------------------------------------------------------------
 */

/**
 * Find a board message the bot already posted in a channel.
 * @param {import('discord.js').TextChannel} channel
 * @param {import('discord.js').Client} client
 * @param {string} embedTitleSubstring e.g. 'Server Shop Board'
 * @returns {Promise<import('discord.js').Message|null>}
 */
async function adoptPinnedBoard(channel, client, embedTitleSubstring) {
  if (!channel || !client) return null;
  const botId = client.user && client.user.id;

  const matches = (msg) => {
    if (!msg) return false;
    if (botId && msg.author && msg.author.id !== botId) return false;
    const emb = msg.embeds && msg.embeds[0];
    if (!emb || !emb.title) return false;
    return String(emb.title).includes(embedTitleSubstring);
  };

  // 1. Pinned messages first — the boards are pinned in this server.
  try {
    const pinned = await channel.messages.fetchPinned();
    const values = typeof pinned.values === 'function' ? Array.from(pinned.values()) : pinned;
    for (const msg of values) {
      if (matches(msg)) return msg;
    }
  } catch (e) { /* fall through to recent messages */ }

  // 2. Recent messages (the board may have been unpinned at some point).
  try {
    const recent = await channel.messages.fetch({ limit: 50 });
    const values = typeof recent.values === 'function' ? Array.from(recent.values()) : recent;
    for (const msg of values) {
      if (matches(msg)) return msg;
    }
  } catch (e) { /* no board found */ }

  return null;
}

module.exports = { adoptPinnedBoard };
