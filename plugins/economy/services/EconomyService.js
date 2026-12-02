const db = require('../../../utils/database');
const eventBus = require('../../../utils/eventBus');
const container = require('../../../utils/container');

const MAX_COINS = 999999999999999; // 999 trillion overflow limit

class EconomyService {
  // Helper validation functions
  _validateAmount(amount) {
    if (typeof amount !== 'number' || !Number.isInteger(amount)) {
      throw new Error('Amount must be an integer.');
    }
    if (amount < 0) {
      throw new Error('Amount cannot be negative.');
    }
    if (amount > MAX_COINS) {
      throw new Error('Amount exceeds maximum safe coin limit (overflow protection).');
    }
  }

  _validateNewBalance(newBalance) {
    if (newBalance < 0) {
      throw new Error('Resulting balance cannot be negative.');
    }
    if (newBalance > MAX_COINS) {
      throw new Error('Resulting balance exceeds maximum safe coin limit (overflow protection).');
    }
  }

  /**
   * Helper to ensure both user and default economy/level records exist in the database.
   * @param {string} guildId
   * @param {string} userId
   */
  createUser(guildId, userId) {
    return this.createAccount(guildId, userId);
  }

  /**
   * Creates an economy account if it does not exist.
   * @param {string} guildId
   * @param {string} userId
   */
  createAccount(guildId, userId) {
    if (!guildId || !userId) {
      throw new Error('guildId and userId are required');
    }
    db.users.create(guildId, userId);
    db.economy.get(guildId, userId);
    db.levels.get(guildId, userId);
  }

  /**
   * Checks if an economy account exists in the database.
   * @param {string} guildId
   * @param {string} userId
   * @returns {boolean}
   */
  accountExists(guildId, userId) {
    if (!guildId || !userId) return false;
    const user = db.users.selectStmt.get(guildId, userId);
    return !!user;
  }

  /**
   * Retrieves the coin balance of a user in a guild.
   * @param {string} guildId
   * @param {string} userId
   * @returns {number}
   */
  getBalance(guildId, userId) {
    this.createAccount(guildId, userId);
    const eco = db.economy.get(guildId, userId);
    return eco ? eco.coins : 0;
  }

  /**
   * Adds coins to a user's balance in a guild.
   * @param {string} guildId
   * @param {string} userId
   * @param {number} amount
   * @param {string} [source='ADMIN']
   * @param {string} [reason='Added coins']
   * @returns {number} new coin balance
   */
  addCoins(guildId, userId, amount, source = 'ADMIN', reason = 'Added coins') {
    this._validateAmount(amount);
    this.createAccount(guildId, userId);

    const current = this.getBalance(guildId, userId);
    const newBalance = current + amount;
    this._validateNewBalance(newBalance);

    db.economy.updateCoins(guildId, userId, newBalance);
    db.transactions.create(guildId, userId, amount, current, newBalance, 'ADD_COINS', source, reason);

    return newBalance;
  }

  /**
   * Removes coins from a user's balance in a guild.
   * @param {string} guildId
   * @param {string} userId
   * @param {number} amount
   * @param {string} [source='ADMIN']
   * @param {string} [reason='Removed coins']
   * @returns {number} new coin balance
   */
  removeCoins(guildId, userId, amount, source = 'ADMIN', reason = 'Removed coins') {
    this._validateAmount(amount);
    this.createAccount(guildId, userId);

    const current = this.getBalance(guildId, userId);
    const newBalance = current - amount;
    this._validateNewBalance(newBalance);

    db.economy.updateCoins(guildId, userId, newBalance);
    db.transactions.create(guildId, userId, -amount, current, newBalance, 'REMOVE_COINS', source, reason);

    eventBus.publish('coinsSpent', { guildId, userId, amount, source, reason });

    return newBalance;
  }

  /**
   * Sets a user's coin balance to a specific amount in a guild.
   * @param {string} guildId
   * @param {string} userId
   * @param {number} amount
   * @param {string} [source='ADMIN']
   * @param {string} [reason='Set coins']
   * @returns {number} the set amount
   */
  setCoins(guildId, userId, amount, source = 'ADMIN', reason = 'Set coins') {
    this._validateAmount(amount);
    this.createAccount(guildId, userId);

    const current = this.getBalance(guildId, userId);
    this._validateNewBalance(amount);

    db.economy.updateCoins(guildId, userId, amount);
    db.transactions.create(guildId, userId, amount - current, current, amount, 'SET_COINS', source, reason);

    return amount;
  }

  /**
   * Transfers coins from a sender to a receiver.
   * @param {string} guildId
   * @param {string} senderId
   * @param {string} receiverId
   * @param {number} amount
   * @param {string} [reason='Transfer']
   * @returns {object} { senderBalance, receiverBalance }
   */
  transferCoins(guildId, senderId, receiverId, amount, reason = 'Transfer') {
    if (senderId === receiverId) {
      throw new Error('Cannot transfer to yourself.');
    }
    // Abuse fix (v6.1): a 0-coin transfer used to succeed — no coins
    // moved, but it still wrote TRANSFER_OUT/TRANSFER_IN records and
    // published a tradeComplete event, so a zero "trade" appeared in
    // feeds. /give already enforces min 1 at the Discord layer; the
    // service enforces it too so API/dashboard callers can't do it.
    if (!Number.isInteger(amount) || amount < 1) {
      throw new Error('Amount must be at least 1 coin.');
    }
    this._validateAmount(amount);
    this.createAccount(guildId, senderId);
    this.createAccount(guildId, receiverId);

    const senderCurrent = this.getBalance(guildId, senderId);
    const senderNew = senderCurrent - amount;
    this._validateNewBalance(senderNew);

    const receiverCurrent = this.getBalance(guildId, receiverId);
    const receiverNew = receiverCurrent + amount;
    this._validateNewBalance(receiverNew);

    // Perform transaction using DB transaction for safety
    const transferTx = db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, senderId, senderNew);
      db.economy.updateCoins(guildId, receiverId, receiverNew);

      db.transactions.create(guildId, senderId, -amount, senderCurrent, senderNew, 'TRANSFER_OUT', 'SHOP', reason);
      db.transactions.create(guildId, receiverId, amount, receiverCurrent, receiverNew, 'TRANSFER_IN', 'SHOP', reason);
    });

    transferTx();

    eventBus.publish('tradeComplete', {
      guildId,
      senderId,
      receiverId,
      amount,
      reason
    });

    return {
      senderBalance: senderNew,
      receiverBalance: receiverNew
    };
  }

  /**
   * Deposits coins from cash to the bank.
   * @param {string} guildId
   * @param {string} userId
   * @param {number} amount
   * @param {string} [reason='Deposit to bank']
   * @returns {object} { coins, bank }
   */
  deposit(guildId, userId, amount, reason = 'Deposit to bank') {
    this._validateAmount(amount);
    this.createAccount(guildId, userId);

    const eco = db.economy.get(guildId, userId);
    const currentCoins = eco.coins;
    const currentBank = eco.bank;

    const newCoins = currentCoins - amount;
    this._validateNewBalance(newCoins);

    const newBank = currentBank + amount;
    this._validateNewBalance(newBank);

    const depositTx = db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, userId, newCoins);
      db.economy.updateBank(guildId, userId, newBank);
      db.transactions.create(guildId, userId, amount, currentCoins, newCoins, 'DEPOSIT', 'ADMIN', reason);
    });

    depositTx();

    return {
      coins: newCoins,
      bank: newBank
    };
  }

  /**
   * Withdraws coins from the bank to cash.
   * @param {string} guildId
   * @param {string} userId
   * @param {number} amount
   * @param {string} [reason='Withdrawal from bank']
   * @returns {object} { coins, bank }
   */
  withdraw(guildId, userId, amount, reason = 'Withdrawal from bank') {
    this._validateAmount(amount);
    this.createAccount(guildId, userId);

    const eco = db.economy.get(guildId, userId);
    const currentCoins = eco.coins;
    const currentBank = eco.bank;

    const newBank = currentBank - amount;
    this._validateNewBalance(newBank);

    const newCoins = currentCoins + amount;
    this._validateNewBalance(newCoins);

    const withdrawTx = db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, userId, newCoins);
      db.economy.updateBank(guildId, userId, newBank);
      db.transactions.create(guildId, userId, amount, currentCoins, newCoins, 'WITHDRAW', 'ADMIN', reason);
    });

    withdrawTx();

    return {
      coins: newCoins,
      bank: newBank
    };
  }

  /**
   * Gives a reward to a user.
   * @param {string} guildId
   * @param {string} userId
   * @param {number} amount
   * @param {string} source
   * @param {string} [reason='Reward']
   * @returns {number} new coin balance
   */
  giveReward(guildId, userId, amount, source, reason = 'Reward') {
    this._validateAmount(amount);
    if (!source) {
      throw new Error('Source is required for giveReward.');
    }
    return this.addCoins(guildId, userId, amount, source, reason);
  }

  /**
   * RPG leveling formula: Level = Math.floor(Math.sqrt(xp / 100)) + 1
   * @param {number} xp
   * @returns {number} level
   */
  calculateLevel(xp) {
    if (typeof xp !== 'number' || !Number.isInteger(xp) || xp < 0) return 1;
    return Math.floor(Math.sqrt(xp / 100)) + 1;
  }

  /**
   * Returns the minimum XP required for a given level.
   * Formula: XP = 100 * (Level - 1)^2
   * @param {number} level
   * @returns {number} xp
   */
  calculateRequiredXP(level) {
    if (typeof level !== 'number' || !Number.isInteger(level) || level <= 1) return 0;
    return 100 * Math.pow(level - 1, 2);
  }

  /**
   * Retrieves user level progress.
   * @param {string} userId
   * @param {string} guildId
   * @returns {object} { xp, level, currentLevelXp, nextLevelXp, progress }
   */
  getProgress(userId, guildId) {
    if (!userId || !guildId) {
      throw new Error('userId and guildId are required');
    }
    this.createAccount(guildId, userId);
    const lvlRecord = db.levels.get(guildId, userId);
    const xp = lvlRecord ? lvlRecord.xp : 0;
    const level = lvlRecord ? lvlRecord.level : 1;

    const currentLevelMinXp = this.calculateRequiredXP(level);
    const nextLevelMinXp = this.calculateRequiredXP(level + 1);

    const levelXpEarned = xp - currentLevelMinXp;
    const levelXpRequired = nextLevelMinXp - currentLevelMinXp;

    const progress = levelXpRequired > 0 ? Number((levelXpEarned / levelXpRequired).toFixed(2)) : 0.0;

    return {
      xp,
      level,
      currentLevelXp: levelXpEarned,
      nextLevelXp: levelXpRequired,
      progress
    };
  }

  /**
   * Adds XP to a user. Supports source parameter.
   * @param {string} userId
   * @param {string} guildId
  /**
   * Universal XP Awarding Central Pipeline.
   * Every XP gain in the entire bot MUST go through this function.
   *
   * Step 1: Read Old XP & Old Level
   * Step 2: Add XP
   * Step 3: Calculate New XP & New Level
   * Step 4: Save database
   * Step 5: If NewLevel > OldLevel:
   *          1. Send Level-Up Notification
   *          2. Execute Level Rewards
   *          3. Log Level-Up Event
   *          4. Emit LEVEL_UP & userLevelUp event
   *
   * @param {string} guildId
   * @param {string} userId
   * @param {number} xpAmount
   * @param {string} [source='API']
   * @returns {object} { oldXp, newXp, oldLevel, newLevel, leveledUp }
   */
  awardXp(guildId, userId, xpAmount, source = 'API', recordDaily = true) {
    if (typeof xpAmount !== 'number' || !Number.isInteger(xpAmount) || xpAmount < 0) {
      throw new Error('XP Amount must be a non-negative integer.');
    }
    this.createAccount(guildId, userId);

    // Step 1: Read Old XP & Old Level
    const lvlRecord = db.levels.get(guildId, userId);
    const oldXp = lvlRecord ? lvlRecord.xp : 0;
    const oldLevel = lvlRecord ? lvlRecord.level : 1;

    // Step 2: Add XP
    const newXp = oldXp + xpAmount;

    // Step 3: Calculate New Level
    const newLevel = this.calculateLevel(newXp);
    const leveledUp = newLevel > oldLevel;

    // Step 4: Save database
    db.levels.updateXp(guildId, userId, newXp, newLevel);

    // v6.17: record the XP in the per-day table so the weekly/monthly
    // leaderboard windows count it. Quest, admin and pet XP all flow
    // through here (recordDaily defaults true). Chat/voice pass
    // recordDaily=false — XpService already records those itself (with
    // coins) in incrementUserDaily, so recording here too would count
    // them twice and break the daily XP/coin caps.
    if (recordDaily && xpAmount > 0) {
      try {
        db.xpStats.incrementUserDaily(guildId, userId, xpAmount, 0);
      } catch (e) { /* window stats must never fail the award */ }
    }

    // Publish every XP gain so earn_xp quests track the real amount.
    // Previously earn_xp only advanced via userLevelUp (below), whose
    // payload has no `xp` field, so QuestEngine counted +1 per level-up
    // and a 100/250/3000-XP quest was effectively impossible.
    if (xpAmount > 0 && container.has('eventBus')) {
      try {
        container.resolve('eventBus').publish('xpGained', { guildId, userId, amount: xpAmount, source });
      } catch (e) {}
    }

    // Step 5: Execute Level-Up Pipeline if leveled up
    //
    // v5 DEDUPE: the announcement + level rewards are sent ONCE by the
    // `userLevelUp` subscriber in index.js, which fires from the single
    // event published by db.levels.updateXp (step 4 above). Previously
    // awardXp ALSO published `userLevelUp` a second time AND called
    // sendLevelUpNotification + processLevelUpRewards directly — so one
    // level-up produced up to 2 announcement messages and up to 3 sets of
    // level rewards. Nothing else is needed here besides the log.
    if (leveledUp) {
      // 3. Log Level-Up Event
      try {
        db.xpAntiFarmLogs.log(guildId, userId, 'level_up', {
          details: `Leveled up from Level ${oldLevel} to Level ${newLevel} (+${xpAmount} XP, Source: ${source})`
        });
      } catch (e) {}
      console.log(`[Universal XP] User ${userId} in guild ${guildId} LEVELED UP from Level ${oldLevel} to Level ${newLevel} (+${xpAmount} XP, Source: ${source})`);

      // 4. Emit LEVEL_UP event (no subscriber yet — kept for compatibility;
      // the `userLevelUp` announcement is emitted once by updateXp).
      if (container.has('eventBus')) {
        const eventBus = container.resolve('eventBus');
        const payload = { guildId, userId, oldLevel, newLevel, oldXp, newXp, source };
        eventBus.publish('LEVEL_UP', payload);
      }
    }

    return {
      oldXp,
      newXp,
      oldLevel,
      newLevel,
      leveledUp
    };
  }

  /**
   * Compatibility alias for addXP.
   */
  addXP(userId, guildId, amount, source = 'CHAT', recordDaily = true) {
    return this.awardXp(guildId, userId, amount, source, recordDaily);
  }

  /**
   * Compatibility layer for addXp.
   */
  addXp(guildId, userId, amount, source = 'ADMIN', recordDaily = true) {
    return this.awardXp(guildId, userId, amount, source, recordDaily);
  }

  /**
   * Removes XP from a user.
   * @param {string} userId
   * @param {string} guildId
   * @param {number} amount
   * @param {string} [source='ADMIN']
   * @returns {object} { oldXp, newXp, oldLevel, newLevel, leveledDown }
   */
  removeXP(userId, guildId, amount, source = 'ADMIN') {
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0) {
      throw new Error('Amount must be a non-negative integer.');
    }
    this.createAccount(guildId, userId);

    const lvlRecord = db.levels.get(guildId, userId);
    const oldXp = lvlRecord ? lvlRecord.xp : 0;
    const oldLevel = lvlRecord ? lvlRecord.level : 1;

    const newXp = Math.max(0, oldXp - amount);
    const newLevel = this.calculateLevel(newXp);
    const leveledDown = newLevel < oldLevel;

    db.levels.updateXp(guildId, userId, newXp, newLevel);

    return {
      oldXp,
      newXp,
      oldLevel,
      newLevel,
      leveledDown
    };
  }

  // -----------------------------------------------------------------------
  // Dashboard & Admin Management Methods
  // -----------------------------------------------------------------------

  /**
   * Retrieves full economy overview statistics for a guild.
   */
  getOverview(guildId) {
    db.configs.get(guildId);
    const settings = db.economySettings.get(guildId);

    // Query aggregates from database
    const totalStmt = db.sqlite.prepare(`
      SELECT 
        COALESCE(SUM(coins), 0) AS totalCoins,
        COALESCE(SUM(bank), 0) AS totalBank,
        COUNT(*) AS totalWallets,
        COUNT(CASE WHEN last_daily IS NOT NULL OR current_streak > 0 THEN 1 END) AS dailyClaims
      FROM economy WHERE guild_id = ?
    `);
    const totals = totalStmt.get(guildId) || { totalCoins: 0, totalBank: 0, totalWallets: 0, dailyClaims: 0 };

    const txCountStmt = db.sqlite.prepare('SELECT COUNT(*) AS txCount FROM economy_transactions WHERE guild_id = ?');
    const txRes = txCountStmt.get(guildId);
    const txCount = txRes ? txRes.txCount : 0;

    const richestStmt = db.sqlite.prepare(`
      SELECT user_id, coins, bank, (coins + bank) AS totalBalance
      FROM economy WHERE guild_id = ?
      ORDER BY totalBalance DESC LIMIT 1
    `);
    const richestRow = richestStmt.get(guildId);

    const richestUser = richestRow
      ? { userId: richestRow.user_id, balance: richestRow.totalBalance }
      : { userId: 'N/A', balance: 0 };

    return {
      enabled: settings.enabled,
      currencyName: settings.currencyName,
      currencySymbol: settings.currencySymbol,
      totalCurrency: totals.totalCoins + totals.totalBank,
      totalCoins: totals.totalCoins,
      totalBank: totals.totalBank,
      totalWallets: totals.totalWallets,
      dailyClaims: totals.dailyClaims,
      transactionsCount: txCount,
      richestUser
    };
  }

  getSettings(guildId) {
    return db.economySettings.get(guildId);
  }

  updateSettings(guildId, updates) {
    return db.economySettings.update(guildId, updates);
  }

  listShopItems(guildId) {
    return db.shopItems.getAll(guildId);
  }

  createShopItem(guildId, itemData) {
    return db.shopItems.add(guildId, itemData);
  }

  updateShopItem(guildId, itemId, updates) {
    return db.shopItems.update(guildId, itemId, updates);
  }

  deleteShopItem(guildId, itemId) {
    return db.shopItems.delete(guildId, itemId);
  }

  /**
   * Lists all member economy profiles in a guild with pagination & search.
   */
  listGuildUsers(guildId, searchQuery = '', limit = 50, offset = 0) {
    db.configs.get(guildId);

    let querySql = `
      SELECT e.user_id, e.coins, e.bank, (e.coins + e.bank) AS totalBalance, e.current_streak, e.highest_streak,
             l.level, l.xp
      FROM economy e
      LEFT JOIN levels l ON e.guild_id = l.guild_id AND e.user_id = l.user_id
      WHERE e.guild_id = ?
    `;

    const params = [guildId];
    if (searchQuery && searchQuery.trim()) {
      querySql += ` AND e.user_id LIKE ?`;
      params.push(`%${searchQuery.trim()}%`);
    }

    querySql += ` ORDER BY totalBalance DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);

    const stmt = db.sqlite.prepare(querySql);
    const rows = stmt.all(...params);

    const totalCountStmt = db.sqlite.prepare('SELECT COUNT(*) AS cnt FROM economy WHERE guild_id = ?');
    const totalRes = totalCountStmt.get(guildId);

    return {
      total: totalRes ? totalRes.cnt : rows.length,
      users: rows.map((r, index) => ({
        rank: offset + index + 1,
        userId: r.user_id,
        coins: r.coins,
        bank: r.bank,
        totalBalance: r.totalBalance,
        streak: r.current_streak || 0,
        level: r.level || 1,
        xp: r.xp || 0
      }))
    };
  }

  /**
   * Retrieves detailed user economy profile.
   */
  getUserProfile(guildId, userId) {
    this.createAccount(guildId, userId);
    const eco = db.economy.get(guildId, userId);
    const lvl = db.levels.get(guildId, userId);

    const invStmt = db.sqlite.prepare('SELECT item_id, quantity FROM inventory WHERE guild_id = ? AND user_id = ?');
    const invRows = invStmt.all(guildId, userId);

    const txList = db.transactions.listUserTransactions(guildId, userId, 15);

    return {
      userId,
      guildId,
      coins: eco ? eco.coins : 0,
      bank: eco ? eco.bank : 0,
      totalBalance: (eco ? eco.coins : 0) + (eco ? eco.bank : 0),
      streak: eco ? eco.current_streak : 0,
      highestStreak: eco ? eco.highest_streak : 0,
      level: lvl ? lvl.level : 1,
      xp: lvl ? lvl.xp : 0,
      inventory: invRows.map((r) => ({ itemId: r.item_id, quantity: r.quantity })),
      transactions: txList.map((r) => ({
        id: r.id || r.transaction_id,
        amount: r.amount,
        type: r.transactionType || r.transaction_type,
        source: r.source,
        reason: r.reason,
        createdAt: r.createdAt || r.created_at
      }))
    };
  }

  adminAddMoney(guildId, userId, walletAmount = 0, bankAmount = 0, reason = 'Admin Adjustment') {
    this.createAccount(guildId, userId);
    const eco = db.economy.get(guildId, userId);

    const newCoins = Math.max(0, eco.coins + walletAmount);
    const newBank = Math.max(0, eco.bank + bankAmount);

    db.sqlite.transaction(() => {
      if (walletAmount !== 0) {
        db.economy.updateCoins(guildId, userId, newCoins);
        db.transactions.create(guildId, userId, walletAmount, eco.coins, newCoins, 'ADMIN_ADD_WALLET', 'ADMIN', reason);
      }
      if (bankAmount !== 0) {
        db.economy.updateBank(guildId, userId, newBank);
        db.transactions.create(guildId, userId, bankAmount, eco.bank, newBank, 'ADMIN_ADD_BANK', 'ADMIN', reason);
      }
    })();

    return this.getUserProfile(guildId, userId);
  }

  adminRemoveMoney(guildId, userId, walletAmount = 0, bankAmount = 0, reason = 'Admin Reduction') {
    this.createAccount(guildId, userId);
    const eco = db.economy.get(guildId, userId);

    const newCoins = Math.max(0, eco.coins - walletAmount);
    const newBank = Math.max(0, eco.bank - bankAmount);

    db.sqlite.transaction(() => {
      if (walletAmount !== 0) {
        db.economy.updateCoins(guildId, userId, newCoins);
        db.transactions.create(guildId, userId, -walletAmount, eco.coins, newCoins, 'ADMIN_REMOVE_WALLET', 'ADMIN', reason);
      }
      if (bankAmount !== 0) {
        db.economy.updateBank(guildId, userId, newBank);
        db.transactions.create(guildId, userId, -bankAmount, eco.bank, newBank, 'ADMIN_REMOVE_BANK', 'ADMIN', reason);
      }
    })();

    return this.getUserProfile(guildId, userId);
  }

  adminResetUser(guildId, userId) {
    this.createAccount(guildId, userId);
    db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, userId, 0);
      db.economy.updateBank(guildId, userId, 0);
      db.sqlite.prepare('DELETE FROM inventory WHERE guild_id = ? AND user_id = ?').run(guildId, userId);
      db.transactions.create(guildId, userId, 0, 0, 0, 'ADMIN_RESET', 'ADMIN', 'Economy account reset by administrator');
    })();

    return this.getUserProfile(guildId, userId);
  }

  adminGiveItem(guildId, userId, itemId, quantity = 1) {
    this.createAccount(guildId, userId);
    const currentStmt = db.sqlite.prepare('SELECT quantity FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id = ?');
    const row = currentStmt.get(guildId, userId, itemId);

    const newQty = (row ? row.quantity : 0) + quantity;
    const upsertStmt = db.sqlite.prepare(`
      INSERT INTO inventory (guild_id, user_id, item_id, quantity)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(guild_id, user_id, item_id) DO UPDATE SET quantity = excluded.quantity
    `);
    upsertStmt.run(guildId, userId, itemId, newQty);

    return this.getUserProfile(guildId, userId);
  }

  adminRemoveItem(guildId, userId, itemId, quantity = 1) {
    this.createAccount(guildId, userId);
    const currentStmt = db.sqlite.prepare('SELECT quantity FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id = ?');
    const row = currentStmt.get(guildId, userId, itemId);

    if (row) {
      const newQty = Math.max(0, row.quantity - quantity);
      if (newQty === 0) {
        db.sqlite.prepare('DELETE FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id = ?').run(guildId, userId, itemId);
      } else {
        db.sqlite.prepare('UPDATE inventory SET quantity = ? WHERE guild_id = ? AND user_id = ? AND item_id = ?').run(newQty, guildId, userId, itemId);
      }
    }

    return this.getUserProfile(guildId, userId);
  }

  getRecentTransactions(guildId, limit = 50) {
    db.configs.get(guildId);
    const txList = db.transactions.listGuildTransactions(guildId, limit);
    return txList.map((r) => ({
      id: r.id || r.transaction_id,
      userId: r.userId || r.user_id,
      amount: r.amount,
      balanceBefore: r.balanceBefore || r.balance_before,
      balanceAfter: r.balanceAfter || r.balance_after,
      type: r.transactionType || r.transaction_type,
      source: r.source,
      reason: r.reason,
      createdAt: r.createdAt || r.created_at
    }));
  }

  // -----------------------------------------------------------------------
  // Category Management Methods
  // -----------------------------------------------------------------------

  listCategories(guildId) {
    db.configs.get(guildId);
    return db.categories.getAll(guildId);
  }

  createCategory(guildId, categoryData) {
    db.configs.get(guildId);
    const cat = db.categories.add(guildId, categoryData);
    this.logStoreAction(guildId, 'ADMIN', 'CATEGORY_CREATED', { targetId: cat.id, details: cat.name });
    return cat;
  }

  updateCategory(guildId, categoryId, updates) {
    db.configs.get(guildId);
    const updated = db.categories.update(guildId, categoryId, updates);
    this.logStoreAction(guildId, 'ADMIN', 'CATEGORY_UPDATED', { targetId: categoryId, details: JSON.stringify(updates) });
    return updated;
  }

  deleteCategory(guildId, categoryId) {
    db.configs.get(guildId);
    const deleted = db.categories.delete(guildId, categoryId);
    if (deleted) {
      this.logStoreAction(guildId, 'ADMIN', 'CATEGORY_DELETED', { targetId: categoryId });
    }
    return deleted;
  }

  reorderCategories(guildId, orderedIds) {
    db.configs.get(guildId);
    return db.categories.reorder(guildId, orderedIds);
  }

  // -----------------------------------------------------------------------
  // Audit Logging
  // -----------------------------------------------------------------------

  logStoreAction(guildId, actorId, action, { targetId = null, details = null } = {}) {
    return db.storeAuditLogs.log(guildId, actorId, action, { targetId, details });
  }

  getStoreAuditLogs(guildId, limit = 50) {
    return db.storeAuditLogs.list(guildId, limit);
  }

  // -----------------------------------------------------------------------
  // Reward Delivery Engine
  // -----------------------------------------------------------------------

  async deliverReward(guildId, userId, item, order = null) {
    const rewardType = item.rewardType || item.reward_type || 'role';
    let deliveryResult = { success: true, rewardType, data: null };

    try {
      if (rewardType === 'role' || rewardType === 'perm_role' || rewardType === 'temp_role') {
        if (item.roleId) {
          if (container.has('client')) {
            const client = container.resolve('client');
            const guild = await client.guilds.fetch(guildId).catch(() => null);
            if (guild) {
              const member = await guild.members.fetch(userId).catch(() => null);
              if (member && !member.roles.cache.has(item.roleId)) {
                console.log(`[RewardDelivery] Guild ID: ${guildId}, Member ID: ${userId}, Role ID: ${item.roleId}, Reward Type: ${rewardType}`);
                await member.roles.add(item.roleId).then(() => {
                  console.log('[RewardDelivery] SUCCESS');
                }).catch((err) => {
                  console.error('[RewardDelivery] Failed to add role. Full Discord API Error:', err);
                  throw err;
                });
                deliveryResult.data = { roleId: item.roleId, granted: true };
                this.logStoreAction(guildId, 'SYSTEM', 'ROLE_GRANTED', { targetId: userId, details: `Role ID: ${item.roleId}` });
                // v6.20: a temp_role must actually expire. Record the grant
                // (duration in days; 0/missing = no expiry configured, the
                // role is left alone) so TempRoleService can remove it.
                if (rewardType === 'temp_role' && item.duration > 0) {
                  try {
                    const tempRoleService = require('./TempRoleService');
                    tempRoleService.recordGrant(guildId, userId, item.roleId, item.id, item.duration);
                  } catch (e) {
                    console.error('[RewardDelivery] Failed to record temp role grant:', e.message);
                  }
                }
              }
            }
          }
        }
      } else if (rewardType === 'vip_role') {
        const vipSettings = db.vipSettings.get(guildId);
        const allVipRoleIds = [
          vipSettings.vipRoleId,
          vipSettings.vipPlusRoleId,
          vipSettings.mvpRoleId,
          vipSettings.eliteRoleId,
          vipSettings.legendRoleId
        ].filter(Boolean);

        if (container.has('client')) {
          const client = container.resolve('client');
          const guild = await client.guilds.fetch(guildId).catch(() => null);
          if (guild) {
            const member = await guild.members.fetch(userId).catch(() => null);
            if (member) {
              // Remove previous VIP roles first
              for (const roleId of allVipRoleIds) {
                if (member.roles.cache.has(roleId)) {
                  await member.roles.remove(roleId).catch(err => {
                    console.error(`[RewardDelivery] Failed to remove previous VIP role ${roleId}:`, err.message);
                  });
                }
              }
              // Add the new target VIP role if it was configured
              if (item.roleId) {
                await member.roles.add(item.roleId).catch(err => {
                  console.error(`[RewardDelivery] Failed to add VIP role ${item.roleId}:`, err.message);
                  throw err;
                });
                deliveryResult.data = { roleId: item.roleId, granted: true };
                this.logStoreAction(guildId, 'SYSTEM', 'VIP_ROLE_GRANTED', { targetId: userId, details: `VIP Role ID: ${item.roleId}` });
                // v6.20: the VIP descriptions promise an exclusive badge
                // (MVP/Elite/Legend). Grant it as an inventory badge item
                // (same `badge:<name>` pattern quest rewards use) so the
                // buyer actually owns it and can see it in /inventory.
                try {
                  db.inventory.addItem(guildId, userId, `badge:${item.name}`, 1);
                } catch (e) {
                  console.error('[RewardDelivery] Failed to grant VIP badge:', e.message);
                }
              }
            }
          }
        }
      } else if (rewardType === 'coupon') {
        const code = 'CPN-' + Math.random().toString(36).substring(2, 8).toUpperCase();
        deliveryResult.data = { couponCode: code, instructions: 'Use this coupon code at checkout.' };
      } else if (rewardType === 'digital_download') {
        deliveryResult.data = { downloadUrl: item.image || item.thumbnail || 'https://vishwabot.org/downloads/' + item.id };
      } else if (rewardType === 'external') {
        const key = 'KEY-' + Math.random().toString(36).substring(2, 10).toUpperCase();
        deliveryResult.data = { externalKey: key };
      } else if (rewardType === 'custom_command') {
        deliveryResult.data = { commandExecuted: item.adminNotes || `Executed action for ${item.name}` };
      } else if (rewardType === 'webhook') {
        deliveryResult.data = { webhookTriggered: true };
      }
    } catch (err) {
      console.error(`[RewardDelivery] Error delivering ${rewardType} reward:`, err);
      deliveryResult.success = false;
      deliveryResult.error = err.message;
    }

    return deliveryResult;
  }

  // -----------------------------------------------------------------------
  // Anti-Cheat Purchase Pipeline & Order Management
  // -----------------------------------------------------------------------

  // v6.21: `opts.free` turns this into an admin GIVE — same validation,
  // same order, same awaited delivery, but no payment. `opts.adminId` /
  // `opts.reason` are recorded on the order. A give still respects stock,
  // hidden/limited-time flags, the null-roleId block and the already-own
  // check; the only rule it skips is the VIP sequential-tier rule (an
  // admin giving Legend to a tier-0 member means it), while giving a tier
  // the member already owns (or a higher one) is still blocked.
  async purchaseShopItem(guildId, userId, itemId, opts = {}) {
    if (!guildId || !userId || !itemId) {
      throw new Error('guildId, userId, and itemId are required for purchase.');
    }
    const isFree = !!opts.free;

    this.createAccount(guildId, userId);

    const item = db.shopItems.get(itemId);
    if (!item) {
      throw new Error('Item not found.');
    }

    if (item.isHidden) {
      throw new Error('Item is currently unavailable.');
    }

    const rewardType = item.rewardType || 'role';

    // v6.20: a role item with no Discord role configured used to charge
    // coins and grant nothing (deliverReward silently skipped a null
    // roleId). Block the purchase instead of taking the buyer's coins.
    if ((rewardType === 'role' || rewardType === 'perm_role' || rewardType === 'temp_role' || rewardType === 'vip_role') && !item.roleId) {
      throw new Error('This item has no Discord role configured yet. Ask an admin to set it up before buying.');
    }

    // v6.20: a role you already own cannot be bought again — previously
    // re-buying a role item charged full price for a role the buyer
    // already had. (VIP tiers have their own progression checks below.)
    if (rewardType === 'role' || rewardType === 'perm_role' || rewardType === 'temp_role') {
      const owned = db.sqlite.prepare(
        'SELECT quantity FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id = ?'
      ).get(guildId, userId, item.id);
      if (owned && owned.quantity >= 1) {
        throw new Error('You already own this item.');
      }
    }

    // v6.20: rewardType 'custom' ("Future Custom Plugin" in the dashboard)
    // has no delivery code at all — buying it used to charge coins and
    // grant nothing. Force it through admin approval like 'manual' until
    // a real delivery exists for it.
    const requiresApproval = !!item.requiresApproval || rewardType === 'manual' || rewardType === 'custom';
    const initialStatus = requiresApproval ? 'pending' : 'completed';

    // Check limited time availability
    if (item.limitedTime) {
      const now = new Date();
      if (item.startDate && new Date(item.startDate) > now) {
        throw new Error('This item is not yet available for purchase.');
      }
      if (item.endDate && new Date(item.endDate) < now) {
        throw new Error('This item purchase period has expired.');
      }
    }

    // Stock check
    if (!item.unlimitedStock && item.stock !== -1 && item.stock <= 0) {
      throw new Error('Item is out of stock.');
    }

    // VIP progression checks
    const isVipPurchase = itemId.startsWith('vip_role_tier_');
    if (isVipPurchase) {
      const targetVipTier = parseInt(itemId.replace('vip_role_tier_', ''), 10);
      const eco = db.economy.get(guildId, userId);
      const currentVipTier = eco ? eco.vipTier : 0;
      const activeMembership = db.userVipMemberships.get(guildId, userId);
      // Abuse fix (v6.1): an active membership used to block EVERY further
      // VIP purchase for 30 days — including upgrading to a higher tier.
      // A member could never upgrade. Now it only blocks re-buying the
      // same tier or a lower one (the tier check below enforces that too);
      // buying a higher tier is an upgrade and replaces the membership.
      if (activeMembership && activeMembership.activeStatus && targetVipTier <= currentVipTier) {
        const exp = new Date(activeMembership.expirationDate);
        const diffMs = exp.getTime() - Date.now();
        const diffDays = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
        throw new Error(`❌ You already have an active VIP membership.\nIt expires in ${diffDays} days.\nYou cannot purchase another VIP membership until it expires.`);
      }

      const vipSettings = db.vipSettings.get(guildId);

      const vipTierKeys = {
        1: 'vip',
        2: 'vipPlus',
        3: 'mvp',
        4: 'elite',
        5: 'legend'
      };
      const key = vipTierKeys[targetVipTier];
      if (!key) {
        throw new Error('Invalid VIP tier.');
      }
      const isEnabled = vipSettings[`${key}Enabled`] !== false;
      if (!isEnabled) {
        throw new Error('This VIP tier is currently disabled.');
      }

      if (currentVipTier >= targetVipTier) {
        throw new Error('You already own this VIP tier or a higher one.');
      }
      if (currentVipTier < targetVipTier - 1 && !isFree) {
        throw new Error('You must purchase the previous VIP tier first.');
      }
    }

    let finalPrice = item.discount > 0 ? Math.round(item.price * (1 - item.discount / 100)) : item.price;
    if (isFree) finalPrice = 0;
    const currentBalance = this.getBalance(guildId, userId);

    if (!isFree && currentBalance < finalPrice) {
      throw new Error(`Insufficient coins. Required: ${finalPrice}, Available: ${currentBalance}`);
    }

    let order = null;

    // Transactional Execution
    const purchaseTx = db.sqlite.transaction(() => {
      // 1. Deduct coins (skipped for an admin give — price is 0)
      if (!isFree) {
        this.removeCoins(guildId, userId, finalPrice, 'SHOP', `Purchased ${item.name}`);
      }

      // 2. Decrement stock if limited
      if (!item.unlimitedStock && item.stock > 0) {
        db.shopItems.update(guildId, item.id, { stock: item.stock - 1 });
      }

      // 3. Add to inventory
      if (isVipPurchase) {
        db.sqlite.prepare('DELETE FROM inventory WHERE guild_id = ? AND user_id = ? AND item_id LIKE "vip_role_tier_%"').run(guildId, userId);
      }
      db.sqlite.prepare(`
        INSERT INTO inventory (guild_id, user_id, item_id, quantity)
        VALUES (?, ?, ?, 1)
        ON CONFLICT(guild_id, user_id, item_id) DO UPDATE SET quantity = quantity + 1
      `).run(guildId, userId, item.id);

      // 4. Update VIP tier
      if (isVipPurchase) {
        const targetVipTier = parseInt(itemId.replace('vip_role_tier_', ''), 10);
        db.economy.updateVipTier(guildId, userId, targetVipTier);

        const vipSettings = db.vipSettings.get(guildId);
        const durationDays = vipSettings.vipDurationDays || 30;
        const now = new Date();
        const purchaseDate = now.toISOString();
        const expirationDate = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000).toISOString();

        db.userVipMemberships.set(guildId, userId, targetVipTier, purchaseDate, expirationDate, 1);
      }

      // 5. Create Order
      order = db.orders.create(guildId, {
        userId,
        itemId: item.id,
        itemName: item.name,
        price: finalPrice,
        rewardType,
        status: initialStatus,
        notes: isFree
          ? `ADMIN GIVE by ${opts.adminId || 'admin'}${opts.reason ? `: ${opts.reason}` : ''}`
          : (item.adminNotes || null)
      });

      // 6. Log audit trail
      this.logStoreAction(guildId, userId, isFree ? 'GIVE_CREATED' : 'PURCHASE_CREATED', {
        targetId: item.id,
        details: `Order: ${order.id}, Price: ${finalPrice}, Status: ${initialStatus}`
      });
    });

    purchaseTx();

    // Deliver reward if instant. v6.20: delivery is AWAITED and its result
    // is checked — previously it was fire-and-forget, so a failed role
    // grant left the buyer charged with a 'completed' order and a
    // "Purchase Confirmed!" message. On failure the order goes back to
    // 'pending' (coins stay reserved, an admin can retry the approval)
    // and the caller is told why instead of being shown success.
    let deliveryError = null;
    let finalStatus = initialStatus;
    if (initialStatus === 'completed') {
      const delRes = await this.deliverReward(guildId, userId, item, order);
      if (!delRes.success) {
        deliveryError = delRes.error || 'Role delivery failed.';
        finalStatus = 'pending';
        try {
          db.orders.updateStatus(guildId, order.id, 'pending', {
            deliveryData: { error: deliveryError }
          });
        } catch (e) { /* status stays completed; the audit log below still records it */ }
        this.logStoreAction(guildId, 'SYSTEM', 'DELIVERY_FAILED', {
          targetId: userId,
          details: `Order: ${order.id}, Item: ${item.name}, Error: ${deliveryError}`
        });
      } else if (!isFree) {
        // Publish shop purchase event + post-purchase hook (public feed
        // announcement). Skipped for admin gives: a give is not a purchase
        // and must not be announced as one.
        eventBus.publish('shopPurchase', {
          guildId,
          userId,
          itemName: item.name,
          cost: finalPrice,
          reward: item.rewardType || 'role'
        });

        // Trigger post-purchase hook
        const shopPanel = container.has('shopPanel') ? container.resolve('shopPanel') : require('./ShopPanel');
        if (shopPanel && typeof shopPanel.onPurchaseComplete === 'function') {
          shopPanel.onPurchaseComplete(guildId, order.id, userId, item.name).catch(err => {
            console.error('[EconomyService] Error in onPurchaseComplete hook:', err);
          });
        }
      }
    }

    return {
      success: true,
      order,
      status: finalStatus,
      requiresApproval: requiresApproval || finalStatus === 'pending',
      price: finalPrice,
      deliveryError,
      item
    };
  }

  // -----------------------------------------------------------------------
  // Admin Give (v6.21)
  // -----------------------------------------------------------------------

  // Give a shop item to a user for free, through the same pipeline as a
  // purchase: same validation, same order, same awaited delivery (role
  // actually granted, temp_role recorded with expiry, VIP tier + badge
  // applied, custom/manual items go to approval, never a false success).
  // The only differences are no payment and no VIP sequential-tier rule.
  // Throws with a plain message when the give cannot happen (item not
  // found, no role configured, already owned, out of stock, ...).
  async giveShopItem(guildId, userId, itemId, adminId, reason = 'Admin give') {
    return this.purchaseShopItem(guildId, userId, itemId, { free: true, adminId, reason });
  }

  listOrders(guildId, options = {}) {
    db.configs.get(guildId);
    return db.orders.list(guildId, options);
  }

  getOrderDetails(guildId, orderId) {
    db.configs.get(guildId);
    return db.orders.get(orderId);
  }

  async approveOrder(guildId, orderId, adminId) {
    db.configs.get(guildId);
    const order = db.orders.get(orderId);
    if (!order || order.guildId !== guildId) {
      throw new Error('Order not found.');
    }
    if (order.status !== 'pending') {
      throw new Error(`Order cannot be approved because it is in '${order.status}' status.`);
    }

    const item = db.shopItems.get(order.itemId);
    let deliveryData = null;
    if (item) {
      const delRes = await this.deliverReward(guildId, order.userId, item, order);
      deliveryData = delRes.data;
      // v6.20: a failed delivery used to be swallowed and the order marked
      // completed anyway. Leave the order pending and throw so the admin
      // sees the real error and can retry after fixing the cause (e.g.
      // bot role hierarchy / missing permissions).
      if (!delRes.success) {
        const deliveryError = delRes.error || 'Role delivery failed.';
        try {
          db.orders.updateStatus(guildId, orderId, 'pending', {
            deliveryData: { error: deliveryError }
          });
        } catch (e) { /* order stays pending from before; audit log below still records it */ }
        this.logStoreAction(guildId, adminId, 'DELIVERY_FAILED', {
          targetId: order.userId,
          details: `Order ${orderId} for item ${order.itemName}. Error: ${deliveryError}`
        });
        throw new Error(`Delivery failed: ${deliveryError} Order left pending — fix the cause and approve again.`);
      }
    }

    const updatedOrder = db.orders.updateStatus(guildId, orderId, 'completed', {
      approvedBy: adminId,
      completedAt: new Date().toISOString(),
      deliveryData
    });

    // Publish shop purchase event
    eventBus.publish('shopPurchase', {
      guildId,
      userId: order.userId,
      itemName: order.itemName,
      cost: order.price,
      reward: order.rewardType || 'role'
    });

    // Trigger post-purchase hook
    const shopPanel = container.has('shopPanel') ? container.resolve('shopPanel') : require('./ShopPanel');
    if (shopPanel && typeof shopPanel.onPurchaseComplete === 'function') {
      shopPanel.onPurchaseComplete(guildId, orderId, order.userId, order.itemName).catch(err => {
        console.error('[EconomyService] Error in onPurchaseComplete hook:', err);
      });
    }

    this.logStoreAction(guildId, adminId, 'PURCHASE_APPROVED', {
      targetId: order.userId,
      details: `Approved Order ${orderId} for item ${order.itemName}`
    });

    return updatedOrder;
  }

  rejectOrder(guildId, orderId, adminId, reason = 'Rejected by administrator') {
    db.configs.get(guildId);
    const order = db.orders.get(orderId);
    if (!order || order.guildId !== guildId) {
      throw new Error('Order not found.');
    }
    if (order.status !== 'pending') {
      throw new Error(`Order cannot be rejected because it is in '${order.status}' status.`);
    }

    // Refund coins automatically
    this.addCoins(guildId, order.userId, order.price, 'SHOP_REFUND', `Refund for rejected order ${orderId}`);

    const updatedOrder = db.orders.updateStatus(guildId, orderId, 'rejected', {
      approvedBy: adminId,
      rejectionReason: reason
    });

    this.logStoreAction(guildId, adminId, 'PURCHASE_REJECTED', {
      targetId: order.userId,
      details: `Rejected Order ${orderId}. Reason: ${reason}`
    });

    return updatedOrder;
  }

  refundOrder(guildId, orderId, adminId, reason = 'Refunded by administrator') {
    db.configs.get(guildId);
    const order = db.orders.get(orderId);
    if (!order || order.guildId !== guildId) {
      throw new Error('Order not found.');
    }
    if (order.status !== 'completed' && order.status !== 'approved') {
      throw new Error(`Only completed or approved orders can be refunded.`);
    }

    // Refund coins automatically
    this.addCoins(guildId, order.userId, order.price, 'SHOP_REFUND', `Refund for order ${orderId}`);

    const updatedOrder = db.orders.updateStatus(guildId, orderId, 'refunded', {
      approvedBy: adminId,
      rejectionReason: reason
    });

    this.logStoreAction(guildId, adminId, 'PURCHASE_REFUNDED', {
      targetId: order.userId,
      details: `Refunded Order ${orderId}. Reason: ${reason}`
    });

    return updatedOrder;
  }

  getUserPurchaseHistory(guildId, userId) {
    db.configs.get(guildId);
    return db.orders.list(guildId, { userId, limit: 100 });
  }

  getVipBonusMultiplier(guildId, vipTier, rewardType) {
    if (!vipTier || vipTier <= 0) return 0;
    const vipSettings = db.vipSettings.get(guildId);
    
    const vipTierKeys = {
      1: 'vip',
      2: 'vipPlus',
      3: 'mvp',
      4: 'elite',
      5: 'legend'
    };
    
    const key = vipTierKeys[vipTier];
    if (!key) return 0;
    
    const isEnabled = vipSettings[`${key}Enabled`] !== false;
    if (!isEnabled) return 0;

    const field = `${key}${rewardType.charAt(0).toUpperCase() + rewardType.slice(1)}Bonus`;
    return parseInt(vipSettings[field]) || 0;
  }

  claimDaily(guildId, userId) {
    this.createAccount(guildId, userId);
    const ecoRecord = db.economy.get(guildId, userId);
    const settings = db.economySettings.get(guildId);
    const now = new Date();

    const lastClaimStr = ecoRecord.dailyLastClaim;
    let lastClaim = lastClaimStr ? new Date(lastClaimStr) : null;

    if (lastClaim) {
      const diffMs = now.getTime() - lastClaim.getTime();
      const cooldownMs = 24 * 60 * 60 * 1000;
      if (diffMs < cooldownMs) {
        const remainingMs = cooldownMs - diffMs;
        return {
          success: false,
          cooldown: true,
          remainingMs
        };
      }
    }

    const baseReward = settings.dailyReward ?? 100;
    const vipTier = ecoRecord.vipTier || 0;
    const bonusPercent = this.getVipBonusMultiplier(guildId, vipTier, 'daily');
    const bonusReward = Math.floor(baseReward * (bonusPercent / 100));
    const reward = baseReward + bonusReward;

    const currentCoins = ecoRecord.coins || 0;
    const newCoins = currentCoins + reward;

    // Streak: claims are at least 24h apart (cooldown above), so a claim
    // within 48h of the previous one continues the streak, otherwise it
    // restarts at 1. Previously current_streak was never written at all,
    // so the 3/7/30-day streak achievements could never unlock.
    const oldStreak = ecoRecord.currentStreak || 0;
    const oldHighestStreak = ecoRecord.highestStreak || 0;
    const newStreak = !lastClaim ? 1 : (now.getTime() - lastClaim.getTime() < 48 * 60 * 60 * 1000 ? oldStreak + 1 : 1);
    const newHighestStreak = Math.max(oldHighestStreak, newStreak);

    const oldWeeklyProgress = ecoRecord.weeklyProgress || 0;
    const newWeeklyProgress = oldWeeklyProgress >= 7 ? 7 : oldWeeklyProgress + 1;

    const oldMonthlyProgress = ecoRecord.monthlyProgress || 0;
    const newMonthlyProgress = oldMonthlyProgress >= 30 ? 30 : oldMonthlyProgress + 1;

    const newLifetimeDailyClaims = (ecoRecord.lifetimeDailyClaims || 0) + 1;

    let newWeeklyClaimed = ecoRecord.weeklyClaimed;
    if (newWeeklyProgress === 7 && oldWeeklyProgress < 7) {
      newWeeklyClaimed = 0;
    }

    let newMonthlyClaimed = ecoRecord.monthlyClaimed;
    if (newMonthlyProgress === 30 && oldMonthlyProgress < 30) {
      newMonthlyClaimed = 0;
    }

    db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, userId, newCoins);
      db.economy.updateLoginRewards(guildId, userId, {
        dailyLastClaim: now.toISOString(),
        weeklyProgress: newWeeklyProgress,
        monthlyProgress: newMonthlyProgress,
        lifetimeDailyClaims: newLifetimeDailyClaims,
        weeklyClaimed: newWeeklyClaimed,
        monthlyClaimed: newMonthlyClaimed,
        currentStreak: newStreak,
        highestStreak: newHighestStreak
      });
      db.transactions.create(
        guildId,
        userId,
        reward,
        currentCoins,
        newCoins,
        'DAILY',
        'DAILY',
        `Daily claim (Claims: ${newLifetimeDailyClaims})`
      );
    })();

    eventBus.publish('economyLog', {
      guildId,
      type: 'daily_reward',
      userId,
      amount: reward,
      balance: newCoins
    });

    return {
      success: true,
      reward,
      newCoins,
      weeklyProgress: newWeeklyProgress,
      monthlyProgress: newMonthlyProgress,
      lifetimeDailyClaims: newLifetimeDailyClaims,
      currentStreak: newStreak,
      highestStreak: newHighestStreak
    };
  }

  claimWeekly(guildId, userId) {
    this.createAccount(guildId, userId);
    const ecoRecord = db.economy.get(guildId, userId);
    const settings = db.economySettings.get(guildId);
    const now = new Date();

    if (ecoRecord.weeklyProgress < 7) {
      return {
        success: false,
        error: 'Weekly progress must reach 7 claims.',
        weeklyProgress: ecoRecord.weeklyProgress
      };
    }

    const baseReward = settings.weeklyReward ?? 750;
    const vipTier = ecoRecord.vipTier || 0;
    const bonusPercent = this.getVipBonusMultiplier(guildId, vipTier, 'weekly');
    const bonusReward = Math.floor(baseReward * (bonusPercent / 100));
    const reward = baseReward + bonusReward;

    const currentCoins = ecoRecord.coins || 0;
    const newCoins = currentCoins + reward;

    db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, userId, newCoins);
      db.economy.updateLoginRewards(guildId, userId, {
        dailyLastClaim: ecoRecord.dailyLastClaim,
        weeklyProgress: 0,
        monthlyProgress: ecoRecord.monthlyProgress,
        lifetimeDailyClaims: ecoRecord.lifetimeDailyClaims,
        weeklyClaimed: 1,
        monthlyClaimed: ecoRecord.monthlyClaimed
      });
      db.transactions.create(
        guildId,
        userId,
        reward,
        currentCoins,
        newCoins,
        'WEEKLY',
        'WEEKLY',
        `Weekly reward claim`
      );
    })();

    eventBus.publish('economyLog', {
      guildId,
      type: 'weekly_reward',
      userId,
      amount: reward,
      balance: newCoins
    });

    return {
      success: true,
      reward,
      newCoins
    };
  }

  claimMonthly(guildId, userId) {
    this.createAccount(guildId, userId);
    const ecoRecord = db.economy.get(guildId, userId);
    const settings = db.economySettings.get(guildId);
    const now = new Date();

    if (ecoRecord.monthlyProgress < 30) {
      return {
        success: false,
        error: 'Monthly progress must reach 30 claims.',
        monthlyProgress: ecoRecord.monthlyProgress
      };
    }

    const baseReward = settings.monthlyReward ?? 3500;
    const vipTier = ecoRecord.vipTier || 0;
    const bonusPercent = this.getVipBonusMultiplier(guildId, vipTier, 'monthly');
    const bonusReward = Math.floor(baseReward * (bonusPercent / 100));
    const reward = baseReward + bonusReward;

    const currentCoins = ecoRecord.coins || 0;
    const newCoins = currentCoins + reward;

    db.sqlite.transaction(() => {
      db.economy.updateCoins(guildId, userId, newCoins);
      db.economy.updateLoginRewards(guildId, userId, {
        dailyLastClaim: ecoRecord.dailyLastClaim,
        weeklyProgress: ecoRecord.weeklyProgress,
        monthlyProgress: 0,
        lifetimeDailyClaims: ecoRecord.lifetimeDailyClaims,
        weeklyClaimed: ecoRecord.weeklyClaimed,
        monthlyClaimed: 1
      });
      db.transactions.create(
        guildId,
        userId,
        reward,
        currentCoins,
        newCoins,
        'MONTHLY',
        'MONTHLY',
        `Monthly reward claim`
      );
    })();

    eventBus.publish('economyLog', {
      guildId,
      type: 'monthly_reward',
      userId,
      amount: reward,
      balance: newCoins
    });

    return {
      success: true,
      reward,
      newCoins
    };
  }
}

module.exports = { EconomyService: new EconomyService() };
