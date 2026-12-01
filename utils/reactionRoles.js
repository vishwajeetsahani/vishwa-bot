/**
 * reactionRoles.js
 * -----------------------------------------------------------------------
 * Single role-picking channel (Vishwa Bot v6.13).
 *
 * ONE channel (#role-pick) with ONE panel message. Members react with
 * an emoji to get a role, remove their reaction to lose it again.
 *
 * The 19 pickable roles already exist live in the server (games, MLBB
 * roles, ping roles). Roles are resolved BY NAME at runtime with the
 * normalised-name lookup (so the stylised "🎮┃..." names match) — no
 * role IDs are hardcoded.
 *
 * NEVER pickable (hard guard — even a crafted reaction can never grant
 * them): the 8 MLBB-rank roles (earned by levelling), the VIP tiers
 * (bought in the shop), Member 👥 / Member (verify), Owner, Tester,
 * Vishwa Bot, Player ✌️, @everyone, and any role with Administrator,
 * Manage Roles, Manage Server, Kick or Ban permissions.
 *
 * Emoji uniqueness: every pickable role has ONE unique emoji. Two
 * collisions in the original role names had to be resolved — 🎯 is
 * shared by "PUBG Mobile" and "MM", ⚔️ is shared by "Genshin
 * Impact" and "EXP" — so MM uses 🏹 and EXP uses 🗡️ instead.
 *
 * Channel: found by normalised name 'role-pick', or CREATED on boot
 * if missing (COMMUNITY category when one exists by name, otherwise
 * no category), with @everyone View DENY + Member 👥 View ALLOW —
 * the same lockdown pattern as the other member channels, so new
 * joiners must verify first. The panel message is adopted/edited in
 * place on startup, never duplicated (same pattern as the verify
 * panel and the Shop/Quest boards).
 * -----------------------------------------------------------------------
 */

const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { findChannelByName, normalizeChannelName } = require('./channelLock');
const { adoptPinnedBoard } = require('./panelAdopt');

const ROLE_PICK_CHANNEL_NAME = 'role-pick';
const ROLE_PICK_EMBED_TITLE = '🎭 Pick Your Roles';

/**
 * Pickable roles: emoji (unique) -> Discord role name (exact, as
 * shown in Server Settings > Roles). Resolved by normalised name.
 */
const ROLE_PICK_ENTRIES = [
  // Games
  { emoji: '🎮', roleName: '🎮 Mobile Legends', group: 'Games' },
  { emoji: '⚔️', roleName: '⚔️ Genshin Impact', group: 'Games' },
  { emoji: '🏝️', roleName: '🏝️ Roblox', group: 'Games' },
  { emoji: '🔫', roleName: '🔫 Valorant', group: 'Games' },
  { emoji: '🎯', roleName: '🎯 PUBG Mobile', group: 'Games' },
  { emoji: '🌍', roleName: '🌍 Other', group: 'Games' },
  // MLBB roles (🎯 and ⚔️ already taken — MM uses 🏹, EXP uses 🗡️)
  { emoji: '🛡️', roleName: '🛡️ Tank', group: 'MLBB Roles' },
  { emoji: '✨', roleName: '✨ Mage', group: 'MLBB Roles' },
  { emoji: '🏹', roleName: '🎯 MM', group: 'MLBB Roles' },
  { emoji: '🌲', roleName: '🌲 Hyper', group: 'MLBB Roles' },
  { emoji: '❤️', roleName: '❤️ Support', group: 'MLBB Roles' },
  { emoji: '🪝', roleName: '🪝 Roam', group: 'MLBB Roles' },
  { emoji: '⭐', roleName: '⭐ Fill', group: 'MLBB Roles' },
  { emoji: '🗡️', roleName: '⚔️ EXP', group: 'MLBB Roles' },
  // Ping roles
  { emoji: '🎉', roleName: '🎉 Giveaway Ping', group: 'Ping Roles' },
  { emoji: '📅', roleName: '📅 Event Ping', group: 'Ping Roles' },
  { emoji: '📢', roleName: '📢 Announcement Ping', group: 'Ping Roles' },
  { emoji: '🎬', roleName: '🎬 YouTube Ping', group: 'Ping Roles' },
  { emoji: '💰', roleName: '💰 Economy Ping', group: 'Ping Roles' },
];

/** Normalised role names that can NEVER be granted by reaction. */
const GUARDED_ROLE_NAMES = new Set([
  'warrior', 'elite', 'master', 'grandmaster', 'epic', 'legend',
  'mythic', 'mythical-glory', // MLBB-rank roles (earned by levelling)
  'vip', 'mvp', // VIP tiers (bought in the shop; "VIP+" normalises to "vip")
  'member', 'owner', 'tester', 'vishwa-bot', 'player', 'everyone',
]);

/** Permissions that make a role ungrantable, whatever its name is. */
const GUARDED_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.BanMembers,
];

function getDb() {
  try {
    const container = require('./container');
    if (container.has('db')) return container.resolve('db');
  } catch (e) { /* fall through */ }
  return require('./database');
}

/**
 * Normalise a Discord role name for comparison: NFKD (𝖉 -> d),
 * strip variation selectors / ZWJ / emoji, lowercase, collapse any
 * non-alphanumeric run into a single '-'.
 *   normalizeRoleName('🎮 Mobile Legends') === 'mobile-legends'
 *   normalizeRoleName('VIP+') === 'vip'
 * @param {string} name
 * @returns {string}
 */
function normalizeRoleName(name) {
  if (!name || typeof name !== 'string') return '';
  return name
    .normalize('NFKD')
    .replace(/[\uFE00-\uFE0F\u200D]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-]+|[-]+$/g, '');
}

/** Emoji -> entry lookup (built once; every emoji is unique). */
const EMOJI_TO_ENTRY = new Map(ROLE_PICK_ENTRIES.map((e) => [e.emoji, e]));

/**
 * Find a role in a guild by normalised name.
 * @param {import('discord.js').Guild} guild
 * @param {string} roleName exact role name as listed in ROLE_PICK_ENTRIES
 * @returns {import('discord.js').Role|null}
 */
function findRoleByName(guild, roleName) {
  if (!guild || !guild.roles || !guild.roles.cache || !roleName) return null;
  const wanted = normalizeRoleName(roleName);
  if (!wanted) return null;
  const values = typeof guild.roles.cache.values === 'function'
    ? Array.from(guild.roles.cache.values())
    : guild.roles.cache;
  for (const role of values) {
    if (!role || typeof role.name !== 'string') continue;
    if (normalizeRoleName(role.name) === wanted) return role;
  }
  return null;
}

/**
 * Is this role allowed to be granted by reaction? Never the guarded
 * names, never a role with dangerous permissions.
 * @param {import('discord.js').Role} role
 * @returns {boolean}
 */
function isGrantableRole(role) {
  if (!role) return false;
  if (GUARDED_ROLE_NAMES.has(normalizeRoleName(role.name))) return false;
  try {
    if (role.permissions && GUARDED_PERMISSIONS.some((p) => role.permissions.has(p))) return false;
  } catch (e) { /* permissions unreadable — fail closed only on name */ }
  return true;
}

/**
 * Is this message the role-pick panel? Stored message ID wins; after
 * a DB wipe the stored ID is gone, so fall back to: in the role-pick
 * channel, authored by the bot, embed title matches.
 * @param {import('discord.js').Message} message
 * @param {object} db
 * @returns {boolean}
 */
function isRolePickPanelMessage(message, db) {
  if (!message || !message.guild) return false;
  try {
    const config = db && db.configs ? db.configs.get(message.guild.id) : null;
    if (config && config.rolePickMessageId && message.id === config.rolePickMessageId) return true;
  } catch (e) { /* fall through to the structural check */ }
  try {
    if (message.author && message.author.bot === false) return false;
    const channel = message.channel;
    if (!channel || normalizeChannelName(channel.name || '') !== ROLE_PICK_CHANNEL_NAME) return false;
    const emb = message.embeds && message.embeds[0];
    return !!emb && !!emb.title && String(emb.title).includes(ROLE_PICK_EMBED_TITLE);
  } catch (e) {
    return false;
  }
}

/**
 * Build the panel embed: one field per group, one line per role.
 * @param {import('discord.js').Guild} guild
 * @returns {import('discord.js').EmbedBuilder}
 */
function buildPanelEmbed(guild) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(ROLE_PICK_EMBED_TITLE)
    .setDescription(
      `Pick your roles in **${guild ? guild.name : 'the server'}**! 🎭\n\n` +
      `React with an emoji to **get** a role — remove your reaction to **lose** it again.`
    )
    .setFooter({ text: 'Vyntrix Plays MLBB • Role Pick • Vishwa Bot' })
    .setTimestamp();

  for (const group of ['Games', 'MLBB Roles', 'Ping Roles']) {
    const lines = ROLE_PICK_ENTRIES
      .filter((e) => e.group === group)
      .map((e) => `${e.emoji} — ${e.roleName}`)
      .join('\n');
    embed.addFields({ name: `**${group}**`, value: lines || '—', inline: false });
  }
  return embed;
}

/**
 * Find the #role-pick channel, or create it if missing.
 * Created under the COMMUNITY category when one exists by name,
 * otherwise with no category. Locked like the other member
 * channels: @everyone View DENY, Member 👥 (auto-role) View ALLOW.
 * @param {import('discord.js').Client} client
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<import('discord.js').TextChannel|null>}
 */
async function ensureRolePickChannel(client, guild) {
  if (!client || !guild) return null;
  let channel = findChannelByName(guild, ROLE_PICK_CHANNEL_NAME);
  if (channel) return channel;

  const db = getDb();
  let autoRoleId = null;
  try {
    const config = db.configs.get(guild.id);
    autoRoleId = config ? config.autoRole : null;
  } catch (e) { autoRoleId = null; }

  let parentId = null;
  try {
    const values = typeof guild.channels.cache.values === 'function'
      ? Array.from(guild.channels.cache.values())
      : guild.channels.cache;
    const category = values.find(
      (c) => c && c.type === ChannelType.GuildCategory && normalizeChannelName(c.name || '') === 'community'
    );
    if (category) parentId = category.id;
  } catch (e) { parentId = null; }

  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel],
    },
  ];
  if (autoRoleId) {
    overwrites.push({
      id: autoRoleId,
      allow: [PermissionFlagsBits.ViewChannel],
    });
  }

  try {
    channel = await guild.channels.create({
      name: ROLE_PICK_CHANNEL_NAME,
      type: ChannelType.GuildText,
      parent: parentId,
      permissionOverwrites: overwrites,
      reason: 'Vishwa Bot: role-pick channel (reaction roles)',
    });
    console.log(`[ReactionRoles] Created #${ROLE_PICK_CHANNEL_NAME} in "${guild.name}".`);
    return channel;
  } catch (err) {
    console.error(`[ReactionRoles] Failed to create #${ROLE_PICK_CHANNEL_NAME} in guild ${guild.id}:`, err.message);
    return null;
  }
}

/**
 * Find (or create) the persistent role-pick panel message in
 * #role-pick. Never posts a duplicate: reuses the stored message ID,
 * else adopts an existing pinned/recent panel, else sends a new one
 * and pins it. Then makes sure all 19 reactions are on the message
 * (only the missing ones are added).
 * @param {import('discord.js').Client} client
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<import('discord.js').Message|null>}
 */
async function ensureRolePickPanel(client, guild) {
  if (!client || !guild) return null;
  const db = getDb();
  const channel = await ensureRolePickChannel(client, guild);
  if (!channel) {
    console.warn(`[ReactionRoles] No #${ROLE_PICK_CHANNEL_NAME} channel in "${guild.name}" — panel skipped.`);
    return null;
  }

  let message = null;
  try {
    const config = db.configs.get(guild.id);
    if (config && config.rolePickMessageId) {
      message = await channel.messages.fetch(config.rolePickMessageId).catch(() => null);
    }
  } catch (e) { /* fall through to adoption */ }

  if (!message) {
    message = await adoptPinnedBoard(channel, client, ROLE_PICK_EMBED_TITLE);
    if (message) {
      console.log(`[ReactionRoles] Adopted existing role-pick panel ${message.id} in #${channel.name} (${guild.name}).`);
    }
  }

  const embed = buildPanelEmbed(guild);

  try {
    if (message) {
      await message.edit({ embeds: [embed] });
    } else {
      message = await channel.send({ embeds: [embed] });
      if (message && typeof message.pin === 'function') {
        await message.pin().catch(() => null);
      }
    }
    try {
      db.configs.update(guild.id, { rolePickChannel: channel.id, rolePickMessageId: message.id });
    } catch (e) { /* persisting the panel ID is best-effort */ }

    // Make sure every pickable emoji is on the panel (add only the
    // missing ones, so a reboot does not re-react 19 times).
    try {
      const present = new Set();
      if (message.reactions && message.reactions.cache) {
        const values = typeof message.reactions.cache.values === 'function'
          ? Array.from(message.reactions.cache.values())
          : message.reactions.cache;
        for (const r of values) {
          if (r && r.emoji && r.emoji.name) present.add(r.emoji.name);
        }
      }
      for (const entry of ROLE_PICK_ENTRIES) {
        if (present.has(entry.emoji)) continue;
        await message.react(entry.emoji).catch(() => null);
      }
    } catch (e) { /* reactions are best-effort */ }

    return message;
  } catch (err) {
    console.error(`[ReactionRoles] Failed to send/edit role-pick panel in guild ${guild.id}:`, err.message);
    return null;
  }
}

/**
 * Shared core for reaction add/remove: validate the reaction is on
 * the role-pick panel, resolve the emoji -> role, guard, hierarchy,
 * then add or remove the role.
 * @param {import('discord.js').MessageReaction} reaction
 * @param {import('discord.js').User} user
 * @param {'add'|'remove'} action
 * @returns {Promise<'granted'|'removed'|'ignored'|'failed'>}
 */
async function handleReactionRole(reaction, user, action) {
  if (!reaction || !user || user.bot) return 'ignored';
  try {
    if (reaction.partial) await reaction.fetch();
  } catch (e) {
    return 'ignored';
  }
  const message = reaction.message;
  if (!message || !message.guild) return 'ignored'; // DMs have no roles
  const guild = message.guild;
  const db = getDb();

  if (!isRolePickPanelMessage(message, db)) return 'ignored';

  const emojiName = reaction.emoji && reaction.emoji.name;
  if (!emojiName) return 'ignored';
  const entry = EMOJI_TO_ENTRY.get(emojiName);
  if (!entry) return 'ignored'; // emoji not on the panel

  const role = findRoleByName(guild, entry.roleName);
  if (!role) {
    console.warn(`[ReactionRoles] Pickable role "${entry.roleName}" not found in "${guild.name}" — reaction ignored.`);
    return 'ignored';
  }
  if (!isGrantableRole(role)) {
    console.warn(`[ReactionRoles] Role "${role.name}" is guarded — reaction ignored.`);
    return 'ignored';
  }

  const botMe = guild.members && guild.members.me;
  if (!botMe || !botMe.roles || !botMe.roles.highest || botMe.roles.highest.position <= role.position) {
    console.warn(`[ReactionRoles] Cannot ${action === 'add' ? 'give' : 'remove'} "${role.name}" in "${guild.name}" — bot role is not above it.`);
    return 'failed';
  }

  let member = null;
  try {
    member = guild.members.cache.get(user.id)
      || await guild.members.fetch(user.id).catch(() => null);
  } catch (e) {
    member = null;
  }
  if (!member) return 'ignored';

  try {
    if (action === 'add') {
      await member.roles.add(role, `Reaction role: ${entry.emoji} on role-pick panel`);
      return 'granted';
    }
    await member.roles.remove(role, `Reaction removed: ${entry.emoji} on role-pick panel`);
    return 'removed';
  } catch (err) {
    console.error(`[ReactionRoles] Failed to ${action} role "${role.name}" for ${user.id}:`, err.message);
    return 'failed';
  }
}

/** Reacting on the panel grants the role. */
async function handleReactionAdd(reaction, user) {
  return handleReactionRole(reaction, user, 'add');
}

/** Removing a reaction removes the role. */
async function handleReactionRemove(reaction, user) {
  return handleReactionRole(reaction, user, 'remove');
}

module.exports = {
  ROLE_PICK_CHANNEL_NAME,
  ROLE_PICK_EMBED_TITLE,
  ROLE_PICK_ENTRIES,
  GUARDED_ROLE_NAMES,
  normalizeRoleName,
  findRoleByName,
  isGrantableRole,
  isRolePickPanelMessage,
  buildPanelEmbed,
  ensureRolePickChannel,
  ensureRolePickPanel,
  handleReactionAdd,
  handleReactionRemove,
};
