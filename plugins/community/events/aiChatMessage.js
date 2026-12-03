// aiChatMessage.js — Vishwa Bot v6.37
// messageCreate event: forwards every message to AiChatService, which
// replies with a short AI answer only when the member mentions the bot
// or replies to one of its messages. Auto-loaded by the plugin
// manager (plugins/community/events/), like funMessage.js.
const aiChat = require('../services/AiChatService');

module.exports = {
  name: 'messageCreate',
  async execute(message) {
    await aiChat.onMessage(message);
  },
};
