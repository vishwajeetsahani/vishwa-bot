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

module.exports = { adoptPinnedBoard, findBoardByTitle, deleteDuplicateBoards };

/**
 * v6.17: find a board message by embed title, scanning pinned
 * messages first, then the last 50, then paginating backwards up to
 * `maxMessages` total. Needed for boards whose message is old and
 * unpinned (the #daily Economy Board from July 2026, the stale Aug 9
 * Quest Board) — adoptPinnedBoard's 50-message window cannot reach
 * them, and posting a fresh board instead would duplicate them.
 * @param {import('discord.js').TextChannel} channel
 * @param {import('discord.js').Client} client
 * @param {string} embedTitleSubstring
 * @param {number} [maxMessages=500]
 * @returns {Promise<import('discord.js').Message|null>}
 */
async function findBoardByTitle(channel, client, embedTitleSubstring, maxMessages = 500) {
  if (!channel || !client) return null;
  const found = await collectBoardMessages(channel, client, embedTitleSubstring, maxMessages);
  return found.length > 0 ? found[0] : null;
}

/**
 * Collect ALL bot-authored messages in a channel whose first embed
 * title includes `embedTitleSubstring`, newest first. Pinned first,
 * then paginated history. Bounded by maxMessages so a huge channel
 * cannot stall the boot.
 * @returns {Promise<Array<import('discord.js').Message>>}
 */
async function collectBoardMessages(channel, client, embedTitleSubstring, maxMessages = 500) {
  const botId = client && client.user ? client.user.id : null;
  const matches = (msg) => {
    if (!msg) return false;
    if (botId && msg.author && msg.author.id !== botId) return false;
    const emb = msg.embeds && msg.embeds[0];
    if (!emb || !emb.title) return false;
    return String(emb.title).includes(embedTitleSubstring);
  };
  const byId = new Map();
  const addAll = (msgs) => {
    const values = msgs && typeof msgs.values === 'function' ? Array.from(msgs.values()) : (Array.isArray(msgs) ? msgs : []);
    for (const msg of values) {
      if (msg && msg.id && matches(msg) && !byId.has(msg.id)) byId.set(msg.id, msg);
    }
  };

  try {
    const pinned = await channel.messages.fetchPinned();
    addAll(pinned);
  } catch (e) { /* fall through to history */ }

  let before = null;
  let scanned = 0;
  while (scanned < maxMessages) {
    let fetched = null;
    try {
      const opts = { limit: Math.min(100, maxMessages - scanned) };
      if (before) opts.before = before;
      fetched = await channel.messages.fetch(opts);
    } catch (e) {
      break;
    }
    const values = fetched && typeof fetched.values === 'function' ? Array.from(fetched.values()) : (Array.isArray(fetched) ? fetched : []);
    if (values.length === 0) break;
    addAll(values);
    scanned += values.length;
    before = values[values.length - 1] && values[values.length - 1].id;
    if (values.length < 100) break; // reached the start of history
    if (!before) break;
  }

  const all = Array.from(byId.values());
  all.sort((a, b) => {
    const ta = a.createdTimestamp || 0;
    const tb = b.createdTimestamp || 0;
    return tb - ta; // newest first
  });
  return all;
}

/**
 * v6.17: delete duplicate bot board messages in a channel, keeping
 * exactly ONE. Only ever deletes messages authored by the bot itself
 * whose first embed title EXACTLY equals `exactTitle` (so the weekly
 * / monthly leaderboard posts, which have different titles, are never
 * touched). Keeps `keepMessageId` when it is one of the candidates,
 * otherwise keeps the newest candidate. Never deletes user messages.
 * Called on boot from the board services, so the stale Aug 9 Quest
 * Board and the duplicate #leaderboard board disappear on the next
 * deploy instead of lingering forever.
 * @param {import('discord.js').TextChannel} channel
 * @param {import('discord.js').Client} client
 * @param {string} exactTitle full embed title of the board, e.g. '⚔️ Server Quest Board'
 * @param {string|null} keepMessageId message ID to keep (may be null)
 * @returns {Promise<{kept: import('discord.js').Message|null, deletedIds: string[]}>}
 */
async function deleteDuplicateBoards(channel, client, exactTitle, keepMessageId) {
  const deletedIds = [];
  if (!channel || !client || !exactTitle) return { kept: null, deletedIds };
  let candidates = [];
  try {
    const all = await collectBoardMessages(channel, client, exactTitle, 500);
    candidates = all.filter((msg) => {
      const emb = msg.embeds && msg.embeds[0];
      return emb && String(emb.title) === exactTitle;
    });
  } catch (e) {
    console.warn(`[panelAdopt] Duplicate scan failed in "#${channel.name}":`, e.message);
    return { kept: null, deletedIds };
  }
  if (candidates.length <= 1) {
    return { kept: candidates[0] || null, deletedIds };
  }
  let kept = keepMessageId ? candidates.find((m) => m.id === keepMessageId) : null;
  if (!kept) kept = candidates[0]; // newest first
  for (const msg of candidates) {
    if (msg.id === kept.id) continue;
    try {
      await msg.delete();
      deletedIds.push(msg.id);
      console.log(`[panelAdopt] Deleted duplicate board ${msg.id} ("${exactTitle}") in "#${channel.name}", kept ${kept.id}.`);
    } catch (err) {
      console.warn(`[panelAdopt] Could not delete duplicate board ${msg.id} in "#${channel.name}":`, err.message);
    }
  }
  return { kept, deletedIds };
}
