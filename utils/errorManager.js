/**
 * errorManager.js
 * -----------------------------------------------------------------------
 * Error Manager Module (Vishwa Bot v2.0)
 *
 * Centralizes exception catching and debugging output. Assigns unique Error
 * IDs, writes diagnostics dump reports, and manages process crashes.
 * -----------------------------------------------------------------------
 */

const fs = require('fs');
const path = require('path');

class ErrorManager {
  constructor() {
    this.logDir = path.join(__dirname, '..', 'data', 'errors');
    // Ensure logs directory exists
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  /**
   * Logs an exception, dumps crash diagnostics to data/errors, and returns Error ID.
   * @param {Error} error 
   * @param {string} context 
   * @returns {string} unique diagnostic reference code
   */
  log(error, context = 'global') {
    const errorId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();

    const diagnostics = {
      errorId,
      timestamp,
      context,
      name: error.name || 'Error',
      message: error.message || 'No message provided',
      stack: error.stack || 'No stack trace available',
      memory: process.memoryUsage(),
      uptime: process.uptime()
    };

    try {
      const filePath = path.join(this.logDir, `crash_${errorId}.json`);
      fs.writeFileSync(filePath, JSON.stringify(diagnostics, null, 2));
    } catch (writeErr) {
      console.error('[ErrorManager] Failed to write diagnostics file:', writeErr.message);
    }

    console.error(`[ErrorManager] [ID: ${errorId}] Error in context "${context}":`, error.message);
    return errorId;
  }

  /**
   * Retrieves recent error log objects.
   * @param {number} limit 
   * @returns {Array}
   */
  getRecentLogs(limit = 5) {
    try {
      if (!fs.existsSync(this.logDir)) return [];
      const files = fs.readdirSync(this.logDir)
        .filter(f => f.startsWith('crash_') && f.endsWith('.json'))
        .sort((a, b) => b.localeCompare(a))
        .slice(0, limit);

      return files.map(file => {
        try {
          const content = fs.readFileSync(path.join(this.logDir, file), 'utf8');
          return JSON.parse(content);
        } catch {
          return null;
        }
      }).filter(Boolean);
    } catch {
      return [];
    }
  }
}

module.exports = new ErrorManager();
