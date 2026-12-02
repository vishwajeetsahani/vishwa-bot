/**
 * boardMessageCounter.js
 * -----------------------------------------------------------------------
 * v6.24 — "board stays at the bottom" (user, 2 Dec 2026 ~14:11 IST),
 * reworked v6.27 — activity-only counting (user, 2 Dec 2026 ~18:58
 * IST: "why the bot always sending message and pinning the
 * message? ... many of the things are pinned").
 *
 * The shop/quest boards get buried under REAL activity (purchase
 * confirmations, quest claims, quest announcements, leaderboard
 * posts), so users have to scroll up to find the Browse buttons.
 * This handler feeds every messageCreate into
 * BoardRepostService.onMessage, which counts REAL activity messages
 * per board channel and reposts that channel's board fresh after
 * 5 of them (and pins it once — the only pinning left).
 *
 * v6.27: the bot's own timer traffic NO LONGER counts. The 2h
 * daily reminder and board reposts are excluded inside onMessage,
 * and the 2h timed repost sweep itself is gone — so the counter
 * can no longer feed on the bot's own messages and repost boards
 * because of them.
 *
 * Why a separate event file instead of hooking the existing
 * messageCreate handlers: both existing handlers ignore bot
 * messages on purpose (plugins/moderation/events/messageCreate.js
 * returns early for `message.author.bot` — the mute trap and
 * automod are for humans; plugins/economy/events/messageCreate.js
 * only feeds XP for human chat). This handler is bot-only by
 * design and never touches user messages, so the mute trap,
 * anti-spam and XP flows are untouched. It is auto-loaded by the
 * plugin manager from plugins/economy/events/ like the other
 * economy event files, and the wrapper's try/catch logs failures
 * without taking the other handlers down.
 * -----------------------------------------------------------------------
 */

module.exports = {
  name: 'messageCreate',

  async execute(message, client) {
    try {
      const boardRepostService = require('../services/BoardRepostService');
      if (boardRepostService && typeof boardRepostService.onMessage === 'function') {
        await boardRepostService.onMessage(message, client);
      }
    } catch (err) {
      console.error('[BoardMessageCounter] Error:', err);
    }
  }
};
