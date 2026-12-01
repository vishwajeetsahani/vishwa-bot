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

const { configs } = require('../../../utils/database');
const { bypassesAutomod } = require('../../../utils/permissions');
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
