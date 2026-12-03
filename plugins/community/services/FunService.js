/**
 * FunService.js
 * -----------------------------------------------------------------------
 * v6.31 — jokes in #general + a daily MLBB quiz in a new #quiz channel
 * (user, 3 Dec 2026: "it can react and message some joke like it not
 * feel empty. And a quiz type things like it send the quiz and who
 * said it. Get some reward.").
 *
 * Jokes: an MLBB joke posted in #general 3 times a day (every 8h,
 * first one 5 min after boot so the user sees it right after the
 * push), from a 30-joke bank that shuffles and cycles without an
 * immediate repeat. Plus the bot reacts to user chat in #general
 * with a fun emoji about 1 time in 4 — enough to feel alive,
 * not enough to spam.
 *
 * Quiz: one quiz a day (every 24h, first one 10 min after boot) in
 * #quiz — a channel the bot creates on boot if it is missing
 * (stylised "❓┃𝖖𝖚𝖎𝖟", in the COMMUNITY category, permissions
 * synced with it so only verified members see it). A question with
 * 4 buttons; the FIRST correct answer wins 100 coins + 50 XP
 * (delivered through QuestService.deliverQuestRewards — the same
 * atomic-coins + level-aware-XP path as quest claims, so a brand
 * new winner with no economy row still gets paid). Wrong answers
 * get an ephemeral "nope" and lock that user out for this quiz;
 * after 2 minutes with no winner the answer is revealed and the
 * buttons are disabled. One active quiz per guild; the scheduler
 * skips a run while one is live.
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
const JOKE_INTERVAL_MS = 8 * 60 * 60 * 1000; // 3 jokes a day
const QUIZ_INTERVAL_MS = 24 * 60 * 60 * 1000; // 1 quiz a day
const JOKE_FIRST_RUN_MS = 5 * 60 * 1000; // first joke 5 min after boot
const QUIZ_FIRST_RUN_MS = 10 * 60 * 1000; // first quiz 10 min after boot
const QUIZ_COINS = 100;
const QUIZ_XP = 50;
const QUIZ_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes to answer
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
];

class FunService {
  constructor() {
    this.activeQuizzes = new Map(); // guildId -> quiz state
    this.jokeQueues = new Map(); // guildId -> shuffled joke indices
    this.quizQueues = new Map(); // guildId -> shuffled question indices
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
      setTimeout(() => {
        this.postQuiz(client, guild).catch((err) => console.error('[Fun] First quiz failed:', err.message));
      }, QUIZ_FIRST_RUN_MS);
      if (scheduler) {
        scheduler.schedule(`fun-jokes-${guild.id}`, JOKE_INTERVAL_MS, () => {
          this.postJoke(client, guild).catch((err) => console.error('[Fun] Scheduled joke failed:', err.message));
        }, false);
        scheduler.schedule(`fun-quiz-${guild.id}`, QUIZ_INTERVAL_MS, () => {
          this.postQuiz(client, guild).catch((err) => console.error('[Fun] Scheduled quiz failed:', err.message));
        }, false);
      }
    }
    console.log('[Fun] Jokes + quiz started (Vyntrix Plays only).');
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
      console.log(`[Fun] Joke posted in #${channel.name} (${guild.name}).`);
      return sent;
    } catch (err) {
      console.error(`[Fun] Failed to post joke in "${guild.name}":`, err.message);
      return null;
    }
  }

  // React to user chat in #general (~1 in 4 messages) so the server
  // feels alive. Never reacts to bots, commands, DMs or #verify.
  async onMessage(message) {
    try {
      if (!message || !message.guild || !message.author || message.author.bot) return;
      if (message.system) return;
      if (!this.isFunGuild(message.guild.id)) return;
      const content = typeof message.content === 'string' ? message.content.trim() : '';
      if (!content || content.startsWith('!') || content.startsWith('/')) return;
      const channel = findChannelByName(message.guild, 'general');
      if (!channel || message.channelId !== channel.id) return;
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

  _buildQuizEmbed(question, state = 'open', winnerId = null) {
    const embed = new EmbedBuilder()
      .setColor(0xF5C518)
      .setTitle('🧠 MLBB Quiz')
      .setDescription(`**${question.q}**\n\nTap the right answer below!`)
      .setFooter({ text: `First correct answer wins ${QUIZ_COINS} coins + ${QUIZ_XP} XP • 2 minutes to answer` })
      .setTimestamp();
    if (state === 'won' && winnerId) {
      embed.setDescription(
        `**${question.q}**\n\n🏆 <@${winnerId}> got it! The answer was **${question.options[question.answer]}** (+${QUIZ_COINS} coins, +${QUIZ_XP} XP).`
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
    const channel = await this.ensureQuizChannel(client, guild);
    if (!channel) {
      console.warn(`[Fun] No #quiz channel in "${guild.name}" — quiz skipped.`);
      return null;
    }
    const qIdx = this._nextFromQueue(this.quizQueues, guild.id, QUIZ_QUESTIONS.length);
    const question = QUIZ_QUESTIONS[qIdx];
    const quizId = Date.now().toString(36) + Math.floor(Math.random() * 1000).toString(36);
    const row = this._buildQuizRow(question, quizId, false);
    const embed = this._buildQuizEmbed(question, 'open');
    let sent = null;
    try {
      sent = await channel.send({ embeds: [embed], components: [row] });
    } catch (err) {
      console.error(`[Fun] Failed to post quiz in "${guild.name}":`, err.message);
      return null;
    }
    const state = {
      quizId,
      questionIndex: qIdx,
      correctIndex: question.answer,
      messageId: sent.id,
      channelId: channel.id,
      winnerId: null,
      answered: new Set(),
      timeout: null,
    };
    state.timeout = setTimeout(() => {
      this.closeQuiz(client, guild, 'timeout').catch((err) => console.error('[Fun] Quiz timeout close failed:', err.message));
    }, QUIZ_TIMEOUT_MS);
    this.activeQuizzes.set(guild.id, state);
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
      // Pay the winner through the same path as quest claims
      // (atomic coins + level-aware XP, safe for a brand new user).
      try {
        const questService = require('../../economy/services/QuestService');
        await questService.deliverQuestRewards(guild.id, userId, [
          { rewardType: 'coins', rewardValue: QUIZ_COINS },
          { rewardType: 'xp', rewardValue: QUIZ_XP },
        ]);
        console.log(`[Fun] Quiz winner ${userId} in "${guild.name}": +${QUIZ_COINS} coins, +${QUIZ_XP} XP.`);
      } catch (err) {
        console.error('[Fun] Failed to award quiz reward:', err.message);
      }
      try {
        await interaction.message.edit({
          embeds: [this._buildQuizEmbed(question, 'won', userId)],
          components: [this._buildQuizRow(question, state.quizId, true)],
        });
      } catch (e) { /* the public edit is best-effort; the reply below still lands */ }
      return interaction.reply({ content: `🎉 Correct! You won ${QUIZ_COINS} coins and ${QUIZ_XP} XP!`, ephemeral: true }).catch(() => null);
    }

    return interaction.reply({ content: "❌ Nope, that's not it!", ephemeral: true }).catch(() => null);
  }
}

module.exports = new FunService();
module.exports.JOKES = JOKES;
module.exports.QUIZ_QUESTIONS = QUIZ_QUESTIONS;
module.exports.QUIZ_COINS = QUIZ_COINS;
module.exports.QUIZ_XP = QUIZ_XP;
module.exports.QUIZ_TIMEOUT_MS = QUIZ_TIMEOUT_MS;
module.exports.FUN_GUILD_ID = FUN_GUILD_ID;
