/**
 * boardMessageCounter.js
 * -----------------------------------------------------------------------
 * v6.24 — "board stays at the bottom" (user, 2 Dec 2026 ~14:11 IST).
 *
 * The shop/quest boards get buried under the bot's own messages
 * (purchase confirmations, quest claims, reminders...), so users
 * have to scroll up to find the Browse buttons. This handler feeds
 * every messageCreate into BoardRepostService.onMessage, which
 * counts bot-authored messages per board channel and reposts that
 * channel's board fresh after 5 of them.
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
