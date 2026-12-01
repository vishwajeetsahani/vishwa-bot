/**
 * StatChannelService.js
 * -----------------------------------------------------------------------
 * Statistics Channel System Engine (Vishwa Bot Phase 5)
 *
 * Automatically creates and updates Discord voice/text channels with
 * live server metrics using single-scheduler batching, value-change
 * skip protection, and permission validation.
 * -----------------------------------------------------------------------
 */

const db = require('../../../utils/database');
const { ChannelType, PermissionsBitField } = require('discord.js');

// Default Pack Templates — v6.5: the user wants ONLY the total member
// count ("Members: N"). The other 11 stats (Humans, Bots, Online,
// Joined Today/Week/Month, Boosters, Boost Level, Highest Level,
// Active This Week, Level-Ups Today) are RETIRED — see RETIRED_STAT_TYPES
// below; reconcileStatPack deletes the bot-made channels for them.
const DEFAULT_PACK_TEMPLATES = [
  { statType: 'members', nameTemplate: '👥 Members: {members}', channelType: 'GUILD_VOICE', position: 0 }
];

// Stat types the bot used to create, now retired (v6.5). Kept only so
// reconcileStatPack can find and delete the channels already in the live
// server. Never create channels for these again.
const RETIRED_STAT_TYPES = [
  'humans', 'bots', 'online',
  'joins_today', 'joins_week', 'joins_month',
  'boosters', 'boost_level', 'highest_level',
  'active_users', 'level_ups_today'
];

// Normalized label for each stat, used to recognise an already-existing
// stat channel in the guild BY ITS NAME (not by the DB): a stat channel
// is named "<icon> <Label>: <value>", e.g. "👥 Members: 4" or
// "📆 Joined Today: 0". The label is the part before the ':'.
// The retired labels are kept ONLY so the v6.5 cleanup can find and
// delete the old channels — they are never created again.
const STAT_TYPE_LABELS = {
  members: 'members',
  humans: 'humans',
  bots: 'bots',
  online: 'online',
  joins_today: 'joined-today',
  joins_week: 'joined-this-week',
  joins_month: 'joined-this-month',
  boosters: 'boosters',
  boost_level: 'boost-level',
  highest_level: 'highest-level',
  active_users: 'active-this-week',
  level_ups_today: 'level-ups-today'
};

// Per-guild in-memory lock so two concurrent ensureDefaultPack calls
// (startup + dashboard, or a double ready event) can never both see an
// empty DB and both create a pack. Calls chain instead of racing.
const _packLocks = new Map();

function statLabelOfChannelName(name) {
  if (!name || typeof name !== 'string') return '';
  const { normalizeChannelName } = require('../../../utils/channelLock');
  return normalizeChannelName(name.split(':')[0]);
}

class StatChannelService {
  // -----------------------------------------------------------------------
  // Permission Checker
  // -----------------------------------------------------------------------

  checkPermissions(guild) {
    if (!guild || !guild.members || !guild.members.me) {
      return { valid: false, reason: 'Guild or Bot Member unavailable' };
    }
    const me = guild.members.me;
    const required = [
      PermissionsBitField.Flags.ManageChannels,
      PermissionsBitField.Flags.ViewChannel,
      PermissionsBitField.Flags.Connect
    ];
    const missing = required.filter(p => !me.permissions.has(p));
    if (missing.length > 0) {
      return { valid: false, reason: `Missing required permissions: ${missing.join(', ')}` };
    }
    return { valid: true };
  }

  // -----------------------------------------------------------------------
  // Metrics & Placeholder Resolution Engine
  // -----------------------------------------------------------------------

  evaluatePlaceholders(guild, nameTemplate) {
    if (!nameTemplate) return 'Stat Channel';
    if (!guild) return nameTemplate;

    const guildId = guild.id;
    const nowMs = Date.now();
    const oneDayAgo = new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
    const oneWeekAgo = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
    const oneMonthAgo = new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString();
    const oneYearAgo = new Date(nowMs - 365 * 24 * 60 * 60 * 1000).toISOString();

    // Guild Members breakdown
    const totalMembers = guild.memberCount || 0;
    const cachedMembers = guild.members?.cache;
    const botCount = cachedMembers ? (typeof cachedMembers.filter === 'function' ? cachedMembers.filter(m => m.user?.bot).size : Array.from(cachedMembers.values()).filter(m => m.user?.bot).length) : 0;
    const humanCount = Math.max(0, totalMembers - botCount);

    const onlineCount = cachedMembers
      ? (typeof cachedMembers.filter === 'function'
          ? cachedMembers.filter(m => m.presence && m.presence.status !== 'offline').size
          : Array.from(cachedMembers.values()).filter(m => m.presence && m.presence.status !== 'offline').length)
      : 0;

    // Join Stats
    let joinsToday = 0, joinsWeek = 0, joinsMonth = 0, joinsYear = 0;
    if (cachedMembers) {
      cachedMembers.forEach(m => {
        if (!m.joinedTimestamp) return;
        const joinedDate = new Date(m.joinedTimestamp).toISOString();
        if (joinedDate >= oneDayAgo) joinsToday++;
        if (joinedDate >= oneWeekAgo) joinsWeek++;
        if (joinedDate >= oneMonthAgo) joinsMonth++;
        if (joinedDate >= oneYearAgo) joinsYear++;
      });
    }

    // Server Date & Attributes
    const createdDate = guild.createdTimestamp ? new Date(guild.createdTimestamp).toLocaleDateString() : 'N/A';
    const boostCount = guild.premiumSubscriptionCount || 0;
    const boostLevel = guild.premiumTier || 0;
    const roleCount = guild.roles?.cache?.size || 0;
    const channelCount = guild.channels?.cache?.size || 0;
    const emojiCount = guild.emojis?.cache?.size || 0;
    const stickerCount = guild.stickers?.cache?.size || 0;

    // Database Aggregates (Economy, XP, Moderation, Orders)
    let coins = 0, shopPurchasesToday = 0, richestUser = 'N/A', txToday = 0;
    let highestLevel = 1, totalXp = 0, activeUsers = 0, levelUpsToday = 0;
    let warnings = 0, bans = 0, timeouts = 0, openTickets = 0;

    try {
      // Economy
      const ecoRes = db.sqlite.prepare('SELECT COALESCE(SUM(coins), 0) as total FROM economy WHERE guild_id = ?').get(guildId);
      coins = ecoRes ? ecoRes.total : 0;

      const shopRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM guild_orders WHERE guild_id = ? AND date(purchased_at) = date('now')").get(guildId);
      shopPurchasesToday = shopRes ? shopRes.cnt : 0;

      const richestRow = db.sqlite.prepare('SELECT user_id, (coins + bank) as tot FROM economy WHERE guild_id = ? ORDER BY tot DESC LIMIT 1').get(guildId);
      richestUser = richestRow ? richestRow.user_id : 'N/A';

      const txRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM economy_transactions WHERE guild_id = ? AND date(created_at) = date('now')").get(guildId);
      txToday = txRes ? txRes.cnt : 0;

      // XP & Levels
      const xpRes = db.sqlite.prepare('SELECT MAX(level) as maxLvl, COALESCE(SUM(xp), 0) as sumXp FROM levels WHERE guild_id = ?').get(guildId);
      if (xpRes) {
        highestLevel = xpRes.maxLvl || 1;
        totalXp = xpRes.sumXp || 0;
      }

      const activeRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM levels WHERE guild_id = ? AND date(updated_at) >= date('now', '-7 days')").get(guildId);
      activeUsers = activeRes ? activeRes.cnt : 0;

      const lvlUpRes = db.sqlite.prepare("SELECT COUNT(*) as cnt FROM levels WHERE guild_id = ? AND date(updated_at) = date('now')").get(guildId);
      levelUpsToday = lvlUpRes ? lvlUpRes.cnt : 0;

      // Moderation
      const warnRes = db.sqlite.prepare('SELECT COUNT(*) as cnt FROM warnings WHERE guild_id = ?').get(guildId);
      warnings = warnRes ? warnRes.cnt : 0;

      // Bans & Timeouts
      bans = guild.bans?.cache?.size || 0;
      if (cachedMembers) {
        timeouts = typeof cachedMembers.filter === 'function'
          ? cachedMembers.filter(m => m.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > nowMs).size
          : Array.from(cachedMembers.values()).filter(m => m.communicationDisabledUntilTimestamp && m.communicationDisabledUntilTimestamp > nowMs).length;
      }

      // Open Tickets
      if (guild.channels?.cache) {
        const cCache = guild.channels.cache;
        openTickets = typeof cCache.filter === 'function'
          ? cCache.filter(c => c.name && c.name.startsWith('ticket-')).size
          : Array.from(cCache.values()).filter(c => c.name && c.name.startsWith('ticket-')).length;
      }
    } catch (dbErr) {
      console.error('[StatChannelService evaluatePlaceholders] Error fetching DB metrics:', dbErr);
    }

    // Placeholders mapping dictionary
    const replacements = {
      '{members}': totalMembers.toLocaleString(),
      '{humans}': humanCount.toLocaleString(),
      '{bots}': botCount.toLocaleString(),
      '{online}': onlineCount.toLocaleString(),
      '{joins_today}': joinsToday.toLocaleString(),
      '{joins_week}': joinsWeek.toLocaleString(),
      '{joins_month}': joinsMonth.toLocaleString(),
      '{joins_year}': joinsYear.toLocaleString(),
      '{leaves_today}': '0',
      '{leaves_week}': '0',
      '{leaves_month}': '0',
      '{created_date}': createdDate,
      '{boost_count}': boostCount.toString(),
      '{boost_level}': boostLevel.toString(),
      '{role_count}': roleCount.toString(),
      '{channel_count}': channelCount.toString(),
      '{emoji_count}': emojiCount.toString(),
      '{sticker_count}': stickerCount.toString(),
      '{coins}': coins.toLocaleString(),
      '{shop_purchases_today}': shopPurchasesToday.toString(),
      '{richest_user}': richestUser,
      '{tx_today}': txToday.toString(),
      '{highest_level}': highestLevel.toString(),
      '{total_xp}': totalXp.toLocaleString(),
      '{active_users}': activeUsers.toString(),
      '{level_ups_today}': levelUpsToday.toString(),
      '{warnings}': warnings.toString(),
      '{bans}': bans.toString(),
      '{timeouts}': timeouts.toString(),
      '{open_tickets}': openTickets.toString(),
      '{closed_tickets_today}': '0'
    };

    let result = nameTemplate;
    for (const [key, value] of Object.entries(replacements)) {
      result = result.replaceAll(key, value);
    }

    return result;
  }

  // -----------------------------------------------------------------------
  // Channel CRUD Operations
  // -----------------------------------------------------------------------

  listStatChannels(guildId) {
    return db.statChannels.list(guildId);
  }

  getStatChannel(guildId, id) {
    return db.statChannels.get(guildId, id);
  }

  async createStatChannel(guildId, data, client) {
    let createdDiscordChannelId = data.channelId || null;
    let formattedName = data.nameTemplate;

    if (client && client.guilds) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const permCheck = this.checkPermissions(guild);
        if (!permCheck.valid) {
          db.statChannels.logAction(guildId, 'PERMISSION_ERROR', { statType: data.statType, details: permCheck.reason });
          throw new Error(permCheck.reason);
        }

        formattedName = this.evaluatePlaceholders(guild, data.nameTemplate);
        const cType = data.channelType === 'GUILD_TEXT' ? ChannelType.GuildText : ChannelType.GuildVoice;

        const discordChannel = await guild.channels.create({
          name: formattedName,
          type: cType,
          parent: data.categoryId || null,
          position: parseInt(data.position) || 0,
          reason: 'Vishwa Bot Statistics Channel Creation'
        }).catch(err => {
          db.statChannels.logAction(guildId, 'FAILED', { statType: data.statType, details: `Discord channel creation failed: ${err.message}` });
          throw err;
        });

        if (discordChannel) {
          createdDiscordChannelId = discordChannel.id;
        }
      }
    }

    return db.statChannels.create(guildId, {
      ...data,
      channelId: createdDiscordChannelId,
      lastValue: formattedName
    });
  }

  // -----------------------------------------------------------------------
  // Pack reconciliation (v6.4) — the duplication fix.
  //
  // BUG (live 1 Dec 2026): every stat channel appeared TWICE. Root cause:
  // dedupe was DB-ONLY. ensureDefaultPack() created a pack whenever
  // guild_stat_channels was empty, and createDefaultPack() skipped only
  // statTypes already in the DB. The live DB was wiped on redeploy, so
  // the next boot saw an empty DB and created a SECOND full pack next to
  // the 12 channels still sitting in Discord — and the sweep worker only
  // renames channels that have a DB row, so the orphans were never
  // cleaned up either. Two concurrent ensures had the same race.
  //
  // Fix: reconcile against the REAL guild channels, not just the DB.
  // For each stat: adopt an existing channel with the right name (persist
  // its ID), create one only if none exists, and delete extras. A channel
  // is only ever deleted when we are sure the bot made it: it is a voice
  // channel whose name matches a known stat label AND (it lives in the
  // SERVER STATS category OR a DB row points at it). User-made channels
  // are never touched.
  // -----------------------------------------------------------------------

  /**
   * All voice channels in the guild whose name matches a stat type.
   * Oldest first (creation order), so the keeper is the original.
   */
  findStatChannelsByType(guild, statType) {
    const want = STAT_TYPE_LABELS[statType];
    if (!want || !guild || !guild.channels || !guild.channels.cache) return [];
    const cache = guild.channels.cache;
    const values = typeof cache.values === 'function' ? Array.from(cache.values()) : cache;
    const found = [];
    for (const ch of values) {
      if (!ch || ch.type !== ChannelType.GuildVoice) continue;
      if (statLabelOfChannelName(ch.name) === want) found.push(ch);
    }
    found.sort((a, b) => (a.createdTimestamp || 0) - (b.createdTimestamp || 0)
      || String(a.id).localeCompare(String(b.id)));
    return found;
  }

  /** Is this channel safe to delete as a duplicate? (Bot-made only.) */
  _isDeletableStatChannel(guild, channel, dbRows) {
    if (!channel || channel.type !== ChannelType.GuildVoice) return false;
    if (dbRows && dbRows.some(r => r.channelId === channel.id)) return true;
    const parent = channel.parentId
      ? (guild.channels.cache.get(channel.parentId) || null) : null;
    if (!parent) return false;
    const { normalizeChannelName } = require('../../../utils/channelLock');
    return normalizeChannelName(parent.name) === 'server-stats';
  }

  /** Find the SERVER STATS category (normalized name), creating it if needed. */
  async _resolveStatCategory(guild) {
    const { normalizeChannelName } = require('../../../utils/channelLock');
    const existingCategory = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && normalizeChannelName(c.name) === 'server-stats');
    if (existingCategory) return existingCategory.id;
    const category = await guild.channels.create({
      name: '📊 SERVER STATS',
      type: ChannelType.GuildCategory,
      position: 0,
      reason: 'Default Statistics Pack Category'
    }).catch(() => null);
    return category ? category.id : null;
  }

  /**
   * Reconcile one guild's stat pack against reality. Idempotent: safe to
   * run on every boot and twice in a row.
   * @returns {Promise<Array>} the DB rows created in this run (usually [])
   */
  async reconcileStatPack(guildId, client) {
    const guild = client?.guilds?.cache?.get(guildId) || null;
    const created = [];
    if (!guild) {
      // No live guild (e.g. dashboard call while the bot is down):
      // fall back to the old DB-only dedupe so rows can still be made.
      const existingTypes = new Set(db.statChannels.list(guildId).map(i => i.statType));
      for (const t of DEFAULT_PACK_TEMPLATES) {
        if (existingTypes.has(t.statType)) continue;
        try {
          created.push(await this.createStatChannel(guildId, {
            statType: t.statType, nameTemplate: t.nameTemplate,
            channelType: t.channelType, position: t.position,
            categoryId: null, refreshInterval: 300, enabled: true, autoUpdate: true
          }, client));
        } catch (err) {
          console.error(`[StatChannelService reconcile] Failed template ${t.statType}:`, err.message);
        }
      }
      // v6.5: drop DB rows for the retired stats even without a live
      // guild, so they can never be recreated or renamed by the sweep.
      for (const r of db.statChannels.list(guildId)) {
        if (r.statType === 'members') continue;
        try { db.statChannels.delete(guildId, r.id); } catch (e) { /* best effort */ }
      }
      return created;
    }

    const permCheck = this.checkPermissions(guild);
    if (!permCheck.valid) throw new Error(permCheck.reason);
    const categoryId = await this._resolveStatCategory(guild);

    const rows = db.statChannels.list(guildId);
    const rowsByType = new Map();
    for (const r of rows) {
      if (!rowsByType.has(r.statType)) rowsByType.set(r.statType, []);
      rowsByType.get(r.statType).push(r);
    }

    for (const t of DEFAULT_PACK_TEMPLATES) {
      const typeRows = rowsByType.get(t.statType) || [];
      const matching = this.findStatChannelsByType(guild, t.statType);

      // Keeper: prefer a DB row whose channel still exists, else the
      // oldest matching channel in Discord.
      let keeper = null;
      for (const r of typeRows) {
        const ch = r.channelId ? guild.channels.cache.get(r.channelId) : null;
        if (ch && matching.some(m => m.id === ch.id)) { keeper = ch; break; }
      }
      if (!keeper && matching.length > 0) keeper = matching[0];

      // Delete extra Discord channels for this stat (duplicates only).
      for (const ch of matching) {
        if (keeper && ch.id === keeper.id) continue;
        if (!this._isDeletableStatChannel(guild, ch, typeRows)) continue;
        try {
          await ch.delete('Vishwa Bot duplicate stat channel cleanup');
          console.log(`[StatChannelService] Deleted duplicate ${t.statType} channel ${ch.id} (${ch.name})`);
          db.statChannels.logAction(guildId, 'DUPLICATE_REMOVED', { channelId: ch.id, statType: t.statType, details: `Removed duplicate stat channel "${ch.name}"` });
        } catch (err) {
          console.error(`[StatChannelService] Failed to delete duplicate ${t.statType} channel ${ch.id}:`, err.message);
        }
      }

      // Drop extra / stale DB rows for this stat, keeping the keeper's row.
      for (const r of typeRows) {
        if (keeper && r.channelId === keeper.id) continue;
        try { db.statChannels.delete(guildId, r.id); } catch (e) { /* best effort */ }
      }

      if (keeper) {
        // Exactly one DB row must point at the keeper (adopt it if the
        // DB lost the row, e.g. after a DB wipe on redeploy).
        const keeperRow = typeRows.find(r => r.channelId === keeper.id);
        if (!keeperRow) {
          const adopted = db.statChannels.create(guildId, {
            statType: t.statType, channelId: keeper.id,
            nameTemplate: t.nameTemplate, channelType: t.channelType,
            categoryId, position: t.position,
            refreshInterval: 300, enabled: true, autoUpdate: true,
            lastValue: keeper.name
          });
          console.log(`[StatChannelService] Adopted existing ${t.statType} channel ${keeper.id} (${keeper.name})`);
        }
        continue;
      }

      // Nothing exists anywhere — create it.
      try {
        const item = await this.createStatChannel(guildId, {
          statType: t.statType,
          nameTemplate: t.nameTemplate,
          channelType: t.channelType,
          position: t.position,
          categoryId: categoryId,
          refreshInterval: 300,
          enabled: true,
          autoUpdate: true
        }, client);
        created.push(item);
      } catch (err) {
        console.error(`[StatChannelService reconcile] Failed template ${t.statType}:`, err.message);
      }
    }

    // v6.5 — RETIRED STATS CLEANUP. The user wants ONLY the Members
    // channel. Delete the bot-made channels for the 11 retired stats
    // that are still sitting in the live server, and drop their DB rows.
    // A channel is only deleted when the bot made it: its name matches a
    // retired stat label AND (it lives in the SERVER STATS category OR a
    // DB row points at it). A user-made channel — e.g. one named
    // "Online: 0" outside the SERVER STATS category — is never touched.
    // #member-stats (text), #welcome and #farewell are text channels, so
    // they are never matched here anyway (voice only).
    for (const statType of RETIRED_STAT_TYPES) {
      const typeRows = rowsByType.get(statType) || [];
      for (const ch of this.findStatChannelsByType(guild, statType)) {
        if (!this._isDeletableStatChannel(guild, ch, typeRows)) continue;
        try {
          await ch.delete('Vishwa Bot retired stat channel cleanup — only the Members channel is kept');
          console.log(`[StatChannelService] Deleted retired ${statType} channel ${ch.id} (${ch.name})`);
          db.statChannels.logAction(guildId, 'RETIRED_REMOVED', { channelId: ch.id, statType, details: `Removed retired stat channel "${ch.name}" (only Members is kept)` });
        } catch (err) {
          console.error(`[StatChannelService] Failed to delete retired ${statType} channel ${ch.id}:`, err.message);
        }
      }
      for (const r of typeRows) {
        try { db.statChannels.delete(guildId, r.id); } catch (e) { /* best effort */ }
      }
    }

    return created;
  }

  async createDefaultPack(guildId, client) {
    const created = await this._reconcileLocked(guildId, client);
    db.statChannels.logAction(guildId, 'DEFAULT_PACK_CREATED', { details: `Reconciled default statistics pack, created ${created.length} channel(s)` });
    return created;
  }

  /**
   * v6: make sure the default stat pack exists for a guild. Runs the
   * reconcile on every boot (via utils/startupSync.js): adopts channels
   * that already exist, creates missing ones, deletes duplicates.
   * Serialized per guild so concurrent calls can never both create.
   * @returns {Promise<number>} number of channels created (0 if already set up)
   */
  async ensureDefaultPack(guildId, client) {
    try {
      const created = await this._reconcileLocked(guildId, client);
      if (created.length > 0) {
        console.log(`[StatChannelService] Auto-created default stat pack (${created.length} channels) for guild ${guildId}`);
      }
      return created.length;
    } catch (err) {
      console.error(`[StatChannelService] Auto-create default pack failed for guild ${guildId}:`, err.message);
      return 0;
    }
  }

  /** Serialize reconcile runs per guild (in-memory lock). */
  async _reconcileLocked(guildId, client) {
    const prev = _packLocks.get(guildId) || Promise.resolve();
    const run = prev.catch(() => {}).then(() => this.reconcileStatPack(guildId, client));
    _packLocks.set(guildId, run);
    try {
      return await run;
    } finally {
      if (_packLocks.get(guildId) === run) _packLocks.delete(guildId);
    }
  }

  async updateStatChannel(guildId, id, updates, client) {
    const current = db.statChannels.get(guildId, id);
    if (!current) throw new Error('Stat channel configuration not found');

    if (client && client.guilds && current.channelId) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const discordChannel = guild.channels.cache.get(current.channelId);
        if (discordChannel) {
          const newTemplate = updates.nameTemplate !== undefined ? updates.nameTemplate : current.nameTemplate;
          const formattedName = this.evaluatePlaceholders(guild, newTemplate);

          if (formattedName !== current.lastValue) {
            await discordChannel.setName(formattedName, 'Vishwa Bot Stat Channel Template Update').catch(() => null);
            updates.lastValue = formattedName;
            updates.lastUpdatedAt = new Date().toISOString();
          }
        }
      }
    }

    return db.statChannels.update(guildId, id, updates);
  }

  async deleteStatChannel(guildId, id, client) {
    const current = db.statChannels.get(guildId, id);
    if (!current) return false;

    if (client && client.guilds && current.channelId) {
      const guild = client.guilds.cache.get(guildId);
      if (guild) {
        const discordChannel = guild.channels.cache.get(current.channelId);
        if (discordChannel) {
          await discordChannel.delete('Vishwa Bot Stat Channel Deletion').catch(() => null);
        }
      }
    }

    return db.statChannels.delete(guildId, id);
  }

  async duplicateStatChannel(guildId, id, client) {
    const current = db.statChannels.get(guildId, id);
    if (!current) throw new Error('Stat channel configuration not found');

    return this.createStatChannel(guildId, {
      statType: current.statType,
      nameTemplate: `${current.nameTemplate} (Copy)`,
      channelType: current.channelType,
      categoryId: current.categoryId,
      position: current.position + 1,
      refreshInterval: current.refreshInterval,
      enabled: current.enabled,
      autoUpdate: current.autoUpdate
    }, client);
  }

  listLogs(guildId, limit = 50) {
    return db.statChannels.listLogs(guildId, limit);
  }

  // -----------------------------------------------------------------------
  // Batch Worker & Rate Limit Protection Engine
  // -----------------------------------------------------------------------

  startSchedulerWorker(client) {
    const { scheduler } = require('../../../utils/container');
    if (!scheduler) return;

    // Run central sweep worker every 30 seconds
    scheduler.schedule('stat-channels-worker', 30 * 1000, async () => {
      await this.processSweepWorker(client).catch(err => {
        console.error('[StatChannelService processSweepWorker] Error:', err);
      });
    }, false);
  }

  async processSweepWorker(client) {
    if (!client || !client.guilds) return;

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const configs = db.statChannels.list(guildId);
        if (!configs || configs.length === 0) continue;

        const now = Date.now();

        for (const item of configs) {
          if (!item.enabled || !item.autoUpdate || !item.channelId) continue;
          // v6.5: only the current pack (Members) is ever renamed. A
          // leftover row for a retired stat must not resurrect it.
          if (!DEFAULT_PACK_TEMPLATES.some(t => t.statType === item.statType)) continue;

          const lastUpdatedMs = item.lastUpdatedAt ? new Date(item.lastUpdatedAt).getTime() : 0;
          const intervalMs = (item.refreshInterval || 300) * 1000;

          if (now - lastUpdatedMs < intervalMs) continue; // Not due yet

          const discordChannel = guild.channels.cache.get(item.channelId);
          if (!discordChannel) continue;

          const formattedName = this.evaluatePlaceholders(guild, item.nameTemplate);

          // VALUE-CHANGE PROTECTION: Do not rename if value hasn't changed!
          if (formattedName === item.lastValue && formattedName === discordChannel.name) {
            // Update last_updated_at in DB without calling Discord API
            db.statChannels.update(guildId, item.id, { lastUpdatedAt: new Date().toISOString() });
            continue;
          }

          // Value changed! Execute Discord API rename with error boundary
          try {
            await discordChannel.setName(formattedName, 'Vishwa Bot Auto-Stat Update');
            db.statChannels.update(guildId, item.id, {
              lastValue: formattedName,
              lastUpdatedAt: new Date().toISOString()
            });
            db.statChannels.logAction(guildId, 'UPDATED', {
              channelId: item.channelId,
              statType: item.statType,
              details: `Auto-updated channel name to "${formattedName}"`
            });
          } catch (apiErr) {
            console.error(`[StatChannelService worker] Rate limit or API error on channel ${item.channelId}:`, apiErr.message);
            db.statChannels.logAction(guildId, 'FAILED', {
              channelId: item.channelId,
              statType: item.statType,
              details: `Failed to rename channel: ${apiErr.message}`
            });
          }
        }
      } catch (gErr) {
        console.error(`[StatChannelService worker] Guild ${guildId} error:`, gErr);
      }
    }
  }
}

module.exports = { StatChannelService: new StatChannelService() };
