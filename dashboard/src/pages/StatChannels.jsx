import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import {
  BarChart3, RefreshCw, Plus, Package, Zap, Save, Trash2, Edit2, Copy,
  CheckCircle2, AlertCircle, ShieldAlert, ArrowUp, ArrowDown, Search,
  Volume2, Hash, Layers, Eye, ShieldCheck, Clock, FileText, Info, HelpCircle
} from 'lucide-react';

const SUPPORTED_PLACEHOLDERS = [
  { group: 'Server Metrics', items: [
    { key: '{members}', desc: 'Total Members Count' },
    { key: '{humans}', desc: 'Non-Bot Members Count' },
    { key: '{bots}', desc: 'Bot Members Count' },
    { key: '{online}', desc: 'Online Members Count' },
    { key: '{joins_today}', desc: 'Members Joined Today (24h)' },
    { key: '{joins_week}', desc: 'Members Joined This Week (7d)' },
    { key: '{joins_month}', desc: 'Members Joined This Month (30d)' },
    { key: '{joins_year}', desc: 'Members Joined This Year' },
    { key: '{created_date}', desc: 'Server Creation Date' },
    { key: '{boost_count}', desc: 'Total Boost Count' },
    { key: '{boost_level}', desc: 'Server Boost Tier' },
    { key: '{role_count}', desc: 'Total Server Roles' },
    { key: '{channel_count}', desc: 'Total Server Channels' },
    { key: '{emoji_count}', desc: 'Total Server Emojis' },
    { key: '{sticker_count}', desc: 'Total Server Stickers' }
  ]},
  { group: 'Economy Metrics', items: [
    { key: '{coins}', desc: 'Total Economy Coins in Guild' },
    { key: '{shop_purchases_today}', desc: 'Shop Orders Today' },
    { key: '{richest_user}', desc: 'Richest User ID/Name' },
    { key: '{tx_today}', desc: 'Economy Transactions Today' }
  ]},
  { group: 'XP & Level Metrics', items: [
    { key: '{highest_level}', desc: 'Highest Member Level' },
    { key: '{total_xp}', desc: 'Sum of XP Earned in Guild' },
    { key: '{active_users}', desc: 'Active Level Users (7d)' },
    { key: '{level_ups_today}', desc: 'Level-Up Count Today' }
  ]},
  { group: 'Moderation & Tickets', items: [
    { key: '{warnings}', desc: 'Total Active Warnings' },
    { key: '{bans}', desc: 'Total Server Bans' },
    { key: '{timeouts}', desc: 'Active Timeouts Count' },
    { key: '{open_tickets}', desc: 'Open Ticket Channels' }
  ]}
];

export default function StatChannels() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [activeSubTab, setActiveSubTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Core Data States
  const [overview, setOverview] = useState({
    totalChannels: 0,
    voiceCount: 0,
    textCount: 0,
    lastUpdate: 'Never',
    refreshInterval: 300,
    systemStatus: 'ACTIVE'
  });
  const [channelsList, setChannelsList] = useState([]);
  const [logsList, setLogsList] = useState([]);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  // Modals & Form
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [statForm, setStatForm] = useState({
    statType: 'members',
    channelType: 'GUILD_VOICE',
    nameTemplate: '👥 Members: {members}',
    categoryId: '',
    position: 0,
    refreshInterval: 300,
    enabled: true,
    autoUpdate: true
  });

  const [templateTestInput, setTemplateTestInput] = useState('👥 Members: {members} | 🟢 Online: {online}');

  const fetchData = async (quiet = false) => {
    if (!selectedGuild?.id) return;
    if (!quiet) setLoading(true);
    setRefreshing(true);

    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/stat-channels`);
      if (res.data.success) {
        if (res.data.overview) setOverview(res.data.overview);
        if (res.data.channels) setChannelsList(res.data.channels);
        if (res.data.logs) setLogsList(res.data.logs);
      }
    } catch (err) {
      console.error('Failed to load Statistics Channels data:', err);
      addToast('error', 'Failed to load Statistics Channels data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedGuild?.id]);

  // Create or Update Stat Channel
  const handleSubmitForm = async (e) => {
    e.preventDefault();
    if (!selectedGuild?.id) return;

    try {
      if (editingItem) {
        const res = await api.put(`/guilds/${selectedGuild.id}/stat-channels/${editingItem.id}`, statForm);
        if (res.data.success) {
          setChannelsList(prev => prev.map(c => c.id === editingItem.id ? res.data.item : c));
          addToast('success', 'Statistics channel configuration updated!');
        }
      } else {
        const res = await api.post(`/guilds/${selectedGuild.id}/stat-channels`, statForm);
        if (res.data.success) {
          setChannelsList(prev => [...prev, res.data.item]);
          addToast('success', 'Statistics channel created in Discord!');
        }
      }
      setIsCreateModalOpen(false);
      setEditingItem(null);
      resetForm();
    } catch (err) {
      addToast('error', err.response?.data?.error || 'Failed to save statistics channel');
    }
  };

  const resetForm = () => {
    setStatForm({
      statType: 'members',
      channelType: 'GUILD_VOICE',
      nameTemplate: '👥 Members: {members}',
      categoryId: '',
      position: 0,
      refreshInterval: 300,
      enabled: true,
      autoUpdate: true
    });
  };

  // Create Default Pack
  const handleCreateDefaultPack = async () => {
    if (!selectedGuild?.id) return;
    setRefreshing(true);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/stat-channels/default-pack`);
      if (res.data.success) {
        setChannelsList(prev => [...prev, ...(res.data.createdItems || [])]);
        addToast('success', 'Created default statistics pack in Discord!');
        fetchData(true);
      }
    } catch (err) {
      addToast('error', err.response?.data?.error || 'Failed to create default statistics pack');
    } finally {
      setRefreshing(false);
    }
  };

  // Refresh Now
  const handleRefreshNow = async () => {
    if (!selectedGuild?.id) return;
    setRefreshing(true);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/stat-channels/refresh-now`);
      if (res.data.success) {
        addToast('success', 'Statistics channel refresh sweep triggered!');
        fetchData(true);
      }
    } catch (err) {
      addToast('error', 'Failed to refresh statistics channels');
    } finally {
      setRefreshing(false);
    }
  };

  // Delete Stat Channel
  const handleDelete = async (id) => {
    if (!selectedGuild?.id) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/stat-channels/${id}`);
      if (res.data.success) {
        setChannelsList(prev => prev.filter(c => c.id !== id));
        addToast('success', 'Statistics channel deleted!');
      }
    } catch (err) {
      addToast('error', 'Failed to delete statistics channel');
    }
  };

  // Duplicate Stat Channel
  const handleDuplicate = async (id) => {
    if (!selectedGuild?.id) return;
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/stat-channels/${id}/duplicate`);
      if (res.data.success) {
        setChannelsList(prev => [...prev, res.data.item]);
        addToast('success', 'Statistics channel duplicated!');
      }
    } catch (err) {
      addToast('error', 'Failed to duplicate statistics channel');
    }
  };

  // Open Edit Modal
  const openEditModal = (item) => {
    setEditingItem(item);
    setStatForm({
      statType: item.statType,
      channelType: item.channelType,
      nameTemplate: item.nameTemplate,
      categoryId: item.categoryId || '',
      position: item.position,
      refreshInterval: item.refreshInterval,
      enabled: item.enabled,
      autoUpdate: item.autoUpdate
    });
    setIsCreateModalOpen(true);
  };

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-4xl mx-auto text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center mx-auto border border-indigo-500/20">
          <BarChart3 className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-white">No Server Selected</h2>
        <p className="text-sm text-slate-400">Please select a server from the header to manage Statistics Channels.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-12 text-center text-slate-400 text-sm space-y-3">
        <div className="animate-spin w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full mx-auto"></div>
        <p>Loading Statistics Channels System...</p>
      </div>
    );
  }

  const filteredChannels = channelsList.filter(c => {
    const matchesSearch = c.nameTemplate.toLowerCase().includes(searchQuery.toLowerCase()) || c.statType.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = typeFilter === 'all' || (typeFilter === 'voice' && c.channelType === 'GUILD_VOICE') || (typeFilter === 'text' && c.channelType === 'GUILD_TEXT') || (typeFilter === 'enabled' && c.enabled) || (typeFilter === 'disabled' && !c.enabled);
    return matchesSearch && matchesType;
  });

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 glass-panel p-6 rounded-2xl border border-slate-800">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-cyan-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-wide font-['Outfit']">Statistics Channels ⭐</h1>
            <p className="text-xs text-slate-400">Automatically display live server, economy, XP, and moderation metrics in voice/text channels.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleCreateDefaultPack}
            disabled={refreshing}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 text-xs font-semibold border border-indigo-500/30 transition"
          >
            <Package className="w-3.5 h-3.5" />
            Create Default Pack
          </button>
          <button
            onClick={handleRefreshNow}
            disabled={refreshing}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Now
          </button>
          <button
            onClick={() => { resetForm(); setEditingItem(null); setIsCreateModalOpen(true); }}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-600/20 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Create Statistic
          </button>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3 overflow-x-auto">
        {[
          { id: 'overview', label: 'Overview', icon: BarChart3 },
          { id: 'channels', label: 'Statistics Channels', icon: Hash },
          { id: 'templates', label: 'Templates & Placeholders', icon: Layers },
          { id: 'settings', label: 'Refresh Settings', icon: Clock },
          { id: 'logs', label: 'Audit Logs', icon: FileText }
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeSubTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs text-slate-400 font-medium">Total Stat Channels</span>
              <div className="text-2xl font-extrabold text-white">{overview.totalChannels}</div>
              <div className="text-[11px] text-indigo-400 font-semibold">Active in server</div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs text-slate-400 font-medium">Voice Statistics</span>
              <div className="text-2xl font-extrabold text-white">{overview.voiceCount}</div>
              <div className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                <Volume2 className="w-3 h-3" /> Voice channels
              </div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs text-slate-400 font-medium">Text Statistics</span>
              <div className="text-2xl font-extrabold text-white">{overview.textCount}</div>
              <div className="text-[11px] text-slate-400 font-semibold flex items-center gap-1">
                <Hash className="w-3 h-3" /> Text channels
              </div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs text-slate-400 font-medium">Last Update</span>
              <div className="text-xs font-bold text-slate-200 truncate">{overview.lastUpdate !== 'Never' ? new Date(overview.lastUpdate).toLocaleTimeString() : 'Never'}</div>
              <div className="text-[11px] text-slate-400">Value-change protected</div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs text-slate-400 font-medium">Refresh Interval</span>
              <div className="text-2xl font-extrabold text-white">5m</div>
              <div className="text-[11px] text-amber-400 font-semibold">Batch worker interval</div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <span className="text-xs text-slate-400 font-medium">System Status</span>
              <div className="text-sm font-extrabold text-emerald-400 flex items-center gap-1.5 pt-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                ACTIVE
              </div>
              <div className="text-[11px] text-slate-400">Rate-limit safe worker</div>
            </div>
          </div>

          {/* Quick Actions Panel */}
          <div className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" /> Quick Setup Actions
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/50 space-y-2">
                <div className="text-xs font-bold text-white flex items-center gap-2">
                  <Package className="w-4 h-4 text-indigo-400" /> 1-Click Default Pack
                </div>
                <p className="text-[11px] text-slate-400">Automatically creates a "📊 SERVER STATS" category with 7 core voice statistics channels.</p>
                <button
                  onClick={handleCreateDefaultPack}
                  className="w-full mt-2 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition"
                >
                  Create Default Pack
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/50 space-y-2">
                <div className="text-xs font-bold text-white flex items-center gap-2">
                  <Plus className="w-4 h-4 text-emerald-400" /> Custom Statistic Channel
                </div>
                <p className="text-[11px] text-slate-400">Create a fully custom voice or text channel displaying member, economy, XP, or moderation stats.</p>
                <button
                  onClick={() => { resetForm(); setEditingItem(null); setIsCreateModalOpen(true); }}
                  className="w-full mt-2 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold transition"
                >
                  Create Custom Stat
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/50 space-y-2">
                <div className="text-xs font-bold text-white flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-cyan-400" /> Manual Refresh Sweep
                </div>
                <p className="text-[11px] text-slate-400">Triggers an immediate background sweep worker evaluation for all active statistics channels.</p>
                <button
                  onClick={handleRefreshNow}
                  className="w-full mt-2 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold transition"
                >
                  Trigger Refresh Sweep
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: STATISTICS CHANNELS LIST */}
      {activeSubTab === 'channels' && (
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
              <input
                type="text"
                placeholder="Search templates or stat types..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-white"
              />
            </div>

            <div className="flex items-center gap-2">
              {['all', 'voice', 'text', 'enabled', 'disabled'].map(f => (
                <button
                  key={f}
                  onClick={() => setTypeFilter(f)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${
                    typeFilter === f
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="glass-panel p-5 rounded-2xl border border-slate-800">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-3">Channel Type</th>
                    <th className="pb-3">Stat Type</th>
                    <th className="pb-3">Name Template</th>
                    <th className="pb-3">Current Discord Value</th>
                    <th className="pb-3">Status</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredChannels.length > 0 ? (
                    filteredChannels.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-800/40">
                        <td className="py-3 font-semibold text-white flex items-center gap-2">
                          {item.channelType === 'GUILD_VOICE' ? (
                            <span className="flex items-center gap-1 text-emerald-400"><Volume2 className="w-4 h-4" /> Voice</span>
                          ) : (
                            <span className="flex items-center gap-1 text-cyan-400"><Hash className="w-4 h-4" /> Text</span>
                          )}
                        </td>
                        <td className="py-3 font-mono text-indigo-400">{item.statType}</td>
                        <td className="py-3 font-bold text-white">{item.nameTemplate}</td>
                        <td className="py-3 text-slate-300 font-mono text-[11px]">{item.lastValue || 'Awaiting Sync'}</td>
                        <td className="py-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            item.enabled ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-slate-800 text-slate-500'
                          }`}>
                            {item.enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => openEditModal(item)}
                              title="Edit Configuration"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDuplicate(item.id)}
                              title="Duplicate Configuration"
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-400 transition"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(item.id)}
                              title="Delete Channel"
                              className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-500">
                        No statistics channels configured yet. Click "Create Default Pack" or "Create Statistic" to get started.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TEMPLATES & PLACEHOLDERS REFERENCE */}
      {activeSubTab === 'templates' && (
        <div className="space-y-6">
          <div className="glass-panel p-5 rounded-2xl border border-slate-800 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-400" /> Supported Metrics & Placeholders
            </h3>
            <p className="text-xs text-slate-400">Include any placeholder inside your channel name template. Placeholders are dynamically computed during background refresh sweeps.</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              {SUPPORTED_PLACEHOLDERS.map((group) => (
                <div key={group.group} className="space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400 border-b border-slate-800 pb-1.5">
                    {group.group}
                  </h4>
                  <div className="space-y-1.5">
                    {group.items.map(p => (
                      <div key={p.key} className="p-2.5 rounded-xl bg-slate-800/40 border border-slate-800 flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-white bg-slate-900 px-2 py-0.5 rounded border border-slate-700">{p.key}</span>
                        <span className="text-xs text-slate-400">{p.desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: REFRESH SETTINGS */}
      {activeSubTab === 'settings' && (
        <div className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-6">
          <h3 className="text-sm font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
            <Clock className="w-4 h-4 text-indigo-400" /> Auto Update & Rate Limit Settings
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/50 space-y-3">
              <div className="text-xs font-bold text-white">Default Refresh Interval</div>
              <p className="text-[11px] text-slate-400">Controls how often background worker evaluates statistics channels. Rate-limit protection suppresses identical renames.</p>
              <select className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white">
                <option value="30">30 Seconds</option>
                <option value="60">1 Minute</option>
                <option value="300" selected>5 Minutes (Recommended)</option>
                <option value="600">10 Minutes</option>
                <option value="1800">30 Minutes</option>
                <option value="3600">1 Hour</option>
              </select>
            </div>

            <div className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/50 space-y-3">
              <div className="text-xs font-bold text-white">Rate Limit & Safety Guarantees</div>
              <ul className="space-y-1.5 text-[11px] text-slate-400">
                <li className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Single scheduler worker sweep across server</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Value-change detection: 0 API calls if value hasn't changed</li>
                <li className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Discord limit compliant (2 renames / 10 mins per channel)</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT LOGS */}
      {activeSubTab === 'logs' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white">Statistics Channels Audit Logs</h3>
            <span className="text-xs text-slate-400">Recorded channel creations, renames, deletions, and permission errors</span>
          </div>

          <div className="glass-panel p-5 rounded-2xl border border-slate-800">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-3">Timestamp</th>
                    <th className="pb-3">Action</th>
                    <th className="pb-3">Stat Type</th>
                    <th className="pb-3">Channel ID</th>
                    <th className="pb-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {logsList.length > 0 ? (
                    logsList.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-800/40">
                        <td className="py-3 text-slate-400 font-mono">{new Date(log.timestamp).toLocaleString()}</td>
                        <td className="py-3 font-bold">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider ${
                            log.action === 'PERMISSION_ERROR' || log.action === 'FAILED'
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          }`}>
                            {log.action}
                          </span>
                        </td>
                        <td className="py-3 font-mono text-indigo-400">{log.statType || 'N/A'}</td>
                        <td className="py-3 font-mono text-slate-300">#{log.channelId || 'N/A'}</td>
                        <td className="py-3 text-slate-400">{log.details || 'No details'}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        No logs recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="glass-panel max-w-md w-full p-6 rounded-2xl border border-slate-800 space-y-4">
            <h3 className="text-base font-bold text-white">{editingItem ? 'Edit Statistic Channel' : 'Create Statistic Channel'}</h3>

            <form onSubmit={handleSubmitForm} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Statistic Metric</label>
                <select
                  value={statForm.statType}
                  onChange={(e) => setStatForm({ ...statForm, statType: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="members">Total Members ({'{members}'})</option>
                  <option value="humans">Humans ({'{humans}'})</option>
                  <option value="bots">Bots ({'{bots}'})</option>
                  <option value="online">Online ({'{online}'})</option>
                  <option value="joins_today">Joined Today ({'{joins_today}'})</option>
                  <option value="joins_week">Joined Week ({'{joins_week}'})</option>
                  <option value="joins_month">Joined Month ({'{joins_month}'})</option>
                  <option value="boosters">Boosters ({'{boost_count}'})</option>
                  <option value="boost_level">Boost Level ({'{boost_level}'})</option>
                  <option value="highest_level">Highest Level ({'{highest_level}'})</option>
                  <option value="active_users">Active This Week ({'{active_users}'})</option>
                  <option value="level_ups_today">Level-Ups Today ({'{level_ups_today}'})</option>
                  <option value="coins">Total Coins ({'{coins}'})</option>
                  <option value="warnings">Warnings ({'{warnings}'})</option>
                  <option value="open_tickets">Open Tickets ({'{open_tickets}'})</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Channel Type</label>
                <select
                  value={statForm.channelType}
                  onChange={(e) => setStatForm({ ...statForm, channelType: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="GUILD_VOICE">Voice Channel (Recommended)</option>
                  <option value="GUILD_TEXT">Text Channel</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Channel Name Template</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 👥 Members: {members}"
                  value={statForm.nameTemplate}
                  onChange={(e) => setStatForm({ ...statForm, nameTemplate: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Refresh Interval (Sec)</label>
                  <input
                    type="number"
                    min="30"
                    value={statForm.refreshInterval}
                    onChange={(e) => setStatForm({ ...statForm, refreshInterval: parseInt(e.target.value) || 300 })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Position</label>
                  <input
                    type="number"
                    min="0"
                    value={statForm.position}
                    onChange={(e) => setStatForm({ ...statForm, position: parseInt(e.target.value) || 0 })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold shadow-lg shadow-indigo-600/20"
                >
                  {editingItem ? 'Save Changes' : 'Create Channel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
