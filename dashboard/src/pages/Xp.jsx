import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import {
  Zap, Coins, Settings as SettingsIcon, ShieldAlert, Award, Sliders,
  BarChart3, RefreshCw, Save, Plus, Trash2, Search, CheckCircle2,
  AlertCircle, ShieldCheck, Mic, Clock, Volume2, UserX, EyeOff, Sparkles,
  Layers, Gift, Calendar, UserCheck, Flame, Bell, Hash, Type, Palette, Eye,
  Radio, CheckSquare, Square, Image, MessageSquare, Send
} from 'lucide-react';

export default function Xp() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [activeSubTab, setActiveSubTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Core Data States
  const [settings, setSettings] = useState({
    enableXp: true,
    enableCoins: true,
    coinsPerMessageMin: 1,
    coinsPerMessageMax: 1,
    xpMin: 15,
    xpMax: 25,
    messageCooldown: 60,
    dailyXpLimit: 0,
    dailyCoinLimit: 0,
    minMessageLength: 5,
    voiceXpPerMinute: 10,
    voiceCoinReward: 2,
    voiceCooldown: 60,
    voiceMinUsers: 2,
    voiceAllowDeaf: false,
    voiceAllowMuted: false,
    blockEmojiSpam: true,
    attachmentRewardMode: 'IGNORE',
    commandRewardMode: 'IGNORE',
    deleteRollbackWindow: 30,
    deleteRollbackEnabled: true,
    enableLevelUpNotifications: true,
    levelUpChannelId: '',
    levelUpMessage: '🎉 Congratulations {user}!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!',
    levelUpMention: true,
    levelUpSendAsEmbed: true,
    levelUpEmbedColor: '#5865F2',
    levelUpEmbedFooter: '🎉 Level Up • Vishwa Bot',
    levelUpShowTimestamp: true,
    levelUpShowServerIcon: true
  });

  const [channels, setChannels] = useState([]);
  const [ignoredList, setIgnoredList] = useState([]);
  const [multipliersList, setMultipliersList] = useState([]);
  const [levelRewardsList, setLevelRewardsList] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [logsList, setLogsList] = useState([]);

  // Filter States
  const [logReasonFilter, setLogReasonFilter] = useState('');
  const [ignoredTypeFilter, setIgnoredTypeFilter] = useState('all');

  // Modals & Form States
  const [isLevelRewardModalOpen, setIsLevelRewardModalOpen] = useState(false);
  const [newRewardForm, setNewRewardForm] = useState({
    level: 5,
    rewardType: 'coins',
    rewardValue: '100',
    description: ''
  });

  const [isIgnoredModalOpen, setIsIgnoredModalOpen] = useState(false);
  const [newIgnoredForm, setNewIgnoredForm] = useState({
    entityType: 'channel',
    entityId: ''
  });

  const [isMultiplierModalOpen, setIsMultiplierModalOpen] = useState(false);
  const [newMultiplierForm, setNewMultiplierForm] = useState({
    multiplierType: 'role',
    targetId: '',
    label: 'Custom Role Multiplier',
    xpMultiplier: 1.5,
    coinMultiplier: 1.2,
    enabled: true
  });

  const [testingNotification, setTestingNotification] = useState(false);

  const handleSendTestNotification = async () => {
    if (!selectedGuild?.id) return;
    if (!settings.levelUpChannelId) {
      addToast('error', 'Please select a Level-Up Channel first.');
      return;
    }

    setTestingNotification(true);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/xp/test-level-up-notification`);
      if (res.data.success) {
        addToast('success', '🎉 Test level-up notification sent to Discord channel!');
      }
    } catch (err) {
      addToast('error', err.response?.data?.error || 'Failed to send test notification');
    } finally {
      setTestingNotification(false);
    }
  };

  // Fetch Full XP Dashboard Data
  const fetchData = async (quiet = false) => {
    if (!selectedGuild?.id) return;
    if (!quiet) setLoading(true);
    setRefreshing(true);

    try {
      const [xpRes, chRes] = await Promise.all([
        api.get(`/guilds/${selectedGuild.id}/xp`),
        api.get(`/guilds/${selectedGuild.id}/channels`)
      ]);

      if (xpRes.data.success) {
        if (xpRes.data.settings) setSettings(xpRes.data.settings);
        if (xpRes.data.ignored) setIgnoredList(xpRes.data.ignored);
        if (xpRes.data.multipliers) setMultipliersList(xpRes.data.multipliers);
        if (xpRes.data.levelRewards) setLevelRewardsList(xpRes.data.levelRewards);
        if (xpRes.data.analytics) setAnalytics(xpRes.data.analytics);
        if (xpRes.data.logs) setLogsList(xpRes.data.logs);
      }

      if (chRes.data.success) {
        setChannels(chRes.data.channels || []);
      }
    } catch (err) {
      console.error('Failed to load XP Dashboard data:', err);
      addToast('error', 'Failed to load XP dashboard data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedGuild?.id]);

  // Save Settings
  const handleSaveSettings = async (e) => {
    if (e) e.preventDefault();
    if (!selectedGuild?.id) return;
    setSavingSettings(true);

    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/xp/settings`, settings);
      if (res.data.success) {
        setSettings(res.data.settings);
        addToast('success', 'XP & Notification settings saved successfully!');
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
      addToast('error', 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  // Helper to insert variables into Level Up message text
  const insertVariable = (varName) => {
    setSettings(prev => ({
      ...prev,
      levelUpMessage: (prev.levelUpMessage || '') + ' ' + varName
    }));
  };

  // Add Level Reward
  const handleAddLevelReward = async (e) => {
    e.preventDefault();
    if (!selectedGuild?.id) return;
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/xp/level-rewards`, newRewardForm);
      if (res.data.success) {
        setLevelRewardsList(prev => [...prev, res.data.item]);
        setIsLevelRewardModalOpen(false);
        setNewRewardForm({ level: 5, rewardType: 'coins', rewardValue: '100', description: '' });
        addToast('success', 'Level reward added!');
      }
    } catch (err) {
      addToast('error', err.response?.data?.error || 'Failed to add level reward');
    }
  };

  // Delete Level Reward
  const handleDeleteLevelReward = async (id) => {
    if (!selectedGuild?.id) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/xp/level-rewards/${id}`);
      if (res.data.success) {
        setLevelRewardsList(prev => prev.filter(r => r.id !== id));
        addToast('success', 'Level reward removed');
      }
    } catch (err) {
      addToast('error', 'Failed to remove level reward');
    }
  };

  // Add Ignored Entity
  const handleAddIgnored = async (e) => {
    e.preventDefault();
    if (!selectedGuild?.id || !newIgnoredForm.entityId) return;
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/xp/ignored`, newIgnoredForm);
      if (res.data.success) {
        setIgnoredList(prev => [res.data.item, ...prev]);
        setIsIgnoredModalOpen(false);
        setNewIgnoredForm({ entityType: 'channel', entityId: '' });
        addToast('success', 'Ignored entity added!');
      }
    } catch (err) {
      addToast('error', 'Failed to add ignored entity');
    }
  };

  // Remove Ignored Entity
  const handleDeleteIgnored = async (id) => {
    if (!selectedGuild?.id) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/xp/ignored/${id}`);
      if (res.data.success) {
        setIgnoredList(prev => prev.filter(i => i.id !== id));
        addToast('success', 'Ignored entity removed');
      }
    } catch (err) {
      addToast('error', 'Failed to remove ignored entity');
    }
  };

  // Add Multiplier
  const handleAddMultiplier = async (e) => {
    e.preventDefault();
    if (!selectedGuild?.id) return;
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/xp/multipliers`, newMultiplierForm);
      if (res.data.success) {
        setMultipliersList(prev => [...prev.filter(m => m.id !== res.data.item.id), res.data.item]);
        setIsMultiplierModalOpen(false);
        setNewMultiplierForm({ multiplierType: 'role', targetId: '', label: 'Custom Role Multiplier', xpMultiplier: 1.5, coinMultiplier: 1.2, enabled: true });
        addToast('success', 'Multiplier saved!');
      }
    } catch (err) {
      addToast('error', 'Failed to save multiplier');
    }
  };

  // Delete Multiplier
  const handleDeleteMultiplier = async (id) => {
    if (!selectedGuild?.id) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/xp/multipliers/${id}`);
      if (res.data.success) {
        setMultipliersList(prev => prev.filter(m => m.id !== id));
        addToast('success', 'Multiplier removed');
      }
    } catch (err) {
      addToast('error', 'Failed to remove multiplier');
    }
  };

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-4xl mx-auto text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center mx-auto border border-indigo-500/20">
          <Zap className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-white">No Server Selected</h2>
        <p className="text-sm text-slate-400">Please select a server from the header to manage XP & Level Rewards.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-12 text-center text-slate-400 text-sm space-y-3">
        <div className="animate-spin w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full mx-auto"></div>
        <p>Loading XP & Levels System...</p>
      </div>
    );
  }

  // Format Level Up message for preview
  const rawPreviewMessage = settings.levelUpMessage || '🎉 Congratulations!\n\nYou reached **Level {level}**!\n\nKeep chatting to reach the next level!';
  let formattedPreviewText = rawPreviewMessage;
  if (settings.levelUpMention) {
    formattedPreviewText = formattedPreviewText
      .replace(/\s*{user}/g, '')
      .replace(/@User/g, '')
      .replace(/@Alex/g, '')
      .replace(/Congratulations\s*!/gi, 'Congratulations!');
  } else {
    if (formattedPreviewText.includes('{user}')) {
      formattedPreviewText = formattedPreviewText.replace(/{user}/g, 'Alex');
    } else if (/🎉\s*Congratulations\s*!/i.test(formattedPreviewText)) {
      formattedPreviewText = formattedPreviewText.replace(/🎉\s*Congratulations\s*!/i, '🎉 Congratulations Alex!');
    }
  }
  formattedPreviewText = formattedPreviewText
    .replace(/{level}/g, '15')
    .replace(/{server}/g, selectedGuild.name || 'Server');

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 glass-panel p-6 rounded-2xl border border-slate-800">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-amber-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
            <Zap className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-wide font-['Outfit']">XP & Levels System</h1>
            <p className="text-xs text-slate-400">Configure XP & Coin activity rewards, anti-farm rules, voice gains, and level rewards.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchData(true)}
            disabled={refreshing}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleSaveSettings}
            disabled={savingSettings}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-lg shadow-indigo-600/20 transition"
          >
            <Save className="w-3.5 h-3.5" />
            {savingSettings ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3 overflow-x-auto">
        {[
          { id: 'overview', label: 'Overview & Analytics', icon: BarChart3 },
          { id: 'settings', label: 'Settings', icon: SettingsIcon },
          { id: 'notifications', label: '🎉 Level-Up Notifications', icon: Bell },
          { id: 'levelRewards', label: 'Level Rewards', icon: Award },
          { id: 'ignored', label: 'Ignored Entities', icon: EyeOff },
          { id: 'multipliers', label: 'Bonus Multipliers', icon: Sparkles },
          { id: 'logs', label: 'Anti-Abuse Logs', icon: ShieldAlert }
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

      {/* TAB 1: OVERVIEW & ANALYTICS */}
      {activeSubTab === 'overview' && (
        <div className="space-y-6">
          {/* Stat Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
                <span>Coins Earned Today</span>
                <Coins className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-extrabold text-white">{analytics?.coinsToday?.toLocaleString() || 0}</div>
              <div className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold">
                <Sparkles className="w-3 h-3" /> Active economy gain
              </div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
                <span>XP Earned Today</span>
                <Zap className="w-4 h-4 text-indigo-400" />
              </div>
              <div className="text-2xl font-extrabold text-white">{analytics?.xpToday?.toLocaleString() || 0}</div>
              <div className="text-[11px] text-indigo-400 flex items-center gap-1 font-semibold">
                <Flame className="w-3 h-3" /> Community activity
              </div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
                <span>Rewarded Messages</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-extrabold text-white">{analytics?.rewardedMessagesToday?.toLocaleString() || 0}</div>
              <div className="text-[11px] text-slate-400">Valid chat messages</div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
                <span>Spam Blocked Today</span>
                <ShieldAlert className="w-4 h-4 text-rose-400" />
              </div>
              <div className="text-2xl font-extrabold text-white">{analytics?.spamBlockedToday?.toLocaleString() || 0}</div>
              <div className="text-[11px] text-rose-400 flex items-center gap-1 font-semibold">
                <ShieldCheck className="w-3 h-3" /> Anti-farm active
              </div>
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-medium">
                <span>Ignored Entities</span>
                <EyeOff className="w-4 h-4 text-slate-400" />
              </div>
              <div className="text-2xl font-extrabold text-white">{ignoredList.length}</div>
              <div className="text-[11px] text-slate-400">Rules applied</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SETTINGS */}
      {activeSubTab === 'settings' && (
        <div className="glass-panel p-6 rounded-2xl space-y-6">
          <h3 className="text-sm font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
            <Sliders className="w-4 h-4 text-indigo-400" /> XP & Anti-Farm Settings
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">XP Min per Message</label>
              <input
                type="number"
                value={settings.xpMin}
                onChange={(e) => setSettings({ ...settings, xpMin: parseInt(e.target.value) || 0 })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">XP Max per Message</label>
              <input
                type="number"
                value={settings.xpMax}
                onChange={(e) => setSettings({ ...settings, xpMax: parseInt(e.target.value) || 0 })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Message Cooldown (Seconds)</label>
              <input
                type="number"
                value={settings.messageCooldown}
                onChange={(e) => setSettings({ ...settings, messageCooldown: parseInt(e.target.value) || 0 })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Minimum Message Length</label>
              <input
                type="number"
                value={settings.minMessageLength}
                onChange={(e) => setSettings({ ...settings, minMessageLength: parseInt(e.target.value) || 0 })}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: LEVEL REWARDS */}
      {activeSubTab === 'levelRewards' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Level Rewards List</h3>
            <button
              onClick={() => setIsLevelRewardModalOpen(true)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Level Reward
            </button>
          </div>

          <div className="glass-panel p-5 rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-3">Level</th>
                    <th className="pb-3">Reward Type</th>
                    <th className="pb-3">Reward Value</th>
                    <th className="pb-3">Description</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {levelRewardsList.length > 0 ? (
                    levelRewardsList.map(r => (
                      <tr key={r.id} className="hover:bg-slate-800/40">
                        <td className="py-3 font-bold text-amber-400">Level {r.level}</td>
                        <td className="py-3 uppercase text-indigo-300 font-semibold">{r.rewardType}</td>
                        <td className="py-3 font-mono text-slate-200">{r.rewardValue}</td>
                        <td className="py-3 text-slate-400">{r.description || 'N/A'}</td>
                        <td className="py-3 text-right">
                          <button
                            onClick={() => handleDeleteLevelReward(r.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">No level rewards configured yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: 🎉 LEVEL-UP NOTIFICATIONS */}
      {activeSubTab === 'notifications' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-8 items-start">
          {/* Left Column — Form Controls */}
          <div className="space-y-6">

            {/* Main Enable & Channel Controls */}
            <div className="glass-panel p-6 rounded-2xl space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div>
                  <h3 className="font-bold text-white text-sm">Enable Level-Up Notifications</h3>
                  <p className="text-xs text-slate-400">Announce level milestones when members level up in chat or voice</p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.enableLevelUpNotifications}
                    onChange={(e) => setSettings({ ...settings, enableLevelUpNotifications: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              {/* Level-Up Channel Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-indigo-400" /> Level-Up Channel
                </label>
                <select
                  value={settings.levelUpChannelId || ''}
                  onChange={(e) => setSettings({ ...settings, levelUpChannelId: e.target.value })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="">Select a Discord Channel...</option>
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between mt-2">
                  <p className="text-[11px] text-slate-500">Select the channel where level-up messages will be posted.</p>
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    disabled={testingNotification || !settings.levelUpChannelId}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-amber-500 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white font-bold rounded-lg text-xs shadow transition disabled:opacity-50"
                  >
                    <Send className={`w-3.5 h-3.5 ${testingNotification ? 'animate-spin' : ''}`} />
                    {testingNotification ? 'Sending...' : 'Send Test Notification'}
                  </button>
                </div>
              </div>

              {/* Message Editor */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-indigo-400" /> Level-Up Notification Message
                  </label>
                  <div className="flex items-center gap-1 text-[11px]">
                    <span className="text-slate-500">Variables:</span>
                    <button
                      type="button"
                      onClick={() => insertVariable('{user}')}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-400 font-mono text-[10px]"
                    >
                      {'{user}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => insertVariable('{level}')}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-400 font-mono text-[10px]"
                    >
                      {'{level}'}
                    </button>
                    <button
                      type="button"
                      onClick={() => insertVariable('{server}')}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-400 font-mono text-[10px]"
                    >
                      {'{server}'}
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={settings.levelUpMessage || ''}
                  onChange={(e) => setSettings({ ...settings, levelUpMessage: e.target.value })}
                  className="w-full p-3 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500 font-sans"
                />
              </div>

              {/* Options Section */}
              <div className="space-y-3 pt-2">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">Options</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div
                    onClick={() => setSettings({ ...settings, levelUpMention: !settings.levelUpMention })}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                      settings.levelUpMention ? 'bg-indigo-600/10 border-indigo-500/30 text-white' : 'bg-slate-900/40 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="text-xs font-semibold flex items-center gap-2">
                      {settings.levelUpMention ? <CheckSquare className="w-4 h-4 text-indigo-400" /> : <Square className="w-4 h-4 text-slate-600" />}
                      Mention User (@User)
                    </span>
                  </div>

                  <div
                    onClick={() => setSettings({ ...settings, levelUpSendAsEmbed: !settings.levelUpSendAsEmbed })}
                    className={`p-3 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                      settings.levelUpSendAsEmbed ? 'bg-indigo-600/10 border-indigo-500/30 text-white' : 'bg-slate-900/40 border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className="text-xs font-semibold flex items-center gap-2">
                      {settings.levelUpSendAsEmbed ? <CheckSquare className="w-4 h-4 text-indigo-400" /> : <Square className="w-4 h-4 text-slate-600" />}
                      Send as Embed (or Plain Text)
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Embed Styling Section (Conditional) */}
            {settings.levelUpSendAsEmbed && (
              <div className="glass-panel p-6 rounded-2xl space-y-5">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2 pb-3 border-b border-slate-800">
                  <Palette className="w-4 h-4 text-indigo-400" /> Embed Appearance Controls
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  {/* Embed Color */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider">Embed Color</label>
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={settings.levelUpEmbedColor || '#5865F2'}
                        onChange={(e) => setSettings({ ...settings, levelUpEmbedColor: e.target.value })}
                        className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 cursor-pointer p-0.5"
                      />
                      <input
                        type="text"
                        value={settings.levelUpEmbedColor || '#5865F2'}
                        onChange={(e) => setSettings({ ...settings, levelUpEmbedColor: e.target.value })}
                        className="flex-1 px-4 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white font-mono"
                      />
                    </div>
                  </div>

                  {/* Embed Footer */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider">Footer Text</label>
                    <input
                      type="text"
                      value={settings.levelUpEmbedFooter || ''}
                      onChange={(e) => setSettings({ ...settings, levelUpEmbedFooter: e.target.value })}
                      className="w-full px-4 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white"
                    />
                  </div>
                </div>

                {/* Toggles: Timestamp & Server Icon */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/40 border border-slate-700/50">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-indigo-400" />
                      <span className="text-xs font-semibold text-slate-300">Timestamp</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.levelUpShowTimestamp}
                        onChange={(e) => setSettings({ ...settings, levelUpShowTimestamp: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                    </label>
                  </div>

                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/40 border border-slate-700/50">
                    <div className="flex items-center gap-2">
                      <Image className="w-4 h-4 text-indigo-400" />
                      <span className="text-xs font-semibold text-slate-300">Server Icon</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.levelUpShowServerIcon}
                        onChange={(e) => setSettings({ ...settings, levelUpShowServerIcon: e.target.checked })}
                        className="sr-only peer"
                      />
                      <div className="w-9 h-5 bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column — Live Discord Notification Preview */}
          <div className="lg:sticky lg:top-6 space-y-4">
            <div className="flex items-center gap-2 mb-1">
              <Eye className="w-4 h-4 text-indigo-400" />
              <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">Dashboard Live Preview</span>
            </div>

            {/* Discord Mockup Container */}
            <div className="rounded-xl overflow-hidden bg-[#2b2d31] shadow-2xl border border-slate-800">
              <div className="px-4 py-2.5 bg-[#313338] border-b border-[#1e1f22] flex items-center gap-2">
                <Hash className="w-4 h-4 text-[#80848e]" />
                <span className="text-sm font-semibold text-[#f2f3f5]">
                  {channels.find(c => c.id === settings.levelUpChannelId)?.name || 'level-up'}
                </span>
              </div>

              <div className="p-4 space-y-3 min-h-[200px]">
                <div className="flex gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-500 to-indigo-600 flex items-center justify-center text-white text-sm font-bold shrink-0 shadow">
                    V
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-semibold text-[#f2f3f5]">Vishwa Bot</span>
                      <span className="px-1 py-px rounded text-[10px] font-semibold bg-[#5865f2] text-white">BOT</span>
                      <span className="text-[11px] text-[#80848e]">Today at {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>

                    {/* Notification Content */}
                    {settings.levelUpSendAsEmbed ? (
                      <div className="space-y-1.5">
                        {settings.levelUpMention && (
                          <div className="text-xs text-[#5865f2] font-semibold">@Alex</div>
                        )}
                        <div
                          className="max-w-[380px] rounded bg-[#2f3136] border-l-4 overflow-hidden p-3"
                          style={{ borderLeftColor: settings.levelUpEmbedColor || '#5865F2' }}
                        >
                          {settings.levelUpShowServerIcon && (
                            <div className="float-right ml-3 mb-1">
                              <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-slate-600 to-slate-700 flex items-center justify-center text-white text-xs font-bold">
                                {selectedGuild.name?.charAt(0) || 'S'}
                              </div>
                            </div>
                          )}
                          <div className="text-xs text-[#dbdee1] leading-relaxed font-sans">
                            {formattedPreviewText}
                          </div>
                          {(settings.levelUpEmbedFooter || settings.levelUpShowTimestamp) && (
                            <div className="text-[10px] text-[#80848e] pt-2 mt-2 border-t border-[#3f4147] clear-both">
                              {settings.levelUpEmbedFooter || ''}
                              {settings.levelUpShowTimestamp ? ` • Today at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-[#dbdee1] font-sans pt-1">
                        {formattedPreviewText}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300">
              💡 <strong>Note:</strong> Level-up notifications only announce the level achievement. No economy, coins, or shop reward data is attached.
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: IGNORED ENTITIES */}
      {activeSubTab === 'ignored' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Ignored Entities (Channels, Roles, Users)</h3>
            <button
              onClick={() => setIsIgnoredModalOpen(true)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Ignored Entity
            </button>
          </div>

          <div className="glass-panel p-5 rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-3">Type</th>
                    <th className="pb-3">Entity ID</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {ignoredList.length > 0 ? (
                    ignoredList.map(i => (
                      <tr key={i.id} className="hover:bg-slate-800/40">
                        <td className="py-3 uppercase font-bold text-slate-300">{i.entityType}</td>
                        <td className="py-3 font-mono text-indigo-300">{i.entityId}</td>
                        <td className="py-3 text-right">
                          <button
                            onClick={() => handleDeleteIgnored(i.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-slate-500">No ignored entities configured yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: MULTIPLIERS */}
      {activeSubTab === 'multipliers' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Bonus Multipliers</h3>
            <button
              onClick={() => setIsMultiplierModalOpen(true)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" /> Add Multiplier
            </button>
          </div>

          <div className="glass-panel p-5 rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-3">Label</th>
                    <th className="pb-3">Type</th>
                    <th className="pb-3">XP Multiplier</th>
                    <th className="pb-3">Coin Multiplier</th>
                    <th className="pb-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {multipliersList.length > 0 ? (
                    multipliersList.map(m => (
                      <tr key={m.id} className="hover:bg-slate-800/40">
                        <td className="py-3 font-semibold text-white">{m.label}</td>
                        <td className="py-3 uppercase text-indigo-300 font-semibold">{m.multiplierType}</td>
                        <td className="py-3 font-bold text-emerald-400">{m.xpMultiplier}x</td>
                        <td className="py-3 font-bold text-amber-400">{m.coinMultiplier}x</td>
                        <td className="py-3 text-right">
                          <button
                            onClick={() => handleDeleteMultiplier(m.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">No multipliers configured yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: LOGS */}
      {activeSubTab === 'logs' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Anti-Abuse & Anti-Farm Logs</h3>
            <span className="text-xs text-slate-400">Track blocked spam, cooldown violations, and message rollbacks</span>
          </div>

          <div className="glass-panel p-5 rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="pb-3">Timestamp</th>
                    <th className="pb-3">User ID</th>
                    <th className="pb-3">Reason</th>
                    <th className="pb-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {logsList.length > 0 ? (
                    logsList.map(log => (
                      <tr key={log.id} className="hover:bg-slate-800/40">
                        <td className="py-3 text-slate-400 font-mono">{new Date(log.timestamp).toLocaleString()}</td>
                        <td className="py-3 font-mono text-indigo-300">{log.userId}</td>
                        <td className="py-3 font-bold text-rose-400 uppercase">{log.reason}</td>
                        <td className="py-3 text-slate-300">{log.details || 'N/A'}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">No anti-farm logs recorded yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: LEVEL REWARD */}
      {isLevelRewardModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-md w-full border border-slate-700 space-y-4">
            <h3 className="text-base font-bold text-white">Add Level Reward</h3>
            <form onSubmit={handleAddLevelReward} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Target Level</label>
                <input
                  type="number"
                  min="1"
                  value={newRewardForm.level}
                  onChange={(e) => setNewRewardForm({ ...newRewardForm, level: parseInt(e.target.value) || 1 })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Reward Type</label>
                <select
                  value={newRewardForm.rewardType}
                  onChange={(e) => setNewRewardForm({ ...newRewardForm, rewardType: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="coins">Economy Coins</option>
                  <option value="role">Discord Role</option>
                  <option value="badge">Badge</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Reward Value</label>
                <input
                  type="text"
                  placeholder="e.g. 500 or Role ID"
                  value={newRewardForm.rewardValue}
                  onChange={(e) => setNewRewardForm({ ...newRewardForm, rewardValue: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
                <input
                  type="text"
                  placeholder="Optional description"
                  value={newRewardForm.description}
                  onChange={(e) => setNewRewardForm({ ...newRewardForm, description: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsLevelRewardModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                >
                  Add Reward
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: IGNORED ENTITY */}
      {isIgnoredModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-md w-full border border-slate-700 space-y-4">
            <h3 className="text-base font-bold text-white">Add Ignored Entity</h3>
            <form onSubmit={handleAddIgnored} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Entity Type</label>
                <select
                  value={newIgnoredForm.entityType}
                  onChange={(e) => setNewIgnoredForm({ ...newIgnoredForm, entityType: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="channel">Channel</option>
                  <option value="category">Category</option>
                  <option value="role">Role</option>
                  <option value="user">User</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Entity ID</label>
                <input
                  type="text"
                  placeholder="Enter Discord ID (Channel, Role, User ID)"
                  value={newIgnoredForm.entityId}
                  onChange={(e) => setNewIgnoredForm({ ...newIgnoredForm, entityId: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsIgnoredModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                >
                  Add Ignored
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MULTIPLIER */}
      {isMultiplierModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="glass-panel p-6 rounded-2xl max-w-md w-full border border-slate-700 space-y-4">
            <h3 className="text-base font-bold text-white">Add Bonus Multiplier</h3>
            <form onSubmit={handleAddMultiplier} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Multiplier Type</label>
                <select
                  value={newMultiplierForm.multiplierType}
                  onChange={(e) => setNewMultiplierForm({ ...newMultiplierForm, multiplierType: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="role">Role</option>
                  <option value="booster">Server Booster</option>
                  <option value="weekend">Weekend Event</option>
                  <option value="vip">VIP Member</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Label</label>
                <input
                  type="text"
                  value={newMultiplierForm.label}
                  onChange={(e) => setNewMultiplierForm({ ...newMultiplierForm, label: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Target ID (Role ID if applicable)</label>
                <input
                  type="text"
                  value={newMultiplierForm.targetId}
                  onChange={(e) => setNewMultiplierForm({ ...newMultiplierForm, targetId: e.target.value })}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">XP Multiplier</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1.0"
                    value={newMultiplierForm.xpMultiplier}
                    onChange={(e) => setNewMultiplierForm({ ...newMultiplierForm, xpMultiplier: parseFloat(e.target.value) || 1.0 })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Coin Multiplier</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1.0"
                    value={newMultiplierForm.coinMultiplier}
                    onChange={(e) => setNewMultiplierForm({ ...newMultiplierForm, coinMultiplier: parseFloat(e.target.value) || 1.0 })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsMultiplierModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                >
                  Save Multiplier
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
