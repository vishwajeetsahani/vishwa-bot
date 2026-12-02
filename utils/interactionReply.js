const { Message } = require('discord.js');
const database = require('./database');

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
  'guilds'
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
  'guild_',
  'shop_panel_'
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

/**
 * Reusable Auto-Delete Interaction Utility
 * Schedules background deletion for temporary responses when settings are enabled.
 * Persistent panels are never deleted.
 */
async function scheduleDeletion(interaction, result, options, isFollowUp = false) {
  try {
    const guildId = interaction.guildId;
    if (!guildId) return;

    const shopSettings = database.shopSettings.get(guildId);
    const config = database.guildConfigs.get(guildId);

    let deleteDelay = 0;
    const isTemporaryEconomy = checkIsPrivate(interaction);

    // Use shop settings interaction auto cleanup if set, otherwise fallback to general config
    if (shopSettings && shopSettings.interactionAutoCleanup > 0) {
      deleteDelay = shopSettings.interactionAutoCleanup;
    } else if (config && config.autoDeleteEnabled && config.autoDeleteDelay > 0) {
      deleteDelay = config.autoDeleteDelay;
    } else if (isTemporaryEconomy) {
      deleteDelay = 15; // Default: 15 seconds for temporary economy interaction replies
    }

    if (deleteDelay > 0) {
      setTimeout(async () => {
        try {
          if (isFollowUp) {
            if (result && typeof result.delete === 'function') {
              await result.delete().catch(() => null);
            }
          } else {
            await interaction.deleteReply().catch(() => null);
          }
        } catch (err) {
          // Message might already be deleted
        }
      }, deleteDelay * 1000);
    }
  } catch (err) {
    console.error('[AutoDelete Utility] Error scheduling message deletion:', err);
  }
}

module.exports = {
  async reply(interaction, options) {
    if (typeof options === 'string') {
      options = { content: options };
    }
    if (checkIsPrivate(interaction)) {
      options = options || {};
      options.ephemeral = true;
    }
    // v6.23: `noAutoDelete` keeps a stateful session message alive for
    // its collector's whole lifetime (e.g. the economy hub — the default
    // 15s auto-delete used to delete the shop window mid-browse, so
    // every later click threw 10008 "Unknown Message"). It is stripped
    // before the call so discord.js never sees an unknown option.
    const noAutoDelete = options.noAutoDelete === true;
    if (noAutoDelete) {
      options = { ...options };
      delete options.noAutoDelete;
    }
    const result = await interaction.reply(options);
    if (!noAutoDelete) scheduleDeletion(interaction, result, options, false);
    return result;
  },

  async followUp(interaction, options) {
    if (typeof options === 'string') {
      options = { content: options };
    }
    if (checkIsPrivate(interaction)) {
      options = options || {};
      options.ephemeral = true;
    }
    const result = await interaction.followUp(options);
    scheduleDeletion(interaction, result, options, true);
    return result;
  },

  async editReply(interaction, options) {
    if (typeof options === 'string') {
      options = { content: options };
    }
    const result = await interaction.editReply(options);
    scheduleDeletion(interaction, result, options, false);
    return result;
  }
};
