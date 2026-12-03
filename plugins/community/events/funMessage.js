/**
 * funMessage.js
 * -----------------------------------------------------------------------
 * v6.31 — forwards every messageCreate to FunService.onMessage, which
 * reacts to user chat in #general with a fun emoji about 1 time in 4
 * (Vyntrix Plays only). Never touches the mute trap, automod or XP —
 * it only ever adds a reaction, and a failed react is swallowed.
 * Auto-loaded by the plugin manager from plugins/community/events/.
 * -----------------------------------------------------------------------
 */

module.exports = {
  name: 'messageCreate',

  async execute(message, client) {
    try {
      const funService = require('../services/FunService');
      if (funService && typeof funService.onMessage === 'function') {
        await funService.onMessage(message, client);
      }
    } catch (err) {
      console.error('[FunMessage] Error:', err);
    }
  }
};
