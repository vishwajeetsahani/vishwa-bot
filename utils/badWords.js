/**
 * badWords.js
 * -----------------------------------------------------------------------
 * Small bad-word list for the profanity filter (Vishwa Bot v6.3).
 *
 * Checked in plugins/moderation/events/messageCreate.js — a message
 * containing one of these words (as a whole word, case-insensitive) is
 * deleted and the author warned, exactly like a link violation.
 *
 * The list is intentionally short: common English profanity + common
 * Hinglish transliterations used in Indian gaming servers. It is a
 * plain array in this file so an admin can edit it directly — a
 * dashboard editor can be added later (see README v6.3 section).
 * Abbreviations "bc" / "mc" are included only as standalone words;
 * they are almost always the Hinglish abuse in this server's context.
 * -----------------------------------------------------------------------
 */

const BAD_WORDS = [
  // English
  'fuck', 'fucker', 'fucking', 'shit', 'bitch', 'bastard', 'whore',
  'slut', 'dick', 'pussy', 'cunt', 'asshole', 'motherfucker',
  // Hinglish transliterations (common spellings)
  'chutiya', 'chutia', 'chut', 'madarchod', 'madar chod',
  'bhenchod', 'behenchod', 'bahenchod', 'gaandu', 'gandu',
  'randi', 'harami', 'lund', 'gand', 'suar',
  // Hinglish abbreviations (standalone words only)
  'bc', 'mc'
];

const BAD_WORD_REGEX = new RegExp(
  `\\b(${BAD_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`,
  'i'
);

/**
 * @param {string} content
 * @returns {boolean} true if the message contains a listed bad word
 */
function containsBadWord(content) {
  if (!content || typeof content !== 'string') return false;
  return BAD_WORD_REGEX.test(content);
}

module.exports = { BAD_WORDS, containsBadWord };
