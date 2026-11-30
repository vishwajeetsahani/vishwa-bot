/**
 * backupManager.js
 * -----------------------------------------------------------------------
 * Automatic & Manual Database Backup Manager (Vishwa Bot v2.0)
 *
 * Implements:
 *   - Scheduled 6-hour automatic backups
 *   - Rotation policy (keeps newest 20 backups, deletes older)
 *   - Pre-migration & pre-restore safety backups
 *   - Manual "Backup Now" trigger
 *   - Safe database restoration with atomic reload
 * -----------------------------------------------------------------------
 */

const path = require('path');
const fs = require('fs');

const WORKSPACE_DIR = path.join(__dirname, '..');
const BACKUP_DIR = path.join(WORKSPACE_DIR, 'backups');
const DATA_DIR = path.join(WORKSPACE_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'vishwa.db');

// Ensure backups directory exists
if (!fs.existsSync(BACKUP_DIR)) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

class BackupManager {
  constructor() {
    this.timer = null;
    this.intervalHours = 6;
    this.maxKeep = 20;
  }

  formatTimestamp(date = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const yyyy = date.getFullYear();
    const mm = pad(date.getMonth() + 1);
    const dd = pad(date.getDate());
    const hh = pad(date.getHours());
    const min = pad(date.getMinutes());
    const ss = pad(date.getSeconds());
    return `${yyyy}-${mm}-${dd}-${hh}-${min}-${ss}`;
  }

  createBackup(prefix = 'vishwa') {
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }

    // Force flush database in-memory buffer to disk before backing up
    try {
      const database = require('./database');
      if (database && database.sqlite && typeof database.sqlite.save === 'function') {
        database.sqlite.save();
      }
    } catch (e) {
      console.warn('[BackupManager] Database flush warning:', e.message);
    }

    const timestamp = this.formatTimestamp();
    const filename = `${prefix}-${timestamp}.db`;
    const targetPath = path.join(BACKUP_DIR, filename);

    if (fs.existsSync(DB_PATH)) {
      fs.copyFileSync(DB_PATH, targetPath);
    } else {
      try {
        const database = require('./database');
        if (database && database.sqlite && database.sqlite.db) {
          const data = database.sqlite.db.export();
          const buffer = Buffer.from(data);
          fs.writeFileSync(targetPath, buffer);
        } else {
          throw new Error(`Database file not found at ${DB_PATH}`);
        }
      } catch (err) {
        throw new Error(`Failed to create backup: ${err.message}`);
      }
    }

    // Enforce retention policy: keep newest 20 backups
    this.cleanupOldBackups();

    const stats = fs.statSync(targetPath);
    return {
      filename,
      filePath: targetPath,
      sizeBytes: stats.size,
      createdAt: new Date().toISOString()
    };
  }

  listBackups() {
    if (!fs.existsSync(BACKUP_DIR)) {
      return [];
    }

    const files = fs.readdirSync(BACKUP_DIR);
    const backups = [];

    for (const f of files) {
      if (!f.endsWith('.db')) continue;
      const fullPath = path.join(BACKUP_DIR, f);
      try {
        const stats = fs.statSync(fullPath);
        backups.push({
          filename: f,
          sizeBytes: stats.size,
          createdAt: stats.mtime.toISOString(),
          path: fullPath
        });
      } catch (e) {}
    }

    // Sort newest first
    backups.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return backups;
  }

  cleanupOldBackups(maxKeep = this.maxKeep) {
    const backups = this.listBackups();
    if (backups.length > maxKeep) {
      const toDelete = backups.slice(maxKeep);
      for (const b of toDelete) {
        try {
          fs.unlinkSync(b.path);
          console.log(`[BackupManager] Rotated out old backup: ${b.filename}`);
        } catch (err) {
          console.error(`[BackupManager] Error deleting old backup ${b.filename}:`, err.message);
        }
      }
    }
  }

  async restoreBackup(filename) {
    const backups = this.listBackups();
    const target = backups.find(b => b.filename === filename);
    if (!target) {
      throw new Error(`Backup file "${filename}" not found in backups directory.`);
    }

    // 1. Create a safety pre-restore backup first
    let preRestoreBackup = null;
    try {
      preRestoreBackup = this.createBackup('vishwa-pre-restore');
    } catch (e) {
      console.warn('[BackupManager] Safety pre-restore backup warning:', e.message);
    }

    // 2. Reset in-memory database reference so stale memory isn't flushed
    const database = require('./database');
    if (database.sqlite) {
      database.sqlite.db = null;
    }

    // 3. Copy the target backup to DB_PATH atomically via .tmp file
    const tmpDbPath = `${DB_PATH}.tmp`;
    fs.copyFileSync(target.path, tmpDbPath);
    fs.renameSync(tmpDbPath, DB_PATH);

    // 4. Re-initialize database from restored file
    await database.sqlite.init();

    return {
      success: true,
      restoredFrom: filename,
      preRestoreBackup: preRestoreBackup ? preRestoreBackup.filename : null,
      timestamp: new Date().toISOString()
    };
  }

  startAutoBackupWorker(intervalHours = 6) {
    this.intervalHours = intervalHours;
    if (this.timer) clearInterval(this.timer);

    const msInterval = this.intervalHours * 60 * 60 * 1000;

    // Run check: if no backup exists in last intervalHours, create initial backup
    const backups = this.listBackups();
    const now = Date.now();
    const newest = backups[0];
    if (!newest || (now - new Date(newest.createdAt).getTime() > msInterval)) {
      try {
        this.createBackup('vishwa-auto');
        console.log(`[BackupManager] Initial scheduled auto-backup created.`);
      } catch (err) {
        console.error('[BackupManager] Failed to create initial auto-backup:', err.message);
      }
    }

    this.timer = setInterval(() => {
      try {
        this.createBackup('vishwa-auto');
        console.log(`[BackupManager] 6-hour scheduled auto-backup created.`);
      } catch (err) {
        console.error('[BackupManager] Scheduled auto-backup error:', err.message);
      }
    }, msInterval);

    if (this.timer.unref) this.timer.unref();
  }
}

module.exports = new BackupManager();
// Harmless comment to trigger nodemon hot reload verification

