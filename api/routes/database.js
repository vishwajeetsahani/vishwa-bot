/**
 * api/routes/database.js
 * -----------------------------------------------------------------------
 * System Database Management REST API Route
 * Exposes status metrics, instant backup trigger, backup list, and restore.
 * -----------------------------------------------------------------------
 */

const express = require('express');
const path = require('path');
const fs = require('fs');

const router = express.Router({ mergeParams: true });
const database = require('../../utils/database');
const backupManager = require('../../utils/backupManager');
const { authenticateToken } = require('../middleware/auth');

/**
 * GET /api/v1/database - Database status & metrics
 */
router.get('/', authenticateToken, (req, res) => {
  try {
    const backups = backupManager.listBackups();

    const tables = [
      { name: 'guild_configs', label: 'Guild Configs' },
      { name: 'economy', label: 'Wallets & Balances' },
      { name: 'levels', label: 'User Levels & XP' },
      { name: 'guild_shop_items', label: 'Shop Items' },
      { name: 'guild_shop_categories', label: 'Shop Categories' },
      { name: 'guild_stat_channels', label: 'Stat Channels' },
      { name: 'guild_analytics_reports', label: 'Analytics Channels' },
      { name: 'guild_xp_settings', label: 'XP Settings' },
      { name: 'guild_economy_settings', label: 'Economy Settings' },
      { name: 'inventory', label: 'User Inventories' },
      { name: 'economy_transactions', label: 'Transactions' }
    ];

    const tableCounts = {};
    for (const t of tables) {
      try {
        const row = database.sqlite.db.exec(`SELECT COUNT(*) AS count FROM ${t.name}`);
        tableCounts[t.name] = row[0]?.values[0]?.[0] || 0;
      } catch (e) {
        tableCounts[t.name] = 0;
      }
    }

    const dbPath = path.join(__dirname, '..', '..', 'data', 'vishwa.db');
    let sizeBytes = 0;
    let lastSavedAt = new Date().toISOString();
    if (fs.existsSync(dbPath)) {
      const stats = fs.statSync(dbPath);
      sizeBytes = stats.size;
      lastSavedAt = stats.mtime.toISOString();
    }

    res.json({
      success: true,
      status: 'OPERATIONAL',
      persistenceMode: 'INSTANT_ATOMIC_DISK_PERSISTENCE',
      dbPath,
      sizeBytes,
      lastSavedAt,
      tableCounts,
      backupConfig: {
        autoBackupHours: 6,
        maxKeepCount: 20,
        totalBackups: backups.length,
        latestBackup: backups[0] || null
      }
    });
  } catch (err) {
    console.error('[API database status error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET /api/v1/database/backups - List all available backups
 */
router.get('/backups', authenticateToken, (req, res) => {
  try {
    const backups = backupManager.listBackups();
    res.json({
      success: true,
      count: backups.length,
      backups
    });
  } catch (err) {
    console.error('[API database backups list error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/database/backup - "Backup Now" trigger
 */
router.post('/backup', authenticateToken, (req, res) => {
  try {
    const backup = backupManager.createBackup('vishwa-manual');
    res.json({
      success: true,
      message: 'Database backup created successfully!',
      backup
    });
  } catch (err) {
    console.error('[API database backup create error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * POST /api/v1/database/restore - Safely restore a backup
 */
router.post('/restore', authenticateToken, async (req, res) => {
  try {
    const { filename } = req.body || {};
    if (!filename) {
      return res.status(400).json({ success: false, error: 'Backup filename is required.' });
    }

    const result = await backupManager.restoreBackup(filename);
    res.json({
      success: true,
      message: `Database successfully restored from "${filename}". A safety pre-restore backup was automatically created.`,
      result
    });
  } catch (err) {
    console.error('[API database restore error]', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
