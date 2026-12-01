/**
 * channelLock.js
 * -----------------------------------------------------------------------
 * Channel locks for economy commands (Vishwa Bot v6).
 *
 * Some commands only work in their own channel, and only the user who ran
 * them can see the reply (ephemeral). Lock map (command -> channel NAME):
 *
 *   /daily                                        -> #daily
 *   /economy, /marketplace, /inventory, /bank     -> #shop
 *   /leaderboard                                  -> #leaderboard
 *   /quests (claim / list / progress)             -> #quest
 *
 * NOTE: there is NO /shop slash command. The real shop command is
 * /marketplace. v5 locked a phantom 'shop' command; v6 locks /marketplace.
 * Every name in this map was audited against the command files under
 * plugins - a lock entry with no matching command file is a bug, not
 * a feature.
 *
 * ROOT CAUSE (v6, found by live test 30 Nov 23:01 IST): the user's
 * server names its channels with stylised Unicode, e.g.
 *   "☀️┃𝖉𝖆𝖎𝖑𝖞"  (emoji + ┃ + mathematical-bold letters)
 * not plain "daily". The v5 exact-match lookup never matched ANY of
 * them, so every name lookup returned "no channel configured" and the
 * lock failed OPEN — /marketplace ran in #daily with no redirect, and
 * the leaderboard / quest-log / level-up lookups all silently skipped.
 * Fix: normalizeChannelName() — NFKD (𝖉 -> d) + strip emoji/separators
 * — so "☀️┃𝖉𝖆𝖎𝖑𝖞" normalizes to "daily". ALL channel lookups in the
 * bot (locks, leaderboard, quest log, level-up, stat categories) go
 * through this normaliser.
 *
 * Exceptions:
 *   - #bot-commands always allows every locked command.
 *   - The lock applies to EVERYONE, including the server owner and
 *     admins. v5 exempted admins via bypassesAutomod — but the owner
 *     is the one testing the lock, so the exemption made the lock
 *     untestable and invisible. There is no admin bypass for locks.
 *   - DMs (no guild) are never locked.
 *   - If the target channel does not exist in a guild at all, the
 *     command is allowed (fail-open) so other servers without these
 *     channels are not broken. The lock only bites when the channel exists.
 *
 * Per-guild overrides: a guild can pin a lock to a specific channel ID
 * instead of the name lookup. Overrides live in guild_configs:
 *   dailyChannel, shopChannel, questChannel, leaderboardChannel
 * (see utils/database.js GuildConfigRepository). Set them via the
 * dashboard Settings page (API: GET/POST /management/channel-locks) or
 * directly with db.configs.update(guildId, { shopChannel: '<id>' }).
 * Clearing an override (null) goes back to name lookup.
 * -----------------------------------------------------------------------
 */

/**
 * Normalize a Discord channel name for comparison.
 *
 * Discord channel names in this server are stylised, e.g.
 * "☀️┃𝖉𝖆𝖎𝖑𝖞", "📈┃𝖒𝖊𝖒𝖇𝖊𝖗-𝖘𝖙𝖆𝖙𝖘". NFKD compatibility
 * decomposition turns mathematical-bold letters (𝖉 U+1D589) back into
 * plain ASCII (d); the rest strips emoji, variation selectors, the ┃
 * separator and any other non-alphanumeric run into a single '-'.
 *   normalizeChannelName('☀️┃𝖉𝖆𝖎𝖑𝖞') === 'daily'
 *   normalizeChannelName('📈┃𝖒𝖊𝖒𝖇𝖊𝖗-𝖘𝖙𝖆𝖙𝖘') === 'member-stats'
 * Plain names pass through unchanged.
 * @param {string} name
 * @returns {string}
 */
function normalizeChannelName(name) {
  if (!name || typeof name !== 'string') return '';
  return name
    .normalize('NFKD')
    .replace(/[\uFE00-\uFE0F\u200D]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

/** Command name -> default channel NAME (lowercase, without '#'). */
const DEFAULT_CHANNEL_MAP = {
  daily: 'daily',
  // NO 'shop' entry: there is no /shop slash command. The shop command
  // is /marketplace (plus /economy hub, /inventory, /bank).
  economy: 'shop',
  marketplace: 'shop',
  inventory: 'shop',
  bank: 'shop',
  leaderboard: 'leaderboard',
  quests: 'quest'
};

/** Channel names that always allow every locked command. */
const BYPASS_CHANNEL_NAMES = ['bot-commands'];

/** Lock key -> guild_configs key holding an optional channel-ID override. */
const OVERRIDE_KEYS = {
  daily: 'dailyChannel',
  economy: 'shopChannel',
  marketplace: 'shopChannel',
  inventory: 'shopChannel',
  bank: 'shopChannel',
  leaderboard: 'leaderboardChannel',
  quests: 'questChannel'
};

/**
 * Iterate a discord.js Collection, a Map, or a plain array of channels.
 * @param {*} cache guild.channels.cache
 * @returns {Array}
 */
function cacheValues(cache) {
  if (!cache) return [];
  if (typeof cache.values === 'function') return Array.from(cache.values());
  if (Array.isArray(cache)) return cache;
  return Object.values(cache);
}

/**
 * Find a text channel in a guild by name (case-insensitive).
 * Names are NORMALIZED before comparing (see normalizeChannelName),
 * so a stylised channel "☀️┃𝖉𝖆𝖎𝖑𝖞" matches the lookup "daily".
 * @param {import('discord.js').Guild} guild
 * @param {string} name channel name without '#'
 * @returns {import('discord.js').TextChannel|null}
 */
function findChannelByName(guild, name) {
  if (!guild || !name) return null;
  const wanted = normalizeChannelName(name);
  if (!wanted) return null;
  for (const ch of cacheValues(guild.channels && guild.channels.cache)) {
    if (!ch || typeof ch.name !== 'string') continue;
    if (normalizeChannelName(ch.name) !== wanted) continue;
    // Text channels only (GuildText = 0). Mocks may omit `type`.
    if (ch.type !== undefined && ch.type !== 0 && ch.isTextBased && !ch.isTextBased()) continue;
    return ch;
  }
  return null;
}

/**
 * Resolve the target channel for a locked command in a guild.
 * Override channel ID wins; otherwise look the channel up by name.
 * @param {import('discord.js').Guild} guild
 * @param {string} commandName
 * @param {object} db database module (db.configs.get)
 * @returns {{ id: string|null, name: string, source: 'override'|'name'|'none' }}
 */
function resolveTargetChannel(guild, commandName, db) {
  const defaultName = DEFAULT_CHANNEL_MAP[commandName];
  if (!defaultName) return { id: null, name: defaultName, source: 'none' };

  let overrideId = null;
  try {
    if (db && db.configs && typeof db.configs.get === 'function' && guild && guild.id) {
      const config = db.configs.get(guild.id);
      overrideId = config ? config[OVERRIDE_KEYS[commandName]] : null;
    }
  } catch (e) {
    overrideId = null;
  }

  if (overrideId) {
    let channel = null;
    try {
      channel = guild && guild.channels && guild.channels.cache
        ? cacheValues(guild.channels.cache).find((c) => c && c.id === overrideId) || null
        : null;
    } catch (e) {
      channel = null;
    }
    return { id: overrideId, name: channel ? channel.name : defaultName, source: 'override' };
  }

  const found = findChannelByName(guild, defaultName);
  if (found) return { id: found.id, name: found.name, source: 'name' };
  return { id: null, name: defaultName, source: 'none' };
}

/**
 * Check whether a slash-command interaction may run in its current channel.
 * @param {import('discord.js').ChatInputCommandInteraction} interaction
 * @param {string} commandName
 * @param {object} db database module (optional; name lookup still works without it)
 * @returns {{ allowed: boolean, reason: string, target: { id: string|null, name: string, source: string }|null }}
 */
function checkChannelLock(interaction, commandName, db) {
  const defaultName = DEFAULT_CHANNEL_MAP[commandName];
  if (!defaultName) return { allowed: true, reason: 'not-locked', target: null };

  // DMs have no guild/channel to lock to.
  const guild = interaction.guild;
  if (!guild) return { allowed: true, reason: 'dm', target: null };

  // v6: NO admin/owner bypass. The lock applies to everyone, including
  // the server owner and admins — v5 exempted them via bypassesAutomod,
  // which meant the owner (who tests the lock) could never see it bite.
  // Locks are about keeping channels tidy, not about moderation power.

  const channel = interaction.channel;
  const currentName = channel && typeof channel.name === 'string' ? normalizeChannelName(channel.name) : '';

  // #bot-commands allows every locked command (name normalized, so a
  // stylised "🤖┃𝖇𝖔𝖙-𝖈𝖔𝖒𝖒𝖆𝖓𝖉𝖘" still matches).
  if (BYPASS_CHANNEL_NAMES.includes(currentName)) {
    return { allowed: true, reason: 'bot-commands', target: null };
  }

  const target = resolveTargetChannel(guild, commandName, db);

  // Target channel does not exist in this guild at all -> fail open.
  if (target.source === 'none') {
    return { allowed: true, reason: 'no-channel-configured', target };
  }

  if (channel && target.id && channel.id === target.id) {
    return { allowed: true, reason: 'correct-channel', target };
  }

  return { allowed: false, reason: 'wrong-channel', target };
}

/**
 * Render a channel mention for a redirect message.
 * @param {{ id: string|null, name: string }|null} target
 * @returns {string}
 */
function formatChannelMention(target) {
  if (!target) return '';
  if (target.id) return `<#${target.id}>`;
  return `#${target.name}`;
}

module.exports = {
  DEFAULT_CHANNEL_MAP,
  BYPASS_CHANNEL_NAMES,
  OVERRIDE_KEYS,
  normalizeChannelName,
  findChannelByName,
  resolveTargetChannel,
  checkChannelLock,
  formatChannelMention
};
