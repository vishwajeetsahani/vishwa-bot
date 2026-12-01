# Vishwa Bot - Complete AI Handoff & Architecture Guide

## 📌 Executive Summary
**Vishwa Bot** is a production-grade, modular Discord.js v14 bot, Express v5 REST API, and React 18 (Vite + TailwindCSS) Web Dashboard.
It features an embedded SQLite database (`sql.js` WebAssembly), canvas-based image card rendering (`@napi-rs/canvas`), an interactive Economy & Gaming Rewards system (specifically calibrated for Mobile Legends: Bang Bang diamond/coin conversion), Quests with auto-rotation, Discord-native interactive message panels, and live server statistic channels.

---

## 🗂️ Architecture & Directory Structure

```
vishwa-bot/
├── api/                             # Express REST API (v1)
│   ├── config.js                    # API settings (Port: 3001, API version)
│   ├── index.js                     # Express app setup, CORS, static dashboard serving
│   ├── middleware/auth.js           # JWT authentication middleware
│   └── routes/                      # Route handlers
│       ├── analyticsReports.js      # Persistent analytics embed channel endpoints
│       ├── auth.js                  # Dashboard login & JWT generation
│       ├── cards.js                 # Canvas card generation & live preview
│       ├── database.js              # SQLite viewer, query runner, manual backup trigger
│       ├── developer.js             # Diagnostics, error logs, memory stats
│       ├── economy.js               # Balances, streaks, shop management, orders
│       ├── goodbye.js / welcome.js  # Card & message configuration
│       ├── guilds.js                # Discord guild inspection & channels
│       ├── interactionSettings.js   # Ephemeral / private response toggles
│       ├── panels.js                # Deploy/refresh Discord UI panels
│       ├── quests.js                # Quest definitions & rotation settings
│       ├── socialQuests.js          # Screenshot submission review endpoints
│       ├── statChannels.js          # Auto-renaming voice/text counter channels
│       ├── stats.js                 # Global bot analytics
│       └── xp.js                    # XP rates, role rewards, anti-farm rules
│
├── dashboard/                       # React 18 + Vite 5 + TailwindCSS Dashboard
│   ├── dist/                        # Production build served by Express API
│   ├── src/
│   │   ├── api/client.js            # Axios client with JWT interceptor
│   │   ├── components/              # Reusable UI (Sidebar, Header, CardDesigner, QuestManager, etc.)
│   │   ├── context/                 # AuthContext, GuildContext, ToastContext
│   │   ├── pages/                   # Connected pages (Overview, Economy, Quests, Xp, Database, etc.)
│   │   └── App.jsx                  # Main dashboard router & tab switcher
│   ├── package.json                 # Dashboard frontend dependencies
│   ├── tailwind.config.js
│   └── vite.config.js
│
├── data/                            # Persistent Data Storage
│   ├── vishwa.db                    # Primary SQLite database file
│   └── errors/                      # JSON crash error dumps (handled by errorManager)
│
├── events/                          # Discord Gateway Event Listeners
│   ├── error.js                     # Discord client error logger
│   ├── interactionCreate.js         # Slash command & button interaction router
│   ├── messageCreate.js             # DM session listener for social quest proof submissions
│   └── ready.js                     # Startup worker initialization & presence
│
├── plugins/                         # Modular Bot Plugins (auto-loaded by pluginManager)
│   ├── community/                   # Stat channels & scheduled analytics reports
│   ├── economy/                     # Player balances, daily/weekly/monthly claims, shop, panels
│   ├── economy-admin/               # Admin commands (/eco, /eco-config, /xp)
│   ├── moderation/                  # AutoMod (anti-link/invite/spam) & slash moderation commands
│   ├── setup/                       # Bot onboarding (/setup, /setup-autorole, /setup-logs)
│   └── utility/                     # /ping, /help, /settings
│
├── utils/                           # Core Utilities & Services (registered in container)
│   ├── ActivityFeedService.js       # Public Discord channel announcement feed
│   ├── backupManager.js             # 6-hour automated database backup worker
│   ├── cache.js                     # In-memory TTL cache
│   ├── componentBuilder.js          # Discord action rows & button helpers
│   ├── container.js                 # Inversion-of-Control Service Container
│   ├── contentFilter.js             # Regex filters for links & Discord invites
│   ├── currencyService.js           # Guild-customizable currency names & formatting
│   ├── database.js                  # Primary SQLite DB wrapper (40+ tables, sql.js)
│   ├── duration.js                  # Time string parser ('10m', '1h', '2d')
│   ├── embedBuilder.js              # Standardized Discord embed factory
│   ├── errorManager.js              # Crash logger writing to data/errors/
│   ├── eventBus.js                  # In-memory pub/sub EventBus
│   ├── eventHandler.js              # Gateway event loader
│   ├── imageService.js              # @napi-rs/canvas card renderer (15 theme presets)
│   ├── interactionReply.js          # Safe interaction reply/defer wrapper
│   ├── logger.js                    # Discord channel embed logger
│   ├── metrics.js                   # Execution duration & command counter
│   ├── migrate.js                   # Database migration runner
│   ├── moderationService.js         # Core moderation logic (ban, kick, warn, timeout)
│   ├── notificationService.js       # Scheduled embeds & DM sender
│   ├── permissions.js               # Mod/Admin bypass rules
│   ├── pluginManager.js             # Dynamic plugin scanner & validator
│   ├── scheduler.js                 # Cron & interval scheduler
│   ├── spamTracker.js               # Sliding window spam frequency detector
│   └── templateEngine.js            # Message string placeholder interpolation
│
├── .env.example                     # Environment variables template
├── index.js                         # Main backend & bot bootstrap entry point
└── package.json                     # Root Node.js dependencies
```

---

## 🚀 How to Run the Project

### 1. Root Bot & API
```bash
npm install
npm start
# or development with nodemon:
npm run dev
```

### 2. Dashboard Frontend (Development)
```bash
cd dashboard
npm install
npm run dev
# Or build for production:
npm run build
```
*(The Express API automatically serves `dashboard/dist` when running `npm start` at root on http://localhost:3001)*

---

## 🗄️ Database Schema & Key Tables
* **Core:** `guild_configs`, `warnings`, `guild_plugins`, `moderation_logs`, `users`
* **Economy:** `economy`, `guild_economy_settings`, `economy_transactions`, `guild_shop_items`, `guild_shop_categories`, `guild_orders`
* **VIP & Subscriptions:** `guild_vip_settings`, `user_vip_memberships`
* **XP & Leveling:** `levels`, `guild_xp_settings`, `xp_multipliers`, `xp_level_rewards`, `xp_anti_farm_logs`
* **Quests:** `guild_quests`, `user_quest_progress`, `guild_quest_settings`, `quest_rotations`, `social_media_quests`, `social_media_submissions`
* **Community & Stat Channels:** `guild_stat_channels`, `stat_channel_logs`, `guild_analytics_reports`
* **Panels:** `persistent_panels` (Quest Board, Economy Board, Shop Showcase)

---

## 🛠️ Outstanding Items & Roadmap for the Next AI

**DONE in Rebuild v2 (30 Nov 2026):**

1. **All 9 dashboard pages built and wired** (`dashboard/src/pages/` + `App.jsx`, new backend `api/routes/management.js`): Notifications, Moderation, AutoMod, Roles, Community, Themes & Cards, Analytics, Bot Logs, Settings. No real tab shows "scheduled for connection" anymore (the default case in `App.jsx` remains only as a safety net for unknown tabs).

2. **All 9 planned slash commands built** (`plugins/economy/commands/`): `/inventory`, `/bank`, `/trading`, `/marketplace`, `/achievements`, `/lootbox`, `/mail`, `/pets`, `/guild` — plus extras `/leaderboard` and `/give`. New tables (`user_mail`, `user_pets`, `clans`, `clan_members`, `lootbox_claims`) added to the init block in `utils/database.js`.

3. **Fixed in this bundle:**
   * Resolved the `ReferenceError: Cannot access 'container' before initialization` in `events/ready.js`.
   * Fixed `plugins/economy/commands/quests.js` using `currencyService` without importing it.
   * README rewritten (SQLite + slash commands, not JSON/prefix); `.gitignore` now ignores `data/*.db`, `dashboard/.env`, `backups/`.

**DONE in Quest Fix v4 (30 Nov 2026, 33/33 mock tests):** all previously-uncompletable quests now complete — `custom_type` column added to `guild_quests` (+ migration) and passed through by the generator; Shop Window (`open_shop` via Shop Panel / Economy Panel / `/marketplace`), Daily Bounty (`claim_daily` via `/daily`), Level Up! (`level_up` via `userLevelUp`), Social React (`react_message` via `GuildMessageReactions` intent + Reaction partial, deduped in `quest_reaction_log`), Daily Devotee / Daily Champion / Weekly Crusader (`complete_daily` / `complete_weekly` via `claimQuest` meta-tracking); Recruiter replaced with Chatty (100 messages). Repeatable quests reset after claiming; voice sessions persist in a `voice_sessions` table and restore on ready. Also fixed `LazyStatement.run()` reading `changes()` after `save()` (sql.js `export()` resets it to 0). See `VISHWA_BOT_SYSTEMS_CHECK.md` §10.

**DONE in v6 (30 Nov 2026, 32/32 mock tests, `/tmp/test-v6.js`) — live-test fixes:**
- **Stylised channel names (root cause of ALL live failures):** the server names channels like `☀️┃𝖉𝖆𝖎𝖑𝖞`, not `daily`. v5 exact-match lookups never matched, so locks failed open and leaderboard / quest-log / level-up / stat lookups silently skipped. `utils/channelLock.js` now has `normalizeChannelName()` (NFKD + strip emoji/separators) and ALL name lookups go through it.
- **Lock map corrected:** there is NO `/shop` command — the shop command is `/marketplace` (audited against the command files). `/quests` is a group (claim/list/progress) — the lock applies to the group. **No admin/owner bypass on locks anymore** (v5 exempted them, so the owner could never see the lock bite).
- **Startup self-heal (`utils/startupSync.js`, called from `events/ready.js`):** on every boot, per guild — seed the shop (`vipSettings.get()` + `sanitizeShopItems()`), refresh the Shop Board and Quest Board IN PLACE (adopting the existing pinned boards via `utils/panelAdopt.js` — never a duplicate), update/create the auto-leaderboard message, create the 12-channel stat pack if missing. `ShopPanel` / `QuestPanel` also fall back to the channel by normalized name and persist the resolved ID.
- **1,000-coin VIP now grants a tier:** `ensureVipShopItems` converts a hand-made VIP @1,000 into the real `vip_role_tier_1` item (tier-1 price becomes 1,000).
- **⚠️ BACK UP `data/vishwa.db` BEFORE EVERY ZIP UPLOAD** — the 30 Nov redeploy wiped the live economy data (daily went from "already claimed, 23h 57m left" to a fresh claim, balance 100, streak 1). Download the DB from the Wispbyte file manager before uploading a zip, restore it before starting the bot. The v6 zip contains no `data/` folder at all. Lost data cannot be restored by Muse.
- See `VISHWA_BOT_SYSTEMS_CHECK.md` §12 for the live-test failures, root causes, and test evidence.

**DONE in v5 (30 Nov 2026, 27/27 + 17/17 mock tests):**
- **Channel locks** (`utils/channelLock.js`, enforced in `events/interactionCreate.js`): /daily→#daily, /shop /marketplace /inventory /bank→#shop, /leaderboard→#leaderboard, /quests→#quest; wrong channel → ephemeral redirect, command not run; #bot-commands allows all; admin/mod bypass; name-first lookup with per-guild ID overrides in `guild_configs` (`daily_channel_id`, `shop_channel_id`, `leaderboard_channel_id`, `quest_channel_id`); Dashboard → Settings → Channel Locks or `GET/POST /api/v1/guilds/:guildId/management/channel-locks`.
- **Auto-leaderboard** (`plugins/economy/services/LeaderboardService.js`, 1h, edits one message in #leaderboard, started in `events/ready.js`; shared embed builder in `utils/leaderboard.js`).
- **Quest log** (`QuestPanel.sendLogEmbed`): one public post per quest completion in #quest-log (ID, else name lookup). Note: quest completion ALSO notifies via `notificationService.sendQuestNotification` (quest channel) and the activity feed — check those first if #quest-log ever duplicates on live.
- **Member stats**: default pack is now 12 channels (added 💎 Boosters, 🚀 Boost Level, ⭐ Highest Level, 🔥 Active This Week, 🎉 Level-Ups Today; distinct join icons); `createDefaultPack` dedupes by statType. Leaves stats are NOT tracked (placeholders return 0) — do not add them without a leave-tracking table.
- **Quest reset timer fixed**: `QuestPanel.getNextResetTimestamp` computes the next reset live when the stored rotation is stale (was showing "4 months ago"); `QuestGenerator.getRotationPeriod` clamps `resetHour` to 0–23.
- **Level-up announcements fixed + deduped**: single path is the `userLevelUp` subscriber in `index.js` → `XpService.sendLevelUpNotification`, which falls back to the channel named `level-up` and dedupes per (guild, user, level) per 60s. `EconomyService.awardXp` no longer publishes a duplicate `userLevelUp` or calls the notification/rewards directly. Quest XP fallback in `QuestService.deliverQuestRewards` now recomputes the level instead of writing the stale one.
- **Shop fixes**: `db.shopItems.sanitizeShopItems` (runs on every Shop Panel refresh) hides junk items named `test` and backfills VIP descriptions; `ensureVipShopItems` backfills tier descriptions; board never renders "No description.". VIP multipliers verified on claims (tier 1 +10%, tier 3 +20%). The 1,000-coin VIP is a separate manual item, NOT a tier item — buying it does not set a VIP tier.
- **Welcome/goodbye verified unchanged** (text + Member #N card badge).
- **API fix**: `api/index.js` `startApiServer(port)` now honours the passed port (was ignored).
- See `VISHWA_BOT_SYSTEMS_CHECK.md` §11 for the lock map, how to remap channels, and test evidence.

**Remaining / v1 limitations (see README "Known gaps"):** trading offers are in-memory only (5 min, no escrow); lootbox needs an admin-created lootbox shop item; pets have no decay/death; clans have no bank/invites/ownership transfer; achievements unlock on view only; marketplace is browse-only; AutoMod has no word-list/per-channel rules; Roles page does not create roles; Logs page is read-only. Next steps if wanted: persistent trade offers, live achievement announcements, lootbox shop items seeded by default.
