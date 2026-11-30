const database = require('./database');

class CurrencyService {
  /**
   * Retrieves current economy currency configurations from the database.
   * @param {string} guildId 
   * @returns {{ symbol: string, name: string }}
   */
  getSettings(guildId) {
    if (!guildId) {
      return { symbol: '🪙', name: 'Coins' };
    }
    const settings = database.economySettings.get(guildId);
    return {
      symbol: settings?.currencySymbol || '🪙',
      name: settings?.currencyName || 'Coins'
    };
  }

  /**
   * Formats an amount centrally using "<value> <emoji> <name>".
   * E.g. "500 <:Vy_coin:1529342639349170236> Vy Coin"
   * @param {string} guildId 
   * @param {number} amount 
   * @returns {string}
   */
  format(guildId, amount) {
    const { symbol, name } = this.getSettings(guildId);
    const valueStr = typeof amount === 'number' ? amount.toLocaleString() : '0';
    return `${valueStr} ${symbol} ${name}`;
  }

  /**
   * Helper to retrieve only the configured currency symbol.
   * @param {string} guildId 
   * @returns {string}
   */
  getSymbol(guildId) {
    return this.getSettings(guildId).symbol;
  }

  /**
   * Helper to retrieve only the configured currency name.
   * @param {string} guildId 
   * @returns {string}
   */
  getName(guildId) {
    return this.getSettings(guildId).name;
  }
}

module.exports = new CurrencyService();
