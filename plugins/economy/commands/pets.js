const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const container = require('../../../utils/container');
const db = require('../../../utils/database');
const currencyService = require('../../../utils/currencyService');

// v1 pets: one pet per user, bought with coins. Feeding costs coins, playing
// is free (30 min cooldown) and grants a little XP. No passive decay yet —
// hunger/happiness only change when you feed/play, so a pet never dies.
const PET_TYPES = {
  cat: { emoji: '🐱', name: 'Cat', cost: 500 },
  dog: { emoji: '🐶', name: 'Dog', cost: 500 },
  fox: { emoji: '🦊', name: 'Fox', cost: 1500 },
  penguin: { emoji: '🐧', name: 'Penguin', cost: 1000 },
  dragon: { emoji: '🐉', name: 'Dragon', cost: 5000 }
};
const FEED_COST = 25;
const PLAY_COOLDOWN_MS = 30 * 60 * 1000;
const PLAY_XP = 10;

function petEmbed(guildId, user, pet) {
  const type = PET_TYPES[pet.pet_type] || { emoji: '🐾', name: pet.pet_type };
  const bar = (v) => '█'.repeat(Math.round(v / 10)) + '░'.repeat(10 - Math.round(v / 10));
  return new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle(`${type.emoji} ${pet.pet_name} the ${type.name}`)
    .setDescription(`Your companion, ${user}`)
    .addFields(
      { name: '😊 Happiness', value: `\`${bar(pet.happiness)}\` ${pet.happiness}/100`, inline: false },
      { name: '🍖 Hunger', value: `\`${bar(pet.hunger)}\` ${pet.hunger}/100`, inline: false },
      { name: '📅 Adopted', value: `${new Date(pet.adopted_at).toLocaleDateString()}`, inline: true },
      { name: '🕒 Last Fed', value: pet.last_fed_at ? `${new Date(pet.last_fed_at).toLocaleString()}` : 'Never', inline: true },
      { name: '🎾 Last Played', value: pet.last_played_at ? `${new Date(pet.last_played_at).toLocaleString()}` : 'Never', inline: true }
    )
    .setFooter({ text: 'Feed with /pets feed • Play with /pets play • Economy System • Vishwa Bot' })
    .setTimestamp();
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('pets')
    .setDescription('Adopt and care for a pet with your coins.')
    .addSubcommand(sub =>
      sub.setName('adopt')
        .setDescription('Adopt a pet.')
        .addStringOption(opt =>
          opt.setName('type')
            .setDescription('Pet type')
            .setRequired(true)
            .addChoices(
              { name: '🐱 Cat — 500 coins', value: 'cat' },
              { name: '🐶 Dog — 500 coins', value: 'dog' },
              { name: '🦊 Fox — 1,500 coins', value: 'fox' },
              { name: '🐧 Penguin — 1,000 coins', value: 'penguin' },
              { name: '🐉 Dragon — 5,000 coins', value: 'dragon' }
            )
        )
        .addStringOption(opt =>
          opt.setName('name')
            .setDescription('Name your pet')
            .setMaxLength(20)
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('status')
        .setDescription('Check on your pet.')
    )
    .addSubcommand(sub =>
      sub.setName('feed')
        .setDescription(`Feed your pet (+25 hunger, costs ${FEED_COST} coins).`)
    )
    .addSubcommand(sub =>
      sub.setName('play')
        .setDescription(`Play with your pet (+15 happiness, +${PLAY_XP} XP, 30 min cooldown).`)
    ),

  async execute(interaction, client) {
    try {
      const subcommand = interaction.options.getSubcommand();
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;

      if (!container.has('economy')) {
        throw new Error('Economy service is not registered in the container.');
      }
      const economyService = container.resolve('economy');
      economyService.createAccount(guildId, userId);

      const getPet = () => db.sqlite.prepare(
        'SELECT * FROM user_pets WHERE guild_id = ? AND user_id = ?'
      ).get(guildId, userId);

      if (subcommand === 'adopt') {
        const existing = getPet();
        if (existing) {
          return interaction.reply({ content: `❌ You already have a pet — **${existing.pet_name}** the ${existing.pet_type}. One pet per user for now.`, ephemeral: true });
        }
        const type = interaction.options.getString('type');
        const petType = PET_TYPES[type];
        const name = interaction.options.getString('name') || petType.name;
        const wallet = economyService.getBalance(guildId, userId);
        if (wallet < petType.cost) {
          return interaction.reply({ content: `❌ A ${petType.name} costs ${currencyService.format(guildId, petType.cost)} — you have ${currencyService.format(guildId, wallet)}.`, ephemeral: true });
        }

        db.sqlite.transaction(() => {
          economyService.removeCoins(guildId, userId, petType.cost, 'PET', `Adopted a ${petType.name} named ${name}`);
          db.sqlite.prepare(`
            INSERT INTO user_pets (guild_id, user_id, pet_type, pet_name, happiness, hunger, adopted_at)
            VALUES (?, ?, ?, ?, 70, 80, ?)
          `).run(guildId, userId, type, name, new Date().toISOString());
        })();

        const pet = getPet();
        return interaction.reply({ embeds: [petEmbed(guildId, interaction.user, pet).setDescription(`🎉 You adopted **${name}** the ${petType.name} for ${currencyService.format(guildId, petType.cost)}!`)], ephemeral: true });
      }

      const pet = getPet();
      if (!pet) {
        const list = Object.entries(PET_TYPES).map(([k, v]) => `${v.emoji} **${v.name}** — ${currencyService.format(guildId, v.cost)}`).join('\n');
        return interaction.reply({ content: `🐾 You don't have a pet yet! Adopt one with \`/pets adopt\`:\n${list}`, ephemeral: true });
      }

      if (subcommand === 'status') {
        return interaction.reply({ embeds: [petEmbed(guildId, interaction.user, pet)], ephemeral: true });
      }

      if (subcommand === 'feed') {
        if (pet.hunger >= 100) {
          return interaction.reply({ content: `🍖 **${pet.pet_name}** is already full (100/100 hunger)!`, ephemeral: true });
        }
        const wallet = economyService.getBalance(guildId, userId);
        if (wallet < FEED_COST) {
          return interaction.reply({ content: `❌ Feeding costs ${currencyService.format(guildId, FEED_COST)} — you have ${currencyService.format(guildId, wallet)}.`, ephemeral: true });
        }
        const newHunger = Math.min(100, pet.hunger + 25);
        const newHappiness = Math.min(100, pet.happiness + 5);
        db.sqlite.transaction(() => {
          economyService.removeCoins(guildId, userId, FEED_COST, 'PET', `Fed ${pet.pet_name}`);
          db.sqlite.prepare(
            'UPDATE user_pets SET hunger = ?, happiness = ?, last_fed_at = ? WHERE guild_id = ? AND user_id = ?'
          ).run(newHunger, newHappiness, new Date().toISOString(), guildId, userId);
        })();
        const updated = getPet();
        return interaction.reply({ embeds: [petEmbed(guildId, interaction.user, updated).setDescription(`🍖 You fed **${pet.pet_name}**! Hunger is now ${newHunger}/100.`)], ephemeral: true });
      }

      if (subcommand === 'play') {
        if (pet.last_played_at) {
          const elapsed = Date.now() - new Date(pet.last_played_at).getTime();
          if (elapsed < PLAY_COOLDOWN_MS) {
            const remainingMin = Math.ceil((PLAY_COOLDOWN_MS - elapsed) / 60000);
            return interaction.reply({ content: `⏳ **${pet.pet_name}** is tired. Play again in **${remainingMin} minute(s)**.`, ephemeral: true });
          }
        }
        if (pet.hunger <= 0) {
          return interaction.reply({ content: `🍖 **${pet.pet_name}** is too hungry to play! Feed them first with \`/pets feed\`.`, ephemeral: true });
        }
        const newHappiness = Math.min(100, pet.happiness + 15);
        const newHunger = Math.max(0, pet.hunger - 5);
        db.sqlite.prepare(
          'UPDATE user_pets SET happiness = ?, hunger = ?, last_played_at = ? WHERE guild_id = ? AND user_id = ?'
        ).run(newHappiness, newHunger, new Date().toISOString(), guildId, userId);
        economyService.awardXp(guildId, userId, PLAY_XP, 'PET_PLAY');
        const updated = getPet();
        return interaction.reply({ embeds: [petEmbed(guildId, interaction.user, updated).setDescription(`🎾 You played with **${pet.pet_name}**! Happiness +15 (now ${newHappiness}/100), +${PLAY_XP} XP.`)], ephemeral: true });
      }
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, 'command:pets');
      } else {
        console.error('[Pets Command] Error executing command:', error);
      }

      const replyContent = `❌ ${error.message || 'There was an error executing this command.'}${errorId ? ` Reference ID: \`${errorId}\`` : ''}`;
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: replyContent, ephemeral: true });
      } else {
        await interaction.reply({ content: replyContent, ephemeral: true });
      }
    }
  }
};
