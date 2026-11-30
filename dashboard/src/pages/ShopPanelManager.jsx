import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { ShoppingCart, Hash, AlertTriangle, CheckCircle, RefreshCw, Trash2, Sliders, Save } from 'lucide-react';

export default function ShopPanelManager() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [channels, setChannels] = useState([]);
  const [panel, setPanel] = useState(null);
  const [selectedChannel, setSelectedChannel] = useState('');
  const [roles, setRoles] = useState([]);

  const [shopSettings, setShopSettings] = useState({
    publicPurchaseFeed: false,
    purchaseFeedChannel: null,
    purchaseFeedStyle: 'embed',
    autoShopRefresh: false,
    shopRefreshMode: 'purchases',
    purchaseThreshold: 20,
    refreshInterval: '30m',
    deletePreviousBoard: false,
    interactionAutoCleanup: 0
  });

  const [vipSettings, setVipSettings] = useState({
    vipRoleId: null,
    vipPrice: 2000,
    vipDailyBonus: 10,
    vipWeeklyBonus: 10,
    vipMonthlyBonus: 10,
    vipEnabled: true,
    
    vipPlusRoleId: null,
    vipPlusPrice: 3500,
    vipPlusDailyBonus: 15,
    vipPlusWeeklyBonus: 15,
    vipPlusMonthlyBonus: 15,
    vipPlusEnabled: true,
    
    mvpRoleId: null,
    mvpPrice: 5000,
    mvpDailyBonus: 20,
    mvpWeeklyBonus: 20,
    mvpMonthlyBonus: 20,
    mvpEnabled: true,
    
    eliteRoleId: null,
    elitePrice: 7500,
    eliteDailyBonus: 25,
    eliteWeeklyBonus: 25,
    eliteMonthlyBonus: 25,
    eliteEnabled: true,
    
    legendRoleId: null,
    legendPrice: 10000,
    legendDailyBonus: 30,
    legendWeeklyBonus: 30,
    legendMonthlyBonus: 30,
    legendEnabled: true
  });

  const fetchPanelData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      const [chRes, panelRes, settingsRes, vipRes, rolesRes] = await Promise.all([
        api.get(`/guilds/${selectedGuild.id}/channels`),
        api.get(`/guilds/${selectedGuild.id}/panels`),
        api.get(`/guilds/${selectedGuild.id}/economy/shop-settings`),
        api.get(`/guilds/${selectedGuild.id}/economy/vip-settings`),
        api.get(`/guilds/${selectedGuild.id}/roles`)
      ]);
      
      setChannels(chRes.data.channels || []);
      setRoles(rolesRes.data.roles || []);
      const shopPanel = panelRes.data.panels?.shop || null;
      setPanel(shopPanel);
      if (shopPanel && shopPanel.channelId) {
        setSelectedChannel(shopPanel.channelId);
      }
      if (settingsRes.data.success && settingsRes.data.settings) {
        setShopSettings(settingsRes.data.settings);
      }
      if (vipRes.data.success && vipRes.data.settings) {
        setVipSettings(vipRes.data.settings);
      }
    } catch (err) {
      console.error('Failed to fetch shop panel data:', err);
      addToast('❌ Failed to load Shop Panel status', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPanelData();
  }, [selectedGuild]);

  const handleCreate = async () => {
    if (!selectedChannel) {
      addToast('⚠️ Please select a channel first', 'warning');
      return;
    }
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/shop/create`, { channelId: selectedChannel });
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🎉 Shop Board deployed successfully to Discord!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to deploy Shop Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefresh = async () => {
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/shop/refresh`);
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🔄 Shop Board refreshed and updated in Discord!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to refresh Shop Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete the Shop Board from Discord?')) return;
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/shop/delete`);
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🗑️ Shop Board deleted successfully', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to delete Shop Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveShopSettings = async (e) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      const [shopRes, vipRes] = await Promise.all([
        api.post(`/guilds/${selectedGuild.id}/economy/shop-settings`, shopSettings),
        api.post(`/guilds/${selectedGuild.id}/economy/vip-settings`, vipSettings)
      ]);
      if (shopRes.data.success && vipRes.data.success) {
        setShopSettings(shopRes.data.settings);
        setVipSettings(vipRes.data.settings);
        addToast('💾 Shop and VIP settings saved successfully!', 'success');
      } else {
        addToast('❌ Failed to save settings', 'error');
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
      addToast('❌ Failed to save settings', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-indigo-500"></div>
      </div>
    );
  }

  const isMissing = !panel || panel.status === '🔴 Missing';

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-extrabold text-white flex items-center gap-3">
            <ShoppingCart className="w-8 h-8 text-blue-400" /> Shop Panel Manager
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Deploy and manage the persistent Shop Board. Allows players to click a button and browse shop items interactively.
          </p>
        </div>
      </div>

      {/* Main Panel Card */}
      <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          
          {/* Status Display */}
          <div className="space-y-6">
            <h2 className="text-lg font-bold text-white mb-4">Current Panel Status</h2>
            
            <div className="flex flex-col gap-4">
              <div className="flex justify-between items-center py-3 border-b border-slate-880/50">
                <span className="text-slate-400">Board Status</span>
                <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  panel?.status?.includes('🟢') 
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                    : panel?.status?.includes('🟡')
                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                }`}>
                  {panel?.status || '🔴 Missing'}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b border-slate-880/50">
                <span className="text-slate-400">Discord Channel</span>
                <span className="text-white font-mono text-sm">
                  {panel?.channelId ? (
                    <span className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded">
                      <Hash className="w-3.5 h-3.5 text-slate-500" />
                      {channels.find(c => c.id === panel.channelId)?.name || panel.channelId}
                    </span>
                  ) : (
                    'Not Deployed'
                  )}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b border-slate-880/50">
                <span className="text-slate-400">Message ID</span>
                <span className="text-white font-mono text-xs bg-slate-800 px-2.5 py-1 rounded">
                  {panel?.messageId || 'None'}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b border-slate-880/50">
                <span className="text-slate-400">Last Updated</span>
                <span className="text-white text-sm">
                  {panel?.updatedAt ? new Date(panel.updatedAt).toLocaleString() : 'Never'}
                </span>
              </div>
            </div>

            {/* Recovery Alert if missing */}
            {isMissing && (
              <div className="flex items-start gap-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-xl p-4 mt-4">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-sm">⚠️ Panel Missing</h4>
                  <p className="text-xs text-rose-400/80 mt-0.5">
                    The persistent Shop Panel is currently not deployed or has been deleted from Discord. Use the control menu on the right to deploy or recreate it.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Settings & Control Menu */}
          <div className="space-y-6 border-t md:border-t-0 md:border-l border-slate-800/80 md:pl-8 pt-6 md:pt-0">
            <h2 className="text-lg font-bold text-white mb-4">Control Panel</h2>

            {/* Target Channel Select */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Target Channel Select</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                value={selectedChannel}
                onChange={(e) => setSelectedChannel(e.target.value)}
                disabled={actionLoading}
              >
                <option value="">Select a channel...</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    # {ch.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Actions Menu */}
            <div className="flex flex-col gap-3 pt-4">
              {isMissing ? (
                <button
                  onClick={handleCreate}
                  disabled={actionLoading}
                  className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all shadow-md shadow-blue-600/20 disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" /> Create Board
                </button>
              ) : (
                <>
                  <button
                    onClick={handleRefresh}
                    disabled={actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${actionLoading ? 'animate-spin' : ''}`} /> Refresh Panel
                  </button>

                  <button
                    onClick={handleCreate}
                    disabled={actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all disabled:opacity-50"
                  >
                    <RefreshCw className="w-4 h-4" /> Recreate Panel
                  </button>

                  <button
                    onClick={handleDelete}
                    disabled={actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-rose-600/10 border border-rose-500/20 hover:bg-rose-600/20 text-rose-400 py-2.5 rounded-lg font-bold text-sm transition-all disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Panel
                  </button>
                </>
              )}
            </div>
          </div>

        </div>
      </div>

      {/* Settings Form */}
      <form onSubmit={handleSaveShopSettings} className="space-y-6">
        {/* Purchase Feed Settings Card */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-blue-400" /> Purchase Feed Settings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure public purchase announcements when shop items are acquired.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Enable Public Purchase Feed */}
            <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-800 md:col-span-2">
              <div className="space-y-1 pr-4">
                <h3 className="text-sm font-bold text-white">Enable Public Purchase Feed</h3>
                <p className="text-xs text-slate-400">
                  Toggle whether item purchase announcements are posted to a public text channel.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={shopSettings.publicPurchaseFeed}
                  onChange={(e) => setShopSettings({ ...shopSettings, publicPurchaseFeed: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
              </label>
            </div>

            {/* Purchase Feed Channel */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Purchase Feed Channel</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                value={shopSettings.purchaseFeedChannel || ''}
                onChange={(e) => setShopSettings({ ...shopSettings, purchaseFeedChannel: e.target.value || null })}
              >
                <option value="">Same Shop Panel Channel (Default)</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    # {ch.name}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-slate-500">
                Choose a specific channel for purchase logs, or keep it set to default.
              </p>
            </div>

            {/* Feed Message Style */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Feed Message Style</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                value={shopSettings.purchaseFeedStyle}
                onChange={(e) => setShopSettings({ ...shopSettings, purchaseFeedStyle: e.target.value })}
              >
                <option value="simple">Simple Message</option>
                <option value="embed">Rich Embed</option>
              </select>
              <p className="text-[10px] text-slate-500">
                Simple message is plain text. Rich Embed uses a formatted color card.
              </p>
            </div>
          </div>
        </div>

        {/* Interaction Message Settings Card */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-indigo-400" /> Interaction Message Settings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure temporary interaction message parameters for browsing directories.
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Interaction Auto Cleanup</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                value={shopSettings.interactionAutoCleanup}
                onChange={(e) => setShopSettings({ ...shopSettings, interactionAutoCleanup: parseInt(e.target.value) })}
              >
                <option value={0}>Disabled</option>
                <option value={30}>30 Seconds</option>
                <option value={60}>1 Minute</option>
                <option value={300}>5 Minutes</option>
                <option value={600}>10 Minutes</option>
                <option value={1200}>20 Minutes</option>
              </select>
              <p className="text-[10px] text-slate-500">
                Any temporary public interaction message created while browsing Home, Shop, Inventory, Bank, Quest, Wallet, Item Details, etc. will automatically delete after this time. Ephemeral messages, shop board, and feed stay permanently.
              </p>
            </div>
          </div>
        </div>

        {/* VIP Role Settings Card */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-indigo-400" /> VIP Role Settings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure Discord roles, coin prices, and multipliers for each VIP progression tier.
            </p>
          </div>

          <div className="space-y-8">
            {[
              { key: 'vip', name: 'VIP', colorClass: 'text-emerald-400', borderClass: 'border-emerald-500/20', bgClass: 'bg-emerald-500/5' },
              { key: 'vipPlus', name: 'VIP+', colorClass: 'text-blue-400', borderClass: 'border-blue-500/20', bgClass: 'bg-blue-500/5' },
              { key: 'mvp', name: 'MVP', colorClass: 'text-purple-400', borderClass: 'border-purple-500/20', bgClass: 'bg-purple-500/5' },
              { key: 'elite', name: 'Elite', colorClass: 'text-orange-400', borderClass: 'border-orange-500/20', bgClass: 'bg-orange-500/5' },
              { key: 'legend', name: 'Legend', colorClass: 'text-yellow-400', borderClass: 'border-yellow-500/20', bgClass: 'bg-yellow-500/5' }
            ].map((tier) => (
              <div key={tier.key} className={`p-5 rounded-xl border ${tier.borderClass} ${tier.bgClass} space-y-4`}>
                <div className="flex items-center justify-between">
                  <h3 className={`text-base font-bold ${tier.colorClass}`}>{tier.name} Tier</h3>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={vipSettings[`${tier.key}Enabled`]}
                      onChange={(e) => setVipSettings({ ...vipSettings, [`${tier.key}Enabled`]: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* Role Select */}
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-400">Discord Role</label>
                    <select
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2 outline-none focus:border-blue-500 text-sm transition-all"
                      value={vipSettings[`${tier.key}RoleId`] || ''}
                      onChange={(e) => setVipSettings({ ...vipSettings, [`${tier.key}RoleId`]: e.target.value || null })}
                      disabled={!vipSettings[`${tier.key}Enabled`]}
                    >
                      <option value="">No Role (Disabled Perks Only)</option>
                      {roles.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Coin Price */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-400">Coin Price</label>
                    <input
                      type="number"
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2 outline-none focus:border-blue-500 text-sm transition-all"
                      value={vipSettings[`${tier.key}Price`]}
                      onChange={(e) => setVipSettings({ ...vipSettings, [`${tier.key}Price`]: parseInt(e.target.value) || 0 })}
                      disabled={!vipSettings[`${tier.key}Enabled`]}
                      min="0"
                    />
                  </div>

                  {/* Daily Bonus */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-400">Daily Bonus %</label>
                    <input
                      type="number"
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2 outline-none focus:border-blue-500 text-sm transition-all"
                      value={vipSettings[`${tier.key}DailyBonus`]}
                      onChange={(e) => setVipSettings({ ...vipSettings, [`${tier.key}DailyBonus`]: parseInt(e.target.value) || 0 })}
                      disabled={!vipSettings[`${tier.key}Enabled`]}
                      min="0"
                    />
                  </div>

                  {/* Weekly Bonus */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-400">Weekly Bonus %</label>
                    <input
                      type="number"
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2 outline-none focus:border-blue-500 text-sm transition-all"
                      value={vipSettings[`${tier.key}WeeklyBonus`]}
                      onChange={(e) => setVipSettings({ ...vipSettings, [`${tier.key}WeeklyBonus`]: parseInt(e.target.value) || 0 })}
                      disabled={!vipSettings[`${tier.key}Enabled`]}
                      min="0"
                    />
                  </div>

                  {/* Monthly Bonus */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-400">Monthly Bonus %</label>
                    <input
                      type="number"
                      className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2 outline-none focus:border-blue-500 text-sm transition-all"
                      value={vipSettings[`${tier.key}MonthlyBonus`]}
                      onChange={(e) => setVipSettings({ ...vipSettings, [`${tier.key}MonthlyBonus`]: parseInt(e.target.value) || 0 })}
                      disabled={!vipSettings[`${tier.key}Enabled`]}
                      min="0"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Shop Board Repost Card */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-emerald-400" /> Shop Board Repost
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Automatically repost a fresh Shop persistent board to prevent users from scrolling long distances to continue shopping.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Enable Auto Shop Board Repost */}
            <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-800 md:col-span-2">
              <div className="space-y-1 pr-4">
                <h3 className="text-sm font-bold text-white">Enable Auto Shop Board Repost</h3>
                <p className="text-xs text-slate-400">
                  Toggle whether the persistent Shop Panel is automatically reposted based on activity or time.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={shopSettings.autoShopRefresh}
                  onChange={(e) => setShopSettings({ ...shopSettings, autoShopRefresh: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            {/* Repost Mode */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Repost Mode</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                value={shopSettings.shopRefreshMode}
                onChange={(e) => setShopSettings({ ...shopSettings, shopRefreshMode: e.target.value })}
              >
                <option value="purchases">After X Purchases</option>
                <option value="interval">Time Interval</option>
              </select>
            </div>

            {/* Conditional purchase threshold / refresh interval */}
            {shopSettings.shopRefreshMode === 'purchases' ? (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-400">Purchase Threshold</label>
                <select
                  className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                  value={shopSettings.purchaseThreshold}
                  onChange={(e) => setShopSettings({ ...shopSettings, purchaseThreshold: parseInt(e.target.value) })}
                >
                  <option value={5}>5 Purchases</option>
                  <option value={10}>10 Purchases</option>
                  <option value={20}>20 Purchases</option>
                  <option value={50}>50 Purchases</option>
                </select>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-400">Time Interval</label>
                <select
                  className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-blue-500 text-sm transition-all"
                  value={shopSettings.refreshInterval}
                  onChange={(e) => setShopSettings({ ...shopSettings, refreshInterval: e.target.value })}
                >
                  <option value="5m">5 Minutes</option>
                  <option value="10m">10 Minutes</option>
                  <option value="20m">20 Minutes</option>
                  <option value="30m">30 Minutes</option>
                </select>
              </div>
            )}

            {/* Delete Previous Shop Board */}
            <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-800 md:col-span-2">
              <div className="space-y-1 pr-4">
                <h3 className="text-sm font-bold text-white">Delete Previous Shop Board</h3>
                <p className="text-xs text-slate-400">
                  When a new board is reposted, delete the previous board message to keep the channel clean.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={shopSettings.deletePreviousBoard}
                  onChange={(e) => setShopSettings({ ...shopSettings, deletePreviousBoard: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>
          </div>
        </div>

        {/* Save button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={savingSettings}
            className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-xl font-bold text-sm transition-all shadow-lg shadow-blue-600/25 disabled:opacity-50 min-w-[200px]"
          >
            {savingSettings ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Saving...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" /> Save Settings
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
