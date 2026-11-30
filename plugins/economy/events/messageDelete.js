const { XpService } = require('../services/XpService');

module.exports = {
  name: 'messageDelete',

  async execute(message, client) {
    try {
      XpService.processMessageDelete(message);
    } catch (err) {
      console.error('[Economy messageDelete] Error processing rollback:', err);
    }
  }
};
