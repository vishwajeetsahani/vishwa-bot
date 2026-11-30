/**
 * api/routes/developer.js
 * -----------------------------------------------------------------------
 * Developer Diagnostics & Internal System Status API Endpoint
 * -----------------------------------------------------------------------
 */

const express = require('express');
const os = require('os');
const container = require('../../utils/container');
const eventBus = require('../../utils/eventBus');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

router.get('/diagnostics', authenticateToken, (req, res) => {
  try {
    const metrics = container.has('metrics') ? container.resolve('metrics') : null;
    const errors = container.has('errors') ? container.resolve('errors') : null;
    const cache = container.has('cache') ? container.resolve('cache') : null;

    const registeredServices = Array.from(container.services.keys());
    const memoryUsage = process.memoryUsage();

    return res.json({
      success: true,
      diagnostics: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: os.arch(),
        cpus: os.cpus().length,
        uptime: process.uptime(),
        memoryUsage: {
          rssMB: (memoryUsage.rss / 1024 / 1024).toFixed(2),
          heapTotalMB: (memoryUsage.heapTotal / 1024 / 1024).toFixed(2),
          heapUsedMB: (memoryUsage.heapUsed / 1024 / 1024).toFixed(2),
        },
        registeredServices,
        metrics: metrics ? metrics.getStats() : {},
        errorCount: errors ? errors.getLogs().length : 0,
        cacheKeys: cache ? cache.size || 0 : 0,
        environment: process.env.NODE_ENV || 'development'
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
