const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');

// Achievement catalogue — every entry is checked against REAL user data
// (coins, level/XP, daily streak, completed quests, VIP tier). Nothing is
// hardcoded per-user: on each view, newly met achievements are written to
// the existing `achievements` table so they persist and can feed the
// dashboard / announcement channel later.
const ACHIEVEMENTS = [
  { id: 'first_coins', icon: '🪙', name: 'First Coins', desc: 'Hold 100 total coins (wallet + bank).', check: s => s.totalCoins >= 100, progress: s => `${Math.min(s.totalCoins, 100)}/100 coins` },
  { id: 'coins_1k', icon: '💰', name: 'Coin Collector', desc: 'Hold 1,000 total coins.', check: s => s.totalCoins >= 1000, progress: s => `${Math.min(s.totalCoins, 1000).toLocaleString()}/1,000 coins` },
  { id: 'coins_10k', icon: '💎', name: 'Coin Hoarder', desc: 'Hold 10,000 total coins.', check: s => s.totalCoins >= 10000, progress: s => `${Math.min(s.totalCoins, 10000).toLocaleString()}/10,000 coins` },
  { id: 'coins_100k', icon: '👑', name: 'Coin Millionaire', desc: 'Hold 100,000 total coins.', check: s => s.totalCoins >= 100000, progress: s => `${Math.min(s.totalCoins, 100000).toLocaleString()}/100,000 coins` },
  { id: 'level_5', icon: '⭐', name: 'Rising Star', desc: 'Reach Level 5.', check: s => s.level >= 5, progress: s => `Level ${s.level}/5` },
  { id: 'level_10', icon: '🌟', name: 'Seasoned Member', desc: 'Reach Level 10.', check: s => s.level >= 10, progress: s => `Level ${s.level}/10` },
  { id: 'level_25', icon: '🔥', name: 'Server Legend', desc: 'Reach Level 25.', check: s => s.level >= 25, progress: s => `Level ${s.level}/25` },
  { id: 'streak_3', icon: '📅', name: '3-Day Streak', desc: 'Claim daily rewards 3 days in a row.', check: s => s.streak >= 3, progress: s => `${Math.min(s.streak, 3)}/3 days` },
  { id: 'streak_7', icon: '🗓️', name: 'Week Warrior', desc: 'Claim daily rewards 7 days in a row.', check: s => s.streak >= 7, progress: s => `${Math.min(s.streak, 7)}/7 days` },
  { id: 'streak_30', icon: '🏆', name: 'Monthly Master', desc: 'Claim daily rewards 30 days in a row.', check: s => s.streak >= 30, progress: s => `${Math.min(s.streak, 30)}/30 days` },
  { id: 'daily_10', icon: '🎁', name: 'Daily Regular', desc: 'Claim 10 daily rewards in total.', check: s => s.lifetimeDaily >= 10, progress: s => `${Math.min(s.lifetimeDaily, 10)}/10 claims` },
  { id: 'daily_50', icon: '🎉', name: 'Daily Devotee', desc: 'Claim 50 daily rewards in total.', check: s => s.lifetimeDaily >= 50, progress: s => `${Math.min(s.lifetimeDaily, 50)}/50 claims` },
  { id: 'quests_1', icon: '🗺️', name: 'First Quest', desc: 'Complete 1 quest.', check: s => s.questsCompleted >= 1, progress: s => `${Math.min(s.questsCompleted, 1)}/1 quest` },
  { id: 'quests_10', icon: '⚔️', name: 'Quest Hunter', desc: 'Complete 10 quests.', check: s => s.questsCompleted >= 10, progress: s => `${Math.min(s.questsCompleted, 10)}/10 quests` },
  { id: 'vip_member', icon: '💠', name: 'VIP Member', desc: 'Hold any VIP tier.', check: s => s.vipTier >= 1, progress: s => s.vipTier >= 1 ? 'VIP active' : 'No VIP tier' }
];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('achievements')
    .setDescription('View your unlocked and locked achievements.')
    .addUserOption(option =>
      option.setName('user')
        .setDescription('The user to view achievements for')
        .setRequired(false)
    ),

  async execute(interaction, client) {
    try {
      const targetUser = interaction.options.getUser('user') || interaction.user;
      const guildId = interaction.guild.id;
      const userId = targetUser.id;

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');
      economyService.createAccount(guildId, userId);

      const eco = db.economy.get(guildId, userId);
      const lvl = db.levels.get(guildId, userId);
      const questRow = db.sqlite.prepare(
        'SELECT COUNT(*) AS cnt FROM user_quest_progress WHERE guild_id = ? AND user_id = ? AND completed = 1'
      ).get(guildId, userId);

      const stats = {
        totalCoins: (eco ? eco.coins : 0) + (eco ? eco.bank : 0),
        level: lvl ? lvl.level : 1,
        streak: eco ? eco.current_streak : 0,
        lifetimeDaily: eco ? eco.lifetime_daily_claims : 0,
        questsCompleted: questRow ? questRow.cnt : 0,
        vipTier: eco ? eco.vip_tier : 0
      };

      // Auto-unlock anything newly earned, persisted in the achievements table.
      const unlockedIds = new Set(db.achievements.get(guildId, userId));
      const newlyUnlocked = [];
      for (const ach of ACHIEVEMENTS) {
        if (ach.check(stats) && !unlockedIds.has(ach.id)) {
          db.achievements.add(guildId, userId, ach.id);
          unlockedIds.add(ach.id);
          newlyUnlocked.push(ach);
        }
      }

      const unlocked = ACHIEVEMENTS.filter(a => unlockedIds.has(a.id));
      const locked = ACHIEVEMENTS.filter(a => !unlockedIds.has(a.id));

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('🏆 Achievements')
        .setDescription(
          `Achievements for ${targetUser} — **${unlocked.length}/${ACHIEVEMENTS.length}** unlocked.` +
          (newlyUnlocked.length > 0 ? `\n\n🎉 **Newly unlocked:** ${newlyUnlocked.map(a => `${a.icon} ${a.name}`).join(', ')}` : '')
        )
        .setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
        .addFields(
          {
            name: `✅ Unlocked (${unlocked.length})`,
            value: unlocked.length > 0
              ? unlocked.map(a => `${a.icon} **${a.name}** — ${a.desc}`).join('\n')
              : 'No achievements yet. Earn coins, level up and finish quests!',
            inline: false
          },
          {
            name: `🔒 Locked (${locked.length})`,
            value: locked.length > 0
              ? locked.map(a => `⬜ **${a.name}** — ${a.desc} (${a.progress(stats)})`).join('\n')
              : 'Everything unlocked — amazing!',
            inline: false
          }
        )
        .setFooter({ text: 'Economy System • Vishwa Bot' })
        .setTimestamp();

      await interaction.reply({ embeds: [embed], ephemeral: true });
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:achievements');
      } else {
        console.error('[Achievements Command] Error executing command:', error);
      }

      const replyContent = `❌ There was an error executing this command.${errorId ? ` Reference ID: \`${errorId}\`` : ''}`;
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: replyContent, ephemeral: true });
      } else {
        await interaction.reply({ content: replyContent, ephemeral: true });
      }
    }
  }
};
