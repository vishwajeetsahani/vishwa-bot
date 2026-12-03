/**
 * GiveawayService.js — Vishwa Bot v6.38
 * -----------------------------------------------------------------------
 * A fancy timed giveaway with a mission requirement.
 *
 * User request (3 Dec 2026): "adding a timer on giveaway — admin can
 * set the giveaway, like what to give, and when it ends" + "it depends
 * on work, like its missions — it needs to complete, then it completes
 * the things" + "make it fancy, not like a normal one" + "push it".
 * Clarified: the admin picks the NUMBER of missions (quests) required
 * when starting the giveaway.
 *
 * How it works:
 * - Admin: /giveaway start <prize> <duration> [missions] [winners]
 *   [channel]. Prize is free text ("1,000 diamonds"), duration is
 *   like "30m", "2h", "3d" (max 30 days), missions is how many quests
 *   a member must have COMPLETED to enter (default 1; 0 = anyone can
 *   enter), winners is how many winners (default 1, max 10). The post
 *   goes to #giveaway by default (found by name) or the channel the
 *   admin picks.
 * - The post is a FANCY gold embed (0xFFD700): the prize in big bold,
 *   a live countdown ("Ends <t:unix:R>" — Discord renders it and
 *   updates it itself, so the timer is always live), the missions
 *   required, the entry count, and a gold "🎁 Enter Giveaway" button.
 *   The entry count refreshes on every entry (the message is edited).
 * - Entry: a member clicks Enter. The bot counts the quests they have
 *   COMPLETED (user_quest_progress, completed = 1 — doing the work is
 *   what counts, not claiming the reward). If they have fewer than the
 *   required number, they get an ephemeral reply saying how many they
 *   have done and how many are left ("Finish 2 more quests on the
 *   quest board!"). If they qualify, they are entered (one entry per
 *   person) and get an ephemeral "You're in! 🎉".
 * - When the timer ends, the bot picks the winners at random from the
 *   entrants, edits the post into a gold "🏆 GIVEAWAY ENDED" winner
 *   embed, posts a new announcement in the channel pinging the
 *   winners, and DMs each winner (best-effort). If nobody entered, the
 *   post says so and no winner is picked.
 * - The giveaway survives a bot restart: the state (prize, end time,
 *   entrants, missions, winners) lives in the DB (giveaways +
 *   giveaway_entries tables), and resumeAll() on boot re-schedules the
 *   end timer for every active giveaway (one that already ended while
 *   the bot was down ends immediately). A deploy mid-giveaway does
 *   NOT kill it.
 * - Admin: /giveaway end <id> (end early + pick winners),
 *   /giveaway cancel <id> (cancel, no winners), /giveaway list (all
 *   active giveaways). All admin-only (enforceEconomyManager).
 * -----------------------------------------------------------------------
 */

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const container = require('../../../utils/container');
const { findChannelByName } = require('../../../utils/channelLock');

const GIVEAWAY_GOLD = 0xFFD700;
const MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MIN_DURATION_MS = 60 * 1000; // 1 minute
const MAX_WINNERS = 10;
const MAX_MISSIONS = 50;

// "30m", "2h", "3d", "1w" — or a bare number, read as minutes.
function parseDuration(text) {
  if (!text || typeof text !== 'string') return null;
  const m = text.trim().toLowerCase().match(/^(\d+)\s*([mhdw]?)$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const unit = m[2] || 'm';
  const mult = { m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000, w: 7 * 24 * 60 * 60 * 1000 }[unit];
  const ms = n * mult;
  if (ms < MIN_DURATION_MS || ms > MAX_DURATION_MS) return null;
  return ms;
}

function makeId() {
  return 'gv-' + Date.now().toString(36).slice(-4) + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0');
}

class GiveawayService {
  constructor() {
    this.timers = new Map(); // giveawayId -> timeout
  }

  db() {
    return container.resolve('db');
  }

  // How many quests this member has COMPLETED (doing the work counts,
  // claiming the reward does not matter).
  completedQuestCount(guildId, userId) {
    const db = this.db();
    if (!db || !db.userQuests || typeof db.userQuests.getUserProgress !== 'function') return 0;
    try {
      return db.userQuests.getUserProgress(guildId, userId).filter((p) => p.completed).length;
    } catch (err) {
      console.error('[Giveaway] Could not count completed quests:', err.message);
      return 0;
    }
  }

  buildGiveawayEmbed(giveaway, entryCount) {
    const endsUnix = Math.floor(giveaway.endsAt / 1000);
    const embed = new EmbedBuilder()
      .setColor(GIVEAWAY_GOLD)
      .setTitle('🎁 GIVEAWAY')
      .setDescription(`**${giveaway.prize}**\n\nReact by clicking the button below to enter!`)
      .addFields(
        { name: '🏆 Prize', value: giveaway.prize, inline: true },
        { name: '👥 Entries', value: `${entryCount}`, inline: true },
        { name: '⏰ Ends', value: `<t:${endsUnix}:R> (<t:${endsUnix}:F>)`, inline: false },
        {
          name: '🎯 To enter',
          value: giveaway.missionsRequired > 0
            ? `Complete **${giveaway.missionsRequired} quest${giveaway.missionsRequired === 1 ? '' : 's'}** first — then click Enter below!`
            : 'Just click Enter below — no quests needed!',
          inline: false,
        },
        { name: '🎉 Winners', value: `${giveaway.winnersCount}`, inline: true },
        { name: '🆔 Giveaway ID', value: `\`${giveaway.id}\``, inline: true },
      )
      .setFooter({ text: 'Vyntrix Plays • Good luck!' })
      .setTimestamp(giveaway.endsAt);
    return embed;
  }

  buildEnterRow(giveawayId, disabled = false) {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`giveaway_enter_${giveawayId}`)
        .setLabel('🎁 Enter Giveaway')
        .setStyle(ButtonStyle.Success)
        .setDisabled(disabled)
    );
  }

  buildWinnerEmbed(giveaway, winners, entryCount) {
    const embed = new EmbedBuilder()
      .setColor(GIVEAWAY_GOLD)
      .setTitle('🏆 GIVEAWAY ENDED')
      .setDescription(`**${giveaway.prize}**`)
      .addFields(
        { name: '🎉 Winner(s)', value: winners.length ? winners.map((id) => `<@${id}>`).join('\n') : 'Nobody entered.', inline: false },
        { name: '👥 Total entries', value: `${entryCount}`, inline: true },
        { name: '🆔 Giveaway ID', value: `\`${giveaway.id}\``, inline: true },
      )
      .setFooter({ text: 'Vyntrix Plays • Congratulations!' })
      .setTimestamp();
    return embed;
  }

  buildCancelledEmbed(giveaway) {
    return new EmbedBuilder()
      .setColor(0x808080)
      .setTitle('🎁 GIVEAWAY CANCELLED')
      .setDescription(`**${giveaway.prize}**\n\nThis giveaway was cancelled by an admin.`)
      .addFields({ name: '🆔 Giveaway ID', value: `\`${giveaway.id}\``, inline: true })
      .setTimestamp();
  }

  async start(client, guild, { prize, durationMs, missionsRequired, winnersCount, channel, createdBy }) {
    const db = this.db();
    const id = makeId();
    const endsAt = Date.now() + durationMs;
    const giveaway = {
      id, guildId: guild.id, channelId: channel.id, messageId: null,
      prize, endsAt, missionsRequired, winnersCount,
      status: 'active', createdBy, createdAt: Date.now(), endedAt: null, winnerIds: [],
    };
    db.giveaways.create(giveaway);
    const embed = this.buildGiveawayEmbed(giveaway, 0);
    const row = this.buildEnterRow(id);
    let sent;
    try {
      sent = await channel.send({ embeds: [embed], components: [row] });
    } catch (err) {
      db.giveaways.cancel(id);
      console.error(`[Giveaway] Failed to post giveaway ${id}:`, err.message);
      throw err;
    }
    db.giveaways.setMessageId(id, sent.id);
    giveaway.messageId = sent.id;
    this.scheduleEnd(client, guild, giveaway);
    console.log(`[Giveaway] Started ${id} in #${channel.name} — "${prize}", ends ${new Date(endsAt).toISOString()}, ${missionsRequired} quest(s) required, ${winnersCount} winner(s).`);
    return giveaway;
  }

  scheduleEnd(client, guild, giveaway) {
    this.clearTimer(giveaway.id);
    const delay = Math.max(0, giveaway.endsAt - Date.now());
    const timeout = setTimeout(() => {
      this.endGiveaway(client, guild, giveaway.id).catch((err) => console.error(`[Giveaway] End failed for ${giveaway.id}:`, err.message));
    }, delay);
    if (timeout.unref) timeout.unref();
    this.timers.set(giveaway.id, timeout);
  }

  clearTimer(giveawayId) {
    const t = this.timers.get(giveawayId);
    if (t) clearTimeout(t);
    this.timers.delete(giveawayId);
  }

  async handleEnter(interaction) {
    try {
      const giveawayId = interaction.customId.replace('giveaway_enter_', '');
      const db = this.db();
      const giveaway = db.giveaways.get(giveawayId);
      if (!giveaway || giveaway.status !== 'active') {
        await interaction.reply({ content: 'This giveaway has ended.', ephemeral: true });
        return;
      }
      if (Date.now() >= giveaway.endsAt) {
        await interaction.reply({ content: 'This giveaway has ended.', ephemeral: true });
        return;
      }
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;
      if (db.giveaways.hasEntry(giveawayId, userId)) {
        await interaction.reply({ content: '🎉 You are already entered in this giveaway!', ephemeral: true });
        return;
      }
      const done = this.completedQuestCount(guildId, userId);
      if (giveaway.missionsRequired > 0 && done < giveaway.missionsRequired) {
        const left = giveaway.missionsRequired - done;
        await interaction.reply({
          content: `🎯 You need to complete **${giveaway.missionsRequired} quest${giveaway.missionsRequired === 1 ? '' : 's'}** to enter this giveaway.\nYou have completed **${done}** so far — finish **${left} more** on the quest board, then click Enter again!`,
          ephemeral: true,
        });
        return;
      }
      db.giveaways.addEntry(giveawayId, userId);
      await interaction.reply({ content: `🎉 You're in! Good luck — the giveaway for **${giveaway.prize}** ends <t:${Math.floor(giveaway.endsAt / 1000)}:R>.`, ephemeral: true });
      console.log(`[Giveaway] ${interaction.user.tag || userId} entered ${giveawayId}.`);
      await this.refreshEmbed(interaction.client, giveaway);
    } catch (err) {
      console.error('[Giveaway] Enter failed:', err.message);
      try {
        if (!interaction.replied && !interaction.deferred) {
          await interaction.reply({ content: '⚠️ Something went wrong entering the giveaway. Try again.', ephemeral: true });
        }
      } catch { /* ignore */ }
    }
  }

  async refreshEmbed(client, giveaway) {
    try {
      const db = this.db();
      const fresh = db.giveaways.get(giveaway.id);
      if (!fresh || fresh.status !== 'active' || !fresh.messageId) return;
      const channel = await client.channels.fetch(fresh.channelId).catch(() => null);
      if (!channel) return;
      const msg = await channel.messages.fetch(fresh.messageId).catch(() => null);
      if (!msg) return;
      const count = db.giveaways.getEntries(fresh.id).length;
      await msg.edit({ embeds: [this.buildGiveawayEmbed(fresh, count)], components: [this.buildEnterRow(fresh.id)] });
    } catch (err) {
      console.error(`[Giveaway] Refresh failed for ${giveaway.id}:`, err.message);
    }
  }

  async endGiveaway(client, guild, giveawayId) {
    const db = this.db();
    const giveaway = db.giveaways.get(giveawayId);
    if (!giveaway || giveaway.status !== 'active') return null;
    this.clearTimer(giveawayId);
    const entries = db.giveaways.getEntries(giveawayId);
    const shuffled = [...entries].sort(() => Math.random() - 0.5);
    const winners = shuffled.slice(0, Math.min(giveaway.winnersCount, entries.length));
    db.giveaways.end(giveawayId, winners);
    const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
    if (channel) {
      const msg = giveaway.messageId ? await channel.messages.fetch(giveaway.messageId).catch(() => null) : null;
      if (msg) {
        await msg.edit({ embeds: [this.buildWinnerEmbed(giveaway, winners, entries.length)], components: [this.buildEnterRow(giveawayId, true)] }).catch(() => {});
      }
      if (winners.length) {
        const ping = winners.map((id) => `<@${id}>`).join(' ');
        await channel.send({
          content: `🎉 **GIVEAWAY WINNER${winners.length === 1 ? '' : 'S'}!** ${ping}\nYou won **${giveaway.prize}**! Congratulations! 🏆`,
          embeds: [this.buildWinnerEmbed(giveaway, winners, entries.length)],
        }).catch(() => {});
        for (const winnerId of winners) {
          try {
            const user = await client.users.fetch(winnerId);
            await user.send(`🎉 You won the **${giveaway.prize}** giveaway in **${guild.name}**! Congratulations! 🏆`);
          } catch { /* DMs closed — the channel announcement covers it */ }
        }
      } else {
        await channel.send({ content: `😔 The giveaway for **${giveaway.prize}** ended with no entries — no winner this time.` }).catch(() => {});
      }
    }
    console.log(`[Giveaway] Ended ${giveawayId} — ${entries.length} entries, winners: ${winners.join(', ') || 'none'}.`);
    return { giveaway, winners, entryCount: entries.length };
  }

  async cancelGiveaway(client, guild, giveawayId) {
    const db = this.db();
    const giveaway = db.giveaways.get(giveawayId);
    if (!giveaway || giveaway.status !== 'active') return null;
    this.clearTimer(giveawayId);
    db.giveaways.cancel(giveawayId);
    const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
    if (channel && giveaway.messageId) {
      const msg = await channel.messages.fetch(giveaway.messageId).catch(() => null);
      if (msg) {
        await msg.edit({ embeds: [this.buildCancelledEmbed(giveaway)], components: [this.buildEnterRow(giveawayId, true)] }).catch(() => {});
      }
    }
    console.log(`[Giveaway] Cancelled ${giveawayId}.`);
    return giveaway;
  }

  // On boot: re-schedule every active giveaway. One that already ended
  // while the bot was down ends immediately. One whose message is gone
  // gets cancelled (nothing to enter on anymore).
  async resumeAll(client) {
    const db = this.db();
    if (!db || !db.giveaways) return;
    let actives = [];
    try {
      actives = db.giveaways.listActive();
    } catch (err) {
      console.error('[Giveaway] Resume failed to list active giveaways:', err.message);
      return;
    }
    for (const giveaway of actives) {
      try {
        const guild = client.guilds.cache.get(giveaway.guildId);
        if (!guild) { db.giveaways.cancel(giveaway.id); continue; }
        const channel = await client.channels.fetch(giveaway.channelId).catch(() => null);
        const msg = channel && giveaway.messageId ? await channel.messages.fetch(giveaway.messageId).catch(() => null) : null;
        if (!msg) {
          console.warn(`[Giveaway] Giveaway ${giveaway.id} has no message anymore — cancelling.`);
          db.giveaways.cancel(giveaway.id);
          continue;
        }
        if (Date.now() >= giveaway.endsAt) {
          await this.endGiveaway(client, guild, giveaway.id);
        } else {
          this.scheduleEnd(client, guild, giveaway);
          console.log(`[Giveaway] Resumed ${giveaway.id} — ends ${new Date(giveaway.endsAt).toISOString()}.`);
        }
      } catch (err) {
        console.error(`[Giveaway] Resume failed for ${giveaway.id}:`, err.message);
      }
    }
  }

  // The channel a giveaway goes to: the admin's pick, else #giveaway
  // (found by name), else the channel the command ran in.
  async resolveChannel(guild, pickedChannel, fallbackChannel) {
    if (pickedChannel) return pickedChannel;
    const found = findChannelByName(guild, 'giveaway');
    if (found) return found;
    return fallbackChannel;
  }
}

module.exports = new GiveawayService();
module.exports.GiveawayService = GiveawayService;
module.exports.parseDuration = parseDuration;
module.exports.GIVEAWAY_GOLD = GIVEAWAY_GOLD;
module.exports.MAX_DURATION_MS = MAX_DURATION_MS;
module.exports.MIN_DURATION_MS = MIN_DURATION_MS;
module.exports.MAX_WINNERS = MAX_WINNERS;
module.exports.MAX_MISSIONS = MAX_MISSIONS;
