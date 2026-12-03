/**
 * verificationService.js
 * -----------------------------------------------------------------------
 * New-joiner verification gate (Vishwa Bot v6.3).
 *
 * How it works:
 *   1. A new member lands in the server and can only see the verify
 *      channel (#verify if it exists, otherwise #general). Every other
 *      channel is locked for them by Discord channel permissions — the
 *      bot does NOT change channel permissions; the user sets that up
 *      once in Discord (see README v6.3 "live steps").
 *   2. The bot keeps ONE persistent verify message in that channel
 *      (adopted on startup like the Shop/Quest boards, never duplicated)
 *      with a "✅ Verify Me" BUTTON.
 *   3. Clicking the button checks the member's Discord account:
 *      - If Discord reports the account email as NOT verified
 *        (member.user.verified === false), the member is BLOCKED and
 *        told to verify their email in Discord first.
 *      - If Discord does not tell us (verified === null — Discord only
 *        reliably reports this for the logged-in user, not for other
 *        members), we do NOT block on that alone: the guild
 *        verification level (below) is the reliable enforcement.
 *      - The member is then given the auto-role (set with
 *        /setup-autorole) — the "Member" role that can see the rooms.
 *   4. Guild verification level: on every boot the bot raises the
 *      guild's verification level to HIGH (GuildVerificationLevel.High
 *      = account must have a verified email AND be on Discord for at
 *      least 5 minutes before it can send messages). This is Discord's
 *      own native gate — it stops people joining from a fresh browser
 *      with an unverified email, which the bot alone cannot see. The
 *      bot needs Manage Server permission to set it; if it cannot,
 *      it logs a warning and the user must set it in Server Settings
 *      > Safety Setup > Verification Level > High.
 *
 * The gate is ON by default (guild_configs.verification_enabled = 1).
 * While it is on, guildMemberAdd does NOT hand out the auto-role on
 * join — the verify button is the only way to get it.
 * -----------------------------------------------------------------------
 */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, GuildVerificationLevel, PermissionFlagsBits } = require('discord.js');
const { findChannelByName } = require('./channelLock');
const { sendLog } = require('./logger');
const { adoptPinnedBoard } = require('./panelAdopt');

const VERIFY_BUTTON_ID = 'verify_member';
const VERIFY_EMBED_TITLE = '✅ Server Verification';

// v6.30 — the verify panel re-posts fresh at the bottom of #verify
// after this many messages (user, 3 Dec 2026: "five or 10" — 5,
// the same threshold as the economy boards).
const VERIFY_PANEL_REPOST_THRESHOLD = 5;
// The role the Verify button grants. The autorole self-heal below
// restores the setting by this name when it is lost — the plain
// "Member" role (a duplicate with no channel access) is NEVER
// used as a fallback: granting it would let someone "verify"
// into a server they still cannot see.
const VERIFY_ROLE_NAME = 'Member 👥';

/**
 * v6.30 — build the panel payload (embed + Verify button) shared by
 * ensureVerifyPanel (edit in place) and repostVerifyPanel (fresh post).
 */
function buildVerifyPanelMessage(guildName, maintenanceOn) {
  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(VERIFY_EMBED_TITLE)
    // v6.26: the panel render reads the stored maintenance setting,
    // so a restart while maintenance is ON keeps the banner and a
    // restart while OFF never adds it. Default is OFF (no setting).
    .setDescription(buildVerifyPanelDescription(guildName, !!maintenanceOn))
    .setFooter({ text: 'Vyntrix Plays MLBB • Verification • Vishwa Bot' })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(VERIFY_BUTTON_ID)
      .setLabel('✅ Verify Me')
      .setStyle(ButtonStyle.Success)
  );

  return { embeds: [embed], components: [row] };
}

/**
 * v6.30 — autorole self-heal. The autorole setting kept coming back
 * "Not set" after restarts (user re-ran /setup-autorole Dec 1 19:10,
 * Dec 1 21:37, Dec 2 09:00, 10:03, 12:11 and Dec 3 14:47; /settings
 * at Dec 3 13:30 still showed "Not set" after the v6.29 deploy) —
 * and with no autorole the Verify button cannot grant anyone the
 * Member role, so verification is dead until an admin notices.
 * The exact line that wipes the value was not found in the code
 * (the write path, the Discord backup chain and the boot restore
 * all check out), so instead of chasing it further the bot repairs
 * the setting itself on every boot: if the autorole is missing and
 * a role named "Member 👥" exists, it is restored as the autorole
 * and the repair is logged. Idempotent — a set autorole is never
 * touched. Returns the role id, or null when nothing was restored.
 */
async function ensureAutoRole(client, guild) {
  if (!guild) return null;
  const db = getDb();
  let config = null;
  try { config = db.configs.get(guild.id); } catch (e) { config = null; }
  if (config && config.autoRole) return config.autoRole;

  let role = null;
  try {
    const roles = guild.roles && guild.roles.cache ? Array.from(guild.roles.cache.values()) : [];
    const wanted = VERIFY_ROLE_NAME.normalize('NFKD');
    role = roles.find((r) => r && typeof r.name === 'string' && r.name.normalize('NFKD').trim() === wanted)
      || roles.find((r) => r && typeof r.name === 'string' && r.name.includes('👥') && r.name.toLowerCase().includes('member'));
  } catch (e) { role = null; }
  if (!role) {
    console.warn(`[Verification] Auto-role is not set in "${guild.name}" and no "${VERIFY_ROLE_NAME}" role was found — verification cannot grant a role until an admin runs /setup-autorole.`);
    return null;
  }

  const botMe = guild.members && guild.members.me;
  if (botMe && botMe.roles && botMe.roles.highest && botMe.roles.highest.position <= role.position) {
    console.warn(`[Verification] Auto-role restore skipped in "${guild.name}" — my highest role is not above "${role.name}".`);
    return null;
  }

  try {
    db.configs.update(guild.id, { autoRole: role.id });
    console.log(`[Verification] Auto-role was missing in "${guild.name}" — restored to "${role.name}" (${role.id}).`);
    return role.id;
  } catch (e) {
    console.error('[Verification] Failed to restore auto-role:', e.message);
    return null;
  }
}

/**
 * v6.30 — re-post the verify panel fresh at the bottom of #verify.
 * Post first, pin, then delete the old panel (same order as the
 * economy board reposts) so the Verify button is never missing.
 * Falls back to ensureVerifyPanel when there is no panel to replace.
 * Returns the new message, or null on failure.
 */
async function repostVerifyPanel(client, guild) {
  if (!client || !guild) return null;
  const db = getDb();
  let config = null;
  try { config = db.configs.get(guild.id); } catch (e) { config = null; }

  let channel = null;
  try {
    if (config && config.verifyChannel && guild.channels && guild.channels.cache) {
      channel = guild.channels.cache.get(config.verifyChannel) || null;
    }
  } catch (e) { channel = null; }
  if (!channel) channel = findChannelByName(guild, 'verify') || findChannelByName(guild, 'general');
  if (!channel) {
    console.warn(`[Verification] No #verify or #general channel found in "${guild.name}" — verify panel repost skipped.`);
    return null;
  }

  const oldMessageId = config && config.verifyMessageId ? config.verifyMessageId : null;
  if (!oldMessageId) return ensureVerifyPanel(client, guild);

  const payload = buildVerifyPanelMessage(guild.name, !!(config && config.maintenanceMode));
  let fresh = null;
  try {
    fresh = await channel.send(payload);
    // v6.39: no pinning. The user asked the bot to stop pinning
    // messages (3 Dec 2026) — the panel is found by its stored
    // message ID, not by the pin.
  } catch (err) {
    console.error(`[Verification] Failed to re-post verify panel in guild ${guild.id}:`, err.message);
    return null;
  }
  try {
    const old = await channel.messages.fetch(oldMessageId).catch(() => null);
    if (old && old.id !== fresh.id) await old.delete().catch(() => null);
  } catch (e) { /* deleting the old panel is best-effort */ }
  try {
    db.configs.update(guild.id, { verifyChannel: channel.id, verifyMessageId: fresh.id });
  } catch (e) { /* persisting the panel ID is best-effort */ }
  console.log(`[Verification] Verify panel re-posted fresh in #${channel.name} (${guild.name}).`);
  return fresh;
}

/**
 * v6.26 — maintenance notice. Shown to new joiners while the server
 * is being improved (user is introducing the server in a video).
 * It is a NOTICE ONLY: verification and channel access are unchanged.
 * The same text is used in the #verify panel and appended to the
 * welcome message, so a new joiner hears the same thing twice at
 * most, in the same words.
 */
const MAINTENANCE_NOTICE = '🛠️ **This server is under maintenance** — we\'re improving things! You can still verify and look around, but some things may change. Please be patient — thank you!';

/**
 * Build the verify panel embed description. `maintenanceOn` inserts
 * the maintenance banner right under the welcome line; when it is
 * false the text is byte-for-byte the pre-v6.26 panel text.
 * Exported for tests — the panel must never change wording by
 * accident when maintenance is off.
 * @param {string} guildName
 * @param {boolean} maintenanceOn
 * @returns {string}
 */
function buildVerifyPanelDescription(guildName, maintenanceOn) {
  const base =
    `Welcome to **${guildName}**! 👋\n\n` +
    `Before you can see the other channels, please verify that you are a real person:\n\n` +
    `**1.** Click the **✅ Verify Me** button below.\n` +
    `**2.** Your Discord account must have a **verified email** — if it doesn't, Discord will not let you in. Verify your email in Discord Settings first, then click Verify again.\n\n` +
    `⚠️ **Do not chat here** — click ✅ Verify Me below to verify. Anyone who sends a message in this channel will be instantly muted for 10 minutes.\n\n` +
    `Once verified you will get access to the whole server. Enjoy! 🎮`;
  if (!maintenanceOn) return base;
  return (
    `Welcome to **${guildName}**! 👋\n\n` +
    `${MAINTENANCE_NOTICE}\n\n` +
    `Before you can see the other channels, please verify that you are a real person:\n\n` +
    `**1.** Click the **✅ Verify Me** button below.\n` +
    `**2.** Your Discord account must have a **verified email** — if it doesn't, Discord will not let you in. Verify your email in Discord Settings first, then click Verify again.\n\n` +
    `⚠️ **Do not chat here** — click ✅ Verify Me below to verify. Anyone who sends a message in this channel will be instantly muted for 10 minutes.\n\n` +
    `Once verified you will get access to the whole server. Enjoy! 🎮`
  );
}

function getDb() {
  try {
    const container = require('./container');
    if (container.has('db')) return container.resolve('db');
  } catch (e) { /* fall through */ }
  return require('./database');
}

function hasRole(member, roleId) {
  if (!member || !member.roles || !roleId) return false;
  if (member.roles.cache && typeof member.roles.cache.has === 'function') {
    return member.roles.cache.has(roleId);
  }
  if (typeof member.roles.has === 'function') return member.roles.has(roleId);
  return false;
}

function isAlreadyVerified(db, guildId, userId) {
  try {
    const row = db.sqlite.prepare('SELECT user_id FROM verified_members WHERE guild_id = ? AND user_id = ?').get(guildId, userId);
    return !!row;
  } catch (e) {
    return false;
  }
}

function markVerified(db, guildId, userId) {
  try {
    db.sqlite.prepare('INSERT OR IGNORE INTO verified_members (guild_id, user_id) VALUES (?, ?)').run(guildId, userId);
  } catch (e) { /* audit trail is best-effort */ }
}

/**
 * v6.10: forget a member's verification when they LEAVE the server.
 * Discord strips all roles on leave, so a stale row would make a
 * rejoining member look "already verified" while they have no role.
 * Called from guildMemberRemove; best-effort, never throws.
 */
function removeVerified(db, guildId, userId) {
  try {
    db.sqlite.prepare('DELETE FROM verified_members WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
  } catch (e) { /* cleanup is best-effort */ }
}

/**
 * Raise the guild verification level to HIGH (verified email + 5 min
 * on Discord required before sending messages). Discord's own gate.
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<'already'|'set'|'no-permission'|'failed'>}
 */
async function ensureGuildVerificationLevel(guild) {
  if (!guild) return 'failed';
  try {
    if (guild.verificationLevel >= GuildVerificationLevel.High) return 'already';
    const me = guild.members && guild.members.me;
    if (!me || !me.permissions || !me.permissions.has(PermissionFlagsBits.ManageGuild)) {
      console.warn(`[Verification] Cannot set verification level in "${guild.name}" — bot lacks Manage Server permission. Set it manually: Server Settings > Safety Setup > Verification Level > High.`);
      return 'no-permission';
    }
    await guild.setVerificationLevel(GuildVerificationLevel.High, 'Vishwa Bot: require verified email to join the server');
    console.log(`[Verification] Guild verification level set to HIGH in "${guild.name}".`);
    return 'set';
  } catch (err) {
    console.error(`[Verification] Failed to set verification level in guild ${guild.id}:`, err.message);
    return 'failed';
  }
}

/**
 * Find (or create) the persistent verify message in #verify, else
 * #general. Never posts a duplicate: reuses the stored message ID,
 * else adopts an existing pinned/recent board, else sends a new one.
 * @param {import('discord.js').Client} client
 * @param {import('discord.js').Guild} guild
 * @returns {Promise<import('discord.js').Message|null>}
 */
async function ensureVerifyPanel(client, guild) {
  if (!client || !guild) return null;
  // v6.30: repair a lost autorole first — without it the Verify
  // button cannot grant anyone the Member role.
  await ensureAutoRole(client, guild);
  const db = getDb();
  let channel = findChannelByName(guild, 'verify') || findChannelByName(guild, 'general');
  if (!channel) {
    console.warn(`[Verification] No #verify or #general channel found in "${guild.name}" — verify panel skipped.`);
    return null;
  }

  let message = null;
  let config = null;
  try {
    config = db.configs.get(guild.id);
    if (config && config.verifyMessageId) {
      message = await channel.messages.fetch(config.verifyMessageId).catch(() => null);
    }
  } catch (e) { /* fall through to adoption */ }

  if (!message) {
    message = await adoptPinnedBoard(channel, client, VERIFY_EMBED_TITLE);
    if (message) {
      console.log(`[Verification] Adopted existing verify panel ${message.id} in #${channel.name} (${guild.name}).`);
    }
  }

  const payload = buildVerifyPanelMessage(guild.name, !!(config && config.maintenanceMode));

  try {
    if (message) {
      await message.edit(payload);
    } else {
      message = await channel.send(payload);
      // v6.39: no pinning (see repostVerifyPanel above).
    }
    try {
      db.configs.update(guild.id, { verifyChannel: channel.id, verifyMessageId: message.id });
    } catch (e) { /* persisting the panel ID is best-effort */ }
    return message;
  } catch (err) {
    console.error(`[Verification] Failed to send/edit verify panel in guild ${guild.id}:`, err.message);
    return null;
  }
}

/**
 * Handle a click on the ✅ Verify Me button.
 * @param {import('discord.js').ButtonInteraction} interaction
 * @param {import('discord.js').Client} client
 */
async function handleVerifyButton(interaction, client) {
  const guild = interaction.guild;
  const member = interaction.member;
  if (!guild || !member) {
    return interaction.reply({ content: '⚠️ Verification only works inside the server.', ephemeral: true });
  }
  const db = getDb();

  // Already verified? Only the member's ACTUAL role counts.
  // v6.10: the verified_members row alone is NOT enough — it survives
  // a member leaving (Discord strips roles on leave), so a rejoiner
  // with a stale row but no role was told "already verified" and got
  // nothing. If they have the role, they are verified (double-click
  // protection). If they only have the row, fall through and re-grant
  // the role below instead of replying "already verified".
  let config = null;
  try { config = db.configs.get(guild.id); } catch (e) { config = null; }
  const autoRoleId = config ? config.autoRole : null;
  const wasVerifiedBefore = isAlreadyVerified(db, guild.id, member.id);
  if (autoRoleId && hasRole(member, autoRoleId)) {
    return interaction.reply({ content: '✅ You are already verified — welcome in!', ephemeral: true });
  }

  // Email check: Discord only reports this reliably as an explicit
  // false. null/undefined means "Discord didn't tell us" (normal for
  // other members) — do NOT block on null; the guild verification
  // level (HIGH) is the enforcement that actually stops unverified
  // accounts from chatting.
  if (member.user && member.user.verified === false) {
    try {
      await sendLog(guild, {
        type: 'member',
        title: '🚫 Verification Blocked — Unverified Email',
        description: `**User:** ${member.user.tag} (${member.id})\n**Reason:** Discord account email is not verified.`,
        user: member.user
      });
    } catch (e) { /* logging is best-effort */ }
    return interaction.reply({
      content: '🚫 Your Discord account email is **not verified** yet.\n\nPlease verify your email first: Discord Settings → My Account → verify your email, then come back and click **✅ Verify Me** again.',
      ephemeral: true
    });
  }

  if (!autoRoleId) {
    return interaction.reply({
      content: '⚠️ Verification is not set up yet — an admin needs to run `/setup-autorole` to choose the Member role first.',
      ephemeral: true
    });
  }

  const role = guild.roles && guild.roles.cache ? guild.roles.cache.get(autoRoleId) : null;
  if (!role) {
    return interaction.reply({ content: '⚠️ The configured Member role no longer exists — please ask an admin to run `/setup-autorole` again.', ephemeral: true });
  }

  const botMe = guild.members && guild.members.me;
  if (!botMe || !botMe.roles || !botMe.roles.highest || botMe.roles.highest.position <= role.position) {
    return interaction.reply({ content: '⚠️ I cannot give you the Member role — my highest role must be above the Member role. Please ask an admin to move my role higher.', ephemeral: true });
  }

  try {
    await member.roles.add(role, 'Member verified via Verify button');
  } catch (err) {
    console.error(`[Verification] Failed to add Member role to ${member.id}:`, err.message);
    return interaction.reply({ content: '⚠️ Something went wrong giving you the role — please try again or ask an admin.', ephemeral: true });
  }

  markVerified(db, guild.id, member.id);
  try {
    await sendLog(guild, {
      type: 'member',
      title: '✅ Member Verified',
      description: `**User:** ${member.user.tag} (${member.id})\n**Role given:** ${role.name}`,
      user: member.user
    });
  } catch (e) { /* logging is best-effort */ }

  return interaction.reply({
    content: wasVerifiedBefore
      ? `✅ Verified! Welcome back to **${guild.name}** — you can now see all the channels again. Enjoy! 🎮`
      : `✅ Verified! Welcome to **${guild.name}** — you can now see all the channels. Enjoy! 🎮`,
    ephemeral: true
  });
}

module.exports = {
  VERIFY_BUTTON_ID,
  VERIFY_EMBED_TITLE,
  VERIFY_PANEL_REPOST_THRESHOLD,
  VERIFY_ROLE_NAME,
  MAINTENANCE_NOTICE,
  buildVerifyPanelDescription,
  buildVerifyPanelMessage,
  ensureVerifyPanel,
  ensureAutoRole,
  repostVerifyPanel,
  handleVerifyButton,
  ensureGuildVerificationLevel,
  isAlreadyVerified,
  markVerified,
  removeVerified
};
