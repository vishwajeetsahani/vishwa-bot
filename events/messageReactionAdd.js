/**
 * messageReactionAdd.js
 * -----------------------------------------------------------------------
 * Reaction-role grants (Vishwa Bot v6.13): reacting on the #role-pick
 * panel message gives the member that role. All validation lives in
 * utils/reactionRoles.js — this file only routes the event.
 * (The QuestEngine also listens to messageReactionAdd inline for its
 * "Social React" quest tracking; the two listeners coexist.)
 * -----------------------------------------------------------------------
 */

const { handleReactionAdd } = require('../utils/reactionRoles');

module.exports = {
  name: 'messageReactionAdd',

  /**
   * @param {import('discord.js').MessageReaction} reaction
   * @param {import('discord.js').User} user
   * @param {import('discord.js').Client} client
   */
  async execute(reaction, user, client) {
    try {
      await handleReactionAdd(reaction, user);
    } catch (err) {
      console.error('[ReactionRoles] messageReactionAdd error:', err.message);
    }
  },
};
