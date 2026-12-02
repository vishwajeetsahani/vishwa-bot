/**
 * discordBackup.js
 * -----------------------------------------------------------------------
 * Discord Database Backup & Restore (Vishwa Bot v6.22).
 *
 * THE PROBLEM: Wispbyte's GitHub deploy replaces the server files with a
 * fresh copy of the repo on every push ("Pull · Install · Restart"). The
 * deploy "downloads the project files without the .git directory"
 * (Wispbyte community/docs), so anything NOT in the repo — data/vishwa.db
 * and the local backups/ folder — is wiped on every redeploy. Wispbyte
 * offers no persistent volume / preserve-files option on the free tier,
 * and its free snapshots run only once every 14 days (too coarse).
 * The bot therefore lost ALL economy, quests, settings and verified
 * members on every deploy.
 *
 * THE FIX: the database itself lives in Discord, in a private channel
 * only the server owner and the bot can see:
 *
 *   1. BOOT RESTORE (before database.init, via the Discord REST API —
 *      no gateway login needed): if the local data/vishwa.db is missing,
 *      empty or corrupt, the bot downloads the newest backup attachment
 *      that actually contains data, verifies it (sha256 + it opens as a
 *      real SQLite DB with user data), and writes it into place. If the
 *      local DB is fine, no network call is made at all. If no usable
 *      backup exists, boot continues fresh exactly as before — restore
 *      NEVER throws and NEVER blocks boot.
 *
 *   2. HOURLY UPLOAD (after login): every hour the bot flushes the DB to
 *      disk and uploads it as an attachment to the backup channel, with
 *      the sha256 in the message text. Only the newest 3 backup messages
 *      are kept. Uploads are skipped when the file is unchanged, and —
 *      critically — an EMPTY local DB is never uploaded while a good
 *      backup exists (otherwise a failed restore could poison the chain
 *      with an empty DB and the next wipe would restore the empty one).
 *
 *   3. SHUTDOWN UPLOAD: on SIGTERM/SIGINT (what Docker/Wispbyte sends
 *      on stop/restart) the bot flushes and uploads one last backup,
 *      capped at 8 seconds so shutdown never hangs.
 *
 * CHANNEL: a dedicated private text channel named "vishwa-backups"
 * (created as "🔒┃vishwa-backups", @everyone denied, owner + bot only).
 * If the bot cannot create it, it falls back to #admin-log and logs a
 * warning; if that is missing too, Discord backups are disabled and the
 * bot keeps working with local backups only.
 *
 * TO START TRULY FRESH: delete the backup messages in #vishwa-backups
 * first — otherwise the next boot will restore the latest one. The bot
 * never deletes the channel itself.
 *
 * v6.25 adds manual controls on top of the automatic system (see
 * §32): an admin-only /backup command with `now` (upload immediately)
 * and `status` (what is backed up, when the next upload is due).
 * Both reuse the same upload/status functions below — no second
 * upload path, no second copy of the verify logic.
 *
 * Env: VISHWA_BACKUP_GUILD_ID (optional) pins which guild holds the
 * backup channel; otherwise the guild with the most members is used.
 * -----------------------------------------------------------------------
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  REST,
  Routes,
  ChannelType,
  PermissionsBitField,
} = require('discord.js');
const { normalizeChannelName, findChannelByName } = require('./channelLock');
const scheduler = require('./scheduler');

const WORKSPACE_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(WORKSPACE_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'vishwa.db');
const BACKUP_DIR = path.join(WORKSPACE_DIR, 'backups'); // local 6h backups (utils/backupManager.js)
const BACKUP_CHANNEL_NAME = 'vishwa-backups';
const BACKUP_CHANNEL_DISPLAY = '🔒┃vishwa-backups';
const BACKUP_MARKER = '🗄️ VISHWA-DB-BACKUP';
const KEEP_BACKUPS = 3;
const UPLOAD_INTERVAL_MS = 60 * 60 * 1000;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // Discord bot upload limit

let cachedChannelId = null;
let lastUploadedSha = null;
let uploadInFlight = false;
// v6.25: last upload attempt (any reason: hourly / shutdown / manual),
// so /backup status can say what happened last. Never null after the
// first upload attempt; the authoritative "last backup" still comes
// from the backup channel history, not from this.
let lastUploadAttempt = null;

// Test seam: lets the harness inject a fake REST client. Production
// always uses the real one.
let restFactory = () => new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function formatTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

async function loadSqlJs() {
  const initSqlJs = require('sql.js');
  return initSqlJs();
}

/**
 * Open a DB buffer with sql.js and report what is inside.
 * Returns { ok, tableCount, hasRealData }. hasRealData is true only when
 * the DB holds actual user data (economy accounts, levels or verified
 * members) — a freshly-seeded schema alone does NOT count, so an empty
 * backup can never be mistaken for a good one.
 */
async function verifyDbBuffer(SQL, buffer) {
  let db = null;
  try {
    if (!buffer || buffer.length === 0) return { ok: false, tableCount: 0, hasRealData: false };
    db = new SQL.Database(buffer);
    const tables = db.exec("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'");
    const tableCount = tables.length && tables[0].values.length ? tables[0].values[0][0] : 0;
    if (tableCount === 0) return { ok: false, tableCount: 0, hasRealData: false };

    const countRows = (table) => {
      try {
        const res = db.exec(`SELECT COUNT(*) AS n FROM ${table}`);
        return res.length && res[0].values.length ? res[0].values[0][0] : 0;
      } catch {
        return 0;
      }
    };
    const realData = countRows('economy') + countRows('levels') + countRows('verified_members');
    return { ok: true, tableCount, hasRealData: realData > 0 };
  } catch {
    return { ok: false, tableCount: 0, hasRealData: false };
  } finally {
    try { if (db) db.close(); } catch { /* ignore */ }
  }
}

/** Status of the local DB file (before database.init runs). */
async function localDbStatus() {
  try {
    if (!fs.existsSync(DB_PATH)) return { exists: false, size: 0, ok: false, tableCount: 0, hasRealData: false };
    const buffer = fs.readFileSync(DB_PATH);
    const SQL = await loadSqlJs();
    const info = await verifyDbBuffer(SQL, buffer);
    return { exists: true, size: buffer.length, ...info };
  } catch (err) {
    return { exists: false, size: 0, ok: false, tableCount: 0, hasRealData: false, error: err.message };
  }
}

/** Does the LIVE database hold real user data? (runtime guard) */
function localDbHasRealData() {
  try {
    const database = require('./database');
    if (!database || !database.sqlite || !database.sqlite.db) return false;
    const countRows = (table) => {
      try {
        const row = database.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
        return row && typeof row.n === 'number' ? row.n : 0;
      } catch {
        return 0;
      }
    };
    return countRows('economy') + countRows('levels') + countRows('verified_members') > 0;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------
// BOOT RESTORE (REST only — no gateway login needed)
// ---------------------------------------------------------------------

async function findBackupChannelViaRest(rest) {
  const guilds = await rest.get(Routes.userGuilds());
  if (!Array.isArray(guilds)) return null;
  for (const guild of guilds) {
    try {
      const channels = await rest.get(Routes.guildChannels(guild.id));
      if (!Array.isArray(channels)) continue;
      const found = channels.find(
        (ch) => ch && ch.type === ChannelType.GuildText && normalizeChannelName(ch.name) === BACKUP_CHANNEL_NAME
      );
      if (found) return { guildId: guild.id, channelId: found.id };
    } catch (err) {
      console.warn(`[DiscordBackup] Could not list channels for guild ${guild.id}:`, err.message);
    }
  }
  return null;
}

async function downloadBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Restore the local DB from the newest usable Discord backup, if the
 * local DB is missing, empty or corrupt. NEVER throws — on any failure
 * it returns { restored: false } and the bot boots fresh as before.
 */
async function restoreFromDiscordIfNeeded() {
  try {
    const local = await localDbStatus();
    if (local.exists && local.ok && local.tableCount > 0) {
      return { restored: false, reason: 'local-db-ok' };
    }

    const token = process.env.DISCORD_TOKEN;
    if (!token) return { restored: false, reason: 'no-token' };

    // A slow/unreachable Discord API must never stall boot.
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ __timeout: true }), 15000));
    const attempt = (async () => {
      const SQL = await loadSqlJs();
      const rest = restFactory();
      const found = await findBackupChannelViaRest(rest);
      if (!found) return { restored: false, reason: 'no-backup-channel' };

      const messages = await rest.get(Routes.channelMessages(found.channelId), {
        query: new URLSearchParams({ limit: '25' }),
      });
      if (!Array.isArray(messages) || messages.length === 0) {
        return { restored: false, reason: 'no-backup-messages' };
      }

      // Newest first. Only accept a backup that verifies AND holds real
      // user data; an empty/corrupt backup is skipped, never restored.
      for (const msg of messages) {
        try {
          if (!msg || typeof msg.content !== 'string' || !msg.content.includes(BACKUP_MARKER)) continue;
          const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];
          const file = attachments.find((a) => a && typeof a.filename === 'string' && a.filename.endsWith('.db'));
          if (!file || !file.url) continue;

          const buffer = await downloadBuffer(file.url);
          const shaMatch = msg.content.match(/sha256:([0-9a-f]{64})/);
          if (shaMatch && sha256(buffer) !== shaMatch[1]) {
            console.warn(`[DiscordBackup] Backup message ${msg.id} failed sha256 check — skipping.`);
            continue;
          }
          const info = await verifyDbBuffer(SQL, buffer);
          if (!info.ok || !info.hasRealData) {
            console.warn(`[DiscordBackup] Backup message ${msg.id} has no usable user data — skipping.`);
            continue;
          }

          if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
          const tmpPath = `${DB_PATH}.tmp`;
          fs.writeFileSync(tmpPath, buffer);
          fs.renameSync(tmpPath, DB_PATH);
          lastUploadedSha = shaMatch ? shaMatch[1] : sha256(buffer);
          console.log(`[DiscordBackup] Restored database from Discord backup (message ${msg.id}, ${buffer.length} bytes, ${info.tableCount} tables).`);
          return { restored: true, messageId: msg.id, guildId: found.guildId, bytes: buffer.length, tables: info.tableCount };
        } catch (err) {
          console.warn(`[DiscordBackup] Skipping backup message ${msg && msg.id}:`, err.message);
        }
      }
      return { restored: false, reason: 'no-usable-backup' };
    })();

    const result = await Promise.race([attempt, timeout]);
    if (result && result.__timeout) {
      console.warn('[DiscordBackup] Restore timed out after 15s — booting fresh.');
      return { restored: false, reason: 'timeout' };
    }
    return result;
  } catch (err) {
    console.warn('[DiscordBackup] Restore check failed, booting fresh:', err.message);
    return { restored: false, reason: `error:${err.message}` };
  }
}

// ---------------------------------------------------------------------
// RUNTIME BACKUP (logged-in client)
// ---------------------------------------------------------------------

function pickTargetGuild(client) {
  try {
    const pinned = process.env.VISHWA_BACKUP_GUILD_ID;
    if (pinned) {
      const g = client.guilds.cache.get(pinned);
      if (g) return g;
    }
    const guilds = Array.from(client.guilds.cache.values());
    if (guilds.length === 0) return null;
    guilds.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
    return guilds[0];
  } catch {
    return null;
  }
}

async function ensureBackupChannel(client) {
  if (cachedChannelId) {
    try {
      const ch = await client.channels.fetch(cachedChannelId);
      if (ch) return ch;
    } catch { /* fall through and re-resolve */ }
    cachedChannelId = null;
  }

  const guild = pickTargetGuild(client);
  if (!guild) {
    console.warn('[DiscordBackup] No guild available for backups.');
    return null;
  }

  try {
    await guild.channels.fetch();
  } catch { /* cache may already be enough */ }

  let channel = findChannelByName(guild, BACKUP_CHANNEL_NAME);
  if (channel) {
    cachedChannelId = channel.id;
    return channel;
  }

  // Create a dedicated private channel: owner + bot only.
  try {
    channel = await guild.channels.create({
      name: BACKUP_CHANNEL_DISPLAY,
      type: ChannelType.GuildText,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionsBitField.Flags.ViewChannel],
        },
        {
          id: guild.ownerId,
          allow: [PermissionsBitField.Flags.ViewChannel],
        },
        {
          id: client.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.AttachFiles,
            PermissionsBitField.Flags.ManageMessages,
          ],
        },
      ],
    });
    console.log(`[DiscordBackup] Created private backup channel #${channel.name} in ${guild.name}.`);
    cachedChannelId = channel.id;
    return channel;
  } catch (err) {
    console.warn('[DiscordBackup] Could not create backup channel, falling back to #admin-log:', err.message);
  }

  const adminLog = findChannelByName(guild, 'admin-log');
  if (adminLog) {
    console.warn('[DiscordBackup] Backups will go to #admin-log (dedicated channel could not be created).');
    cachedChannelId = adminLog.id;
    return adminLog;
  }

  console.warn('[DiscordBackup] No backup channel available — Discord backups disabled.');
  return null;
}

async function latestBackupMessage(channel) {
  try {
    const fetched = await channel.messages.fetch({ limit: 25 });
    const list = Array.from(fetched.values())
      .filter((m) => m && typeof m.content === 'string' && m.content.includes(BACKUP_MARKER))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    if (list.length === 0) return null;
    const msg = list[0];
    const shaMatch = msg.content.match(/sha256:([0-9a-f]{64})/);
    return { message: msg, sha: shaMatch ? shaMatch[1] : null, all: list };
  } catch (err) {
    console.warn('[DiscordBackup] Could not read backup channel history:', err.message);
    return null;
  }
}

async function pruneOldBackups(channel, keepMessageIds = []) {
  try {
    const fetched = await channel.messages.fetch({ limit: 25 });
    const backups = Array.from(fetched.values())
      .filter((m) => m && typeof m.content === 'string' && m.content.includes(BACKUP_MARKER))
      .sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    const doomed = backups.slice(KEEP_BACKUPS).filter((m) => !keepMessageIds.includes(m.id));
    for (const msg of doomed) {
      try {
        await msg.delete();
      } catch (err) {
        console.warn(`[DiscordBackup] Could not delete old backup ${msg.id}:`, err.message);
      }
    }
    return doomed.length;
  } catch (err) {
    console.warn('[DiscordBackup] Prune failed:', err.message);
    return 0;
  }
}

/** One upload cycle. Never throws — returns a result object. */
async function uploadBackupInternal(client, reason = 'hourly') {
  if (uploadInFlight) return { ok: false, reason: 'already-running' };
  uploadInFlight = true;
  try {
    if (!client || typeof client.isReady !== 'function' || !client.isReady()) {
      return { ok: false, reason: 'client-not-ready' };
    }
    const database = require('./database');
    if (!database || !database.sqlite || !database.sqlite.db) {
      return { ok: false, reason: 'db-not-ready' };
    }

    // Flush the in-memory DB to disk first.
    try { database.sqlite.save(); } catch (err) {
      console.warn('[DiscordBackup] DB flush failed:', err.message);
    }
    if (!fs.existsSync(DB_PATH)) return { ok: false, reason: 'no-local-db' };
    const buffer = fs.readFileSync(DB_PATH);
    if (buffer.length === 0) return { ok: false, reason: 'local-db-empty' };
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      console.warn(`[DiscordBackup] DB is ${buffer.length} bytes — over Discord's ${MAX_ATTACHMENT_BYTES} upload limit, skipping.`);
      return { ok: false, reason: 'too-large' };
    }
    const sha = sha256(buffer);

    const channel = await ensureBackupChannel(client);
    if (!channel) return { ok: false, reason: 'no-channel' };

    const latest = await latestBackupMessage(channel);
    // Guard: never let an empty local DB poison the chain while a good
    // backup exists (e.g. boot restore failed and the DB is fresh).
    if (!localDbHasRealData() && latest) {
      console.warn('[DiscordBackup] Local DB holds no user data yet and a Discord backup exists — skipping upload to protect the chain.');
      return { ok: false, reason: 'local-db-empty' };
    }
    if (latest && latest.sha === sha) {
      lastUploadedSha = sha;
      return { ok: false, reason: 'unchanged' };
    }

    const filename = `vishwa-backup-${formatTimestamp()}.db`;
    const content = `${BACKUP_MARKER} — ${new Date().toISOString()} — ${buffer.length} bytes — sha256:${sha}`;
    const sent = await channel.send({
      content,
      files: [{ attachment: buffer, name: filename }],
    });
    lastUploadedSha = sha;
    const pruned = await pruneOldBackups(channel, [sent.id]);
    console.log(`[DiscordBackup] Uploaded database backup (${buffer.length} bytes, ${reason}, message ${sent.id}, pruned ${pruned}).`);
    return { ok: true, messageId: sent.id, bytes: buffer.length, sha, pruned };
  } catch (err) {
    console.error('[DiscordBackup] Upload failed:', err.message);
    return { ok: false, reason: `error:${err.message}` };
  } finally {
    uploadInFlight = false;
  }
}

/** Shutdown path: best-effort upload, never hangs past timeoutMs. */
async function uploadNow(client, timeoutMs = 8000) {
  try {
    return await Promise.race([
      uploadBackup(client, 'shutdown'),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: 'timeout' }), timeoutMs)),
    ]);
  } catch (err) {
    return { ok: false, reason: `error:${err.message}` };
  }
}

/**
 * Public upload entry point (v6.22 hourly/shutdown, v6.25 manual
 * /backup now). Same path, same message format, same pruning —
 * the wrapper only records the attempt for /backup status.
 * Never throws — returns a result object.
 */
async function uploadBackup(client, reason = 'hourly') {
  const attempt = { at: new Date(), ok: false, reason: 'unknown', bytes: null, sha: null };
  try {
    const result = await uploadBackupInternal(client, reason);
    attempt.ok = !!result.ok;
    attempt.reason = result.reason || (result.ok ? 'ok' : 'unknown');
    attempt.bytes = result.bytes || null;
    attempt.sha = result.sha || null;
    return result;
  } catch (err) {
    attempt.ok = false;
    attempt.reason = `error:${err.message}`;
    return { ok: false, reason: `error:${err.message}` };
  } finally {
    lastUploadAttempt = attempt;
  }
}

// ---------------------------------------------------------------------
// STATUS (v6.25 — /backup status; read-only, never creates anything)
// ---------------------------------------------------------------------

/**
 * Find the backup channel WITHOUT creating it (status must not have
 * side effects). Returns { channel, isFallback, guild } or null when
 * neither the dedicated channel nor the #admin-log fallback exists.
 * The guild is included so /backup status can say WHICH server the
 * backups live in — pickTargetGuild() picks the biggest guild when
 * VISHWA_BACKUP_GUILD_ID is not set, and that is not always the
 * user's own server (2 Dec 2026: the bot is in 3 guilds and
 * Vyntrix Plays has only 4 members).
 */
async function resolveBackupChannel(client) {
  const guild = pickTargetGuild(client);
  if (!guild) return null;
  try { await guild.channels.fetch(); } catch { /* cache may be enough */ }
  const dedicated = findChannelByName(guild, BACKUP_CHANNEL_NAME);
  if (dedicated) return { channel: dedicated, isFallback: false, guild };
  const adminLog = findChannelByName(guild, 'admin-log');
  if (adminLog) return { channel: adminLog, isFallback: true, guild };
  return null;
}

/** Newest local 6h backup file (utils/backupManager.js rotation). */
function getLocalBackupStatus() {
  try {
    if (!fs.existsSync(BACKUP_DIR)) {
      return { exists: false, count: 0, newestAt: null, newestName: null, newestBytes: null };
    }
    const files = fs.readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.db'))
      .map((f) => {
        const st = fs.statSync(path.join(BACKUP_DIR, f));
        return { name: f, mtime: st.mtime, size: st.size };
      })
      .sort((a, b) => b.mtime - a.mtime);
    if (files.length === 0) {
      return { exists: true, count: 0, newestAt: null, newestName: null, newestBytes: null };
    }
    return { exists: true, count: files.length, newestAt: files[0].mtime, newestName: files[0].name, newestBytes: files[0].size };
  } catch (err) {
    return { exists: false, count: 0, newestAt: null, newestName: null, newestBytes: null, error: err.message };
  }
}

/** When the hourly 'discord-db-backup' worker is next due, or null. */
function getNextUploadDue(now = new Date()) {
  try {
    const job = scheduler.list().find((j) => j.name === 'discord-db-backup');
    if (!job || !job.intervalMs) return null;
    const created = new Date(job.createdAt).getTime();
    const interval = job.intervalMs;
    if (!Number.isFinite(created) || interval <= 0) return null;
    const next = created + (Math.floor((now.getTime() - created) / interval) + 1) * interval;
    return new Date(next);
  } catch {
    return null;
  }
}

/**
 * Everything /backup status reports, in one object. Read-only: it
 * never creates the channel and never uploads anything.
 * lastBackup comes from the backup channel history (authoritative);
 * lastAttempt is the in-memory record of the most recent upload
 * attempt (hourly, shutdown or manual).
 */
async function getBackupStatus(client) {
  const local = getLocalBackupStatus();
  const nextDue = getNextUploadDue();
  const base = { local, nextDue, lastAttempt: lastUploadAttempt };
  if (!client || typeof client.isReady !== 'function' || !client.isReady()) {
    return { ...base, enabled: false, reason: 'client-not-ready', channelName: null, isFallback: false, lastBackup: null, keptCount: 0 };
  }
  const resolved = await resolveBackupChannel(client);
  if (!resolved) {
    return { ...base, enabled: false, reason: 'no-channel', channelName: null, isFallback: false, lastBackup: null, keptCount: 0 };
  }
  const { channel, isFallback, guild } = resolved;
  const latest = await latestBackupMessage(channel);
  let lastBackup = null;
  let keptCount = 0;
  if (latest) {
    keptCount = latest.all.length;
    const msg = latest.message;
    const sizeMatch = msg.content.match(/(\d[\d,]*)\s+bytes/);
    let size = sizeMatch ? parseInt(sizeMatch[1].replace(/,/g, ''), 10) : null;
    if (size === null && msg.attachments) {
      const first = Array.from(msg.attachments.values())[0];
      if (first && typeof first.size === 'number') size = first.size;
    }
    lastBackup = { time: new Date(msg.createdTimestamp), bytes: size, sha: latest.sha, messageId: msg.id };
  }
  return { ...base, enabled: true, reason: 'ok', channelName: channel.name, channelId: channel.id, isFallback, guildName: guild ? guild.name : null, guildId: guild ? guild.id : null, lastBackup, keptCount };
}

function startSchedulerWorker(client) {
  scheduler.schedule('discord-db-backup', UPLOAD_INTERVAL_MS, () => {
    uploadBackup(client, 'hourly').catch((err) => {
      console.error('[DiscordBackup] Scheduled upload error:', err.message);
    });
  }, false);
  console.log('[DiscordBackup] Hourly Discord backup worker started.');
}

module.exports = {
  restoreFromDiscordIfNeeded,
  uploadBackup,
  uploadNow,
  startSchedulerWorker,
  ensureBackupChannel,
  resolveBackupChannel,
  getBackupStatus,
  getLocalBackupStatus,
  getNextUploadDue,
  localDbStatus,
  verifyDbBuffer,
  localDbHasRealData,
  BACKUP_CHANNEL_NAME,
  BACKUP_MARKER,
  KEEP_BACKUPS,
  UPLOAD_INTERVAL_MS,
  _setRestFactory(fn) { restFactory = fn; },
  _resetForTests() { cachedChannelId = null; lastUploadedSha = null; uploadInFlight = false; lastUploadAttempt = null; },
};
