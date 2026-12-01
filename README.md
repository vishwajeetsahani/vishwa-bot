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

## ✅ Verified 1 Dec 2026 — v6.2: Weekly rotation bug + daily quests 5 → 4

1. **Weekly rotation bug (QuestGenerator.js `getRotationPeriod`, weekly branch):** the next reset was computed as `next.setUTCDate(start.getUTCDate() + 7)` — pasting the Monday's day-of-month number onto `next`, a copy of *today* (a different month at month boundaries). Week starting Mon 30 Nov 2026 returned next reset **2027-01-06** instead of **2026-12-07** (weekly quests would have stuck for 5 weeks). Fixed by copying `start` into `next` and adding 7 days to it. Tested across 11 weekly boundaries (30 Nov, 29 Dec, 26 Jan, 28 Feb, 31 Aug 2026 + mid-month Mondays + Monday-before-reset-hour): next reset is always exactly 7 days after the Monday, 00:00 UTC. **Same class of bug also found and fixed in the monthly branch:** `next.setUTCMonth(...)` while `next` still held day 29–31 rolled forward (Jan 31 → Mar 1 instead of Feb 1); the day is now pinned to the 1st before moving the month. Daily branch checked — correct (adds 1 day to its own date).
2. **Daily quests 5 → 4:** `daily_quest_count` default changed 5 → 4 in `utils/database.js` (schema DEFAULT, `questSettings.update` fallback) and `dashboard/src/components/QuestManager.jsx` (default + input fallback); dashboard rebuilt so `dist` matches. Existing guilds: a one-time migration in `database.js` init runs `UPDATE guild_quest_settings SET daily_quest_count = 4 WHERE daily_quest_count = 5` — guilds stored at the old default 5 get 4 on next boot; guilds whose admin set a different count (e.g. 6) are untouched. A full rotation now generates exactly **4 daily + 5 weekly + 5 monthly** quests, daily rewards unchanged (10–50 coins / 10–40 XP). Tests: `/tmp/test-v6.2.js` **45/45 passed** (rotation dates, counts, rewards, board text). Full detail: `VISHWA_BOT_SYSTEMS_CHECK.md` §14.

## ✅ Verified 1 Dec 2026 — v6.1: Abuse / break-the-bot testing (82 cases, all pass)

User asked for bug testing "like claiming daily many times, so a user cannot break it". **82 abuse cases run against the extracted zip on a test system (fresh test DB, dummy token): 70/70 + 12/12 passed.** Boot: 6 plugins / 36 slash commands, API on 3001. Four real bugs were found and fixed:
1. **Quest claim double-pay (critical):** 10 concurrent claims for one quest all paid (10× coins + XP). Fixed with an in-memory per-quest claim lock in `QuestService.claimQuest` + atomic SQL coin increment in `deliverQuestRewards`.
2. **Trading double-accept (critical):** double-clicking Accept moved coins + item twice. Fixed with a `settled` flag claimed synchronously at collect time in `plugins/economy/commands/trading.js`.
3. **VIP upgrade impossible:** an active membership blocked ALL further VIP purchases for 30 days, including upgrades. Fixed: only same/lower tiers are blocked; a higher tier upgrades and replaces the membership.
4. **Zero-coin transfer:** `transferCoins(..., 0)` succeeded and published a fake trade event. Fixed: transfers now require ≥ 1 coin.
Also: bot accounts are now ignored by `events/interactionCreate.js`. Verified unbreakable: daily/weekly/monthly spam + fake clock, quest progress caps, shop insufficient-funds/hidden/negative-price/last-stock races, give/bank over-balance + negative amounts, 200-message XP spam (60s cooldown), DM/null/huge/emoji-only inputs, level-up spam (exactly one event per level), restart persistence. Full detail: `VISHWA_BOT_SYSTEMS_CHECK.md` §13.

## ✅ Verified 30 Nov 2026 — v6: Live-Test Fixes (stylised channel names, startup self-heal, shop seeding, DB-backup warning)

**Live test 30 Nov 23:01 IST in the user's own server found v5 did not work live** (boards stuck on August text, shop empty, `/marketplace` not blocked). Mock tests (fresh test DB, dummy token): **32/32 passed** (`/tmp/test-v6.js`). Boot: 6 plugins / **36 slash commands**, API on 3001.

### Root cause #1 — stylised channel names
The server names its channels with emoji + ┃ + mathematical-bold letters, e.g. `☀️┃𝖉𝖆𝖎𝖑𝖞`, not plain `daily`. v5 compared names exactly, so **every** name lookup failed and everything failed open or skipped silently. **Fix:** `utils/channelLock.js` `normalizeChannelName()` — NFKD (𝖉 → d) + strip emoji/separators — used by `findChannelByName` and everywhere a channel is found by name (locks, leaderboard, quest log, level-up, stat-category lookup). Verified: `☀️┃𝖉𝖆𝖎𝖑𝖞` → `daily`, `🛒┃𝖘𝖍𝖔𝖕` → `shop`, `📜┃𝖖𝖚𝖊𝖘𝖙-𝖑𝖔𝖌` → `quest-log`, `📊┃𝖲𝖤𝖱𝖵𝖤𝖱 𝖲𝖳𝖠𝖳𝖲` → `server-stats`.

### Root cause #2 — no admin bypass on locks + phantom /shop
There is **no `/shop` slash command** — the real shop command is `/marketplace`. v5 locked a phantom `shop` name; v6 locks `/marketplace` (audited: every lock name now matches a real command file). `/quests` is a group (`claim` / `list` / `progress`) — the lock applies to the group, i.e. all subcommands. And v5 exempted admins/owner from the lock via `bypassesAutomod` — but the owner is the one testing it, so the lock could never be seen to bite. **v6: the lock applies to everyone, including the owner and admins.** `#bot-commands` still allows all locked commands; DMs are never locked; a missing target channel still fails open.

### Root cause #3 — nothing ran on startup
v5's boards/workers only ran when a channel ID was already configured in the DB — after the DB was wiped on redeploy, nothing was. **Fix:** `utils/startupSync.js` `runStartupSync(client)`, called from `events/ready.js` on every boot, per guild: (1) seed the shop (`vipSettings.get()` creates the 5 VIP tier items + `sanitizeShopItems()` hides `test` and backfills VIP descriptions); (2) refresh the Shop Board in place; (3) refresh the Quest Board in place; (4) update/create the auto-leaderboard message; (5) create the 12-channel stat pack if missing. Each step is guarded so one failure never stops the boot. `ShopPanel.sendOrUpdatePanel` and `QuestPanel.sendOrUpdatePanel` now fall back to the channel **by normalized name** (persisting the resolved ID) and **adopt the existing pinned board** (`utils/panelAdopt.js` — pinned messages first, then last 50 messages, matched by bot author + embed title) and edit it in place — never a duplicate board.

### Shop seeding + the 1,000-coin VIP now grants a tier
`ensureVipShopItems` (in `utils/database.js`) now converts a hand-made `VIP` item priced 1,000 into the real tier-1 item (re-ids it to `vip_role_tier_1_<guildId>`, re-points inventory/order rows, tier-1 price becomes 1,000) — buying it now grants +10% like the board promises. On a fresh DB the 5 tier items are seeded on first boot, so `/marketplace` is never empty.

### ⚠️ BACK UP `data/vishwa.db` BEFORE EVERY ZIP UPLOAD
**After the 30 Nov redeploy, the economy data was wiped** (`/daily` went from "already claimed, 23h 57m left" to a fresh claim: balance 100, streak 1, lifetime claims 1). The zip upload replaced the server files including the live database. **Before uploading any new zip to Wispbyte, download `data/vishwa.db` from the panel file manager and keep it safe; after the upload, restore it before starting the bot.** The v6 clean zip contains **no `data/` folder at all** (and no `.env`, no `.db`, no `node_modules`, no `backups/`), so it cannot overwrite the live DB by itself — but a full-folder replace in the panel still can. **Lost coins/XP/quests cannot be restored by Muse — only the user can, from his own backup.**

## ✅ Verified 30 Nov 2026 — v5: Channel Locks, Auto-Leaderboard, Quest Log, Member Stats, Quest-Reset Fix, Level-Up Posts, Shop Fixes

Mock tests (fresh test DB, dummy token): **27/27** (locks / leaderboard / quest-log / API) + **17/17** (member stats / quest rotation / level-up / shop / welcome-goodbye). Bot boots, 6 plugins / **36 slash commands**, API on 3001. Dashboard `npm run build` succeeds.

### Channel locks + private replies (`utils/channelLock.js`, checked in `events/interactionCreate.js`)
| Command | Only works in | Reply |
|---|---|---|
| /daily | #daily | ephemeral |
| /marketplace, /economy, /inventory, /bank | #shop | ephemeral |
| /leaderboard | #leaderboard | ephemeral (the public board is the auto message below) |
| /quests | #quest | ephemeral |
Wrong channel → ephemeral reply "Use this command in #daily" (real channel mention when the channel exists) and the command does **not** run. **#bot-commands allows all economy commands. v6 correction: there is NO admin/owner bypass on locks anymore (v5 had one via `bypassesAutomod` — it made the lock untestable for the owner), and there is no `/shop` command — the shop command is `/marketplace`.** Lookup is by channel **name** first, falling back to a stored channel ID override per guild (`guild_configs`: `daily_channel_id`, `shop_channel_id`, `leaderboard_channel_id`, `quest_channel_id`). **v6: name lookup is normalized** (`normalizeChannelName` — NFKD + strip emoji/separators), so stylised channel names like `☀️┃𝖉𝖆𝖎𝖑𝖞` match `daily`. Change the mapping in Dashboard → Settings → Channel Locks, or `GET/POST /api/v1/guilds/:guildId/management/channel-locks` (JWT; channel IDs must be digits-only). DMs are never locked; a missing target channel fails open (command runs).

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
**What was broken:** (a) a junk item named `test` (100 vy Coin) sat on the board — it was never a seed item, it lives in the live DB; (b) the 1,000-coin VIP showed "No description."; (c) VIP tiers were correct but unverified. **Fix:** `db.shopItems.sanitizeShopItems(guildId)` runs on every Shop Panel refresh — it **hides** any visible item named exactly `test` (hidden, not deleted, so an admin can unhide it) and backfills a real description for VIP-named items with an empty description (VIP → +10%, VIP+ → +15%, MVP → +20%, Elite → +25%, Legend → +30%, same text as the built-in tiers). `ensureVipShopItems` also backfills tier descriptions if cleared, and the board never renders "No description." again (fallback text instead). **Multipliers verified wired:** buying a `vip_role_tier_N` item sets `economy.vip_tier` + a 30-day membership, and `claimDaily/Weekly/Monthly` apply `getVipBonusMultiplier` — tested: tier 0 → 100, tier 1 (VIP) → 110 daily / 825 weekly, tier 3 (MVP) → 120 daily / 4200 monthly. Browse Shop / Refresh buttons unchanged. Note: **v6 supersedes this** — `ensureVipShopItems` now converts the hand-made 1,000-coin VIP into the real tier-1 item, so buying it DOES grant +10% (see the v6 section above).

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

1. **⚠️ BACK UP `data/vishwa.db` BEFORE uploading — download it from the panel file manager and keep it safe; restore it after the upload, before starting the bot. The 30 Nov redeploy wiped the live economy data (coins/XP/quests reset to fresh). The clean zip contains no `data/` folder, but a full-folder replace in the panel can still wipe the DB. Lost data cannot be restored by Muse — only from your own backup.**
2. Upload the clean zip (`vishwa-bot-clean-v6.zip` — no `.env`, no `data/`, no `.db`, no `node_modules`, no `backups/`).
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

## 🛡️ v6.3 — Verification gate + moderation ON by default (UNRELEASED — no zip built yet)

Implemented + mock-tested 57/57 on 1 Dec 2026. Code is only in this source folder until the user says "make the zip".

- **Verification gate:** new joiners see only #verify (else #general) and click **✅ Verify Me** to get the Member role. Persistent panel, adopted on startup, never duplicated (`utils/verificationService.js`).
- **Email-verified only:** the bot raises the guild verification level to **HIGH** on every boot (verified email + 5 min on Discord). The button also blocks accounts Discord explicitly reports as unverified (`user.verified === false`); `null` (Discord doesn't report it for other members) is allowed — the guild level is the real enforcement.
- **AutoMod ON by default:** anti-link / anti-invite / anti-spam default ON (fresh DB + startup self-heal). YouTube links (youtube.com / youtu.be) whitelisted; bare domains (`example.com`) are links now. Warnings stay 60s. Logs fall back to #admin-log.
- **Bad-word filter:** `utils/badWords.js` (English + Hinglish list, edit the array to change it), delete + warn, ON by default.
- **Caps / emoji spam:** >10 letters with >70% caps, or >8 emojis → delete + warn.

**Live steps the user must still do in Discord (the bot cannot do these):** create a Member role → `/setup-autorole @Member` → in channel settings let @everyone VIEW #verify only; every other channel allows the Member role and denies @everyone → keep the bot's role above the Member role → if the bot lacks Manage Server, set Server Settings > Safety Setup > Verification Level to High by hand. Note: `/antilink false` is re-enabled on the next boot by design while the server is locked down.

**YouTube notifications do NOT exist in this bot** (verified 1 Dec 2026): no RSS polling, no API, no stored video IDs. Smallest version would be an RSS poller (`youtube.com/feeds/videos.xml?channel_id=…`, no API key) every 15 min posting to #youtube with a posted-IDs table — it needs the @vyntrixplays channel's numeric ID, which is not in the code and must be supplied, not guessed.

## ⚠️ Notes

- Discord timeouts cap at **28 days**. Bulk delete (`/clear`) only works on messages under **14 days**.
- The bot's role must sit **above** any role it manages.
- If you ever shared a zip containing `.env`, **reset the bot token** in the Developer Portal immediately — that token is compromised.

---

Built with [discord.js](https://discord.js.org) v14.
