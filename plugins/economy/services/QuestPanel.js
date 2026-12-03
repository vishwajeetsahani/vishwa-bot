const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const database = require('../../../utils/database');
const container = require('../../../utils/container');
const interactionReply = require('../../../utils/interactionReply');
const currencyService = require('../../../utils/currencyService');

class QuestPanel {
  constructor() {}

  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /**
   * Resolve the #quest channel for a guild: the admin's configured
   * quest channel (from /community setup) first, then the stored
   * questChannelId, then the channel NAMED 'quest'. Factored out of
   * sendOrUpdatePanel so the reset announcement (v6.17) resolves the
   * same channel the same way.
   * @param {string} guildId
   * @returns {Promise<import('discord.js').TextChannel|null>}
   */
  async resolveQuestChannel(guildId) {
    const db = this.getDb();
    const client = this.getClient();
    if (!client) return null;

    let settings = db.questSettings.get(guildId);
    const conf = db.configs.get(guildId);
    let channelId = (conf && conf.questChannel) || (settings ? settings.questChannelId : null);

    let guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!channelId && guild) {
      const { findChannelByName } = require('../../../utils/channelLock');
      const byName = findChannelByName(guild, 'quest');
      if (byName) {
        channelId = byName.id;
        try { db.questSettings.update(guildId, { questChannelId: channelId }); } catch (e) { /* best effort */ }
        console.log(`[QuestPanel] Quest channel auto-resolved to #${byName.name} (${channelId}) in guild ${guildId}`);
      }
    }

    if (!channelId) {
      console.warn(`[QuestPanel] No quest channel configured or found for guild ${guildId} — skipping.`);
      return null;
    }

    const channel = (guild && (guild.channels.cache.get(channelId)
      || await guild.channels.fetch(channelId).catch(() => null)))
      || client.channels.cache.get(channelId)
      || await client.channels.fetch(channelId).catch(() => null);

    if (!channel) {
      console.warn(`[QuestPanel] Configured channel ${channelId} not found in cache/fetch for guild ${guildId}`);
      return null;
    }
    return channel;
  }

  /**
   * v6.17: user-facing quest-reset announcement, posted in #quest
   * when the rotation worker rolls a REAL Daily/Weekly/Monthly reset
   * (never on the silent first seed after a fresh DB). Short, plain,
   * no pings — members learn new quests are up without opening
   * #quest-log.
   * @param {string} guildId
   * @param {string} rType 'Daily' | 'Weekly' | 'Monthly'
   */
  async sendQuestAnnouncement(guildId, rType) {
    const channel = await this.resolveQuestChannel(guildId);
    if (!channel) return;
    const period = (rType || 'Daily').toLowerCase();
    const text = `🔄 New ${period} quests are up — check the board and claim your rewards!`;
    try {
      await channel.send({ content: text });
      console.log(`[QuestPanel] Posted ${rType} reset announcement in guild ${guildId}.`);
    } catch (err) {
      console.error(`[QuestPanel] Failed to post ${rType} reset announcement in guild ${guildId}:`, err.message);
    }
  }

  /**
   * Send or edit the persistent Quest Panel message in the configured channel.
   * Self-healing: if the message is deleted, automatically recreate it.
   * @param {string} guildId
   * @param {boolean} [forceNew=false] v6.19: when true, always post a
   *   brand-new board message instead of editing the existing one
   *   (used by the 2-hour board repost).
   */
  async sendOrUpdatePanel(guildId, forceNew = false) {
    const db = this.getDb();
    const client = this.getClient();
    if (!client) return;

    let settings = db.questSettings.get(guildId);
    // v6.4: the admin's configured quest channel (from /community setup)
    // wins over the stored questChannelId, which is only a cache of the
    // last by-name fallback — otherwise changing the channel in setup
    // would be silently ignored forever (the board would keep editing in
    // place in the old channel). Then the channel NAMED 'quest'.
    const conf = db.configs.get(guildId);
    let channelId = (conf && conf.questChannel) || (settings ? settings.questChannelId : null);

    let guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!channelId && guild) {
      const { findChannelByName } = require('../../../utils/channelLock');
      const byName = findChannelByName(guild, 'quest');
      if (byName) {
        channelId = byName.id;
        try { db.questSettings.update(guildId, { questChannelId: channelId }); } catch (e) { /* best effort */ }
        console.log(`[QuestPanel] Quest channel auto-resolved to #${byName.name} (${channelId}) in guild ${guildId}`);
      }
    }

    if (!channelId) {
      console.warn(`[QuestPanel] No quest channel configured or found for guild ${guildId} — skipping panel.`);
      return;
    }

    const channel = (guild && (guild.channels.cache.get(channelId)
      || await guild.channels.fetch(channelId).catch(() => null)))
      || client.channels.cache.get(channelId)
      || await client.channels.fetch(channelId).catch(() => null);

    if (!channel) {
      console.warn(`[QuestPanel] Configured channel ${channelId} not found in cache/fetch for guild ${guildId}`);
      return;
    }

    // v6.4: board follows the configured channel. If the stored board
    // lives in a different channel, delete the stale board there and
    // post a fresh one here — otherwise the server ends up with two
    // quest boards (one stale, one live).
    if (settings && settings.questPanelMessageId && settings.questChannelId && settings.questChannelId !== channelId) {
      try {
        const oldChannel = (guild && (guild.channels.cache.get(settings.questChannelId)
          || await guild.channels.fetch(settings.questChannelId).catch(() => null)))
          || client.channels.cache.get(settings.questChannelId)
          || await client.channels.fetch(settings.questChannelId).catch(() => null);
        const oldMsg = oldChannel && oldChannel.messages
          ? await oldChannel.messages.fetch(settings.questPanelMessageId).catch(() => null) : null;
        if (oldMsg) await oldMsg.delete().catch(() => null);
      } catch (e) { /* best effort — stale board stays, new one still posts */ }
      db.questSettings.update(guildId, { questPanelMessageId: null, questChannelId: channelId });
      settings = db.questSettings.get(guildId);
    } else if (settings && channelId && settings.questChannelId !== channelId) {
      // Keep the stored channel in sync with the configured one.
      try { db.questSettings.update(guildId, { questChannelId: channelId }); } catch (e) { /* best effort */ }
      settings = db.questSettings.get(guildId);
    }

    // Fetch active quests count
    const activeQuests = db.quests.getAll(guildId).filter(q => q.enabled);
    const dailyCount = activeQuests.filter(q => q.questType === 'Daily').length;
    const weeklyCount = activeQuests.filter(q => q.questType === 'Weekly').length;
    const monthlyCount = activeQuests.filter(q => q.questType === 'Monthly').length;
    const eventCount = activeQuests.filter(q => q.questType === 'Event').length;

    // Build the persistent panel embed
    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('⚔️ Server Quest Board')
      .setThumbnail(channel.guild.iconURL({ dynamic: true }) || null)
      .setDescription(
        `Welcome to the **${channel.guild.name}** Quest Board!\n\n` +
        `Complete active server assignments to gain **${currencyService.getName(guildId)}** ${currencyService.getSymbol(guildId)} and **XP** ✨.\n` +
        `*Rule: 10,000 ${currencyService.getName(guildId)} = 1 MLBB Diamond.*\n\n` +
        `Interact with the buttons below to check your personalized active quests, view live progress bars, or claim completed rewards!`
      )
      .addFields(
        {
          name: '📊 Available Quests',
          value: `• **Daily Quests**: ${dailyCount} Active\n• **Weekly Quests**: ${weeklyCount} Active\n• **Monthly Quests**: ${monthlyCount} Active\n• **Event Quests**: ${eventCount} Active`,
          inline: true
        },
        {
          name: '⏳ Next Daily Reset',
          value: this.getNextResetTimestamp(guildId, 'Daily'),
          inline: true
        }
      )
      .setFooter({ text: 'Vyntrix Plays MLBB Quest Engine • Live Tracking' })
      .setTimestamp();

    // Create the ActionRow with buttons
    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('quest_panel_daily')
        .setLabel('Daily Quests')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📅'),
      new ButtonBuilder()
        .setCustomId('quest_panel_weekly')
        .setLabel('Weekly Quests')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📆'),
      new ButtonBuilder()
        .setCustomId('quest_panel_monthly')
        .setLabel('Monthly Quests')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🌟')
    );

    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('quest_panel_events')
        .setLabel('Event Quests')
        .setStyle(ButtonStyle.Success)
        .setEmoji('⚔️'),
      new ButtonBuilder()
        .setCustomId('quest_panel_social')
        .setLabel('Social Media Quests')
        .setStyle(ButtonStyle.Success)
        .setEmoji('⭐'),
      new ButtonBuilder()
        .setCustomId('quest_panel_refresh')
        .setLabel('Refresh')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('🔄')
    );

    let message = null;
    if (settings.questPanelMessageId) {
      // Try to fetch message
      message = await channel.messages.fetch(settings.questPanelMessageId).catch(() => null);
    }

    // v6: the stored message ID was lost when the live DB was wiped, so
    // adopt the pinned board the bot already posted (August 2026) and
    // EDIT IT IN PLACE (with the live-computed next reset) instead of
    // posting a duplicate board.
    if (!message) {
      const { adoptPinnedBoard } = require('../../../utils/panelAdopt');
      message = await adoptPinnedBoard(channel, client, 'Server Quest Board');
      if (message) {
        db.questSettings.update(guildId, { questPanelMessageId: message.id });
        console.log(`[QuestPanel] Adopted existing pinned Quest Board ${message.id} in guild ${guildId}`);
      }
    }

    // v6.17: delete any duplicate board messages in this channel (the
    // live server had a stale Aug 9 board saying "Next Daily Reset:
    // 4 months ago" under the pinned one). Keeps the board resolved
    // above; only bot-authored messages with the exact board title
    // are ever deleted — never user messages.
    try {
      const { deleteDuplicateBoards } = require('../../../utils/panelAdopt');
      const cleanup = await deleteDuplicateBoards(channel, client, '⚔️ Server Quest Board', message ? message.id : null);
      if (!message && cleanup.kept) {
        message = cleanup.kept;
        db.questSettings.update(guildId, { questPanelMessageId: message.id });
      }
    } catch (e) {
      console.warn(`[QuestPanel] Duplicate-board cleanup failed for guild ${guildId}:`, e.message);
    }

    try {
      if (message && !forceNew) {
        // Edit existing panel message
        await message.edit({ embeds: [embed], components: [row1, row2] });
      } else {
        // Create new panel message (or forced fresh repost)
        message = await channel.send({ embeds: [embed], components: [row1, row2] });
        db.questSettings.update(guildId, { questPanelMessageId: message.id });
      }
    } catch (err) {
      console.error('[QuestPanel] Error sending/editing panel message:', err);
    }
  }

  /**
   * v6.19: repost the Quest Board FRESH — post a brand-new board
   * message (forceNew), pin it, then delete the previous board
   * message(s) via deleteDuplicateBoards. Post-first ordering is
   * deliberate: if the send fails, the old board stays in place and
   * the repost simply retries on the next sweep. Returns the new
   * message, or null when it could not post.
   * @param {string} guildId
   * @returns {Promise<import('discord.js').Message|null>}
   */
  async repostBoard(guildId) {
    const db = this.getDb();
    const client = this.getClient();
    if (!client) return null;

    const settingsBefore = db.questSettings.get(guildId);
    const beforeId = settingsBefore ? settingsBefore.questPanelMessageId : null;
    await this.sendOrUpdatePanel(guildId, true);
    const settingsAfter = db.questSettings.get(guildId);
    const newId = settingsAfter ? settingsAfter.questPanelMessageId : null;
    if (!newId || newId === beforeId) {
      console.warn(`[QuestPanel] Board repost did not produce a new message in guild ${guildId} — keeping the old board.`);
      return null;
    }

    const channel = await this.resolveQuestChannel(guildId);
    if (!channel) return null;
    const newMsg = await channel.messages.fetch(newId).catch(() => null);
    if (!newMsg) return null;
    // v6.39: no pinning (see EconomyPanel — the user asked the bot to
    // stop pinning messages, 3 Dec 2026).

    try {
      const { deleteDuplicateBoards } = require('../../../utils/panelAdopt');
      await deleteDuplicateBoards(channel, client, '⚔️ Server Quest Board', newMsg.id);
    } catch (e) {
      console.warn(`[QuestPanel] Post-repost duplicate cleanup failed for guild ${guildId}:`, e.message);
    }
    console.log(`[QuestPanel] Reposted fresh board ${newMsg.id} in guild ${guildId}.`);
    return newMsg;
  }

  /**
   * Helper to build a clean text-based progress bar.
   */
  buildProgressBar(current, target, length = 10) {
    if (target <= 0) target = 1;
    const ratio = Math.min(Math.max(current / target, 0), 1);
    const filled = Math.round(ratio * length);
    const empty = length - filled;
    const fillChar = '█';
    const emptyChar = '░';
    const percent = Math.round(ratio * 100);
    return `[\`${fillChar.repeat(filled)}${emptyChar.repeat(empty)}\`] ${percent}% (${current}/${target})`;
  }

  /**
   * Helper to fetch next reset timestamp text using Discord's relative formatting.
   *
   * BUG FIX (v5): the board used to show a stale stored `next_reset` — e.g.
   * "4 months ago" — whenever the rotation row was old (bot was down, or the
   * rotation worker had not run since the row was written). The stored value
   * is only rewritten when a rotation actually happens, so a stale row made
   * the pinned board lie for months. Now: if there is no rotation row, or
   * its nextReset is already in the past, compute the next reset live from
   * the rotation calendar instead of displaying the stale date. The panel
   * therefore always shows the real next reset, even before the worker heals
   * the stored row (checkAndRotateQuests does that on its next sweep).
   */
  getNextResetTimestamp(guildId, type) {
    const db = this.getDb();
    const rotation = db.questRotations.get(guildId, type);
    let nextReset = rotation && rotation.nextReset ? new Date(rotation.nextReset) : null;

    if (!nextReset || Number.isNaN(nextReset.getTime()) || nextReset.getTime() <= Date.now()) {
      try {
        const settings = db.questSettings.get(guildId);
        const resetHour = settings && Number.isFinite(settings.resetHour) ? settings.resetHour : 0;
        const QuestGenerator = require('./QuestGenerator'); // singleton instance
        const period = QuestGenerator.getRotationPeriod(type, resetHour);
        nextReset = new Date(period.nextReset);
      } catch (e) {
        return 'Unknown';
      }
    }

    if (!nextReset || Number.isNaN(nextReset.getTime())) return 'Unknown';
    const ts = Math.floor(nextReset.getTime() / 1000);
    return `<t:${ts}:R>`;
  }

  /**
   * Handle button clicks on the persistent panel message.
   */
  async handleInteraction(interaction) {
    if (!interaction.isButton()) return;
    const { customId, guildId, user } = interaction;
    if (!customId.startsWith('quest_panel_')) return;

    await interaction.deferReply({ ephemeral: true });

    const questService = container.resolve('questService');
    const questGenerator = container.resolve('questGenerator');

    // Auto check/rotate quests before showing progress
    try {
      await questGenerator.checkAndRotateQuests(guildId);
    } catch (e) {
      console.error('[QuestPanel] Error checking/rotating quests during interaction:', e);
    }

    const typeMapping = {
      quest_panel_daily: 'Daily',
      quest_panel_weekly: 'Weekly',
      quest_panel_monthly: 'Monthly',
      quest_panel_events: 'Event',
      quest_panel_social: 'Social',
      quest_panel_refresh: 'All'
    };

    const targetType = typeMapping[customId];
    if (!targetType) {
      return interactionReply.editReply(interaction, { content: '❌ Invalid interaction type.' });
    }

    if (targetType === 'Social') {
      const db = this.getDb();
      const socialQuests = db.socialQuests.get(guildId);
      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle(`⭐ Social Media Quests — ${interaction.guild.name}`)
        .setThumbnail(user.displayAvatarURL({ dynamic: true }))
        .setDescription(`Complete social media interactions and submit screenshot proof to earn ${currencyService.getName(guildId)}!`)
        .setTimestamp();

      const actionRows = [];
      const enabledQuests = socialQuests.filter(q => q.enabled);
      
      if (enabledQuests.length === 0) {
        embed.addFields({ name: 'No Quests Available', value: 'There are currently no active Social Media quests.' });
        return interactionReply.editReply(interaction, { embeds: [embed] });
      }

      for (const q of enabledQuests) {
        const sub = db.socialSubmissions.getUserSubmission(guildId, user.id, q.questType);
        let statusBadge = '🟢 Not Started';
        if (sub) {
          if (sub.status === 'approved') statusBadge = '✅ Completed';
          else if (sub.status === 'pending') statusBadge = '⏳ Pending Review';
          else if (sub.status === 'rejected') statusBadge = '❌ Rejected (Resubmission Allowed)';
        }

        embed.addFields({
          name: `${q.questType === 'youtube' ? '📺' : '📷'} ${q.title}`,
          value: `${q.description || 'No description'}\n**Status:** ${statusBadge}\n**Reward:** **${currencyService.format(guildId, q.rewardCoins)}**\n`,
          inline: false
        });

        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setLabel(`Open ${q.questType === 'youtube' ? 'YouTube' : 'Instagram'}`)
            .setStyle(ButtonStyle.Link)
            .setURL(q.targetUrl || (q.questType === 'youtube' ? 'https://youtube.com' : 'https://instagram.com')),
          new ButtonBuilder()
            .setCustomId(`quest_submit_social_${q.questType}`)
            .setLabel('Submit Proof')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('📤')
            .setDisabled(sub?.status === 'approved' || sub?.status === 'pending')
        );
        actionRows.push(row);
      }

      return interactionReply.editReply(interaction, { embeds: [embed], components: actionRows });
    }

    const userQuests = questService.getUserQuests(guildId, user.id);
    let filteredQuests = userQuests;
    if (targetType !== 'All') {
      filteredQuests = userQuests.filter(q => q.questType === targetType);
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle(`📋 Your ${targetType} Quests — ${interaction.guild.name}`)
      .setThumbnail(user.displayAvatarURL({ dynamic: true }))
      .setTimestamp();

    if (targetType !== 'All' && targetType !== 'Event') {
      embed.setDescription(`Here is your quest progress for this cycle. Next reset is ${this.getNextResetTimestamp(guildId, targetType)}.`);
    } else {
      embed.setDescription('Here is your personal quest list and progress updates:');
    }

    if (filteredQuests.length === 0) {
      embed.addFields({ name: 'No Quests Available', value: `There are currently no active ${targetType} quests.` });
      return interactionReply.editReply(interaction, { embeds: [embed] });
    }

    const claimActionRows = [];
    let claimButtons = [];

    filteredQuests.slice(0, 10).forEach((q) => {
      const p = q.userProgress;
      let statusBadge = '🟢 In Progress';
      if (p.claimed) {
        statusBadge = '🎁 Claimed';
      } else if (p.completed) {
        statusBadge = '✨ Completed (Ready to Claim)';
      }

      const progressBar = this.buildProgressBar(p.currentProgress, q.targetValue);
      const rewardText = Array.isArray(q.rewards) && q.rewards.length > 0
        ? q.rewards.map(r => `${r.rewardType || r.type}: **${r.rewardValue || r.value}**`).join(', ')
        : 'None';

      embed.addFields({
        name: `${q.icon || '🗺️'} ${q.name} \`[${q.questType}]\``,
        value: `${q.description || 'No description'}\n**Status:** ${statusBadge}\n**Progress:** ${progressBar}\n**Rewards:** ${rewardText}\n`,
        inline: false
      });

      // Add a Claim Button if completed and not claimed
      if (p.completed && !p.claimed) {
        const claimBtn = new ButtonBuilder()
          .setCustomId(`quest_claim_btn_${q.id}`)
          .setLabel(`Claim: ${q.name.slice(0, 30)}`)
          .setStyle(ButtonStyle.Success)
          .setEmoji('🎁');
        claimButtons.push(claimBtn);

        if (claimButtons.length === 5) {
          claimActionRows.push(new ActionRowBuilder().addComponents(claimButtons));
          claimButtons = [];
        }
      }
    });

    if (claimButtons.length > 0) {
      claimActionRows.push(new ActionRowBuilder().addComponents(claimButtons));
    }

    return interactionReply.editReply(interaction, { embeds: [embed], components: claimActionRows });
  }

  /**
   * Handle the specific claim button interaction in the ephemeral list.
   */
  async handleClaimInteraction(interaction) {
    if (!interaction.isButton()) return;
    const { customId, guildId, user } = interaction;
    if (!customId.startsWith('quest_claim_btn_')) return;

    await interaction.deferReply({ ephemeral: true });

    const questId = customId.replace('quest_claim_btn_', '');
    const questService = container.resolve('questService');

    try {
      const result = await questService.claimQuest(guildId, user.id, questId);
      const quest = result.quest;

      const rewardText = Array.isArray(quest.rewards) && quest.rewards.length > 0
        ? quest.rewards.map(r => {
            const type = (r.rewardType || r.type || '').toLowerCase();
            const val = r.rewardValue || r.value;
            if (type === 'coins' || type === 'currency') {
              return `${currencyService.format(guildId, val)}`;
            }
            return `${type}: **${val}**`;
          }).join(', ')
        : 'Rewards';

      const successEmbed = new EmbedBuilder()
        .setColor(0x2ECC71)
        .setTitle('🎉 Quest Reward Claimed!')
        .setDescription(`Successfully claimed rewards for **${quest.name}**!\n\n**Rewards Received:** ${rewardText}`)
        .setTimestamp();

      // Log the Claim Event to Quest Log Channel
      await this.sendLogEmbed(guildId, 'Reward Claimed', {
        user: user,
        quest: quest,
        rewards: rewardText
      });

      // Update the main Quest Panel message
      await this.sendOrUpdatePanel(guildId);

      return interactionReply.editReply(interaction, { embeds: [successEmbed] });
    } catch (err) {
      return interactionReply.editReply(interaction, { content: `❌ Failed to claim quest: ${err.message}` });
    }
  }

  /**
   * Post standard log embeds to the configured Quest Log Channel.
   */
  async sendLogEmbed(guildId, eventName, data = {}) {
    const db = this.getDb();
    const client = this.getClient();
    if (!client) return;

    // Quest-log channel: configured ID first, otherwise the channel
    // named 'quest-log' in the guild. If neither exists, skip silently
    // (no crash, no log spam) — the quest still completes normally.
    const settings = db.questSettings.get(guildId);
    let channelId = settings ? settings.questLogChannelId : null;
    if (!channelId) {
      const guild = client.guilds.cache.get(guildId)
        || await client.guilds.fetch(guildId).catch(() => null);
      if (!guild) return;
      const { findChannelByName } = require('../../../utils/channelLock');
      const byName = findChannelByName(guild, 'quest-log');
      if (!byName) return;
      channelId = byName.id;
    }

    const channel = client.channels.cache.get(channelId) ||
      await client.channels.fetch(channelId).catch(() => null) ||
      await (async () => {
        // Fallback: the guild's own channel cache (covers clients whose
        // global channel cache does not hold this channel yet).
        try {
          const guild = client.guilds.cache.get(guildId)
            || await client.guilds.fetch(guildId).catch(() => null);
          if (!guild) return null;
          return guild.channels.cache.get(channelId)
            || await guild.channels.fetch(channelId).catch(() => null);
        } catch (e) {
          return null;
        }
      })();

    if (!channel) return;

    // Permission check — log and skip, never crash.
    try {
      const guild = channel.guild || client.guilds.cache.get(guildId);
      const botMember = guild && guild.members ? guild.members.me : null;
      if (botMember && channel.permissionsFor) {
        const perms = channel.permissionsFor(botMember);
        if (perms && (!perms.has('SendMessages') || !perms.has('EmbedLinks'))) {
          console.warn(`[QuestPanel] Missing SendMessages/EmbedLinks in #${channel.name} (guild ${guildId}) — skipping quest log.`);
          return;
        }
      }
    } catch (e) {
      // fall through and try anyway
    }

    const embed = new EmbedBuilder().setTimestamp();

    if (eventName === 'Quest Completed') {
      const rewardText = Array.isArray(data.quest.rewards)
        ? data.quest.rewards.map(r => `• ${r.rewardType || r.type}: **${r.rewardValue || r.value}**`).join('\n')
        : 'None';

      embed.setColor(0xF1C40F)
        .setTitle('✨ Quest Completed!')
        .setDescription(`**${data.user.username}** has completed a quest!`)
        .addFields(
          { name: '👤 User', value: `${data.user.toString()}`, inline: true },
          { name: '🗺️ Quest', value: `${data.quest.icon || '🗺️'} **${data.quest.name}**`, inline: true },
          { name: '🔄 Tier', value: `\`${data.quest.questType}\``, inline: true },
          { name: '🎁 Pending Rewards', value: rewardText, inline: false }
        );
    } else if (eventName === 'Reward Claimed') {
      embed.setColor(0x2ECC71)
        .setTitle('🎁 Quest Reward Claimed')
        .setDescription(`**${data.user.username}** has claimed their rewards!`)
        .addFields(
          { name: '👤 User', value: `${data.user.toString()}`, inline: true },
          { name: '🗺️ Quest', value: `${data.quest.icon || '🗺️'} **${data.quest.name}**`, inline: true },
          { name: `${currencyService.getSymbol(guildId)} Claimed Rewards`, value: data.rewards, inline: false }
        );
    } else if (eventName.endsWith('Reset')) {
      embed.setColor(0x9B59B6)
        .setTitle(`🔄 ${eventName}`)
        .setDescription(`Quest rotation complete. New random quests generated successfully!`)
        .addFields(
          { name: '📅 Period', value: `\`${eventName.replace(' Reset', '')}\``, inline: true },
          { name: '📊 Quests Rolled', value: `${data.questCount} Quests`, inline: true }
        );
    } else if (eventName === 'Manual Quest Approved') {
      embed.setColor(0x3498DB)
        .setTitle('✅ Manual Quest Approved')
        .setDescription(`Admin has approved quest progress verification.`)
        .addFields(
          { name: '👤 User', value: `${data.user.toString()}`, inline: true },
          { name: '🗺️ Quest', value: `${data.quest.icon || '🗺️'} **${data.quest.name}**`, inline: true },
          { name: '🛡️ Approver', value: data.approver || 'Administrator', inline: true }
        );
      if (data.reason) embed.addFields({ name: '💬 Reason', value: data.reason });
    } else if (eventName === 'Manual Quest Rejected') {
      embed.setColor(0xE74C3C)
        .setTitle('❌ Manual Quest Rejected')
        .setDescription(`Admin has rejected quest progress verification.`)
        .addFields(
          { name: '👤 User', value: `${data.user.toString()}`, inline: true },
          { name: '🗺️ Quest', value: `${data.quest.icon || '🗺️'} **${data.quest.name}**`, inline: true },
          { name: '🛡️ Rejecter', value: data.rejecter || 'Administrator', inline: true }
        );
      if (data.reason) embed.addFields({ name: '💬 Reason', value: data.reason });
    } else if (eventName === 'Submission Created') {
      const ts = data.timestamp || Math.floor(Date.now() / 1000);
      const timeFormatted = `<t:${ts}:F>`;
      const rewardFormatted = currencyService.format(guildId, data.rewardCoins || 0);
      embed.setColor(0x3498DB)
        .setTitle('📤 Submission Created')
        .addFields(
          { name: '👤 User', value: data.user ? data.user.toString() : 'Unknown User', inline: true },
          { name: '🛡️ Moderator', value: 'None', inline: true },
          { name: '🗺️ Quest', value: data.questTitle || 'Unknown Quest', inline: true },
          { name: `${currencyService.getSymbol(guildId)} Reward`, value: rewardFormatted, inline: true },
          { name: '📅 Timestamp', value: timeFormatted, inline: true }
        );
    } else if (eventName === 'Submission Approved') {
      const ts = data.timestamp || Math.floor(Date.now() / 1000);
      const timeFormatted = `<t:${ts}:F>`;
      const rewardFormatted = currencyService.format(guildId, data.rewardCoins || 0);
      let modMention = 'None';
      if (data.moderator) {
        if (typeof data.moderator === 'object' && typeof data.moderator.toString === 'function') {
          modMention = data.moderator.toString();
        } else if (typeof data.moderator === 'string') {
          if (/^\d+$/.test(data.moderator)) {
            modMention = `<@${data.moderator}>`;
          } else {
            modMention = data.moderator;
          }
        }
      }
      embed.setColor(0x2ECC71)
        .setTitle('✅ Submission Approved')
        .addFields(
          { name: '👤 User', value: data.user ? data.user.toString() : 'Unknown User', inline: true },
          { name: '🛡️ Moderator', value: modMention, inline: true },
          { name: '🗺️ Quest', value: data.questTitle || 'Unknown Quest', inline: true },
          { name: `${currencyService.getSymbol(guildId)} Reward`, value: rewardFormatted, inline: true },
          { name: '📅 Timestamp', value: timeFormatted, inline: true }
        );
    } else if (eventName === 'Submission Rejected') {
      const ts = data.timestamp || Math.floor(Date.now() / 1000);
      const timeFormatted = `<t:${ts}:F>`;
      const rewardFormatted = currencyService.format(guildId, data.rewardCoins || 0);
      let modMention = 'None';
      if (data.moderator) {
        if (typeof data.moderator === 'object' && typeof data.moderator.toString === 'function') {
          modMention = data.moderator.toString();
        } else if (typeof data.moderator === 'string') {
          if (/^\d+$/.test(data.moderator)) {
            modMention = `<@${data.moderator}>`;
          } else {
            modMention = data.moderator;
          }
        }
      }
      embed.setColor(0xE74C3C)
        .setTitle('❌ Submission Rejected')
        .addFields(
          { name: '👤 User', value: data.user ? data.user.toString() : 'Unknown User', inline: true },
          { name: '🛡️ Moderator', value: modMention, inline: true },
          { name: '🗺️ Quest', value: data.questTitle || 'Unknown Quest', inline: true },
          { name: `${currencyService.getSymbol(guildId)} Reward`, value: rewardFormatted, inline: true },
          { name: '📅 Timestamp', value: timeFormatted, inline: true }
        );
      if (data.reason) embed.addFields({ name: '💬 Reason', value: data.reason });
    } else if (eventName === 'Reward Granted') {
      const ts = data.timestamp || Math.floor(Date.now() / 1000);
      const timeFormatted = `<t:${ts}:F>`;
      const rewardFormatted = currencyService.format(guildId, data.rewardCoins || 0);
      let modMention = 'None';
      if (data.moderator) {
        if (typeof data.moderator === 'object' && typeof data.moderator.toString === 'function') {
          modMention = data.moderator.toString();
        } else if (typeof data.moderator === 'string') {
          if (/^\d+$/.test(data.moderator)) {
            modMention = `<@${data.moderator}>`;
          } else {
            modMention = data.moderator;
          }
        }
      }
      embed.setColor(0xF1C40F)
        .setTitle('💰 Reward Granted')
        .addFields(
          { name: '👤 User', value: data.user ? data.user.toString() : 'Unknown User', inline: true },
          { name: '🛡️ Moderator', value: modMention, inline: true },
          { name: '🗺️ Quest', value: data.questTitle || 'Unknown Quest', inline: true },
          { name: `${currencyService.getSymbol(guildId)} Reward`, value: rewardFormatted, inline: true },
          { name: '📅 Timestamp', value: timeFormatted, inline: true }
        );
    } else if (eventName === 'Test Log') {
      embed.setColor(0x34495E)
        .setTitle('🧪 Quest Log Test Alert')
        .setDescription('This is a test notification dispatched from the admin dashboard configurations panel. Logs are fully configured!');
    }

    await channel.send({ embeds: [embed] }).catch(err => console.error('[QuestPanel] Failed to send log embed:', err));
  }

  /**
   * Handle the "Submit Proof" button click to initiate the DM flow.
   */
  async handleSocialSubmitClick(interaction) {
    const { customId, guildId, user } = interaction;
    const type = customId.replace('quest_submit_social_', ''); // 'youtube' or 'instagram'

    await interaction.deferReply({ ephemeral: true });

    const db = this.getDb();
    
    // Validate if the user has already completed/submitted this quest
    const sub = db.socialSubmissions.getUserSubmission(guildId, user.id, type);
    if (sub) {
      if (sub.status === 'approved') {
        return interactionReply.editReply(interaction, { content: '❌ You have already completed this quest and received your reward.' });
      }
      if (sub.status === 'pending') {
        return interactionReply.editReply(interaction, { content: '❌ You already have a pending submission for this quest. Please wait for the moderators to review it.' });
      }
    }

    // Fetch quest configurations
    const socialQuests = db.socialQuests.get(guildId);
    const quest = socialQuests.find(q => q.questType === type);
    if (!quest || !quest.enabled) {
      return interactionReply.editReply(interaction, { content: '❌ This quest is not active or enabled at the moment.' });
    }

    // Construct the instruction DM
    let instructionText = '';
    if (type === 'youtube') {
      instructionText = 'Please upload a screenshot clearly showing that you have subscribed to our official YouTube channel.';
    } else if (type === 'instagram') {
      instructionText = 'Please upload a screenshot clearly showing that you have followed our official Instagram page.';
    } else {
      instructionText = `Please upload a screenshot clearly showing that you have completed the ${quest.title} quest.`;
    }

    const icon = type === 'youtube' ? '📺' : (type === 'instagram' ? '📷' : '⭐');
    const titleLabel = `${icon} ${quest.title || (type.charAt(0).toUpperCase() + type.slice(1) + ' Quest')}`;

    const dmMessage = 
      `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `**${titleLabel}**\n\n` +
      `${instructionText}\n\n` +
      `**Accepted formats:**\n` +
      `• PNG\n` +
      `• JPG\n` +
      `• JPEG\n` +
      `• WEBP\n\n` +
      `*Simply upload the image in this DM.*\n\n` +
      `No usernames.\n` +
      `No image links.\n` +
      `No external websites.\n\n` +
      `━━━━━━━━━━━━━━━━━━━━━━`;

    try {
      await user.send(dmMessage);

      // Save active session
      db.pendingDmSessions.set(user.id, guildId, type);

      return interactionReply.editReply(interaction, {
        content: '✅ I\'ve sent you a Direct Message. Please upload your proof screenshot there!'
      });
    } catch (err) {
      console.error('[QuestPanel] Failed to send DM to user:', err);

      // If DM fails
      return interactionReply.editReply(interaction, {
        content: '❌ I couldn\'t send you a DM.\n\nPlease enable Direct Messages from this server and try again.'
      });
    }
  }
}

module.exports = new QuestPanel();
