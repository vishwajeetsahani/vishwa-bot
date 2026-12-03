/**
 * FunService.js
 * -----------------------------------------------------------------------
 * v6.36 (3 Dec 2026): the quiz double-post. The user reported the
 * quiz "not ongoing" — the check (5:50–5:53 PM) found no quiz
 * between the 5:33 PM restart and 5:51 PM, then TWO quizzes at once
 * at 5:51 PM. Two causes, both in this file: (1) the first-run quiz
 * timer (10 min after boot) and the scheduler's first quiz (also
 * 10 min — setInterval fires after the interval) coincided, so
 * both posted in the same minute; the gap before that was the v6.35
 * restart at ~5:40 PM killing the 5:33 process's pending first-run
 * quiz (due ~5:43 PM). (2) the "one live quiz" guard did not stop
 * the double: postQuiz set the active entry only AFTER the send
 * resolved, so two simultaneous calls both passed the `has` check.
 * Fix: the first-run quiz timer is gone (the scheduler alone posts
 * the first quiz 10 min after boot, then every 10 min), and
 * postQuiz now claims the live-quiz slot BEFORE the send (a failed
 * send releases it again). The first-run joke stays (5 min, no
 * clash with the scheduler's 10-min first fire).
 *
 * v6.34 (3 Dec 2026): lootbox drops in #general (user, 3 Dec 2026:
 * "Add this in loot box things like drop things and in the channel
 * like it appear in general sometime and player need to click it
 * then it get." — he had just run /lootbox and got "No lootboxes
 * exist in this server yet — an admin needs to add a shop item with
 * item type 'lootbox'"). A lootbox appears in #general a random
 * 1–3h after the last one resolved (first one 30 min after boot);
 * the first player to click "Open Lootbox" gets it — the bot rolls
 * the SAME reward table as /lootbox (EV ~165 coins) and pays
 * through the economy service with the 'LOOTBOX' reason. A drop
 * expires after 10 min unclaimed. Anti-farm: 3 claimed drops per
 * user per day. The button id is "fun_lootbox_<dropId>" because
 * "lootbox_" is a private prefix in interactionCreate.js and would
 * force every reply ephemeral. No shop item is needed for drops.
 *
 * v6.33 (3 Dec 2026): the user found the v6.31 pace too quiet
 * (one joke + one quiz, then nothing for hours) and asked for both
 * every 10 minutes, constantly. Intervals are now 10 min each; the
 * joke bank grew 30 -> 100 and the quiz bank 30 -> 60 so a full
 * cycle takes ~17h / ~10h instead of repeating every few hours.
 * A quiz every 10 min would let one player farm 14,400 coins a day,
 * so paid wins are capped at 5 per user per day (the win still
 * counts, just no coins/XP after the cap). Replying to a bot joke
 * now gets a reply back (a random follow-up line).
 *
 * v6.31 — jokes in #general + a daily MLBB quiz in a new #quiz channel
 * (user, 3 Dec 2026: "it can react and message some joke like it not
 * feel empty. And a quiz type things like it send the quiz and who
 * said it. Get some reward.").
 *
 * Jokes: an MLBB joke posted in #general every 10 min (v6.33 —
 * was 3 times a day), from a 100-joke bank that shuffles and cycles
 * without an immediate repeat (~17h before a joke repeats). Plus
 * the bot reacts to user chat in #general with a fun emoji about
 * 1 time in 4 — enough to feel alive, not enough to spam — and
 * replies back when someone replies to one of its jokes.
 *
 * Quiz: a quiz every 10 min (v6.33 — was one a day), first one
 * 10 min after boot, in #quiz — a channel the bot creates on boot
 * if it is missing (stylised "❓┃𝖖𝖚𝖎𝖟", in the COMMUNITY
 * category, permissions synced with it so only verified members see
 * it). A question with 4 buttons; the FIRST correct answer wins
 * 100 coins + 50 XP (delivered through QuestService.deliverQuestRewards
 * — the same atomic-coins + level-aware-XP path as quest claims, so
 * a brand new winner with no economy row still gets paid), capped at
 * 5 paid wins per user per day. Wrong answers get an ephemeral
 * "nope" and lock that user out for this quiz; after 2 minutes with
 * no winner the answer is revealed and the buttons are disabled.
 * One active quiz per guild; the scheduler skips a run while one
 * is live.
 *
 * Scope: Vyntrix Plays ONLY (FUN_GUILD_ID). The bot is also in 2
 * other guilds — jokes, reactions and a new channel there would be
 * unwanted. If the user ever wants fun elsewhere, this is the one
 * line to change.
 *
 * State is in-memory by design (active quiz + shuffled queues):
 * a quiz lasts 2 minutes, so a restart mid-quiz just ends it —
 * clicks afterwards get "This quiz has ended." Nothing persistent
 * is lost (rewards are already in the DB when they are paid).
 * -----------------------------------------------------------------------
 */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const { findChannelByName, normalizeChannelName } = require('../../../utils/channelLock');

const FUN_GUILD_ID = '1529107655573110844'; // Vyntrix Plays MLBB — the user's server
const JOKE_INTERVAL_MS = 10 * 60 * 1000; // v6.33: a joke every 10 min (was 8h)
const QUIZ_INTERVAL_MS = 10 * 60 * 1000; // v6.33: a quiz every 10 min (was 24h)
const JOKE_FIRST_RUN_MS = 5 * 60 * 1000; // first joke 5 min after boot
// v6.36: QUIZ_FIRST_RUN_MS was removed — the first-run quiz timer
// (10 min) coincided with the scheduler's first quiz (10 min) and
// posted two quizzes at once. The scheduler alone posts the first
// quiz 10 min after boot.
const QUIZ_COINS = 100;
const QUIZ_XP = 50;
// v6.33: with a quiz every 10 min one player could win 144 quizzes a
// day (14,400 coins — a VIP in an hour). Paid wins are capped at 5
// per user per day, so the quiz stays a fun top-up, not a coin farm.
const QUIZ_DAILY_WIN_CAP = 5;
const QUIZ_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes to answer
// v6.34: lootbox drops in #general — a lootbox appears "sometime"
// (a random 1–3h after the last one resolved), first click wins it.
const LOOTBOX_MIN_INTERVAL_MS = 60 * 60 * 1000; // 1h
const LOOTBOX_MAX_INTERVAL_MS = 3 * 60 * 60 * 1000; // 3h
const LOOTBOX_FIRST_RUN_MS = 30 * 60 * 1000; // first drop 30 min after boot
const LOOTBOX_EXPIRE_MS = 10 * 60 * 1000; // 10 minutes to claim a drop
const LOOTBOX_DAILY_CAP = 3; // claimed drops per user per day
const QUIZ_CHANNEL_DISPLAY = '❓┃𝖖𝖚𝖎𝖟';
const REACT_CHANCE = 0.25;
const REACT_EMOJIS = ['😂', '🔥', '💀', '😮', '👀', '🎮', '👏', '😆'];

// ---------------------------------------------------------------------
// Joke bank — 30 original MLBB jokes, all English.
// ---------------------------------------------------------------------
const JOKES = [
  "Why did the Marksman cross the map? To get to the other side... and get ganked by the Assassin hiding in the bush.",
  "My team said 'we need a tank'. So I picked Layla and stood in front. Technically I tanked... for 0.5 seconds.",
  "I don't always feed, but when I do, it's in ranked.",
  "Why is the Lord always angry? Because someone keeps stealing his buffs and calling it 'strategy'.",
  "My jungler said 'trust me'. He then stole my buff and died to the Turtle.",
  "What do you call a Franco who never misses a hook? A myth. A legend. A lie.",
  "I asked my team for help in my lane. They sent 'lol' and a sticker.",
  "Why did the Mage buy boots first? Because running away is also a strategy.",
  "My KDA is like my Wi-Fi — mostly down.",
  "The enemy team has 5 players. My team has 4 players and a guy testing a new hero in ranked.",
  "Why do Assassins love bushes? Because that's where the Marksmen keep their confidence.",
  "I pressed Retribution on the Lord. The enemy jungler pressed it better.",
  "What did the Turtle say to the Lord? 'You take the top lane, I'll take the... actually, they're coming for me again.'",
  "My grandma plays better than our mid laner. She doesn't even have a phone.",
  "Why is it called 'Mobile Legends' and not 'Mobile Blame Game'? Because that name was already taken by my ranked matches.",
  "I went 0-10 and my team still blamed the jungler. Teamwork.",
  "The best CC in the game is a teammate who goes AFK at the Lord pit.",
  "Why did the Support buy a mask? To hide the shame of carrying the whole team.",
  "I have a 100% win rate... in matches I don't play.",
  "What do you call a team that actually groups up for the Lord? A miracle.",
  "My hero has a dash, a blink, and a speed boost. I still died to a Franco hook. From across the map. Through a wall.",
  "Why do Tanks have trust issues? Because their team always runs away when the fight starts.",
  "The enemy Marksman is fed. Our Marksman is... also fed. Fed to the enemy.",
  "I don't need a squad. I need a miracle and better ping.",
  "What did one minion say to the other? 'We die so the heroes can look good.'",
  "Why did the player buy a phone cooler? His rank wasn't the only thing overheating.",
  "My draft pick was perfect. Then someone picked a fifth Marksman.",
  "The Lord doesn't care about your KDA. The Lord cares about who hits Retribution last.",
  "Why is the bush the scariest place in MLBB? Because that's where your 0-8 teammate is hiding... and the enemy Assassin.",
  "I finally reached Mythic. Then I woke up.",
  "Why did the Jungler bring a ladder to the match? He heard the Lord was on another level.",
  "My team has a strategy. It's called 'everyone go mid and hope for the best'.",
  "I bought a skin for my main. Now I play worse, but I look fantastic doing it.",
  "Why do Supports never get the credit? Because the Marksman takes the kills and the glory.",
  "The enemy team surrendered. My team still blamed the Jungler.",
  "I pressed 'Attack the Lord' and my team pressed 'Attack the Turtle'. We lost both.",
  "What do you call a player who only plays one hero? A main. What do you call a player who only plays one hero badly? Also a main.",
  "My ping is 200ms. My decisions are 2000ms. My team is 0ms patient.",
  "Why did the Mage cross the river? To gank the Marksman who thought he was safe.",
  "I have a great KDA. It's 0-0-0. I never leave the base. It's called strategy.",
  "The best time to push is when the enemy is dead. The second best time is never, apparently, because my team won't push.",
  "Why is the Turtle the most popular monster? Because everyone wants a piece of him and nobody defends him.",
  "My hero's ultimate is ready. My courage is not.",
  "I told my team to group up. They grouped up... in the enemy base. All dead.",
  "What did the Lord say when we finally killed him? 'See you in 2 minutes.'",
  "Why do Assassins always blame lag? Because 'I missed' is not in their vocabulary.",
  "I picked a Tank so my team would survive. My team picked a fight so I would die.",
  "The draft phase is the only time my team communicates. And it's all to ban my main.",
  "Why did the Marksman buy boots? To run away from his responsibilities... and the Assassin.",
  "My win rate is 50%. My other 50% is the enemy team's win rate.",
  "I don't feed. I provide the enemy team with a balanced diet.",
  "Why is the bush the best place in the game? Because that's where the comeback starts... and where it ends.",
  "The enemy Jungler is in our jungle. Our Jungler is in their jungle. Nobody is in their own jungle. It's chaos.",
  "I used Flicker to escape. I flickered straight into the enemy team.",
  "What do you call a team that actually listens to pings? A myth.",
  "My Support follows me everywhere. It's sweet. It's also the only reason I'm alive.",
  "Why did the player uninstall the game? He reached Mythic and realised there was nothing left to blame.",
  "The Lord is not a boss. He's a test of who has the better Retribution.",
  "I have 10,000 coins. I have 0 skins. I have 100% self-control. (I have 0 self-control, I spent it all on emblems.)",
  "Why do Fighters always dive the tower? Because 'retreat' is not in their dictionary.",
  "My team said 'defend the base'. I defended the base. Alone. Against five people. For 0.3 seconds.",
  "What did the minion say to the hero? 'You're welcome for the gold.'",
  "I don't need a better phone. I need better teammates. And a better phone.",
  "Why is the mid lane the most dangerous? Because everyone passes through it and nobody wards it.",
  "The enemy team has a plan. My team has a vibe.",
  "I pressed the attack button. My hero attacked the minion. The minion attacked me back. I died. The minion is now Mythic.",
  "Why did the Tank buy a shield? To protect his feelings from his team's blame.",
  "My favourite hero is the one I haven't fed with yet. That's none of them.",
  "The best CC is a teammate who disconnects at the start. At least they can't feed.",
  "Why do Mages love the mid lane? Because it's the closest lane to the blame.",
  "I got MVP. My team got the loss. We both got what we deserved.",
  "What do you call a Jungler who never ganks? A farmer.",
  "My hero has a heal. I use it on myself. Every time. Sorry, team.",
  "Why did the Assassin buy a map? To find the Marksman hiding behind the Tank.",
  "The enemy is pushing our base. My team is pushing... the blame onto each other.",
  "I don't tilt. I just play worse with style.",
  "Why is the Gold Crab the richest monster? Because everyone kills him for his gold and he never complains.",
  "My draft was perfect. Then the enemy picked my counter. Then my team picked my counter. Everyone countered me.",
  "What did the Turtle say to the Lord? 'At least they come for me first.'",
  "I have a strategy for every situation. It is called 'run'.",
  "Why do Supports buy wards? To see the gank coming and still die to it.",
  "The match lasted 25 minutes. My team blamed the Jungler for 26 of them.",
  "I picked the meta hero. The meta changed. I did not.",
  "Why did the Marksman stand in the front? Because he thought the Tank was behind him. The Tank was in the bush.",
  "My KDA is 12-0-3. My team still says I did nothing. The 12 kills were... decorative?",
  "What do you call a player who surrenders at 5 minutes? Optimistic. (About the next match.)",
  "The Lord doesn't care about your feelings. He cares about your Retribution timing.",
  "I bought the battle pass. Now I'm contractually obligated to play every day. Send help.",
  "Why did the Fighter charge into 1v5? Because the scoreboard said he was fed. The scoreboard lied.",
  "My team has five roles. My team plays five Marksmen. The roles are a suggestion.",
  "What did the hero say to the base? 'I'll be back in 30 seconds. Don't get destroyed without me.'",
  "I don't lose matches. I win the enemy team's confidence.",
  "Why is the jungle the loneliest place? Because the Jungler is always alone... and always blamed.",
  "The best play I ever made was pressing surrender. It ended the suffering.",
  "My emblems are maxed. My skills are not. My excuses are legendary.",
  "Why did the Mage build full damage? Because 'support' is just damage with extra steps.",
  "I have a 100% dodge rate. I dodge every team fight. It's called positioning.",
  "What do you call a team that wins without a Tank? Lucky.",
  "The enemy Marksman is 10-0. Our Marksman is 0-10. The universe is balanced.",
  "I finally learned all the heroes' names. Then they released a new one. I give up.",
];

// ---------------------------------------------------------------------
// Follow-ups when someone replies to a bot joke (v6.33).
// ---------------------------------------------------------------------
const JOKE_REPLIES = [
  '😂 I know, right?',
  'Glad someone got it 😆',
  "That's the one! I have more where that came from.",
  'You laughed, that counts as a win.',
  'The Lord approves this message 👑',
  "See? I'm funny. Don't tell the Jungler.",
  "😆 Someone finally appreciates my jokes!",
  'That joke took me 10 minutes to write. Worth it.',
];

// ---------------------------------------------------------------------
// Quiz bank — 30 MLBB questions. Only well-established facts (roles,
// heroes, items, map, ranks) — no patch numbers or damage values,
// so the answers stay right.
// ---------------------------------------------------------------------
const QUIZ_QUESTIONS = [
  { q: 'Which role is Lesley?', options: ['Marksman', 'Fighter', 'Mage', 'Assassin'], answer: 0 },
  { q: 'How many players are in a standard 5v5 match?', options: ['8', '10', '12', '6'], answer: 1 },
  { q: 'Which hero is known as the "Moonlight Archer"?', options: ['Layla', 'Miya', 'Lesley', 'Wanwan'], answer: 1 },
  { q: 'What is the highest rank in MLBB?', options: ['Mythic', 'Legend', 'Mythical Glory', 'Grandmaster'], answer: 2 },
  { q: 'Which battle spell teleports you to an allied turret or minion?', options: ['Flicker', 'Sprint', 'Arrival', 'Execute'], answer: 2 },
  { q: 'What does "GG" stand for?', options: ['Great Gold', 'Good Game', 'Go Go', 'Grand Game'], answer: 1 },
  { q: 'Which of these is a Tank hero?', options: ['Layla', 'Tigreal', 'Eudora', 'Karina'], answer: 1 },
  { q: 'What do you get for killing the Turtle?', options: ['A free skin', 'Gold and a shield for the team', 'A new hero', 'Nothing'], answer: 1 },
  { q: 'Which item is famous for physical lifesteal?', options: ['Blade of Despair', "Haas's Claws", 'Windtalker', "Athena's Shield"], answer: 1 },
  { q: 'Which lane is usually taken by the Marksman?', options: ['Gold lane', 'EXP lane', 'Mid lane', 'Jungle'], answer: 0 },
  { q: 'What is the name of the big neutral monster that pushes a lane after you kill it?', options: ['The Turtle', 'The Lord', 'The Crab', 'The Lithowanderer'], answer: 1 },
  { q: 'Which of these heroes is an Assassin?', options: ['Miya', 'Karina', 'Rafaela', 'Angela'], answer: 1 },
  { q: 'What does the blue buff (Serpent) mainly give?', options: ['More gold', 'Mana regen and cooldown reduction', 'Extra damage to turrets', 'A shield'], answer: 1 },
  { q: 'Which of these is a Support hero?', options: ['Rafaela', 'Chou', 'Gusion', 'Hayabusa'], answer: 0 },
  { q: 'How many turrets does each team have on the map?', options: ['6', '9', '12', '3'], answer: 1 },
  { q: 'Which battle spell lets you dash a short distance?', options: ['Flicker', 'Execute', 'Inspire', 'Vengeance'], answer: 0 },
  { q: 'What is the main currency you earn from matches to buy heroes?', options: ['Diamonds', 'Battle Points', 'Tickets', 'Fragments'], answer: 1 },
  { q: 'Which hero is a famous Mage with a lightning theme?', options: ['Eudora', 'Zilong', 'Balmond', 'Aldous'], answer: 0 },
  { q: 'What happens when you destroy the enemy base (Nexus)?', options: ['You get a skin', 'You win the match', 'The match restarts', 'Nothing'], answer: 1 },
  { q: 'Which role is best at taking the Turtle and Lord early?', options: ['Jungler', 'Marksman', 'Support', 'Tank'], answer: 0 },
  { q: 'Which of these is a Fighter hero?', options: ['Chou', 'Layla', 'Nana', 'Estes'], answer: 0 },
  { q: 'What does the Gold Crab give when killed?', options: ['Gold', 'A buff', 'A shield', 'A new skill'], answer: 0 },
  { q: 'Which hero can heal teammates with his ultimate?', options: ['Estes', 'Franco', 'Aldous', 'Saber'], answer: 0 },
  { q: 'Which jungle monster gives you a shield when killed?', options: ['Lithowanderer', 'Serpent', 'Golem', 'Crab'], answer: 0 },
  { q: 'Which of these heroes uses a gun?', options: ['Lesley', 'Miya', 'Tigreal', 'Akai'], answer: 0 },
  { q: 'Which role usually goes to the mid lane?', options: ['Mage', 'Marksman', 'Tank', 'Jungler'], answer: 0 },
  { q: 'What does "AFK" mean?', options: ['Away From Keyboard', 'Always Fighting Kings', 'Attack From Kills', 'All Friends Kicked'], answer: 0 },
  { q: 'Which item reduces the enemy healing?', options: ['Sea Halberd', 'Blade of Despair', 'Endless Battle', 'War Axe'], answer: 0 },
  { q: 'Which hero is known for his hook?', options: ['Franco', 'Gusion', 'Lancelot', 'Hayabusa'], answer: 0 },
  { q: 'What is the maximum level a hero can reach in a match?', options: ['10', '12', '15', '20'], answer: 2 },
  { q: 'What is the main job of a Tank?', options: ['To deal the most damage', 'To absorb damage and protect the team', 'To heal allies', 'To take the Lord alone'], answer: 1 },
  { q: 'Which of these heroes is a Mage?', options: ['Nana', 'Zilong', 'Balmond', 'Franco'], answer: 0 },
  { q: 'What do you call the small creatures that walk down the lanes?', options: ['Minions', 'Monsters', 'Turrets', 'Heroes'], answer: 0 },
  { q: 'How many lanes are there on the map?', options: ['2', '3', '4', '5'], answer: 1 },
  { q: 'Which role usually goes to the EXP lane?', options: ['Fighter', 'Marksman', 'Support', 'Mage'], answer: 0 },
  { q: 'What does the red buff mainly give?', options: ['More gold', 'Extra damage on attacks', 'Faster movement', 'A shield'], answer: 1 },
  { q: 'Which of these heroes is a Marksman?', options: ['Wanwan', 'Tigreal', 'Estes', 'Angela'], answer: 0 },
  { q: 'What happens when a hero dies?', options: ['They respawn after a few seconds', 'The match ends', 'They lose all their gold', 'They switch teams'], answer: 0 },
  { q: 'Which battle spell makes you run faster for a short time?', options: ['Sprint', 'Flicker', 'Execute', 'Purify'], answer: 0 },
  { q: 'What is the name of the mode where you pick heroes one by one (draft)?', options: ['Draft Pick', 'Brawl', 'Classic', 'Custom'], answer: 0 },
  { q: 'Which hero can become invisible?', options: ['Natalia', 'Layla', 'Miya', 'Eudora'], answer: 0 },
  { q: 'What do you get from destroying a turret?', options: ['Gold for the team', 'A new hero', 'A free skin', 'Nothing'], answer: 0 },
  { q: 'Which hero is an Assassin?', options: ['Hayabusa', 'Layla', 'Nana', 'Rafaela'], answer: 0 },
  { q: 'What is the maximum number of players in a team?', options: ['3', '4', '5', '6'], answer: 2 },
  { q: 'Which battle spell removes crowd control effects?', options: ['Purify', 'Flicker', 'Sprint', 'Execute'], answer: 0 },
  { q: 'Which item is known for giving a lot of physical attack?', options: ['Blade of Despair', "Haas's Claws", 'Windtalker', "Athena's Shield"], answer: 0 },
  { q: 'Which of these heroes is a Support?', options: ['Angela', 'Chou', 'Gusion', 'Karina'], answer: 0 },
  { q: 'How long does a typical Classic match last?', options: ['5 minutes', '10-15 minutes', '30 minutes', '1 hour'], answer: 1 },
  { q: 'Which of these heroes is a Tank?', options: ['Akai', 'Layla', 'Eudora', 'Karina'], answer: 0 },
  { q: 'Which battle spell deals damage to a low-HP enemy to finish them?', options: ['Execute', 'Flicker', 'Sprint', 'Purify'], answer: 0 },
  { q: 'What is the name of the currency you buy with real money?', options: ['Diamonds', 'Battle Points', 'Tickets', 'Coins'], answer: 0 },
  { q: 'Which hero is a famous Mage who uses fire?', options: ['Valir', 'Zilong', 'Balmond', 'Tigreal'], answer: 0 },
  { q: 'What do you get for killing the Lord?', options: ['He pushes a lane for your team', 'A free skin', 'A new hero', 'Nothing'], answer: 0 },
  { q: 'Which of these heroes is a Fighter?', options: ['Aldous', 'Layla', 'Nana', 'Estes'], answer: 0 },
  { q: 'What does the word "gank" mean?', options: ['Ambushing an enemy lane with extra players', 'Buying items', 'Taking the Lord', 'Surrendering'], answer: 0 },
  { q: 'Which hero is a Marksman?', options: ['Clint', 'Tigreal', 'Estes', 'Angela'], answer: 0 },
  { q: 'How many battle spells can you bring into a match?', options: ['1', '2', '3', '4'], answer: 0 },
  { q: 'Which hero is a Mage?', options: ['Aurora', 'Zilong', 'Balmond', 'Franco'], answer: 0 },
  { q: 'Which role is best at protecting the Marksman in a team fight?', options: ['Tank', 'Jungler', 'Assassin', 'Mage'], answer: 0 },
  { q: 'Which hero can turn into a wolf?', options: ['Roger', 'Miya', 'Layla', 'Eudora'], answer: 0 },
];

class FunService {
  constructor() {
    this.activeQuizzes = new Map(); // guildId -> quiz state
    this.jokeQueues = new Map(); // guildId -> shuffled joke indices
    this.quizQueues = new Map(); // guildId -> shuffled question indices
    this.jokeMessageIds = new Map(); // guildId -> Set of bot joke message IDs (last 50, for reply-back)
    this.quizWins = new Map(); // guildId -> Map(userId -> { date, count }) — daily paid-win cap
    this.activeLootboxDrops = new Map(); // guildId -> active lootbox drop state
    this.lootboxClaims = new Map(); // guildId -> Map(userId -> { date, count }) — daily drop cap
  }

  isFunGuild(guildId) {
    return guildId === FUN_GUILD_ID;
  }

  getDb() {
    try {
      if (container.has('db')) return container.resolve('db');
    } catch (e) { /* fall through */ }
    return require('../../../utils/database');
  }

  // Pick the next item from a per-guild shuffled queue (refill + reshuffle when empty).
  _nextFromQueue(queueMap, guildId, count) {
    let q = queueMap.get(guildId);
    if (!q || q.length === 0) {
      q = Array.from({ length: count }, (_, i) => i);
      for (let i = q.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [q[i], q[j]] = [q[j], q[i]];
      }
      queueMap.set(guildId, q);
    }
    return q.shift();
  }

  // -----------------------------------------------------------------
  // Startup: create #quiz if missing, then schedule jokes + quiz.
  // -----------------------------------------------------------------
  start(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    const guilds = client && client.guilds && client.guilds.cache ? Array.from(client.guilds.cache.values()) : [];
    for (const guild of guilds) {
      if (!guild || !this.isFunGuild(guild.id)) continue;
      this.ensureQuizChannel(client, guild).catch((err) => {
        console.error('[Fun] ensureQuizChannel failed:', err.message);
      });
      setTimeout(() => {
        this.postJoke(client, guild).catch((err) => console.error('[Fun] First joke failed:', err.message));
      }, JOKE_FIRST_RUN_MS);
      // v6.36: NO first-run quiz timer. There used to be one at 10 min
      // after boot, but the scheduler's first quiz also fires at 10 min
      // — the two coincided and posted TWO quizzes at once (5:51 PM
      // on 3 Dec 2026). The scheduler alone now posts the first quiz
      // 10 min after boot, then every 10 min. The first-run joke stays
      // (5 min, no clash with the scheduler's 10-min first fire).
      // v6.34: first lootbox drop 30 min after boot, then a random
      // 1–3h after each drop resolves (claimed or expired).
      setTimeout(() => {
        this.postLootboxDrop(client, guild).catch((err) => console.error('[Fun] First lootbox drop failed:', err.message));
      }, LOOTBOX_FIRST_RUN_MS);
      if (scheduler) {
        scheduler.schedule(`fun-jokes-${guild.id}`, JOKE_INTERVAL_MS, () => {
          this.postJoke(client, guild).catch((err) => console.error('[Fun] Scheduled joke failed:', err.message));
        }, false);
        scheduler.schedule(`fun-quiz-${guild.id}`, QUIZ_INTERVAL_MS, () => {
          this.postQuiz(client, guild).catch((err) => console.error('[Fun] Scheduled quiz failed:', err.message));
        }, false);
      }
    }
    console.log('[Fun] Jokes + quiz + lootbox drops started (Vyntrix Plays only).');
  }

  // -----------------------------------------------------------------
  // #quiz channel: reuse it if it exists, else create it in the
  // COMMUNITY category with the category's permissions (only verified
  // members see it). Falls back to explicit overwrites when there is
  // no category or the sync fails.
  // -----------------------------------------------------------------
  async ensureQuizChannel(client, guild) {
    if (!guild) return null;
    let channel = findChannelByName(guild, 'quiz');
    if (channel) return channel;

    let category = null;
    try {
      const channels = guild.channels && guild.channels.cache ? Array.from(guild.channels.cache.values()) : [];
      category = channels.find((ch) => ch && ch.type === ChannelType.GuildCategory && normalizeChannelName(ch.name) === 'community') || null;
    } catch (e) { category = null; }

    let autoRoleId = null;
    try {
      const db = this.getDb();
      const config = db.configs.get(guild.id);
      autoRoleId = config && config.autoRole ? config.autoRole : null;
    } catch (e) { autoRoleId = null; }

    const overwrites = [{ id: guild.id, deny: ['ViewChannel'] }];
    if (autoRoleId) overwrites.push({ id: autoRoleId, allow: ['ViewChannel'] });

    try {
      const created = await guild.channels.create({
        name: QUIZ_CHANNEL_DISPLAY,
        type: ChannelType.GuildText,
        parent: category ? category.id : null,
        permissionOverwrites: overwrites,
      });
      if (category && typeof created.lockPermissions === 'function') {
        await created.lockPermissions().catch(() => null);
      }
      console.log(`[Fun] Created #quiz channel ${created.id} in "${guild.name}".`);
      return created;
    } catch (err) {
      console.error(`[Fun] Could not create #quiz channel in "${guild.name}":`, err.message);
      return null;
    }
  }

  // -----------------------------------------------------------------
  // Jokes
  // -----------------------------------------------------------------
  async postJoke(client, guild) {
    if (!guild || !this.isFunGuild(guild.id)) return null;
    const channel = findChannelByName(guild, 'general');
    if (!channel) {
      console.warn(`[Fun] No #general channel in "${guild.name}" — joke skipped.`);
      return null;
    }
    const idx = this._nextFromQueue(this.jokeQueues, guild.id, JOKES.length);
    const joke = JOKES[idx];
    try {
      const sent = await channel.send(joke);
      // Remember the joke's message ID (last 50) so a member replying
      // to it gets a reply back (v6.33).
      let ids = this.jokeMessageIds.get(guild.id);
      if (!ids) { ids = new Set(); this.jokeMessageIds.set(guild.id, ids); }
      ids.add(sent.id);
      while (ids.size > 50) ids.delete(ids.values().next().value);
      console.log(`[Fun] Joke posted in #${channel.name} (${guild.name}).`);
      return sent;
    } catch (err) {
      console.error(`[Fun] Failed to post joke in "${guild.name}":`, err.message);
      return null;
    }
  }

  // Daily paid quiz wins for one user (resets when the UTC date changes).
  _quizWinsToday(guildId, userId) {
    const today = new Date().toISOString().slice(0, 10);
    let byUser = this.quizWins.get(guildId);
    if (!byUser) { byUser = new Map(); this.quizWins.set(guildId, byUser); }
    const entry = byUser.get(userId);
    if (!entry || entry.date !== today) return 0;
    return entry.count;
  }

  _recordQuizWin(guildId, userId) {
    const today = new Date().toISOString().slice(0, 10);
    let byUser = this.quizWins.get(guildId);
    if (!byUser) { byUser = new Map(); this.quizWins.set(guildId, byUser); }
    const entry = byUser.get(userId);
    if (!entry || entry.date !== today) byUser.set(userId, { date: today, count: 1 });
    else entry.count += 1;
  }

  // React to user chat in #general (~1 in 4 messages) so the server
  // feels alive. v6.33: if the message is a REPLY to one of the bot's
  // jokes, the bot replies back instead (a random follow-up line).
  // Never reacts to bots, commands, DMs or #verify.
  async onMessage(message) {
    try {
      if (!message || !message.guild || !message.author || message.author.bot) return;
      if (message.system) return;
      if (!this.isFunGuild(message.guild.id)) return;
      const content = typeof message.content === 'string' ? message.content.trim() : '';
      if (!content || content.startsWith('!') || content.startsWith('/')) return;
      const channel = findChannelByName(message.guild, 'general');
      if (!channel || message.channelId !== channel.id) return;
      // v6.33: reply-back — the member replied to one of the bot's jokes.
      const repliedToId = message.reference && message.reference.messageId;
      if (repliedToId) {
        const ids = this.jokeMessageIds.get(message.guild.id);
        if (ids && ids.has(repliedToId) && typeof message.reply === 'function') {
          const line = JOKE_REPLIES[Math.floor(Math.random() * JOKE_REPLIES.length)];
          await message.reply(line).catch(() => null);
          return;
        }
      }
      if (Math.random() >= REACT_CHANCE) return;
      const emoji = REACT_EMOJIS[Math.floor(Math.random() * REACT_EMOJIS.length)];
      await message.react(emoji).catch(() => null);
    } catch (err) {
      console.error('[Fun] Reaction failed:', err.message);
    }
  }

  // -----------------------------------------------------------------
  // Quiz
  // -----------------------------------------------------------------
  _buildQuizRow(question, quizId, disabled = false) {
    const row = new ActionRowBuilder();
    question.options.forEach((opt, i) => {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`quiz_answer_${quizId}_${i}`)
          .setLabel(String(opt).slice(0, 80))
          .setStyle(ButtonStyle.Primary)
          .setDisabled(disabled)
      );
    });
    return row;
  }

  _buildQuizEmbed(question, state = 'open', winnerId = null, rewardPaid = true) {
    const embed = new EmbedBuilder()
      .setColor(0xF5C518)
      .setTitle('🧠 MLBB Quiz')
      .setDescription(`**${question.q}**\n\nTap the right answer below!`)
      .setFooter({ text: `First correct answer wins ${QUIZ_COINS} coins + ${QUIZ_XP} XP • 2 minutes to answer` })
      .setTimestamp();
    if (state === 'won' && winnerId) {
      embed.setDescription(
        rewardPaid
          ? `**${question.q}**\n\n🏆 <@${winnerId}> got it! The answer was **${question.options[question.answer]}** (+${QUIZ_COINS} coins, +${QUIZ_XP} XP).`
          : `**${question.q}**\n\n🏆 <@${winnerId}> got it! The answer was **${question.options[question.answer]}**. (Daily quiz reward limit reached — no coins this time, come back tomorrow!)`
      );
    } else if (state === 'timeout') {
      embed.setDescription(
        `**${question.q}**\n\n⏰ Time's up! Nobody got it — the answer was **${question.options[question.answer]}**.`
      );
    }
    return embed;
  }

  async postQuiz(client, guild) {
    if (!guild || !this.isFunGuild(guild.id)) return null;
    if (this.activeQuizzes.has(guild.id)) return null; // one live quiz at a time
    // v6.36: claim the live-quiz slot SYNCHRONOUSLY here, before any
    // await. The old code checked `has`, then awaited
    // ensureQuizChannel, and only set the entry after the send — so
    // two calls that ran at the same instant (the first-run timer +
    // the scheduler's first fire, both 10 min after boot) both passed
    // the check and both posted — the double quiz at 5:51 PM on
    // 3 Dec 2026. The placeholder is filled in below; a missing
    // channel or a failed send releases the slot again.
    const state = {
      quizId: null,
      questionIndex: -1,
      correctIndex: -1,
      messageId: null,
      channelId: null,
      winnerId: null,
      answered: new Set(),
      timeout: null,
    };
    this.activeQuizzes.set(guild.id, state);
    const channel = await this.ensureQuizChannel(client, guild);
    if (!channel) {
      this.activeQuizzes.delete(guild.id);
      console.warn(`[Fun] No #quiz channel in "${guild.name}" — quiz skipped.`);
      return null;
    }
    const qIdx = this._nextFromQueue(this.quizQueues, guild.id, QUIZ_QUESTIONS.length);
    const question = QUIZ_QUESTIONS[qIdx];
    const quizId = Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
    state.quizId = quizId;
    state.questionIndex = qIdx;
    state.correctIndex = question.answer;
    state.channelId = channel.id;
    const row = this._buildQuizRow(question, quizId, false);
    const embed = this._buildQuizEmbed(question, 'open');
    let sent = null;
    try {
      sent = await channel.send({ embeds: [embed], components: [row] });
    } catch (err) {
      this.activeQuizzes.delete(guild.id);
      console.error(`[Fun] Failed to post quiz in "${guild.name}":`, err.message);
      return null;
    }
    state.messageId = sent.id;
    state.timeout = setTimeout(() => {
      this.closeQuiz(client, guild, 'timeout').catch((err) => console.error('[Fun] Quiz timeout close failed:', err.message));
    }, QUIZ_TIMEOUT_MS);
    console.log(`[Fun] Quiz posted in #${channel.name} (${guild.name}).`);
    return sent;
  }

  async closeQuiz(client, guild, reason) {
    const state = this.activeQuizzes.get(guild.id);
    if (!state) return;
    this.activeQuizzes.delete(guild.id);
    if (state.timeout) clearTimeout(state.timeout);
    if (reason === 'timeout' && !state.winnerId) {
      const question = QUIZ_QUESTIONS[state.questionIndex];
      try {
        const channel = guild.channels && guild.channels.cache ? guild.channels.cache.get(state.channelId) : null;
        if (!channel) return;
        const msg = await channel.messages.fetch(state.messageId).catch(() => null);
        if (!msg) return;
        await msg.edit({ embeds: [this._buildQuizEmbed(question, 'timeout')], components: [this._buildQuizRow(question, state.quizId, true)] });
      } catch (err) {
        console.error('[Fun] Failed to close quiz on timeout:', err.message);
      }
    }
  }

  async handleQuizAnswer(interaction) {
    const guild = interaction.guild;
    if (!guild || !this.isFunGuild(guild.id)) {
      return interaction.reply({ content: '⚠️ This quiz is not for this server.', ephemeral: true }).catch(() => null);
    }
    const parts = (interaction.customId || '').split('_');
    // quiz_answer_<quizId>_<optionIndex>
    const quizId = parts.length >= 4 ? parts.slice(2, parts.length - 1).join('_') : null;
    const optionIndex = parts.length >= 4 ? parseInt(parts[parts.length - 1], 10) : NaN;
    const state = this.activeQuizzes.get(guild.id);
    if (!state || state.quizId !== quizId || Number.isNaN(optionIndex)) {
      return interaction.reply({ content: '⏰ This quiz has ended.', ephemeral: true }).catch(() => null);
    }
    const userId = interaction.user && interaction.user.id;
    if (!userId) {
      return interaction.reply({ content: '⚠️ Something went wrong — try again.', ephemeral: true }).catch(() => null);
    }
    if (state.winnerId) {
      return interaction.reply({ content: `Too late — <@${state.winnerId}> already got it!`, ephemeral: true }).catch(() => null);
    }
    if (state.answered.has(userId)) {
      return interaction.reply({ content: 'You already answered this quiz!', ephemeral: true }).catch(() => null);
    }
    state.answered.add(userId);
    const question = QUIZ_QUESTIONS[state.questionIndex];

    if (optionIndex === state.correctIndex) {
      state.winnerId = userId;
      // The quiz stays in the map until its 2-minute timeout fires
      // closeQuiz (which just cleans up — it never re-edits a won
      // quiz). That window is what makes a late click answer
      // "Too late" instead of "This quiz has ended" if the public
      // edit below ever fails and the buttons stay live.
      // v6.33: daily paid-win cap — a quiz every 10 min would let one
      // player farm 14,400 coins a day. After 5 paid wins the win
      // still counts (announcement + buttons), but no coins/XP.
      const capped = this._quizWinsToday(guild.id, userId) >= QUIZ_DAILY_WIN_CAP;
      let rewardPaid = false;
      if (!capped) {
        // Pay the winner through the same path as quest claims
        // (atomic coins + level-aware XP, safe for a brand new user).
        try {
          const questService = require('../../economy/services/QuestService');
          await questService.deliverQuestRewards(guild.id, userId, [
            { rewardType: 'coins', rewardValue: QUIZ_COINS },
            { rewardType: 'xp', rewardValue: QUIZ_XP },
          ]);
          this._recordQuizWin(guild.id, userId);
          rewardPaid = true;
          console.log(`[Fun] Quiz winner ${userId} in "${guild.name}": +${QUIZ_COINS} coins, +${QUIZ_XP} XP.`);
        } catch (err) {
          console.error('[Fun] Failed to award quiz reward:', err.message);
        }
      } else {
        console.log(`[Fun] Quiz winner ${userId} in "${guild.name}" hit the daily cap (${QUIZ_DAILY_WIN_CAP} paid wins) — no reward.`);
      }
      try {
        await interaction.message.edit({
          embeds: [this._buildQuizEmbed(question, 'won', userId, rewardPaid)],
          components: [this._buildQuizRow(question, state.quizId, true)],
        });
      } catch (e) { /* the public edit is best-effort; the reply below still lands */ }
      return interaction.reply({
        content: rewardPaid
          ? `🎉 Correct! You won ${QUIZ_COINS} coins and ${QUIZ_XP} XP!`
          : `🎉 Correct! You've already won ${QUIZ_DAILY_WIN_CAP} quizzes today, so no more coins for now — come back tomorrow!`,
        ephemeral: true,
      }).catch(() => null);
    }

    return interaction.reply({ content: "❌ Nope, that's not it!", ephemeral: true }).catch(() => null);
  }

  // -----------------------------------------------------------------
  // Lootbox drops in #general (v6.34)
  // A lootbox appears in #general "sometime" — a random 1–3h after the
  // last drop resolved (claimed or expired), first one 30 min after
  // boot. The first player to click "Open Lootbox" gets it: the bot
  // rolls the SAME reward table as /lootbox (see
  // plugins/economy/commands/lootbox.js — one source of truth, EV
  // ~165 coins) and pays through the economy service with the same
  // 'LOOTBOX' reason. A drop expires after 10 min unclaimed.
  // Anti-farm: 3 claimed drops per user per day (the drop rate is low
  // and the window is short, but a camper glued to #general could
  // otherwise grab every drop). The button id uses the "fun_lootbox_"
  // prefix on purpose: "lootbox_" is a private prefix in
  // events/interactionCreate.js and would force every reply
  // ephemeral — the winner announcement must be public.
  // -----------------------------------------------------------------
  _scheduleNextLootboxDrop(client, guild) {
    const delay = LOOTBOX_MIN_INTERVAL_MS + Math.floor(Math.random() * (LOOTBOX_MAX_INTERVAL_MS - LOOTBOX_MIN_INTERVAL_MS + 1));
    setTimeout(() => {
      this.postLootboxDrop(client, guild).catch((err) => console.error('[Fun] Lootbox drop failed:', err.message));
    }, delay);
  }

  _buildLootboxDropEmbed(state = 'open', winnerId = null, reward = null) {
    const embed = new EmbedBuilder()
      .setColor(0xF5C518)
      .setTitle('🎁 A lootbox dropped!')
      .setFooter({ text: 'First to click gets it • 10 minutes to claim' })
      .setTimestamp();
    if (state === 'open') {
      embed.setDescription('A lootbox just appeared in #general! Tap **🎁 Open Lootbox** below — the first one to click gets whatever is inside!');
    } else if (state === 'claimed' && winnerId && reward) {
      embed.setDescription(`🏆 <@${winnerId}> got it! The lootbox contained a **${reward.tier.name}** reward — **${reward.amount} coins**!`);
    } else if (state === 'expired') {
      embed.setDescription('⏰ This lootbox expired — nobody claimed it in time. Another one will drop later!');
    }
    return embed;
  }

  _buildLootboxDropRow(dropId, disabled = false) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`fun_lootbox_${dropId}`)
        .setLabel('🎁 Open Lootbox')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(disabled)
    );
  }

  async postLootboxDrop(client, guild) {
    if (!guild || !this.isFunGuild(guild.id)) return null;
    // One live drop at a time — but a drop that was already claimed is
    // resolved, not live: late clicks still need its winnerId for the
    // "Too late" reply, so it stays in the map until its 10-min expiry
    // timer fires, and it must not block the next drop.
    const existing = this.activeLootboxDrops.get(guild.id);
    if (existing && !existing.winnerId) return null;
    if (existing) this.activeLootboxDrops.delete(guild.id);
    const channel = findChannelByName(guild, 'general');
    if (!channel) return null;
    const dropId = Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    const state = { dropId, messageId: null, winnerId: null, timeout: null };
    try {
      const sent = await channel.send({
        embeds: [this._buildLootboxDropEmbed('open')],
        components: [this._buildLootboxDropRow(dropId, false)],
      });
      state.messageId = sent.id;
      state.timeout = setTimeout(() => {
        this.expireLootboxDrop(client, guild).catch((err) => console.error('[Fun] Lootbox expiry failed:', err.message));
      }, LOOTBOX_EXPIRE_MS);
      this.activeLootboxDrops.set(guild.id, state);
      console.log(`[Fun] Lootbox drop posted in #${channel.name} (${guild.name}).`);
      return sent;
    } catch (err) {
      console.error(`[Fun] Failed to post lootbox drop in "${guild.name}":`, err.message);
      return null;
    }
  }

  async expireLootboxDrop(client, guild) {
    const state = this.activeLootboxDrops.get(guild.id);
    if (!state) return;
    this.activeLootboxDrops.delete(guild.id);
    if (state.winnerId) return; // already claimed — nothing to expire
    const channel = findChannelByName(guild, 'general');
    if (channel && state.messageId) {
      try {
        const msg = await channel.messages.fetch(state.messageId);
        if (msg) {
          await msg.edit({
            embeds: [this._buildLootboxDropEmbed('expired')],
            components: [this._buildLootboxDropRow(state.dropId, true)],
          });
        }
      } catch (e) { /* best-effort */ }
    }
    console.log(`[Fun] Lootbox drop expired unclaimed in "${guild.name}".`);
    this._scheduleNextLootboxDrop(client, guild);
  }

  // Claimed drops per user today (resets when the UTC date changes).
  _lootboxClaimsToday(guildId, userId) {
    const today = new Date().toISOString().slice(0, 10);
    let byUser = this.lootboxClaims.get(guildId);
    if (!byUser) { byUser = new Map(); this.lootboxClaims.set(guildId, byUser); }
    const entry = byUser.get(userId);
    if (!entry || entry.date !== today) return 0;
    return entry.count;
  }

  _recordLootboxClaim(guildId, userId) {
    const today = new Date().toISOString().slice(0, 10);
    let byUser = this.lootboxClaims.get(guildId);
    if (!byUser) { byUser = new Map(); this.lootboxClaims.set(guildId, byUser); }
    const entry = byUser.get(userId);
    if (!entry || entry.date !== today) byUser.set(userId, { date: today, count: 1 });
    else entry.count += 1;
  }

  async handleLootboxDropClick(interaction) {
    const guild = interaction.guild;
    const userId = interaction.user && interaction.user.id;
    if (!guild || !userId) {
      return interaction.reply({ content: '⚠️ Something went wrong with that click. Try again.', ephemeral: true }).catch(() => null);
    }
    const dropId = (interaction.customId || '').replace('fun_lootbox_', '');
    const state = this.activeLootboxDrops.get(guild.id);
    if (!state || state.dropId !== dropId) {
      return interaction.reply({ content: '⏰ This lootbox is gone — it was already claimed or it expired.', ephemeral: true }).catch(() => null);
    }
    if (state.winnerId) {
      return interaction.reply({ content: `Too late — <@${state.winnerId}> already got it!`, ephemeral: true }).catch(() => null);
    }
    // Daily cap — the drop stays open for everyone else.
    if (this._lootboxClaimsToday(guild.id, userId) >= LOOTBOX_DAILY_CAP) {
      return interaction.reply({ content: `You've already grabbed ${LOOTBOX_DAILY_CAP} lootboxes today — come back tomorrow!`, ephemeral: true }).catch(() => null);
    }
    if (!container.has('economy')) {
      console.error('[Fun] Economy service is not registered — cannot pay a lootbox drop.');
      return interaction.reply({ content: '⚠️ The reward could not be paid right now. Please try again later.', ephemeral: true }).catch(() => null);
    }
    // Roll the same table as /lootbox, then pay. The winner is only
    // set AFTER the payment lands — if paying fails, the drop stays
    // open for the next clicker instead of vanishing.
    const { rollReward } = require('../../economy/commands/lootbox');
    const reward = rollReward();
    try {
      const economyService = container.resolve('economy');
      economyService.addCoins(guild.id, userId, reward.amount, 'LOOTBOX', `Lootbox drop in #general (${reward.tier.name})`);
    } catch (err) {
      console.error('[Fun] Failed to pay lootbox drop reward:', err.message);
      return interaction.reply({ content: '⚠️ The reward could not be paid right now. Please try again later.', ephemeral: true }).catch(() => null);
    }
    state.winnerId = userId;
    // Do NOT clear the expiry timer or delete the drop here: the drop
    // stays in the map (with winnerId) until its 10-min expiry fires,
    // so late clicks get "Too late — @winner got it!" instead of
    // "gone". expireLootboxDrop deletes it without re-editing.
    this._recordLootboxClaim(guild.id, userId);
    console.log(`[Fun] Lootbox drop claimed by ${userId} in "${guild.name}": ${reward.tier.name} ${reward.amount} coins.`);
    const channel = findChannelByName(guild, 'general');
    if (channel && state.messageId) {
      try {
        const msg = await channel.messages.fetch(state.messageId);
        if (msg) {
          await msg.edit({
            embeds: [this._buildLootboxDropEmbed('claimed', userId, reward)],
            components: [this._buildLootboxDropRow(state.dropId, true)],
          });
        }
      } catch (e) { /* the public edit is best-effort; the reply below still lands */ }
    }
    this._scheduleNextLootboxDrop(interaction.client, guild);
    return interaction.reply({
      content: `🎉 You got the lootbox! It was a **${reward.tier.name}** one — **${reward.amount} coins** added to your balance!`,
      ephemeral: true,
    }).catch(() => null);
  }
}

module.exports = new FunService();
module.exports.JOKES = JOKES;
module.exports.JOKE_REPLIES = JOKE_REPLIES;
module.exports.QUIZ_QUESTIONS = QUIZ_QUESTIONS;
module.exports.QUIZ_COINS = QUIZ_COINS;
module.exports.QUIZ_XP = QUIZ_XP;
module.exports.QUIZ_TIMEOUT_MS = QUIZ_TIMEOUT_MS;
module.exports.QUIZ_DAILY_WIN_CAP = QUIZ_DAILY_WIN_CAP;
module.exports.LOOTBOX_DAILY_CAP = LOOTBOX_DAILY_CAP;
module.exports.LOOTBOX_EXPIRE_MS = LOOTBOX_EXPIRE_MS;
module.exports.LOOTBOX_FIRST_RUN_MS = LOOTBOX_FIRST_RUN_MS;
module.exports.LOOTBOX_MIN_INTERVAL_MS = LOOTBOX_MIN_INTERVAL_MS;
module.exports.LOOTBOX_MAX_INTERVAL_MS = LOOTBOX_MAX_INTERVAL_MS;
module.exports.FUN_GUILD_ID = FUN_GUILD_ID;
