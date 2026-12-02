const express = require('express');
const router = express.Router({ mergeParams: true });
const { EconomyService } = require('../../plugins/economy/services/EconomyService');

// v6.21: strict integer parsing for money amounts. parseInt() silently
// truncates floats ("1.5" -> 1) and accepts junk ("12abc" -> 12); a money
// amount that is not a clean integer must be rejected, not quietly changed.
function toStrictInt(value) {
  if (value === undefined || value === null || value === '') return 0;
  if (typeof value === 'number') return Number.isInteger(value) ? value : NaN;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return parseInt(value, 10);
  return NaN;
}

// 1. GET /api/v1/guilds/:guildId/economy - Full Dashboard Aggregated Payload
router.get('/', (req, res) => {
  try {
    const { guildId } = req.params;
    const overview = EconomyService.getOverview(guildId);
    const settings = EconomyService.getSettings(guildId);
    const shop = EconomyService.listShopItems(guildId);
    const users = EconomyService.listGuildUsers(guildId, '', 10, 0);
    const transactions = EconomyService.getRecentTransactions(guildId, 20);

    res.json({
      success: true,
      guildId,
      overview,
      settings,
      shop,
      users,
      transactions
    });
  } catch (err) {
    console.error('[API Economy] GET / error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch economy overview' });
  }
});

// 2. GET /api/v1/guilds/:guildId/economy/overview
router.get('/overview', (req, res) => {
  try {
    const { guildId } = req.params;
    const overview = EconomyService.getOverview(guildId);
    res.json({ success: true, overview });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch overview' });
  }
});

// 3. GET /api/v1/guilds/:guildId/economy/settings & POST /settings
router.get('/settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const settings = EconomyService.getSettings(guildId);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch settings' });
  }
});

router.post('/settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const body = req.body || {};
    const updated = EconomyService.updateSettings(guildId, body);
    res.json({ success: true, settings: updated });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update settings' });
  }
});

// 4. Shop Management Endpoints
router.get('/shop', (req, res) => {
  try {
    const { guildId } = req.params;
    const items = EconomyService.listShopItems(guildId);
    res.json({ success: true, items });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch shop items' });
  }
});

router.post('/shop', (req, res) => {
  try {
    const { guildId } = req.params;
    const itemData = req.body || {};
    if (!itemData.name) {
      return res.status(400).json({ success: false, error: 'Item name is required' });
    }
    const item = EconomyService.createShopItem(guildId, itemData);
    res.json({ success: true, item });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to create shop item' });
  }
});

router.put('/shop/:itemId', (req, res) => {
  try {
    const { guildId, itemId } = req.params;
    const updates = req.body || {};
    const item = EconomyService.updateShopItem(guildId, itemId, updates);
    res.json({ success: true, item });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update shop item' });
  }
});

router.delete('/shop/:itemId', (req, res) => {
  try {
    const { guildId, itemId } = req.params;
    const deleted = EconomyService.deleteShopItem(guildId, itemId);
    res.json({ success: true, deleted });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to delete shop item' });
  }
});

// 5. User Economy Endpoints
router.get('/users', (req, res) => {
  try {
    const { guildId } = req.params;
    const q = req.query.q || '';
    const limit = parseInt(req.query.limit || '50', 10);
    const offset = parseInt(req.query.offset || '0', 10);

    const result = EconomyService.listGuildUsers(guildId, q, limit, offset);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch users' });
  }
});

router.get('/users/:userId', (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const profile = EconomyService.getUserProfile(guildId, userId);
    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch user profile' });
  }
});

router.post('/users/:userId/add-money', (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const { wallet = 0, bank = 0, reason = 'Admin added funds' } = req.body || {};
    // v6.20: same 1,000,000 cap as the /eco command — the service-level
    // max is 999 trillion, so validate at this admin entry point.
    // v6.21: parseInt() silently truncated floats (1.5 -> 1), so validate
    // the raw value is an integer first — a float must be rejected, not
    // quietly rounded down.
    const w = toStrictInt(wallet);
    const b = toStrictInt(bank);
    if (!Number.isInteger(w) || !Number.isInteger(b) || Math.abs(w) > 1000000 || Math.abs(b) > 1000000) {
      return res.status(400).json({ success: false, error: 'wallet/bank must be integers between -1,000,000 and 1,000,000.' });
    }
    const profile = EconomyService.adminAddMoney(guildId, userId, w, b, reason);
    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to add money' });
  }
});

router.post('/users/:userId/remove-money', (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const { wallet = 0, bank = 0, reason = 'Admin removed funds' } = req.body || {};
    const w = toStrictInt(wallet);
    const b = toStrictInt(bank);
    if (!Number.isInteger(w) || !Number.isInteger(b) || Math.abs(w) > 1000000 || Math.abs(b) > 1000000) {
      return res.status(400).json({ success: false, error: 'wallet/bank must be integers between -1,000,000 and 1,000,000.' });
    }
    const profile = EconomyService.adminRemoveMoney(guildId, userId, w, b, reason);
    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to remove money' });
  }
});

router.post('/users/:userId/reset', (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const profile = EconomyService.adminResetUser(guildId, userId);
    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to reset user' });
  }
});

router.post('/users/:userId/give-item', async (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const { itemId, quantity = 1 } = req.body || {};
    if (!itemId) {
      return res.status(400).json({ success: false, error: 'itemId is required' });
    }
    // v6.21: a SHOP item must go through real delivery (role, VIP tier +
    // badge, temp-role expiry) — the old path only added an inventory row,
    // so a dashboard-given VIP never actually gave the role. Non-shop
    // inventory items (e.g. badge:xxx) still use the plain upsert below.
    const shopItem = EconomyService.listShopItems(guildId).find(i => i.id === itemId || i.itemId === itemId);
    if (shopItem) {
      const result = await EconomyService.giveShopItem(guildId, userId, shopItem.id, 'dashboard', 'Dashboard give');
      const profile = EconomyService.getUserProfile(guildId, userId);
      return res.json({
        success: true,
        profile,
        delivery: {
          status: result.status,
          orderId: result.order ? result.order.id : null,
          requiresApproval: result.requiresApproval,
          deliveryError: result.deliveryError || null
        }
      });
    }
    const profile = EconomyService.adminGiveItem(guildId, userId, itemId, parseInt(quantity, 10));
    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to give item' });
  }
});

router.post('/users/:userId/remove-item', (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const { itemId, quantity = 1 } = req.body || {};
    if (!itemId) {
      return res.status(400).json({ success: false, error: 'itemId is required' });
    }
    const profile = EconomyService.adminRemoveItem(guildId, userId, itemId, parseInt(quantity, 10));
    res.json({ success: true, profile });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to remove item' });
  }
});

// 6. Transaction Feed
router.get('/transactions', (req, res) => {
  try {
    const { guildId } = req.params;
    const limit = parseInt(req.query.limit || '50', 10);
    const transactions = EconomyService.getRecentTransactions(guildId, limit);
    res.json({ success: true, transactions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch transactions' });
  }
});

// 7. Category Management Endpoints
router.get('/categories', (req, res) => {
  try {
    const { guildId } = req.params;
    const categories = EconomyService.listCategories(guildId);
    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch categories' });
  }
});

router.post('/categories', (req, res) => {
  try {
    const { guildId } = req.params;
    const body = req.body || {};
    if (!body.name) {
      return res.status(400).json({ success: false, error: 'Category name is required' });
    }
    const category = EconomyService.createCategory(guildId, body);
    res.json({ success: true, category });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to create category' });
  }
});

router.put('/categories/:categoryId', (req, res) => {
  try {
    const { guildId, categoryId } = req.params;
    const body = req.body || {};
    const category = EconomyService.updateCategory(guildId, categoryId, body);
    res.json({ success: true, category });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to update category' });
  }
});

router.delete('/categories/:categoryId', (req, res) => {
  try {
    const { guildId, categoryId } = req.params;
    const deleted = EconomyService.deleteCategory(guildId, categoryId);
    res.json({ success: true, deleted });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to delete category' });
  }
});

router.post('/categories/reorder', (req, res) => {
  try {
    const { guildId } = req.params;
    const { orderedIds } = req.body || {};
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ success: false, error: 'orderedIds must be an array' });
    }
    const categories = EconomyService.reorderCategories(guildId, orderedIds);
    res.json({ success: true, categories });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to reorder categories' });
  }
});

// 8. Order Management Endpoints
router.get('/orders', (req, res) => {
  try {
    const { guildId } = req.params;
    const { status = null, q = '', limit = '50', offset = '0' } = req.query;
    const result = EconomyService.listOrders(guildId, {
      status,
      searchQuery: q,
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10)
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch orders' });
  }
});

router.get('/orders/:orderId', (req, res) => {
  try {
    const { guildId, orderId } = req.params;
    const order = EconomyService.getOrderDetails(guildId, orderId);
    if (!order) {
      return res.status(404).json({ success: false, error: 'Order not found' });
    }
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch order details' });
  }
});

router.post('/orders/:orderId/approve', async (req, res) => {
  try {
    const { guildId, orderId } = req.params;
    const { adminId = 'DashboardAdmin' } = req.body || {};
    const order = await EconomyService.approveOrder(guildId, orderId, adminId);
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to approve order' });
  }
});

router.post('/orders/:orderId/reject', (req, res) => {
  try {
    const { guildId, orderId } = req.params;
    const { adminId = 'DashboardAdmin', reason = 'Rejected by administrator' } = req.body || {};
    const order = EconomyService.rejectOrder(guildId, orderId, adminId, reason);
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to reject order' });
  }
});

router.post('/orders/:orderId/refund', (req, res) => {
  try {
    const { guildId, orderId } = req.params;
    const { adminId = 'DashboardAdmin', reason = 'Refunded by administrator' } = req.body || {};
    const order = EconomyService.refundOrder(guildId, orderId, adminId, reason);
    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to refund order' });
  }
});

// 9. Store Audit Logs & User Order History
router.get('/audit-logs', (req, res) => {
  try {
    const { guildId } = req.params;
    const limit = parseInt(req.query.limit || '50', 10);
    const logs = EconomyService.getStoreAuditLogs(guildId, limit);
    res.json({ success: true, logs });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch audit logs' });
  }
});

router.get('/users/:userId/history', (req, res) => {
  try {
    const { guildId, userId } = req.params;
    const history = EconomyService.getUserPurchaseHistory(guildId, userId);
    res.json({ success: true, ...history });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch user purchase history' });
  }
});

// ─── Economy Activity Feed Settings ────────────────────────────────────────

/**
 * GET /api/v1/guilds/:guildId/economy/activity-feed
 * Returns the current activity feed channel and enabled state.
 */
router.get('/activity-feed', (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const db = container.has('db') ? container.resolve('db') : require('../../utils/database');
    const config = db.guildConfigs.get(guildId);
    res.json({
      success: true,
      activityFeed: {
        economyActivityChannel: config.economyActivityChannel || null,
        economyActivityFeedEnabled: config.economyActivityFeedEnabled !== false,
        economyActivityAutoRepost: !!config.economyActivityAutoRepost,
        economyActivityRepostThreshold: config.economyActivityRepostThreshold !== undefined ? config.economyActivityRepostThreshold : 25,
        economyActivityDeletePrevious: !!config.economyActivityDeletePrevious
      }
    });
  } catch (err) {
    console.error('[API Economy] GET /activity-feed error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch activity feed settings' });
  }
});

/**
 * POST /api/v1/guilds/:guildId/economy/activity-feed
 * Body: { economyActivityChannel?: string|null, economyActivityFeedEnabled?: boolean, economyActivityAutoRepost?: boolean, economyActivityRepostThreshold?: number, economyActivityDeletePrevious?: boolean }
 * Updates the activity feed settings.
 */
router.post('/activity-feed', (req, res) => {
  try {
    const { guildId } = req.params;
    const {
      economyActivityChannel,
      economyActivityFeedEnabled,
      economyActivityAutoRepost,
      economyActivityRepostThreshold,
      economyActivityDeletePrevious
    } = req.body || {};
    const container = require('../../utils/container');
    const db = container.has('db') ? container.resolve('db') : require('../../utils/database');

    const updates = {};
    if (economyActivityChannel !== undefined) updates.economyActivityChannel = economyActivityChannel || null;
    if (economyActivityFeedEnabled !== undefined) updates.economyActivityFeedEnabled = !!economyActivityFeedEnabled;
    if (economyActivityAutoRepost !== undefined) updates.economyActivityAutoRepost = !!economyActivityAutoRepost;
    if (economyActivityRepostThreshold !== undefined) updates.economyActivityRepostThreshold = parseInt(economyActivityRepostThreshold) || 25;
    if (economyActivityDeletePrevious !== undefined) updates.economyActivityDeletePrevious = !!economyActivityDeletePrevious;

    const updated = db.guildConfigs.update(guildId, updates);
    res.json({
      success: true,
      activityFeed: {
        economyActivityChannel: updated.economyActivityChannel || null,
        economyActivityFeedEnabled: updated.economyActivityFeedEnabled !== false,
        economyActivityAutoRepost: !!updated.economyActivityAutoRepost,
        economyActivityRepostThreshold: updated.economyActivityRepostThreshold !== undefined ? updated.economyActivityRepostThreshold : 25,
        economyActivityDeletePrevious: !!updated.economyActivityDeletePrevious
      }
    });
  } catch (err) {
    console.error('[API Economy] POST /activity-feed error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to update activity feed settings' });
  }
});

// ─── Shop Activity settings ────────────────────────────────────────

/**
 * GET /api/v1/guilds/:guildId/economy/shop-settings
 */
router.get('/shop-settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const db = container.has('db') ? container.resolve('db') : require('../../utils/database');
    const settings = db.shopSettings.get(guildId);
    res.json({ success: true, settings });
  } catch (err) {
    console.error('[API Economy] GET /shop-settings error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch shop settings' });
  }
});

/**
 * POST /api/v1/guilds/:guildId/economy/shop-settings
 */
router.post('/shop-settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const db = container.has('db') ? container.resolve('db') : require('../../utils/database');
    const body = req.body || {};
    const updated = db.shopSettings.update(guildId, body);
    res.json({ success: true, settings: updated });
  } catch (err) {
    console.error('[API Economy] POST /shop-settings error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to update shop settings' });
  }
});

// ─── VIP Settings ──────────────────────────────────────────────────

/**
 * GET /api/v1/guilds/:guildId/economy/vip-settings
 */
router.get('/vip-settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const db = container.has('db') ? container.resolve('db') : require('../../utils/database');
    const settings = db.vipSettings.get(guildId);
    res.json({ success: true, settings });
  } catch (err) {
    console.error('[API Economy] GET /vip-settings error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to fetch VIP settings' });
  }
});

/**
 * POST /api/v1/guilds/:guildId/economy/vip-settings
 */
router.post('/vip-settings', (req, res) => {
  try {
    const { guildId } = req.params;
    const container = require('../../utils/container');
    const db = container.has('db') ? container.resolve('db') : require('../../utils/database');
    const body = req.body || {};
    const updated = db.vipSettings.update(guildId, body);
    res.json({ success: true, settings: updated });
  } catch (err) {
    console.error('[API Economy] POST /vip-settings error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to update VIP settings' });
  }
});

module.exports = router;

