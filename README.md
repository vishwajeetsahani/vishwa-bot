# Vishwa Bot 🛡️

Discord.js v14 bot + Express v5 REST API + React 18 (Vite + TailwindCSS) dashboard, for the Vyntrix Plays MLBB Discord server.

Storage is embedded SQLite via `sql.js` (`data/vishwa.db`, 40+ tables, WAL mode, 6-hour auto-backups). **Not JSON, and not prefix commands** — all commands are slash commands.

## ✨ Features

- **Moderation** — `/warn /warnings /kick /ban /timeout /untimeout /clear`, AutoMod anti-link / anti-invite / anti-spam
- **Economy** — `/balance /daily /profile /economy /quests`, wallet + bank, shop, VIP, streaks
- **Quests** — daily/weekly rotation, social quests (YouTube/Instagram proof via DM), quest panels
- **XP & Levels** — message + voice XP, level rewards, level-up announcements
- **Community** — welcome/goodbye cards (15 Canvas themes), stat channels, scheduled analytics reports
- **Panels** — persistent Quest / Economy / Shop panels with buttons, self-heal if deleted
- **Dashboard** — http://localhost:3001 — Overview, Economy, XP, Quests, Social Reviews, Stat Channels, Panels, Database, Developer

## ✅ Verified 30 Nov 2026 — v5: Channel Locks, Auto-Leaderboard, Quest Log, Member Stats, Quest-Reset Fix, Level-Up Posts, Shop Fixes

Mock tests (fresh test DB, dummy token): **27/27** (locks / leaderboard / quest-log / API) + **17/17** (member stats / quest rotation / level-up / shop / welcome-goodbye). Bot boots, 6 plugins / **36 slash commands**, API on 3001. Dashboard `npm run build` succeeds.

### Channel locks + private replies (`utils/channelLock.js`, checked in `events/interactionCreate.js`)
| Command | Only works in | Reply |
|---|---|---|
| /daily | #daily | ephemeral |
| /shop, /marketplace, /inventory, /bank | #shop | ephemeral |
| /leaderboard | #leaderboard | ephemeral (the public board is the auto message below) |
| /quests | #quest | ephemeral |
Wrong channel → ephemeral reply "Use this command in #daily" (real channel mention when the channel exists) and the command does **not** run. **#bot-commands allows all economy commands; admins/mods bypass** (`bypassesAutomod`). Lookup is by channel **name** first, falling back to a stored channel ID override per guild (`guild_configs`: `daily_channel_id`, `shop_channel_id`, `leaderboard_channel_id`, `quest_channel_id`). Change the mapping in Dashboard → Settings → Channel Locks, or `GET/POST /api/v1/guilds/:guildId/management/channel-locks` (JWT; channel IDs must be digits-only). DMs are never locked; a missing target channel fails open (command runs).

### Auto-leaderboard (`plugins/economy/services/LeaderboardService.js`, started in `events/ready.js`)
One persistent board message in **#leaderboard**, updated **every 1 hour** (edit in place, never a new message; `LEADERBOARD_UPDATE_INTERVAL_MS`, message ID in `persistent_panels` type `leaderboard`, self-heals if deleted like ShopPanel). Top 10 coins (wallet+bank) + top 10 XP, same data as `/leaderboard`. Missing channel or missing Send Messages / Embed Links permission → skip + log, no crash.

### Quest log (`plugins/economy/services/QuestPanel.js`)
Every quest completion posts **one public** message in **#quest-log** (user, quest name, reward). Channel resolved by configured ID, else by the name `quest-log`; missing channel → skip silently. (Quest completion also notifies via `notificationService.sendQuestNotification` to the quest channel and via the activity feed — if #quest-log ever shows duplicates on live, those are the other two paths, not this one.)

### Member stats (`plugins/community/services/StatChannelService.js`)
Default pack is now **12** auto-renaming voice channels, each with its own distinct icon: 👥 Members, 👤 Humans, 🤖 Bots, 🟢 Online, 📆 Joined Today, 🗓️ Joined This Week, 📅 Joined This Month, 💎 Boosters, 🚀 Boost Level, ⭐ Highest Level, 🔥 Active This Week, 🎉 Level-Ups Today. (Already existed: members/humans/bots/online/joins today+week+month. **Added in v5:** boosters, boost level, highest level, active-this-week, level-ups-today; join icons made distinct — they were all 📅 before.) Re-running "Create Default Pack" only adds missing stats (dedupe by statType). New types also added to the Dashboard → Stat Channels create dropdown. Left out deliberately: leaves-today/week/month (the bot does not track leaves — placeholders return 0) and any stat the bot cannot measure.

### Quest board reset timer — fixed
**What was broken:** the pinned "Server Quest Board" showed "Next Daily Reset: 4 months ago". The panel rendered the *stored* `quest_rotations.next_reset`, which is only rewritten when a rotation runs — so a stale row (bot down / worker not run since the row was written) made the board lie for months. **Fix:** `QuestPanel.getNextResetTimestamp` now computes the next reset live from the rotation calendar whenever the stored value is missing or in the past, so the board can never show a past date; `QuestGenerator.checkAndRotateQuests` still heals the stored row on its next 5-min sweep (verified: a July rotation row regenerates 5 Daily + 5 Weekly + 5 Monthly quests with coin + XP rewards). `getRotationPeriod` also clamps an out-of-range `resetHour` to 0–23. The 10,000 vy Coin = 1 MLBB Diamond rule stays on the board embed. Claim still pays coins + XP exactly once (verified) and a second claim is rejected.

### Level-up announcements — fixed + deduped
**What was broken:** level-up posts never appeared in #level-up, because `XpService.sendLevelUpNotification` silently skipped whenever `levelUpChannelId` was unset — and it was never set. Worse, one level-up could post **up to 3 times**: `db.levels.updateXp` published `userLevelUp`, `awardXp` published it **again**, `awardXp` also called the notification + rewards directly, and the index.js subscriber posted via `notificationService` too. **Fix:** the subscriber in `index.js` is now the single announcement path and calls `XpService.sendLevelUpNotification`, which falls back to the channel **named `level-up`** (persisting the resolved ID to settings) and dedupes one post per (guild, user, level) per 60s. `awardXp` no longer publishes the duplicate event or calls the notification/rewards directly (the `LEVEL_UP` event is still published for compatibility; it has no subscribers). Verified: one `awardXp` crossing a level → exactly 1 event → exactly 1 public post in #level-up ("🎉 @user … Level X"). Also fixed a latent bug: quest XP rewards via the `deliverQuestRewards` fallback wrote XP with the **stale** level, so a threshold-crossing quest reward never levelled the user up — it now recomputes the level (`floor(sqrt(xp/100))+1`).

### Shop board — fixed
**What was broken:** (a) a junk item named `test` (100 vy Coin) sat on the board — it was never a seed item, it lives in the live DB; (b) the 1,000-coin VIP showed "No description."; (c) VIP tiers were correct but unverified. **Fix:** `db.shopItems.sanitizeShopItems(guildId)` runs on every Shop Panel refresh — it **hides** any visible item named exactly `test` (hidden, not deleted, so an admin can unhide it) and backfills a real description for VIP-named items with an empty description (VIP → +10%, VIP+ → +15%, MVP → +20%, Elite → +25%, Legend → +30%, same text as the built-in tiers). `ensureVipShopItems` also backfills tier descriptions if cleared, and the board never renders "No description." again (fallback text instead). **Multipliers verified wired:** buying a `vip_role_tier_N` item sets `economy.vip_tier` + a 30-day membership, and `claimDaily/Weekly/Monthly` apply `getVipBonusMultiplier` — tested: tier 0 → 100, tier 1 (VIP) → 110 daily / 825 weekly, tier 3 (MVP) → 120 daily / 4200 monthly. Browse Shop / Refresh buttons unchanged. Note: the 1,000-coin VIP is a **separate manually-created item**, not a tier item — its description now matches the VIP rank, but buying it does **not** set a VIP tier (only the built-in tier items do); if the user wants that item to grant +10%, it should be deleted and the built-in VIP (2,000) used, or its role wired to tier 1.

### Welcome / goodbye — verified working, kept unchanged
Welcome text ("Welcome @user to Vyntrix Plays MLBB! We are now at 4 members.") + card (WELCOME, username, "Welcome to the server!", green **Member #N** pill, avatar circle, pink/purple gradient border) and goodbye text + card (GOODBYE, "Hope to see you again!", **Member #N** pill, same border) both verified end-to-end with mocks — no changes made to `guildMemberAdd` / `guildMemberRemove` / `imageService`.

### Other v5 fixes
- `api/index.js` `startApiServer(port)`: the passed port was ignored (`config.port || port` always picked config) — an explicit argument now wins. Found because the channel-locks API test got ECONNREFUSED on 3199 while the server listened on 3001.

## ✅ Verified 30 Nov 2026 — Quest Fix v4 (after Systems Check v3)

- Full quest fix in `VISHWA_BOT_SYSTEMS_CHECK.md` §10. Mock tests (fresh test DB, dummy token): **33/33 passed**. Bot boots, 6 plugins / **36 slash commands**, API on 3001.
- **Fixed in v4 — every previously-uncompletable quest now completes:**
  (1) `custom_type` is now a real column on `guild_quests` (CREATE TABLE + ALTER migration) and is saved by `db.quests.add` / carried by the generator, so custom quests are no longer all lumped together; (2) **Shop Window** (`open_shop`) — fires when a user opens the shop via the Shop Panel, Economy Panel, or `/marketplace`; (3) **Daily Bounty** (`claim_daily`) — fires on a real `/daily` claim; (4) **Level Up!** (`level_up`) — fires on the real `userLevelUp` event; (5) **Social React** (`react_message`) — real reaction tracking via the `GuildMessageReactions` intent + Reaction partial, deduped one count per user per message (`quest_reaction_log`); (6) **Daily Devotee / Daily Champion / Weekly Crusader** (`complete_daily` / `complete_weekly`) — claiming a quest now counts toward the meta quests; (7) **Recruiter replaced** with **Chatty** (send 100 messages) — Discord invites are not tracked anywhere in the bot and invite attribution is fragile, so it was replaced, not faked.
  (8) **Repeatable quests reset after claiming** — progress goes back to 0 / unclaimed so they can be earned again. (9) **Voice minutes survive a restart** — sessions are persisted in a `voice_sessions` table and restored on ready if the member is still in voice; anyone who left while the bot was down is dropped (unflushed minutes were < 1 min).
  (10) Also fixed a pre-existing wrapper bug found while testing: `LazyStatement.run()` read `changes()` *after* `save()`, but sql.js `export()` resets `changes()` to 0 — so `INSERT OR IGNORE` dedup and `delete()` always reported 0 changes. It now reads changes before saving.
- **Still open:** `invite_members` remains an objective option in the dashboard QuestManager (admin-created only — the generator no longer creates it); role/badge rewards on shop purchase and quest role rewards still need a live check (role hierarchy); live users' streaks restart from their next `/daily` (old streaks were always 0).
- `events/ready.js` startup crash **fixed** — `container` is now imported at the top of the file. The old crash (`crash_mslxb2sbtvx1i.json`, 9 Aug 2026, `Cannot access 'container' before initialization` at ready.js:60) does not happen anymore.
- Tested on Node v24: `npm install` OK, `node --check` OK on all new/changed files, bot boots, loads 6 plugins / **36 slash commands**, API starts on port 3001. Login was not tested with a real token — use your own token in the host panel.
- 36 slash commands loaded: /community, /balance, /daily, /economy, /profile, /quests, /eco, /eco-config, /xp, /ban, /clear, /kick, /timeout, /untimeout, /warn, /warnings, /antiinvite, /antilink, /antispam, /setup, /setup-autorole, /setup-logs, /help, /ping, /settings, **/inventory, /bank, /trading, /marketplace, /achievements, /lootbox, /mail, /pets, /guild, /leaderboard, /give**
- Dashboard: `npm install && npm run build` succeeds (Vite, 1572 modules, ~5.8s). All 9 formerly-placeholder pages are built and wired (see below).
- Also fixed a real pre-existing bug: `plugins/economy/commands/quests.js` used `currencyService` without importing it — import added.

## 🆕 New in Rebuild v2 (30 Nov 2026)

**Slash commands** (`plugins/economy/commands/`): /inventory (owned items + recent orders), /bank (balance/deposit/withdraw), /trading (coin/item offer with Accept/Decline buttons, 5-min expiry, atomic on accept), /marketplace (browse shop items), /achievements (15 computed from real coins/level/streak/quests/VIP), /lootbox (open an owned lootbox for random coins, 1h cooldown), /mail (send/inbox/read/delete), /pets (adopt/feed/play, 5 types), /guild (create/join/leave/list/info/disband clans), /leaderboard (top 10 coins + top 10 XP, public), /give (transfer coins with balance check).
New tables added to `utils/database.js` init block: `user_mail`, `user_pets`, `clans`, `clan_members`, `lootbox_claims`.

**Dashboard pages** (`dashboard/src/pages/`, wired in `App.jsx`): Notifications (9 notification categories + analytics-report + activity feed settings), Moderation (warned-users table, clear warnings, action log), AutoMod (anti-link/invite/spam toggles, spam threshold/window, log channel), Roles (auto-role, XP level-role rewards, live role directory), Community (announcement/event/leaderboard channels, live status cards), Themes & Cards (CardDesigner for Welcome/Goodbye, all 15 themes, live preview), Analytics (real XP/coins/messages/spam per-day charts, top users, economy snapshot), Bot Logs (crash dumps, moderation, economy, anti-farm logs), Settings (prefix, log channel, plugin toggles, bot identity). New backend: `api/routes/management.js` mounted at `/guilds/:guildId/management`, JWT-protected.

## ⚠️ Known gaps / v1 limitations

- **Trading offers live only in memory (5 min)** — no escrow/persistence; a restart just expires a pending offer and nothing was taken. Item trades take a raw shop `item_id` from `/inventory`, no picker yet.
- **Lootbox** only works if an admin created shop items with `item_type` "lootbox" (or category "Lootbox"); rewards are coins only.
- **Pets**: no passive hunger/happiness decay or pet death; no pet trading or renaming after adoption.
- **Guilds/clans**: no clan bank, invites, or ownership transfer (owner can't leave; must `/guild disband`).
- **Achievements** are checked/unlocked on view only — no live announcement when one is earned elsewhere yet.
- **Marketplace is browse-only** — buying still goes through the existing shop panel / `/economy` hub.
- **AutoMod dashboard**: no word-list / per-channel rules — the bot has no such config (only the three flags + spam threshold/window).
- **Roles dashboard**: roles are managed in Discord; the page lists them live for picking auto-role/reward roles, it does not create/edit roles.
- **Logs dashboard is read-only** (except clearing warnings on the Moderation page); no log deletion.
- `scratch/` contains dev test scripts only — not needed on the host.

## 🔐 Permission Bypass Rules

Server Owner, Administrators, and Moderators (Manage Messages+) bypass AutoMod. Other bots are ignored by AutoMod.

## 🚀 Setup Instructions

### 1. Create your Bot Application
Discord Developer Portal → New Application → Bot → Add Bot. Enable Privileged Gateway Intents: **Server Members Intent** and **Message Content Intent**. Copy the Bot Token — never paste it in chat or in a zip.

### 2. Invite the Bot
OAuth2 → URL Generator, scope `bot`, permissions Administrator (simplest), or at minimum Kick / Ban / Moderate Members / Manage Messages / Manage Roles / View Channels / Send Messages / Embed Links / Read Message History.

### 3. Install & run
```bash
npm install
cp .env.example .env   # then fill in DISCORD_TOKEN, JWT_SECRET — never commit .env
npm start
```
You should see `Vishwa Bot is online!` and `[Dashboard API] Server running on http://localhost:3001`.

Dashboard dev (optional):
```bash
cd dashboard && npm install && npm run build
# Express serves dashboard/dist automatically on npm start
```

## ☁️ Deploying to Wispbyte (free, 1–2 month test)

1. Upload the clean zip (`vishwa-bot-clean.zip` — no `.env`, no `data/vishwa.db`, no `node_modules`).
2. Startup command: `npm install && node index.js` (Node 18+).
3. Add environment variables in the Wispbyte panel: `DISCORD_TOKEN`, `JWT_SECRET`, `API_PORT=3001`. Do **not** upload a `.env` file.
4. Log in to wispbyte.com/client at least once every 14 days, or the server stops (files are kept, just restart it).
5. Back up `data/vishwa.db` off the host regularly — download it from the panel file manager.

> Wispbyte free: 512 MB RAM, 1 GB disk, 35% CPU, no card. The full stack (bot + API + dashboard) runs as one Node process, so it fits.

## 📁 Project Structure

```
vishwa-bot/
├── index.js                 # bootstrap: DB, API, plugins, events, login
├── api/                     # Express v5 API (port 3001), JWT auth, serves dashboard/dist
├── dashboard/               # React 18 + Vite dashboard (src/ + dist/)
├── events/                  # ready, interactionCreate, messageCreate, error
├── plugins/
│   ├── community/           # stat channels, analytics reports
│   ├── economy/             # balance, daily, profile, quests, shop, panels, VIP, XP
│   ├── economy-admin/       # /eco, /eco-config, /xp
│   ├── moderation/          # warn, kick, ban, timeout, clear + AutoMod
│   ├── setup/               # /setup, auto-role, logs, antilink/invite/spam
│   └── utility/             # /ping, /help, /settings
├── utils/                   # container, database (sql.js), migrate, backupManager, imageService, etc.
├── data/                    # vishwa.db (created on first run, never commit) + errors/
├── .env.example
└── .gitignore
```

## ⚠️ Notes

- Discord timeouts cap at **28 days**. Bulk delete (`/clear`) only works on messages under **14 days**.
- The bot's role must sit **above** any role it manages.
- If you ever shared a zip containing `.env`, **reset the bot token** in the Developer Portal immediately — that token is compromised.

---

Built with [discord.js](https://discord.js.org) v14.
