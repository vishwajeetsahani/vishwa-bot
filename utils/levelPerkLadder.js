/**
 * levelPerkLadder.js
 * -----------------------------------------------------------------------
 * The MLBB-rank level-perk ladder for the Vyntrix Plays server.
 *
 * Rank order is the official MLBB rank order (Warrior -> ... -> Mythical
 * Glory). Each tier grants BOTH its rank role and a coin bonus when a
 * member levels up to it. The bot grants them automatically via the
 * existing xp_level_rewards system (XpService.processLevelUpRewards) —
 * this file only defines the ladder and seeds it.
 *
 * Role IDs are the live roles in guild 1529107655573110844 ("Vyntrix
 * Plays MLBB"), created 1 Dec 2026: named "🦅 Warrior" etc., no
 * permissions, positioned above "Member 👥" and below "Vishwa Bot".
 * The ladder is seeded ONLY for that guild — the role IDs do not exist
 * anywhere else, so other guilds get no ladder rows (their admins can
 * configure their own rewards in the dashboard).
 *
 * Custom emojis (warrior, elite, master, grandmaster, epic, legend,
 * mythic, mythicalglory) are uploaded to the same server and are used
 * in the level-up message; the Unicode animal emoji is the fallback
 * when a custom emoji cannot be resolved.
 * -----------------------------------------------------------------------
 */

const LEVEL_PERK_GUILD_ID = '1529107655573110844';

const LEVEL_PERK_LADDER = [
  { level: 5,  rank: 'Warrior',        unicodeEmoji: '🦅', customEmojiName: 'warrior',       roleId: '1577359895416803540', coins: 100 },
  { level: 10, rank: 'Elite',          unicodeEmoji: '🐏', customEmojiName: 'elite',         roleId: '1577360134383079475', coins: 250 },
  { level: 15, rank: 'Master',         unicodeEmoji: '🐻', customEmojiName: 'master',        roleId: '1577360336598736926', coins: 500 },
  { level: 20, rank: 'Grandmaster',    unicodeEmoji: '🐺', customEmojiName: 'grandmaster',   roleId: '1577360489535774730', coins: 1000 },
  { level: 25, rank: 'Epic',           unicodeEmoji: '🦏', customEmojiName: 'epic',          roleId: '1577360653914607687', coins: 1500 },
  { level: 30, rank: 'Legend',         unicodeEmoji: '🦁', customEmojiName: 'legend',        roleId: '1577360806100598965', coins: 2000 },
  { level: 40, rank: 'Mythic',         unicodeEmoji: '🐉', customEmojiName: 'mythic',        roleId: '1577360991652417688', coins: 3500 },
  { level: 50, rank: 'Mythical Glory', unicodeEmoji: '👑', customEmojiName: 'mythicalglory', roleId: '1577361184049467432', coins: 5000 },
];

function getTier(level) {
  return LEVEL_PERK_LADDER.find(t => t.level === level) || null;
}

module.exports = { LEVEL_PERK_GUILD_ID, LEVEL_PERK_LADDER, getTier };
