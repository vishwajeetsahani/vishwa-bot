import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import {
  Coins, Sparkles, Settings as SettingsIcon, ShoppingBag, Users, BarChart3,
  History, Save, Plus, Edit2, Trash2, Search, RotateCcw, Award, ShieldAlert,
  ArrowUpRight, ArrowDownRight, Package, CheckCircle2, AlertCircle, RefreshCw, DollarSign,
  FolderPlus, FileText, CheckCircle, XCircle, Eye, EyeOff, Layers, Tag, ChevronUp,
  ChevronDown, Clock, CreditCard, AlertTriangle, ShieldCheck, Bell, Map
} from 'lucide-react';
import QuestManager from '../components/QuestManager';
import EmojiRenderer from '../components/EmojiRenderer';
import { formatCurrency, formatCurrencyText } from '../utils/currency';

const renderShopIcon = (icon) => {
  if (!icon) return '📦';

  // Check if it's a custom Discord emoji
  const customEmojiMatch = icon.match(/^<(a?):([a-zA-Z0-9_~]+):([0-9]+)>$/);
  if (customEmojiMatch) {
    const isAnimated = customEmojiMatch[1] === 'a';
    const emojiId = customEmojiMatch[3];
    const ext = isAnimated ? 'gif' : 'png';
    return (
      <img
        src={`https://cdn.discordapp.com/emojis/${emojiId}.${ext}?size=96`}
        alt="Shop Item Icon"
        className="w-8 h-8 object-contain"
        onError={(e) => {
          e.target.onerror = null;
          e.target.style.display = 'none';
          // Show placeholder if it fails to load
          const parent = e.target.parentElement;
          if (parent) {
            parent.innerText = '📦';
          }
        }}
      />
    );
  }

  // Check if it's a valid Unicode emoji
  const emojiRegex = /[\u00a9\u00ae\u2000-\u3300\ud83c\ud000-\udfff\ud83d\ud000-\udfff\ud83e\ud000-\udfff]/u;
  if (emojiRegex.test(icon)) {
    return icon;
  }

  // If it's invalid text, show placeholder
  return '📦';
};

export default function Economy() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Activity Feed State
  const [activityFeed, setActivityFeed] = useState({
    economyActivityChannel: '',
    economyActivityFeedEnabled: true
  });
  const [savingActivityFeed, setSavingActivityFeed] = useState(false);
  
  // Shop Settings State
  const [shopSettings, setShopSettings] = useState({
    publicPurchaseFeed: false,
    purchaseFeedChannel: '',
    purchaseFeedStyle: 'embed',
    showPurchaserName: true,
    showPurchasedItem: true,
    mentionPurchaser: false,
    includeTimestamp: true,
    autoShopRefresh: false,
    shopRefreshMode: 'purchases',
    purchaseThreshold: 20,
    refreshInterval: '30m',
    deletePreviousBoard: false,
    pinLatestBoard: true,
    maxPurchaseMessages: 100
  });
  const [savingShopSettings, setSavingShopSettings] = useState(false);
  const [channels, setChannels] = useState([]);

  // Core Data States
  const [overview, setOverview] = useState(null);
  const [settings, setSettings] = useState({
    enabled: true,
    currencyName: 'Coins',
    currencySymbol: '🪙',
    startingBalance: 100,
    dailyReward: 250,
    weeklyReward: 1000,
    monthlyReward: 5000,
    maxWallet: 1000000,
    maxBank: 5000000,
    purchaseLogChannelId: '',
    adminAlertChannelId: '',
    notifyServerOwner: true,
    notifyBuyer: true,
    enablePurchaseLogs: true
  });
  const [shopItems, setShopItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [orders, setOrders] = useState([]);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [transactions, setTransactions] = useState([]);

  // Category State & Modal
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [categoryForm, setCategoryForm] = useState({
    name: '', description: '', icon: '📦', color: '#6366f1', displayOrder: 0, isHidden: false, enabled: true
  });

  // Orders Filter & Action Modal
  const [orderFilter, setOrderFilter] = useState('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [orderActionModal, setOrderActionModal] = useState(null); // 'approve', 'reject', 'refund', 'view'
  const [orderActionForm, setOrderActionForm] = useState({ reason: '' });

  // Shop Item Modal State (All 23 Fields Supported)
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    category: 'General',
    categoryId: '',
    rewardType: 'role',
    price: 100,
    image: '',
    thumbnail: '',
    description: '',
    roleId: '',
    duration: 0,
    stock: -1,
    unlimitedStock: true,
    isFeatured: false,
    isHidden: false,
    limitedTime: false,
    startDate: '',
    endDate: '',
    rarity: 'Common',
    badge: '',
    refundAllowed: true,
    requiresApproval: false,
    adminNotes: '',
    sku: ''
  });

  // User Profile & History State
  const [selectedUser, setSelectedUser] = useState(null);
  const [userPurchaseHistory, setUserPurchaseHistory] = useState([]);
  const [userModalTab, setUserModalTab] = useState('profile'); // 'profile', 'history'
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [userActionModal, setUserActionModal] = useState(null);
  const [userActionForm, setUserActionForm] = useState({ wallet: 0, bank: 0, reason: '', itemId: '', quantity: 1 });

  // Fetch full Economy Dashboard payload
  const fetchEconomyData = async (showRefreshSpinner = false) => {
    if (!selectedGuild) return;
    try {
      if (showRefreshSpinner) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);

      const res = await api.get(`/guilds/${selectedGuild.id}/economy`);
      if (res.data.success) {
        if (res.data.overview) setOverview(res.data.overview);
        if (res.data.settings) setSettings(res.data.settings);
        if (res.data.shop) setShopItems(res.data.shop);
        if (res.data.users && res.data.users.users) setUsers(res.data.users.users);
        if (res.data.transactions) setTransactions(res.data.transactions);
      }

      // Fetch Categories & Orders in parallel
      fetchCategories();
      fetchOrders();
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to load economy data';
      setErrorMsg(msg);
      addToast(msg, 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const fetchCategories = async () => {
    if (!selectedGuild) return;
    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/economy/categories`);
      if (res.data.success) {
        setCategories(res.data.categories || []);
      }
    } catch (err) {
      console.error('Failed to fetch categories:', err);
    }
  };

  const fetchOrders = async () => {
    if (!selectedGuild) return;
    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/economy/orders?status=${orderFilter}&q=${encodeURIComponent(orderSearch)}`);
      if (res.data.success) {
        setOrders(res.data.orders || []);
      }
    } catch (err) {
      console.error('Failed to fetch orders:', err);
    }
  };

  useEffect(() => {
    fetchEconomyData();
    fetchActivityFeedSettings();
    fetchShopSettings();
    fetchChannels();
  }, [selectedGuild]);

  const fetchActivityFeedSettings = async () => {
    if (!selectedGuild) return;
    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/economy/activity-feed`);
      if (res.data.success && res.data.activityFeed) {
        setActivityFeed({
          economyActivityChannel: res.data.activityFeed.economyActivityChannel || '',
          economyActivityFeedEnabled: res.data.activityFeed.economyActivityFeedEnabled !== false
        });
      }
    } catch (err) {
      console.error('[ActivityFeed] Failed to load settings:', err);
    }
  };

  const handleSaveActivityFeed = async () => {
    try {
      setSavingActivityFeed(true);
      const payload = {
        economyActivityChannel: activityFeed.economyActivityChannel?.trim() || null,
        economyActivityFeedEnabled: activityFeed.economyActivityFeedEnabled
      };
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/activity-feed`, payload);
      if (res.data.success) {
        addToast('✔ Activity Feed settings saved', 'success');
        if (res.data.activityFeed) {
          setActivityFeed({
            economyActivityChannel: res.data.activityFeed.economyActivityChannel || '',
            economyActivityFeedEnabled: res.data.activityFeed.economyActivityFeedEnabled !== false
          });
        }
      } else {
        addToast(res.data.error || 'Failed to save activity feed settings', 'error');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save activity feed settings', 'error');
    } finally {
      setSavingActivityFeed(false);
    }
  };

  const fetchShopSettings = async () => {
    if (!selectedGuild) return;
    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/economy/shop-settings`);
      if (res.data.success && res.data.settings) {
        setShopSettings(res.data.settings);
      }
    } catch (err) {
      console.error('[ShopSettings] Failed to fetch shop settings:', err);
    }
  };

  const fetchChannels = async () => {
    if (!selectedGuild) return;
    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/channels`);
      if (res.data.success) {
        setChannels(res.data.channels || []);
      }
    } catch (err) {
      console.error('Failed to fetch channels:', err);
    }
  };

  const handleSaveShopSettings = async () => {
    try {
      setSavingShopSettings(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/shop-settings`, shopSettings);
      if (res.data.success) {
        addToast('✔ Shop Activity settings saved successfully!', 'success');
        setShopSettings(res.data.settings);
      } else {
        addToast(res.data.error || 'Failed to save shop settings', 'error');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save shop settings', 'error');
    } finally {
      setSavingShopSettings(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [orderFilter, orderSearch]);

  // System Toggle & Settings
  const handleToggleEnabled = async (newVal) => {
    const updatedSettings = { ...settings, enabled: newVal };
    setSettings(updatedSettings);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/settings`, { enabled: newVal });
      if (res.data.success) {
        addToast(`Economy system ${newVal ? 'Enabled' : 'Disabled'}`, 'success');
        if (overview) setOverview({ ...overview, enabled: newVal });
      }
    } catch (err) {
      addToast('Failed to update system state', 'error');
    }
  };

  const handleSaveSettings = async () => {
    try {
      setSavingSettings(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      const res = await api.post(`/guilds/${selectedGuild.id}/economy/settings`, settings);
      if (res.data.success) {
        setSettings(res.data.settings);
        setSuccessMsg('✔ Economy settings saved successfully!');
        addToast('✔ Economy settings saved', 'success');
      } else {
        setErrorMsg(res.data.error || 'Failed to save settings');
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to save settings';
      setErrorMsg(msg);
      addToast(msg, 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  // Category Actions
  const handleOpenCategoryModal = (cat = null) => {
    if (cat) {
      setEditingCategory(cat);
      setCategoryForm({
        name: cat.name,
        description: cat.description || '',
        icon: cat.icon || '📦',
        color: cat.color || '#6366f1',
        displayOrder: cat.displayOrder || 0,
        isHidden: !!cat.isHidden,
        enabled: cat.enabled !== undefined ? !!cat.enabled : true
      });
    } else {
      setEditingCategory(null);
      setCategoryForm({
        name: '', description: '', icon: '📦', color: '#6366f1', displayOrder: categories.length, isHidden: false, enabled: true
      });
    }
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategory = async () => {
    try {
      if (!categoryForm.name.trim()) {
        addToast('Category name is required', 'error');
        return;
      }
      if (editingCategory) {
        const res = await api.put(`/guilds/${selectedGuild.id}/economy/categories/${editingCategory.id}`, categoryForm);
        if (res.data.success) {
          addToast('✔ Category updated', 'success');
          setIsCategoryModalOpen(false);
          fetchCategories();
        }
      } else {
        const res = await api.post(`/guilds/${selectedGuild.id}/economy/categories`, categoryForm);
        if (res.data.success) {
          addToast('✔ Category created', 'success');
          setIsCategoryModalOpen(false);
          fetchCategories();
        }
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save category', 'error');
    }
  };

  const handleDeleteCategory = async (catId) => {
    if (!window.confirm('Delete this category? Items attached will revert to General.')) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/economy/categories/${catId}`);
      if (res.data.success) {
        addToast('✔ Category deleted', 'success');
        fetchCategories();
      }
    } catch (err) {
      addToast('Failed to delete category', 'error');
    }
  };

  const handleCreateCategoryPresets = async () => {
    const presets = [
      { name: 'Roles', icon: '🛡️', color: '#3b82f6', description: 'Discord Role Rewards & Privileges' },
      { name: 'Digital Rewards', icon: '🎁', color: '#ec4899', description: 'Digital Downloads & Coupon Codes' },
      { name: 'Premium', icon: '💎', color: '#8b5cf6', description: 'VIP Passes & Exclusive Perks' },
      { name: 'Cosmetics', icon: '🎨', color: '#f59e0b', description: 'Custom Badges & Titles' },
      { name: 'Event Rewards', icon: '🎟️', color: '#10b981', description: 'Special Event & Seasonal Rewards' },
      { name: 'Bundles', icon: '📦', color: '#6366f1', description: 'Discounted Item Bundles' }
    ];

    try {
      for (const p of presets) {
        await api.post(`/guilds/${selectedGuild.id}/economy/categories`, p);
      }
      addToast('✔ Preset categories created', 'success');
      fetchCategories();
    } catch (err) {
      addToast('Failed to create preset categories', 'error');
    }
  };

  // Order Actions
  const handleApproveOrder = async (orderId) => {
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/orders/${orderId}/approve`, { adminId: 'DashboardAdmin' });
      if (res.data.success) {
        addToast('✔ Order approved and reward granted!', 'success');
        setOrderActionModal(null);
        fetchOrders();
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to approve order', 'error');
    }
  };

  const handleRejectOrder = async () => {
    if (!selectedOrder) return;
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/orders/${selectedOrder.id}/reject`, {
        adminId: 'DashboardAdmin',
        reason: orderActionForm.reason || 'Rejected by administrator'
      });
      if (res.data.success) {
        addToast('✔ Order rejected and coins refunded', 'success');
        setOrderActionModal(null);
        fetchOrders();
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to reject order', 'error');
    }
  };

  const handleRefundOrder = async () => {
    if (!selectedOrder) return;
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/orders/${selectedOrder.id}/refund`, {
        adminId: 'DashboardAdmin',
        reason: orderActionForm.reason || 'Refunded by administrator'
      });
      if (res.data.success) {
        addToast('✔ Order refunded successfully', 'success');
        setOrderActionModal(null);
        fetchOrders();
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to refund order', 'error');
    }
  };

  // Shop Item Actions (Full 23 Fields)
  const handleOpenItemModal = (item = null) => {
    if (item) {
      setEditingItem(item);
      setItemForm({
        name: item.name,
        category: item.category || 'General',
        categoryId: item.categoryId || '',
        rewardType: item.rewardType || 'role',
        price: item.price,
        image: item.image || '',
        thumbnail: item.thumbnail || '',
        description: item.description || '',
        roleId: item.roleId || '',
        duration: item.duration || 0,
        stock: item.stock !== undefined ? item.stock : -1,
        unlimitedStock: item.unlimitedStock !== undefined ? !!item.unlimitedStock : (item.stock === -1),
        isFeatured: !!item.isFeatured,
        isHidden: !!item.isHidden,
        limitedTime: !!item.limitedTime,
        startDate: item.startDate || '',
        endDate: item.endDate || '',
        rarity: item.rarity || 'Common',
        badge: item.badge || '',
        refundAllowed: item.refundAllowed !== undefined ? !!item.refundAllowed : true,
        requiresApproval: !!item.requiresApproval,
        adminNotes: item.adminNotes || '',
        sku: item.sku || ''
      });
    } else {
      setEditingItem(null);
      setItemForm({
        name: '', category: 'General', categoryId: '', rewardType: 'role', price: 100,
        image: '', thumbnail: '', description: '', roleId: '', duration: 0, stock: -1,
        unlimitedStock: true, isFeatured: false, isHidden: false, limitedTime: false,
        startDate: '', endDate: '', rarity: 'Common', badge: '', refundAllowed: true,
        requiresApproval: false, adminNotes: '', sku: ''
      });
    }
    setIsItemModalOpen(true);
  };

  const handleSaveItem = async () => {
    try {
      if (!itemForm.name.trim()) {
        addToast('Item name is required', 'error');
        return;
      }
      if (editingItem) {
        const res = await api.put(`/guilds/${selectedGuild.id}/economy/shop/${editingItem.id}`, itemForm);
        if (res.data.success) {
          addToast('✔ Shop item updated', 'success');
          setIsItemModalOpen(false);
          fetchEconomyData(true);
        }
      } else {
        const res = await api.post(`/guilds/${selectedGuild.id}/economy/shop`, itemForm);
        if (res.data.success) {
          addToast('✔ Shop item created', 'success');
          setIsItemModalOpen(false);
          fetchEconomyData(true);
        }
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save shop item', 'error');
    }
  };

  const handleDeleteItem = async (itemId) => {
    if (!window.confirm('Are you sure you want to delete this item from the shop?')) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/economy/shop/${itemId}`);
      if (res.data.success) {
        addToast('✔ Item deleted', 'success');
        fetchEconomyData(true);
      }
    } catch (err) {
      addToast('Failed to delete item', 'error');
    }
  };

  // User Details & Admin Action Modals
  const handleOpenUserModal = async (userId) => {
    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/economy/users/${userId}`);
      if (res.data.success) {
        setSelectedUser(res.data.profile);
        setUserModalTab('profile');
        setIsUserModalOpen(true);

        // Fetch User Purchase History
        const histRes = await api.get(`/guilds/${selectedGuild.id}/economy/users/${userId}/history`);
        if (histRes.data.success) {
          setUserPurchaseHistory(histRes.data.orders || []);
        }
      }
    } catch (err) {
      addToast('Failed to load user profile', 'error');
    }
  };

  const handleExecuteUserAction = async () => {
    if (!selectedUser) return;
    const uId = selectedUser.userId;
    try {
      let res;
      if (userActionModal === 'addMoney') {
        res = await api.post(`/guilds/${selectedGuild.id}/economy/users/${uId}/add-money`, {
          wallet: parseInt(userActionForm.wallet || '0', 10),
          bank: parseInt(userActionForm.bank || '0', 10),
          reason: userActionForm.reason || 'Admin Adjustment'
        });
      } else if (userActionModal === 'removeMoney') {
        res = await api.post(`/guilds/${selectedGuild.id}/economy/users/${uId}/remove-money`, {
          wallet: parseInt(userActionForm.wallet || '0', 10),
          bank: parseInt(userActionForm.bank || '0', 10),
          reason: userActionForm.reason || 'Admin Reduction'
        });
      } else if (userActionModal === 'reset') {
        res = await api.post(`/guilds/${selectedGuild.id}/economy/users/${uId}/reset`);
      } else if (userActionModal === 'giveItem') {
        res = await api.post(`/guilds/${selectedGuild.id}/economy/users/${uId}/give-item`, {
          itemId: userActionForm.itemId,
          quantity: parseInt(userActionForm.quantity || '1', 10)
        });
      } else if (userActionModal === 'removeItem') {
        res = await api.post(`/guilds/${selectedGuild.id}/economy/users/${uId}/remove-item`, {
          itemId: userActionForm.itemId,
          quantity: parseInt(userActionForm.quantity || '1', 10)
        });
      }

      if (res && res.data.success) {
        addToast('✔ Action executed successfully', 'success');
        setSelectedUser(res.data.profile);
        setUserActionModal(null);
        fetchEconomyData(true);
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to execute user action', 'error');
    }
  };

  const pendingOrdersCount = orders.filter(o => o.status === 'pending').length;

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-2xl mx-auto my-12 text-center glass-panel rounded-2xl">
        <AlertCircle className="w-12 h-12 text-amber-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-white">No Server Selected</h2>
        <p className="text-xs text-slate-400 mt-1">Please select a server first from Server Selection.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8 max-w-6xl mx-auto space-y-6">
        <div className="h-8 w-64 bg-slate-800 rounded-lg animate-pulse"></div>
        <div className="grid grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-800/60 rounded-2xl animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Title & Enable Switch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <Coins className="w-6 h-6 text-amber-400" /> Store & Economy Management System
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Professional marketplace management with categories, reward types, orders approval flow, anti-cheat, and purchase logs
          </p>
        </div>

        <div className="flex items-center gap-4">
          <button
            onClick={() => fetchEconomyData(true)}
            disabled={refreshing}
            className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-all"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          <div className="glass-panel px-4 py-2 rounded-xl flex items-center gap-3 border border-slate-800">
            <span className="text-xs font-semibold text-slate-300">Economy System</span>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => handleToggleEnabled(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
            </label>
          </div>
        </div>
      </div>

      {/* Error & Success Feedback Banners */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-xs text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Top Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-800">
        {[
          { id: 'overview', label: 'Overview', icon: Coins },
          { id: 'settings', label: 'Economy Settings', icon: SettingsIcon },
          { id: 'categories', label: 'Categories', icon: Layers, badge: categories.length },
          { id: 'shop', label: 'Shop Manager', icon: ShoppingBag, badge: shopItems.length },
          { id: 'quests', label: 'Quests', icon: Map },
          { id: 'orders', label: 'Orders', icon: FileText, badge: pendingOrdersCount > 0 ? `${pendingOrdersCount} Pending` : null, alert: pendingOrdersCount > 0 },
          { id: 'users', label: 'User Economy', icon: Users },
          { id: 'analytics', label: 'Analytics', icon: BarChart3 },
          { id: 'transactions', label: 'Activity Feed', icon: History },
          { id: 'shop-activity', label: 'Shop Activity', icon: ShoppingBag }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-bold shadow-lg shadow-amber-500/20'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {tab.badge && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  tab.alert ? 'bg-amber-400 text-slate-950 animate-pulse' : (isActive ? 'bg-slate-950 text-amber-400' : 'bg-slate-800 text-slate-300')
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Economy Overview */}
      {activeTab === 'overview' && overview && (
        <div className="space-y-6">
          {/* KPI Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <div className="glass-panel p-4 rounded-2xl border border-slate-800/80 space-y-1">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">Total Currency</span>
              <div className="text-xl font-extrabold text-amber-400 flex items-center gap-1 font-['Outfit']">
                <span><EmojiRenderer text={settings.currencySymbol} /></span>
                <span>{overview.totalCurrency.toLocaleString()}</span>
              </div>
              <p className="text-[10px] text-slate-500">Wallet + Bank Vaults</p>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800/80 space-y-1">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">Pending Orders</span>
              <div className="text-xl font-extrabold text-amber-500 font-['Outfit'] flex items-center gap-1.5">
                <Clock className="w-5 h-5" />
                <span>{pendingOrdersCount}</span>
              </div>
              <p className="text-[10px] text-slate-500">Requires Admin Approval</p>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800/80 space-y-1">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">Categories</span>
              <div className="text-xl font-extrabold text-indigo-400 font-['Outfit'] flex items-center gap-1.5">
                <Layers className="w-5 h-5" />
                <span>{categories.length}</span>
              </div>
              <p className="text-[10px] text-slate-500">Active Shop Categories</p>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800/80 space-y-1">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">Total Wallets</span>
              <div className="text-xl font-extrabold text-white font-['Outfit']">
                {overview.totalWallets.toLocaleString()}
              </div>
              <p className="text-[10px] text-slate-500">Active economy accounts</p>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800/80 space-y-1">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">Daily Claims</span>
              <div className="text-xl font-extrabold text-emerald-400 font-['Outfit']">
                {overview.dailyClaims.toLocaleString()}
              </div>
              <p className="text-[10px] text-slate-500">Active streaks</p>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800/80 space-y-1">
              <span className="text-[11px] text-slate-400 font-semibold uppercase tracking-wider">System Status</span>
              <div className={`text-base font-bold flex items-center gap-1.5 font-['Outfit'] ${overview.enabled ? 'text-emerald-400' : 'text-rose-400'}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${overview.enabled ? 'bg-emerald-400 animate-pulse' : 'bg-rose-500'}`} />
                {overview.enabled ? 'Active' : 'Disabled'}
              </div>
              <p className="text-[10px] text-slate-500">{overview.currencyName} ({overview.currencySymbol})</p>
            </div>
          </div>

          {/* Quick Management Shortcuts */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            <div className="glass-panel p-6 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                <SettingsIcon className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-white text-sm">Economy Configuration</h3>
              <p className="text-xs text-slate-400">Set daily rewards, starting balances, currency symbols, and notification channels.</p>
              <button
                onClick={() => setActiveTab('settings')}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-amber-400 rounded-xl text-xs font-semibold transition-all"
              >
                Configure Settings →
              </button>
            </div>

            <div className="glass-panel p-6 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-white text-sm">Category Manager</h3>
              <p className="text-xs text-slate-400">Organize store items into custom categories with custom icons and colors.</p>
              <button
                onClick={() => setActiveTab('categories')}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-indigo-400 rounded-xl text-xs font-semibold transition-all"
              >
                Manage Categories ({categories.length}) →
              </button>
            </div>

            <div className="glass-panel p-6 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-white text-sm">Server Shop Manager</h3>
              <p className="text-xs text-slate-400">Create items, select reward types (Roles, Coupons, Downloads), and stock.</p>
              <button
                onClick={() => setActiveTab('shop')}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 rounded-xl text-xs font-semibold transition-all"
              >
                Manage Shop ({shopItems.length}) →
              </button>
            </div>

            <div className="glass-panel p-6 rounded-2xl space-y-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                <FileText className="w-5 h-5" />
              </div>
              <h3 className="font-bold text-white text-sm">Store Orders</h3>
              <p className="text-xs text-slate-400">Review pending purchases, approve rewards, reject orders, or process refunds.</p>
              <button
                onClick={() => setActiveTab('orders')}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-rose-400 rounded-xl text-xs font-semibold transition-all"
              >
                Review Orders ({pendingOrdersCount} Pending) →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Economy & Store Notification Settings */}
      {activeTab === 'settings' && (
        <div className="glass-panel p-6 rounded-2xl space-y-6 max-w-4xl">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <h3 className="font-bold text-white text-base">Currency & Store Settings</h3>
              <p className="text-xs text-slate-400">Customize currency branding, reward amounts, and purchase notification channels</p>
            </div>
            <button
              onClick={handleSaveSettings}
              disabled={savingSettings}
              className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold rounded-xl text-xs shadow-lg shadow-amber-500/20 transition-all disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>

          <div className="space-y-6">
            <h4 className="font-bold text-sm text-amber-400 flex items-center gap-2">
              <Coins className="w-4 h-4" /> Currency & Holding Limits
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Currency Name</label>
                <input
                  type="text"
                  value={settings.currencyName}
                  onChange={(e) => setSettings({ ...settings, currencyName: e.target.value })}
                  placeholder="Coins"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Currency Symbol / Emoji (Preview: <EmojiRenderer text={settings.currencySymbol} />)</label>
                <input
                  type="text"
                  value={settings.currencySymbol}
                  onChange={(e) => setSettings({ ...settings, currencySymbol: e.target.value })}
                  placeholder="🪙"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Starting Balance</label>
                <input
                  type="number"
                  value={settings.startingBalance}
                  onChange={(e) => setSettings({ ...settings, startingBalance: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Daily Reward Amount</label>
                <input
                  type="number"
                  value={settings.dailyReward}
                  onChange={(e) => setSettings({ ...settings, dailyReward: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Weekly Reward Amount</label>
                <input
                  type="number"
                  value={settings.weeklyReward}
                  onChange={(e) => setSettings({ ...settings, weeklyReward: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Monthly Reward Amount</label>
                <input
                  type="number"
                  value={settings.monthlyReward}
                  onChange={(e) => setSettings({ ...settings, monthlyReward: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Max Wallet Cap</label>
                <input
                  type="number"
                  value={settings.maxWallet}
                  onChange={(e) => setSettings({ ...settings, maxWallet: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Max Bank Vault Cap</label>
                <input
                  type="number"
                  value={settings.maxBank}
                  onChange={(e) => setSettings({ ...settings, maxBank: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <hr className="border-slate-800 my-6" />

            <h4 className="font-bold text-sm text-indigo-400 flex items-center gap-2">
              <Bell className="w-4 h-4" /> Purchase Notifications & Admin Alert Channels
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Purchase Log Channel ID</label>
                <input
                  type="text"
                  value={settings.purchaseLogChannelId || ''}
                  onChange={(e) => setSettings({ ...settings, purchaseLogChannelId: e.target.value })}
                  placeholder="Channel ID (e.g. 123456789012345678)"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Administrator Alert Channel ID (For Manual Approvals)</label>
                <input
                  type="text"
                  value={settings.adminAlertChannelId || ''}
                  onChange={(e) => setSettings({ ...settings, adminAlertChannelId: e.target.value })}
                  placeholder="Channel ID with Approve/Reject buttons"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60">
                <div>
                  <span className="text-xs font-semibold text-white">Enable Purchase Logs</span>
                  <p className="text-[10px] text-slate-400">Post embed logs when someone buys a store item</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.enablePurchaseLogs}
                  onChange={(e) => setSettings({ ...settings, enablePurchaseLogs: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60">
                <div>
                  <span className="text-xs font-semibold text-white">Notify Buyer</span>
                  <p className="text-[10px] text-slate-400">Send DM to buyer when order is approved/rejected</p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.notifyBuyer}
                  onChange={(e) => setSettings({ ...settings, notifyBuyer: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 cursor-pointer"
                />
              </div>
            </div>
          </div>

          <hr className="border-slate-800 my-6" />

          {/* ── Economy Activity Feed ─────────────────────────────────── */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm text-emerald-400 flex items-center gap-2">
                  <Bell className="w-4 h-4" /> Economy Activity Feed
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Posts public, privacy-safe announcements when players perform economy actions.
                  <span className="block mt-0.5 text-rose-400/80 font-semibold">Never exposes wallet, bank, amounts, or personal stats.</span>
                </p>
              </div>
              <button
                onClick={handleSaveActivityFeed}
                disabled={savingActivityFeed}
                className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold rounded-xl text-xs shadow-lg shadow-emerald-600/20 transition-all disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingActivityFeed ? 'Saving...' : 'Save Feed'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
              {/* Channel ID input */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Economy Activity Channel ID
                </label>
                <input
                  type="text"
                  id="economy-activity-channel-input"
                  value={activityFeed.economyActivityChannel}
                  onChange={(e) => setActivityFeed({ ...activityFeed, economyActivityChannel: e.target.value })}
                  placeholder="Paste Channel ID (e.g. 123456789012345678)"
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500 transition-colors"
                />
                <p className="text-[10px] text-slate-500 mt-1">The channel where public activity messages will be posted.</p>
              </div>

              {/* Enable toggle */}
              <div className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60 h-fit self-end">
                <div>
                  <span className="text-xs font-semibold text-white">Enable Activity Feed</span>
                  <p className="text-[10px] text-slate-400">When disabled, only ephemeral replies are sent to the player</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer ml-4">
                  <input
                    type="checkbox"
                    id="economy-activity-feed-toggle"
                    checked={activityFeed.economyActivityFeedEnabled}
                    onChange={(e) => setActivityFeed({ ...activityFeed, economyActivityFeedEnabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500" />
                </label>
              </div>
            </div>

            {/* Preview examples */}
            <div className="mt-2 p-4 bg-slate-900/60 border border-slate-700/40 rounded-xl space-y-1.5">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Example Feed Messages</p>
              {[
                "🎉 @User claimed today's Daily Reward!",
                "📅 @User claimed this week's reward!",
                "🌟 @User claimed this month's reward!",
                "🛒 @User purchased **Premium Role**.",
                "⚔️ @User completed **Daily Challenge**.",
                "🏆 @User reached Level **10**!"
              ].map((ex, i) => (
                <p key={i} className="text-xs text-slate-300 font-mono">{ex}</p>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Category Management */}
      {activeTab === 'categories' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-white text-base">Store Categories</h3>
              <p className="text-xs text-slate-400">Group store items into structured categories with custom icons and display orders</p>
            </div>
            <div className="flex items-center gap-3">
              {categories.length === 0 && (
                <button
                  onClick={handleCreateCategoryPresets}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-amber-400 font-semibold rounded-xl text-xs transition-all border border-amber-500/20"
                >
                  ✨ Load Preset Categories
                </button>
              )}
              <button
                onClick={() => handleOpenCategoryModal()}
                className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/20 transition-all"
              >
                <Plus className="w-4 h-4" /> Create Category
              </button>
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="p-12 text-center glass-panel rounded-2xl space-y-4">
              <Layers className="w-12 h-12 text-slate-600 mx-auto" />
              <h4 className="text-sm font-bold text-white">No Categories Configured</h4>
              <p className="text-xs text-slate-400 max-w-md mx-auto">Create custom categories or click "Load Preset Categories" above to automatically create standard store sections (Roles, Premium, Cosmetics, etc.).</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {categories.map((cat, index) => (
                <div key={cat.id} className="glass-panel p-5 rounded-2xl border border-slate-800 space-y-3 relative">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-xl"
                        style={{ backgroundColor: `${cat.color}20`, border: `1px solid ${cat.color}40` }}
                      >
                        {cat.icon || '📦'}
                      </div>
                      <div>
                        <h4 className="font-bold text-white text-sm">{cat.name}</h4>
                        <span className="text-[10px] text-slate-400 font-mono">Order: #{cat.displayOrder}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenCategoryModal(cat)}
                        className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-all"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteCategory(cat.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-slate-800 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 min-h-[32px]">{cat.description || 'No description provided.'}</p>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-800 text-xs">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${cat.enabled ? 'bg-emerald-400' : 'bg-rose-500'}`} />
                      <span className="text-[11px] text-slate-300">{cat.enabled ? 'Enabled' : 'Disabled'}</span>
                    </div>

                    {cat.isHidden ? (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center gap-1">
                        <EyeOff className="w-3 h-3" /> Hidden
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                        <Eye className="w-3 h-3" /> Visible
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Shop Manager (23 Fields Supported) */}
      {activeTab === 'shop' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-white text-base">Server Item Shop</h3>
              <p className="text-xs text-slate-400">Configure buyable items, reward types (Roles, Coupons, Downloads), pricing, and manual approval requirements</p>
            </div>
            <button
              onClick={() => handleOpenItemModal()}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/20 transition-all"
            >
              <Plus className="w-4 h-4" /> Add New Shop Item
            </button>
          </div>

          {shopItems.length === 0 ? (
            <div className="p-12 text-center glass-panel rounded-2xl space-y-3">
              <Package className="w-12 h-12 text-slate-600 mx-auto" />
              <h4 className="text-sm font-bold text-white">No Shop Items Created</h4>
              <p className="text-xs text-slate-400">Click "Add New Shop Item" above to set up your server store.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {shopItems.map((item) => (
                <div key={item.id} className="glass-panel p-5 rounded-2xl border border-slate-800 space-y-3 relative overflow-hidden">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-xl">
                        {renderShopIcon(item.icon)}
                      </div>
                      <div>
                        <h4 className="font-bold text-white text-sm flex items-center gap-1.5">
                          {item.name}
                          {item.badge && (
                            <span className="px-1.5 py-0.2 text-[9px] font-extrabold bg-amber-500 text-slate-950 rounded">
                              {item.badge}
                            </span>
                          )}
                        </h4>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-semibold border border-slate-700/60">
                            {item.category || 'General'}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-300 font-semibold border border-indigo-500/20">
                            {item.rewardType || 'role'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenItemModal(item)}
                        className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-all"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteItem(item.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-slate-800 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-400 min-h-[32px]">{item.description || 'No description provided.'}</p>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                    <span className="font-extrabold text-amber-400">
                      {formatCurrency(item.price, settings)}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Stock: {item.unlimitedStock || item.stock === -1 ? 'Unlimited' : item.stock}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(item.requiresApproval || item.rewardType === 'manual') ? (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold">
                        ⏳ Requires Approval
                      </span>
                    ) : (
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold">
                        ⚡ Instant Delivery
                      </span>
                    )}
                    {item.roleId && (
                      <span className="text-[10px] text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded border border-indigo-500/20 truncate">
                        Role ID: {item.roleId}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Orders Management (Approvals & Refunds) */}
      {activeTab === 'orders' && (
        <div className="space-y-6">
          {/* Status Pills & Search */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {[
                { id: 'all', label: 'All Orders' },
                { id: 'pending', label: '⏳ Pending', count: pendingOrdersCount },
                { id: 'approved', label: '🟢 Approved' },
                { id: 'completed', label: '✅ Completed' },
                { id: 'rejected', label: '🔴 Rejected' },
                { id: 'refunded', label: '🟡 Refunded' }
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setOrderFilter(f.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all ${
                    orderFilter === f.id
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-slate-800/80 text-slate-400 hover:text-white'
                  }`}
                >
                  <span>{f.label}</span>
                  {f.count !== undefined && f.count > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-slate-950 text-amber-400 font-extrabold text-[10px]">
                      {f.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search Order ID, User, Item..."
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
          </div>

          {/* Orders Table */}
          <div className="glass-panel rounded-2xl overflow-hidden border border-slate-800">
            {orders.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <FileText className="w-12 h-12 text-slate-600 mx-auto" />
                <h4 className="text-sm font-bold text-white">No Orders Found</h4>
                <p className="text-xs text-slate-400">There are no orders matching the current status filter.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Order ID</th>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Item Purchased</th>
                      <th className="px-4 py-3">Price</th>
                      <th className="px-4 py-3">Reward Type</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {orders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-4 py-3 font-mono font-bold text-amber-400">{ord.id}</td>
                        <td className="px-4 py-3 font-mono text-white">{ord.userId}</td>
                        <td className="px-4 py-3 font-bold text-white">{ord.itemName}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-400">
                          {formatCurrency(ord.price, settings)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20 text-[10px] font-semibold">
                            {ord.rewardType}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {ord.status === 'pending' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold border border-amber-500/30 text-[10px]">
                              ⏳ Pending
                            </span>
                          )}
                          {(ord.status === 'completed' || ord.status === 'approved') && (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-bold border border-emerald-500/30 text-[10px]">
                              🟢 Completed
                            </span>
                          )}
                          {ord.status === 'rejected' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 font-bold border border-rose-500/30 text-[10px]">
                              🔴 Rejected
                            </span>
                          )}
                          {ord.status === 'refunded' && (
                            <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-400 font-bold border border-purple-500/30 text-[10px]">
                              🟡 Refunded
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-400 text-[11px]">
                          {new Date(ord.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-3 text-right space-x-2">
                          {ord.status === 'pending' ? (
                            <>
                              <button
                                onClick={() => handleApproveOrder(ord.id)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold transition-all"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => {
                                  setSelectedOrder(ord);
                                  setOrderActionModal('reject');
                                  setOrderActionForm({ reason: '' });
                                }}
                                className="px-2.5 py-1 bg-rose-600/30 hover:bg-rose-600 text-rose-300 hover:text-white rounded-lg text-[11px] font-bold transition-all"
                              >
                                Reject
                              </button>
                            </>
                          ) : (ord.status === 'completed' || ord.status === 'approved') ? (
                            <button
                              onClick={() => {
                                setSelectedOrder(ord);
                                setOrderActionModal('refund');
                                setOrderActionForm({ reason: '' });
                              }}
                              className="px-2.5 py-1 bg-purple-600/30 hover:bg-purple-600 text-purple-300 hover:text-white rounded-lg text-[11px] font-bold transition-all"
                            >
                              Refund
                            </button>
                          ) : null}
                          <button
                            onClick={() => {
                              setSelectedOrder(ord);
                              setOrderActionModal('view');
                            }}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-[11px] font-semibold transition-all"
                          >
                            Details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: User Economy Management */}
      {activeTab === 'users' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                placeholder="Search member ID..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div className="text-xs text-slate-400">
              Total Accounts: <strong className="text-white">{users.length}</strong>
            </div>
          </div>

          <div className="glass-panel rounded-2xl overflow-hidden border border-slate-800">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">User ID</th>
                  <th className="px-4 py-3">Wallet ({settings.currencyName || 'Coins'})</th>
                  <th className="px-4 py-3">Bank Vault</th>
                  <th className="px-4 py-3">Total Net Worth</th>
                  <th className="px-4 py-3">Streak</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {users.map((u) => (
                  <tr key={u.userId} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-3 font-bold text-amber-400">#{u.rank}</td>
                    <td className="px-4 py-3 font-mono text-white">{u.userId}</td>
                    <td className="px-4 py-3">{formatCurrency(u.coins, settings)}</td>
                    <td className="px-4 py-3">{formatCurrency(u.bank, settings)}</td>
                    <td className="px-4 py-3 font-bold text-emerald-400">{formatCurrency(u.totalBalance, settings)}</td>
                    <td className="px-4 py-3">{u.streak} days</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => handleOpenUserModal(u.userId)}
                        className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-indigo-300 rounded-lg text-xs font-semibold transition-all"
                      >
                        Manage Account
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 7: Analytics */}
      {activeTab === 'analytics' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="glass-panel p-6 rounded-2xl space-y-4">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" /> Top Richest Members Leaderboard
            </h3>
            <div className="space-y-3">
              {users.slice(0, 5).map((u, i) => (
                <div key={u.userId} className="flex items-center justify-between p-3 rounded-xl bg-slate-800/50 border border-slate-700/50">
                  <div className="flex items-center gap-3">
                    <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      i === 0 ? 'bg-amber-400 text-slate-950' : (i === 1 ? 'bg-slate-300 text-slate-950' : (i === 2 ? 'bg-amber-700 text-white' : 'bg-slate-700 text-slate-300'))
                    }`}>
                      {i + 1}
                    </span>
                    <span className="font-mono text-xs text-white">{u.userId}</span>
                  </div>
                  <span className="font-bold text-amber-400 text-xs">
                    <EmojiRenderer text={settings.currencySymbol} /> {u.totalBalance.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel p-6 rounded-2xl space-y-4">
            <h3 className="font-bold text-white text-sm flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-400" /> Currency Vault Distribution
            </h3>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>Cash Wallets</span>
                  <span>{formatCurrency(overview.totalCoins, settings)}</span>
                </div>
                <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all duration-500"
                    style={{ width: `${overview.totalCurrency > 0 ? (overview.totalCoins / overview.totalCurrency) * 100 : 50}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs text-slate-300 mb-1">
                  <span>Bank Vault Reserves</span>
                  <span>{formatCurrency(overview.totalBank, settings)}</span>
                </div>
                <div className="w-full h-3 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500 transition-all duration-500"
                    style={{ width: `${overview.totalCurrency > 0 ? (overview.totalBank / overview.totalCurrency) * 100 : 50}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 8: Transactions Activity Feed */}
      {activeTab === 'transactions' && (
        <div className="glass-panel p-6 rounded-2xl space-y-4">
          <h3 className="font-bold text-white text-sm flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-400" /> Real-time Transaction Log
          </h3>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-300">
              <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">User ID</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 text-slate-400">{new Date(tx.createdAt).toLocaleString()}</td>
                    <td className="px-4 py-3 text-white">{tx.userId}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-indigo-300 border border-slate-700">
                        {tx.type}
                      </span>
                    </td>
                    <td className={`px-4 py-3 font-bold ${tx.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {tx.amount >= 0 ? '+' : ''}{tx.amount}
                    </td>
                    <td className="px-4 py-3 text-slate-400">{tx.source}</td>
                    <td className="px-4 py-3 text-slate-300">{tx.reason || 'N/A'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: Quests Manager */}
      {activeTab === 'quests' && (
        <QuestManager guildId={selectedGuild.id} />
      )}

      {/* TAB: Shop Activity Configuration */}
      {activeTab === 'shop-activity' && (
        <div className="glass-panel p-6 rounded-2xl space-y-6 max-w-4xl border border-slate-800">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <div>
              <h3 className="font-bold text-white text-base flex items-center gap-2">
                <ShoppingCart className="w-5 h-5 text-blue-400" /> Shop Activity Configuration
              </h3>
              <p className="text-xs text-slate-400">Configure public purchase feeds, board auto-refresh rules, message pinning, and cleanups</p>
            </div>
            <button
              onClick={handleSaveShopSettings}
              disabled={savingShopSettings}
              className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-blue-500 to-indigo-500 hover:from-blue-400 hover:to-indigo-400 text-white font-bold rounded-xl text-xs shadow-lg shadow-blue-500/20 transition-all disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {savingShopSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* Card 1: Public Announcement Settings */}
            <div className="space-y-4 bg-slate-905/40 p-5 rounded-2xl border border-slate-800/80">
              <h4 className="font-bold text-sm text-blue-400 flex items-center gap-2">
                📢 Purchase Feed Announcement
              </h4>

              <div className="flex items-center justify-between p-3.5 bg-slate-800/40 rounded-xl border border-slate-700/60">
                <div>
                  <span className="text-xs font-semibold text-white">Enable Public Purchase Feed</span>
                  <p className="text-[10px] text-slate-400">Send public announcements when items are purchased</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer ml-4">
                  <input
                    type="checkbox"
                    checked={shopSettings.publicPurchaseFeed}
                    onChange={(e) => setShopSettings({ ...shopSettings, publicPurchaseFeed: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-500" />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Purchase Feed Channel</label>
                <select
                  value={shopSettings.purchaseFeedChannel || ''}
                  onChange={(e) => setShopSettings({ ...shopSettings, purchaseFeedChannel: e.target.value || null })}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="">Current Shop Channel (Default)</option>
                  {channels.map(ch => (
                    <option key={ch.id} value={ch.id}>#{ch.name}</option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500 mt-1">If not selected, the current shop board channel will be used.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Message Style</label>
                <select
                  value={shopSettings.purchaseFeedStyle}
                  onChange={(e) => setShopSettings({ ...shopSettings, purchaseFeedStyle: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="simple">Simple Text Message</option>
                  <option value="embed">Rich Embed Message</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="flex items-center justify-between p-2.5 bg-slate-800/30 rounded-lg border border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                  <span>Show Purchaser Name</span>
                  <input
                    type="checkbox"
                    checked={shopSettings.showPurchaserName}
                    onChange={(e) => setShopSettings({ ...shopSettings, showPurchaserName: e.target.checked })}
                    className="w-3.5 h-3.5 accent-blue-500"
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 bg-slate-800/30 rounded-lg border border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                  <span>Show Purchased Item</span>
                  <input
                    type="checkbox"
                    checked={shopSettings.showPurchasedItem}
                    onChange={(e) => setShopSettings({ ...shopSettings, showPurchasedItem: e.target.checked })}
                    className="w-3.5 h-3.5 accent-blue-500"
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 bg-slate-800/30 rounded-lg border border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                  <span>Mention Purchaser</span>
                  <input
                    type="checkbox"
                    checked={shopSettings.mentionPurchaser}
                    onChange={(e) => setShopSettings({ ...shopSettings, mentionPurchaser: e.target.checked })}
                    className="w-3.5 h-3.5 accent-blue-500"
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 bg-slate-800/30 rounded-lg border border-slate-800 text-[11px] text-slate-300 cursor-pointer">
                  <span>Include Timestamp</span>
                  <input
                    type="checkbox"
                    checked={shopSettings.includeTimestamp}
                    onChange={(e) => setShopSettings({ ...shopSettings, includeTimestamp: e.target.checked })}
                    className="w-3.5 h-3.5 accent-blue-500"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Max Feed Messages (Pruning Limit)</label>
                <input
                  type="number"
                  value={shopSettings.maxPurchaseMessages}
                  onChange={(e) => setShopSettings({ ...shopSettings, maxPurchaseMessages: parseInt(e.target.value || '100', 10) })}
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-blue-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">Automatically deletes the oldest purchase messages when this limit is exceeded.</p>
              </div>
            </div>

            {/* Card 2: Auto Shop Board Refresh */}
            <div className="space-y-4 bg-slate-905/40 p-5 rounded-2xl border border-slate-800/80">
              <h4 className="font-bold text-sm text-indigo-400 flex items-center gap-2">
                🔄 Auto Shop Board Refresh
              </h4>

              <div className="flex items-center justify-between p-3.5 bg-slate-800/40 rounded-xl border border-slate-700/60">
                <div>
                  <span className="text-xs font-semibold text-white">Enable Auto Refresh</span>
                  <p className="text-[10px] text-slate-400">Recreate or edit the Shop Board automatically</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer ml-4">
                  <input
                    type="checkbox"
                    checked={shopSettings.autoShopRefresh}
                    onChange={(e) => setShopSettings({ ...shopSettings, autoShopRefresh: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-500" />
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Refresh Mode</label>
                <select
                  value={shopSettings.shopRefreshMode}
                  onChange={(e) => setShopSettings({ ...shopSettings, shopRefreshMode: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="purchases">After X Purchases</option>
                  <option value="interval">Time Interval</option>
                </select>
              </div>

              {shopSettings.shopRefreshMode === 'purchases' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Purchase Threshold</label>
                  <input
                    type="number"
                    value={shopSettings.purchaseThreshold}
                    onChange={(e) => setShopSettings({ ...shopSettings, purchaseThreshold: parseInt(e.target.value || '20', 10) })}
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Refreshes the Shop Board after this number of completed purchases.</p>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">Refresh Interval</label>
                  <select
                    value={shopSettings.refreshInterval}
                    onChange={(e) => setShopSettings({ ...shopSettings, refreshInterval: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="5m">5 Minutes</option>
                    <option value="10m">10 Minutes</option>
                    <option value="20m">20 Minutes</option>
                    <option value="30m">30 Minutes</option>
                    <option value="1h">1 Hour</option>
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between p-3.5 bg-slate-800/40 rounded-xl border border-slate-700/60">
                <div>
                  <span className="text-xs font-semibold text-white">Delete Previous Shop Board</span>
                  <p className="text-[10px] text-slate-400">Always delete and send a new message on refresh</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer ml-4">
                  <input
                    type="checkbox"
                    checked={shopSettings.deletePreviousBoard}
                    onChange={(e) => setShopSettings({ ...shopSettings, deletePreviousBoard: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-500" />
                </label>
              </div>

              <div className="flex items-center justify-between p-3.5 bg-slate-800/40 rounded-xl border border-slate-700/60">
                <div>
                  <span className="text-xs font-semibold text-white">Pin Latest Shop Board</span>
                  <p className="text-[10px] text-slate-400">Pin the updated/new Shop Board in the channel</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer ml-4">
                  <input
                    type="checkbox"
                    checked={shopSettings.pinLatestBoard}
                    onChange={(e) => setShopSettings({ ...shopSettings, pinLatestBoard: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-500" />
                </label>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Category Modal (Create/Edit) */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-md w-full space-y-4 border border-slate-700">
            <h3 className="font-bold text-white text-base">
              {editingCategory ? 'Edit Category' : 'Create New Category'}
            </h3>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-1">Category Name</label>
                <input
                  type="text"
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                  placeholder="e.g. Roles, Digital Rewards, Premium"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Description</label>
                <input
                  type="text"
                  value={categoryForm.description}
                  onChange={(e) => setCategoryForm({ ...categoryForm, description: e.target.value })}
                  placeholder="Short summary of this category"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Icon / Emoji</label>
                  <input
                    type="text"
                    value={categoryForm.icon}
                    onChange={(e) => setCategoryForm({ ...categoryForm, icon: e.target.value })}
                    placeholder="📦"
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Badge Color (Hex)</label>
                  <input
                    type="text"
                    value={categoryForm.color}
                    onChange={(e) => setCategoryForm({ ...categoryForm, color: e.target.value })}
                    placeholder="#6366f1"
                    className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Display Order</label>
                <input
                  type="number"
                  value={categoryForm.displayOrder}
                  onChange={(e) => setCategoryForm({ ...categoryForm, displayOrder: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={categoryForm.enabled}
                    onChange={(e) => setCategoryForm({ ...categoryForm, enabled: e.target.checked })}
                    className="w-4 h-4 accent-indigo-500"
                  />
                  <span className="text-slate-300 font-semibold">Enabled</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={categoryForm.isHidden}
                    onChange={(e) => setCategoryForm({ ...categoryForm, isHidden: e.target.checked })}
                    className="w-4 h-4 accent-indigo-500"
                  />
                  <span className="text-slate-300 font-semibold">Hide from Shop</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3">
              <button
                onClick={() => setIsCategoryModalOpen(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveCategory}
                className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold"
              >
                Save Category
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upgraded Shop Item Modal (All 23 Fields Supported) */}
      {isItemModalOpen && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-2xl w-full space-y-4 border border-slate-700 max-h-[90vh] overflow-y-auto">
            <h3 className="font-bold text-white text-base">
              {editingItem ? 'Edit Shop Item' : 'Create New Shop Item'}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="col-span-2">
                <label className="block text-slate-300 font-semibold mb-1">Item Name *</label>
                <input
                  type="text"
                  value={itemForm.name}
                  onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                  placeholder="e.g. VIP Role Pass"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Category</label>
                <select
                  value={itemForm.category}
                  onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                >
                  <option value="General">General</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Reward Type *</label>
                <select
                  value={itemForm.rewardType}
                  onChange={(e) => setItemForm({ ...itemForm, rewardType: e.target.value, requiresApproval: e.target.value === 'manual' ? true : itemForm.requiresApproval })}
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white font-semibold text-amber-400"
                >
                  <option value="role">Discord Role (Instant)</option>
                  <option value="manual">Manual Approval (Admin Review)</option>
                  <option value="coupon">Coupon Code</option>
                  <option value="digital_download">Digital Download</option>
                  <option value="temp_role">Temporary Role</option>
                  <option value="perm_role">Permanent Role</option>
                  <option value="custom_command">Custom Command</option>
                  <option value="webhook">Webhook Action</option>
                  <option value="external">External Reward Key</option>
                  <option value="custom">Future Custom Plugin</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Price (<EmojiRenderer text={settings.currencySymbol} />) *</label>
                <input
                  type="number"
                  value={itemForm.price}
                  onChange={(e) => setItemForm({ ...itemForm, price: parseInt(e.target.value || '0', 10) })}
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Internal SKU / Code</label>
                <input
                  type="text"
                  value={itemForm.sku}
                  onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })}
                  placeholder="SKU-10023"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-slate-300 font-semibold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={itemForm.description}
                  onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
                  placeholder="Full item description rendered in Discord Hub"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Icon / Emoji</label>
                <input
                  type="text"
                  value={itemForm.icon}
                  onChange={(e) => setItemForm({ ...itemForm, icon: e.target.value })}
                  placeholder="👑"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Rarity</label>
                <select
                  value={itemForm.rarity}
                  onChange={(e) => setItemForm({ ...itemForm, rarity: e.target.value })}
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                >
                  <option value="Common">Common</option>
                  <option value="Rare">Rare</option>
                  <option value="Epic">Epic</option>
                  <option value="Legendary">Legendary</option>
                  <option value="Mythic">Mythic</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Discord Role ID (If Role Reward)</label>
                <input
                  type="text"
                  value={itemForm.roleId}
                  onChange={(e) => setItemForm({ ...itemForm, roleId: e.target.value })}
                  placeholder="123456789012345678"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Badge Tag (e.g. HOT, NEW)</label>
                <input
                  type="text"
                  value={itemForm.badge}
                  onChange={(e) => setItemForm({ ...itemForm, badge: e.target.value })}
                  placeholder="HOT"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Image URL</label>
                <input
                  type="text"
                  value={itemForm.image}
                  onChange={(e) => setItemForm({ ...itemForm, image: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">Thumbnail URL</label>
                <input
                  type="text"
                  value={itemForm.thumbnail}
                  onChange={(e) => setItemForm({ ...itemForm, thumbnail: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>

              <div className="col-span-2 space-y-2 p-3 bg-slate-900/80 rounded-xl border border-slate-800">
                <span className="font-semibold text-amber-400">Settings & Approval Pipeline</span>

                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.requiresApproval}
                      onChange={(e) => setItemForm({ ...itemForm, requiresApproval: e.target.checked })}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-white font-semibold">Manual Admin Approval Required</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.unlimitedStock}
                      onChange={(e) => setItemForm({ ...itemForm, unlimitedStock: e.target.checked, stock: e.target.checked ? -1 : itemForm.stock })}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-white font-semibold">Unlimited Stock</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.refundAllowed}
                      onChange={(e) => setItemForm({ ...itemForm, refundAllowed: e.target.checked })}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-white font-semibold">Refund Allowed</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.isFeatured}
                      onChange={(e) => setItemForm({ ...itemForm, isFeatured: e.target.checked })}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-white font-semibold">Featured Item</span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemForm.isHidden}
                      onChange={(e) => setItemForm({ ...itemForm, isHidden: e.target.checked })}
                      className="w-4 h-4 accent-amber-500"
                    />
                    <span className="text-white font-semibold">Hide from Shop</span>
                  </label>
                </div>
              </div>

              <div className="col-span-2">
                <label className="block text-slate-300 font-semibold mb-1">Notes For Admin</label>
                <input
                  type="text"
                  value={itemForm.adminNotes}
                  onChange={(e) => setItemForm({ ...itemForm, adminNotes: e.target.value })}
                  placeholder="Internal instructions for handling order approvals"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-3">
              <button
                onClick={() => setIsItemModalOpen(false)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveItem}
                className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold"
              >
                Save Shop Item
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Order Action Modal (Reject / Refund / Details) */}
      {orderActionModal && selectedOrder && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-lg w-full space-y-4 border border-slate-700">
            <h3 className="font-bold text-white text-base">
              {orderActionModal === 'reject' && '❌ Reject Order'}
              {orderActionModal === 'refund' && '🟡 Refund Order'}
              {orderActionModal === 'view' && '📋 Order Details'}
            </h3>

            <div className="p-4 bg-slate-900/80 rounded-xl border border-slate-800 space-y-2 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-slate-400">Order ID:</span>
                <span className="text-amber-400 font-bold">{selectedOrder.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">User ID:</span>
                <span className="text-white">{selectedOrder.userId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Item:</span>
                <span className="text-white font-bold">{selectedOrder.itemName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Price Paid:</span>
                <span className="text-emerald-400 font-bold"><EmojiRenderer text={settings.currencySymbol} /> {selectedOrder.price}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Reward Type:</span>
                <span className="text-indigo-300">{selectedOrder.rewardType}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Status:</span>
                <span className="text-amber-400 font-bold">{selectedOrder.status}</span>
              </div>
            </div>

            {(orderActionModal === 'reject' || orderActionModal === 'refund') && (
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Reason for {orderActionModal}</label>
                <input
                  type="text"
                  value={orderActionForm.reason}
                  onChange={(e) => setOrderActionForm({ reason: e.target.value })}
                  placeholder="Enter reason sent to buyer"
                  className="w-full px-3.5 py-2 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white"
                />
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setOrderActionModal(null)}
                className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Close
              </button>
              {orderActionModal === 'reject' && (
                <button
                  onClick={handleRejectOrder}
                  className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-semibold"
                >
                  Confirm Rejection & Refund
                </button>
              )}
              {orderActionModal === 'refund' && (
                <button
                  onClick={handleRefundOrder}
                  className="px-4 py-2 bg-purple-600 text-white rounded-xl text-xs font-semibold"
                >
                  Confirm Refund
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* User Details & Action Modal */}
      {isUserModalOpen && selectedUser && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-2xl w-full space-y-5 border border-slate-700 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="font-bold text-white text-base">User Economy Profile</h3>
                <p className="font-mono text-xs text-slate-400">ID: {selectedUser.userId}</p>
              </div>
              <button
                onClick={() => setIsUserModalOpen(false)}
                className="text-slate-400 hover:text-white text-xs"
              >
                Close ✖
              </button>
            </div>

            {/* Sub-tabs in Modal */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
              <button
                onClick={() => setUserModalTab('profile')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  userModalTab === 'profile' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Profile & Admin Actions
              </button>
              <button
                onClick={() => setUserModalTab('history')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  userModalTab === 'history' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Purchase History ({userPurchaseHistory.length})
              </button>
            </div>

            {userModalTab === 'profile' ? (
              <>
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="p-3 bg-slate-800/60 rounded-xl border border-slate-700">
                    <span className="text-[10px] text-slate-400">Wallet</span>
                    <div className="font-bold text-amber-400 text-sm">
                      {formatCurrency(selectedUser.coins, settings)}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-800/60 rounded-xl border border-slate-700">
                    <span className="text-[10px] text-slate-400">Bank Vault</span>
                    <div className="font-bold text-indigo-400 text-sm">
                      {formatCurrency(selectedUser.bank, settings)}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-800/60 rounded-xl border border-slate-700">
                    <span className="text-[10px] text-slate-400">Total Net Worth</span>
                    <div className="font-bold text-emerald-400 text-sm">
                      {formatCurrency(selectedUser.totalBalance, settings)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-300">Admin Actions</span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => {
                        setUserActionModal('addMoney');
                        setUserActionForm({ wallet: 1000, bank: 0, reason: 'Admin Bonus', itemId: '', quantity: 1 });
                      }}
                      className="px-3 py-1.5 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 rounded-lg text-xs font-semibold transition-all"
                    >
                      ➕ Add Money
                    </button>
                    <button
                      onClick={() => {
                        setUserActionModal('removeMoney');
                        setUserActionForm({ wallet: 500, bank: 0, reason: 'Admin Fine', itemId: '', quantity: 1 });
                      }}
                      className="px-3 py-1.5 bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 rounded-lg text-xs font-semibold transition-all"
                    >
                      ➖ Remove Money
                    </button>
                    <button
                      onClick={() => {
                        setUserActionModal('giveItem');
                        setUserActionForm({ wallet: 0, bank: 0, reason: '', itemId: shopItems[0]?.id || '', quantity: 1 });
                      }}
                      className="px-3 py-1.5 bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30 rounded-lg text-xs font-semibold transition-all"
                    >
                      🎁 Give Item
                    </button>
                    <button
                      onClick={() => {
                        setUserActionModal('removeItem');
                        setUserActionForm({ wallet: 0, bank: 0, reason: '', itemId: selectedUser.inventory[0]?.itemId || '', quantity: 1 });
                      }}
                      className="px-3 py-1.5 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 rounded-lg text-xs font-semibold transition-all"
                    >
                      🗑️ Remove Item
                    </button>
                  </div>
                </div>

                {userActionModal && userActionModal !== 'reset' && (
                  <div className="p-4 bg-slate-900/90 rounded-xl border border-indigo-500/30 space-y-3">
                    <h4 className="font-bold text-xs text-indigo-300 capitalize">Action: {userActionModal}</h4>
                    {(userActionModal === 'addMoney' || userActionModal === 'removeMoney') && (
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-400 mb-1">Wallet {settings.currencyName || 'Coins'}</label>
                          <input
                            type="number"
                            value={userActionForm.wallet}
                            onChange={(e) => setUserActionForm({ ...userActionForm, wallet: e.target.value })}
                            className="w-full px-3 py-1.5 bg-slate-800 rounded border border-slate-700 text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Bank Vault</label>
                          <input
                            type="number"
                            value={userActionForm.bank}
                            onChange={(e) => setUserActionForm({ ...userActionForm, bank: e.target.value })}
                            className="w-full px-3 py-1.5 bg-slate-800 rounded border border-slate-700 text-white"
                          />
                        </div>
                      </div>
                    )}

                    {(userActionModal === 'giveItem' || userActionModal === 'removeItem') && (
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-400 mb-1">Select Item</label>
                          <select
                            value={userActionForm.itemId}
                            onChange={(e) => setUserActionForm({ ...userActionForm, itemId: e.target.value })}
                            className="w-full px-3 py-1.5 bg-slate-800 rounded border border-slate-700 text-white"
                          >
                            <option value="">Select Item...</option>
                            {shopItems.map((item) => (
                              <option key={item.id} value={item.id}>{item.name} ({item.id})</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Quantity</label>
                          <input
                            type="number"
                            value={userActionForm.quantity}
                            onChange={(e) => setUserActionForm({ ...userActionForm, quantity: e.target.value })}
                            className="w-full px-3 py-1.5 bg-slate-800 rounded border border-slate-700 text-white"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        onClick={() => setUserActionModal(null)}
                        className="px-3 py-1 bg-slate-800 text-slate-400 rounded text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleExecuteUserAction}
                        className="px-3 py-1 bg-indigo-600 text-white rounded text-xs font-semibold"
                      >
                        Confirm Action
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-3">
                <h4 className="font-bold text-xs text-white">Member Purchase History</h4>
                {userPurchaseHistory.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 bg-slate-900/60 rounded-xl">
                    No purchase history found for this user.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-300">
                      <thead className="bg-slate-900 text-slate-400 uppercase text-[10px]">
                        <tr>
                          <th className="p-2">Order ID</th>
                          <th className="p-2">Item Name</th>
                          <th className="p-2">Price</th>
                          <th className="p-2">Status</th>
                          <th className="p-2">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800 font-mono">
                        {userPurchaseHistory.map((o) => (
                          <tr key={o.id}>
                            <td className="p-2 text-amber-400">{o.id}</td>
                            <td className="p-2 text-white">{o.itemName}</td>
                            <td className="p-2 text-emerald-400"><EmojiRenderer text={settings.currencySymbol} /> {o.price}</td>
                            <td className="p-2 font-bold">{o.status}</td>
                            <td className="p-2 text-slate-400">{new Date(o.createdAt).toLocaleDateString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
