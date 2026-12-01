/**
 * messageReactionRemove.js
 * -----------------------------------------------------------------------
 * Reaction-role removal (Vishwa Bot v6.13): removing a reaction from
 * the #role-pick panel message takes that role away again. All
 * validation lives in utils/reactionRoles.js — this file only routes
 * the event.
 * -----------------------------------------------------------------------
 */

const { handleReactionRemove } = require('../utils/reactionRoles');

module.exports = {
  name: 'messageReactionRemove',

  /**
   * @param {import('discord.js').MessageReaction} reaction
   * @param {import('discord.js').User} user
   * @param {import('discord.js').Client} client
   */
  async execute(reaction, user, client) {
    try {
      await handleReactionRemove(reaction, user);
    } catch (err) {
      console.error('[ReactionRoles] messageReactionRemove error:', err.message);
    }
  },
};
