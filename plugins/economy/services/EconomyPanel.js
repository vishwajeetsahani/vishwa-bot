const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const database = require('../../../utils/database');
const container = require('../../../utils/container');
const eventBus = require('../../../utils/eventBus');
const interactionReply = require('../../../utils/interactionReply');
const currencyService = require('../../../utils/currencyService');

function makeProgressBar(value, max, length = 10) {
  const percent = Math.min(1, Math.max(0, value / max));
  const filledLength = Math.round(percent * length);
  const emptyLength = length - filledLength;
  return '█'.repeat(filledLength) + '░'.repeat(emptyLength);
}

class EconomyPanel {
  constructor() {}

  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  /**
   * @param {string} guildId
   * @param {string|null} [targetChannelId=null]
   * @param {boolean} [forceNew=false] v6.19: when true, always post a
   *   brand-new board message instead of editing the existing one
   *   (used by the 2-hour board repost).
   */
  async sendOrUpdatePanel(guildId, targetChannelId = null, forceNew = false) {
    const db = this.getDb();
    const client = this.getClient();
    if (!client) return;

    let panelRecord = db.persistentPanels.get(guildId, 'economy');
    let channelId = targetChannelId || (panelRecord ? panelRecord.channelId : null);

    if (!channelId) {
      // Fallback: try checking if a channel is configured in economySettings
      const ecoSettings = db.economySettings.get(guildId);
      if (ecoSettings && ecoSettings.purchaseLogChannelId) {
        channelId = ecoSettings.purchaseLogChannelId; // default fallback if none specified
      }
    }

    // v6.17: fall back to the channel NAMED 'daily' (normalised, so a
    // stylised name matches). Before this the board had NO by-name
    // fallback at all — after a DB wipe the stored panel record was
    // gone and the board silently never refreshed (live: last edited
    // Jul 24 2026). The guild is needed for the name lookup.
    let guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!channelId && guild) {
      const { findChannelByName } = require('../../../utils/channelLock');
      const byName = findChannelByName(guild, 'daily');
      if (byName) {
        channelId = byName.id;
        console.log(`[EconomyPanel] Economy channel auto-resolved to #${byName.name} (${channelId}) in guild ${guildId}`);
      }
    }

    if (!channelId) {
      console.warn(`[EconomyPanel] No channel configured for Economy Panel in guild ${guildId}`);
      return;
    }

    const channel = client.channels.cache.get(channelId) || 
      await client.channels.fetch(channelId).catch(() => null);

    if (!channel) {
      console.warn(`[EconomyPanel] Configured channel ${channelId} not found in guild ${guildId}`);
      db.persistentPanels.set(guildId, 'economy', channelId, null, '🔴 Missing');
      return;
    }

    const settings = db.economySettings.get(guildId);

    const embed = new EmbedBuilder()
      .setColor(0x10B981) // Emerald Green
      .setTitle('🏦 Server Economy Board')
      .setThumbnail(channel.guild.iconURL({ dynamic: true }) || null)
      .setDescription(
        `Welcome to the **Vyntrix Plays MLBB Economy**!\n\n` +
        `Earn your configured currency by:\n\n` +
        `• 📅 Daily Rewards\n` +
        `• 🗓 Weekly Rewards\n` +
        `• 🌟 Monthly Rewards\n` +
        `• ⚔ Completing Quests\n` +
        `• 🎉 Special Events\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `💰 **Currency**\n\n` +
        `• Name:\n` +
        `**${currencyService.getName(guildId)}**\n\n` +
        `• Starting Balance:\n` +
        `**${currencyService.format(guildId, settings.startingBalance || 100)}**\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `🎁 **Reward Information**\n\n` +
        `• Daily:\n` +
        `**${currencyService.format(guildId, settings.dailyReward || 100)}**\n\n` +
        `• Weekly:\n` +
        `**${currencyService.format(guildId, settings.weeklyReward || 750)}**\n\n` +
        `• Monthly:\n` +
        `**${currencyService.format(guildId, settings.monthlyReward || 3500)}**\n\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `Use the buttons below to:\n\n` +
        `• Claim Rewards\n` +
        `• View Wallet\n` +
        `• Open Shop\n` +
        `• Refresh`
      )
      .setFooter({ text: 'Economy Board • Live Updates' })
      .setTimestamp();

    const row1 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('economy_panel_claim_daily')
        .setLabel('Claim Daily')
        .setStyle(ButtonStyle.Success)
        .setEmoji('💰'),
      new ButtonBuilder()
        .setCustomId('economy_panel_claim_weekly')
        .setLabel('Claim Weekly')
        .setStyle(ButtonStyle.Success)
        .setEmoji('📅'),
      new ButtonBuilder()
        .setCustomId('economy_panel_claim_monthly')
        .setLabel('Claim Monthly')
        .setStyle(ButtonStyle.Success)
        .setEmoji('🌟')
    );

    const row2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('economy_panel_view_wallet')
        .setLabel('My Wallet')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('💼'),
      new ButtonBuilder()
        .setCustomId('economy_panel_open_shop')
        .setLabel('Open Shop')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🛒'),
      new ButtonBuilder()
        .setCustomId('economy_panel_refresh')
        .setLabel('Refresh')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('🔄')
    );

    let message = null;
    if (panelRecord && panelRecord.messageId) {
      message = await channel.messages.fetch(panelRecord.messageId).catch(() => null);
    }

    // v6.17: adopt the board the bot already posted when the stored
    // message ID is gone (DB wiped on redeploy). The July 2026 board
    // is old and may be unpinned, so the paginated finder is used —
    // adoptPinnedBoard's 50-message window cannot reach it. Adopting
    // edits it in place; only if nothing is found is a fresh board
    // posted. Same pattern as the Shop/Quest boards.
    if (!message) {
      const { findBoardByTitle } = require('../../../utils/panelAdopt');
      message = await findBoardByTitle(channel, client, 'Server Economy Board', 500);
      if (message) {
        db.persistentPanels.set(guildId, 'economy', channelId, message.id, '🟢 Active');
        console.log(`[EconomyPanel] Adopted existing Economy Board ${message.id} in guild ${guildId}`);
      }
    }

    try {
      if (message && !forceNew) {
        await message.edit({ embeds: [embed], components: [row1, row2] });
        db.persistentPanels.set(guildId, 'economy', channelId, message.id, '🟢 Active');
      } else {
        message = await channel.send({ embeds: [embed], components: [row1, row2] });
        db.persistentPanels.set(guildId, 'economy', channelId, message.id, '🟢 Active');
      }
    } catch (err) {
      console.error('[EconomyPanel] Error sending/editing economy panel message:', err);
      db.persistentPanels.set(guildId, 'economy', channelId, null, '🔴 Missing');
    }
  }

  /**
   * v6.19: repost the Economy Board FRESH — post a brand-new board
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

    const before = db.persistentPanels.get(guildId, 'economy');
    const beforeId = before ? before.messageId : null;
    await this.sendOrUpdatePanel(guildId, null, true);
    const after = db.persistentPanels.get(guildId, 'economy');
    const newId = after ? after.messageId : null;
    if (!newId || newId === beforeId) {
      console.warn(`[EconomyPanel] Board repost did not produce a new message in guild ${guildId} — keeping the old board.`);
      return null;
    }

    const channel = client.channels.cache.get(after.channelId)
      || await client.channels.fetch(after.channelId).catch(() => null);
    if (!channel) return null;
    const newMsg = await channel.messages.fetch(newId).catch(() => null);
    if (!newMsg) return null;
    // v6.39: no pinning. The user asked the bot to stop pinning
    // messages (3 Dec 2026) — the board is found by its stored
    // message ID, not by the pin, so the pin was only clutter.

    try {
      const { deleteDuplicateBoards } = require('../../../utils/panelAdopt');
      await deleteDuplicateBoards(channel, client, '🏦 Server Economy Board', newMsg.id);
    } catch (e) {
      console.warn(`[EconomyPanel] Post-repost duplicate cleanup failed for guild ${guildId}:`, e.message);
    }
    console.log(`[EconomyPanel] Reposted fresh board ${newMsg.id} in guild ${guildId}.`);
    return newMsg;
  }

  /**
   * v6.17: hourly refresh worker — the Economy Board had NO refresh
   * timer and was never started from ready.js or startupSync, which
   * is why it sat on the July 2026 text for months. Runs once
   * immediately on startup, then every hour (same cadence as the
   * leaderboard board).
   * @param {import('discord.js').Client} client
   */
  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) return;

    const refreshAll = async () => {
      if (!client || !client.guilds) return;
      for (const [guildId] of client.guilds.cache) {
        try {
          await this.sendOrUpdatePanel(guildId);
        } catch (err) {
          console.error(`[EconomyPanel] Board refresh failed for guild ${guildId}:`, err.message);
        }
      }
    };

    refreshAll().catch((err) => {
      console.error('[EconomyPanel] Initial board refresh failed:', err.message);
    });

    scheduler.schedule('economy-board-refresh-worker', 60 * 60 * 1000, async () => {
      await refreshAll().catch((err) => {
        console.error('[EconomyPanel] Scheduled board refresh failed:', err.message);
      });
    }, false);
  }

  async handleInteraction(interaction) {
    const customId = interaction.customId;
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const db = this.getDb();
    const settings = db.economySettings.get(guildId);

    // 1. Handle Refresh Board
    if (customId === 'economy_panel_refresh') {
      await interaction.deferReply({ ephemeral: true });
      await this.sendOrUpdatePanel(guildId);
      return interactionReply.editReply(interaction, { content: '🔄 Economy Board has been successfully refreshed!' });
    }

    // 2. Handle Wallet Button
    if (customId === 'economy_panel_view_wallet') {
      await interaction.deferReply({ ephemeral: true });
      const economyService = container.resolve('economy');
      economyService.createAccount(guildId, userId);
      const ecoRecord = db.economy.get(guildId, userId);
      const walletCoins = ecoRecord ? ecoRecord.coins : 0;
      const bankCoins = ecoRecord ? ecoRecord.bank : 0;
      const netWorth = walletCoins + bankCoins;

      const invRows = db.sqlite.prepare('SELECT item_id, quantity FROM inventory WHERE guild_id = ? AND user_id = ?').all(guildId, userId);
      const allShopItems = db.shopItems.getAll(guildId);
      const shopMap = {};
      allShopItems.forEach((i) => { shopMap[i.id] = i; });

      let inventorySummary = '*Your backpack is empty.*';
      if (invRows.length > 0) {
        inventorySummary = invRows.map(inv => {
          const item = shopMap[inv.item_id] || { name: inv.item_id, icon: '📦' };
          return `${item.icon || '📦'} **${item.name}** x${inv.quantity}`;
        }).join('\n');
      }

      // Daily Claim Status Check
      let dailyStatus = '✅ Ready';
      const now = new Date();
      if (ecoRecord && ecoRecord.dailyLastClaim) {
        const lastClaim = new Date(ecoRecord.dailyLastClaim);
        const diffMs = now.getTime() - lastClaim.getTime();
        const cooldownMs = 24 * 60 * 60 * 1000;
        if (diffMs < cooldownMs) {
          const remainingMs = cooldownMs - diffMs;
          const hours = Math.floor(remainingMs / (60 * 60 * 1000));
          const minutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
          dailyStatus = `⏳ Available in ${hours}h ${minutes}m`;
        }
      }

      const weeklyProgress = ecoRecord ? ecoRecord.weeklyProgress || 0 : 0;
      const monthlyProgress = ecoRecord ? ecoRecord.monthlyProgress || 0 : 0;
      const lifetimeDailyClaims = ecoRecord ? ecoRecord.lifetimeDailyClaims || 0 : 0;

      const weeklyBar = makeProgressBar(weeklyProgress, 7, 7);
      const monthlyBar = makeProgressBar(monthlyProgress, 30, 15);

      const walletEmbed = new EmbedBuilder()
        .setColor(0x10B981)
        .setTitle('💼 Your Wallet Profile')
        .setDescription(`Private balance information for ${interaction.user}:`)
        .addFields(
          { name: '👛 Wallet Balance', value: `\`${currencyService.format(guildId, walletCoins)}\``, inline: true },
          { name: '🏦 Bank Balance', value: `\`${currencyService.format(guildId, bankCoins)}\``, inline: true },
          { name: '💎 Net Worth', value: `\`${currencyService.format(guildId, netWorth)}\``, inline: true },
          { name: '📅 Daily Claim', value: `\`${dailyStatus}\``, inline: false },
          { name: '📅 Weekly Progress', value: `\`${weeklyBar}\`\n${weeklyProgress} / 7 Claims`, inline: true },
          { name: '🌟 Monthly Progress', value: `\`${monthlyBar}\`\n${monthlyProgress} / 30 Claims`, inline: true },
          { name: '🏆 Lifetime Claims', value: `${lifetimeDailyClaims} Total Daily Claims`, inline: false },
          { name: '🎒 Inventory Summary', value: inventorySummary, inline: false }
        )
        .setTimestamp();

      return interactionReply.editReply(interaction, { embeds: [walletEmbed] });
    }

    // 3. Handle Open Shop Button
    if (customId === 'economy_panel_open_shop') {
      // v4: "Shop Window" quest (custom / open_shop).
      try { eventBus.publish('shopOpened', { guildId, userId }); } catch (e) {}
      // ── DIAGNOSTIC STEP 1: log all identifiers immediately ─────────────
      console.log('[OpenShop][1] Button pressed');
      console.log('[OpenShop][1] customId :', customId);
      console.log('[OpenShop][1] guildId  :', guildId);
      console.log('[OpenShop][1] userId   :', userId);

      try {
        // ── DIAGNOSTIC STEP 2: acknowledge immediately ──────────────────
        console.log('[OpenShop][2] Calling deferReply...');
        await interaction.deferReply({ ephemeral: true });
        console.log('[OpenShop][2] deferReply OK');

        // ── DIAGNOSTIC STEP 3: read guild config ────────────────────────
        console.log('[OpenShop][3] Fetching guildConfigs...');
        const guildConf = db.guildConfigs.get(guildId);
        console.log('[OpenShop][3] Full guildConf object:', JSON.stringify(guildConf, null, 2));

        const shopChannelId = guildConf ? guildConf.shopChannel : null;
        console.log('[OpenShop][3] Extracted shopChannelId:', shopChannelId, '| type:', typeof shopChannelId);

        // ── DIAGNOSTIC STEP 4: validate the channel ID ──────────────────
        const isValidSnowflake = shopChannelId && /^\d{17,20}$/.test(String(shopChannelId));
        console.log('[OpenShop][4] shopChannelId is valid snowflake:', isValidSnowflake);

        if (!shopChannelId || !isValidSnowflake) {
          console.log('[OpenShop][4] No valid shopChannelId configured. Replying with "not configured".');
          return await interactionReply.editReply(interaction, {
            content: `❌ No Shop Channel has been configured yet.\nAsk an admin to set one up via the Shop Panel Manager.`
          });
        }

        // ── DIAGNOSTIC STEP 5: resolve client and guild ─────────────────
        const client = this.getClient();
        console.log('[OpenShop][5] client available:', !!client);
        console.log('[OpenShop][5] client ready   :', client ? client.isReady() : false);

        if (!client || !client.isReady()) {
          console.warn('[OpenShop][5] Discord client not available or not ready');
          return await interactionReply.editReply(interaction, {
            content: `⏳ The bot is still starting up. Please try again in a moment.`
          });
        }

        // ── DIAGNOSTIC STEP 6: fetch the guild ──────────────────────────
        console.log('[OpenShop][6] Fetching guild from cache/fetch...');
        const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
        console.log('[OpenShop][6] guild found:', guild ? `${guild.name} (${guild.id})` : 'NOT FOUND');

        if (!guild) {
          console.warn('[OpenShop][6] Guild not found for guildId:', guildId);
          return await interactionReply.editReply(interaction, {
            content: `❌ Could not resolve guild. Please try again.`
          });
        }

        // ── DIAGNOSTIC STEP 7: fetch channel using guild.channels.fetch ─
        console.log('[OpenShop][7] Fetching channel', shopChannelId, 'from guild.channels...');
        let shopChannel = guild.channels.cache.get(shopChannelId) || null;
        if (!shopChannel) {
          console.log('[OpenShop][7] Not in cache, fetching via guild.channels.fetch...');
          shopChannel = await guild.channels.fetch(shopChannelId).catch((fetchErr) => {
            console.error('[OpenShop][7] guild.channels.fetch threw:', fetchErr.stack || fetchErr.message);
            return null;
          });
        }

        console.log('[OpenShop][7] Result:', {
          shopChannelId,
          foundChannel: shopChannel?.id,
          channelName: shopChannel?.name,
          channelGuildId: shopChannel?.guildId
        });

        // ── DIAGNOSTIC STEP 8: verify channel belongs to this guild ─────
        if (shopChannel && shopChannel.guildId && shopChannel.guildId !== guildId) {
          console.warn('[OpenShop][8] Channel belongs to a different guild! channelGuildId:', shopChannel.guildId, 'expected:', guildId);
          shopChannel = null;
        }

        // ── DIAGNOSTIC STEP 9: check bot View Channel permission ────────
        if (shopChannel) {
          const botMember = guild.members.me;
          if (botMember) {
            const perms = shopChannel.permissionsFor(botMember);
            console.log('[OpenShop][9] Bot ViewChannel permission:', perms ? perms.has('ViewChannel') : 'unknown');
            console.log('[OpenShop][9] Bot SendMessages permission:', perms ? perms.has('SendMessages') : 'unknown');
          }
        }

        // ── DIAGNOSTIC STEP 10: send the reply ──────────────────────────
        if (shopChannel) {
          console.log('[OpenShop][10] Channel confirmed — sending mention reply');
          return await interactionReply.editReply(interaction, {
            content: `🛒 Visit <#${shopChannelId}> to browse and purchase available items.`
          });
        } else {
          console.warn('[OpenShop][10] Channel not found or inaccessible — sending error reply');
          return await interactionReply.editReply(interaction, {
            content: `❌ The configured Shop Channel could not be found or has been deleted. Please ask an admin to reconfigure it.`
          });
        }

      } catch (err) {
        // ── FULL STACK TRACE — this is the root cause ───────────────────
        console.error('[OpenShop][CATCH] *** EXCEPTION in economy_panel_open_shop ***');
        console.error('[OpenShop][CATCH] guildId :', guildId);
        console.error('[OpenShop][CATCH] userId  :', userId);
        console.error('[OpenShop][CATCH] message :', err.message);
        console.error('[OpenShop][CATCH] stack   :\n', err.stack);

        try {
          if (interaction.deferred || interaction.replied) {
            await interaction.editReply({ content: '⚠️ An unexpected error occurred while opening the shop.' });
          } else {
            await interaction.reply({ content: '⚠️ An unexpected error occurred while opening the shop.', ephemeral: true });
          }
        } catch (replyErr) {
          console.error('[OpenShop][CATCH] Also failed to send error reply:', replyErr.stack || replyErr.message);
        }
      }
      return;
    }

    // 4. Handle Claiming Rewards (Daily, Weekly, Monthly)
    await interaction.deferReply({ ephemeral: true });

    const economyService = container.resolve('economy');

    if (customId === 'economy_panel_claim_daily') {
      const res = economyService.claimDaily(guildId, userId);
      if (!res.success) {
        if (res.cooldown) {
          const remainingMs = res.remainingMs;
          const hours = Math.floor(remainingMs / (60 * 60 * 1000));
          const minutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));
          return interactionReply.editReply(interaction, {
            embeds: [
              new EmbedBuilder()
                .setColor(0xFF5555)
                .setTitle('🎁 Daily Reward Cooldown')
                .setDescription(`⏳ You've already claimed your daily reward today!\n\nRecharges in **${hours}h ${minutes}m**.`)
            ]
          });
        }
        return interactionReply.editReply(interaction, {
          embeds: [new EmbedBuilder().setColor(0xFF5555).setTitle('🎁 Daily Reward Unavailable').setDescription('❌ Could not claim your daily reward. Please try again.')]
        });
      }

      await this.sendOrUpdatePanel(guildId);

      const weeklyBar = makeProgressBar(res.weeklyProgress, 7, 7);
      const monthlyBar = makeProgressBar(res.monthlyProgress, 30, 15);

      return interactionReply.editReply(interaction, {
        embeds: [
          new EmbedBuilder()
            .setColor(0x55FF55)
            .setTitle(`🎁 ${currencyService.getName(guildId)} Claimed!`)
            .setDescription(
              `🎉 You claimed **${currencyService.format(guildId, res.reward)}**!\n\n` +
              `🔥 **Streak:** ${res.currentStreak || 1} day(s)\n\n` +
              `📅 **Weekly Progress:**\n\`${weeklyBar}\` (${res.weeklyProgress}/7)\n\n` +
              `🌟 **Monthly Progress:**\n\`${monthlyBar}\` (${res.monthlyProgress}/30)\n\n` +
              `🏆 **Lifetime claims:** ${res.lifetimeDailyClaims} total claims`
            )
        ]
      });
    }

    if (customId === 'economy_panel_claim_weekly') {
      const res = economyService.claimWeekly(guildId, userId);
      if (!res.success) {
        return interactionReply.editReply(interaction, {
          embeds: [
            new EmbedBuilder()
              .setColor(0xFF5555)
              .setTitle('📆 Weekly Reward Unavailable')
              .setDescription(`⏳ You need **7** daily claims to unlock this reward.\n\nCurrent Progress: **${res.weeklyProgress || 0}/7** claims.`)
          ]
        });
      }

      await this.sendOrUpdatePanel(guildId);

      return interactionReply.editReply(interaction, {
        embeds: [
          new EmbedBuilder()
            .setColor(0x55FF55)
            .setTitle(`📆 Weekly ${currencyService.getName(guildId)} Claimed!`)
            .setDescription(`🎉 You claimed your weekly reward of **${currencyService.format(guildId, res.reward)}**!\n\nWeekly progress has been reset to 0.`)
        ]
      });
    }

    if (customId === 'economy_panel_claim_monthly') {
      const res = economyService.claimMonthly(guildId, userId);
      if (!res.success) {
        return interactionReply.editReply(interaction, {
          embeds: [
            new EmbedBuilder()
              .setColor(0xFF5555)
              .setTitle('🌟 Monthly Reward Unavailable')
              .setDescription(`⏳ You need **30** daily claims to unlock this reward.\n\nCurrent Progress: **${res.monthlyProgress || 0}/30** claims.`)
          ]
        });
      }

      await this.sendOrUpdatePanel(guildId);

      return interactionReply.editReply(interaction, {
        embeds: [
          new EmbedBuilder()
            .setColor(0x55FF55)
            .setTitle(`🌟 Monthly ${currencyService.getName(guildId)} Claimed!`)
            .setDescription(`🎉 You claimed your monthly reward of **${currencyService.format(guildId, res.reward)}**!\n\nMonthly progress has been reset to 0.`)
        ]
      });
    }
  }
}

module.exports = new EconomyPanel();
