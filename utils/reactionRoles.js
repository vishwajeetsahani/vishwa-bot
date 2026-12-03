/**
 * reactionRoles.js
 * -----------------------------------------------------------------------
 * Single role-picking channel (Vishwa Bot v6.14).
 *
 * ONE channel (#role-pick) with THREE panel messages — one per group
 * (🎮 Games, ⚔️ MLBB Roles, 🔔 Ping Roles). Each message has its own
 * embed (own title, colour and flavour line) and only its own group's
 * reactions. Members react with an emoji to get a role, remove their
 * reaction to lose it again.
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
 * joiners must verify first. The three panel messages are adopted/
 * edited in place on startup, never duplicated (same pattern as the
 * verify panel and the Shop/Quest boards). The old v6.13 single
 * combined panel ("🎭 Pick Your Roles") is deleted on startup when
 * found, so members never see two panels.
 * -----------------------------------------------------------------------
 */

const { ChannelType, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { findChannelByName, normalizeChannelName } = require('./channelLock');
const { adoptPinnedBoard } = require('./panelAdopt');

const ROLE_PICK_CHANNEL_NAME = 'role-pick';
/** Title of the old v6.13 combined panel — only used to find & delete it. */
const LEGACY_ROLE_PICK_EMBED_TITLE = '🎭 Pick Your Roles';

/**
 * The three panel groups. Each gets its OWN panel message with its
 * own title, colour and flavour line. `configField` is the
 * guild_configs field holding that panel's message ID.
 */
const ROLE_PICK_GROUPS = [
  {
    key: 'games',
    group: 'Games',
    title: '🎮 Pick Your Game — Choose Wisely, No Take-Backs 😏',
    /** Previous title — kept ONLY so the live panels (still carrying
     *  the old title) are adopted and edited in place on the first
     *  boot after the rename, instead of posting duplicates. */
    oldTitle: '🎮 Pick Your Games',
    color: 0x3498DB,
    flavour: 'What do you play? Show it off! 🎮',
    configField: 'rolePickMessageGames',
  },
  {
    key: 'mlbb',
    group: 'MLBB Roles',
    title: "⚔️ What's Your Role? (Please Don't All Pick MM 🙏)",
    oldTitle: '⚔️ Pick Your MLBB Role',
    color: 0xF1C40F,
    flavour: "What's your role on the battlefield? Pick your lane! ⚔️",
    configField: 'rolePickMessageMlbb',
  },
  {
    key: 'pings',
    group: 'Ping Roles',
    title: '🔔 Ping Patrol — Get Notified or Cry Later 😭',
    oldTitle: '🔔 Pick Your Pings',
    color: 0x9B59B6,
    flavour: 'Never miss a drop! Pick what you want to be pinged for. 🔔',
    configField: 'rolePickMessagePings',
  },
];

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
  // MLBB roles (🎯 and ⚔️ already taken — MM uses 🏹, EXP uses 🗡️).
  // `label` is the human-readable lane name shown on the panel line.
  // v6.17: the line used to be `${emoji} — ${roleName}`, and the role
  // name itself starts with ITS emoji ("🎯 MM"), so members saw a
  // confusing second emoji ("🏹 — 🎯"). Lines now show ONLY the
  // reaction emoji, the plain role name and the label.
  { emoji: '🛡️', roleName: '🛡️ Tank', group: 'MLBB Roles', label: 'Tank' },
  { emoji: '✨', roleName: '✨ Mage', group: 'MLBB Roles', label: 'Mage' },
  { emoji: '🏹', roleName: '🎯 MM', group: 'MLBB Roles', label: 'Marksman' },
  { emoji: '🌲', roleName: '🌲 Hyper', group: 'MLBB Roles', label: 'Hyper' },
  { emoji: '❤️', roleName: '❤️ Support', group: 'MLBB Roles', label: 'Support' },
  { emoji: '🪝', roleName: '🪝 Roam', group: 'MLBB Roles', label: 'Roam' },
  { emoji: '⭐', roleName: '⭐ Fill', group: 'MLBB Roles', label: 'Fill' },
  { emoji: '🗡️', roleName: '⚔️ EXP', group: 'MLBB Roles', label: 'EXP Laner' },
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
 * Does an embed title belong to this group — the current meme title
 * or the previous title (a panel not yet re-edited on this boot)?
 * @param {string} embTitle
 * @param {object} groupDef one entry of ROLE_PICK_GROUPS
 * @returns {boolean}
 */
function groupTitleMatches(embTitle, groupDef) {
  if (!embTitle || !groupDef) return false;
  const t = String(embTitle);
  if (t.includes(groupDef.title)) return true;
  if (groupDef.oldTitle && t.includes(groupDef.oldTitle)) return true;
  return false;
}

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
 * Is this message one of the three role-pick panels? A stored message
 * ID wins; after a DB wipe the stored IDs are gone, so fall back to:
 * in the role-pick channel, authored by the bot, embed title matches
 * one of the three group titles. The old v6.13 combined panel is
 * NOT a panel anymore (it gets deleted on startup) — reactions on
 * it are ignored.
 * @param {import('discord.js').Message} message
 * @param {object} db
 * @returns {boolean}
 */
function isRolePickPanelMessage(message, db) {
  if (!message || !message.guild) return false;
  try {
    const config = db && db.configs ? db.configs.get(message.guild.id) : null;
    if (config) {
      for (const groupDef of ROLE_PICK_GROUPS) {
        if (config[groupDef.configField] && message.id === config[groupDef.configField]) return true;
      }
    }
  } catch (e) { /* fall through to the structural check */ }
  try {
    if (message.author && message.author.bot === false) return false;
    const channel = message.channel;
    if (!channel || normalizeChannelName(channel.name || '') !== ROLE_PICK_CHANNEL_NAME) return false;
    const emb = message.embeds && message.embeds[0];
    if (!emb || !emb.title) return false;
    return ROLE_PICK_GROUPS.some((g) => groupTitleMatches(emb.title, g));
  } catch (e) {
    return false;
  }
}

/**
 * Plain role name without its leading emoji, e.g. '🎯 MM' -> 'MM',
 * '🎮 Mobile Legends' -> 'Mobile Legends'. The panel line shows the
 * REACTION emoji only — the role name's own emoji is stripped so
 * members never see two emojis on one line (v6.17).
 * @param {string} roleName
 * @returns {string}
 */
function plainRoleName(roleName) {
  if (!roleName || typeof roleName !== 'string') return '';
  return roleName.replace(/^\S+\s+/, '').trim() || roleName;
}

/**
 * Build one group's panel embed: its own title, colour and flavour
 * line, one line per role in the group.
 * @param {import('discord.js').Guild} guild
 * @param {object} groupDef one entry of ROLE_PICK_GROUPS
 * @returns {import('discord.js').EmbedBuilder}
 */
function buildGroupEmbed(guild, groupDef) {
  const lines = ROLE_PICK_ENTRIES
    .filter((e) => e.group === groupDef.group)
    .map((e) => {
      const name = plainRoleName(e.roleName);
      return e.label ? `${e.emoji} ${name} — ${e.label}` : `${e.emoji} ${name}`;
    })
    .join('\n');
  return new EmbedBuilder()
    .setColor(groupDef.color)
    .setTitle(groupDef.title)
    .setDescription(
      `${groupDef.flavour}\n\n` +
      `React with an emoji to **get** a role — remove your reaction to **lose** it again.`
    )
    .addFields({ name: `${groupDef.group} ✨`, value: lines || '—', inline: false })
    .setFooter({ text: 'Vyntrix Plays MLBB • Role Pick • React to get a role • React again to remove it' })
    .setTimestamp();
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
 * Delete the old v6.13 combined panel ("🎭 Pick Your Roles") when it
 * still exists, so members never see two panels. Found by the stored
 * legacy ID, and — after a DB wipe — by its title among the pinned /
 * recent messages. ONLY the legacy panel is ever deleted: the message
 * must carry the legacy title, and must not be one of the three new
 * panel messages. The legacy config field is cleared afterwards.
 * @param {import('discord.js').TextChannel} channel
 * @param {import('discord.js').Client} client
 * @param {object} db
 * @param {string} guildId
 */
async function deleteLegacyPanel(channel, client, db, guildId) {
  const idsToDelete = new Set();
  let config = null;
  try {
    config = db.configs.get(guildId);
  } catch (e) { config = null; }
  if (config && config.rolePickMessageId) idsToDelete.add(config.rolePickMessageId);
  try {
    const found = await adoptPinnedBoard(channel, client, LEGACY_ROLE_PICK_EMBED_TITLE);
    if (found) idsToDelete.add(found.id);
  } catch (e) { /* title fallback is best-effort */ }
  if (config) {
    for (const groupDef of ROLE_PICK_GROUPS) {
      if (config[groupDef.configField]) idsToDelete.delete(config[groupDef.configField]);
    }
  }
  for (const id of idsToDelete) {
    try {
      const msg = await channel.messages.fetch(id).catch(() => null);
      if (!msg) continue;
      const emb = msg.embeds && msg.embeds[0];
      if (!emb || !emb.title || !String(emb.title).includes(LEGACY_ROLE_PICK_EMBED_TITLE)) continue;
      await msg.delete().catch(() => null);
      console.log(`[ReactionRoles] Deleted legacy combined role-pick panel ${id}.`);
    } catch (e) { /* deleting the legacy panel is best-effort */ }
  }
  try {
    if (config && config.rolePickMessageId) db.configs.update(guildId, { rolePickMessageId: null });
  } catch (e) { /* clearing the legacy field is best-effort */ }
}

/**
 * Find (or create) ONE group's persistent panel message in
 * #role-pick. Never posts a duplicate: reuses the stored message ID,
 * else adopts an existing pinned/recent panel with this group's
 * title, else sends a new one and pins it. Then makes sure only
 * this group's reactions are on the message (only the missing ones
 * are added).
 * @param {import('discord.js').Client} client
 * @param {import('discord.js').Guild} guild
 * @param {import('discord.js').TextChannel} channel
 * @param {object} db
 * @param {object} groupDef one entry of ROLE_PICK_GROUPS
 * @returns {Promise<import('discord.js').Message|null>}
 */
async function ensureGroupPanel(client, guild, channel, db, groupDef) {
  let message = null;
  try {
    const config = db.configs.get(guild.id);
    const storedId = config ? config[groupDef.configField] : null;
    if (storedId) {
      message = await channel.messages.fetch(storedId).catch(() => null);
    }
  } catch (e) { /* fall through to adoption */ }

  if (!message) {
    message = await adoptPinnedBoard(channel, client, groupDef.title);
    if (!message && groupDef.oldTitle) {
      // Live panel still carries the pre-rename title (and the stored
      // message ID was lost in a DB wipe): adopt it by the old title
      // and edit it in place below — never post a duplicate.
      message = await adoptPinnedBoard(channel, client, groupDef.oldTitle);
    }
    if (message) {
      console.log(`[ReactionRoles] Adopted existing ${groupDef.group} panel ${message.id} in #${channel.name} (${guild.name}).`);
    }
  }

  const embed = buildGroupEmbed(guild, groupDef);
  const groupEntries = ROLE_PICK_ENTRIES.filter((e) => e.group === groupDef.group);

  try {
    if (message) {
      await message.edit({ embeds: [embed] });
    } else {
      message = await channel.send({ embeds: [embed] });
      // v6.39: no pinning. The user asked the bot to stop pinning
      // messages (3 Dec 2026) — the panel is found by its stored
      // message ID, not by the pin.
    }
    try {
      db.configs.update(guild.id, { rolePickChannel: channel.id, [groupDef.configField]: message.id });
    } catch (e) { /* persisting the panel ID is best-effort */ }

    // Make sure every emoji of THIS group is on the panel (add only
    // the missing ones, so a reboot does not re-react each time).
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
      for (const entry of groupEntries) {
        if (present.has(entry.emoji)) continue;
        await message.react(entry.emoji).catch(() => null);
      }
    } catch (e) { /* reactions are best-effort */ }

    return message;
  } catch (err) {
    console.error(`[ReactionRoles] Failed to send/edit ${groupDef.group} panel in guild ${guild.id}:`, err.message);
    return null;
  }
}

/**
 * Find (or create) the three persistent role-pick panel messages in
 * #role-pick — Games, then MLBB Roles, then Ping Roles, in that
 * order. Deletes the old v6.13 combined panel first. Never posts a
 * duplicate: each panel is reused by stored message ID, else adopted
 * by title, else sent once and pinned.
 * @param {import('discord.js').Client} client
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<import('discord.js').Message[]>} the three panel messages
 */
async function ensureRolePickPanel(client, guild) {
  if (!client || !guild) return [];
  const db = getDb();
  const channel = await ensureRolePickChannel(client, guild);
  if (!channel) {
    console.warn(`[ReactionRoles] No #${ROLE_PICK_CHANNEL_NAME} channel in "${guild.name}" — panels skipped.`);
    return [];
  }

  await deleteLegacyPanel(channel, client, db, guild.id);

  const messages = [];
  for (const groupDef of ROLE_PICK_GROUPS) {
    const message = await ensureGroupPanel(client, guild, channel, db, groupDef);
    if (message) messages.push(message);
  }
  return messages;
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

  // The emoji must be reacted on ITS OWN group's panel message — a
  // Games emoji on the MLBB Roles message does nothing.
  const groupDef = ROLE_PICK_GROUPS.find((g) => g.group === entry.group);
  const panelEmb = message.embeds && message.embeds[0];
  if (!groupDef || !panelEmb || !panelEmb.title || !groupTitleMatches(panelEmb.title, groupDef)) {
    return 'ignored';
  }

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
  LEGACY_ROLE_PICK_EMBED_TITLE,
  ROLE_PICK_GROUPS,
  ROLE_PICK_ENTRIES,
  GUARDED_ROLE_NAMES,
  normalizeRoleName,
  findRoleByName,
  isGrantableRole,
  isRolePickPanelMessage,
  buildGroupEmbed,
  ensureRolePickChannel,
  ensureGroupPanel,
  deleteLegacyPanel,
  ensureRolePickPanel,
  handleReactionAdd,
  handleReactionRemove,
};
