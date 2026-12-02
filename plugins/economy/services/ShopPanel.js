const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const database = require('../../../utils/database');
const container = require('../../../utils/container');
const eventBus = require('../../../utils/eventBus');
const currencyService = require('../../../utils/currencyService');

class ShopPanel {
  constructor() {}

  getDb() {
    return container.has('db') ? container.resolve('db') : database;
  }

  getClient() {
    return container.has('client') ? container.resolve('client') : null;
  }

  async sendOrUpdatePanel(guildId, targetChannelId = null, forceNew = false) {
    const db = this.getDb();
    const client = this.getClient();
    if (!client) return;

    const shopSettings = db.shopSettings.get(guildId);
    let panelRecord = db.persistentPanels.get(guildId, 'shop');
    // v6.4: the admin's configured channel wins. The panel record only
    // remembers where the board is — if it outranked the config, changing
    // the shop channel in /community setup would be silently ignored
    // forever (the board would keep editing in place in the old channel).
    const guildConf = db.configs.get(guildId);
    let channelId = targetChannelId
      || (guildConf && guildConf.shopChannel)
      || (panelRecord ? panelRecord.channelId : null);

    // v6: if no channel is configured anywhere, resolve #shop BY NAME
    // (normalized — the live server's channel is stylised, e.g.
    // "🛒┃𝖘𝖍𝖔𝖕"). Without this the panel silently never rendered:
    // the live board was stuck on its August text because this function
    // returned early here on every boot. Persist the resolved ID so
    // later runs use it directly.
    let guild = null;
    if (!channelId) {
      guild = client.guilds.cache.get(guildId)
        || await client.guilds.fetch(guildId).catch(() => null);
      if (guild) {
        const { findChannelByName } = require('../../../utils/channelLock');
        const byName = findChannelByName(guild, 'shop');
        if (byName) {
          channelId = byName.id;
          try { db.configs.update(guildId, { shopChannel: channelId }); } catch (e) { /* best effort */ }
          console.log(`[ShopPanel] Shop channel auto-resolved to #${byName.name} (${channelId}) in guild ${guildId}`);
        }
      }
    }

    if (!channelId) {
      console.warn(`[ShopPanel] No channel configured for Shop Panel in guild ${guildId}`);
      return;
    }

    if (!guild) {
      guild = client.guilds.cache.get(guildId)
        || await client.guilds.fetch(guildId).catch(() => null);
    }
    const channel = (guild && (guild.channels.cache.get(channelId)
      || await guild.channels.fetch(channelId).catch(() => null)))
      || client.channels.cache.get(channelId)
      || await client.channels.fetch(channelId).catch(() => null);

    if (!channel) {
      console.warn(`[ShopPanel] Configured channel ${channelId} not found in guild ${guildId}`);
      db.persistentPanels.set(guildId, 'shop', channelId, null, '🔴 Missing');
      return;
    }

    const ecoSettings = db.economySettings.get(guildId);

    // v5: self-heal the shop before rendering — hides junk "test" items and
    // backfills missing VIP descriptions, so the board never shows them.
    try {
      if (db.shopItems && typeof db.shopItems.sanitizeShopItems === 'function') {
        db.shopItems.sanitizeShopItems(guildId);
      }
    } catch (e) { /* board must still render even if sanitize fails */ }

    // Fetch up to 5 shop items to showcase
    const items = db.sqlite.prepare(`
      SELECT name, price, description 
      FROM guild_shop_items 
      WHERE guild_id = ? AND is_hidden = 0 
      ORDER BY price ASC
      LIMIT 5
    `).all(guildId);

    let itemsText = '*No items listed in the store yet.*';
    if (items && items.length > 0) {
      // v5: never render "No description." — a description-less item gets a
      // real fallback (VIP-rank text for VIP-named items, generic otherwise).
      const VIP_DESCRIPTIONS = {
        'vip': 'Purchase the visual VIP rank for +10% multiplier bonuses on daily, weekly, and monthly claims!',
        'vip+': 'Purchase the visual VIP+ rank for +15% multiplier bonuses on daily, weekly, and monthly claims!',
        'mvp': 'Purchase the visual MVP rank for +20% multiplier bonuses and an exclusive MVP profile badge!',
        'elite': 'Purchase the visual Elite rank for +25% multiplier bonuses, an exclusive badge, border, and chat title!',
        'legend': 'Purchase the visual Legend rank for +30% multiplier bonuses, exclusive Legend badge, and future cosmetics!'
      };
      itemsText = items.map(item => {
        const desc = (item.description && item.description.trim())
          || VIP_DESCRIPTIONS[String(item.name || '').trim().toLowerCase()]
          || 'Unlock this reward with your vy Coin!';
        return `• **${item.name}**: ${currencyService.format(guildId, item.price)} — _${desc}_`;
      }).join('\n');
    }

    const embed = new EmbedBuilder()
      .setColor(0x3B82F6) // Shop Blue
      .setTitle('🛒 Server Shop Board')
      .setThumbnail(channel.guild.iconURL({ dynamic: true }) || null)
      .setDescription(
        `Welcome to the **${channel.guild.name}** Server Shop!\n\n` +
        `Browse items, buy customized badge cards, unlock server roles, or get special multipliers. ` +
        `Use your hard-earned **${currencyService.getName(guildId)}** to acquire these rewards.\n\n` +
        `Click the button below to open the interactive shop browser!`
      )
      .addFields(
        {
          name: '🛍️ Featured Shop Items',
          value: itemsText,
          inline: false
        }
      )
      .setFooter({ text: 'Server Store • Click Below to Browse' })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('shop_panel_open')
        .setLabel('Browse Shop')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🛍️'),
      new ButtonBuilder()
        .setCustomId('shop_panel_refresh')
        .setLabel('Refresh')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('🔄')
    );

    // v6.4: board follows the configured channel. If the stored board
    // lives in a different channel, delete the stale board there and
    // post a fresh one here — otherwise the server ends up with two
    // shop boards (one stale, one live).
    if (panelRecord && panelRecord.messageId && panelRecord.channelId && panelRecord.channelId !== channel.id) {
      try {
        const oldChannel = (guild && (guild.channels.cache.get(panelRecord.channelId)
          || await guild.channels.fetch(panelRecord.channelId).catch(() => null)))
          || client.channels.cache.get(panelRecord.channelId)
          || await client.channels.fetch(panelRecord.channelId).catch(() => null);
        const oldMsg = oldChannel && oldChannel.messages
          ? await oldChannel.messages.fetch(panelRecord.messageId).catch(() => null) : null;
        if (oldMsg) await oldMsg.delete().catch(() => null);
      } catch (e) { /* best effort — stale board stays, new one still posts */ }
      panelRecord = null;
    }

    let message = null;
    if (panelRecord && panelRecord.messageId) {
      message = await channel.messages.fetch(panelRecord.messageId).catch(() => null);
    }

    // v6: the stored message ID was lost when the live DB was wiped, so
    // adopt the pinned board the bot already posted (July/August 2026)
    // and EDIT IT IN PLACE instead of posting a duplicate board.
    if (!message) {
      const { adoptPinnedBoard } = require('../../../utils/panelAdopt');
      message = await adoptPinnedBoard(channel, client, 'Server Shop Board');
      if (message) {
        db.persistentPanels.set(guildId, 'shop', channelId, message.id, '🟢 Active');
        console.log(`[ShopPanel] Adopted existing pinned Shop Board ${message.id} in guild ${guildId}`);
      }
    }

    try {
      const deletePrev = shopSettings.deletePreviousBoard;
      const pinLatest = shopSettings.pinLatestBoard;

      if (message && !deletePrev && !forceNew) {
        // Edit existing message
        await message.edit({ embeds: [embed], components: [row] });
        db.persistentPanels.set(guildId, 'shop', channelId, message.id, '🟢 Active');

        if (pinLatest && !message.pinned) {
          await message.pin().catch(() => null);
        }
      } else {
        // Delete previous if exists and setting is enabled
        if (message && deletePrev) {
          await message.delete().catch(() => null);
        }

        // Send a brand new message
        const newMsg = await channel.send({ embeds: [embed], components: [row] });
        db.persistentPanels.set(guildId, 'shop', channelId, newMsg.id, '🟢 Active');

        if (pinLatest) {
          await newMsg.pin().catch(() => null);
        }
      }
    } catch (err) {
      console.error('[ShopPanel] Error sending/editing shop panel message:', err);
      db.persistentPanels.set(guildId, 'shop', channelId, null, '🔴 Missing');
    }
  }

  /**
   * v6.19: repost the Shop Board FRESH — post a brand-new board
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

    const before = db.persistentPanels.get(guildId, 'shop');
    const beforeId = before ? before.messageId : null;
    await this.sendOrUpdatePanel(guildId, null, true);
    const after = db.persistentPanels.get(guildId, 'shop');
    const newId = after ? after.messageId : null;
    if (!newId || newId === beforeId) {
      console.warn(`[ShopPanel] Board repost did not produce a new message in guild ${guildId} — keeping the old board.`);
      return null;
    }

    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    const channel = guild
      ? (guild.channels.cache.get(after.channelId)
        || await guild.channels.fetch(after.channelId).catch(() => null))
      : (client.channels.cache.get(after.channelId)
        || await client.channels.fetch(after.channelId).catch(() => null));
    if (!channel) return null;
    const newMsg = await channel.messages.fetch(newId).catch(() => null);
    if (!newMsg) return null;
    try { await newMsg.pin().catch(() => null); } catch (e) { /* pin is best effort */ }

    try {
      const { deleteDuplicateBoards } = require('../../../utils/panelAdopt');
      await deleteDuplicateBoards(channel, client, '🛒 Server Shop Board', newMsg.id);
    } catch (e) {
      console.warn(`[ShopPanel] Post-repost duplicate cleanup failed for guild ${guildId}:`, e.message);
    }
    console.log(`[ShopPanel] Reposted fresh board ${newMsg.id} in guild ${guildId}.`);
    return newMsg;
  }

  async handleInteraction(interaction) {
    const customId = interaction.customId;
    const guildId = interaction.guildId;

    if (customId === 'shop_panel_refresh') {
      await interaction.deferReply({ ephemeral: true });
      await this.sendOrUpdatePanel(guildId);
      return interaction.editReply({ content: '🔄 Shop Board has been successfully refreshed!' });
    }

    if (customId === 'shop_panel_open') {
      // v4: "Shop Window" quest (custom / open_shop).
      try { eventBus.publish('shopOpened', { guildId, userId: interaction.user?.id }); } catch (e) {}
      const hub = require('../hub/EconomyHubManager');
      return hub.startSession(interaction, 'SHOP_CATEGORIES');
    }
  }

  // -----------------------------------------------------------------------
  // Shop Activity Announcements & Cleanups
  // -----------------------------------------------------------------------

  async sendPurchaseFeedAnnouncement(guildId, userId, itemName, orderId) {
    try {
      const shopSettings = database.shopSettings.get(guildId);
      if (!shopSettings || !shopSettings.publicPurchaseFeed) {
        return; // Disabled
      }

      const client = this.getClient();
      if (!client) return;

      let channelId = shopSettings.purchaseFeedChannel;
      if (!channelId) {
        // Fallback: Current Shop Channel
        const config = database.configs.get(guildId);
        channelId = config?.shopChannel || null;
      }

      if (!channelId) return;

      const channel = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
      if (!channel) {
        console.warn(`[ShopPanel] Purchase feed channel ${channelId} not found in guild ${guildId}`);
        return;
      }

      const guild = channel.guild;
      const member = await guild.members.fetch(userId).catch(() => null);
      const user = member ? member.user : await client.users.fetch(userId).catch(() => null);
      if (!user) return;

      let userStr = 'Someone';
      if (shopSettings.showPurchaserName) {
        if (shopSettings.mentionPurchaser) {
          userStr = `<@${userId}>`;
        } else {
          userStr = member ? member.displayName : user.username;
        }
      }

      let itemStr = 'an item';
      if (shopSettings.showPurchasedItem) {
        itemStr = `**${itemName}**`;
      }

      let content = `🛍️ ${userStr} purchased ${itemStr}!`;
      const nowUnix = Math.floor(Date.now() / 1000);

      let messageOptions = {};

      if (shopSettings.purchaseFeedStyle === 'embed') {
        const { EmbedBuilder: MsgEmbedBuilder } = require('discord.js');
        const embed = new MsgEmbedBuilder()
          .setColor(0x10B981) // Emerald Green
          .setDescription(`🛍️ ${userStr} purchased ${itemStr}!`);
        if (shopSettings.includeTimestamp) {
          embed.setTimestamp();
        }
        messageOptions.embeds = [embed];
      } else {
        if (shopSettings.includeTimestamp) {
          content += ` (<t:${nowUnix}:R>)`;
        }
        messageOptions.content = content;
      }

      const sentMessage = await channel.send(messageOptions).catch(() => null);
      if (sentMessage) {
        // Save the message ID to the order
        database.sqlite.prepare('UPDATE guild_orders SET purchase_message_id = ? WHERE order_id = ? AND guild_id = ?')
          .run(sentMessage.id, orderId, guildId);

        // Perform cleanup
        await this.cleanupPurchaseFeedMessages(guildId, channel);
      }
    } catch (err) {
      console.error('[ShopPanel] Error sending purchase feed announcement:', err);
    }
  }

  async cleanupPurchaseFeedMessages(guildId, channel) {
    try {
      const shopSettings = database.shopSettings.get(guildId);
      const maxMsg = shopSettings.maxPurchaseMessages !== undefined ? shopSettings.maxPurchaseMessages : 100;

      const ordersWithMsgs = database.sqlite.prepare(`
        SELECT order_id, purchase_message_id 
        FROM guild_orders 
        WHERE guild_id = ? AND purchase_message_id IS NOT NULL 
        ORDER BY purchased_at ASC
      `).all(guildId);

      if (ordersWithMsgs.length > maxMsg) {
        const overflowCount = ordersWithMsgs.length - maxMsg;
        const toDelete = ordersWithMsgs.slice(0, overflowCount);

        for (const ord of toDelete) {
          try {
            const msg = await channel.messages.fetch(ord.purchase_message_id).catch(() => null);
            if (msg) {
              await msg.delete().catch(() => null);
            }
          } catch (delErr) {
            console.warn(`[ShopPanel] Failed to delete purchase feed message ${ord.purchase_message_id}:`, delErr.message);
          }
          database.sqlite.prepare('UPDATE guild_orders SET purchase_message_id = NULL WHERE order_id = ?')
            .run(ord.order_id);
        }
      }
    } catch (err) {
      console.error('[ShopPanel] Error in cleanupPurchaseFeedMessages:', err);
    }
  }

  async onPurchaseComplete(guildId, orderId, userId, itemName) {
    // 1. Send announcement if feed is enabled
    await this.sendPurchaseFeedAnnouncement(guildId, userId, itemName, orderId);

    // 2. Check if auto refresh threshold is met
    try {
      const shopSettings = database.shopSettings.get(guildId);
      if (shopSettings && shopSettings.autoShopRefresh && shopSettings.shopRefreshMode === 'purchases') {
        const panelRecord = database.persistentPanels.get(guildId, 'shop');
        const lastUpdated = panelRecord ? panelRecord.updatedAt : null;
        
        const completedOrders = database.sqlite.prepare(`
          SELECT completed_at FROM guild_orders 
          WHERE guild_id = ? AND status = 'completed'
        `).all(guildId);

        let count = 0;
        if (lastUpdated) {
          const lastUpdatedMs = new Date(lastUpdated.replace(' ', 'T') + 'Z').getTime();
          count = completedOrders.filter(o => {
            if (!o.completed_at) return false;
            const completedMs = new Date(o.completed_at).getTime();
            return completedMs > lastUpdatedMs;
          }).length;
        } else {
          count = completedOrders.length;
        }

        if (count >= shopSettings.purchaseThreshold) {
          console.log(`[ShopPanel] Auto-refreshing Shop Board in guild ${guildId} after ${count} purchases (Threshold: ${shopSettings.purchaseThreshold})`);
          await this.sendOrUpdatePanel(guildId, null, true);
        }
      }
    } catch (err) {
      console.error('[ShopPanel] Error check auto refresh purchases count:', err);
    }
  }

  // -----------------------------------------------------------------------
  // Time Interval Auto-Refresh Scheduler
  // -----------------------------------------------------------------------

  startSchedulerWorker(client) {
    const scheduler = container.has('scheduler') ? container.resolve('scheduler') : null;
    if (!scheduler) return;

    // Run sweep check every 30 seconds
    scheduler.schedule('shop-board-refresh-worker', 30 * 1000, async () => {
      await this.processSweepWorker(client).catch(err => {
        console.error('[ShopPanel processSweepWorker] Error:', err);
      });
    }, false);
  }

  async processSweepWorker(client) {
    if (!client || !client.guilds) return;

    for (const [guildId, guild] of client.guilds.cache) {
      try {
        const shopSettings = database.shopSettings.get(guildId);
        if (!shopSettings || !shopSettings.autoShopRefresh || shopSettings.shopRefreshMode !== 'interval') {
          continue;
        }

        const panelRecord = database.persistentPanels.get(guildId, 'shop');
        if (!panelRecord || !panelRecord.channelId) continue;

        const lastUpdatedStr = panelRecord.updatedAt;
        if (!lastUpdatedStr) continue;

        const lastUpdatedMs = new Date(lastUpdatedStr.replace(' ', 'T') + 'Z').getTime();
        const now = Date.now();

        // Interval selection: 5m, 10m, 20m, 30m, 1h
        let intervalMs = 30 * 60 * 1000;
        const intervalMap = {
          '5m': 5 * 60 * 1000,
          '10m': 10 * 60 * 1000,
          '20m': 20 * 60 * 1000,
          '30m': 30 * 60 * 1000,
          '1h': 60 * 60 * 1000
        };
        if (intervalMap[shopSettings.refreshInterval]) {
          intervalMs = intervalMap[shopSettings.refreshInterval];
        }

        if (now - lastUpdatedMs >= intervalMs) {
          console.log(`[ShopPanel] Auto-refreshing Shop Board in guild ${guildId} due to time interval (${shopSettings.refreshInterval})`);
          await this.sendOrUpdatePanel(guildId, null, true);
        }
      } catch (err) {
        console.error(`[ShopPanel worker] Error processing guild ${guildId}:`, err);
      }
    }
  }
}

module.exports = new ShopPanel();

