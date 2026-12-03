/**
 * interactionCreate.js
 * -----------------------------------------------------------------------
 * Event handler for when a user runs a slash command.
 * -----------------------------------------------------------------------
 */

const { bypassesAutomod, isAdmin } = require('../utils/permissions');
const container = require('../utils/container');
const { checkChannelLock, formatChannelMention } = require('../utils/channelLock');

const privateCommands = [
  'balance',
  'daily',
  'quests',
  'profile',
  'economy',
  'inventory',
  'bank',
  'trading',
  'marketplace',
  'achievements',
  'lootbox',
  'lootboxes',
  'mail',
  'pets',
  'guild',
  'guilds',
  // /leaderboard's command reply is ephemeral too (only the invoker sees
  // it). The public board is the auto-updated message in #leaderboard.
  'leaderboard'
];

const privatePrefixes = [
  'economy_panel_view_wallet',
  'economy_panel_open_shop',
  'economy_panel_claim_',
  'quest_panel_',
  'quest_claim_btn_',
  'quest_submit_social_',
  'hub_',
  'inventory_',
  'bank_',
  'trading_',
  'marketplace_',
  'achievements_',
  'lootbox_',
  'lootboxes_',
  'mail_',
  'pets_',
  'guild_'
];

function checkIsPrivate(interaction) {
  if (interaction.isChatInputCommand()) {
    return privateCommands.includes(interaction.commandName);
  }
  if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) {
    const customId = interaction.customId;
    if (!customId) return false;
    return privatePrefixes.some(prefix => customId.startsWith(prefix));
  }
  return false;
}

module.exports = {
  name: 'interactionCreate',
  /**
   * @param {import('discord.js').Interaction} interaction
   * @param {import('discord.js').Client} client
   */
  async execute(interaction, client) {
    // Abuse fix (v6.1): ignore interactions from bot accounts. Discord
    // normally never delivers a slash command from a bot, but a self-bot
    // or API caller could — and /daily etc. would happily pay it.
    if (interaction.user?.bot) return;

    // Decore interaction object with private/ephemeral overrides if private
    if (checkIsPrivate(interaction)) {
      const originalReply = interaction.reply;
      interaction.reply = function (options) {
        if (typeof options === 'string') {
          options = { content: options };
        }
        options = options || {};
        options.ephemeral = true;
        return originalReply.call(this, options);
      };

      const originalDeferReply = interaction.deferReply;
      interaction.deferReply = function (options) {
        options = options || {};
        options.ephemeral = true;
        return originalDeferReply.call(this, options);
      };

      const originalFollowUp = interaction.followUp;
      interaction.followUp = function (options) {
        if (typeof options === 'string') {
          options = { content: options };
        }
        options = options || {};
        options.ephemeral = true;
        return originalFollowUp.call(this, options);
      };
    }

    if (interaction.isButton() && interaction.customId) {
      try {
        // v6.3: verification gate button — "✅ Verify Me" on the
        // persistent verify panel. Handled here (not via a prefix) so
        // it works even though it belongs to no slash command.
        if (interaction.customId === 'verify_member') {
          const { handleVerifyButton } = require('../utils/verificationService');
          await handleVerifyButton(interaction, client);
          return;
        }
        if (interaction.customId.startsWith('order_')) {
          const economyHubManager = require('../plugins/economy/hub/EconomyHubManager');
          const handled = await economyHubManager.handleOrderButtonInteraction(interaction);
          if (handled) return;
        }
        if (interaction.customId.startsWith('quest_panel_')) {
          const questPanel = container.resolve('questPanel');
          await questPanel.handleInteraction(interaction);
          return;
        }
        if (interaction.customId.startsWith('quest_claim_btn_')) {
          const questPanel = container.resolve('questPanel');
          await questPanel.handleClaimInteraction(interaction);
          return;
        }
        if (interaction.customId.startsWith('quest_submit_social_')) {
          const questPanel = container.resolve('questPanel');
          await questPanel.handleSocialSubmitClick(interaction);
          return;
        }
        if (interaction.customId.startsWith('economy_panel_')) {
          const economyPanel = container.resolve('economyPanel');
          await economyPanel.handleInteraction(interaction);
          return;
        }
        if (interaction.customId.startsWith('shop_panel_')) {
          const shopPanel = container.resolve('shopPanel');
          await shopPanel.handleInteraction(interaction);
          return;
        }
        // v6.31: MLBB quiz answers — "quiz_answer_<quizId>_<option>".
        if (interaction.customId.startsWith('quiz_answer_')) {
          const funService = require('../plugins/community/services/FunService');
          await funService.handleQuizAnswer(interaction);
          return;
        }
        // v6.34: lootbox drop claims — "fun_lootbox_<dropId>". The
        // prefix is "fun_lootbox_" on purpose: "lootbox_" is a private
        // prefix (see above) and would force every reply ephemeral —
        // the winner announcement must be public.
        if (interaction.customId.startsWith('fun_lootbox_')) {
          const funService = require('../plugins/community/services/FunService');
          await funService.handleLootboxDropClick(interaction);
          return;
        }
        // v6.38: giveaway entries — "giveaway_enter_<giveawayId>".
        // The service replies ephemerally itself (entry confirmed /
        // "finish more quests"), so this prefix stays out of
        // privatePrefixes — the framework must not force anything.
        if (interaction.customId.startsWith('giveaway_enter_')) {
          const giveawayService = require('../plugins/community/services/GiveawayService');
          await giveawayService.handleEnter(interaction);
          return;
        }
      } catch (buttonErr) {
        console.error(`[InteractionCreate] Unhandled error in button handler for customId "${interaction.customId}":`, buttonErr);
        try {
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: '⚠️ An unexpected error occurred. Please try again.', ephemeral: true });
          } else {
            await interaction.followUp({ content: '⚠️ An unexpected error occurred. Please try again.', ephemeral: true });
          }
        } catch (safetyErr) {
          console.error('[InteractionCreate] Failed to send safety error reply:', safetyErr);
        }
      }
    }

    // Ignore non-chat-input interactions
    if (!interaction.isChatInputCommand()) return;

    // Debug log: Interaction received
    console.log(`[Debug] Interaction received: /${interaction.commandName} (ID: ${interaction.id}) by ${interaction.user.tag}`);

    const command = client.commands.get(interaction.commandName);
    if (!command) {
      console.warn(`[Debug] Command not found: /${interaction.commandName}`);
      return;
    }

    // Debug log: Command found
    console.log(`[Debug] Command found: ${command.data.name}`);

    try {
      // Channel lock: some economy commands only work in their own
      // channel (#daily, #shop, #leaderboard, #quest). #bot-commands
      // allows all of them, and admins/mods bypass. Blocked replies are
      // ephemeral — only the user who ran the command sees them.
      try {
        const db = container.has('db') ? container.resolve('db') : require('../utils/database');
        const lock = checkChannelLock(interaction, interaction.commandName, db);
        if (!lock.allowed) {
          await interaction.reply({
            content: `🔒 Please use \`/${interaction.commandName}\` in ${formatChannelMention(lock.target)} — it only works there.`,
            ephemeral: true
          });
          console.log(`[Debug] Reply sent: Channel-locked /${interaction.commandName} redirected to ${formatChannelMention(lock.target)}`);
          return;
        }
      } catch (lockErr) {
        // A lock failure must never break commands — log and continue.
        console.error('[InteractionCreate] Channel lock check failed:', lockErr.message);
      }

      // v6.4: admin-only setup gate. Commands flagged adminOnly (all
      // setup commands) are for server admins ONLY — server owner, bot
      // owner, or the Administrator permission. Manage Messages /
      // Manage Guild alone are rejected, unlike the modOnly gate below
      // (which deliberately lets moderators through for /ban etc.).
      // Checked before modOnly so a moderator gets the admins-only reply.
      if (command.adminOnly && !isAdmin(interaction.member)) {
        await interaction.reply({
          content: '🚫 This setup is for server admins only.',
          ephemeral: true
        });
        console.log(`[Debug] Reply sent: admin-only setup denied for /${interaction.commandName}`);
        return;
      }

      // Enforce moderator-only restriction where applicable
      if (command.modOnly && !bypassesAutomod(interaction.member)) {
        await interaction.reply({
          content: '🚫 You do not have permission to use this command. (Requires Manage Messages or higher.)',
          ephemeral: true
        });
        console.log(`[Debug] Reply sent: Ephemeral permission denied for /${interaction.commandName}`);
        return;
      }

      // Execute command
      const startTime = Date.now();
      await command.execute(interaction, client);
      const duration = Date.now() - startTime;

      if (container.has('metrics')) {
        container.resolve('metrics').trackCommand(interaction.commandName, duration);
      }

      // Debug log: Command executed
      console.log(`[Debug] Command executed: ${command.data.name}`);

      // Debug log: Reply sent
      if (interaction.replied || interaction.deferred) {
        console.log(`[Debug] Reply sent for command: ${command.data.name}`);
      }
    } catch (error) {
      let errorId;
      if (container.has('errors')) {
        errorId = container.resolve('errors').log(error, `command:${interaction.commandName}`);
      } else {
        console.error(`[InteractionCreate] Error executing ${interaction.commandName}:`, error);
      }

      // If interaction is not replied or deferred, send an ephemeral error reply
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({
          content: `⚠️ There was an error while executing this command!${errorId ? ` (Error ID: ${errorId})` : ''}`,
          ephemeral: true
        });
        console.log(`[Debug] Reply sent: Ephemeral error reply for /${interaction.commandName}`);
      } else {
        await interaction.followUp({
          content: `⚠️ There was an error while executing this command!${errorId ? ` (Error ID: ${errorId})` : ''}`,
          ephemeral: true
        });
        console.log(`[Debug] Reply sent: Ephemeral error followUp for /${interaction.commandName}`);
      }
    }
  }
};
