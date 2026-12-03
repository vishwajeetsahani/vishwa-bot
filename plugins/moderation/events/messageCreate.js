/**
 * messageCreate.js
 * -----------------------------------------------------------------------
 * AutoMod Event Listener for Moderation Plugin (Vishwa Bot v6.3)
 *
 * Runs AutoMod checks (Anti-Invite, Anti-Link, Bad-Word filter,
 * Caps/Emoji spam, Anti-Spam) on incoming guild messages. Does not
 * process prefix commands.
 *
 * Defaults (v6.3): anti-link, anti-invite and anti-spam are ON for
 * every guild (schema DEFAULT 1 + startupSync self-heal), the bad-word
 * filter is ON, and YouTube links (youtube.com / youtu.be) are
 * whitelisted. In-channel warnings stay visible for 60 seconds
 * (previously 5s — nobody could read them).
 * -----------------------------------------------------------------------
 */

const { PermissionFlagsBits } = require('discord.js');
const { configs } = require('../../../utils/database');
const { bypassesAutomod } = require('../../../utils/permissions');
const { normalizeChannelName, findChannelByName } = require('../../../utils/channelLock');
const { sendLog } = require('../../../utils/logger');
const {
  containsDiscordInvite,
  containsLink,
  containsNonWhitelistedLink,
  isCapsSpam,
  isEmojiSpam
} = require('../../../utils/contentFilter');
const { containsBadWord } = require('../../../utils/badWords');
const { trackMessage } = require('../../../utils/spamTracker');
const { ModerationService } = require('../../../utils/moderationService');

// Warnings stay visible for 60s so members actually see the rule
// (v6.3 — was 5s, which deleted the warning before anyone read it).
const AUTOMOD_WARNING_LIFETIME = 60000;

module.exports = {
  name: 'messageCreate',

  async execute(message, client) {
    try {
      // Ignore bots, system messages, and direct messages
      if (message.author.bot || message.system || !message.guild) return;

      const config = configs.get(message.guild.id);
      const member = message.member;
      if (!member) return;

      const isExempt = bypassesAutomod(member);

      // ---------------------------------------------------------------
      // VERIFY CHANNEL: instant mute (v6.5)
      // #verify is verify-only — anyone who chats there gets their
      // message deleted and a 10-minute timeout. This applies to
      // EVERYONE except the automod bypasses (owner / admins /
      // Manage Messages), including already-verified members: the
      // channel is for the Verify button only, not for chatting.
      // Matched by the stored verify channel ID (set when the panel
      // is posted) OR by normalized channel name, so a stylised name
      // like "✅┃𝖛𝖊𝖗𝖎𝖋𝖞" still matches "verify".
      // ---------------------------------------------------------------
      const verifyChannelId = config.verifyChannel || null;
      const inVerifyChannel = (verifyChannelId && message.channel.id === verifyChannelId)
        || (message.channel && typeof message.channel.name === 'string' && normalizeChannelName(message.channel.name) === 'verify');
      if (!isExempt && inVerifyChannel) {
        await handleVerifyChannelMute(message);
        return;
      }

      // ---------------------------------------------------------------
      // AUTOMOD: Anti-Invite
      // ---------------------------------------------------------------
      if (!isExempt && config.antiInvite && containsDiscordInvite(message.content)) {
        await handleViolation(message, 'Discord invite links are not allowed here.', 'invite');
        return; // Stopped further processing
      }

      // ---------------------------------------------------------------
      // AUTOMOD: Anti-Link (YouTube whitelisted — see contentFilter.js)
      // ---------------------------------------------------------------
      if (!isExempt && config.antiLink && containsLink(message.content) && containsNonWhitelistedLink(message.content)) {
        await handleViolation(message, 'Posting links is not allowed here. (YouTube links are allowed.)', 'link');
        return;
      }

      // ---------------------------------------------------------------
      // AUTOMOD: Bad-Word filter (utils/badWords.js, ON by default)
      // ---------------------------------------------------------------
      if (!isExempt && config.badwordsEnabled !== false && containsBadWord(message.content)) {
        await handleViolation(message, 'Please keep the chat clean — that word is not allowed here.', 'badword');
        return;
      }

      // ---------------------------------------------------------------
      // AUTOMOD: Caps / Emoji spam (tied to anti-spam)
      // ---------------------------------------------------------------
      if (!isExempt && config.antiSpam && (isCapsSpam(message.content) || isEmojiSpam(message.content))) {
        await handleViolation(message, 'Please avoid ALL-CAPS messages and emoji spam.', 'spam');
        return;
      }

      // ---------------------------------------------------------------
      // AUTOMOD: Anti-Spam
      // ---------------------------------------------------------------
      if (!isExempt && config.antiSpam) {
        const isSpamming = trackMessage(
          message.guild.id,
          message.author.id,
          config.spamThreshold,
          config.spamInterval
        );

        if (isSpamming) {
          await handleSpamViolation(message);
        }
      }
    } catch (err) {
      console.error('[AutoMod messageCreate] Unhandled error:', err);
    }
  }
};

const VERIFY_MUTE_MS = 10 * 60 * 1000; // 10 minutes

/**
 * Instant mute for chatting in the verify channel (v6.5).
 * Deletes the message, times the member out for 10 minutes, posts a
 * short warning (visible 60s), and logs to #admin-log. If the bot
 * lacks the Moderate Members permission (or the timeout fails for
 * any other reason), the message is still deleted and the failure is
 * logged — the handler never crashes the bot.
 */
async function handleVerifyChannelMute(message) {
  try {
    if (message.deletable) await message.delete();
  } catch (err) {
    console.error('[VerifyMute] Failed to delete message:', err.message);
  }

  let timedOut = false;
  try {
    const me = message.guild.members.me;
    const canTimeout = me && me.permissions && typeof me.permissions.has === 'function'
      && me.permissions.has(PermissionFlagsBits.ModerateMembers);
    if (!canTimeout) {
      console.warn('[VerifyMute] Bot lacks Moderate Members permission — message deleted but timeout not applied. Give the bot the "Timeout Members" permission.');
    } else if (message.member && typeof message.member.timeout === 'function') {
      await message.member.timeout(VERIFY_MUTE_MS, 'Chatting in the verify channel — verify only, no messages');
      timedOut = true;
    }
  } catch (err) {
    console.error('[VerifyMute] Failed to timeout member:', err.message);
  }

  try {
    const warningMsg = await message.channel.send(
      timedOut
        ? `${message.author}, this channel is for verification only — you have been muted for 10 minutes. Click ✅ Verify Me instead.`
        : `${message.author}, this channel is for verification only — your message was deleted. Click ✅ Verify Me instead.`
    );
    setTimeout(() => warningMsg.delete().catch(() => {}), AUTOMOD_WARNING_LIFETIME);
  } catch (err) {
    console.error('[VerifyMute] Failed to send warning alert:', err.message);
  }

  try {
    await sendLog(message.guild, {
      type: 'automod',
      title: '🔇 Verify Channel Mute',
      description: `**User:** ${message.author.tag} (${message.author.id})\n**Channel:** #${message.channel.name}\n**Action:** message deleted, ${timedOut ? 'timed out for 10 minutes' : 'timeout NOT applied (bot lacks Moderate Members permission)'}`,
      user: message.author
    });
  } catch (err) {
    console.error('[VerifyMute] Failed to log:', err.message);
  }

  // v6.32: fun "trapped" announcement in the trap channel (user,
  // 3 Dec 2026 — "this player trap in [the] trap, need 10 minute to
  // recover"). Only when the timeout actually landed — otherwise the
  // player is not trapped and the message would be a lie.
  if (timedOut) {
    try {
      await postTrapAnnouncement(message);
    } catch (err) {
      console.error('[VerifyMute] Failed to post trap announcement:', err.message);
    }
  }
}

// v6.32 — trap channel names the bot looks for, in order. The user
// is making the channel himself and had not settled the name
// ("king trap, something like that or void trap" / "white trap"), so
// the bot accepts any of them — whichever channel exists wins.
// Names are NORMALISED forms (normalizeChannelName turns spaces
// into '-'), so "void trap", "void-trap" and a stylised
// "🕳️┃𝖛𝖔𝖎𝖉 𝖙𝖗𝖆𝖕" all match "void-trap".
const TRAP_CHANNEL_NAMES = ['void-trap', 'king-trap', 'white-trap', 'trap'];

const TRAP_MESSAGES = [
  (user) => `🕳️ ${user} fell into the Void Trap! They need 10 minutes to recover. Click ✅ Verify Me instead of chatting!`,
  (user) => `😂 ${user} walked straight into the trap! 10 minutes in the void — they'll be back soon.`,
  (user) => `⚠️ TRAP! ${user} chatted in #verify and got caught. 10 minutes to recover!`,
  (user) => `🪤 ${user} is trapped! The void holds them for 10 minutes. Remember: #verify is for the ✅ Verify Me button only.`,
  (user) => `💀 ${user} fell for the oldest trick in the server. 10 minutes in the trap!`,
];

/**
 * Posts the fun "trapped" announcement in the trap channel when a
 * member chats in #verify and gets the 10-minute timeout. The
 * channel is opt-in: if the guild has no trap channel (none of the
 * names above), nothing is posted and only a console line notes it
 * — the mute itself is unaffected.
 */
async function postTrapAnnouncement(message) {
  const guild = message.guild;
  if (!guild) return;
  let trapChannel = null;
  for (const name of TRAP_CHANNEL_NAMES) {
    trapChannel = findChannelByName(guild, name);
    if (trapChannel) break;
  }
  if (!trapChannel) {
    console.log('[VerifyMute] No trap channel found — trap announcement skipped.');
    return;
  }
  const pick = TRAP_MESSAGES[Math.floor(Math.random() * TRAP_MESSAGES.length)];
  await trapChannel.send(pick(message.author));
  console.log(`[VerifyMute] Trap announcement posted in #${trapChannel.name} for ${message.author.tag}.`);
}

module.exports.postTrapAnnouncement = postTrapAnnouncement;
module.exports.TRAP_CHANNEL_NAMES = TRAP_CHANNEL_NAMES;
module.exports.TRAP_MESSAGES = TRAP_MESSAGES;

/**
 * Deletes message, sends in-channel alert (visible 60s), issues warn
 * record in DB, and logs to #admin-log (via logger.js fallback).
 */
async function handleViolation(message, reason, type) {
  try {
    if (message.deletable) await message.delete();
  } catch (err) {
    console.error('[AutoMod] Failed to delete message:', err.message);
  }

  try {
    const warningMsg = await message.channel.send(`${message.author}, ${reason}`);
    setTimeout(() => warningMsg.delete().catch(() => {}), AUTOMOD_WARNING_LIFETIME);
  } catch (err) {
    console.error('[AutoMod] Failed to send warning alert:', err.message);
  }

  // Issue DB Warning through ModerationService
  try {
    const me = message.guild.members.me;
    await ModerationService.warn(message.guild, me, message.member, `AutoMod: ${reason}`);
  } catch (err) {
    console.error('[AutoMod] Failed to execute DB warning via ModerationService:', err.message);
  }
}

/**
 * Handles anti-spam triggers.
 */
async function handleSpamViolation(message) {
  try {
    if (message.deletable) await message.delete();
  } catch (err) {
    console.error('[AutoMod] Failed to delete spam message:', err.message);
  }

  try {
    const warningMsg = await message.channel.send(
      `${message.author}, please slow down — you're sending messages too quickly!`
    );
    setTimeout(() => warningMsg.delete().catch(() => {}), AUTOMOD_WARNING_LIFETIME);
  } catch (err) {
    console.error('[AutoMod] Failed to send spam warning alert:', err.message);
  }

  try {
    const me = message.guild.members.me;
    await ModerationService.warn(message.guild, me, message.member, 'AutoMod: Spamming messages');
  } catch (err) {
    console.error('[AutoMod] Failed to execute DB warning via ModerationService for spam:', err.message);
  }
}
