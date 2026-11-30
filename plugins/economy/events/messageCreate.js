const { XpService } = require('../services/XpService');
const container = require('../../../utils/container');

module.exports = {
  name: 'messageCreate',

  async execute(message, client) {
    try {
      if (message.guild && !message.author?.bot) {
        const eventBus = require('../../../utils/eventBus');
        eventBus.emit('chatMessage', { guildId: message.guild.id, userId: message.author.id });
      }
      await XpService.processChatMessage(message);
    } catch (err) {
      if (container.has('errors')) {
        container.resolve('errors').log(err, 'event:messageCreate:xp');
      } else {
        console.error('[Economy messageCreate] Error processing XP:', err);
      }
    }
  }
};
