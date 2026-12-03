/**
 * database.js
 * -----------------------------------------------------------------------
 * SQLite Database Module (Vishwa Bot v2.0)
 *
 * Utilizes better-sqlite3 for high-performance synchronous operations.
 * Requirements met:
 *   - WAL mode enabled (journal_mode = WAL)
 *   - Foreign keys enforced
 *   - Compiled prepared statements cached
 *   - Transaction-safe updates
 *   - Repository pattern structure
 * -----------------------------------------------------------------------
 */

const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'vishwa.db');

// Ensure database directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

class LazyStatement {
  constructor(sql, wrapper) {
    this.sql = sql;
    this.wrapper = wrapper;
  }

  get(...args) {
    if (!this.wrapper.db) {
      throw new Error('Database is not initialized. Cannot execute queries.');
    }
    this.wrapper.tickQuery();
    const stmt = this.wrapper.db.prepare(this.sql);
    try {
      if (args.length > 0) {
        const bindParams = (args.length === 1 && typeof args[0] === 'object' && args[0] !== null && !Array.isArray(args[0]))
          ? args[0]
          : args;
        stmt.bind(bindParams);
      }
      const hasRow = stmt.step();
      if (!hasRow) {
        return undefined;
      }
      return stmt.getAsObject();
    } finally {
      stmt.free();
    }
  }

  all(...args) {
    if (!this.wrapper.db) {
      throw new Error('Database is not initialized. Cannot execute queries.');
    }
    this.wrapper.tickQuery();
    const stmt = this.wrapper.db.prepare(this.sql);
    try {
      if (args.length > 0) {
        const bindParams = (args.length === 1 && typeof args[0] === 'object' && args[0] !== null && !Array.isArray(args[0]))
          ? args[0]
          : args;
        stmt.bind(bindParams);
      }
      const results = [];
      while (stmt.step()) {
        results.push(stmt.getAsObject());
      }
      return results;
    } finally {
      stmt.free();
    }
  }

  run(...args) {
    if (!this.wrapper.db) {
      throw new Error('Database is not initialized. Cannot execute queries.');
    }
    this.wrapper.tickQuery();
    const stmt = this.wrapper.db.prepare(this.sql);
    // NOTE: read changes()/last_insert_rowid() BEFORE save() — sql.js
    // resets both to 0 when the DB is exported (save), so reading them
    // after save always returned {changes: 0, lastInsertRowid: 0}. That
    // silently broke every caller that checked res.changes (e.g.
    // QuestRepository.delete, and INSERT OR IGNORE dedup checks).
    let changes = 0;
    let lastInsertRowid = 0;
    try {
      if (args.length > 0) {
        const bindParams = (args.length === 1 && typeof args[0] === 'object' && args[0] !== null && !Array.isArray(args[0]))
          ? args[0]
          : args;
        stmt.bind(bindParams);
      }
      stmt.step();
      const changesRes = this.wrapper.db.exec('SELECT changes() AS changes, last_insert_rowid() AS lastId');
      changes = changesRes[0]?.values[0]?.[0] || 0;
      lastInsertRowid = changesRes[0]?.values[0]?.[1] || 0;
    } finally {
      stmt.free();
    }

    // Auto-save changes to disk
    this.wrapper.save();

    return {
      changes,
      lastInsertRowid
    };
  }
}

class SqlJsWrapper {
  constructor(dbPath) {
    this.dbPath = dbPath;
    this.db = null;
    this.inTransaction = false;
  }

  async init() {
    const initSqlJs = require('sql.js');
    const SQL = await initSqlJs();

    if (fs.existsSync(this.dbPath)) {
      // Trigger automatic pre-migration backup before initializing/migrating schema
      if (this.db) {
        try {
          const backupManager = require('./backupManager');
          backupManager.createBackup('vishwa-pre-migration');
        } catch (bErr) {
          console.warn('[Database] Pre-migration backup warning:', bErr.message);
        }
      }

      const buffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(buffer);
    } else {
      this.db = new SQL.Database();
      this.save();
    }

    // Enforce foreign key constraints
    this.db.exec('PRAGMA foreign_keys = ON');

    // Create database schema
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guild_configs (
        guild_id TEXT PRIMARY KEY NOT NULL,
        prefix TEXT DEFAULT '!',
        anti_link BOOLEAN DEFAULT 1,
        anti_invite BOOLEAN DEFAULT 1,
        anti_spam BOOLEAN DEFAULT 1,
        welcome_channel_id TEXT DEFAULT NULL,
        welcome_message TEXT DEFAULT '🎮 Welcome {user} to **{server}** — you''re member #{membercount}!
First: click ✅ Verify in <#1577318996716290179> to unlock the server, then pick your roles in <#1577389339581612163> and check <#1529121896602533888> for the latest MLBB leaks & events. GLHF! 🏆',
        goodbye_channel_id TEXT DEFAULT NULL,
        goodbye_message TEXT DEFAULT '👋 {user} left **{server}**. Thanks for being part of the squad — you''re always welcome back! We''re now at {membercount} members.',
        log_channel_id TEXT DEFAULT NULL,
        auto_role_id TEXT DEFAULT NULL,
        spam_threshold INTEGER DEFAULT 5,
        spam_interval INTEGER DEFAULT 5000,
        community_channel_id TEXT DEFAULT NULL,
        economy_log_channel_id TEXT DEFAULT NULL,
        economy_manager_role_id TEXT DEFAULT NULL,
        level_channel_id TEXT DEFAULT NULL,
        quest_channel_id TEXT DEFAULT NULL,
        achievement_channel_id TEXT DEFAULT NULL,
        event_channel_id TEXT DEFAULT NULL,
        rare_drop_channel_id TEXT DEFAULT NULL,
        shop_channel_id TEXT DEFAULT NULL,
        announcement_channel_id TEXT DEFAULT NULL,
        leaderboard_channel_id TEXT DEFAULT NULL,
        daily_channel_id TEXT DEFAULT NULL,
        daily_reminder_enabled BOOLEAN DEFAULT 1,
        daily_reminder_interval_minutes INTEGER DEFAULT 120,
        daily_reminder_message_id TEXT DEFAULT NULL,
        quest_nudge_message_id TEXT DEFAULT NULL,
        board_repost_last_at INTEGER DEFAULT NULL,
        admin_log_channel_id TEXT DEFAULT NULL,
        verify_channel_id TEXT DEFAULT NULL,
        verify_message_id TEXT DEFAULT NULL,
        role_pick_channel_id TEXT DEFAULT NULL,
        role_pick_message_id TEXT DEFAULT NULL,
        role_pick_message_id_games TEXT DEFAULT NULL,
        role_pick_message_id_mlbb TEXT DEFAULT NULL,
        role_pick_message_id_pings TEXT DEFAULT NULL,
        verification_enabled BOOLEAN DEFAULT 1,
        maintenance_mode BOOLEAN DEFAULT 0,
        badwords_enabled BOOLEAN DEFAULT 1,
        economy_activity_channel_id TEXT DEFAULT NULL,
        economy_activity_feed_enabled BOOLEAN DEFAULT 1,
        economy_activity_auto_repost BOOLEAN DEFAULT 0,
        economy_activity_repost_threshold INTEGER DEFAULT 25,
        economy_activity_delete_previous BOOLEAN DEFAULT 0,
        economy_activity_cache TEXT DEFAULT '[]',
        auto_delete_enabled BOOLEAN DEFAULT 0,
        auto_delete_delay INTEGER DEFAULT 30,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS warnings (
        warning_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        moderator_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS guild_plugins (
        guild_id TEXT NOT NULL,
        plugin_name TEXT NOT NULL,
        enabled BOOLEAN NOT NULL,
        PRIMARY KEY (guild_id, plugin_name),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS moderation_logs (
        log_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        action_type TEXT NOT NULL,
        moderator_id TEXT NOT NULL,
        target_id TEXT DEFAULT NULL,
        reason TEXT DEFAULT NULL,
        timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS guild_cards (
        guild_id TEXT PRIMARY KEY NOT NULL,
        welcome_theme TEXT DEFAULT 'minimal',
        welcome_bg_type TEXT DEFAULT 'theme',
        welcome_bg_value TEXT DEFAULT 'discord',
        welcome_custom_text TEXT DEFAULT 'Welcome to the server!',
        welcome_mode TEXT DEFAULT 'dark',
        welcome_card_config TEXT DEFAULT NULL,
        goodbye_theme TEXT DEFAULT 'minimal',
        goodbye_bg_type TEXT DEFAULT 'theme',
        goodbye_bg_value TEXT DEFAULT 'discord',
        goodbye_custom_text TEXT DEFAULT 'Hope to see you again!',
        goodbye_mode TEXT DEFAULT 'dark',
        goodbye_card_config TEXT DEFAULT NULL,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_warnings_guild_user ON warnings(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_warnings_timestamp ON warnings(timestamp);
      CREATE INDEX IF NOT EXISTS idx_moderation_logs_guild ON moderation_logs(guild_id);
      CREATE INDEX IF NOT EXISTS idx_guild_cards ON guild_cards(guild_id);

      CREATE TABLE IF NOT EXISTS users (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS economy (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        coins INTEGER DEFAULT 0,
        bank INTEGER DEFAULT 0,
        last_daily TEXT DEFAULT NULL,
        last_weekly TEXT DEFAULT NULL,
        last_monthly TEXT DEFAULT NULL,
        current_streak INTEGER DEFAULT 0,
        highest_streak INTEGER DEFAULT 0,
        daily_last_claim TEXT DEFAULT NULL,
        weekly_progress INTEGER DEFAULT 0,
        monthly_progress INTEGER DEFAULT 0,
        lifetime_daily_claims INTEGER DEFAULT 0,
        weekly_claimed BOOLEAN DEFAULT 0,
        monthly_claimed BOOLEAN DEFAULT 0,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS persistent_panels (
        guild_id TEXT NOT NULL,
        panel_type TEXT NOT NULL,
        channel_id TEXT,
        message_id TEXT,
        status TEXT DEFAULT '🔴 Missing',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, panel_type)
      );

      CREATE TABLE IF NOT EXISTS levels (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        xp INTEGER DEFAULT 0,
        level INTEGER DEFAULT 1,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS inventory (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        quantity INTEGER DEFAULT 1,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id, item_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS achievements (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        achievement_id TEXT NOT NULL,
        unlocked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id, achievement_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_users ON users(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_economy ON economy(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_levels ON levels(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_inventory ON inventory(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_achievements ON achievements(guild_id, user_id);

      CREATE TABLE IF NOT EXISTS economy_transactions (
        id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_before INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        transaction_type TEXT NOT NULL,
        source TEXT NOT NULL,
        reason TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_economy_transactions_guild_user ON economy_transactions(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_economy_transactions_created_at ON economy_transactions(created_at);

      CREATE TABLE IF NOT EXISTS level_role_rewards (
        guild_id TEXT NOT NULL,
        level INTEGER NOT NULL,
        role_id TEXT NOT NULL,
        PRIMARY KEY (guild_id, level),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_level_role_rewards ON level_role_rewards(guild_id, level);

      CREATE TABLE IF NOT EXISTS economy_logs (
        log_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        moderator_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        previous_value INTEGER NOT NULL,
        new_value INTEGER NOT NULL,
        action TEXT NOT NULL,
        reason TEXT DEFAULT NULL,
        timestamp DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_economy_logs_guild ON economy_logs(guild_id);

      CREATE TABLE IF NOT EXISTS notification_settings (
        guild_id TEXT NOT NULL,
        notification_type TEXT NOT NULL,
        enabled BOOLEAN DEFAULT 1,
        mention_type TEXT DEFAULT 'none',
        mention_role_id TEXT DEFAULT NULL,
        PRIMARY KEY (guild_id, notification_type),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_notification_settings ON notification_settings(guild_id);

      CREATE TABLE IF NOT EXISTS guild_economy_settings (
        guild_id TEXT PRIMARY KEY NOT NULL,
        enabled BOOLEAN DEFAULT 1,
        currency_name TEXT DEFAULT 'Coins',
        currency_symbol TEXT DEFAULT '🪙',
        starting_balance INTEGER DEFAULT 100,
        daily_reward INTEGER DEFAULT 250,
        weekly_reward INTEGER DEFAULT 1000,
        monthly_reward INTEGER DEFAULT 5000,
        max_wallet INTEGER DEFAULT 1000000,
        max_bank INTEGER DEFAULT 5000000,
        purchase_log_channel_id TEXT DEFAULT NULL,
        admin_alert_channel_id TEXT DEFAULT NULL,
        notify_server_owner BOOLEAN DEFAULT 1,
        notify_buyer BOOLEAN DEFAULT 1,
        enable_purchase_logs BOOLEAN DEFAULT 1,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS guild_vip_settings (
        guild_id TEXT PRIMARY KEY NOT NULL,
        vip_duration_days INTEGER DEFAULT 30,
        
        vip_role_id TEXT DEFAULT NULL,
        vip_price INTEGER DEFAULT 2000,
        vip_daily_bonus INTEGER DEFAULT 10,
        vip_weekly_bonus INTEGER DEFAULT 10,
        vip_monthly_bonus INTEGER DEFAULT 10,
        vip_enabled BOOLEAN DEFAULT 1,
        
        vip_plus_role_id TEXT DEFAULT NULL,
        vip_plus_price INTEGER DEFAULT 3500,
        vip_plus_daily_bonus INTEGER DEFAULT 15,
        vip_plus_weekly_bonus INTEGER DEFAULT 15,
        vip_plus_monthly_bonus INTEGER DEFAULT 15,
        vip_plus_enabled BOOLEAN DEFAULT 1,
        
        mvp_role_id TEXT DEFAULT NULL,
        mvp_price INTEGER DEFAULT 5000,
        mvp_daily_bonus INTEGER DEFAULT 20,
        mvp_weekly_bonus INTEGER DEFAULT 20,
        mvp_monthly_bonus INTEGER DEFAULT 20,
        mvp_enabled BOOLEAN DEFAULT 1,
        
        elite_role_id TEXT DEFAULT NULL,
        elite_price INTEGER DEFAULT 7500,
        elite_daily_bonus INTEGER DEFAULT 25,
        elite_weekly_bonus INTEGER DEFAULT 25,
        elite_monthly_bonus INTEGER DEFAULT 25,
        elite_enabled BOOLEAN DEFAULT 1,
        
        legend_role_id TEXT DEFAULT NULL,
        legend_price INTEGER DEFAULT 10000,
        legend_daily_bonus INTEGER DEFAULT 30,
        legend_weekly_bonus INTEGER DEFAULT 30,
        legend_monthly_bonus INTEGER DEFAULT 30,
        legend_enabled BOOLEAN DEFAULT 1,

        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_vip_memberships (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        vip_tier INTEGER NOT NULL,
        purchase_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expiration_date DATETIME NOT NULL,
        active_status BOOLEAN DEFAULT 1,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_vip_memberships_expiry ON user_vip_memberships(active_status, expiration_date);

      CREATE TABLE IF NOT EXISTS guild_shop_categories (
        category_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        icon TEXT DEFAULT '📦',
        color TEXT DEFAULT '#6366f1',
        display_order INTEGER DEFAULT 0,
        is_hidden BOOLEAN DEFAULT 0,
        enabled BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS guild_shop_items (
        item_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        price INTEGER NOT NULL DEFAULT 100,
        category TEXT DEFAULT 'General',
        category_id TEXT DEFAULT NULL,
        reward_type TEXT DEFAULT 'role',
        icon TEXT DEFAULT '📦',
        role_id TEXT DEFAULT NULL,
        stock INTEGER DEFAULT -1,
        image TEXT DEFAULT NULL,
        thumbnail TEXT DEFAULT NULL,
        rarity TEXT DEFAULT 'Common',
        item_type TEXT DEFAULT 'Permanent',
        discount INTEGER DEFAULT 0,
        badge TEXT DEFAULT NULL,
        duration INTEGER DEFAULT 0,
        unlimited_stock BOOLEAN DEFAULT 1,
        is_featured BOOLEAN DEFAULT 0,
        is_hidden BOOLEAN DEFAULT 0,
        limited_time BOOLEAN DEFAULT 0,
        start_date DATETIME DEFAULT NULL,
        end_date DATETIME DEFAULT NULL,
        refund_allowed BOOLEAN DEFAULT 1,
        requires_approval BOOLEAN DEFAULT 0,
        admin_notes TEXT DEFAULT NULL,
        sku TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS guild_orders (
        order_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        item_name TEXT NOT NULL,
        price INTEGER NOT NULL,
        reward_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        purchased_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        approved_by TEXT DEFAULT NULL,
        completed_at DATETIME DEFAULT NULL,
        rejection_reason TEXT DEFAULT NULL,
        delivery_data TEXT DEFAULT NULL,
        notes TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS store_audit_logs (
        log_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        target_id TEXT DEFAULT NULL,
        action TEXT NOT NULL,
        details TEXT DEFAULT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_guild_shop_categories ON guild_shop_categories(guild_id);
      CREATE INDEX IF NOT EXISTS idx_guild_shop_items ON guild_shop_items(guild_id);
      CREATE INDEX IF NOT EXISTS idx_guild_orders_guild ON guild_orders(guild_id);
      CREATE INDEX IF NOT EXISTS idx_guild_orders_user ON guild_orders(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_guild_orders_status ON guild_orders(guild_id, status);
      CREATE INDEX IF NOT EXISTS idx_store_audit_logs_guild ON store_audit_logs(guild_id);

      CREATE TABLE IF NOT EXISTS guild_xp_settings (
        guild_id TEXT PRIMARY KEY NOT NULL,
        enable_xp BOOLEAN DEFAULT 1,
        enable_coins BOOLEAN DEFAULT 1,
        coins_per_message_min INTEGER DEFAULT 1,
        coins_per_message_max INTEGER DEFAULT 1,
        xp_min INTEGER DEFAULT 15,
        xp_max INTEGER DEFAULT 25,
        message_cooldown INTEGER DEFAULT 60,
        daily_xp_limit INTEGER DEFAULT 0,
        daily_coin_limit INTEGER DEFAULT 0,
        min_message_length INTEGER DEFAULT 5,
        voice_xp_per_minute INTEGER DEFAULT 10,
        voice_coin_reward INTEGER DEFAULT 2,
        voice_cooldown INTEGER DEFAULT 60,
        voice_min_users INTEGER DEFAULT 2,
        voice_allow_deaf BOOLEAN DEFAULT 0,
        voice_allow_muted BOOLEAN DEFAULT 0,
        block_emoji_spam BOOLEAN DEFAULT 1,
        attachment_reward_mode TEXT DEFAULT 'IGNORE',
        command_reward_mode TEXT DEFAULT 'IGNORE',
        delete_rollback_window INTEGER DEFAULT 30,
        delete_rollback_enabled BOOLEAN DEFAULT 1,
        enable_level_up_notifications BOOLEAN DEFAULT 1,
        level_up_channel_id TEXT DEFAULT NULL,
        level_up_message TEXT DEFAULT '🎉 Congratulations {user}!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!',
        level_up_mention BOOLEAN DEFAULT 1,
        level_up_send_as_embed BOOLEAN DEFAULT 1,
        level_up_embed_color TEXT DEFAULT '#5865F2',
        level_up_embed_footer TEXT DEFAULT '🎉 Level Up • Vishwa Bot',
        level_up_show_timestamp BOOLEAN DEFAULT 1,
        level_up_show_server_icon BOOLEAN DEFAULT 1,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS xp_ignored_entities (
        id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS temp_role_grants (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_temp_role_grants_expiry ON temp_role_grants(expires_at);

      CREATE TABLE IF NOT EXISTS xp_multipliers (
        id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        multiplier_type TEXT NOT NULL,
        target_id TEXT DEFAULT NULL,
        label TEXT DEFAULT NULL,
        xp_multiplier REAL DEFAULT 1.0,
        coin_multiplier REAL DEFAULT 1.0,
        enabled BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS xp_level_rewards (
        id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        level INTEGER NOT NULL,
        reward_type TEXT NOT NULL,
        reward_value TEXT NOT NULL,
        description TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS xp_level_rewards_granted (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        reward_id TEXT NOT NULL,
        level INTEGER NOT NULL,
        granted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id, reward_id),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      -- YouTube auto-notifier (v6.11): video IDs already seen/posted.
      -- Global by video ID (one configured channel). A row is inserted
      -- BEFORE the video is posted, so a crash or re-scan can never
      -- duplicate a post. On the very first run the table is empty and
      -- the notifier seeds it silently (no posts) — only videos
      -- published after that seed get posted.
      CREATE TABLE IF NOT EXISTS posted_youtube_videos (
        video_id TEXT PRIMARY KEY NOT NULL,
        title TEXT DEFAULT NULL,
        published_at TEXT DEFAULT NULL,
        posted_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS xp_anti_farm_logs (
        log_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        channel_id TEXT DEFAULT NULL,
        reason TEXT NOT NULL,
        details TEXT DEFAULT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS xp_daily_stats (
        guild_id TEXT NOT NULL,
        date TEXT NOT NULL,
        coins_given INTEGER DEFAULT 0,
        xp_given INTEGER DEFAULT 0,
        messages_rewarded INTEGER DEFAULT 0,
        messages_ignored INTEGER DEFAULT 0,
        spam_blocked INTEGER DEFAULT 0,
        PRIMARY KEY (guild_id, date),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS xp_user_daily (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        date TEXT NOT NULL,
        xp_earned INTEGER DEFAULT 0,
        coins_earned INTEGER DEFAULT 0,
        PRIMARY KEY (guild_id, user_id, date),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_xp_ignored_guild ON xp_ignored_entities(guild_id);
      CREATE INDEX IF NOT EXISTS idx_xp_multipliers_guild ON xp_multipliers(guild_id);
      CREATE INDEX IF NOT EXISTS idx_xp_level_rewards_guild ON xp_level_rewards(guild_id, level);
      CREATE INDEX IF NOT EXISTS idx_xp_anti_farm_logs_guild ON xp_anti_farm_logs(guild_id);
      CREATE INDEX IF NOT EXISTS idx_xp_anti_farm_logs_user ON xp_anti_farm_logs(guild_id, user_id);

      CREATE TABLE IF NOT EXISTS guild_stat_channels (
        id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        stat_type TEXT NOT NULL,
        channel_id TEXT DEFAULT NULL,
        channel_type TEXT DEFAULT 'GUILD_VOICE',
        name_template TEXT NOT NULL,
        category_id TEXT DEFAULT NULL,
        position INTEGER DEFAULT 0,
        refresh_interval INTEGER DEFAULT 300,
        enabled BOOLEAN DEFAULT 1,
        auto_update BOOLEAN DEFAULT 1,
        last_value TEXT DEFAULT NULL,
        last_updated_at DATETIME DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS stat_channel_logs (
        log_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        action TEXT NOT NULL,
        channel_id TEXT DEFAULT NULL,
        stat_type TEXT DEFAULT NULL,
        details TEXT DEFAULT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_guild_stat_channels_guild ON guild_stat_channels(guild_id);
      CREATE INDEX IF NOT EXISTS idx_stat_channel_logs_guild ON stat_channel_logs(guild_id);

      CREATE TABLE IF NOT EXISTS guild_analytics_reports (
        guild_id TEXT PRIMARY KEY NOT NULL,
        enabled BOOLEAN DEFAULT 1,
        channel_id TEXT DEFAULT NULL,
        message_id TEXT DEFAULT NULL,
        status TEXT DEFAULT 'NOT_CREATED',
        update_mode TEXT DEFAULT 'edit',
        report_interval INTEGER DEFAULT 300,
        included_metrics TEXT DEFAULT '["members","humans","bots","online","joins_today","joins_3d","joins_7d","joins_14d","joins_30d","joins_45d","messages","voice","xp","coins","purchases","top_user"]',
        embed_title TEXT DEFAULT '📊 Server Analytics',
        embed_color TEXT DEFAULT '#5865F2',
        embed_footer TEXT DEFAULT '🎮 Live Server Analytics • Vishwa Bot',
        show_server_icon BOOLEAN DEFAULT 1,
        show_timestamp BOOLEAN DEFAULT 1,
        last_edited_at DATETIME DEFAULT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS analytics_report_logs (
        log_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        channel_id TEXT DEFAULT NULL,
        status TEXT NOT NULL,
        details TEXT DEFAULT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS guild_quests (
        quest_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT NULL,
        icon TEXT DEFAULT '🗺️',
        banner_image TEXT DEFAULT NULL,
        category TEXT DEFAULT 'General',
        quest_type TEXT DEFAULT 'Daily',
        objective_type TEXT DEFAULT 'message_count',
        custom_type TEXT DEFAULT NULL,
        target_value INTEGER DEFAULT 1,
        rewards TEXT DEFAULT '[]',
        start_date DATETIME DEFAULT NULL,
        end_date DATETIME DEFAULT NULL,
        cooldown INTEGER DEFAULT 0,
        repeatable BOOLEAN DEFAULT 1,
        max_completions INTEGER DEFAULT 0,
        enabled BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS user_quest_progress (
        id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        quest_id TEXT NOT NULL,
        current_progress INTEGER DEFAULT 0,
        completed BOOLEAN DEFAULT 0,
        completion_count INTEGER DEFAULT 0,
        last_completed_at DATETIME DEFAULT NULL,
        claimed BOOLEAN DEFAULT 0,
        claimed_at DATETIME DEFAULT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE,
        FOREIGN KEY (quest_id) REFERENCES guild_quests(quest_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_guild_quests_guild ON guild_quests(guild_id);
      CREATE INDEX IF NOT EXISTS idx_user_quest_progress_user ON user_quest_progress(guild_id, user_id);
      CREATE INDEX IF NOT EXISTS idx_user_quest_progress_quest ON user_quest_progress(guild_id, user_id, quest_id);

      -- v4: persistent voice sessions (survive bot restarts) + reaction
      -- dedup log for the Social React quest (one count per user/message).
      CREATE TABLE IF NOT EXISTS voice_sessions (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        PRIMARY KEY (guild_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS quest_reaction_log (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        message_id TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id, message_id)
      );

      CREATE TABLE IF NOT EXISTS guild_quest_settings (
        guild_id TEXT PRIMARY KEY NOT NULL,
        auto_generation BOOLEAN DEFAULT 1,
        daily_quest_count INTEGER DEFAULT 4,
        weekly_quest_count INTEGER DEFAULT 5,
        monthly_quest_count INTEGER DEFAULT 5,
        daily_reward_coins_min INTEGER DEFAULT 10,
        daily_reward_coins_max INTEGER DEFAULT 50,
        daily_reward_xp_min INTEGER DEFAULT 10,
        daily_reward_xp_max INTEGER DEFAULT 40,
        weekly_reward_coins_min INTEGER DEFAULT 150,
        weekly_reward_coins_max INTEGER DEFAULT 500,
        weekly_reward_xp_min INTEGER DEFAULT 100,
        weekly_reward_xp_max INTEGER DEFAULT 300,
        monthly_reward_coins_min INTEGER DEFAULT 500,
        monthly_reward_coins_max INTEGER DEFAULT 1500,
        monthly_reward_xp_min INTEGER DEFAULT 500,
        monthly_reward_xp_max INTEGER DEFAULT 1000,
        reset_hour INTEGER DEFAULT 0,
        enable_event_quests BOOLEAN DEFAULT 1,
        quest_channel_id TEXT DEFAULT NULL,
        quest_log_channel_id TEXT DEFAULT NULL,
        quest_panel_message_id TEXT DEFAULT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS quest_rotations (
        guild_id TEXT NOT NULL,
        rotation_type TEXT NOT NULL,
        last_reset DATETIME NOT NULL,
        next_reset DATETIME NOT NULL,
        PRIMARY KEY (guild_id, rotation_type),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS social_media_quests (
        guild_id TEXT NOT NULL,
        quest_type TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        enabled BOOLEAN DEFAULT 1,
        reward_coins INTEGER DEFAULT 200,
        target_url TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, quest_type),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS social_media_submissions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        quest_type TEXT NOT NULL,
        username TEXT NOT NULL,
        proof_url TEXT,
        status TEXT DEFAULT 'pending',
        moderator_id TEXT DEFAULT NULL,
        reason TEXT DEFAULT NULL,
        submitted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        reviewed_at DATETIME DEFAULT NULL,
        attachment_filename TEXT DEFAULT NULL,
        message_id TEXT DEFAULT NULL,
        UNIQUE(guild_id, user_id, quest_type),
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS pending_dm_sessions (
        user_id TEXT PRIMARY KEY,
        guild_id TEXT NOT NULL,
        quest_type TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_guild_quest_settings ON guild_quest_settings(guild_id);
      CREATE INDEX IF NOT EXISTS idx_quest_rotations ON quest_rotations(guild_id, rotation_type);
      CREATE INDEX IF NOT EXISTS idx_social_media_submissions ON social_media_submissions(guild_id, status);

      CREATE INDEX IF NOT EXISTS idx_analytics_report_logs_guild ON analytics_report_logs(guild_id);

      CREATE TABLE IF NOT EXISTS guild_shop_settings (
        guild_id TEXT PRIMARY KEY NOT NULL,
        public_purchase_feed BOOLEAN DEFAULT 0,
        purchase_feed_channel TEXT DEFAULT NULL,
        purchase_feed_style TEXT DEFAULT 'embed',
        show_purchaser_name BOOLEAN DEFAULT 1,
        show_purchased_item BOOLEAN DEFAULT 1,
        mention_purchaser BOOLEAN DEFAULT 0,
        include_timestamp BOOLEAN DEFAULT 1,
        auto_shop_refresh BOOLEAN DEFAULT 0,
        shop_refresh_mode TEXT DEFAULT 'purchases',
        purchase_threshold INTEGER DEFAULT 20,
        refresh_interval TEXT DEFAULT '30m',
        delete_previous_board BOOLEAN DEFAULT 0,
        pin_latest_board BOOLEAN DEFAULT 1,
        max_purchase_messages INTEGER DEFAULT 100,
        interaction_auto_cleanup INTEGER DEFAULT 0,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      -- v1 tables for the new economy slash commands (inventory/bank/trading/
      -- marketplace/achievements/lootbox/mail/pets/guild/leaderboard/give).
      -- Added 2026-11-30 alongside the new commands; all CREATE TABLE IF NOT
      -- EXISTS so existing databases pick them up on next boot.
      CREATE TABLE IF NOT EXISTS user_mail (
        mail_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        recipient_id TEXT NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        is_read BOOLEAN DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id, recipient_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_user_mail_recipient ON user_mail(guild_id, recipient_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_user_mail_sender ON user_mail(guild_id, sender_id, created_at);

      CREATE TABLE IF NOT EXISTS user_pets (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        pet_type TEXT NOT NULL,
        pet_name TEXT NOT NULL,
        happiness INTEGER DEFAULT 70,
        hunger INTEGER DEFAULT 80,
        last_fed_at DATETIME DEFAULT NULL,
        last_played_at DATETIME DEFAULT NULL,
        adopted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS clans (
        clan_id TEXT PRIMARY KEY NOT NULL,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT DEFAULT '',
        owner_id TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS clan_members (
        guild_id TEXT NOT NULL,
        clan_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT DEFAULT 'member',
        joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (guild_id, clan_id, user_id),
        FOREIGN KEY (clan_id) REFERENCES clans(clan_id) ON DELETE CASCADE,
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_clans_guild ON clans(guild_id, name);
      CREATE INDEX IF NOT EXISTS idx_clan_members_user ON clan_members(guild_id, user_id);

      CREATE TABLE IF NOT EXISTS lootbox_claims (
        guild_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        last_opened_at DATETIME DEFAULT NULL,
        PRIMARY KEY (guild_id, user_id),
        FOREIGN KEY (guild_id, user_id) REFERENCES users(guild_id, user_id) ON DELETE CASCADE
      );
    `);

    // Upgrade existing database if columns are missing
    try {
      this.db.exec('ALTER TABLE economy ADD COLUMN last_daily TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE economy ADD COLUMN current_streak INTEGER DEFAULT 0');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE economy ADD COLUMN highest_streak INTEGER DEFAULT 0');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN community_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_log_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_manager_role_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_analytics_reports ADD COLUMN message_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_analytics_reports ADD COLUMN status TEXT DEFAULT "NOT_CREATED"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_analytics_reports ADD COLUMN last_edited_at DATETIME DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_analytics_reports ADD COLUMN update_mode TEXT DEFAULT "edit"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_analytics_reports ADD COLUMN show_server_icon BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_analytics_reports ADD COLUMN show_timestamp BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN role_pick_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN role_pick_message_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN role_pick_message_id_games TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN role_pick_message_id_mlbb TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN role_pick_message_id_pings TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN level_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN quest_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN achievement_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN enable_level_up_notifications BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_message TEXT DEFAULT "🎉 Congratulations {user}! You reached **Level {level}**!"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_mention BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_send_as_embed BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_embed_color TEXT DEFAULT "#5865F2"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_embed_footer TEXT DEFAULT "🎉 Level Up • Vishwa Bot"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_show_timestamp BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_xp_settings ADD COLUMN level_up_show_server_icon BOOLEAN DEFAULT 1');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN event_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN rare_drop_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN shop_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN announcement_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN leaderboard_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN daily_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN admin_log_channel_id TEXT DEFAULT NULL');
    } catch (e) {}
    // v6.26: maintenance mode (notice for new joiners while the server
    // is being improved). Column also in the CREATE TABLE above; this
    // ALTER covers databases created before v6.26.
    try {
      this.db.exec('ALTER TABLE guild_configs ADD COLUMN maintenance_mode BOOLEAN DEFAULT 0');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE notification_settings ADD COLUMN mention_role_id TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_cards ADD COLUMN welcome_card_config TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_cards ADD COLUMN goodbye_card_config TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN image TEXT DEFAULT NULL');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN rarity TEXT DEFAULT "Common"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN item_type TEXT DEFAULT "Permanent"');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN discount INTEGER DEFAULT 0');
    } catch (e) {}
    try {
      this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN badge TEXT DEFAULT NULL');
    } catch (e) {}

    // Phase 3C Store Management Migrations
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN category_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN reward_type TEXT DEFAULT "role"'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN thumbnail TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN duration INTEGER DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN unlimited_stock BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN is_featured BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN is_hidden BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN limited_time BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN start_date DATETIME DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN end_date DATETIME DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN refund_allowed BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN requires_approval BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN admin_notes TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_items ADD COLUMN sku TEXT DEFAULT NULL'); } catch (e) {}

    try { this.db.exec('ALTER TABLE guild_economy_settings ADD COLUMN purchase_log_channel_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_economy_settings ADD COLUMN admin_alert_channel_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_economy_settings ADD COLUMN notify_server_owner BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_economy_settings ADD COLUMN notify_buyer BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_economy_settings ADD COLUMN enable_purchase_logs BOOLEAN DEFAULT 1'); } catch (e) {}

    // Quest System panel and logging migrations
    try { this.db.exec('ALTER TABLE guild_quest_settings ADD COLUMN quest_channel_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_quest_settings ADD COLUMN quest_log_channel_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_quest_settings ADD COLUMN quest_panel_message_id TEXT DEFAULT NULL'); } catch (e) {}

    // Social Media proof submissions new columns
    try { this.db.exec('ALTER TABLE social_media_submissions ADD COLUMN attachment_filename TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE social_media_submissions ADD COLUMN message_id TEXT DEFAULT NULL'); } catch (e) {}

    // QoL Update v1 Migrations
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN auto_delete_enabled BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN auto_delete_delay INTEGER DEFAULT 30'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN last_weekly TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN last_monthly TEXT DEFAULT NULL'); } catch (e) {}

    // Economy Activity Feed Migrations
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_activity_channel_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_activity_feed_enabled BOOLEAN DEFAULT 1'); } catch (e) {}

    // Shop Activity & Board Refresh Migrations
    try { this.db.exec('ALTER TABLE guild_orders ADD COLUMN purchase_message_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_shop_settings ADD COLUMN interaction_auto_cleanup INTEGER DEFAULT 0'); } catch (e) {}

    // Login Rewards and Activity Feed Auto Repost Migrations
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_activity_auto_repost BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_activity_repost_threshold INTEGER DEFAULT 25'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_activity_delete_previous BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN economy_activity_cache TEXT DEFAULT "[]"'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN daily_last_claim TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN weekly_progress INTEGER DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN monthly_progress INTEGER DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN lifetime_daily_claims INTEGER DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN weekly_claimed BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN monthly_claimed BOOLEAN DEFAULT 0'); } catch (e) {}
    try { this.db.exec('ALTER TABLE economy ADD COLUMN vip_tier INTEGER DEFAULT 0'); } catch (e) {}

    // v6.17: daily / quest reminder settings (ReminderService).
    // Defaults ON / every 120 minutes; per-guild toggle + interval.
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN daily_reminder_enabled BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN daily_reminder_interval_minutes INTEGER DEFAULT 120'); } catch (e) {}
    // v6.26: last daily-reminder message ID, so the next reminder can
    // delete the previous one first (at most one reminder visible).
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN daily_reminder_message_id TEXT DEFAULT NULL'); } catch (e) {}
    // v6.29: last quest-nudge message ID, same delete-previous pattern
    // as the daily reminder (the nudge was piling up every 2h in #quest).
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN quest_nudge_message_id TEXT DEFAULT NULL'); } catch (e) {}
    // v6.29: persistent board-message counts (BoardRepostService). The
    // v6.24 counter was in-memory, so every restart/deploy reset it to
    // 0 — with ~1 counted message per 2h it almost never reached 5
    // and the board never reposted. Counts now survive restarts.
    try { this.db.exec(`CREATE TABLE IF NOT EXISTS board_message_counts (guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, count INTEGER DEFAULT 0, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (guild_id, channel_id))`); } catch (e) {}
    // v6.38: timed giveaways (GiveawayService). The state lives in the
    // DB so a giveaway survives a bot restart/deploy — resumeAll() on
    // boot re-schedules the end timer for every active one.
    try { this.db.exec(`CREATE TABLE IF NOT EXISTS giveaways (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, message_id TEXT, prize TEXT NOT NULL, ends_at INTEGER NOT NULL, missions_required INTEGER NOT NULL DEFAULT 1, winners_count INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active', created_by TEXT, created_at INTEGER NOT NULL, ended_at INTEGER, winner_ids TEXT)`); } catch (e) {}
    try { this.db.exec(`CREATE TABLE IF NOT EXISTS giveaway_entries (giveaway_id TEXT NOT NULL, user_id TEXT NOT NULL, entered_at INTEGER NOT NULL, PRIMARY KEY (giveaway_id, user_id))`); } catch (e) {}
    // v6.19: board-repost last-run timestamp (BoardRepostService).
    // Epoch ms of the last sweep that reposted at least one board.
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN board_repost_last_at INTEGER DEFAULT NULL'); } catch (e) {}
    // v6.3: verification gate + bad-word filter columns for old DBs.
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN verify_channel_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN verify_message_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN verification_enabled BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_configs ADD COLUMN badwords_enabled BOOLEAN DEFAULT 1'); } catch (e) {}
    // v6.3: anti-link / anti-invite / anti-spam are ON by default now.
    // Existing guilds stored the old default 0 — turn them on once, so
    // the live server (DB wiped on redeploy) is protected without
    // anyone having to run /antilink etc. by hand.
    try { this.db.exec('UPDATE guild_configs SET anti_link = 1 WHERE anti_link = 0'); } catch (e) {}
    try { this.db.exec('UPDATE guild_configs SET anti_invite = 1 WHERE anti_invite = 0'); } catch (e) {}
    try { this.db.exec('UPDATE guild_configs SET anti_spam = 1 WHERE anti_spam = 0'); } catch (e) {}
    try { this.db.exec(`CREATE TABLE IF NOT EXISTS verified_members (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, verified_at DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (guild_id, user_id))`); } catch (e) {}

    // v6.2: daily quests 5 -> 4. New guilds get the new DEFAULT 4 above;
    // existing guilds stored the old default 5 — move those to 4 so the
    // next rotation generates 4. Guilds whose admin deliberately set a
    // different count (3, 6, ...) are untouched.
    try { this.db.exec('UPDATE guild_quest_settings SET daily_quest_count = 4 WHERE daily_quest_count = 5'); } catch (e) {}

    // v4: quest custom_type (was dropped on insert — custom quests could
    // never complete) + voice session / reaction-log tables for old DBs.
    try { this.db.exec('ALTER TABLE guild_quests ADD COLUMN custom_type TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec(`CREATE TABLE IF NOT EXISTS voice_sessions (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY (guild_id, user_id))`); } catch (e) {}
    try { this.db.exec(`CREATE TABLE IF NOT EXISTS quest_reaction_log (guild_id TEXT NOT NULL, user_id TEXT NOT NULL, message_id TEXT NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (guild_id, user_id, message_id))`); } catch (e) {}

    // VIP Settings Table Migrations
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_role_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_price INTEGER DEFAULT 2000'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_daily_bonus INTEGER DEFAULT 10'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_weekly_bonus INTEGER DEFAULT 10'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_monthly_bonus INTEGER DEFAULT 10'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_enabled BOOLEAN DEFAULT 1'); } catch (e) {}

    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_plus_role_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_plus_price INTEGER DEFAULT 3500'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_plus_daily_bonus INTEGER DEFAULT 15'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_plus_weekly_bonus INTEGER DEFAULT 15'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_plus_monthly_bonus INTEGER DEFAULT 15'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_plus_enabled BOOLEAN DEFAULT 1'); } catch (e) {}

    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN mvp_role_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN mvp_price INTEGER DEFAULT 5000'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN mvp_daily_bonus INTEGER DEFAULT 20'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN mvp_weekly_bonus INTEGER DEFAULT 20'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN mvp_monthly_bonus INTEGER DEFAULT 20'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN mvp_enabled BOOLEAN DEFAULT 1'); } catch (e) {}

    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN elite_role_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN elite_price INTEGER DEFAULT 7500'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN elite_daily_bonus INTEGER DEFAULT 25'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN elite_weekly_bonus INTEGER DEFAULT 25'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN elite_monthly_bonus INTEGER DEFAULT 25'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN elite_enabled BOOLEAN DEFAULT 1'); } catch (e) {}

    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN legend_role_id TEXT DEFAULT NULL'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN legend_price INTEGER DEFAULT 10000'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN legend_daily_bonus INTEGER DEFAULT 30'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN legend_weekly_bonus INTEGER DEFAULT 30'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN legend_monthly_bonus INTEGER DEFAULT 30'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN legend_enabled BOOLEAN DEFAULT 1'); } catch (e) {}
    try { this.db.exec('ALTER TABLE guild_vip_settings ADD COLUMN vip_duration_days INTEGER DEFAULT 30'); } catch (e) {}

    // Update default values of columns in guild_economy_settings table by recreating it
    try {
      const tableInfo = this.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='guild_economy_settings'").get();
      if (tableInfo && typeof tableInfo.sql === 'string' && tableInfo.sql.includes('DEFAULT 250')) {
        console.log('[Migration] Updating guild_economy_settings defaults on disk...');
        this.db.exec(`
          ALTER TABLE guild_economy_settings RENAME TO temp_guild_economy_settings;
          CREATE TABLE guild_economy_settings (
            guild_id TEXT PRIMARY KEY NOT NULL,
            enabled BOOLEAN DEFAULT 1,
            currency_name TEXT DEFAULT 'Coins',
            currency_symbol TEXT DEFAULT '🪙',
            starting_balance INTEGER DEFAULT 100,
            daily_reward INTEGER DEFAULT 100,
            weekly_reward INTEGER DEFAULT 750,
            monthly_reward INTEGER DEFAULT 3500,
            max_wallet INTEGER DEFAULT 1000000,
            max_bank INTEGER DEFAULT 5000000,
            purchase_log_channel_id TEXT DEFAULT NULL,
            admin_alert_channel_id TEXT DEFAULT NULL,
            notify_server_owner BOOLEAN DEFAULT 1,
            notify_buyer BOOLEAN DEFAULT 1,
            enable_purchase_logs BOOLEAN DEFAULT 1,
            FOREIGN KEY (guild_id) REFERENCES guild_configs(guild_id) ON DELETE CASCADE
          );
          INSERT OR IGNORE INTO guild_economy_settings SELECT * FROM temp_guild_economy_settings;
          DROP TABLE temp_guild_economy_settings;
        `);
        console.log('[Migration] guild_economy_settings table successfully recreated with new defaults!');
      }
    } catch (e) {
      console.error('[Migration] Failed to migrate guild_economy_settings defaults:', e);
    }

    try {
      this.db.exec('UPDATE guild_economy_settings SET daily_reward = 100 WHERE daily_reward = 250');
      this.db.exec('UPDATE guild_economy_settings SET weekly_reward = 750 WHERE weekly_reward = 1000');
      this.db.exec('UPDATE guild_economy_settings SET monthly_reward = 3500 WHERE monthly_reward = 5000');
    } catch (e) {}

    this.save();
  }

  exec(sql) {
    if (!this.db) throw new Error('Database is not initialized. Call init() first.');
    const res = this.db.exec(sql);
    if (!this.inTransaction) {
      this.save();
    }
    return res;
  }

  pragma(sql) {
    if (!this.db) throw new Error('Database is not initialized. Call init() first.');
    return this.db.exec(`PRAGMA ${sql}`);
  }

  prepare(sql) {
    return new LazyStatement(sql, this);
  }

  save() {
    if (this.inTransaction || !this.db) return;
    const data = this.db.export();
    const buffer = Buffer.from(data);
    const tmpPath = `${this.dbPath}.tmp`;
    
    let attempts = 0;
    const maxAttempts = 5;
    while (attempts < maxAttempts) {
      try {
        fs.writeFileSync(tmpPath, buffer);
        fs.renameSync(tmpPath, this.dbPath);
        return;
      } catch (err) {
        attempts++;
        if (attempts >= maxAttempts) {
          console.error(`[Database] Failed to write database after ${maxAttempts} attempts:`, err.message);
          throw err;
        }
        // Busy sleep for 10ms
        const start = Date.now();
        while (Date.now() - start < 10) {}
      }
    }
  }

  transaction(fn) {
    return (...args) => {
      const isNested = this.inTransaction;
      if (!isNested) {
        this.inTransaction = true;
        this.db.exec('BEGIN TRANSACTION');
      }
      try {
        const res = fn(...args);
        if (!isNested) {
          this.db.exec('COMMIT');
          this.inTransaction = false;
          this.save();
        }
        return res;
      } catch (err) {
        if (!isNested) {
          try {
            this.db.exec('ROLLBACK');
          } catch {}
          this.inTransaction = false;
        }
        throw err;
      }
    };
  }

  tickQuery() {
    const container = require('./container');
    if (container.has('metrics')) {
      container.resolve('metrics').incrementQueries();
    }
  }
}

const sqlite = new SqlJsWrapper(DB_PATH);

/**
 * Guild Config Repository
 */
class GuildConfigRepository {
  constructor(db) {
    this.db = db;
    // Prepare static prepared statements
    this.selectStmt = db.prepare('SELECT * FROM guild_configs WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_configs (guild_id) VALUES (?)');
    
    this.updatePrefix = db.prepare('UPDATE guild_configs SET prefix = ? WHERE guild_id = ?');
    this.updateAntiLink = db.prepare('UPDATE guild_configs SET anti_link = ? WHERE guild_id = ?');
    this.updateAntiInvite = db.prepare('UPDATE guild_configs SET anti_invite = ? WHERE guild_id = ?');
    this.updateAntiSpam = db.prepare('UPDATE guild_configs SET anti_spam = ? WHERE guild_id = ?');
    this.updateWelcomeChannel = db.prepare('UPDATE guild_configs SET welcome_channel_id = ? WHERE guild_id = ?');
    this.updateWelcomeMessage = db.prepare('UPDATE guild_configs SET welcome_message = ? WHERE guild_id = ?');
    this.updateGoodbyeChannel = db.prepare('UPDATE guild_configs SET goodbye_channel_id = ? WHERE guild_id = ?');
    this.updateGoodbyeMessage = db.prepare('UPDATE guild_configs SET goodbye_message = ? WHERE guild_id = ?');
    this.updateLogChannel = db.prepare('UPDATE guild_configs SET log_channel_id = ? WHERE guild_id = ?');
    this.updateAutoRole = db.prepare('UPDATE guild_configs SET auto_role_id = ? WHERE guild_id = ?');
    this.updateSpamSettings = db.prepare('UPDATE guild_configs SET spam_threshold = ?, spam_interval = ? WHERE guild_id = ?');
    this.updateCommunityChannel = db.prepare('UPDATE guild_configs SET community_channel_id = ? WHERE guild_id = ?');
    this.updateEconomyLogChannel = db.prepare('UPDATE guild_configs SET economy_log_channel_id = ? WHERE guild_id = ?');
    this.updateEconomyManagerRole = db.prepare('UPDATE guild_configs SET economy_manager_role_id = ? WHERE guild_id = ?');
    this.updateLevelChannel = db.prepare('UPDATE guild_configs SET level_channel_id = ? WHERE guild_id = ?');
    this.updateQuestChannel = db.prepare('UPDATE guild_configs SET quest_channel_id = ? WHERE guild_id = ?');
    this.updateAchievementChannel = db.prepare('UPDATE guild_configs SET achievement_channel_id = ? WHERE guild_id = ?');
    this.updateEventChannel = db.prepare('UPDATE guild_configs SET event_channel_id = ? WHERE guild_id = ?');
    this.updateRareDropChannel = db.prepare('UPDATE guild_configs SET rare_drop_channel_id = ? WHERE guild_id = ?');
    this.updateShopChannel = db.prepare('UPDATE guild_configs SET shop_channel_id = ? WHERE guild_id = ?');
    this.updateAnnouncementChannel = db.prepare('UPDATE guild_configs SET announcement_channel_id = ? WHERE guild_id = ?');
    this.updateLeaderboardChannel = db.prepare('UPDATE guild_configs SET leaderboard_channel_id = ? WHERE guild_id = ?');
    this.updateDailyChannel = db.prepare('UPDATE guild_configs SET daily_channel_id = ? WHERE guild_id = ?');
    this.updateDailyReminderEnabled = db.prepare('UPDATE guild_configs SET daily_reminder_enabled = ? WHERE guild_id = ?');
    this.updateDailyReminderInterval = db.prepare('UPDATE guild_configs SET daily_reminder_interval_minutes = ? WHERE guild_id = ?');
    this.updateDailyReminderMessage = db.prepare('UPDATE guild_configs SET daily_reminder_message_id = ? WHERE guild_id = ?');
    this.updateQuestNudgeMessage = db.prepare('UPDATE guild_configs SET quest_nudge_message_id = ? WHERE guild_id = ?');
    this.updateBoardRepostLastAt = db.prepare('UPDATE guild_configs SET board_repost_last_at = ? WHERE guild_id = ?');
    this.updateAdminLogChannel = db.prepare('UPDATE guild_configs SET admin_log_channel_id = ? WHERE guild_id = ?');
    this.updateVerifyChannel = db.prepare('UPDATE guild_configs SET verify_channel_id = ? WHERE guild_id = ?');
    this.updateVerifyMessage = db.prepare('UPDATE guild_configs SET verify_message_id = ? WHERE guild_id = ?');
    this.updateRolePickChannel = db.prepare('UPDATE guild_configs SET role_pick_channel_id = ? WHERE guild_id = ?');
    this.updateRolePickMessage = db.prepare('UPDATE guild_configs SET role_pick_message_id = ? WHERE guild_id = ?');
    this.updateRolePickMessageGames = db.prepare('UPDATE guild_configs SET role_pick_message_id_games = ? WHERE guild_id = ?');
    this.updateRolePickMessageMlbb = db.prepare('UPDATE guild_configs SET role_pick_message_id_mlbb = ? WHERE guild_id = ?');
    this.updateRolePickMessagePings = db.prepare('UPDATE guild_configs SET role_pick_message_id_pings = ? WHERE guild_id = ?');
    this.updateVerificationEnabled = db.prepare('UPDATE guild_configs SET verification_enabled = ? WHERE guild_id = ?');
    this.updateMaintenanceMode = db.prepare('UPDATE guild_configs SET maintenance_mode = ? WHERE guild_id = ?');
    this.updateBadwordsEnabled = db.prepare('UPDATE guild_configs SET badwords_enabled = ? WHERE guild_id = ?');
    this.updateAutoDeleteEnabled = db.prepare('UPDATE guild_configs SET auto_delete_enabled = ? WHERE guild_id = ?');
    this.updateAutoDeleteDelay = db.prepare('UPDATE guild_configs SET auto_delete_delay = ? WHERE guild_id = ?');
    this.updateEconomyActivityChannel = db.prepare('UPDATE guild_configs SET economy_activity_channel_id = ? WHERE guild_id = ?');
    this.updateEconomyActivityFeedEnabled = db.prepare('UPDATE guild_configs SET economy_activity_feed_enabled = ? WHERE guild_id = ?');
    this.updateEconomyActivityAutoRepost = db.prepare('UPDATE guild_configs SET economy_activity_auto_repost = ? WHERE guild_id = ?');
    this.updateEconomyActivityRepostThreshold = db.prepare('UPDATE guild_configs SET economy_activity_repost_threshold = ? WHERE guild_id = ?');
    this.updateEconomyActivityDeletePrevious = db.prepare('UPDATE guild_configs SET economy_activity_delete_previous = ? WHERE guild_id = ?');
    this.updateEconomyActivityCache = db.prepare('UPDATE guild_configs SET economy_activity_cache = ? WHERE guild_id = ?');
  }

  /**
   * Retrieves guild configuration, auto-creating a default entry if missing.
   * @param {string} guildId 
   * @returns {object}
   */
  get(guildId) {
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    return this.mapConfig(row);
  }

  /**
   * Updates partial guild settings inside a safe transaction.
   * @param {string} guildId 
   * @param {object} updates 
   * @returns {object} updated guild configuration
   */
  update(guildId, updates) {
    this.insertStmt.run(guildId);

    const transaction = this.db.transaction((guildId, updates) => {
      let totalChanges = 0;
      if (updates.prefix !== undefined) totalChanges += (this.updatePrefix.run(updates.prefix, guildId)?.changes || 0);
      if (updates.antiLink !== undefined) totalChanges += (this.updateAntiLink.run(updates.antiLink ? 1 : 0, guildId)?.changes || 0);
      if (updates.antiInvite !== undefined) totalChanges += (this.updateAntiInvite.run(updates.antiInvite ? 1 : 0, guildId)?.changes || 0);
      if (updates.antiSpam !== undefined) totalChanges += (this.updateAntiSpam.run(updates.antiSpam ? 1 : 0, guildId)?.changes || 0);
      if (updates.welcomeChannel !== undefined) totalChanges += (this.updateWelcomeChannel.run(updates.welcomeChannel, guildId)?.changes || 0);
      if (updates.welcomeMessage !== undefined) totalChanges += (this.updateWelcomeMessage.run(updates.welcomeMessage, guildId)?.changes || 0);
      if (updates.goodbyeChannel !== undefined) totalChanges += (this.updateGoodbyeChannel.run(updates.goodbyeChannel, guildId)?.changes || 0);
      if (updates.goodbyeMessage !== undefined) totalChanges += (this.updateGoodbyeMessage.run(updates.goodbyeMessage, guildId)?.changes || 0);
      if (updates.logChannel !== undefined) totalChanges += (this.updateLogChannel.run(updates.logChannel, guildId)?.changes || 0);
      if (updates.autoRole !== undefined) totalChanges += (this.updateAutoRole.run(updates.autoRole, guildId)?.changes || 0);
      if (updates.communityChannel !== undefined) totalChanges += (this.updateCommunityChannel.run(updates.communityChannel, guildId)?.changes || 0);
      if (updates.economyLogChannel !== undefined) totalChanges += (this.updateEconomyLogChannel.run(updates.economyLogChannel, guildId)?.changes || 0);
      if (updates.economyManagerRole !== undefined) totalChanges += (this.updateEconomyManagerRole.run(updates.economyManagerRole, guildId)?.changes || 0);
      if (updates.levelChannel !== undefined) totalChanges += (this.updateLevelChannel.run(updates.levelChannel, guildId)?.changes || 0);
      if (updates.questChannel !== undefined) totalChanges += (this.updateQuestChannel.run(updates.questChannel, guildId)?.changes || 0);
      if (updates.achievementChannel !== undefined) totalChanges += (this.updateAchievementChannel.run(updates.achievementChannel, guildId)?.changes || 0);
      if (updates.eventChannel !== undefined) totalChanges += (this.updateEventChannel.run(updates.eventChannel, guildId)?.changes || 0);
      if (updates.rareDropChannel !== undefined) totalChanges += (this.updateRareDropChannel.run(updates.rareDropChannel, guildId)?.changes || 0);
      if (updates.shopChannel !== undefined) totalChanges += (this.updateShopChannel.run(updates.shopChannel, guildId)?.changes || 0);
      if (updates.announcementChannel !== undefined) totalChanges += (this.updateAnnouncementChannel.run(updates.announcementChannel, guildId)?.changes || 0);
      if (updates.leaderboardChannel !== undefined) totalChanges += (this.updateLeaderboardChannel.run(updates.leaderboardChannel, guildId)?.changes || 0);
      if (updates.dailyChannel !== undefined) totalChanges += (this.updateDailyChannel.run(updates.dailyChannel, guildId)?.changes || 0);
      if (updates.dailyReminderEnabled !== undefined) totalChanges += (this.updateDailyReminderEnabled.run(updates.dailyReminderEnabled ? 1 : 0, guildId)?.changes || 0);
      if (updates.dailyReminderIntervalMinutes !== undefined) totalChanges += (this.updateDailyReminderInterval.run(Math.max(30, Math.min(1440, parseInt(updates.dailyReminderIntervalMinutes) || 120)), guildId)?.changes || 0);
      if (updates.dailyReminderMessageId !== undefined) totalChanges += (this.updateDailyReminderMessage.run(updates.dailyReminderMessageId, guildId)?.changes || 0);
      if (updates.questNudgeMessageId !== undefined) totalChanges += (this.updateQuestNudgeMessage.run(updates.questNudgeMessageId, guildId)?.changes || 0);
      if (updates.boardRepostLastAt !== undefined) totalChanges += (this.updateBoardRepostLastAt.run(updates.boardRepostLastAt, guildId)?.changes || 0);
      if (updates.adminLogChannel !== undefined) totalChanges += (this.updateAdminLogChannel.run(updates.adminLogChannel, guildId)?.changes || 0);
      if (updates.verifyChannel !== undefined) totalChanges += (this.updateVerifyChannel.run(updates.verifyChannel, guildId)?.changes || 0);
      if (updates.verifyMessageId !== undefined) totalChanges += (this.updateVerifyMessage.run(updates.verifyMessageId, guildId)?.changes || 0);
      if (updates.rolePickChannel !== undefined) totalChanges += (this.updateRolePickChannel.run(updates.rolePickChannel, guildId)?.changes || 0);
      if (updates.rolePickMessageId !== undefined) totalChanges += (this.updateRolePickMessage.run(updates.rolePickMessageId, guildId)?.changes || 0);
      if (updates.rolePickMessageGames !== undefined) totalChanges += (this.updateRolePickMessageGames.run(updates.rolePickMessageGames, guildId)?.changes || 0);
      if (updates.rolePickMessageMlbb !== undefined) totalChanges += (this.updateRolePickMessageMlbb.run(updates.rolePickMessageMlbb, guildId)?.changes || 0);
      if (updates.rolePickMessagePings !== undefined) totalChanges += (this.updateRolePickMessagePings.run(updates.rolePickMessagePings, guildId)?.changes || 0);
      if (updates.verificationEnabled !== undefined) totalChanges += (this.updateVerificationEnabled.run(updates.verificationEnabled ? 1 : 0, guildId)?.changes || 0);
      if (updates.maintenanceMode !== undefined) totalChanges += (this.updateMaintenanceMode.run(updates.maintenanceMode ? 1 : 0, guildId)?.changes || 0);
      if (updates.badwordsEnabled !== undefined) totalChanges += (this.updateBadwordsEnabled.run(updates.badwordsEnabled ? 1 : 0, guildId)?.changes || 0);
      if (updates.autoDeleteEnabled !== undefined) totalChanges += (this.updateAutoDeleteEnabled.run(updates.autoDeleteEnabled ? 1 : 0, guildId)?.changes || 0);
      if (updates.autoDeleteDelay !== undefined) totalChanges += (this.updateAutoDeleteDelay.run(updates.autoDeleteDelay, guildId)?.changes || 0);
      if (updates.economyActivityChannel !== undefined) totalChanges += (this.updateEconomyActivityChannel.run(updates.economyActivityChannel, guildId)?.changes || 0);
      if (updates.economyActivityFeedEnabled !== undefined) totalChanges += (this.updateEconomyActivityFeedEnabled.run(updates.economyActivityFeedEnabled ? 1 : 0, guildId)?.changes || 0);
      if (updates.economyActivityAutoRepost !== undefined) totalChanges += (this.updateEconomyActivityAutoRepost.run(updates.economyActivityAutoRepost ? 1 : 0, guildId)?.changes || 0);
      if (updates.economyActivityRepostThreshold !== undefined) totalChanges += (this.updateEconomyActivityRepostThreshold.run(updates.economyActivityRepostThreshold, guildId)?.changes || 0);
      if (updates.economyActivityDeletePrevious !== undefined) totalChanges += (this.updateEconomyActivityDeletePrevious.run(updates.economyActivityDeletePrevious ? 1 : 0, guildId)?.changes || 0);
      if (updates.economyActivityCache !== undefined) totalChanges += (this.updateEconomyActivityCache.run(updates.economyActivityCache, guildId)?.changes || 0);
      
      if (updates.spamThreshold !== undefined || updates.spamInterval !== undefined) {
        const current = this.get(guildId);
        const threshold = updates.spamThreshold !== undefined ? updates.spamThreshold : current.spamThreshold;
        const interval = updates.spamInterval !== undefined ? updates.spamInterval : current.spamInterval;
        totalChanges += (this.updateSpamSettings.run(threshold, interval, guildId)?.changes || 0);
      }

      console.log(`[TRACE_PERSISTENCE] Rows affected by update query:`, totalChanges);
    });

    transaction(guildId, updates);

    // Immediately query the database after update
    const rawRow = this.db.prepare('SELECT guild_id, announcement_channel_id, economy_log_channel_id, admin_log_channel_id, leaderboard_channel_id FROM guild_configs WHERE guild_id = ?').get(guildId);
    console.log(`[TRACE_PERSISTENCE] Raw Database Record:`);
    console.log(`  Guild ID:`, rawRow ? rawRow.guild_id : null);
    console.log(`  Announcement Channel ID:`, rawRow ? rawRow.announcement_channel_id : null);
    console.log(`  Economy Log Channel ID:`, rawRow ? rawRow.economy_log_channel_id : null);
    console.log(`  Admin Log Channel ID:`, rawRow ? rawRow.admin_log_channel_id : null);
    console.log(`  Leaderboard Channel ID:`, rawRow ? rawRow.leaderboard_channel_id : null);

    // Immediately reload the configuration
    const loadedConfig = this.get(guildId);
    console.log(`[TRACE_PERSISTENCE] Loaded configuration object:`, loadedConfig);

    return loadedConfig;
  }

  mapConfig(row) {
    if (!row) return null;
    return {
      prefix: row.prefix,
      antiLink: !!row.anti_link,
      antiInvite: !!row.anti_invite,
      antiSpam: !!row.anti_spam,
      welcomeChannel: row.welcome_channel_id,
      welcomeMessage: row.welcome_message,
      goodbyeChannel: row.goodbye_channel_id,
      goodbyeMessage: row.goodbye_message,
      logChannel: row.log_channel_id,
      autoRole: row.auto_role_id,
      spamThreshold: row.spam_threshold,
      spamInterval: row.spam_interval,
      communityChannel: row.community_channel_id,
      economyLogChannel: row.economy_log_channel_id,
      economyManagerRole: row.economy_manager_role_id,
      levelChannel: row.level_channel_id,
      questChannel: row.quest_channel_id,
      achievementChannel: row.achievement_channel_id,
      eventChannel: row.event_channel_id,
      rareDropChannel: row.rare_drop_channel_id,
      shopChannel: row.shop_channel_id,
      announcementChannel: row.announcement_channel_id,
      leaderboardChannel: row.leaderboard_channel_id,
      dailyChannel: row.daily_channel_id,
      dailyReminderEnabled: row.daily_reminder_enabled === undefined ? true : !!row.daily_reminder_enabled,
      dailyReminderIntervalMinutes: row.daily_reminder_interval_minutes ?? 120,
      dailyReminderMessageId: row.daily_reminder_message_id ?? null,
      questNudgeMessageId: row.quest_nudge_message_id ?? null,
      boardRepostLastAt: row.board_repost_last_at ?? null,
      adminLogChannel: row.admin_log_channel_id,
      verifyChannel: row.verify_channel_id,
      verifyMessageId: row.verify_message_id,
      rolePickChannel: row.role_pick_channel_id,
      rolePickMessageId: row.role_pick_message_id,
      rolePickMessageGames: row.role_pick_message_id_games,
      rolePickMessageMlbb: row.role_pick_message_id_mlbb,
      rolePickMessagePings: row.role_pick_message_id_pings,
      verificationEnabled: row.verification_enabled === undefined ? true : !!row.verification_enabled,
      maintenanceMode: !!row.maintenance_mode,
      badwordsEnabled: row.badwords_enabled === undefined ? true : !!row.badwords_enabled,
      autoDeleteEnabled: !!row.auto_delete_enabled,
      autoDeleteDelay: row.auto_delete_delay,
      economyActivityChannel: row.economy_activity_channel_id,
      economyActivityFeedEnabled: row.economy_activity_feed_enabled === undefined ? true : !!row.economy_activity_feed_enabled,
      economyActivityAutoRepost: !!row.economy_activity_auto_repost,
      economyActivityRepostThreshold: row.economy_activity_repost_threshold ?? 25,
      economyActivityDeletePrevious: !!row.economy_activity_delete_previous,
      economyActivityCache: row.economy_activity_cache || '[]'
    };
  }
}

/**
 * Warnings Repository
 */
class WarningRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    // Prepare static prepared statements
    this.selectStmt = db.prepare('SELECT * FROM warnings WHERE guild_id = ? AND user_id = ? ORDER BY timestamp ASC');
    this.insertStmt = db.prepare(`
      INSERT INTO warnings (warning_id, guild_id, user_id, moderator_id, reason, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    this.deleteUserStmt = db.prepare('DELETE FROM warnings WHERE guild_id = ? AND user_id = ?');
    this.countStmt = db.prepare('SELECT COUNT(*) as count FROM warnings WHERE guild_id = ? AND user_id = ?');
  }

  /**
   * Retrieves list of warnings for a user.
   * @param {string} guildId 
   * @param {string} userId 
   * @returns {Array}
   */
  get(guildId, userId) {
    const rows = this.selectStmt.all(guildId, userId);
    return rows.map(r => ({
      id: r.warning_id,
      moderatorId: r.moderator_id,
      reason: r.reason,
      timestamp: r.timestamp
    }));
  }

  /**
   * Adds a warning record under a foreign-key safe constraint.
   * @param {string} guildId 
   * @param {string} userId 
   * @param {string} moderatorId 
   * @param {string} reason 
   * @returns {object}
   */
  add(guildId, userId, moderatorId, reason) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();
    
    // Ensure parent config entry exists to satisfy foreign key constraints
    this.configs.get(guildId);

    this.insertStmt.run(id, guildId, userId, moderatorId, reason || 'No reason provided', timestamp);
    
    return {
      id,
      moderatorId,
      reason: reason || 'No reason provided',
      timestamp
    };
  }

  /**
   * Clears warnings for a user.
   * @param {string} guildId 
   * @param {string} userId 
   * @returns {number} number of warnings cleared
   */
  clear(guildId, userId) {
    const currentCount = this.count(guildId, userId);
    this.deleteUserStmt.run(guildId, userId);
    return currentCount;
  }

  /**
   * Counts warnings for a user.
   * @param {string} guildId 
   * @param {string} userId 
   * @returns {number}
   */
  count(guildId, userId) {
    const row = this.countStmt.get(guildId, userId);
    return row ? row.count : 0;
  }
}

class GuildPluginRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT enabled FROM guild_plugins WHERE guild_id = ? AND plugin_name = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO guild_plugins (guild_id, plugin_name, enabled)
      VALUES (?, ?, ?)
      ON CONFLICT(guild_id, plugin_name) DO UPDATE SET enabled = excluded.enabled
    `);
  }

  isEnabled(guildId, pluginName, defaultState = true) {
    this.configs.get(guildId); // Ensure config exists
    const row = this.selectStmt.get(guildId, pluginName);
    if (!row) return defaultState;
    return !!row.enabled;
  }

  setState(guildId, pluginName, enabled) {
    this.configs.get(guildId); // Ensure config exists
    this.upsertStmt.run(guildId, pluginName, enabled ? 1 : 0);
  }
}

class ModerationLogRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.insertStmt = db.prepare(`
      INSERT INTO moderation_logs (log_id, guild_id, action_type, moderator_id, target_id, reason, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
  }

  add(guildId, actionType, moderatorId, targetId, reason) {
    this.configs.get(guildId); // Ensure config exists
    const logId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();
    this.insertStmt.run(logId, guildId, actionType, moderatorId, targetId, reason || null, timestamp);
    return {
      logId,
      guildId,
      actionType,
      moderatorId,
      targetId,
      reason,
      timestamp
    };
  }
}

class GuildCardRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;

    this.selectStmt = db.prepare('SELECT * FROM guild_cards WHERE guild_id = ?');
    this.insertStmt = db.prepare(`
      INSERT OR IGNORE INTO guild_cards (guild_id) VALUES (?)
    `);
    this.updateTheme = db.prepare('UPDATE guild_cards SET welcome_theme = ? WHERE guild_id = ?');
    this.updateBgType = db.prepare('UPDATE guild_cards SET welcome_bg_type = ? WHERE guild_id = ?');
    this.updateBgValue = db.prepare('UPDATE guild_cards SET welcome_bg_value = ? WHERE guild_id = ?');
    this.updateText = db.prepare('UPDATE guild_cards SET welcome_custom_text = ? WHERE guild_id = ?');
    this.updateMode = db.prepare('UPDATE guild_cards SET welcome_mode = ? WHERE guild_id = ?');
    this.updateWelcomeConfig = db.prepare('UPDATE guild_cards SET welcome_card_config = ? WHERE guild_id = ?');

    this.updateGbTheme = db.prepare('UPDATE guild_cards SET goodbye_theme = ? WHERE guild_id = ?');
    this.updateGbBgType = db.prepare('UPDATE guild_cards SET goodbye_bg_type = ? WHERE guild_id = ?');
    this.updateGbBgValue = db.prepare('UPDATE guild_cards SET goodbye_bg_value = ? WHERE guild_id = ?');
    this.updateGbText = db.prepare('UPDATE guild_cards SET goodbye_custom_text = ? WHERE guild_id = ?');
    this.updateGbMode = db.prepare('UPDATE guild_cards SET goodbye_mode = ? WHERE guild_id = ?');
    this.updateGoodbyeConfig = db.prepare('UPDATE guild_cards SET goodbye_card_config = ? WHERE guild_id = ?');
  }

  get(guildId) {
    this.configs.get(guildId); // Ensure config exists
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    return this.mapCard(row);
  }

  mapCard(row) {
    if (!row) return null;
    let welcomeConfig = null;
    let goodbyeConfig = null;

    try { welcomeConfig = row.welcome_card_config ? JSON.parse(row.welcome_card_config) : null; } catch {}
    try { goodbyeConfig = row.goodbye_card_config ? JSON.parse(row.goodbye_card_config) : null; } catch {}

    return {
      guildId: row.guild_id,
      welcomeTheme: row.welcome_theme,
      welcomeBgType: row.welcome_bg_type,
      welcomeBgValue: row.welcome_bg_value,
      welcomeCustomText: row.welcome_custom_text,
      welcomeMode: row.welcome_mode,
      welcomeConfig,
      goodbyeTheme: row.goodbye_theme,
      goodbyeBgType: row.goodbye_bg_type,
      goodbyeBgValue: row.goodbye_bg_value,
      goodbyeCustomText: row.goodbye_custom_text,
      goodbyeMode: row.goodbye_mode,
      goodbyeConfig
    };
  }

  update(guildId, updates) {
    this.configs.get(guildId); // Ensure config exists
    this.insertStmt.run(guildId);

    const transaction = this.db.transaction((guildId, updates) => {
      if (updates.welcomeTheme !== undefined) this.updateTheme.run(updates.welcomeTheme, guildId);
      if (updates.welcomeBgType !== undefined) this.updateBgType.run(updates.welcomeBgType, guildId);
      if (updates.welcomeBgValue !== undefined) this.updateBgValue.run(updates.welcomeBgValue, guildId);
      if (updates.welcomeCustomText !== undefined) this.updateText.run(updates.welcomeCustomText, guildId);
      if (updates.welcomeMode !== undefined) this.updateMode.run(updates.welcomeMode, guildId);
      if (updates.welcomeConfig !== undefined) {
        const str = typeof updates.welcomeConfig === 'string' ? updates.welcomeConfig : JSON.stringify(updates.welcomeConfig);
        this.updateWelcomeConfig.run(str, guildId);
      }

      if (updates.goodbyeTheme !== undefined) this.updateGbTheme.run(updates.goodbyeTheme, guildId);
      if (updates.goodbyeBgType !== undefined) this.updateGbBgType.run(updates.goodbyeBgType, guildId);
      if (updates.goodbyeBgValue !== undefined) this.updateGbBgValue.run(updates.goodbyeBgValue, guildId);
      if (updates.goodbyeCustomText !== undefined) this.updateGbText.run(updates.goodbyeCustomText, guildId);
      if (updates.goodbyeMode !== undefined) this.updateGbMode.run(updates.goodbyeMode, guildId);
      if (updates.goodbyeConfig !== undefined) {
        const str = typeof updates.goodbyeConfig === 'string' ? updates.goodbyeConfig : JSON.stringify(updates.goodbyeConfig);
        this.updateGoodbyeConfig.run(str, guildId);
      }
    });

    transaction(guildId, updates);
    return this.get(guildId);
  }
}

class UserRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM users WHERE guild_id = ? AND user_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO users (guild_id, user_id) VALUES (?, ?)');
  }

  get(guildId, userId) {
    this.configs.get(guildId); // Ensure config exists
    this.insertStmt.run(guildId, userId);
    return this.selectStmt.get(guildId, userId);
  }

  create(guildId, userId) {
    this.configs.get(guildId); // Ensure config exists
    this.insertStmt.run(guildId, userId);
    return this.selectStmt.get(guildId, userId);
  }
}

class EconomyRepository {
  constructor(db, users) {
    this.db = db;
    this.users = users;
    this.selectStmt = db.prepare('SELECT * FROM economy WHERE guild_id = ? AND user_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO economy (guild_id, user_id) VALUES (?, ?)');
    this.updateCoinsStmt = db.prepare('UPDATE economy SET coins = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?');
    this.updateBankStmt = db.prepare('UPDATE economy SET bank = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?');
    this.updateDailyStmt = db.prepare('UPDATE economy SET last_daily = ?, current_streak = ?, highest_streak = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?');
    this.updateWeeklyStmt = db.prepare('UPDATE economy SET last_weekly = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?');
    this.updateMonthlyStmt = db.prepare('UPDATE economy SET last_monthly = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?');
  }

  get(guildId, userId) {
    this.users.get(guildId, userId); // Ensure user exists
    this.insertStmt.run(guildId, userId);
    const row = this.selectStmt.get(guildId, userId);
    return this._mapEconomy(row);
  }

  updateCoins(guildId, userId, coins) {
    this.get(guildId, userId); // Ensure economy record exists
    this.updateCoinsStmt.run(coins, guildId, userId);
    return this.get(guildId, userId);
  }

  updateBank(guildId, userId, bank) {
    this.get(guildId, userId); // Ensure economy record exists
    this.updateBankStmt.run(bank, guildId, userId);
    return this.get(guildId, userId);
  }

  updateDaily(guildId, userId, lastDaily, currentStreak, highestStreak) {
    this.get(guildId, userId); // Ensure economy record exists
    this.updateDailyStmt.run(lastDaily, currentStreak, highestStreak, guildId, userId);
    return this.get(guildId, userId);
  }

  updateWeekly(guildId, userId, lastWeekly) {
    this.get(guildId, userId); // Ensure economy record exists
    this.updateWeeklyStmt.run(lastWeekly, guildId, userId);
    return this.get(guildId, userId);
  }

  updateMonthly(guildId, userId, lastMonthly) {
    this.get(guildId, userId); // Ensure economy record exists
    this.updateMonthlyStmt.run(lastMonthly, guildId, userId);
    return this.get(guildId, userId);
  }

  updateLoginRewards(guildId, userId, updates) {
    this.get(guildId, userId); // Ensure economy record exists
    const stmt = this.db.prepare(`
      UPDATE economy SET
        daily_last_claim = COALESCE(?, daily_last_claim),
        weekly_progress = COALESCE(?, weekly_progress),
        monthly_progress = COALESCE(?, monthly_progress),
        lifetime_daily_claims = COALESCE(?, lifetime_daily_claims),
        weekly_claimed = COALESCE(?, weekly_claimed),
        monthly_claimed = COALESCE(?, monthly_claimed),
        current_streak = COALESCE(?, current_streak),
        highest_streak = COALESCE(?, highest_streak),
        updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ? AND user_id = ?
    `);
    stmt.run(
      updates.dailyLastClaim !== undefined ? updates.dailyLastClaim : null,
      updates.weeklyProgress !== undefined ? updates.weeklyProgress : null,
      updates.monthlyProgress !== undefined ? updates.monthlyProgress : null,
      updates.lifetimeDailyClaims !== undefined ? updates.lifetimeDailyClaims : null,
      updates.weeklyClaimed !== undefined ? (updates.weeklyClaimed ? 1 : 0) : null,
      updates.monthlyClaimed !== undefined ? (updates.monthlyClaimed ? 1 : 0) : null,
      updates.currentStreak !== undefined ? updates.currentStreak : null,
      updates.highestStreak !== undefined ? updates.highestStreak : null,
      guildId,
      userId
    );
    return this.get(guildId, userId);
  }

  updateVipTier(guildId, userId, vipTier) {
    this.get(guildId, userId); // Ensure economy record exists
    this.db.prepare('UPDATE economy SET vip_tier = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?').run(vipTier, guildId, userId);
    return this.get(guildId, userId);
  }

  _mapEconomy(r) {
    if (!r) return null;
    return {
      guildId: r.guild_id,
      guild_id: r.guild_id,
      userId: r.user_id,
      user_id: r.user_id,
      coins: r.coins,
      bank: r.bank,
      lastDaily: r.last_daily,
      last_daily: r.last_daily,
      lastWeekly: r.last_weekly,
      last_weekly: r.last_weekly,
      lastMonthly: r.last_monthly,
      last_monthly: r.last_monthly,
      currentStreak: r.current_streak,
      current_streak: r.current_streak,
      highestStreak: r.highest_streak,
      highest_streak: r.highest_streak,
      dailyLastClaim: r.daily_last_claim,
      daily_last_claim: r.daily_last_claim,
      weeklyProgress: r.weekly_progress,
      weekly_progress: r.weekly_progress,
      monthlyProgress: r.monthly_progress,
      monthly_progress: r.monthly_progress,
      lifetimeDailyClaims: r.lifetime_daily_claims,
      lifetime_daily_claims: r.lifetime_daily_claims,
      weeklyClaimed: !!r.weekly_claimed,
      weekly_claimed: !!r.weekly_claimed,
      monthlyClaimed: !!r.monthly_claimed,
      monthly_claimed: !!r.monthly_claimed,
      vipTier: r.vip_tier || 0,
      vip_tier: r.vip_tier || 0,
      updatedAt: r.updated_at,
      updated_at: r.updated_at
    };
  }
}

class LevelRepository {
  constructor(db, users) {
    this.db = db;
    this.users = users;
    this.selectStmt = db.prepare('SELECT * FROM levels WHERE guild_id = ? AND user_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO levels (guild_id, user_id) VALUES (?, ?)');
    this.updateXpStmt = db.prepare('UPDATE levels SET xp = ?, level = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ?');
    this.getRankStmt = db.prepare('SELECT user_id FROM levels WHERE guild_id = ? ORDER BY xp DESC');
  }

  get(guildId, userId) {
    this.users.get(guildId, userId); // Ensure user exists
    this.insertStmt.run(guildId, userId);
    return this.selectStmt.get(guildId, userId);
  }

  updateXp(guildId, userId, xp, level) {
    const current = this.get(guildId, userId); // Ensure level record exists & get current values
    const oldLevel = current ? current.level : 1;

    console.log(`[TRACE] updateXp called. guildId: ${guildId}, userId: ${userId}, xp: ${xp}, level: ${level}, oldLevel: ${oldLevel}`);

    this.updateXpStmt.run(xp, level, guildId, userId);

    if (level > oldLevel) {
      console.log(`[TRACE] Level increase detected. Publishing userLevelUp event.`);
      const eventBus = require('./eventBus');
      eventBus.publish('userLevelUp', {
        guildId,
        userId,
        oldLevel,
        newLevel: level,
        xp
      });
    } else {
      console.log(`[TRACE] No level increase: level (${level}) <= oldLevel (${oldLevel})`);
    }

    return this.get(guildId, userId);
  }

  getRank(guildId, userId) {
    this.get(guildId, userId); // Ensure level record exists
    const rows = this.getRankStmt.all(guildId);
    const index = rows.findIndex(r => r.user_id === userId);
    return index === -1 ? 1 : index + 1;
  }
}

/**
 * BoardMessageCountRepository (v6.29).
 * Persistent per-channel counts of bot activity messages since the
 * current board was posted (BoardRepostService). The v6.24 counter
 * lived in a Map, so every restart/deploy reset every channel to 0 —
 * with ~1 counted message per 2h in a quiet server it almost never
 * reached the threshold of 5 and the board never reposted, even
 * after 10+ messages (verified live 3 Dec 2026 in #quest). Counts
 * now survive restarts; the row is deleted when the board reposts.
 */
class BoardMessageCountRepository {
  constructor(db) {
    this.db = db;
    this.selectStmt = db.prepare('SELECT count FROM board_message_counts WHERE guild_id = ? AND channel_id = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO board_message_counts (guild_id, channel_id, count)
      VALUES (?, ?, ?)
      ON CONFLICT(guild_id, channel_id) DO UPDATE SET count = excluded.count, updated_at = CURRENT_TIMESTAMP
    `);
    this.deleteStmt = db.prepare('DELETE FROM board_message_counts WHERE guild_id = ? AND channel_id = ?');
  }

  get(guildId, channelId) {
    const row = this.selectStmt.get(guildId, channelId);
    return row ? (row.count || 0) : 0;
  }

  set(guildId, channelId, count) {
    this.upsertStmt.run(guildId, channelId, count);
  }

  reset(guildId, channelId) {
    this.deleteStmt.run(guildId, channelId);
  }
}

class GiveawayRepository {
  constructor(db) {
    this.db = db;
    this.selectStmt = db.prepare('SELECT * FROM giveaways WHERE id = ?');
    this.selectActiveStmt = db.prepare(`SELECT * FROM giveaways WHERE status = 'active' ORDER BY ends_at ASC`);
    this.selectActiveGuildStmt = db.prepare(`SELECT * FROM giveaways WHERE status = 'active' AND guild_id = ? ORDER BY ends_at ASC`);
    this.insertStmt = db.prepare(`
      INSERT INTO giveaways (id, guild_id, channel_id, message_id, prize, ends_at, missions_required, winners_count, status, created_by, created_at, ended_at, winner_ids)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '[]')
    `);
    this.setMessageStmt = db.prepare('UPDATE giveaways SET message_id = ? WHERE id = ?');
    this.endStmt = db.prepare(`UPDATE giveaways SET status = 'ended', ended_at = ?, winner_ids = ? WHERE id = ?`);
    this.cancelStmt = db.prepare(`UPDATE giveaways SET status = 'cancelled', ended_at = ? WHERE id = ?`);
    this.addEntryStmt = db.prepare('INSERT OR IGNORE INTO giveaway_entries (giveaway_id, user_id, entered_at) VALUES (?, ?, ?)');
    this.hasEntryStmt = db.prepare('SELECT 1 FROM giveaway_entries WHERE giveaway_id = ? AND user_id = ?');
    this.getEntriesStmt = db.prepare('SELECT user_id FROM giveaway_entries WHERE giveaway_id = ? ORDER BY entered_at ASC');
  }

  _map(r) {
    if (!r) return null;
    let winnerIds = [];
    try { winnerIds = JSON.parse(r.winner_ids || '[]'); } catch { winnerIds = []; }
    return {
      id: r.id, guildId: r.guild_id, channelId: r.channel_id, messageId: r.message_id,
      prize: r.prize, endsAt: r.ends_at, missionsRequired: r.missions_required,
      winnersCount: r.winners_count, status: r.status, createdBy: r.created_by,
      createdAt: r.created_at, endedAt: r.ended_at, winnerIds,
    };
  }

  create(g) {
    this.insertStmt.run(g.id, g.guildId, g.channelId, g.messageId, g.prize, g.endsAt, g.missionsRequired, g.winnersCount, g.status || 'active', g.createdBy || null, g.createdAt || Date.now());
    return this.get(g.id);
  }

  get(id) {
    return this._map(this.selectStmt.get(id));
  }

  listActive(guildId) {
    const rows = guildId ? this.selectActiveGuildStmt.all(guildId) : this.selectActiveStmt.all();
    return rows.map((r) => this._map(r));
  }

  setMessageId(id, messageId) {
    this.setMessageStmt.run(messageId, id);
  }

  end(id, winnerIds) {
    this.endStmt.run(Date.now(), JSON.stringify(winnerIds || []), id);
  }

  cancel(id) {
    this.cancelStmt.run(Date.now(), id);
  }

  addEntry(giveawayId, userId) {
    this.addEntryStmt.run(giveawayId, userId, Date.now());
  }

  hasEntry(giveawayId, userId) {
    return !!this.hasEntryStmt.get(giveawayId, userId);
  }

  getEntries(giveawayId) {
    return this.getEntriesStmt.all(giveawayId).map((r) => r.user_id);
  }
}

class InventoryRepository {
  constructor(db, users) {
    this.db = db;
    this.users = users;
    this.selectStmt = db.prepare('SELECT * FROM inventory WHERE guild_id = ? AND user_id = ?');
    this.selectItemStmt = db.prepare('SELECT * FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO inventory (guild_id, user_id, item_id, quantity) VALUES (?, ?, ?, 0)');
    this.updateQtyStmt = db.prepare('UPDATE inventory SET quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE guild_id = ? AND user_id = ? AND item_id = ?');
    this.deleteItemStmt = db.prepare('DELETE FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id = ?');
  }

  get(guildId, userId) {
    this.users.get(guildId, userId); // Ensure user exists
    return this.selectStmt.all(guildId, userId);
  }

  getItem(guildId, userId, itemId) {
    this.users.get(guildId, userId); // Ensure user exists
    return this.selectItemStmt.get(guildId, userId, itemId);
  }

  addItem(guildId, userId, itemId, quantity) {
    this.users.get(guildId, userId); // Ensure user exists
    this.insertStmt.run(guildId, userId, itemId);
    const currentItem = this.getItem(guildId, userId, itemId);
    const newQty = (currentItem ? currentItem.quantity : 0) + quantity;
    this.updateQtyStmt.run(newQty, guildId, userId, itemId);
    return this.getItem(guildId, userId, itemId);
  }

  removeItem(guildId, userId, itemId, quantity) {
    this.users.get(guildId, userId); // Ensure user exists
    const currentItem = this.getItem(guildId, userId, itemId);
    if (!currentItem) return null;
    const newQty = Math.max(0, currentItem.quantity - quantity);
    if (newQty === 0) {
      this.deleteItemStmt.run(guildId, userId, itemId);
      return null;
    } else {
      this.updateQtyStmt.run(newQty, guildId, userId, itemId);
      return this.getItem(guildId, userId, itemId);
    }
  }
}

class AchievementRepository {
  constructor(db, users) {
    this.db = db;
    this.users = users;
    this.selectStmt = db.prepare('SELECT * FROM achievements WHERE guild_id = ? AND user_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO achievements (guild_id, user_id, achievement_id) VALUES (?, ?, ?)');
    this.hasAchievementStmt = db.prepare('SELECT 1 FROM achievements WHERE guild_id = ? AND user_id = ? AND achievement_id = ?');
  }

  get(guildId, userId) {
    this.users.get(guildId, userId); // Ensure user exists
    return this.selectStmt.all(guildId, userId).map(r => r.achievement_id);
  }

  add(guildId, userId, achievementId) {
    this.users.get(guildId, userId); // Ensure user exists
    this.insertStmt.run(guildId, userId, achievementId);
    return this.get(guildId, userId);
  }

  has(guildId, userId, achievementId) {
    this.users.get(guildId, userId); // Ensure user exists
    return !!this.hasAchievementStmt.get(guildId, userId, achievementId);
  }
}

class TransactionRepository {
  constructor(db, users) {
    this.db = db;
    this.users = users;
    this.insertStmt = db.prepare(`
      INSERT INTO economy_transactions (id, guild_id, user_id, amount, balance_before, balance_after, transaction_type, source, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.selectUserStmt = db.prepare(`
      SELECT * FROM economy_transactions
      WHERE guild_id = ? AND user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `);
    this.selectGuildStmt = db.prepare(`
      SELECT * FROM economy_transactions
      WHERE guild_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `);
    this.selectLatestStmt = db.prepare(`
      SELECT * FROM economy_transactions
      WHERE guild_id = ? AND user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT 1
    `);
  }

  create(guildId, userId, amount, before, after, type, source, reason) {
    this.users.get(guildId, userId); // Ensure user exists
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const createdAt = new Date().toISOString();
    this.insertStmt.run(id, guildId, userId, amount, before, after, type, source, reason || null, createdAt);
    return {
      id,
      guildId,
      userId,
      amount,
      balanceBefore: before,
      balanceAfter: after,
      transactionType: type,
      source,
      reason,
      createdAt
    };
  }

  listUserTransactions(guildId, userId, limit = 20) {
    this.users.get(guildId, userId); // Ensure user exists
    return this.selectUserStmt.all(guildId, userId, limit);
  }

  listGuildTransactions(guildId, limit = 50) {
    this.users.configs.get(guildId); // Ensure guild configs exists
    return this.selectGuildStmt.all(guildId, limit);
  }

  getLatest(guildId, userId) {
    this.users.get(guildId, userId); // Ensure user exists
    return this.selectLatestStmt.get(guildId, userId);
  }
}

class RoleRewardRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.insertStmt = db.prepare(`
      INSERT INTO level_role_rewards (guild_id, level, role_id)
      VALUES (?, ?, ?)
      ON CONFLICT(guild_id, level) DO UPDATE SET role_id = excluded.role_id
    `);
    this.selectStmt = db.prepare('SELECT * FROM level_role_rewards WHERE guild_id = ? AND level = ?');
    this.selectAllStmt = db.prepare('SELECT * FROM level_role_rewards WHERE guild_id = ? ORDER BY level ASC');
    this.deleteStmt = db.prepare('DELETE FROM level_role_rewards WHERE guild_id = ? AND level = ?');
  }

  add(guildId, level, roleId) {
    this.configs.get(guildId); // Ensure guild config exists
    this.insertStmt.run(guildId, level, roleId);
    return this.get(guildId, level);
  }

  get(guildId, level) {
    this.configs.get(guildId); // Ensure guild config exists
    return this.selectStmt.get(guildId, level);
  }

  getAll(guildId) {
    this.configs.get(guildId); // Ensure guild config exists
    return this.selectAllStmt.all(guildId);
  }

  remove(guildId, level) {
    this.configs.get(guildId); // Ensure guild config exists
    this.deleteStmt.run(guildId, level);
  }
}

class EconomyLogRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.insertStmt = db.prepare(`
      INSERT INTO economy_logs (log_id, guild_id, moderator_id, target_id, previous_value, new_value, action, reason, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.selectStmt = db.prepare(`
      SELECT * FROM economy_logs WHERE guild_id = ? ORDER BY timestamp DESC
    `);
  }

  create(guildId, moderatorId, targetId, previousValue, newValue, action, reason) {
    this.configs.get(guildId); // Ensure config exists
    const logId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();
    this.insertStmt.run(logId, guildId, moderatorId, targetId, previousValue, newValue, action, reason || null, timestamp);
    return {
      logId,
      guildId,
      moderatorId,
      targetId,
      previousValue,
      newValue,
      action,
      reason,
      timestamp
    };
  }

  list(guildId) {
    this.configs.get(guildId);
    return this.selectStmt.all(guildId);
  }
}

const configs = new GuildConfigRepository(sqlite);
const warnings = new WarningRepository(sqlite, configs);
const plugins = new GuildPluginRepository(sqlite, configs);
const logs = new ModerationLogRepository(sqlite, configs);
const cards = new GuildCardRepository(sqlite, configs);

const users = new UserRepository(sqlite, configs);
const economy = new EconomyRepository(sqlite, users);
const levels = new LevelRepository(sqlite, users);
const boardMessageCounts = new BoardMessageCountRepository(sqlite);
const giveaways = new GiveawayRepository(sqlite);
const inventory = new InventoryRepository(sqlite, users);
const achievements = new AchievementRepository(sqlite, users);
const transactions = new TransactionRepository(sqlite, users);
const roleRewards = new RoleRewardRepository(sqlite, configs);
const economyLogs = new EconomyLogRepository(sqlite, configs);

class NotificationSettingsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM notification_settings WHERE guild_id = ? AND notification_type = ?');
    this.selectAllStmt = db.prepare('SELECT * FROM notification_settings WHERE guild_id = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO notification_settings (guild_id, notification_type, enabled, mention_type, mention_role_id)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, notification_type) DO UPDATE SET enabled = excluded.enabled, mention_type = excluded.mention_type, mention_role_id = excluded.mention_role_id
    `);
  }

  get(guildId, type) {
    this.configs.get(guildId); // Ensure config exists
    const row = this.selectStmt.get(guildId, type);
    if (!row) {
      return {
        enabled: true,
        mentionType: 'none',
        mentionRoleId: null
      };
    }
    return {
      enabled: !!row.enabled,
      mentionType: row.mention_type,
      mentionRoleId: row.mention_role_id || null
    };
  }

  getAll(guildId) {
    this.configs.get(guildId);
    const rows = this.selectAllStmt.all(guildId);
    const map = {};
    for (const r of rows) {
      map[r.notification_type] = {
        enabled: !!r.enabled,
        mentionType: r.mention_type,
        mentionRoleId: r.mention_role_id || null
      };
    }
    return map;
  }

  set(guildId, type, enabled, mentionType, mentionRoleId = null) {
    this.configs.get(guildId);
    this.upsertStmt.run(guildId, type, enabled ? 1 : 0, mentionType, mentionRoleId);
    return this.get(guildId, type);
  }
}

class GuildEconomySettingsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_economy_settings WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_economy_settings (guild_id) VALUES (?)');
    this.updateStmt = db.prepare(`
      UPDATE guild_economy_settings SET
        enabled = COALESCE(?, enabled),
        currency_name = COALESCE(?, currency_name),
        currency_symbol = COALESCE(?, currency_symbol),
        starting_balance = COALESCE(?, starting_balance),
        daily_reward = COALESCE(?, daily_reward),
        weekly_reward = COALESCE(?, weekly_reward),
        monthly_reward = COALESCE(?, monthly_reward),
        max_wallet = COALESCE(?, max_wallet),
        max_bank = COALESCE(?, max_bank),
        purchase_log_channel_id = COALESCE(?, purchase_log_channel_id),
        admin_alert_channel_id = COALESCE(?, admin_alert_channel_id),
        notify_server_owner = COALESCE(?, notify_server_owner),
        notify_buyer = COALESCE(?, notify_buyer),
        enable_purchase_logs = COALESCE(?, enable_purchase_logs)
      WHERE guild_id = ?
    `);
  }

  get(guildId) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    if (!row) {
      return {
        guildId,
        enabled: true,
        currencyName: 'Coins',
        currencySymbol: '🪙',
        startingBalance: 100,
        dailyReward: 100,
        weeklyReward: 750,
        monthlyReward: 3500,
        maxWallet: 1000000,
        maxBank: 5000000,
        purchaseLogChannelId: null,
        adminAlertChannelId: null,
        notifyServerOwner: true,
        notifyBuyer: true,
        enablePurchaseLogs: true
      };
    }
    return {
      guildId: row.guild_id,
      enabled: !!row.enabled,
      currencyName: row.currency_name || 'Coins',
      currencySymbol: row.currency_symbol || '🪙',
      startingBalance: row.starting_balance ?? 100,
      dailyReward: row.daily_reward ?? 100,
      weeklyReward: row.weekly_reward ?? 750,
      monthlyReward: row.monthly_reward ?? 3500,
      maxWallet: row.max_wallet ?? 1000000,
      maxBank: row.max_bank ?? 5000000,
      purchaseLogChannelId: row.purchase_log_channel_id || null,
      adminAlertChannelId: row.admin_alert_channel_id || null,
      notifyServerOwner: row.notify_server_owner !== undefined ? !!row.notify_server_owner : true,
      notifyBuyer: row.notify_buyer !== undefined ? !!row.notify_buyer : true,
      enablePurchaseLogs: row.enable_purchase_logs !== undefined ? !!row.enable_purchase_logs : true
    };
  }

  update(guildId, updates) {
    this.get(guildId);
    this.updateStmt.run(
      updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : null,
      updates.currencyName !== undefined ? updates.currencyName : null,
      updates.currencySymbol !== undefined ? updates.currencySymbol : null,
      updates.startingBalance !== undefined ? updates.startingBalance : null,
      updates.dailyReward !== undefined ? updates.dailyReward : null,
      updates.weeklyReward !== undefined ? updates.weeklyReward : null,
      updates.monthlyReward !== undefined ? updates.monthlyReward : null,
      updates.maxWallet !== undefined ? updates.maxWallet : null,
      updates.maxBank !== undefined ? updates.maxBank : null,
      updates.purchaseLogChannelId !== undefined ? updates.purchaseLogChannelId : null,
      updates.adminAlertChannelId !== undefined ? updates.adminAlertChannelId : null,
      updates.notifyServerOwner !== undefined ? (updates.notifyServerOwner ? 1 : 0) : null,
      updates.notifyBuyer !== undefined ? (updates.notifyBuyer ? 1 : 0) : null,
      updates.enablePurchaseLogs !== undefined ? (updates.enablePurchaseLogs ? 1 : 0) : null,
      guildId
    );
    return this.get(guildId);
  }
}

class GuildShopRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_shop_items WHERE item_id = ?');
    this.selectAllStmt = db.prepare('SELECT * FROM guild_shop_items WHERE guild_id = ? ORDER BY created_at DESC');
    this.insertStmt = db.prepare(`
      INSERT INTO guild_shop_items (
        item_id, guild_id, name, description, price, category, category_id, reward_type, icon, role_id, stock, image, thumbnail, rarity, item_type, discount, badge, duration, unlimited_stock, is_featured, is_hidden, limited_time, start_date, end_date, refund_allowed, requires_approval, admin_notes, sku, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.updateStmt = db.prepare(`
      UPDATE guild_shop_items SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        price = COALESCE(?, price),
        category = COALESCE(?, category),
        category_id = COALESCE(?, category_id),
        reward_type = COALESCE(?, reward_type),
        icon = COALESCE(?, icon),
        role_id = COALESCE(?, role_id),
        stock = COALESCE(?, stock),
        image = COALESCE(?, image),
        thumbnail = COALESCE(?, thumbnail),
        rarity = COALESCE(?, rarity),
        item_type = COALESCE(?, item_type),
        discount = COALESCE(?, discount),
        badge = COALESCE(?, badge),
        duration = COALESCE(?, duration),
        unlimited_stock = COALESCE(?, unlimited_stock),
        is_featured = COALESCE(?, is_featured),
        is_hidden = COALESCE(?, is_hidden),
        limited_time = COALESCE(?, limited_time),
        start_date = COALESCE(?, start_date),
        end_date = COALESCE(?, end_date),
        refund_allowed = COALESCE(?, refund_allowed),
        requires_approval = COALESCE(?, requires_approval),
        admin_notes = COALESCE(?, admin_notes),
        sku = COALESCE(?, sku)
      WHERE item_id = ? AND guild_id = ?
    `);
    this.deleteStmt = db.prepare('DELETE FROM guild_shop_items WHERE item_id = ? AND guild_id = ?');
  }

  get(itemId) {
    const row = this.selectStmt.get(itemId);
    if (!row) return null;
    return this._mapItem(row);
  }

  getAll(guildId) {
    this.configs.get(guildId);
    const rows = this.selectAllStmt.all(guildId);
    return rows.map((r) => this._mapItem(r));
  }

  add(guildId, itemData) {
    this.configs.get(guildId);
    const itemId = itemData.itemId || itemData.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    const createdAt = new Date().toISOString();
    this.insertStmt.run(
      itemId,
      guildId,
      itemData.name || 'Unnamed Item',
      itemData.description || '',
      itemData.price !== undefined ? itemData.price : 100,
      itemData.category || 'General',
      itemData.categoryId || itemData.category_id || null,
      itemData.rewardType || itemData.reward_type || 'role',
      itemData.icon || '📦',
      itemData.roleId || itemData.role_id || null,
      itemData.stock !== undefined ? itemData.stock : -1,
      itemData.image || null,
      itemData.thumbnail || null,
      itemData.rarity || 'Common',
      itemData.itemType || itemData.item_type || 'Permanent',
      itemData.discount !== undefined ? itemData.discount : 0,
      itemData.badge || null,
      itemData.duration !== undefined ? itemData.duration : 0,
      itemData.unlimitedStock !== undefined ? (itemData.unlimitedStock ? 1 : 0) : (itemData.stock === -1 ? 1 : 0),
      itemData.isFeatured !== undefined ? (itemData.isFeatured ? 1 : 0) : 0,
      itemData.isHidden !== undefined ? (itemData.isHidden ? 1 : 0) : 0,
      itemData.limitedTime !== undefined ? (itemData.limitedTime ? 1 : 0) : 0,
      itemData.startDate || itemData.start_date || null,
      itemData.endDate || itemData.end_date || null,
      itemData.refundAllowed !== undefined ? (itemData.refundAllowed ? 1 : 0) : 1,
      itemData.requiresApproval !== undefined ? (itemData.requiresApproval ? 1 : 0) : (itemData.rewardType === 'manual' ? 1 : 0),
      itemData.adminNotes || itemData.admin_notes || null,
      itemData.sku || null,
      createdAt
    );
    return this.get(itemId);
  }

  /**
   * sanitizeShopItems (v5) — one-time-safe shop clean-up, run on every
   * Shop Panel refresh so the live board self-heals:
   *  (a) Junk test items: any visible item named exactly "test" (leftover
   *      from testing — it was never a seed item, it lives in the live DB)
   *      is hidden so it can never appear on the board or in the shop
   *      browser again. Hidden, not deleted, so an admin can unhide it.
   *  (b) Missing VIP descriptions: a VIP-rank item (VIP / VIP+ / MVP /
   *      Elite / Legend, e.g. the 1,000-coin VIP) with an empty description
   *      gets the same real description as the built-in tier item of that
   *      name, instead of showing "No description." on the board.
   * Returns { hidden, backfilled } counts. Idempotent.
   */
  sanitizeShopItems(guildId) {
    this.configs.get(guildId);
    const hidden = this.db.prepare(
      `UPDATE guild_shop_items SET is_hidden = 1
       WHERE guild_id = ? AND is_hidden = 0 AND LOWER(TRIM(name)) = 'test'`
    ).run(guildId).changes;

    const VIP_DESCRIPTIONS = {
      'vip': 'Purchase the visual VIP rank for +10% multiplier bonuses on daily, weekly, and monthly claims!',
      'vip+': 'Purchase the visual VIP+ rank for +15% multiplier bonuses on daily, weekly, and monthly claims!',
      'mvp': 'Purchase the visual MVP rank for +20% multiplier bonuses and an exclusive MVP profile badge!',
      'elite': 'Purchase the visual Elite rank for +25% multiplier bonuses, an exclusive badge, border, and chat title!',
      'legend': 'Purchase the visual Legend rank for +30% multiplier bonuses, exclusive Legend badge, and future cosmetics!'
    };
    let backfilled = 0;
    const candidates = this.db.prepare(
      `SELECT item_id, name FROM guild_shop_items
       WHERE guild_id = ? AND (description IS NULL OR TRIM(description) = '')`
    ).all(guildId);
    for (const row of candidates) {
      const desc = VIP_DESCRIPTIONS[String(row.name || '').trim().toLowerCase()];
      if (!desc) continue;
      this.db.prepare('UPDATE guild_shop_items SET description = ? WHERE item_id = ? AND guild_id = ?')
        .run(desc, row.item_id, guildId);
      backfilled++;
    }
    return { hidden, backfilled };
  }

  update(guildId, itemId, updates) {
    this.configs.get(guildId);
    this.updateStmt.run(
      updates.name !== undefined ? updates.name : null,
      updates.description !== undefined ? updates.description : null,
      updates.price !== undefined ? updates.price : null,
      updates.category !== undefined ? updates.category : null,
      updates.categoryId !== undefined ? updates.categoryId : (updates.category_id !== undefined ? updates.category_id : null),
      updates.rewardType !== undefined ? updates.rewardType : (updates.reward_type !== undefined ? updates.reward_type : null),
      updates.icon !== undefined ? updates.icon : null,
      updates.roleId !== undefined ? updates.roleId : (updates.role_id !== undefined ? updates.role_id : null),
      updates.stock !== undefined ? updates.stock : null,
      updates.image !== undefined ? updates.image : null,
      updates.thumbnail !== undefined ? updates.thumbnail : null,
      updates.rarity !== undefined ? updates.rarity : null,
      updates.itemType !== undefined ? updates.itemType : (updates.item_type !== undefined ? updates.item_type : null),
      updates.discount !== undefined ? updates.discount : null,
      updates.badge !== undefined ? updates.badge : null,
      updates.duration !== undefined ? updates.duration : null,
      updates.unlimitedStock !== undefined ? (updates.unlimitedStock ? 1 : 0) : null,
      updates.isFeatured !== undefined ? (updates.isFeatured ? 1 : 0) : null,
      updates.isHidden !== undefined ? (updates.isHidden ? 1 : 0) : null,
      updates.limitedTime !== undefined ? (updates.limitedTime ? 1 : 0) : null,
      updates.startDate !== undefined ? updates.startDate : (updates.start_date !== undefined ? updates.start_date : null),
      updates.endDate !== undefined ? updates.endDate : (updates.end_date !== undefined ? updates.end_date : null),
      updates.refundAllowed !== undefined ? (updates.refundAllowed ? 1 : 0) : null,
      updates.requiresApproval !== undefined ? (updates.requiresApproval ? 1 : 0) : null,
      updates.adminNotes !== undefined ? updates.adminNotes : (updates.admin_notes !== undefined ? updates.admin_notes : null),
      updates.sku !== undefined ? updates.sku : null,
      itemId,
      guildId
    );
    return this.get(itemId);
  }

  delete(guildId, itemId) {
    this.configs.get(guildId);
    const res = this.deleteStmt.run(itemId, guildId);
    return res.changes > 0;
  }

  _mapItem(r) {
    return {
      id: r.item_id,
      itemId: r.item_id,
      guildId: r.guild_id,
      name: r.name,
      description: r.description,
      price: r.price,
      category: r.category,
      categoryId: r.category_id || null,
      rewardType: r.reward_type || 'role',
      icon: r.icon,
      roleId: r.role_id || null,
      stock: r.stock,
      image: r.image || null,
      thumbnail: r.thumbnail || null,
      rarity: r.rarity || 'Common',
      itemType: r.item_type || 'Permanent',
      discount: r.discount || 0,
      badge: r.badge || null,
      duration: r.duration || 0,
      unlimitedStock: !!r.unlimited_stock,
      isFeatured: !!r.is_featured,
      isHidden: !!r.is_hidden,
      limitedTime: !!r.limited_time,
      startDate: r.start_date || null,
      endDate: r.end_date || null,
      refundAllowed: r.refund_allowed !== undefined ? !!r.refund_allowed : true,
      requiresApproval: !!r.requires_approval,
      adminNotes: r.admin_notes || null,
      sku: r.sku || null,
      createdAt: r.created_at
    };
  }
}

class CategoryRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_shop_categories WHERE category_id = ?');
    this.selectAllStmt = db.prepare('SELECT * FROM guild_shop_categories WHERE guild_id = ? ORDER BY display_order ASC, created_at ASC');
    this.insertStmt = db.prepare(`
      INSERT INTO guild_shop_categories (category_id, guild_id, name, description, icon, color, display_order, is_hidden, enabled, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.updateStmt = db.prepare(`
      UPDATE guild_shop_categories SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        icon = COALESCE(?, icon),
        color = COALESCE(?, color),
        display_order = COALESCE(?, display_order),
        is_hidden = COALESCE(?, is_hidden),
        enabled = COALESCE(?, enabled)
      WHERE category_id = ? AND guild_id = ?
    `);
    this.deleteStmt = db.prepare('DELETE FROM guild_shop_categories WHERE category_id = ? AND guild_id = ?');
  }

  get(categoryId) {
    const row = this.selectStmt.get(categoryId);
    if (!row) return null;
    return this._mapCategory(row);
  }

  getAll(guildId) {
    this.configs.get(guildId);
    const rows = this.selectAllStmt.all(guildId);
    return rows.map((r) => this._mapCategory(r));
  }

  add(guildId, data) {
    this.configs.get(guildId);
    const categoryId = data.categoryId || data.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    const createdAt = new Date().toISOString();
    this.insertStmt.run(
      categoryId,
      guildId,
      data.name || 'New Category',
      data.description || '',
      data.icon || '📦',
      data.color || '#6366f1',
      data.displayOrder !== undefined ? data.displayOrder : (data.display_order !== undefined ? data.display_order : 0),
      data.isHidden ? 1 : 0,
      data.enabled !== undefined ? (data.enabled ? 1 : 0) : 1,
      createdAt
    );
    return this.get(categoryId);
  }

  update(guildId, categoryId, updates) {
    this.configs.get(guildId);
    this.updateStmt.run(
      updates.name !== undefined ? updates.name : null,
      updates.description !== undefined ? updates.description : null,
      updates.icon !== undefined ? updates.icon : null,
      updates.color !== undefined ? updates.color : null,
      updates.displayOrder !== undefined ? updates.displayOrder : (updates.display_order !== undefined ? updates.display_order : null),
      updates.isHidden !== undefined ? (updates.isHidden ? 1 : 0) : null,
      updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : null,
      categoryId,
      guildId
    );
    return this.get(categoryId);
  }

  delete(guildId, categoryId) {
    this.configs.get(guildId);
    const res = this.deleteStmt.run(categoryId, guildId);
    return res.changes > 0;
  }

  reorder(guildId, orderedIds) {
    this.configs.get(guildId);
    const updateOrderStmt = this.db.prepare('UPDATE guild_shop_categories SET display_order = ? WHERE category_id = ? AND guild_id = ?');
    const transaction = this.db.transaction((ids) => {
      ids.forEach((id, index) => {
        updateOrderStmt.run(index, id, guildId);
      });
    });
    transaction(orderedIds);
    return this.getAll(guildId);
  }

  _mapCategory(r) {
    return {
      id: r.category_id,
      categoryId: r.category_id,
      guildId: r.guild_id,
      name: r.name,
      description: r.description || '',
      icon: r.icon || '📦',
      color: r.color || '#6366f1',
      displayOrder: r.display_order || 0,
      isHidden: !!r.is_hidden,
      enabled: !!r.enabled,
      createdAt: r.created_at
    };
  }
}

class OrderRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_orders WHERE order_id = ?');
    this.insertStmt = db.prepare(`
      INSERT INTO guild_orders (order_id, guild_id, user_id, item_id, item_name, price, reward_type, status, purchased_at, approved_by, completed_at, rejection_reason, delivery_data, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.updateStatusStmt = db.prepare(`
      UPDATE guild_orders SET
        status = ?,
        approved_by = COALESCE(?, approved_by),
        completed_at = COALESCE(?, completed_at),
        rejection_reason = COALESCE(?, rejection_reason),
        delivery_data = COALESCE(?, delivery_data),
        notes = COALESCE(?, notes)
      WHERE order_id = ? AND guild_id = ?
    `);
  }

  get(orderId) {
    const row = this.selectStmt.get(orderId);
    if (!row) return null;
    return this._mapOrder(row);
  }

  create(guildId, data) {
    this.configs.get(guildId);
    const orderId = data.orderId || ('ORD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase());
    const createdAt = new Date().toISOString();
    this.insertStmt.run(
      orderId,
      guildId,
      data.userId,
      data.itemId,
      data.itemName,
      data.price,
      data.rewardType || 'role',
      data.status || 'pending',
      data.purchasedAt || createdAt,
      data.approvedBy || null,
      data.completedAt || null,
      data.rejectionReason || null,
      data.deliveryData ? JSON.stringify(data.deliveryData) : null,
      data.notes || null,
      createdAt
    );
    return this.get(orderId);
  }

  updateStatus(guildId, orderId, status, { approvedBy = null, completedAt = null, rejectionReason = null, deliveryData = null, notes = null } = {}) {
    this.configs.get(guildId);
    const now = completedAt || new Date().toISOString();
    this.updateStatusStmt.run(
      status,
      approvedBy,
      (status === 'completed' || status === 'approved' || status === 'rejected' || status === 'refunded') ? now : null,
      rejectionReason,
      deliveryData ? (typeof deliveryData === 'string' ? deliveryData : JSON.stringify(deliveryData)) : null,
      notes,
      orderId,
      guildId
    );
    return this.get(orderId);
  }

  list(guildId, { status = null, userId = null, searchQuery = '', limit = 50, offset = 0 } = {}) {
    this.configs.get(guildId);
    let sql = 'SELECT * FROM guild_orders WHERE guild_id = ?';
    const params = [guildId];

    if (status && status !== 'all') {
      sql += ' AND status = ?';
      params.push(status);
    }
    if (userId) {
      sql += ' AND user_id = ?';
      params.push(userId);
    }
    if (searchQuery && searchQuery.trim()) {
      sql += ' AND (user_id LIKE ? OR item_name LIKE ? OR order_id LIKE ?)';
      const q = `%${searchQuery.trim()}%`;
      params.push(q, q, q);
    }

    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const rows = this.db.prepare(sql).all(...params);

    let countSql = 'SELECT COUNT(*) as count FROM guild_orders WHERE guild_id = ?';
    const countParams = [guildId];
    if (status && status !== 'all') {
      countSql += ' AND status = ?';
      countParams.push(status);
    }
    if (userId) {
      countSql += ' AND user_id = ?';
      countParams.push(userId);
    }
    if (searchQuery && searchQuery.trim()) {
      countSql += ' AND (user_id LIKE ? OR item_name LIKE ? OR order_id LIKE ?)';
      const q = `%${searchQuery.trim()}%`;
      countParams.push(q, q, q);
    }
    const totalRow = this.db.prepare(countSql).get(...countParams);

    return {
      total: totalRow ? totalRow.count : rows.length,
      orders: rows.map(r => this._mapOrder(r))
    };
  }

  _mapOrder(r) {
    let deliveryData = null;
    if (r.delivery_data) {
      try { deliveryData = JSON.parse(r.delivery_data); } catch (e) { deliveryData = r.delivery_data; }
    }
    return {
      id: r.order_id,
      orderId: r.order_id,
      guildId: r.guild_id,
      userId: r.user_id,
      itemId: r.item_id,
      itemName: r.item_name,
      price: r.price,
      rewardType: r.reward_type,
      status: r.status,
      purchasedAt: r.purchased_at,
      approvedBy: r.approved_by,
      completedAt: r.completed_at,
      rejectionReason: r.rejection_reason,
      deliveryData,
      notes: r.notes,
      createdAt: r.created_at
    };
  }
}

class StoreAuditLogRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.insertStmt = db.prepare(`
      INSERT INTO store_audit_logs (log_id, guild_id, actor_id, target_id, action, details, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
  }

  log(guildId, actorId, action, { targetId = null, details = null } = {}) {
    this.configs.get(guildId);
    const logId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();
    const detailsStr = details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null;
    this.insertStmt.run(logId, guildId, actorId, targetId, action, detailsStr, timestamp);
    return { logId, guildId, actorId, targetId, action, details: detailsStr, timestamp };
  }

  list(guildId, limit = 50) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM store_audit_logs WHERE guild_id = ? ORDER BY timestamp DESC LIMIT ?').all(guildId, limit);
    return rows.map(r => ({
      id: r.log_id,
      guildId: r.guild_id,
      actorId: r.actor_id,
      targetId: r.target_id,
      action: r.action,
      details: r.details,
      timestamp: r.timestamp
    }));
  }
}

class XpSettingsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_xp_settings WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_xp_settings (guild_id) VALUES (?)');
  }

  get(guildId) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    return this.mapSettings(row);
  }

  mapSettings(row) {
    if (!row) return null;
    return {
      guildId: row.guild_id,
      enableXp: !!row.enable_xp,
      enableCoins: !!row.enable_coins,
      coinsPerMessageMin: row.coins_per_message_min ?? 1,
      coinsPerMessageMax: row.coins_per_message_max ?? 1,
      xpMin: row.xp_min ?? 15,
      xpMax: row.xp_max ?? 25,
      messageCooldown: row.message_cooldown ?? 60,
      dailyXpLimit: row.daily_xp_limit ?? 0,
      dailyCoinLimit: row.daily_coin_limit ?? 0,
      minMessageLength: row.min_message_length ?? 5,
      voiceXpPerMinute: row.voice_xp_per_minute ?? 10,
      voiceCoinReward: row.voice_coin_reward ?? 2,
      voiceCooldown: row.voice_cooldown ?? 60,
      voiceMinUsers: row.voice_min_users ?? 2,
      voiceAllowDeaf: !!row.voice_allow_deaf,
      voiceAllowMuted: !!row.voice_allow_muted,
      blockEmojiSpam: !!row.block_emoji_spam,
      attachmentRewardMode: row.attachment_reward_mode || 'IGNORE',
      commandRewardMode: row.command_reward_mode || 'IGNORE',
      deleteRollbackWindow: row.delete_rollback_window ?? 30,
      deleteRollbackEnabled: !!row.delete_rollback_enabled,
      enableLevelUpNotifications: row.enable_level_up_notifications !== undefined ? !!row.enable_level_up_notifications : true,
      levelUpChannelId: row.level_up_channel_id || '',
      levelUpMessage: row.level_up_message || '🎉 Congratulations {user}!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!',
      levelUpMention: row.level_up_mention !== undefined ? !!row.level_up_mention : true,
      levelUpSendAsEmbed: row.level_up_send_as_embed !== undefined ? !!row.level_up_send_as_embed : true,
      levelUpEmbedColor: row.level_up_embed_color || '#5865F2',
      levelUpEmbedFooter: row.level_up_embed_footer || '🎉 Level Up • Vishwa Bot',
      levelUpShowTimestamp: row.level_up_show_timestamp !== undefined ? !!row.level_up_show_timestamp : true,
      levelUpShowServerIcon: row.level_up_show_server_icon !== undefined ? !!row.level_up_show_server_icon : true,
      updatedAt: row.updated_at
    };
  }

  update(guildId, updates) {
    this.get(guildId);
    const fields = [];
    const values = [];

    const fieldMap = {
      enableXp: ['enable_xp', val => val ? 1 : 0],
      enableCoins: ['enable_coins', val => val ? 1 : 0],
      coinsPerMessageMin: ['coins_per_message_min', val => parseInt(val) || 1],
      coinsPerMessageMax: ['coins_per_message_max', val => parseInt(val) || 1],
      xpMin: ['xp_min', val => parseInt(val) || 15],
      xpMax: ['xp_max', val => parseInt(val) || 25],
      messageCooldown: ['message_cooldown', val => Math.max(0, parseInt(val) || 0)],
      dailyXpLimit: ['daily_xp_limit', val => Math.max(0, parseInt(val) || 0)],
      dailyCoinLimit: ['daily_coin_limit', val => Math.max(0, parseInt(val) || 0)],
      minMessageLength: ['min_message_length', val => Math.max(0, parseInt(val) || 0)],
      voiceXpPerMinute: ['voice_xp_per_minute', val => Math.max(0, parseInt(val) || 0)],
      voiceCoinReward: ['voice_coin_reward', val => Math.max(0, parseInt(val) || 0)],
      voiceCooldown: ['voice_cooldown', val => Math.max(10, parseInt(val) || 60)],
      voiceMinUsers: ['voice_min_users', val => Math.max(1, parseInt(val) || 2)],
      voiceAllowDeaf: ['voice_allow_deaf', val => val ? 1 : 0],
      voiceAllowMuted: ['voice_allow_muted', val => val ? 1 : 0],
      blockEmojiSpam: ['block_emoji_spam', val => val ? 1 : 0],
      attachmentRewardMode: ['attachment_reward_mode', val => val === 'REWARD' ? 'REWARD' : 'IGNORE'],
      commandRewardMode: ['command_reward_mode', val => val === 'REWARD' ? 'REWARD' : 'IGNORE'],
      deleteRollbackWindow: ['delete_rollback_window', val => Math.max(0, parseInt(val) || 0)],
      deleteRollbackEnabled: ['delete_rollback_enabled', val => val ? 1 : 0],
      enableLevelUpNotifications: ['enable_level_up_notifications', val => val ? 1 : 0],
      levelUpChannelId: ['level_up_channel_id', val => val || null],
      levelUpMessage: ['level_up_message', val => val || '🎉 Congratulations {user}!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!'],
      levelUpMention: ['level_up_mention', val => val ? 1 : 0],
      levelUpSendAsEmbed: ['level_up_send_as_embed', val => val ? 1 : 0],
      levelUpEmbedColor: ['level_up_embed_color', val => val || '#5865F2'],
      levelUpEmbedFooter: ['level_up_embed_footer', val => val || '🎉 Level Up • Vishwa Bot'],
      levelUpShowTimestamp: ['level_up_show_timestamp', val => val ? 1 : 0],
      levelUpShowServerIcon: ['level_up_show_server_icon', val => val ? 1 : 0]
    };

    for (const [key, [colName, transform]] of Object.entries(fieldMap)) {
      if (updates[key] !== undefined) {
        fields.push(`${colName} = ?`);
        values.push(transform(updates[key]));
      }
    }

    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(guildId);
      const sql = `UPDATE guild_xp_settings SET ${fields.join(', ')} WHERE guild_id = ?`;
      this.db.prepare(sql).run(...values);
    }

    return this.get(guildId);
  }
}

class XpIgnoredEntitiesRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  list(guildId) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM xp_ignored_entities WHERE guild_id = ? ORDER BY created_at DESC').all(guildId);
    return rows.map(r => ({
      id: r.id,
      guildId: r.guild_id,
      entityType: r.entity_type,
      entityId: r.entity_id,
      createdAt: r.created_at
    }));
  }

  add(guildId, entityType, entityId) {
    this.configs.get(guildId);
    const existing = this.db.prepare('SELECT * FROM xp_ignored_entities WHERE guild_id = ? AND entity_type = ? AND entity_id = ?').get(guildId, entityType, entityId);
    if (existing) {
      return { id: existing.id, guildId, entityType, entityId, createdAt: existing.created_at };
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    this.db.prepare('INSERT INTO xp_ignored_entities (id, guild_id, entity_type, entity_id) VALUES (?, ?, ?, ?)').run(id, guildId, entityType, entityId);
    return { id, guildId, entityType, entityId, createdAt: new Date().toISOString() };
  }

  remove(guildId, id) {
    this.configs.get(guildId);
    this.db.prepare('DELETE FROM xp_ignored_entities WHERE guild_id = ? AND id = ?').run(guildId, id);
    return true;
  }
}

class XpMultipliersRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  list(guildId) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM xp_multipliers WHERE guild_id = ? ORDER BY created_at DESC').all(guildId);
    return rows.map(r => ({
      id: r.id,
      guildId: r.guild_id,
      multiplierType: r.multiplier_type,
      targetId: r.target_id,
      label: r.label,
      xpMultiplier: r.xp_multiplier ?? 1.0,
      coinMultiplier: r.coin_multiplier ?? 1.0,
      enabled: !!r.enabled,
      createdAt: r.created_at
    }));
  }

  save(guildId, data) {
    this.configs.get(guildId);
    const id = data.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    const xpMul = parseFloat(data.xpMultiplier) || 1.0;
    const coinMul = parseFloat(data.coinMultiplier) || 1.0;
    const enabled = data.enabled !== undefined ? (data.enabled ? 1 : 0) : 1;

    this.db.prepare(`
      INSERT INTO xp_multipliers (id, guild_id, multiplier_type, target_id, label, xp_multiplier, coin_multiplier, enabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        multiplier_type = excluded.multiplier_type,
        target_id = excluded.target_id,
        label = excluded.label,
        xp_multiplier = excluded.xp_multiplier,
        coin_multiplier = excluded.coin_multiplier,
        enabled = excluded.enabled
    `).run(id, guildId, data.multiplierType, data.targetId || null, data.label || null, xpMul, coinMul, enabled);

    return { id, guildId, multiplierType: data.multiplierType, targetId: data.targetId || null, label: data.label || null, xpMultiplier: xpMul, coinMultiplier: coinMul, enabled: !!enabled };
  }

  remove(guildId, id) {
    this.configs.get(guildId);
    this.db.prepare('DELETE FROM xp_multipliers WHERE guild_id = ? AND id = ?').run(guildId, id);
    return true;
  }
}

class XpLevelRewardsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  list(guildId) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM xp_level_rewards WHERE guild_id = ? ORDER BY level ASC, created_at DESC').all(guildId);
    return rows.map(r => ({
      id: r.id,
      guildId: r.guild_id,
      level: r.level,
      rewardType: r.reward_type,
      rewardValue: r.reward_value,
      description: r.description,
      createdAt: r.created_at
    }));
  }

  add(guildId, data) {
    this.configs.get(guildId);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const level = parseInt(data.level) || 1;
    const rewardValue = typeof data.rewardValue === 'string' ? data.rewardValue : JSON.stringify(data.rewardValue);
    
    this.db.prepare(`
      INSERT INTO xp_level_rewards (id, guild_id, level, reward_type, reward_value, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, guildId, level, data.rewardType, rewardValue, data.description || null);

    return { id, guildId, level, rewardType: data.rewardType, rewardValue, description: data.description || null };
  }

  remove(guildId, id) {
    this.configs.get(guildId);
    this.db.prepare('DELETE FROM xp_level_rewards WHERE guild_id = ? AND id = ?').run(guildId, id);
    return true;
  }
}

// Tracks which level rewards a member has already received, so a
// re-fired level-up event (or a re-run of processLevelUpRewards) never
// pays the same reward twice — coins especially are not idempotent.
class XpLevelRewardsGrantedRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  has(guildId, userId, rewardId) {
    this.configs.get(guildId);
    const row = this.db.prepare(
      'SELECT 1 FROM xp_level_rewards_granted WHERE guild_id = ? AND user_id = ? AND reward_id = ?'
    ).get(guildId, userId, rewardId);
    return !!row;
  }

  mark(guildId, userId, rewardId, level) {
    this.configs.get(guildId);
    this.db.prepare(
      'INSERT OR IGNORE INTO xp_level_rewards_granted (guild_id, user_id, reward_id, level) VALUES (?, ?, ?, ?)'
    ).run(guildId, userId, rewardId, level);
    return true;
  }

  // v6.21: remove one granted mark (used when an admin demotes a user —
  // the tier's role is taken away, so the mark must go too or the user
  // could never earn that tier again).
  unmark(guildId, userId, rewardId) {
    this.configs.get(guildId);
    this.db.prepare(
      'DELETE FROM xp_level_rewards_granted WHERE guild_id = ? AND user_id = ? AND reward_id = ?'
    ).run(guildId, userId, rewardId);
    return true;
  }

  // v6.21: wipe the "already paid" marks for every tier above `level`.
  // A demoted user who climbs back re-earns those tiers (role + coins).
  // Coins already paid are NOT clawed back — only the marks move.
  clearAboveLevel(guildId, userId, level) {
    this.configs.get(guildId);
    const res = this.db.prepare(
      'DELETE FROM xp_level_rewards_granted WHERE guild_id = ? AND user_id = ? AND level > ?'
    ).run(guildId, userId, level);
    return res.changes || 0;
  }
}

// YouTube auto-notifier (v6.11): which video IDs have already been seen.
// Insert-before-post is the dedupe: mark() runs before the embed is sent,
// so a crash mid-post or a re-scan never re-posts the same video.
class PostedYoutubeVideosRepository {
  constructor(db) {
    this.db = db;
  }

  has(videoId) {
    const row = this.db.prepare(
      'SELECT 1 FROM posted_youtube_videos WHERE video_id = ?'
    ).get(videoId);
    return !!row;
  }

  mark(videoId, title, publishedAt) {
    this.db.prepare(
      'INSERT OR IGNORE INTO posted_youtube_videos (video_id, title, published_at) VALUES (?, ?, ?)'
    ).run(videoId, title || null, publishedAt || null);
    return true;
  }

  count() {
    const row = this.db.prepare(
      'SELECT COUNT(*) AS n FROM posted_youtube_videos'
    ).get();
    return row ? row.n : 0;
  }
}

class XpAntiFarmLogsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  log(guildId, userId, reason, { channelId = null, details = null } = {}) {
    this.configs.get(guildId);
    const logId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();
    const detailsStr = details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null;

    this.db.prepare(`
      INSERT INTO xp_anti_farm_logs (log_id, guild_id, user_id, channel_id, reason, details, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(logId, guildId, userId, channelId || null, reason, detailsStr, timestamp);

    return { id: logId, guildId, userId, channelId, reason, details: detailsStr, timestamp };
  }

  list(guildId, options = {}) {
    this.configs.get(guildId);
    const limit = Math.min(100, Math.max(1, parseInt(options.limit) || 50));
    let sql = 'SELECT * FROM xp_anti_farm_logs WHERE guild_id = ?';
    const params = [guildId];

    if (options.reason) {
      sql += ' AND reason = ?';
      params.push(options.reason);
    }
    if (options.userId) {
      sql += ' AND user_id = ?';
      params.push(options.userId);
    }

    sql += ' ORDER BY timestamp DESC LIMIT ?';
    params.push(limit);

    const rows = this.db.prepare(sql).all(...params);
    return rows.map(r => ({
      id: r.log_id,
      guildId: r.guild_id,
      userId: r.user_id,
      channelId: r.channel_id,
      reason: r.reason,
      details: r.details,
      timestamp: r.timestamp
    }));
  }
}

class XpStatsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  getTodayString() {
    return new Date().toISOString().split('T')[0];
  }

  incrementStats(guildId, { coins = 0, xp = 0, rewardedMessages = 0, ignoredMessages = 0, spamBlocked = 0 } = {}) {
    this.configs.get(guildId);
    const date = this.getTodayString();

    this.db.prepare(`
      INSERT INTO xp_daily_stats (guild_id, date, coins_given, xp_given, messages_rewarded, messages_ignored, spam_blocked)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, date) DO UPDATE SET
        coins_given = coins_given + excluded.coins_given,
        xp_given = xp_given + excluded.xp_given,
        messages_rewarded = messages_rewarded + excluded.messages_rewarded,
        messages_ignored = messages_ignored + excluded.messages_ignored,
        spam_blocked = spam_blocked + excluded.spam_blocked
    `).run(guildId, date, coins, xp, rewardedMessages, ignoredMessages, spamBlocked);
  }

  getUserDaily(guildId, userId) {
    this.configs.get(guildId);
    const date = this.getTodayString();
    const row = this.db.prepare('SELECT * FROM xp_user_daily WHERE guild_id = ? AND user_id = ? AND date = ?').get(guildId, userId, date);
    return {
      guildId,
      userId,
      date,
      xpEarned: row ? row.xp_earned : 0,
      coinsEarned: row ? row.coins_earned : 0
    };
  }

  incrementUserDaily(guildId, userId, xp, coins) {
    this.configs.get(guildId);
    const date = this.getTodayString();
    this.db.prepare(`
      INSERT INTO xp_user_daily (guild_id, user_id, date, xp_earned, coins_earned)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(guild_id, user_id, date) DO UPDATE SET
        xp_earned = xp_earned + excluded.xp_earned,
        coins_earned = coins_earned + excluded.coins_earned
    `).run(guildId, userId, date, xp, coins);
  }

  getAnalytics(guildId) {
    this.configs.get(guildId);
    const date = this.getTodayString();
    const todayRow = this.db.prepare('SELECT * FROM xp_daily_stats WHERE guild_id = ? AND date = ?').get(guildId, date) || {};

    const topUsers = this.db.prepare(`
      SELECT l.user_id as userId, l.xp, l.level, e.coins
      FROM levels l
      LEFT JOIN economy e ON l.guild_id = e.guild_id AND l.user_id = e.user_id
      WHERE l.guild_id = ?
      ORDER BY l.xp DESC LIMIT 5
    `).all(guildId);

    const topChannels = this.db.prepare(`
      SELECT channel_id as channelId, COUNT(*) as blockedCount
      FROM xp_anti_farm_logs
      WHERE guild_id = ? AND channel_id IS NOT NULL
      GROUP BY channel_id
      ORDER BY blockedCount DESC LIMIT 5
    `).all(guildId);

    return {
      coinsToday: todayRow.coins_given || 0,
      xpToday: todayRow.xp_given || 0,
      rewardedMessagesToday: todayRow.messages_rewarded || 0,
      ignoredMessagesToday: todayRow.messages_ignored || 0,
      spamBlockedToday: todayRow.spam_blocked || 0,
      topUsers,
      topChannels
    };
  }
}

const notificationSettings = new NotificationSettingsRepository(sqlite, configs);
const economySettings = new GuildEconomySettingsRepository(sqlite, configs);
const shopItems = new GuildShopRepository(sqlite, configs);
const categories = new CategoryRepository(sqlite, configs);
const orders = new OrderRepository(sqlite, configs);
const storeAuditLogs = new StoreAuditLogRepository(sqlite, configs);

const xpSettings = new XpSettingsRepository(sqlite, configs);
const xpIgnored = new XpIgnoredEntitiesRepository(sqlite, configs);
const xpMultipliers = new XpMultipliersRepository(sqlite, configs);
const xpLevelRewards = new XpLevelRewardsRepository(sqlite, configs);
const xpLevelRewardsGranted = new XpLevelRewardsGrantedRepository(sqlite, configs);
const postedYoutubeVideos = new PostedYoutubeVideosRepository(sqlite);
const xpAntiFarmLogs = new XpAntiFarmLogsRepository(sqlite, configs);
const xpStats = new XpStatsRepository(sqlite, configs);

class GuildStatisticsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
  }

  list(guildId) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM guild_stat_channels WHERE guild_id = ? ORDER BY position ASC, created_at ASC').all(guildId);
    return rows.map(r => this.mapStatChannel(r));
  }

  get(guildId, id) {
    this.configs.get(guildId);
    const row = this.db.prepare('SELECT * FROM guild_stat_channels WHERE guild_id = ? AND id = ?').get(guildId, id);
    return this.mapStatChannel(row);
  }

  mapStatChannel(row) {
    if (!row) return null;
    return {
      id: row.id,
      guildId: row.guild_id,
      statType: row.stat_type,
      channelId: row.channel_id,
      channelType: row.channel_type || 'GUILD_VOICE',
      nameTemplate: row.name_template,
      categoryId: row.category_id,
      position: row.position ?? 0,
      refreshInterval: row.refresh_interval ?? 300,
      enabled: !!row.enabled,
      autoUpdate: !!row.auto_update,
      lastValue: row.last_value,
      lastUpdatedAt: row.last_updated_at,
      createdAt: row.created_at
    };
  }

  create(guildId, data) {
    this.configs.get(guildId);
    const id = data.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    const pos = parseInt(data.position) || 0;
    const interval = Math.max(30, parseInt(data.refreshInterval) || 300);

    this.db.prepare(`
      INSERT INTO guild_stat_channels (id, guild_id, stat_type, channel_id, channel_type, name_template, category_id, position, refresh_interval, enabled, auto_update, last_value)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      guildId,
      data.statType,
      data.channelId || null,
      data.channelType || 'GUILD_VOICE',
      data.nameTemplate,
      data.categoryId || null,
      pos,
      interval,
      data.enabled !== undefined ? (data.enabled ? 1 : 0) : 1,
      data.autoUpdate !== undefined ? (data.autoUpdate ? 1 : 0) : 1,
      data.lastValue || null
    );

    this.logAction(guildId, 'CREATED', { channelId: data.channelId, statType: data.statType, details: `Created stat channel for "${data.statType}"` });
    return this.get(guildId, id);
  }

  update(guildId, id, updates) {
    this.configs.get(guildId);
    const current = this.get(guildId, id);
    if (!current) return null;

    const fields = [];
    const values = [];

    const fieldMap = {
      statType: ['stat_type', val => String(val)],
      channelId: ['channel_id', val => val || null],
      channelType: ['channel_type', val => val || 'GUILD_VOICE'],
      nameTemplate: ['name_template', val => String(val)],
      categoryId: ['category_id', val => val || null],
      position: ['position', val => parseInt(val) || 0],
      refreshInterval: ['refresh_interval', val => Math.max(30, parseInt(val) || 300)],
      enabled: ['enabled', val => val ? 1 : 0],
      autoUpdate: ['auto_update', val => val ? 1 : 0],
      lastValue: ['last_value', val => val || null],
      lastUpdatedAt: ['last_updated_at', val => val || new Date().toISOString()]
    };

    for (const [key, [colName, transform]] of Object.entries(fieldMap)) {
      if (updates[key] !== undefined) {
        fields.push(`${colName} = ?`);
        values.push(transform(updates[key]));
      }
    }

    if (fields.length > 0) {
      values.push(guildId, id);
      const sql = `UPDATE guild_stat_channels SET ${fields.join(', ')} WHERE guild_id = ? AND id = ?`;
      this.db.prepare(sql).run(...values);
    }

    this.logAction(guildId, 'UPDATED', { channelId: current.channelId, statType: current.statType, details: `Updated stat channel config ${id}` });
    return this.get(guildId, id);
  }

  delete(guildId, id) {
    this.configs.get(guildId);
    const current = this.get(guildId, id);
    if (current) {
      this.db.prepare('DELETE FROM guild_stat_channels WHERE guild_id = ? AND id = ?').run(guildId, id);
      this.logAction(guildId, 'DELETED', { channelId: current.channelId, statType: current.statType, details: `Deleted stat channel config ${id}` });
    }
    return true;
  }

  logAction(guildId, action, { channelId = null, statType = null, details = null } = {}) {
    this.configs.get(guildId);
    const logId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();

    this.db.prepare(`
      INSERT INTO stat_channel_logs (log_id, guild_id, action, channel_id, stat_type, details, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(logId, guildId, action, channelId || null, statType || null, details || null, timestamp);
  }

  listLogs(guildId, limit = 50) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM stat_channel_logs WHERE guild_id = ? ORDER BY timestamp DESC LIMIT ?').all(guildId, limit);
    return rows.map(r => ({
      id: r.log_id,
      guildId: r.guild_id,
      action: r.action,
      channelId: r.channel_id,
      statType: r.stat_type,
      details: r.details,
      timestamp: r.timestamp
    }));
  }
}

const statChannels = new GuildStatisticsRepository(sqlite, configs);

class GuildAnalyticsReportRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_analytics_reports WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_analytics_reports (guild_id) VALUES (?)');
  }

  get(guildId) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    return this.mapSettings(row);
  }

  mapSettings(row) {
    if (!row) return null;
    let includedMetrics = ["members","humans","bots","online","joins_today","joins_3d","joins_7d","joins_14d","joins_30d","joins_45d","messages","voice","xp","coins","purchases","top_user"];
    try { if (row.included_metrics) includedMetrics = JSON.parse(row.included_metrics); } catch {}

    return {
      guildId: row.guild_id,
      enabled: !!row.enabled,
      channelId: row.channel_id,
      messageId: row.message_id,
      status: row.status || 'NOT_CREATED',
      updateMode: row.update_mode || 'edit',
      reportInterval: row.report_interval ?? 300,
      includedMetrics,
      embedTitle: row.embed_title || '📊 Server Analytics',
      embedColor: row.embed_color || '#5865F2',
      embedFooter: row.embed_footer || '🎮 Live Server Analytics • Vishwa Bot',
      showServerIcon: row.show_server_icon !== undefined ? !!row.show_server_icon : true,
      showTimestamp: row.show_timestamp !== undefined ? !!row.show_timestamp : true,
      lastEditedAt: row.last_edited_at,
      updatedAt: row.updated_at
    };
  }

  update(guildId, updates) {
    this.get(guildId);
    const fields = [];
    const values = [];

    const fieldMap = {
      enabled: ['enabled', val => val ? 1 : 0],
      channelId: ['channel_id', val => val || null],
      messageId: ['message_id', val => val || null],
      status: ['status', val => String(val || 'NOT_CREATED')],
      updateMode: ['update_mode', val => val === 'send' ? 'send' : 'edit'],
      reportInterval: ['report_interval', val => Math.max(30, parseInt(val) || 300)],
      includedMetrics: ['included_metrics', val => JSON.stringify(Array.isArray(val) ? val : [])],
      embedTitle: ['embed_title', val => val || '📊 Server Analytics'],
      embedColor: ['embed_color', val => val || '#5865F2'],
      embedFooter: ['embed_footer', val => val || '🎮 Live Server Analytics • Vishwa Bot'],
      showServerIcon: ['show_server_icon', val => val ? 1 : 0],
      showTimestamp: ['show_timestamp', val => val ? 1 : 0],
      lastEditedAt: ['last_edited_at', val => val || new Date().toISOString()]
    };

    for (const [key, [colName, transform]] of Object.entries(fieldMap)) {
      if (updates[key] !== undefined) {
        fields.push(`${colName} = ?`);
        values.push(transform(updates[key]));
      }
    }

    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(guildId);
      const sql = `UPDATE guild_analytics_reports SET ${fields.join(', ')} WHERE guild_id = ?`;
      this.db.prepare(sql).run(...values);
    }

    return this.get(guildId);
  }

  logAction(guildId, status, { channelId = null, details = null } = {}) {
    this.configs.get(guildId);
    const logId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const timestamp = new Date().toISOString();
    const detailsStr = details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null;

    this.db.prepare(`
      INSERT INTO analytics_report_logs (log_id, guild_id, channel_id, status, details, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(logId, guildId, channelId || null, status, detailsStr, timestamp);

    return { id: logId, guildId, channelId, status, details: detailsStr, timestamp };
  }

  listLogs(guildId, limit = 50) {
    this.configs.get(guildId);
    const rows = this.db.prepare('SELECT * FROM analytics_report_logs WHERE guild_id = ? ORDER BY timestamp DESC LIMIT ?').all(guildId, limit);
    return rows.map(r => ({
      id: r.log_id,
      guildId: r.guild_id,
      channelId: r.channel_id,
      status: r.status,
      details: r.details,
      timestamp: r.timestamp
    }));
  }
}

class QuestRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_quests WHERE quest_id = ?');
    this.selectAllStmt = db.prepare('SELECT * FROM guild_quests WHERE guild_id = ? ORDER BY created_at DESC');
    this.insertStmt = db.prepare(`
      INSERT INTO guild_quests (
        quest_id, guild_id, name, description, icon, banner_image, category, quest_type, objective_type, custom_type, target_value, rewards, start_date, end_date, cooldown, repeatable, max_completions, enabled, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    this.updateStmt = db.prepare(`
      UPDATE guild_quests SET
        name = COALESCE(?, name),
        description = COALESCE(?, description),
        icon = COALESCE(?, icon),
        banner_image = COALESCE(?, banner_image),
        category = COALESCE(?, category),
        quest_type = COALESCE(?, quest_type),
        objective_type = COALESCE(?, objective_type),
        custom_type = COALESCE(?, custom_type),
        target_value = COALESCE(?, target_value),
        rewards = COALESCE(?, rewards),
        start_date = COALESCE(?, start_date),
        end_date = COALESCE(?, end_date),
        cooldown = COALESCE(?, cooldown),
        repeatable = COALESCE(?, repeatable),
        max_completions = COALESCE(?, max_completions),
        enabled = COALESCE(?, enabled),
        updated_at = CURRENT_TIMESTAMP
      WHERE quest_id = ? AND guild_id = ?
    `);
    this.deleteStmt = db.prepare('DELETE FROM guild_quests WHERE quest_id = ? AND guild_id = ?');
  }

  get(questId) {
    const row = this.selectStmt.get(questId);
    if (!row) return null;
    return this._mapQuest(row);
  }

  getAll(guildId) {
    this.configs.get(guildId);
    const rows = this.selectAllStmt.all(guildId);
    return rows.map((r) => this._mapQuest(r));
  }

  add(guildId, questData) {
    this.configs.get(guildId);
    const questId = questData.questId || questData.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 7));
    const now = new Date().toISOString();

    let rewardsStr = '[]';
    if (questData.rewards) {
      rewardsStr = typeof questData.rewards === 'string' ? questData.rewards : JSON.stringify(questData.rewards);
    }

    this.insertStmt.run(
      questId,
      guildId,
      questData.name || 'New Quest',
      questData.description || '',
      questData.icon || '🗺️',
      questData.bannerImage || questData.banner_image || null,
      questData.category || 'General',
      questData.questType || questData.quest_type || 'Daily',
      questData.objectiveType || questData.objective_type || 'message_count',
      questData.customType || questData.custom_type || null,
      parseInt(questData.targetValue || questData.target_value) || 1,
      rewardsStr,
      questData.startDate || questData.start_date || null,
      questData.endDate || questData.end_date || null,
      parseInt(questData.cooldown) || 0,
      questData.repeatable !== undefined ? (questData.repeatable ? 1 : 0) : 1,
      parseInt(questData.maxCompletions || questData.max_completions) || 0,
      questData.enabled !== undefined ? (questData.enabled ? 1 : 0) : 1,
      now,
      now
    );

    return this.get(questId);
  }

  update(guildId, questId, updates) {
    this.configs.get(guildId);
    let rewardsStr = null;
    if (updates.rewards !== undefined) {
      rewardsStr = typeof updates.rewards === 'string' ? updates.rewards : JSON.stringify(updates.rewards);
    }

    this.updateStmt.run(
      updates.name !== undefined ? updates.name : null,
      updates.description !== undefined ? updates.description : null,
      updates.icon !== undefined ? updates.icon : null,
      updates.bannerImage !== undefined ? updates.bannerImage : (updates.banner_image !== undefined ? updates.banner_image : null),
      updates.category !== undefined ? updates.category : null,
      updates.questType !== undefined ? updates.questType : (updates.quest_type !== undefined ? updates.quest_type : null),
      updates.objectiveType !== undefined ? updates.objectiveType : (updates.objective_type !== undefined ? updates.objective_type : null),
      updates.customType !== undefined ? updates.customType : (updates.custom_type !== undefined ? updates.custom_type : null),
      updates.targetValue !== undefined ? parseInt(updates.targetValue) : (updates.target_value !== undefined ? parseInt(updates.target_value) : null),
      rewardsStr,
      updates.startDate !== undefined ? updates.startDate : (updates.start_date !== undefined ? updates.start_date : null),
      updates.endDate !== undefined ? updates.endDate : (updates.end_date !== undefined ? updates.end_date : null),
      updates.cooldown !== undefined ? parseInt(updates.cooldown) : null,
      updates.repeatable !== undefined ? (updates.repeatable ? 1 : 0) : null,
      updates.maxCompletions !== undefined ? parseInt(updates.maxCompletions) : (updates.max_completions !== undefined ? parseInt(updates.max_completions) : null),
      updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : null,
      questId,
      guildId
    );

    return this.get(questId);
  }

  delete(guildId, questId) {
    this.configs.get(guildId);
    const res = this.deleteStmt.run(questId, guildId);
    return res.changes > 0;
  }

  duplicate(guildId, questId) {
    const existing = this.get(questId);
    if (!existing) return null;
    const duplicatedData = {
      ...existing,
      id: undefined,
      questId: undefined,
      name: `${existing.name} (Copy)`
    };
    return this.add(guildId, duplicatedData);
  }

  toggle(guildId, questId, enabled) {
    return this.update(guildId, questId, { enabled: !!enabled });
  }

  _mapQuest(r) {
    let rewards = [];
    try { rewards = JSON.parse(r.rewards || '[]'); } catch (e) { rewards = []; }
    return {
      id: r.quest_id,
      questId: r.quest_id,
      guildId: r.guild_id,
      name: r.name,
      description: r.description,
      icon: r.icon || '🗺️',
      bannerImage: r.banner_image || null,
      category: r.category || 'General',
      questType: r.quest_type || 'Daily',
      objectiveType: r.objective_type || 'message_count',
      customType: r.custom_type || null,
      targetValue: r.target_value || 1,
      rewards,
      startDate: r.start_date || null,
      endDate: r.end_date || null,
      cooldown: r.cooldown || 0,
      repeatable: !!r.repeatable,
      maxCompletions: r.max_completions || 0,
      enabled: !!r.enabled,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }
}

class UserQuestProgressRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM user_quest_progress WHERE guild_id = ? AND user_id = ? AND quest_id = ?');
    this.selectAllUserStmt = db.prepare('SELECT * FROM user_quest_progress WHERE guild_id = ? AND user_id = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO user_quest_progress (
        id, guild_id, user_id, quest_id, current_progress, completed, completion_count, last_completed_at, claimed, claimed_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(id) DO UPDATE SET
        current_progress = excluded.current_progress,
        completed = excluded.completed,
        completion_count = excluded.completion_count,
        last_completed_at = excluded.last_completed_at,
        claimed = excluded.claimed,
        claimed_at = excluded.claimed_at,
        updated_at = CURRENT_TIMESTAMP
    `);
  }

  get(guildId, userId, questId) {
    const row = this.selectStmt.get(guildId, userId, questId);
    if (!row) return null;
    return this._mapProgress(row);
  }

  getUserProgress(guildId, userId) {
    this.configs.get(guildId);
    const rows = this.selectAllUserStmt.all(guildId, userId);
    return rows.map((r) => this._mapProgress(r));
  }

  /**
   * v6.17: members with completed-but-unclaimed quests, for the quest
   * nudge in ReminderService. No ready-made query existed — this is
   * the minimal one. Returns [{ userId, unclaimed }] (one row per
   * member, only members who actually have something to claim).
   * @param {string} guildId
   * @returns {Array<{userId:string, unclaimed:number}>}
   */
  getUnclaimedCompleted(guildId) {
    this.configs.get(guildId);
    const rows = this.db.prepare(`
      SELECT user_id AS userId, COUNT(*) AS unclaimed
      FROM user_quest_progress
      WHERE guild_id = ? AND completed = 1 AND claimed = 0
      GROUP BY user_id
    `).all(guildId);
    return rows.map((r) => ({ userId: r.userId, unclaimed: r.unclaimed || 0 }));
  }

  saveProgress(guildId, userId, questId, data) {
    this.configs.get(guildId);
    const id = `${guildId}:${userId}:${questId}`;
    const current = this.get(guildId, userId, questId);

    const progress = data.currentProgress !== undefined ? data.currentProgress : (current ? current.currentProgress : 0);
    const completed = data.completed !== undefined ? (data.completed ? 1 : 0) : (current ? (current.completed ? 1 : 0) : 0);
    const completionCount = data.completionCount !== undefined ? data.completionCount : (current ? current.completionCount : 0);
    const lastCompletedAt = data.lastCompletedAt || (current ? current.lastCompletedAt : null);
    const claimed = data.claimed !== undefined ? (data.claimed ? 1 : 0) : (current ? (current.claimed ? 1 : 0) : 0);
    const claimedAt = data.claimedAt || (current ? current.claimedAt : null);

    this.upsertStmt.run(
      id,
      guildId,
      userId,
      questId,
      progress,
      completed,
      completionCount,
      lastCompletedAt,
      claimed,
      claimedAt
    );

    return this.get(guildId, userId, questId);
  }

  _mapProgress(r) {
    return {
      id: r.id,
      guildId: r.guild_id,
      userId: r.user_id,
      questId: r.quest_id,
      currentProgress: r.current_progress || 0,
      completed: !!r.completed,
      completionCount: r.completion_count || 0,
      lastCompletedAt: r.last_completed_at || null,
      claimed: !!r.claimed,
      claimedAt: r.claimed_at || null,
      updatedAt: r.updated_at
    };
  }
}

class QuestSettingsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_quest_settings WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_quest_settings (guild_id) VALUES (?)');
  }

  get(guildId) {
    this.configs.get(guildId); // Ensure config exists
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    return this._mapSettings(row);
  }

  update(guildId, updates) {
    this.get(guildId);
    const fields = [];
    const values = [];

    const fieldMap = {
      autoGeneration: ['auto_generation', val => val ? 1 : 0],
      dailyQuestCount: ['daily_quest_count', val => parseInt(val) || 4],
      weeklyQuestCount: ['weekly_quest_count', val => parseInt(val) || 5],
      monthlyQuestCount: ['monthly_quest_count', val => parseInt(val) || 5],
      dailyRewardCoinsMin: ['daily_reward_coins_min', val => parseInt(val) || 10],
      dailyRewardCoinsMax: ['daily_reward_coins_max', val => parseInt(val) || 50],
      dailyRewardXpMin: ['daily_reward_xp_min', val => parseInt(val) || 10],
      dailyRewardXpMax: ['daily_reward_xp_max', val => parseInt(val) || 40],
      weeklyRewardCoinsMin: ['weekly_reward_coins_min', val => parseInt(val) || 150],
      weeklyRewardCoinsMax: ['weekly_reward_coins_max', val => parseInt(val) || 500],
      weeklyRewardXpMin: ['weekly_reward_xp_min', val => parseInt(val) || 100],
      weeklyRewardXpMax: ['weekly_reward_xp_max', val => parseInt(val) || 300],
      monthlyRewardCoinsMin: ['monthly_reward_coins_min', val => parseInt(val) || 500],
      monthlyRewardCoinsMax: ['monthly_reward_coins_max', val => parseInt(val) || 1500],
      monthlyRewardXpMin: ['monthly_reward_xp_min', val => parseInt(val) || 500],
      monthlyRewardXpMax: ['monthly_reward_xp_max', val => parseInt(val) || 1000],
      resetHour: ['reset_hour', val => parseInt(val) || 0],
      enableEventQuests: ['enable_event_quests', val => val ? 1 : 0],
      questChannelId: ['quest_channel_id', val => val || null],
      questLogChannelId: ['quest_log_channel_id', val => val || null],
      questPanelMessageId: ['quest_panel_message_id', val => val || null]
    };

    for (const [key, [colName, transform]] of Object.entries(fieldMap)) {
      if (updates[key] !== undefined) {
        fields.push(`${colName} = ?`);
        values.push(transform(updates[key]));
      }
    }

    if (fields.length > 0) {
      fields.push('updated_at = CURRENT_TIMESTAMP');
      values.push(guildId);
      const sql = `UPDATE guild_quest_settings SET ${fields.join(', ')} WHERE guild_id = ?`;
      this.db.prepare(sql).run(...values);
    }

    return this.get(guildId);
  }

  _mapSettings(r) {
    if (!r) return null;
    return {
      guildId: r.guild_id,
      autoGeneration: !!r.auto_generation,
      dailyQuestCount: r.daily_quest_count,
      weeklyQuestCount: r.weekly_quest_count,
      monthlyQuestCount: r.monthly_quest_count,
      dailyRewardCoinsMin: r.daily_reward_coins_min,
      dailyRewardCoinsMax: r.daily_reward_coins_max,
      dailyRewardXpMin: r.daily_reward_xp_min,
      dailyRewardXpMax: r.daily_reward_xp_max,
      weeklyRewardCoinsMin: r.weekly_reward_coins_min,
      weeklyRewardCoinsMax: r.weekly_reward_coins_max,
      weeklyRewardXpMin: r.weekly_reward_xp_min,
      weeklyRewardXpMax: r.weekly_reward_xp_max,
      monthlyRewardCoinsMin: r.monthly_reward_coins_min,
      monthlyRewardCoinsMax: r.monthly_reward_coins_max,
      monthlyRewardXpMin: r.monthly_reward_xp_min,
      monthlyRewardXpMax: r.monthly_reward_xp_max,
      resetHour: r.reset_hour,
      enableEventQuests: !!r.enable_event_quests,
      questChannelId: r.quest_channel_id,
      questLogChannelId: r.quest_log_channel_id,
      questPanelMessageId: r.quest_panel_message_id,
      updatedAt: r.updated_at
    };
  }
}

class QuestRotationRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM quest_rotations WHERE guild_id = ? AND rotation_type = ?');
    this.selectAllStmt = db.prepare('SELECT * FROM quest_rotations WHERE guild_id = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO quest_rotations (guild_id, rotation_type, last_reset, next_reset)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(guild_id, rotation_type) DO UPDATE SET
        last_reset = excluded.last_reset,
        next_reset = excluded.next_reset
    `);
  }

  get(guildId, rotationType) {
    const row = this.selectStmt.get(guildId, rotationType);
    if (!row) return null;
    return {
      guildId: row.guild_id,
      rotationType: row.rotation_type,
      lastReset: row.last_reset,
      nextReset: row.next_reset
    };
  }

  getAll(guildId) {
    const rows = this.selectAllStmt.all(guildId);
    return rows.map(row => ({
      guildId: row.guild_id,
      rotationType: row.rotation_type,
      lastReset: row.last_reset,
      nextReset: row.next_reset
    }));
  }

  saveRotation(guildId, rotationType, lastReset, nextReset) {
    this.configs.get(guildId);
    this.upsertStmt.run(guildId, rotationType, lastReset, nextReset);
    return this.get(guildId, rotationType);
  }
}

class SocialQuestsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM social_media_quests WHERE guild_id = ?');
    this.selectTypeStmt = db.prepare('SELECT * FROM social_media_quests WHERE guild_id = ? AND quest_type = ?');
    this.insertStmt = db.prepare(`
      INSERT OR IGNORE INTO social_media_quests (guild_id, quest_type, title, description, enabled, reward_coins, target_url)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    this.updateStmt = db.prepare(`
      UPDATE social_media_quests
      SET title = ?, description = ?, enabled = ?, reward_coins = ?, target_url = ?, updated_at = CURRENT_TIMESTAMP
      WHERE guild_id = ? AND quest_type = ?
    `);
  }

  get(guildId) {
    this.configs.get(guildId);
    // Auto-seed default quests if they don't exist
    this.insertStmt.run(guildId, 'youtube', 'Subscribe to our YouTube', 'Subscribe to our official YouTube channel and upload proof.', 1, 200, 'https://youtube.com');
    this.insertStmt.run(guildId, 'instagram', 'Follow our Instagram', 'Follow our official Instagram profile and upload proof.', 1, 200, 'https://instagram.com');

    const rows = this.selectStmt.all(guildId);
    return rows.map(r => this._mapQuest(r));
  }

  getType(guildId, type) {
    this.get(guildId); // ensure seeded
    const row = this.selectTypeStmt.get(guildId, type);
    return row ? this._mapQuest(row) : null;
  }

  update(guildId, type, updates) {
    const current = this.getType(guildId, type);
    if (!current) return null;

    const title = updates.title !== undefined ? updates.title : current.title;
    const description = updates.description !== undefined ? updates.description : current.description;
    const enabled = updates.enabled !== undefined ? (updates.enabled ? 1 : 0) : (current.enabled ? 1 : 0);
    const rewardCoins = updates.rewardCoins !== undefined ? parseInt(updates.rewardCoins) || 0 : current.rewardCoins;
    const targetUrl = updates.targetUrl !== undefined ? updates.targetUrl : current.targetUrl;

    this.updateStmt.run(title, description, enabled, rewardCoins, targetUrl, guildId, type);
    return this.getType(guildId, type);
  }

  _mapQuest(r) {
    if (!r) return null;
    return {
      guildId: r.guild_id,
      questType: r.quest_type,
      title: r.title,
      description: r.description,
      enabled: !!r.enabled,
      rewardCoins: r.reward_coins,
      targetUrl: r.target_url,
      updatedAt: r.updated_at
    };
  }
}

class SocialSubmissionsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectAllStmt = db.prepare('SELECT * FROM social_media_submissions WHERE guild_id = ? ORDER BY submitted_at DESC');
    this.selectPendingStmt = db.prepare('SELECT * FROM social_media_submissions WHERE guild_id = ? AND status = "pending" ORDER BY submitted_at DESC');
    this.selectUserQuestStmt = db.prepare('SELECT * FROM social_media_submissions WHERE guild_id = ? AND user_id = ? AND quest_type = ?');
    this.selectIdStmt = db.prepare('SELECT * FROM social_media_submissions WHERE id = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO social_media_submissions (guild_id, user_id, quest_type, username, proof_url, status, submitted_at, reviewed_at, moderator_id, reason, attachment_filename, message_id)
      VALUES (?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP, NULL, NULL, NULL, ?, ?)
      ON CONFLICT(guild_id, user_id, quest_type) DO UPDATE SET
        username = excluded.username,
        proof_url = excluded.proof_url,
        status = 'pending',
        submitted_at = CURRENT_TIMESTAMP,
        reviewed_at = NULL,
        moderator_id = NULL,
        reason = NULL,
        attachment_filename = excluded.attachment_filename,
        message_id = excluded.message_id
    `);
    this.reviewStmt = db.prepare(`
      UPDATE social_media_submissions
      SET status = ?, moderator_id = ?, reason = ?, reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
  }

  getAll(guildId) {
    const rows = this.selectAllStmt.all(guildId);
    return rows.map(r => this._mapSubmission(r));
  }

  getPending(guildId) {
    const rows = this.selectPendingStmt.all(guildId);
    return rows.map(r => this._mapSubmission(r));
  }

  getUserSubmission(guildId, userId, questType) {
    const row = this.selectUserQuestStmt.get(guildId, userId, questType);
    return row ? this._mapSubmission(row) : null;
  }

  get(submissionId) {
    const row = this.selectIdStmt.get(submissionId);
    return row ? this._mapSubmission(row) : null;
  }

  submit(guildId, userId, questType, username, proofUrl, attachmentFilename = null, messageId = null) {
    this.configs.get(guildId);
    this.upsertStmt.run(guildId, userId, questType, username, proofUrl, attachmentFilename, messageId);
    return this.getUserSubmission(guildId, userId, questType);
  }

  review(submissionId, status, moderatorId, reason) {
    this.reviewStmt.run(status, moderatorId, reason, submissionId);
    return this.get(submissionId);
  }

  _mapSubmission(r) {
    if (!r) return null;
    return {
      id: r.id,
      guildId: r.guild_id,
      userId: r.user_id,
      questType: r.quest_type,
      username: r.username,
      proofUrl: r.proof_url,
      status: r.status,
      moderatorId: r.moderator_id,
      reason: r.reason,
      submittedAt: r.submitted_at,
      reviewedAt: r.reviewed_at,
      attachmentFilename: r.attachment_filename,
      messageId: r.message_id
    };
  }
}

class PendingDmSessionsRepository {
  constructor(db) {
    this.db = db;
    this.selectStmt = db.prepare('SELECT * FROM pending_dm_sessions WHERE user_id = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO pending_dm_sessions (user_id, guild_id, quest_type, created_at)
      VALUES (?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id) DO UPDATE SET
        guild_id = excluded.guild_id,
        quest_type = excluded.quest_type,
        created_at = CURRENT_TIMESTAMP
    `);
    this.deleteStmt = db.prepare('DELETE FROM pending_dm_sessions WHERE user_id = ?');
  }

  get(userId) {
    const row = this.selectStmt.get(userId);
    if (!row) return null;
    return {
      userId: row.user_id,
      guildId: row.guild_id,
      questType: row.quest_type,
      createdAt: row.created_at
    };
  }

  set(userId, guildId, questType) {
    this.upsertStmt.run(userId, guildId, questType);
    return this.get(userId);
  }

  delete(userId) {
    this.deleteStmt.run(userId);
  }
}

class PersistentPanelsRepository {
  constructor(db) {
    this.db = db;
    this.selectAllStmt = db.prepare('SELECT * FROM persistent_panels WHERE guild_id = ?');
    this.selectTypeStmt = db.prepare('SELECT * FROM persistent_panels WHERE guild_id = ? AND panel_type = ?');
    this.upsertStmt = db.prepare(`
      INSERT INTO persistent_panels (guild_id, panel_type, channel_id, message_id, status, updated_at)
      VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(guild_id, panel_type) DO UPDATE SET
        channel_id = excluded.channel_id,
        message_id = excluded.message_id,
        status = excluded.status,
        updated_at = CURRENT_TIMESTAMP
    `);
    this.deleteStmt = db.prepare('DELETE FROM persistent_panels WHERE guild_id = ? AND panel_type = ?');
  }

  getAll(guildId) {
    const rows = this.selectAllStmt.all(guildId);
    return rows.map(r => this._mapPanel(r));
  }

  get(guildId, panelType) {
    const row = this.selectTypeStmt.get(guildId, panelType);
    return row ? this._mapPanel(row) : null;
  }

  set(guildId, panelType, channelId, messageId, status) {
    this.upsertStmt.run(guildId, panelType, channelId, messageId, status);
    return this.get(guildId, panelType);
  }

  delete(guildId, panelType) {
    this.deleteStmt.run(guildId, panelType);
  }

  _mapPanel(r) {
    if (!r) return null;
    return {
      guildId: r.guild_id,
      panelType: r.panel_type,
      channelId: r.channel_id,
      messageId: r.message_id,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  }
}

class GuildVipSettingsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_vip_settings WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_vip_settings (guild_id) VALUES (?)');
  }

  ensureVipShopItems(guildId, settings) {
    const hasRolesCat = this.db.prepare('SELECT 1 FROM guild_shop_categories WHERE name = ? AND guild_id = ?').get('Roles', guildId);
    if (!hasRolesCat) {
      const catId = 'roles_cat_default';
      this.db.prepare(`
        INSERT OR IGNORE INTO guild_shop_categories (category_id, guild_id, name, description, icon, color, display_order, is_hidden, enabled)
        VALUES (?, ?, 'Roles', 'Discord Role Rewards & Privileges', '🛡️', '#3b82f6', 1, 0, 1)
      `).run(catId, guildId);
    }

    // v6.4: the hand-made "VIP" item at 1,000 vy Coin that the live board
    // showed NEVER granted a tier — only items whose id starts with
    // 'vip_role_tier_' do (EconomyHubManager checks the id prefix).
    // Convert it into the real tier-1 item: re-id it to the tier-1 id
    // (and re-point any inventory / order rows at the old id), so buying
    // it now grants +10% like the board promises. The tier-1 price stays
    // the standard price (settings.vipPrice, default 2,000) so the board
    // matches the July screenshot — VIP 2,000 / VIP+ 3,500 / MVP 5,000 /
    // Elite 7,500 / Legend 10,000. (v6 briefly made it 1,000; that put
    // the wrong price on the board.)
    const tier1Id = `vip_role_tier_1_${guildId}`;
    const tier1Price = settings.vipPrice;
    try {
      const manualVip = this.db.prepare(`
        SELECT item_id FROM guild_shop_items
        WHERE guild_id = ? AND LOWER(TRIM(name)) = 'vip' AND price = 1000
          AND item_id NOT LIKE 'vip_role_tier_%' AND is_hidden = 0
        LIMIT 1
      `).get(guildId);
      if (manualVip) {
        const oldId = manualVip.item_id;
        // If a seeded tier-1 row already exists, drop it — the converted
        // manual item takes its place at 1,000.
        this.db.prepare('DELETE FROM guild_shop_items WHERE item_id = ? AND guild_id = ?').run(tier1Id, guildId);
        this.db.prepare(`
          UPDATE guild_shop_items SET item_id = ?, reward_type = 'vip_role',
            description = 'Purchase the visual VIP rank for +10% multiplier bonuses on daily, weekly, and monthly claims!',
            category = 'Roles', icon = '🟢'
          WHERE item_id = ? AND guild_id = ?
        `).run(tier1Id, oldId, guildId);
        for (const table of ['inventory', 'guild_orders']) {
          try { this.db.prepare(`UPDATE ${table} SET item_id = ? WHERE item_id = ? AND guild_id = ?`).run(tier1Id, oldId, guildId); } catch (e) { /* table/column may not exist */ }
        }
        console.log(`[VipSettings] Converted manual VIP (1,000) item ${oldId} into tier-1 item ${tier1Id} in guild ${guildId}`);
      }
    } catch (e) { /* conversion is best-effort; tier seeding below still runs */ }

    const tiers = [
      { id: `vip_role_tier_1_${guildId}`, name: 'VIP', price: tier1Price, roleId: settings.vipRoleId, enabled: settings.vipEnabled, icon: '🟢', desc: 'Purchase the visual VIP rank for +10% multiplier bonuses on daily, weekly, and monthly claims!' },
      { id: `vip_role_tier_2_${guildId}`, name: 'VIP+', price: settings.vipPlusPrice, roleId: settings.vipPlusRoleId, enabled: settings.vipPlusEnabled, icon: '🔵', desc: 'Purchase the visual VIP+ rank for +15% multiplier bonuses on daily, weekly, and monthly claims!' },
      { id: `vip_role_tier_3_${guildId}`, name: 'MVP', price: settings.mvpPrice, roleId: settings.mvpRoleId, enabled: settings.mvpEnabled, icon: '🟣', desc: 'Purchase the visual MVP rank for +20% multiplier bonuses and an exclusive MVP profile badge!' },
      { id: `vip_role_tier_4_${guildId}`, name: 'Elite', price: settings.elitePrice, roleId: settings.eliteRoleId, enabled: settings.eliteEnabled, icon: '🟠', desc: 'Purchase the visual Elite rank for +25% multiplier bonuses, an exclusive badge, border, and chat title!' },
      { id: `vip_role_tier_5_${guildId}`, name: 'Legend', price: settings.legendPrice, roleId: settings.legendRoleId, enabled: settings.legendEnabled, icon: '🟡', desc: 'Purchase the visual Legend rank for +30% multiplier bonuses, exclusive Legend badge, and future cosmetics!' }
    ];

    for (const tier of tiers) {
      const existing = this.db.prepare('SELECT * FROM guild_shop_items WHERE item_id = ? AND guild_id = ?').get(tier.id, guildId);
      if (!existing) {
        this.db.prepare(`
          INSERT INTO guild_shop_items (
            item_id, guild_id, name, description, price, category, reward_type, icon, role_id, stock, unlimited_stock, is_hidden, requires_approval, refund_allowed
          ) VALUES (?, ?, ?, ?, ?, 'Roles', 'vip_role', ?, ?, -1, 1, ?, 0, 0)
        `).run(tier.id, guildId, tier.name, tier.desc, tier.price, tier.icon, tier.roleId || null, tier.enabled ? 0 : 1);
      } else {
        // v5: also backfill the tier description if it was ever cleared,
        // so a tier item never shows "No description." on the board.
        this.db.prepare(`
          UPDATE guild_shop_items SET
            price = ?,
            role_id = ?,
            is_hidden = ?,
            description = CASE WHEN description IS NULL OR TRIM(description) = '' THEN ? ELSE description END
          WHERE item_id = ? AND guild_id = ?
        `).run(tier.price, tier.roleId || null, tier.enabled ? 0 : 1, tier.desc, tier.id, guildId);
      }
    }
  }

  get(guildId) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    const settings = !row ? {
        guildId,
        vipRoleId: null,
        vipPrice: 2000,
        vipDailyBonus: 10,
        vipWeeklyBonus: 10,
        vipMonthlyBonus: 10,
        vipEnabled: true,
        
        vipPlusRoleId: null,
        vipPlusPrice: 3500,
        vipPlusDailyBonus: 15,
        vipPlusWeeklyBonus: 15,
        vipPlusMonthlyBonus: 15,
        vipPlusEnabled: true,
        
        mvpRoleId: null,
        mvpPrice: 5000,
        mvpDailyBonus: 20,
        mvpWeeklyBonus: 20,
        mvpMonthlyBonus: 20,
        mvpEnabled: true,
        
        eliteRoleId: null,
        elitePrice: 7500,
        eliteDailyBonus: 25,
        eliteWeeklyBonus: 25,
        eliteMonthlyBonus: 25,
        eliteEnabled: true,
        
        legendRoleId: null,
        legendPrice: 10000,
        legendDailyBonus: 30,
        legendWeeklyBonus: 30,
        legendMonthlyBonus: 30,
        legendEnabled: true,
        vipDurationDays: 30
      } : {
      guildId: row.guild_id,
      vipRoleId: row.vip_role_id || null,
      vipPrice: row.vip_price !== undefined ? row.vip_price : 2000,
      vipDailyBonus: row.vip_daily_bonus !== undefined ? row.vip_daily_bonus : 10,
      vipWeeklyBonus: row.vip_weekly_bonus !== undefined ? row.vip_weekly_bonus : 10,
      vipMonthlyBonus: row.vip_monthly_bonus !== undefined ? row.vip_monthly_bonus : 10,
      vipEnabled: row.vip_enabled !== undefined ? !!row.vip_enabled : true,
      
      vipPlusRoleId: row.vip_plus_role_id || null,
      vipPlusPrice: row.vip_plus_price !== undefined ? row.vip_plus_price : 3500,
      vipPlusDailyBonus: row.vip_plus_daily_bonus !== undefined ? row.vip_plus_daily_bonus : 15,
      vipPlusWeeklyBonus: row.vip_plus_weekly_bonus !== undefined ? row.vip_plus_weekly_bonus : 15,
      vipPlusMonthlyBonus: row.vip_plus_monthly_bonus !== undefined ? row.vip_plus_monthly_bonus : 15,
      vipPlusEnabled: row.vip_plus_enabled !== undefined ? !!row.vip_plus_enabled : true,
      
      mvpRoleId: row.mvp_role_id || null,
      mvpPrice: row.mvp_price !== undefined ? row.mvp_price : 5000,
      mvpDailyBonus: row.mvp_daily_bonus !== undefined ? row.mvp_daily_bonus : 20,
      mvpWeeklyBonus: row.mvp_weekly_bonus !== undefined ? row.mvp_weekly_bonus : 20,
      mvpMonthlyBonus: row.mvp_monthly_bonus !== undefined ? row.mvp_monthly_bonus : 20,
      mvpEnabled: row.mvp_enabled !== undefined ? !!row.mvp_enabled : true,
      
      eliteRoleId: row.elite_role_id || null,
      elitePrice: row.elite_price !== undefined ? row.elite_price : 7500,
      eliteDailyBonus: row.elite_daily_bonus !== undefined ? row.elite_daily_bonus : 25,
      eliteWeeklyBonus: row.elite_weekly_bonus !== undefined ? row.elite_weekly_bonus : 25,
      eliteMonthlyBonus: row.elite_monthly_bonus !== undefined ? row.elite_monthly_bonus : 25,
      eliteEnabled: row.elite_enabled !== undefined ? !!row.elite_enabled : true,
      
      legendRoleId: row.legend_role_id || null,
      legendPrice: row.legend_price !== undefined ? row.legend_price : 10000,
      legendDailyBonus: row.legend_daily_bonus !== undefined ? row.legend_daily_bonus : 30,
      legendWeeklyBonus: row.legend_weekly_bonus !== undefined ? row.legend_weekly_bonus : 30,
      legendMonthlyBonus: row.legend_monthly_bonus !== undefined ? row.legend_monthly_bonus : 30,
      legendEnabled: row.legend_enabled !== undefined ? !!row.legend_enabled : true,
      vipDurationDays: row.vip_duration_days !== undefined ? row.vip_duration_days : 30
    };

    this.ensureVipShopItems(guildId, settings);
    return settings;
  }

  update(guildId, updates) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId);

    const keys = [];
    const values = [];

    // Map camelCase fields to snake_case column names
    const fieldMapping = {
      vipRoleId: 'vip_role_id',
      vipPrice: 'vip_price',
      vipDailyBonus: 'vip_daily_bonus',
      vipWeeklyBonus: 'vip_weekly_bonus',
      vipMonthlyBonus: 'vip_monthly_bonus',
      vipEnabled: 'vip_enabled',
      
      vipPlusRoleId: 'vip_plus_role_id',
      vipPlusPrice: 'vip_plus_price',
      vipPlusDailyBonus: 'vip_plus_daily_bonus',
      vipPlusWeeklyBonus: 'vip_plus_weekly_bonus',
      vipPlusMonthlyBonus: 'vip_plus_monthly_bonus',
      vipPlusEnabled: 'vip_plus_enabled',
      
      mvpRoleId: 'mvp_role_id',
      mvpPrice: 'mvp_price',
      mvpDailyBonus: 'mvp_daily_bonus',
      mvpWeeklyBonus: 'mvp_weekly_bonus',
      mvpMonthlyBonus: 'mvp_monthly_bonus',
      mvpEnabled: 'mvp_enabled',
      
      eliteRoleId: 'elite_role_id',
      elitePrice: 'elite_price',
      eliteDailyBonus: 'elite_daily_bonus',
      eliteWeeklyBonus: 'elite_weekly_bonus',
      eliteMonthlyBonus: 'elite_monthly_bonus',
      eliteEnabled: 'elite_enabled',
      
      legendRoleId: 'legend_role_id',
      legendPrice: 'legend_price',
      legendDailyBonus: 'legend_daily_bonus',
      legendWeeklyBonus: 'legend_weekly_bonus',
      legendMonthlyBonus: 'legend_monthly_bonus',
      legendEnabled: 'legend_enabled',
      vipDurationDays: 'vip_duration_days'
    };

    for (const [key, val] of Object.entries(updates)) {
      if (fieldMapping[key] !== undefined) {
        keys.push(`${fieldMapping[key]} = ?`);
        if (typeof val === 'boolean') {
          values.push(val ? 1 : 0);
        } else {
          values.push(val);
        }
      }
    }

    if (keys.length === 0) return this.get(guildId);

    values.push(guildId);
    const sql = `UPDATE guild_vip_settings SET ${keys.join(', ')} WHERE guild_id = ?`;
    this.db.prepare(sql).run(...values);
    this.db.save();

    return this.get(guildId);
  }
}

class UserVipMembershipsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM user_vip_memberships WHERE guild_id = ? AND user_id = ?');
    this.insertStmt = db.prepare('INSERT OR REPLACE INTO user_vip_memberships (guild_id, user_id, vip_tier, purchase_date, expiration_date, active_status) VALUES (?, ?, ?, ?, ?, ?)');
    this.updateStatusStmt = db.prepare('UPDATE user_vip_memberships SET active_status = ? WHERE guild_id = ? AND user_id = ?');
  }

  get(guildId, userId) {
    this.configs.get(guildId);
    const row = this.selectStmt.get(guildId, userId);
    if (!row) return null;
    return {
      guildId: row.guild_id,
      userId: row.user_id,
      vipTier: row.vip_tier,
      purchaseDate: row.purchase_date,
      expirationDate: row.expiration_date,
      activeStatus: !!row.active_status
    };
  }

  set(guildId, userId, vipTier, purchaseDate, expirationDate, activeStatus) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId, userId, vipTier, purchaseDate, expirationDate, activeStatus ? 1 : 0);
    this.db.save();
    return this.get(guildId, userId);
  }

  updateStatus(guildId, userId, activeStatus) {
    this.configs.get(guildId);
    this.updateStatusStmt.run(activeStatus ? 1 : 0, guildId, userId);
    this.db.save();
    return this.get(guildId, userId);
  }

  getActiveExpiredMemberships() {
    const nowStr = new Date().toISOString();
    const rows = this.db.prepare('SELECT * FROM user_vip_memberships WHERE active_status = 1 AND expiration_date <= ?').all(nowStr);
    return rows.map(row => ({
      guildId: row.guild_id,
      userId: row.user_id,
      vipTier: row.vip_tier,
      purchaseDate: row.purchase_date,
      expirationDate: row.expiration_date,
      activeStatus: !!row.active_status
    }));
  }
}

class GuildShopSettingsRepository {
  constructor(db, configs) {
    this.db = db;
    this.configs = configs;
    this.selectStmt = db.prepare('SELECT * FROM guild_shop_settings WHERE guild_id = ?');
    this.insertStmt = db.prepare('INSERT OR IGNORE INTO guild_shop_settings (guild_id) VALUES (?)');
  }

  get(guildId) {
    this.configs.get(guildId);
    this.insertStmt.run(guildId);
    const row = this.selectStmt.get(guildId);
    if (!row) {
      return {
        guildId,
        publicPurchaseFeed: false,
        purchaseFeedChannel: null,
        purchaseFeedStyle: 'embed',
        showPurchaserName: true,
        showPurchasedItem: true,
        mentionPurchaser: false,
        includeTimestamp: true,
        autoShopRefresh: false,
        shopRefreshMode: 'purchases',
        purchaseThreshold: 20,
        refreshInterval: '30m',
        deletePreviousBoard: false,
        pinLatestBoard: true,
        maxPurchaseMessages: 100,
        interactionAutoCleanup: 0
      };
    }
    return {
      guildId: row.guild_id,
      publicPurchaseFeed: !!row.public_purchase_feed,
      purchaseFeedChannel: row.purchase_feed_channel || null,
      purchaseFeedStyle: row.purchase_feed_style || 'embed',
      showPurchaserName: row.show_purchaser_name !== undefined ? !!row.show_purchaser_name : true,
      showPurchasedItem: row.show_purchased_item !== undefined ? !!row.show_purchased_item : true,
      mentionPurchaser: !!row.mention_purchaser,
      includeTimestamp: row.include_timestamp !== undefined ? !!row.include_timestamp : true,
      autoShopRefresh: !!row.auto_shop_refresh,
      shopRefreshMode: row.shop_refresh_mode || 'purchases',
      purchaseThreshold: row.purchase_threshold !== undefined ? row.purchase_threshold : 20,
      refreshInterval: row.refresh_interval || '30m',
      deletePreviousBoard: !!row.delete_previous_board,
      pinLatestBoard: row.pin_latest_board !== undefined ? !!row.pin_latest_board : true,
      maxPurchaseMessages: row.max_purchase_messages !== undefined ? row.max_purchase_messages : 100,
      interactionAutoCleanup: row.interaction_auto_cleanup !== undefined ? row.interaction_auto_cleanup : 0
    };
  }

  update(guildId, updates) {
    this.get(guildId);
    const fields = [];
    const values = [];

    const fieldMap = {
      publicPurchaseFeed: ['public_purchase_feed', val => val ? 1 : 0],
      purchaseFeedChannel: ['purchase_feed_channel', val => val || null],
      purchaseFeedStyle: ['purchase_feed_style', val => val || 'embed'],
      showPurchaserName: ['show_purchaser_name', val => val ? 1 : 0],
      showPurchasedItem: ['show_purchased_item', val => val ? 1 : 0],
      mentionPurchaser: ['mention_purchaser', val => val ? 1 : 0],
      includeTimestamp: ['include_timestamp', val => val ? 1 : 0],
      autoShopRefresh: ['auto_shop_refresh', val => val ? 1 : 0],
      shopRefreshMode: ['shop_refresh_mode', val => val || 'purchases'],
      purchaseThreshold: ['purchase_threshold', val => !isNaN(parseInt(val)) ? parseInt(val) : 20],
      refreshInterval: ['refresh_interval', val => val || '30m'],
      deletePreviousBoard: ['delete_previous_board', val => val ? 1 : 0],
      pinLatestBoard: ['pin_latest_board', val => val ? 1 : 0],
      maxPurchaseMessages: ['max_purchase_messages', val => !isNaN(parseInt(val)) ? parseInt(val) : 100],
      interactionAutoCleanup: ['interaction_auto_cleanup', val => !isNaN(parseInt(val)) ? parseInt(val) : 0]
    };

    for (const [key, [colName, transform]] of Object.entries(fieldMap)) {
      if (updates[key] !== undefined) {
        fields.push(`${colName} = ?`);
        values.push(transform(updates[key]));
      }
    }

    if (fields.length > 0) {
      values.push(guildId);
      const sql = `UPDATE guild_shop_settings SET ${fields.join(', ')} WHERE guild_id = ?`;
      this.db.prepare(sql).run(...values);
    }

    return this.get(guildId);
  }
}

const quests = new QuestRepository(sqlite, configs);
const userQuests = new UserQuestProgressRepository(sqlite, configs);
const questSettings = new QuestSettingsRepository(sqlite, configs);

// v4: persistent voice sessions + reaction dedup log. Small plain helpers
// (not full repositories) — they only need save/get-all/delete.
const voiceSessions = {
  save(guildId, userId, startedAt) {
    sqlite.prepare('INSERT INTO voice_sessions (guild_id, user_id, started_at) VALUES (?, ?, ?) ON CONFLICT(guild_id, user_id) DO UPDATE SET started_at = excluded.started_at').run(guildId, userId, startedAt);
  },
  getAll() {
    return sqlite.prepare('SELECT guild_id AS guildId, user_id AS userId, started_at AS startedAt FROM voice_sessions').all();
  },
  remove(guildId, userId) {
    sqlite.prepare('DELETE FROM voice_sessions WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
  }
};

const questReactions = {
  // Returns true only the FIRST time this user reacts to this message.
  record(guildId, userId, messageId) {
    const res = sqlite.prepare('INSERT OR IGNORE INTO quest_reaction_log (guild_id, user_id, message_id) VALUES (?, ?, ?)').run(guildId, userId, messageId);
    return res.changes > 0;
  }
};
const questRotations = new QuestRotationRepository(sqlite, configs);
const socialQuests = new SocialQuestsRepository(sqlite, configs);
const socialSubmissions = new SocialSubmissionsRepository(sqlite, configs);
const pendingDmSessions = new PendingDmSessionsRepository(sqlite);
const persistentPanels = new PersistentPanelsRepository(sqlite);

const analyticsReports = new GuildAnalyticsReportRepository(sqlite, configs);
const shopSettings = new GuildShopSettingsRepository(sqlite, configs);
const vipSettings = new GuildVipSettingsRepository(sqlite, configs);
const userVipMemberships = new UserVipMembershipsRepository(sqlite, configs);

module.exports = {
  sqlite,
  configs,
  guildConfigs: configs,
  warnings,
  plugins,
  guildPlugins: plugins,
  logs,
  moderationLogs: logs,
  cards,
  guildCards: cards,
  users,
  economy,
  levels,
  boardMessageCounts,
  giveaways,
  inventory,
  achievements,
  transactions,
  roleRewards,
  economyLogs,
  notificationSettings,
  economySettings,
  shopSettings,
  vipSettings,
  userVipMemberships,
  shopItems,
  categories,
  orders,
  storeAuditLogs,
  xpSettings,
  xpIgnored,
  xpMultipliers,
  xpLevelRewards,
  xpLevelRewardsGranted,
  postedYoutubeVideos,
  xpAntiFarmLogs,
  xpStats,
  statChannels,
  guildStatistics: statChannels,
  analyticsReports,
  guildAnalyticsReports: analyticsReports,
  quests,
  guildQuests: quests,
  userQuests,
  userQuestProgress: userQuests,
  questSettings,
  questRotations,
  voiceSessions,
  questReactions,
  socialQuests,
  socialSubmissions,
  pendingDmSessions,
  persistentPanels,
  init: () => sqlite.init(),
  // Backward compatibility layers
  ensureDataFiles: () => {}, // Schema is generated on module instantiation
  getGuildConfig: (guildId) => configs.get(guildId),
  updateGuildConfig: (guildId, updates) => configs.update(guildId, updates),
  getUserWarnings: (guildId, userId) => warnings.get(guildId, userId),
  addWarning: (guildId, userId, moderatorId, reason) => warnings.add(guildId, userId, moderatorId, reason),
  clearWarnings: (guildId, userId) => warnings.clear(guildId, userId)
};
