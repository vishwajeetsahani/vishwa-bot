/**
 * contentFilter.js
 * -----------------------------------------------------------------------
 * Regex-based detection for links and Discord invite links, used by the
 * Anti-Link and Anti-Invite systems. (Vishwa Bot v6.3)
 *
 * v6.3 changes:
 *   - Bare domains are now links too: "example.com" with no protocol
 *     is caught (previously only http(s):// and www. matched, so a bare
 *     domain slipped past anti-link).
 *   - YouTube whitelist: youtube.com / youtu.be links are allowed
 *     (the user's own videos). Any message that ALSO contains a
 *     non-whitelisted link is still a violation.
 *   - Caps / emoji spam helpers for messageCreate.js.
 * -----------------------------------------------------------------------
 */

// Matches discord.gg/xxx, discord.com/invite/xxx, discordapp.com/invite/xxx
const DISCORD_INVITE_REGEX = /(discord\.(gg|io|me|li)|discordapp\.com\/invite|discord\.com\/invite)\/[a-zA-Z0-9-]+/i;

// General URL matcher (http/https/www links)
const GENERAL_LINK_REGEX = /(https?:\/\/[^\s]+)|(www\.[^\s]+\.[a-z]{2,})/i;

// Bare domain: "example.com", "sub.example.co.in/path" — no protocol,
// no www. Requires a known TLD so ordinary words ("hello.world" is not
// a TLD) and sentences do not match. The lookbehind-ish prefix
// (^|whitespace|open-paren) keeps "user@gmail.com" from matching on
// the domain part after the "@".
const BARE_DOMAIN_REGEX = /(?:^|[\s(])((?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|me|co|in|xyz|app|dev|ly|tv|cc|ai|link|shop|online|site|top|club|fun|live|game|games|gg)\b(?:\/[^\s]*)?)/i;

/** Hosts whose links are allowed even when anti-link is on. */
const WHITELISTED_LINK_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'];

/**
 * Extract the hosts of every link-like token in a message.
 * @param {string} content
 * @returns {string[]} lowercased hosts (e.g. 'youtube.com')
 */
function extractLinkHosts(content) {
  if (!content || typeof content !== 'string') return [];
  const hosts = [];
  const urlPattern = /(?:https?:\/\/|www\.)([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
  let m;
  while ((m = urlPattern.exec(content)) !== null) {
    hosts.push(m[1].toLowerCase().replace(/^www\./, ''));
  }
  const barePattern = /(?:^|[\s(])((?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|me|co|in|xyz|app|dev|ly|tv|cc|ai|link|shop|online|site|top|club|fun|live|game|games)\b)/gi;
  while ((m = barePattern.exec(content)) !== null) {
    hosts.push(m[1].toLowerCase().replace(/^www\./, ''));
  }
  return hosts;
}

/**
 * True when the message contains at least one link whose host is NOT
 * on the whitelist. A message with only YouTube links is allowed.
 * @param {string} content
 * @returns {boolean}
 */
function containsNonWhitelistedLink(content) {
  const hosts = extractLinkHosts(content);
  if (hosts.length === 0) return false;
  return hosts.some((h) => !WHITELISTED_LINK_HOSTS.includes(h) && !WHITELISTED_LINK_HOSTS.some((w) => h === w || h.endsWith(`.${w}`)));
}

/**
 * Checks if a message contains a Discord invite link.
 * @param {string} content
 * @returns {boolean}
 */
function containsDiscordInvite(content) {
  return DISCORD_INVITE_REGEX.test(content);
}

/**
 * Checks if a message contains any general link (http/https/www, or a
 * bare domain such as example.com).
 * @param {string} content
 * @returns {boolean}
 */
function containsLink(content) {
  if (!content || typeof content !== 'string') return false;
  return GENERAL_LINK_REGEX.test(content) || BARE_DOMAIN_REGEX.test(content);
}

const CUSTOM_EMOJI_REGEX = /<a?:[a-zA-Z0-9_]+:\d+>/g;
const UNICODE_EMOJI_REGEX = /\p{Extended_Pictographic}/gu;

/**
 * Count emojis in a message (custom Discord emojis + unicode emoji).
 * @param {string} content
 * @returns {number}
 */
function countEmojis(content) {
  if (!content || typeof content !== 'string') return 0;
  const custom = (content.match(CUSTOM_EMOJI_REGEX) || []).length;
  const unicode = (content.match(UNICODE_EMOJI_REGEX) || []).length;
  return custom + unicode;
}

/**
 * ALL-CAPS spam: more than 10 letters and over 70% of them uppercase.
 * @param {string} content
 * @returns {boolean}
 */
function isCapsSpam(content) {
  if (!content || typeof content !== 'string') return false;
  const letters = content.replace(/[^A-Za-z]/g, '');
  if (letters.length <= 10) return false;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  return upper / letters.length > 0.7;
}

/**
 * Emoji spam: more than 8 emojis in one message.
 * @param {string} content
 * @returns {boolean}
 */
function isEmojiSpam(content) {
  return countEmojis(content) > 8;
}

module.exports = {
  containsDiscordInvite,
  containsLink,
  containsNonWhitelistedLink,
  extractLinkHosts,
  WHITELISTED_LINK_HOSTS,
  countEmojis,
  isCapsSpam,
  isEmojiSpam
};
