/**
 * api/routes/stats.js
 * -----------------------------------------------------------------------
 * Overview & Bot Statistics API Endpoint
 * -----------------------------------------------------------------------
 */

const express = require('express');
const os = require('os');
const path = require('path');
const fs = require('fs');
const container = require('../../utils/container');
const config = require('../config');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticateToken, async (req, res) => {
  try {
    const client = container.has('client') ? container.resolve('client') : null;
    const db = container.has('db') ? container.resolve('db') : null;
    const metrics = container.has('metrics') ? container.resolve('metrics') : null;
    const errors = container.has('errors') ? container.resolve('errors') : null;

    // Discord Connection Diagnostics
    const isReady = !!(client && client.isReady && client.isReady());

    const ping = isReady && client.ws ? Math.max(0, Math.round(client.ws.ping)) : 0;
    const guildCount = isReady && client.guilds ? client.guilds.cache.size : 0;
    
    let userCount = 0;
    if (isReady && client.guilds) {
      client.guilds.cache.forEach(g => {
        userCount += g.memberCount || 0;
      });
    }

    // System Memory & CPU Load
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const ramUsageMB = (process.memoryUsage().rss / (1024 * 1024)).toFixed(2);
    const systemRamUsedPct = (((totalMem - freeMem) / totalMem) * 100).toFixed(1);
    const cpuLoad = os.loadavg ? os.loadavg()[0].toFixed(2) : '0.00';

    // Database File Check
    let dbStatus = 'Offline';
    let dbSizeBytes = 0;
    try {
      const dbPath = path.join(__dirname, '..', '..', 'data', 'vishwa.db');
      if (fs.existsSync(dbPath)) {
        const stats = fs.statSync(dbPath);
        dbSizeBytes = stats.size;
        dbStatus = 'Connected';
      }
    } catch {}
    const dbSizeMB = (dbSizeBytes / (1024 * 1024)).toFixed(2);

    // Activity Feed from ErrorManager & System
    let latestActivity = [];
    try {
      if (errors && typeof errors.getRecentLogs === 'function') {
        const recentErrors = errors.getRecentLogs(5);
        latestActivity = recentErrors.map(e => ({
          type: 'error',
          message: `${e.context || 'Error'}: ${e.message}`,
          timestamp: e.timestamp
        }));
      }
    } catch {}

    if (latestActivity.length === 0) {
      latestActivity.push({
        type: 'info',
        message: 'System operating normally. All core services active.',
        timestamp: new Date().toISOString()
      });
    }

    return res.json({
      success: true,
      stats: {
        botStatus: isReady ? 'Online' : 'Offline',
        ping,
        ramUsageMB,
        systemRamUsedPct,
        cpuLoad,
        databaseStatus: dbStatus,
        databaseSizeMB: dbSizeMB,
        discordConnection: isReady ? 'Connected' : 'Disconnected',
        nodeVersion: process.version,
        botVersion: '1.0.0',
        apiVersion: config.apiVersion || 'v1',
        guildCount,
        userCount,
        uptimeSeconds: Math.floor(process.uptime()),
        clientUptime: client && client.uptime ? Math.floor(client.uptime / 1000) : 0,
        latestActivity
      }
    });
  } catch (err) {
    console.error('[API stats error]', err);
    return res.json({
      success: false,
      message: err.message || 'Failed to retrieve bot metrics',
      data: {}
    });
  }
});

module.exports = router;
