const { ComponentType, EmbedBuilder } = require('discord.js');
const db = require('../../../utils/database');
const container = require('../../../utils/container');
const embeds = require('./embeds');
const components = require('./components');
const modals = require('./modals');
const interactionReply = require('../../../utils/interactionReply');

// v6.23: map a failed hub interaction to a plain-English message for the
// buyer. Raw Discord API errors must never reach the user — 10008 only
// ever means the shop window is gone (deleted/expired), and the purchase
// itself may already have succeeded by then. Returns null when no reply
// should be attempted at all (interaction already acknowledged).
function friendlyHubError(err) {
  if (!err) return '❌ Something went wrong. Please try again.';
  if (err.code === 40060) return null; // already acknowledged
  if (err.code === 10008) {
    return '⚠️ The shop window expired before it could update. Your purchase may still have gone through — check your balance or your roles, or open the shop again. If coins were taken but nothing arrived, ask an admin to check your order.';
  }
  if (err.code === 10062) {
    return '⚠️ This shop window expired. Please open the shop again.';
  }
  return '❌ Something went wrong. Please try again — if coins were taken, ask an admin to check your order.';
}

class EconomyHubManager {
  async startSession(interaction, initialView = 'HOME') {
    const user = interaction.user;
    const guild = interaction.guild;
    const guildId = guild.id;
    const userId = user.id;

    const economyService = container.resolve('economy');
    economyService.createAccount(guildId, userId);

    const settings = db.economySettings.get(guildId);
    if (!interaction.guild) {
      return interactionReply.reply(interaction, {
        content: '❌ You must be in a server to use the economy hub.',
        ephemeral: true
      });
    }

    if (!settings.enabled) {
      return interactionReply.reply(interaction, {
        content: '⚠️ The Economy system is currently disabled by server administrators.',
        ephemeral: true
      });
    }

    // State object for this user session
    const state = {
      view: initialView,
      category: null,
      itemId: null,
      page: 1,
      lastInteraction: Date.now()
    };

    const fetchEcoProfile = () => {
      const eco = db.economy.get(guildId, userId);
      const progress = economyService.getProgress(userId, guildId);
      return {
        coins: eco ? eco.coins : 0,
        bank: eco ? eco.bank : 0,
        streak: eco ? eco.current_streak : 0,
        lastDaily: eco ? eco.daily_last_claim : null,
        weeklyProgress: eco ? eco.weekly_progress : 0,
        weeklyClaimed: eco ? !!eco.weekly_claimed : false,
        monthlyProgress: eco ? eco.monthly_progress : 0,
        monthlyClaimed: eco ? !!eco.monthly_claimed : false,
        vipTier: eco ? eco.vip_tier : 0,
        level: progress.level,
        xp: progress.xp
      };
    };

    const fetchInventoryMap = () => {
      const rows = db.sqlite.prepare('SELECT item_id, quantity FROM inventory WHERE guild_id = ? AND user_id = ?').all(guildId, userId);
      const map = {};
      rows.forEach((r) => { map[r.item_id] = r.quantity; });
      return map;
    };

    const fetchCategories = () => {
      const allCategories = db.categories.getAll(guildId).filter(c => c.enabled && !c.isHidden);
      const allItems = db.shopItems.getAll(guildId);
      const categoryCounts = {};
      allItems.forEach((i) => {
        const cat = i.category || 'General';
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
      });

      if (allCategories.length > 0) {
        return allCategories.map(c => ({
          name: c.name,
          icon: c.icon || '📦',
          count: categoryCounts[c.name] || 0
        }));
      }

      const defaultCats = [
        { name: 'Roles', icon: '🛡️' },
        { name: 'Cosmetics', icon: '🎨' },
        { name: 'Consumables', icon: '🎁' },
        { name: 'Premium', icon: '💎' },
        { name: 'Event Items', icon: '🎟️' },
        { name: 'Bundles', icon: '📦' }
      ];

      return defaultCats.map((c) => ({
        ...c,
        count: categoryCounts[c.name] || 0
      }));
    };

    const renderPayload = () => {
      const ecoProfile = fetchEcoProfile();
      const currentSettings = db.economySettings.get(guildId);

      if (state.view === 'HOME') {
        const embed = embeds.buildHomeEmbed(user, guild, ecoProfile, currentSettings);
        const nav1 = components.buildNavigationRow('home');
        const nav2 = components.buildSecondaryNavigationRow('home');
        return { embeds: [embed], components: [nav1, nav2] };
      }

      if (state.view === 'SHOP_CATEGORIES') {
        const cats = fetchCategories();
        const embed = embeds.buildShopCategoriesEmbed(guild, currentSettings, cats);
        const catRow = components.buildCategorySelectRow(cats);
        const nav = components.buildNavigationRow('shop');
        return { embeds: [embed], components: [catRow, nav] };
      }

      if (state.view === 'SHOP_ITEMS') {
        const allItems = db.shopItems.getAll(guildId).filter((i) => (i.category || 'General') === state.category && !i.isHidden);
        const itemsPerPage = 5;
        const totalPages = Math.max(1, Math.ceil(allItems.length / itemsPerPage));
        state.page = Math.min(state.page, totalPages);

        const pageItems = allItems.slice((state.page - 1) * itemsPerPage, state.page * itemsPerPage);
        const invMap = fetchInventoryMap();
        const embed = embeds.buildCategoryItemListEmbed(guild, state.category, pageItems, state.page, totalPages, invMap, currentSettings);
        
        const rows = [];
        if (pageItems.length > 0) {
          rows.push(components.buildItemSelectRow(pageItems));
        }
        rows.push(components.buildPaginationRow(state.page, totalPages));
        rows.push(components.buildNavigationRow('shop'));
        return { embeds: [embed], components: rows };
      }

      if (state.view === 'ITEM_DETAILS') {
        const item = db.shopItems.get(state.itemId);
        if (!item) {
          state.view = 'SHOP_CATEGORIES';
          return renderPayload();
        }
        const invMap = fetchInventoryMap();
        const invCount = invMap[item.id] || 0;
        const activeMembership = db.userVipMemberships.get(guildId, userId);
        const hasActiveVip = activeMembership && activeMembership.activeStatus;
        const embed = embeds.buildItemDetailsEmbed(guild, item, ecoProfile.coins, invCount, currentSettings, ecoProfile.vipTier, activeMembership);

        if (item.requiresApproval || item.rewardType === 'manual') {
          embed.addFields({ name: '⏳ Delivery Mode', value: '`⏳ Manual Approval Required`', inline: false });
        } else {
          embed.addFields({ name: '⚡ Delivery Mode', value: '`⚡ Instant Delivery`', inline: false });
        }

        const finalPrice = item.discount > 0 ? Math.round(item.price * (1 - item.discount / 100)) : item.price;
        const isVip = item.id.startsWith('vip_role_tier_');
        let canBuy = Number(ecoProfile.coins) >= Number(finalPrice) && (item.unlimitedStock || item.stock > 0);

        if (isVip) {
          const targetTier = parseInt(item.id.replace('vip_role_tier_', ''), 10) || 0;
          canBuy = canBuy && (targetTier === ecoProfile.vipTier + 1) && !hasActiveVip;
        } else {
          canBuy = canBuy && !(item.itemType === 'Permanent' && invCount > 0);
        }

        const actionRow = components.buildItemDetailsActionRow(canBuy);
        const navRow = components.buildNavigationRow('shop');
        return { embeds: [embed], components: [actionRow, navRow] };
      }

      if (state.view === 'BUY_CONFIRM') {
        const item = db.shopItems.get(state.itemId);
        const embed = embeds.buildBuyConfirmEmbed(guild, item, ecoProfile.coins, currentSettings);
        const actionRow = components.buildBuyConfirmActionRow();
        const navRow = components.buildNavigationRow('shop');
        return { embeds: [embed], components: [actionRow, navRow] };
      }

      if (state.view === 'INVENTORY') {
        const invRows = db.sqlite.prepare('SELECT item_id, quantity FROM inventory WHERE guild_id = ? AND user_id = ?').all(guildId, userId);
        const allShopItems = db.shopItems.getAll(guildId);
        const shopMap = {};
        allShopItems.forEach((i) => { shopMap[i.id] = i; });

        const itemsPerPage = 5;
        const totalPages = Math.max(1, Math.ceil(invRows.length / itemsPerPage));
        state.page = Math.min(state.page, totalPages);

        const pageItems = invRows.slice((state.page - 1) * itemsPerPage, state.page * itemsPerPage);
        const embed = embeds.buildInventoryEmbed(user, guild, pageItems, shopMap, state.page, totalPages, currentSettings);
        const pagRow = components.buildPaginationRow(state.page, totalPages);
        const navRow = components.buildNavigationRow('inventory');
        return { embeds: [embed], components: [pagRow, navRow] };
      }

      if (state.view === 'BANK') {
        const embed = embeds.buildBankEmbed(user, guild, ecoProfile.coins, ecoProfile.bank, currentSettings.maxBank, currentSettings);
        const actionRow = components.buildBankActionRow();
        const navRow = components.buildNavigationRow('bank');
        return { embeds: [embed], components: [actionRow, navRow] };
      }

      if (state.view === 'LEADERBOARD') {
        const topRows = db.sqlite.prepare(`
          SELECT user_id, coins, bank, (coins + bank) AS totalBalance
          FROM economy WHERE guild_id = ?
          ORDER BY totalBalance DESC LIMIT 10
        `).all(guildId);

        const rankStmt = db.sqlite.prepare(`
          SELECT COUNT(*) + 1 AS rank FROM economy
          WHERE guild_id = ? AND (coins + bank) > (? + ?)
        `);
        const rankRes = rankStmt.get(guildId, ecoProfile.coins, ecoProfile.bank);
        const userRank = rankRes ? rankRes.rank : 1;
        const userNetWorth = ecoProfile.coins + ecoProfile.bank;

        const embed = embeds.buildLeaderboardEmbed(user, guild, topRows.map(r => ({ userId: r.user_id, coins: r.coins, bank: r.bank, totalBalance: r.totalBalance })), userRank, userNetWorth, currentSettings);
        const nav1 = components.buildNavigationRow('leaderboard');
        const nav2 = components.buildSecondaryNavigationRow('leaderboard');
        return { embeds: [embed], components: [nav1, nav2] };
      }

      if (state.view === 'REWARDS') {
        const now = Date.now();
        const lastDailyTime = ecoProfile.lastDaily ? new Date(ecoProfile.lastDaily).getTime() : 0;
        const dailyCooldownMs = 24 * 60 * 60 * 1000;
        const dailyReady = (now - lastDailyTime) >= dailyCooldownMs;
        const dailyRemainingSec = Math.max(0, Math.ceil((dailyCooldownMs - (now - lastDailyTime)) / 1000));
        const dailyCooldownText = `${Math.floor(dailyRemainingSec / 3600)}h ${Math.floor((dailyRemainingSec % 3600) / 60)}m`;

        const weeklyReady = ecoProfile.weeklyProgress >= 7 && !ecoProfile.weeklyClaimed;
        const monthlyReady = ecoProfile.monthlyProgress >= 30 && !ecoProfile.monthlyClaimed;

        const rewardStatus = {
          dailyReady,
          dailyCooldown: dailyCooldownText,
          weeklyReady,
          weeklyCooldown: weeklyReady ? 'Ready' : `${ecoProfile.weeklyProgress}/7 claims`,
          monthlyReady,
          monthlyCooldown: monthlyReady ? 'Ready' : `${ecoProfile.monthlyProgress}/30 claims`
        };

        const embed = embeds.buildRewardsEmbed(user, guild, rewardStatus, currentSettings, ecoProfile.vipTier);
        const rewardRow = components.buildRewardsActionRow(rewardStatus);
        const navRow = components.buildNavigationRow('rewards');
        return { embeds: [embed], components: [rewardRow, navRow] };
      }

      return { embeds: [embeds.buildHomeEmbed(user, guild, ecoProfile, currentSettings)], components: [components.buildNavigationRow('home')] };
    };

    // Initial Reply — v6.23: noAutoDelete. This message hosts a live
    // 5-minute collector; the default 15s auto-delete in interactionReply
    // used to delete the shop window while the user was still browsing,
    // so every later click threw 10008. The collector's own 'end'
    // handler retires the message (expired embed) when the session ends.
    const initialPayload = renderPayload();
    const message = await interactionReply.reply(interaction, {
      ...initialPayload,
      fetchReply: true,
      noAutoDelete: true
    });

    // Component Collector (5 minutes timeout)
    const collector = message.createMessageComponentCollector({
      filter: (i) => i.user.id === userId,
      time: 300000 // 5 minutes
    });

    collector.on('collect', async (i) => {
      state.lastInteraction = Date.now();
      const customId = i.customId;

      try {
        // Navigation Buttons
        if (customId === 'hub_nav_home') {
          state.view = 'HOME';
          await i.update(renderPayload());
        } else if (customId === 'hub_nav_shop') {
          state.view = 'SHOP_CATEGORIES';
          await i.update(renderPayload());
        } else if (customId === 'hub_nav_inventory') {
          state.view = 'INVENTORY';
          state.page = 1;
          await i.update(renderPayload());
        } else if (customId === 'hub_nav_bank') {
          state.view = 'BANK';
          await i.update(renderPayload());
        } else if (customId === 'hub_nav_leaderboard') {
          state.view = 'LEADERBOARD';
          await i.update(renderPayload());
        } else if (customId === 'hub_nav_rewards') {
          state.view = 'REWARDS';
          await i.update(renderPayload());
        } else if (customId === 'hub_nav_close') {
          collector.stop('user_closed');
          return i.update({
            content: '❌ Economy Hub session closed.',
            embeds: [],
            components: []
          });
        }

        // Shop Category Select
        else if (customId === 'hub_select_category') {
          state.category = i.values[0];
          state.view = 'SHOP_ITEMS';
          state.page = 1;
          await i.update(renderPayload());
        }

        // Shop Item Select
        else if (customId === 'hub_select_item') {
          state.itemId = i.values[0];
          state.view = 'ITEM_DETAILS';
          await i.update(renderPayload());
        }

        // Item Buy Button
        else if (customId === 'hub_btn_buy_item') {
          state.view = 'BUY_CONFIRM';
          await i.update(renderPayload());
        }

        // Buy Cancel Button
        else if (customId === 'hub_btn_cancel_buy') {
          state.view = 'ITEM_DETAILS';
          await i.update(renderPayload());
        }

        // Confirm Purchase Execution
        else if (customId === 'hub_btn_confirm_buy') {
          const item = db.shopItems.get(state.itemId);
          const currentSettings = db.economySettings.get(guildId);

          if (!item) {
            await i.update({ content: '❌ Purchase failed: Item not found.', embeds: [], components: [components.buildNavigationRow('shop')] });
            return;
          }

          let purchaseRes;
          try {
            purchaseRes = await economyService.purchaseShopItem(guildId, userId, item.id);
          } catch (pErr) {
            const errorMsg = pErr.message;
            const content = errorMsg.startsWith('❌') ? errorMsg : `❌ Purchase failed: ${errorMsg}`;
            await i.update({ content, embeds: [], components: [components.buildNavigationRow('shop')] });
            return;
          }

          const updatedEco = db.economy.get(guildId, userId);
          const navRow = components.buildNavigationRow('shop');

          // Send Purchase Notification Log if enabled
          if (currentSettings.enablePurchaseLogs) {
            const targetChannelId = currentSettings.adminAlertChannelId || currentSettings.purchaseLogChannelId;
            if (targetChannelId && container.has('client')) {
              try {
                const client = container.resolve('client');
                const logChan = await client.channels.fetch(targetChannelId).catch(() => null);
                if (logChan) {
                  const logEmbed = embeds.buildPurchaseLogEmbed(guild, user, item, purchaseRes.order, currentSettings);
                  const logActionRow = components.buildOrderNotificationActionRow(purchaseRes.order.id, purchaseRes.status === 'pending');
                  await logChan.send({ embeds: [logEmbed], components: [logActionRow] });
                }
              } catch (logErr) {
                console.error('[EconomyHub] Failed to send purchase log notification:', logErr.message);
              }
            }
          }

          if (purchaseRes.requiresApproval || purchaseRes.status === 'pending') {
            const pendingEmbed = new EmbedBuilder()
              .setColor(0xF59E0B)
              .setTitle('⏳ Purchase Submitted • Approval Pending')
              .setDescription(`Your purchase for **${item.name}** requires administrator approval.`)
              .addFields(
                { name: '🆔 Order ID', value: `\`${purchaseRes.order.id}\``, inline: true },
                { name: '🏷️ Price Paid', value: `\`${currentSettings.currencySymbol || '🪙'} ${purchaseRes.price.toLocaleString()}\``, inline: true },
                { name: '⏳ Status', value: '`Pending Approval`', inline: true },
                { name: 'ℹ️ Notice', value: purchaseRes.deliveryError
                  ? `The role could not be granted automatically (${purchaseRes.deliveryError}). Coins have been reserved — an administrator will review your order shortly.`
                  : 'Coins have been reserved. An administrator will review your order shortly.', inline: false }
              )
              .setFooter({ text: 'Order Created • Vishwa Marketplace' })
              .setTimestamp();

            state.view = 'SHOP_CATEGORIES';
            await i.update({ embeds: [pendingEmbed], components: [navRow] });
          } else {
            // v6.23: the hub message is EPHEMERAL, so it must be edited
            // through the interaction webhook (i.update), NOT through the
            // REST channel-message endpoint (i.message.edit) — Discord
            // rejects that for ephemeral messages with 10008 "Unknown
            // Message", which is exactly the error buyers saw even though
            // the purchase itself had already succeeded (coins deducted,
            // role granted, order completed). And once i.update() has
            // acknowledged the interaction, the confirmation must go out
            // as a followUp — a second reply() would throw 40060.
            const successEmbed = embeds.buildPurchaseSuccessEmbed(guild, item, updatedEco.coins, item.roleId ? true : false, currentSettings);
            state.view = 'SHOP_CATEGORIES';
            await i.update({ embeds: [successEmbed], components: [navRow] });
            await interactionReply.followUp(i, {
              content: `🎉 **Purchase Confirmed!** You have successfully purchased **${item.name}**!`,
              ephemeral: true
            });
          }
        }

        // Pagination
        else if (customId === 'hub_btn_prev_page') {
          state.page = Math.max(1, state.page - 1);
          await i.update(renderPayload());
        } else if (customId === 'hub_btn_next_page') {
          state.page += 1;
          await i.update(renderPayload());
        } else if (customId === 'hub_btn_back') {
          if (state.view === 'ITEM_DETAILS' || state.view === 'BUY_CONFIRM') state.view = 'SHOP_ITEMS';
          else if (state.view === 'SHOP_ITEMS') state.view = 'SHOP_CATEGORIES';
          else state.view = 'HOME';
          await i.update(renderPayload());
        }

        // Bank Deposit / Withdraw Modals
        else if (customId === 'hub_btn_deposit_modal') {
          await i.showModal(modals.buildDepositModal());
          const modalSubmission = await i.awaitModalSubmit({ filter: (m) => m.customId === 'hub_modal_deposit' && m.user.id === userId, time: 60000 }).catch(() => null);
          if (modalSubmission) {
            const rawAmt = modalSubmission.fields.getTextInputValue('hub_input_deposit_amount');
            const amt = parseInt(rawAmt, 10);
            if (!isNaN(amt) && amt > 0) {
              try {
                economyService.deposit(guildId, userId, amt, 'Bank Deposit via Hub');
                await modalSubmission.update(renderPayload());
              } catch (depErr) {
                await interactionReply.reply(modalSubmission, { content: `❌ Deposit failed: ${depErr.message}`, ephemeral: true });
              }
            } else {
              await interactionReply.reply(modalSubmission, { content: '❌ Invalid amount entered.', ephemeral: true });
            }
          }
        } else if (customId === 'hub_btn_withdraw_modal') {
          await i.showModal(modals.buildWithdrawModal());
          const modalSubmission = await i.awaitModalSubmit({ filter: (m) => m.customId === 'hub_modal_withdraw' && m.user.id === userId, time: 60000 }).catch(() => null);
          if (modalSubmission) {
            const rawAmt = modalSubmission.fields.getTextInputValue('hub_input_withdraw_amount');
            const amt = parseInt(rawAmt, 10);
            if (!isNaN(amt) && amt > 0) {
              try {
                economyService.withdraw(guildId, userId, amt, 'Bank Withdraw via Hub');
                await modalSubmission.update(renderPayload());
              } catch (wErr) {
                await interactionReply.reply(modalSubmission, { content: `❌ Withdraw failed: ${wErr.message}`, ephemeral: true });
              }
            } else {
              await interactionReply.reply(modalSubmission, { content: '❌ Invalid amount entered.', ephemeral: true });
            }
          }
        } else if (customId === 'hub_btn_deposit_all') {
          const eco = db.economy.get(guildId, userId);
          if (eco && eco.coins > 0) {
            economyService.deposit(guildId, userId, eco.coins, 'Deposit All via Hub');
          }
          await i.update(renderPayload());
        } else if (customId === 'hub_btn_withdraw_all') {
          const eco = db.economy.get(guildId, userId);
          if (eco && eco.bank > 0) {
            economyService.withdraw(guildId, userId, eco.bank, 'Withdraw All via Hub');
          }
          await i.update(renderPayload());
        }

        // Claim Rewards Buttons
        else if (customId === 'hub_btn_claim_daily') {
          const res = economyService.claimDaily(guildId, userId);
          if (!res.success) {
            return i.reply({ content: `❌ Cooldown: You cannot claim your daily reward yet.`, ephemeral: true });
          }
          await i.update(renderPayload());
        } else if (customId === 'hub_btn_claim_weekly') {
          const res = economyService.claimWeekly(guildId, userId);
          if (!res.success) {
            return i.reply({ content: `❌ Failed to claim weekly reward: ${res.error || 'insufficient progress'}`, ephemeral: true });
          }
          await i.update(renderPayload());
        } else if (customId === 'hub_btn_claim_monthly') {
          const res = economyService.claimMonthly(guildId, userId);
          if (!res.success) {
            return i.reply({ content: `❌ Failed to claim monthly reward: ${res.error || 'insufficient progress'}`, ephemeral: true });
          }
          await i.update(renderPayload());
        }

      } catch (err) {
        console.error('[EconomyHubManager] Error processing interaction:', err);
        // v6.23: never surface a raw Discord API error to the buyer —
        // "Unknown Message" (10008) only ever meant the shop window was
        // gone, and the purchase itself may already have succeeded.
        const friendly = friendlyHubError(err);
        if (friendly) {
          try {
            if (!i.replied && !i.deferred) {
              await interactionReply.reply(i, { content: friendly, ephemeral: true });
            } else {
              await interactionReply.followUp(i, { content: friendly, ephemeral: true });
            }
          } catch (e) {
            // Interaction is gone entirely (expired/deleted) — nothing
            // left to tell the user; the error is already logged above.
            console.error('[EconomyHubManager] Could not send error reply:', e.message);
          }
        }
      }
    });

    collector.on('end', async (_, reason) => {
      if (reason === 'user_closed') return;
      try {
        const expiredEmbed = embeds.buildExpiredEmbed();
        await interactionReply.editReply(interaction, {
          embeds: [expiredEmbed],
          components: []
        });
      } catch (e) {
        // Message might have been deleted
      }
    });
  }

  async handleOrderButtonInteraction(interaction) {
    if (!interaction.isButton()) return false;
    const customId = interaction.customId;

    if (!customId.startsWith('order_approve:') && !customId.startsWith('order_reject:') && !customId.startsWith('order_view:')) {
      return false;
    }

    const [action, orderId] = customId.split(':');
    const guildId = interaction.guildId;
    const user = interaction.user;
    const economyService = container.resolve('economy');

    // Admin / Manager Check
    const member = interaction.member;
    const isOwner = interaction.guild?.ownerId === user.id;
    const isAdmin = member?.permissions?.has('Administrator');
    const settings = db.economySettings.get(guildId);
    const guildConfig = db.configs.get(guildId);

    const isManager = guildConfig.economyManagerRole && member?.roles?.cache?.has(guildConfig.economyManagerRole);

    if (!isOwner && !isAdmin && !isManager) {
      await interactionReply.reply(interaction, {
        content: '🚫 Only Server Administrators or Economy Managers can handle shop orders.',
        ephemeral: true
      });
      return true;
    }

    if (action === 'order_view') {
      const order = economyService.getOrderDetails(guildId, orderId);
      if (!order) {
        await interactionReply.reply(interaction, { content: '❌ Order not found.', ephemeral: true });
        return true;
      }
      await interactionReply.reply(interaction, {
        content: `📋 **Order Details for ${order.id}**:\nUser: <@${order.userId}>\nItem: **${order.itemName}**\nPrice: **${order.price}**\nStatus: \`${order.status}\`\nApproved By: ${order.approvedBy || 'N/A'}\nCreated At: <t:${Math.floor(new Date(order.createdAt).getTime() / 1000)}:F>`,
        ephemeral: true
      });
      return true;
    }

    if (action === 'order_approve') {
      try {
        const approvedOrder = await economyService.approveOrder(guildId, orderId, user.id);
        const item = db.shopItems.get(approvedOrder.itemId) || { name: approvedOrder.itemName, icon: '📦' };

        const updatedEmbed = embeds.buildPurchaseLogEmbed(interaction.guild, { username: approvedOrder.userId, id: approvedOrder.userId, displayAvatarURL: () => null }, item, approvedOrder, settings);
        const updatedRow = components.buildOrderNotificationActionRow(orderId, false);

        await interaction.update({ embeds: [updatedEmbed], components: [updatedRow] });
        await interactionReply.followUp(interaction, { content: `✅ Order **${orderId}** approved successfully!`, ephemeral: true });
      } catch (err) {
        await interactionReply.reply(interaction, { content: `❌ Approval failed: ${err.message}`, ephemeral: true });
      }
      return true;
    }

    if (action === 'order_reject') {
      try {
        const rejectedOrder = economyService.rejectOrder(guildId, orderId, user.id, 'Rejected via Discord Admin button');
        const item = db.shopItems.get(rejectedOrder.itemId) || { name: rejectedOrder.itemName, icon: '📦' };

        const updatedEmbed = embeds.buildPurchaseLogEmbed(interaction.guild, { username: rejectedOrder.userId, id: rejectedOrder.userId, displayAvatarURL: () => null }, item, rejectedOrder, settings);
        const updatedRow = components.buildOrderNotificationActionRow(orderId, false);

        await interaction.update({ embeds: [updatedEmbed], components: [updatedRow] });
        await interactionReply.followUp(interaction, { content: `❌ Order **${orderId}** rejected and coins refunded.`, ephemeral: true });
      } catch (err) {
        await interactionReply.reply(interaction, { content: `❌ Rejection failed: ${err.message}`, ephemeral: true });
      }
      return true;
    }

    return true;
  }
}

module.exports = new EconomyHubManager();
