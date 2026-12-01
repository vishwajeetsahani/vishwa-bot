import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useToast } from '../context/ToastContext';
import {
  Map, Plus, Search, Filter, RefreshCw, Edit2, Copy, Trash2,
  CheckCircle2, XCircle, Clock, Calendar, Gift, Award, Coins, Zap,
  Shield, ChevronLeft, ChevronRight, Layers, Tag, Eye, Image as ImageIcon,
  CheckSquare, Sparkles, HelpCircle, ArrowUpDown, Save
} from 'lucide-react';
import EmojiRenderer from './EmojiRenderer';
import { formatCurrency, formatCurrencyText } from '../utils/currency';

export default function QuestManager({ guildId }) {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [subTab, setSubTab] = useState('generator'); // 'generator' or 'crud'
  const [savingSettings, setSavingSettings] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [currencySymbol, setCurrencySymbol] = useState('🪙');
  const [currencyName, setCurrencyName] = useState('Coins');

  useEffect(() => {
    const fetchEcoSettings = async () => {
      if (!guildId) return;
      try {
        const res = await api.get(`/guilds/${guildId}/economy/settings`);
        if (res.data.success) {
          if (res.data.settings?.currencySymbol) {
            setCurrencySymbol(res.data.settings.currencySymbol);
          }
          if (res.data.settings?.currencyName) {
            setCurrencyName(res.data.settings.currencyName);
          }
        }
      } catch (err) {
        console.error('Failed to fetch economy settings in QuestManager:', err);
      }
    };
    fetchEcoSettings();
  }, [guildId]);

  const [settings, setSettings] = useState({
    autoGeneration: true,
    dailyQuestCount: 4,
    weeklyQuestCount: 5,
    monthlyQuestCount: 5,
    dailyRewardCoinsMin: 10,
    dailyRewardCoinsMax: 50,
    dailyRewardXpMin: 10,
    dailyRewardXpMax: 40,
    weeklyRewardCoinsMin: 150,
    weeklyRewardCoinsMax: 500,
    weeklyRewardXpMin: 100,
    weeklyRewardXpMax: 300,
    monthlyRewardCoinsMin: 500,
    monthlyRewardCoinsMax: 1500,
    monthlyRewardXpMin: 500,
    monthlyRewardXpMax: 1000,
    resetHour: 0,
    enableEventQuests: true,
    questChannelId: '',
    questLogChannelId: '',
    questPanelMessageId: ''
  });

  // Social Quests States
  const [socialQuests, setSocialQuests] = useState([]);
  const [socialSubmissions, setSocialSubmissions] = useState([]);
  const [loadingSocial, setLoadingSocial] = useState(false);
  const [savingSocialQuest, setSavingSocialQuest] = useState(null);

  // Search, Filter, Sort, Pagination States
  const [quests, setQuests] = useState([]);
  const [pagination, setPagination] = useState({ currentPage: 1, totalPages: 1, totalCount: 0, limit: 10 });
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [objectiveFilter, setObjectiveFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState('desc');
  const [page, setPage] = useState(1);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingQuest, setEditingQuest] = useState(null);
  const [formTab, setFormTab] = useState('basic');

  // Form State
  const [questForm, setQuestForm] = useState({
    name: '',
    description: '',
    icon: '🗺️',
    bannerImage: '',
    category: 'General',
    questType: 'Daily',
    objectiveType: 'message_count',
    targetValue: 100,
    rewards: [
      { rewardType: 'coins', rewardValue: '500' }
    ],
    startDate: '',
    endDate: '',
    cooldown: 0,
    repeatable: true,
    maxCompletions: 0,
    enabled: true
  });

  const fetchSettings = async () => {
    try {
      const res = await api.get(`/guilds/${guildId}/quests/settings`);
      if (res.data.success && res.data.settings) {
        setSettings(res.data.settings);
      }
    } catch (err) {
      console.error('Failed to fetch quest settings:', err);
    }
  };

  const handleSaveSettings = async () => {
    try {
      setSavingSettings(true);
      const res = await api.post(`/guilds/${guildId}/quests/settings`, settings);
      if (res.data.success) {
        addToast('success', '✔ Quest settings saved successfully!');
        if (res.data.settings) setSettings(res.data.settings);
      }
    } catch (err) {
      addToast('error', 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRotate = async () => {
    if (!window.confirm('Are you sure you want to force manual quest rotation? This will deactivate the current active quest cycle and roll a new set immediately.')) return;
    try {
      setRotating(true);
      const res = await api.post(`/guilds/${guildId}/quests/rotate`);
      if (res.data.success) {
        addToast('success', res.data.message || 'Quests rotated successfully!');
        fetchQuests();
      }
    } catch (err) {
      addToast('error', 'Failed to rotate quests');
    } finally {
      setRotating(false);
    }
  };

  const fetchSocialData = async () => {
    try {
      setLoadingSocial(true);
      const res = await api.get(`/guilds/${guildId}/social-quests`);
      if (res.data.success) {
        setSocialQuests(res.data.quests || []);
        setSocialSubmissions(res.data.submissions || []);
      }
    } catch (err) {
      addToast('error', 'Failed to fetch social media quests data');
    } finally {
      setLoadingSocial(false);
    }
  };

  const handleSaveSocialQuest = async (type, questData) => {
    try {
      setSavingSocialQuest(type);
      const res = await api.post(`/guilds/${guildId}/social-quests/settings`, {
        type,
        ...questData
      });
      if (res.data.success) {
        addToast('success', `✔ ${type === 'youtube' ? 'YouTube' : 'Instagram'} quest updated successfully!`);
        fetchSocialData();
      }
    } catch (err) {
      addToast('error', 'Failed to save social quest settings');
    } finally {
      setSavingSocialQuest(null);
    }
  };

  const handleReviewSubmission = async (submissionId, status, reason = '') => {
    try {
      const res = await api.post(`/guilds/${guildId}/social-quests/submissions/${submissionId}/review`, {
        status,
        reason,
        adminName: 'Admin'
      });
      if (res.data.success) {
        addToast('success', `✔ Submission has been ${status}!`);
        fetchSocialData();
      }
    } catch (err) {
      addToast('error', err.response?.data?.error || `Failed to review submission`);
    }
  };

  const fetchQuests = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setRefreshing(true);
    try {
      const res = await api.get(`/guilds/${guildId}/quests`, {
        params: {
          search,
          category: categoryFilter,
          questType: typeFilter,
          objectiveType: objectiveFilter,
          enabled: statusFilter,
          sortBy,
          sortOrder,
          page,
          limit: 8
        }
      });

      if (res.data.success) {
        setQuests(res.data.quests || []);
        if (res.data.pagination) {
          setPagination(res.data.pagination);
        }
      }
    } catch (err) {
      console.error('Failed to fetch quests:', err);
      addToast('error', 'Failed to load quests');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (guildId) {
      if (subTab === 'social') {
        fetchSocialData();
      } else {
        fetchQuests();
        fetchSettings();
      }
    }
  }, [guildId, subTab, search, categoryFilter, typeFilter, objectiveFilter, statusFilter, sortBy, sortOrder, page]);

  // Open Create Modal
  const handleOpenCreateModal = () => {
    setEditingQuest(null);
    setFormTab('basic');
    setQuestForm({
      name: '',
      description: '',
      icon: '🗺️',
      bannerImage: '',
      category: 'General',
      questType: 'Daily',
      objectiveType: 'message_count',
      targetValue: 100,
      rewards: [{ rewardType: 'coins', rewardValue: '500' }],
      startDate: '',
      endDate: '',
      cooldown: 0,
      repeatable: true,
      maxCompletions: 0,
      enabled: true
    });
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (quest) => {
    setEditingQuest(quest);
    setFormTab('basic');
    setQuestForm({
      name: quest.name || '',
      description: quest.description || '',
      icon: quest.icon || '🗺️',
      bannerImage: quest.bannerImage || '',
      category: quest.category || 'General',
      questType: quest.questType || 'Daily',
      objectiveType: quest.objectiveType || 'message_count',
      targetValue: quest.targetValue || 1,
      rewards: Array.isArray(quest.rewards) && quest.rewards.length > 0 ? quest.rewards : [{ rewardType: 'coins', rewardValue: '500' }],
      startDate: quest.startDate ? quest.startDate.substring(0, 16) : '',
      endDate: quest.endDate ? quest.endDate.substring(0, 16) : '',
      cooldown: quest.cooldown || 0,
      repeatable: quest.repeatable !== undefined ? quest.repeatable : true,
      maxCompletions: quest.maxCompletions || 0,
      enabled: quest.enabled !== undefined ? quest.enabled : true
    });
    setIsModalOpen(true);
  };

  // Save Quest Handler
  const handleSaveQuest = async (e) => {
    e.preventDefault();
    if (!questForm.name.trim()) {
      addToast('error', 'Quest name is required');
      return;
    }

    try {
      if (editingQuest) {
        const res = await api.put(`/guilds/${guildId}/quests/${editingQuest.id}`, questForm);
        if (res.data.success) {
          addToast('success', '🎉 Quest updated successfully!');
          setIsModalOpen(false);
          fetchQuests(true);
        }
      } else {
        const res = await api.post(`/guilds/${guildId}/quests`, questForm);
        if (res.data.success) {
          addToast('success', '🎉 New quest created successfully!');
          setIsModalOpen(false);
          fetchQuests(true);
        }
      }
    } catch (err) {
      console.error('Failed to save quest:', err);
      addToast('error', err.response?.data?.error || 'Failed to save quest');
    }
  };

  // Duplicate Quest Handler
  const handleDuplicateQuest = async (questId) => {
    try {
      const res = await api.post(`/guilds/${guildId}/quests/${questId}/duplicate`);
      if (res.data.success) {
        addToast('success', '✔ Quest duplicated!');
        fetchQuests(true);
      }
    } catch (err) {
      addToast('error', 'Failed to duplicate quest');
    }
  };

  // Delete Quest Handler
  const handleDeleteQuest = async (questId) => {
    if (!window.confirm('Are you sure you want to delete this quest?')) return;
    try {
      const res = await api.delete(`/guilds/${guildId}/quests/${questId}`);
      if (res.data.success) {
        addToast('success', '✔ Quest deleted');
        fetchQuests(true);
      }
    } catch (err) {
      addToast('error', 'Failed to delete quest');
    }
  };

  // Toggle Quest Enable/Disable
  const handleToggleQuest = async (questId, currentStatus) => {
    try {
      const res = await api.patch(`/guilds/${guildId}/quests/${questId}/toggle`, { enabled: !currentStatus });
      if (res.data.success) {
        addToast('success', `Quest ${!currentStatus ? 'enabled' : 'disabled'}`);
        fetchQuests(true);
      }
    } catch (err) {
      addToast('error', 'Failed to toggle quest status');
    }
  };

  // Multi-Reward Form Helpers
  const handleAddReward = () => {
    setQuestForm(prev => ({
      ...prev,
      rewards: [...prev.rewards, { rewardType: 'coins', rewardValue: '100' }]
    }));
  };

  const handleRemoveReward = (index) => {
    setQuestForm(prev => ({
      ...prev,
      rewards: prev.rewards.filter((_, i) => i !== index)
    }));
  };

  const handleUpdateReward = (index, field, val) => {
    setQuestForm(prev => {
      const newRewards = [...prev.rewards];
      newRewards[index] = { ...newRewards[index], [field]: val };
      return { ...prev, rewards: newRewards };
    });
  };

  const getQuestTypeBadge = (type) => {
    const map = {
      Daily: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20',
      Weekly: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
      Monthly: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
      Manual: 'bg-slate-500/10 text-slate-400 border-slate-500/20',
      Event: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
      'One-Time': 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
    };
    return (
      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${map[type] || map.Daily}`}>
        {type}
      </span>
    );
  };

  const getObjectiveLabel = (objType) => {
    const labels = {
      message_count: 'Send Messages',
      voice_minutes: 'Voice Minutes',
      earn_xp: 'Earn XP',
      spend_coins: 'Spend Coins',
      buy_item: 'Buy Shop Item',
      invite_members: 'Invite Members',
      manual: 'Manual Verification',
      custom: 'Custom Objective'
    };
    return labels[objType] || objType;
  };

  return (
    <div className="space-y-6">
      {/* Sub-tab Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-800">
        <button
          onClick={() => setSubTab('generator')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap ${
            subTab === 'generator'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white font-bold shadow-lg shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>⚙️ Quest Generator & Rotations</span>
        </button>
        <button
          onClick={() => setSubTab('crud')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap ${
            subTab === 'crud'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white font-bold shadow-lg shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>🛠️ Manual Quest Creator (CRUD)</span>
        </button>
        <button
          onClick={() => setSubTab('social')}
          className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap ${
            subTab === 'social'
              ? 'bg-gradient-to-r from-indigo-600 to-violet-500 text-white font-bold shadow-lg shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>⭐ Social Media Quests</span>
        </button>
      </div>

      {subTab === 'generator' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 select-none">
          {/* Setup & Configurations */}
          <div className="lg:col-span-2 space-y-8">
            {/* General settings */}
            <div className="glass-panel p-6 rounded-2xl border border-slate-800/80 space-y-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Shield className="w-4 h-4 text-indigo-400" />
                  General Generator Controls
                </h3>
                <div className="flex gap-2">
                  <button
                    onClick={handleRotate}
                    disabled={rotating}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 text-xs font-semibold hover:bg-slate-700 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                    Force Rotation
                  </button>
                  <button
                    onClick={handleSaveSettings}
                    disabled={savingSettings}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-500 text-white text-xs font-bold transition"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingSettings ? 'Saving...' : 'Save Settings'}
                  </button>
                </div>
              </div>
              <hr className="border-slate-800" />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/30 border border-slate-800">
                  <div>
                    <label className="font-semibold text-slate-200">Auto Generation</label>
                    <p className="text-[10px] text-slate-400 mt-0.5">Enable auto daily/weekly/monthly rotations</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoGeneration}
                    onChange={(e) => setSettings({ ...settings, autoGeneration: e.target.checked })}
                    className="w-4 h-4 rounded text-indigo-600 bg-slate-900 border-slate-700 focus:ring-indigo-500 focus:ring-offset-slate-900 focus:ring-2"
                  />
                </div>

                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/30 border border-slate-800">
                  <div>
                    <label className="font-semibold text-slate-200">Enable Event Quests</label>
                    <p className="text-[10px] text-slate-400 mt-0.5">Allow auto event quest generation</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.enableEventQuests}
                    onChange={(e) => setSettings({ ...settings, enableEventQuests: e.target.checked })}
                    className="w-4 h-4 rounded text-indigo-600 bg-slate-900 border-slate-700 focus:ring-indigo-500 focus:ring-offset-slate-900 focus:ring-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-200">Reset Hour (Server Time UTC)</label>
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={settings.resetHour}
                    onChange={(e) => setSettings({ ...settings, resetHour: parseInt(e.target.value) || 0 })}
                    className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-200">Quest Channel ID</label>
                  <input
                    type="text"
                    value={settings.questChannelId || ''}
                    onChange={(e) => setSettings({ ...settings, questChannelId: e.target.value })}
                    placeholder="e.g. 107655573110844"
                    className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold text-slate-200">Quest Log Channel ID</label>
                  <input
                    type="text"
                    value={settings.questLogChannelId || ''}
                    onChange={(e) => setSettings({ ...settings, questLogChannelId: e.target.value })}
                    placeholder="e.g. 107655573110844"
                    className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white font-mono"
                  />
                </div>
              </div>

              {/* Action buttons for panel configuration */}
              <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => handlePanelAction('create')}
                  className="px-4 py-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-300 text-xs font-semibold hover:bg-indigo-500 hover:text-white transition"
                >
                  📺 Create Quest Panel
                </button>
                <button
                  type="button"
                  onClick={() => handlePanelAction('recreate')}
                  className="px-4 py-2 rounded-xl border border-purple-500/30 bg-purple-500/10 text-purple-300 text-xs font-semibold hover:bg-purple-500 hover:text-white transition"
                >
                  🔄 Recreate Panel
                </button>
                <button
                  type="button"
                  onClick={() => handlePanelAction('delete')}
                  className="px-4 py-2 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs font-semibold hover:bg-rose-500/10 hover:border-rose-500 text-rose-400 transition"
                >
                  🗑️ Delete Panel
                </button>
                <button
                  type="button"
                  onClick={() => handlePanelAction('test-log')}
                  className="px-4 py-2 rounded-xl border border-slate-700 bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700 hover:text-white transition"
                >
                  🧪 Test Quest Log
                </button>
              </div>
            </div>

            {/* Daily, Weekly, Monthly Pools Controls */}
            <div className="glass-panel p-6 rounded-2xl border border-slate-800/80 space-y-6">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Layers className="w-4 h-4 text-indigo-400" />
                Rotation Tiers & Reward Ranges
              </h3>
              <hr className="border-slate-800" />

              {/* Daily */}
              <div className="space-y-4">
                <div className="flex justify-between items-center bg-slate-800/40 p-3 rounded-xl border border-slate-850 text-xs">
                  <span className="font-bold text-indigo-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Daily Quests Settings
                  </span>
                  <span className="text-[10px] text-slate-400">Daily Limit Target: 100–150 Coins</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-1.5">
                    <label className="text-slate-400">Quest Count</label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={settings.dailyQuestCount}
                      onChange={(e) => setSettings({ ...settings, dailyQuestCount: parseInt(e.target.value) || 4 })}
                      className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400">Coins Reward Range</label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={settings.dailyRewardCoinsMin}
                        onChange={(e) => setSettings({ ...settings, dailyRewardCoinsMin: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                      <span className="text-slate-500">to</span>
                      <input
                        type="number"
                        value={settings.dailyRewardCoinsMax}
                        onChange={(e) => setSettings({ ...settings, dailyRewardCoinsMax: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400">XP Reward Range</label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={settings.dailyRewardXpMin}
                        onChange={(e) => setSettings({ ...settings, dailyRewardXpMin: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                      <span className="text-slate-500">to</span>
                      <input
                        type="number"
                        value={settings.dailyRewardXpMax}
                        onChange={(e) => setSettings({ ...settings, dailyRewardXpMax: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Weekly */}
              <div className="space-y-4 pt-4 border-t border-slate-800">
                <div className="flex justify-between items-center bg-slate-800/40 p-3 rounded-xl border border-slate-850 text-xs">
                  <span className="font-bold text-purple-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Weekly Quests Settings
                  </span>
                  <span className="text-[10px] text-slate-400">Weekly Limit Target: 500–1500 Coins</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-1.5">
                    <label className="text-slate-400">Quest Count</label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={settings.weeklyQuestCount}
                      onChange={(e) => setSettings({ ...settings, weeklyQuestCount: parseInt(e.target.value) || 5 })}
                      className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400">Coins Reward Range</label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={settings.weeklyRewardCoinsMin}
                        onChange={(e) => setSettings({ ...settings, weeklyRewardCoinsMin: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                      <span className="text-slate-500">to</span>
                      <input
                        type="number"
                        value={settings.weeklyRewardCoinsMax}
                        onChange={(e) => setSettings({ ...settings, weeklyRewardCoinsMax: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400">XP Reward Range</label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={settings.weeklyRewardXpMin}
                        onChange={(e) => setSettings({ ...settings, weeklyRewardXpMin: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                      <span className="text-slate-500">to</span>
                      <input
                        type="number"
                        value={settings.weeklyRewardXpMax}
                        onChange={(e) => setSettings({ ...settings, weeklyRewardXpMax: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Monthly */}
              <div className="space-y-4 pt-4 border-t border-slate-800">
                <div className="flex justify-between items-center bg-slate-800/40 p-3 rounded-xl border border-slate-850 text-xs">
                  <span className="font-bold text-amber-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" /> Monthly Quests Settings
                  </span>
                  <span className="text-[10px] text-slate-400">Monthly Limit Target: 2500–5000 Coins</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-1.5">
                    <label className="text-slate-400">Quest Count</label>
                    <input
                      type="number"
                      min="1"
                      max="10"
                      value={settings.monthlyQuestCount}
                      onChange={(e) => setSettings({ ...settings, monthlyQuestCount: parseInt(e.target.value) || 5 })}
                      className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400">Coins Reward Range</label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={settings.monthlyRewardCoinsMin}
                        onChange={(e) => setSettings({ ...settings, monthlyRewardCoinsMin: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                      <span className="text-slate-500">to</span>
                      <input
                        type="number"
                        value={settings.monthlyRewardCoinsMax}
                        onChange={(e) => setSettings({ ...settings, monthlyRewardCoinsMax: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-slate-400">XP Reward Range</label>
                    <div className="flex gap-2 items-center">
                      <input
                        type="number"
                        value={settings.monthlyRewardXpMin}
                        onChange={(e) => setSettings({ ...settings, monthlyRewardXpMin: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                      <span className="text-slate-500">to</span>
                      <input
                        type="number"
                        value={settings.monthlyRewardXpMax}
                        onChange={(e) => setSettings({ ...settings, monthlyRewardXpMax: parseInt(e.target.value) || 0 })}
                        className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

            </div>
          </div>

          {/* Generated Quests Preview */}
          <div className="space-y-6">
            <div className="glass-panel p-6 rounded-2xl border border-slate-800/80 space-y-4">
              <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Award className="w-4 h-4 text-indigo-400" />
                Active Generated Quests ({quests.filter(q => q.enabled && q.startDate && q.endDate).length})
              </h3>
              <hr className="border-slate-800" />

              <div className="space-y-3.5 max-h-[500px] overflow-y-auto pr-1">
                {quests.filter(q => q.enabled && q.startDate && q.endDate).length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">No generated quests currently active. Try force-rotating quests above.</p>
                ) : (
                  quests.filter(q => q.enabled && q.startDate && q.endDate).map((q) => {
                    let badgeColor = 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20';
                    if (q.questType === 'Weekly') badgeColor = 'bg-purple-500/10 text-purple-400 border-purple-500/20';
                    if (q.questType === 'Monthly') badgeColor = 'bg-amber-500/10 text-amber-400 border-amber-500/20';

                    const coinReward = q.rewards?.find(r => r.type === 'coins' || r.rewardType === 'coins')?.value || 0;
                    const xpReward = q.rewards?.find(r => r.type === 'xp' || r.rewardType === 'xp')?.value || 0;

                    return (
                      <div key={q.id} className="p-3.5 rounded-xl bg-slate-900 border border-slate-850 hover:border-slate-800 transition">
                        <div className="flex items-start justify-between gap-2.5">
                          <span className="text-lg">{q.icon || '🗺️'}</span>
                          <div className="flex-1 min-w-0">
                            <h4 className="text-xs font-bold text-white truncate">{q.name}</h4>
                            <span className={`inline-block px-1.5 py-0.5 rounded text-[8px] font-semibold border ${badgeColor} mt-1`}>
                              {q.questType}
                            </span>
                          </div>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-2 font-medium leading-relaxed">{q.description}</p>
                        <div className="mt-3 flex justify-between items-center text-[10px] font-semibold text-slate-300">
                          <span>Target: {q.targetValue}</span>
                          <span className="text-indigo-400 flex items-center gap-1">
                            <span>+</span>
                            {formatCurrency(coinReward, { currencySymbol, currencyName })}
                            <span className="mx-1">|</span>
                            <span>✨+{xpReward}</span>
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'social' && (
        <SocialQuestsManager
          guildId={guildId}
          socialQuests={socialQuests}
          socialSubmissions={socialSubmissions}
          loadingSocial={loadingSocial}
          savingSocialQuest={savingSocialQuest}
          onSave={handleSaveSocialQuest}
          onReview={handleReviewSubmission}
        />
      )}

      {subTab === 'crud' && (
        <>
          {/* Top Action & Filter Controls */}
          <div className="glass-panel p-5 rounded-2xl space-y-4 border border-slate-800">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search quests by name, description, category..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  className="w-full bg-slate-900/90 text-white text-xs pl-10 pr-4 py-2.5 rounded-xl border border-slate-700/60 focus:border-indigo-500 focus:outline-none transition"
                />
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => fetchQuests(true)}
                  disabled={refreshing}
                  className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition border border-slate-700"
                  title="Refresh Quests"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>

                <button
                  onClick={handleOpenCreateModal}
                  className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-indigo-600/20 transition"
                >
                  <Plus className="w-4 h-4" /> Create New Quest
                </button>
              </div>
            </div>

            {/* Filter Dropdowns Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 pt-2 border-t border-slate-800/60">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Category</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
                  className="w-full bg-slate-900 text-xs text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700/60 focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  <option value="General">General</option>
                  <option value="Chat">Chat</option>
                  <option value="Voice">Voice</option>
                  <option value="Economy">Economy</option>
                  <option value="Social">Social</option>
                  <option value="Event">Event</option>
                  <option value="Custom">Custom</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Quest Type</label>
                <select
                  value={typeFilter}
                  onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
                  className="w-full bg-slate-900 text-xs text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700/60 focus:outline-none"
                >
                  <option value="all">All Quest Types</option>
                  <option value="Daily">Daily</option>
                  <option value="Weekly">Weekly</option>
                  <option value="Monthly">Monthly</option>
                  <option value="Manual">Manual</option>
                  <option value="Event">Event</option>
                  <option value="One-Time">One-Time</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Objective</label>
                <select
                  value={objectiveFilter}
                  onChange={(e) => { setObjectiveFilter(e.target.value); setPage(1); }}
                  className="w-full bg-slate-900 text-xs text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700/60 focus:outline-none"
                >
                  <option value="all">All Objectives</option>
                  <option value="message_count">Send Messages</option>
                  <option value="voice_minutes">Voice Minutes</option>
                  <option value="earn_xp">Earn XP</option>
                  <option value="spend_coins">Spend Coins</option>
                  <option value="buy_item">Buy Shop Item</option>
                  <option value="invite_members">Invite Members</option>
                  <option value="manual">Manual Verification</option>
                  <option value="custom">Custom Objective</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Status</label>
                <select
                  value={statusFilter}
                  onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
                  className="w-full bg-slate-900 text-xs text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700/60 focus:outline-none"
                >
                  <option value="all">All Status</option>
                  <option value="true">Enabled Only</option>
                  <option value="false">Disabled Only</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">Sort By</label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="w-full bg-slate-900 text-xs text-slate-300 px-3 py-1.5 rounded-lg border border-slate-700/60 focus:outline-none"
                >
                  <option value="createdAt">Date Created</option>
                  <option value="name">Quest Name</option>
                  <option value="targetValue">Goal Target</option>
                </select>
              </div>
            </div>
          </div>

          {/* Quests Display Grid */}
          {loading ? (
            <div className="p-12 text-center text-slate-400 text-sm space-y-3">
              <div className="animate-spin w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full mx-auto"></div>
              <p>Loading Quest Manager...</p>
            </div>
          ) : (
            <>
              {quests.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {quests.map((quest) => (
                <div
                  key={quest.id}
                  className={`glass-panel p-5 rounded-2xl border transition-all space-y-4 flex flex-col justify-between ${
                    quest.enabled ? 'border-slate-800 hover:border-slate-700' : 'border-rose-900/40 opacity-75 bg-slate-950/40'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-2xl shrink-0">
                          {quest.icon || '🗺️'}
                        </div>
                        <div>
                          <h3 className="font-bold text-white text-sm flex items-center gap-2">
                            {quest.name}
                          </h3>
                          <p className="text-xs text-slate-400 line-clamp-1">{quest.description || 'No description provided.'}</p>
                        </div>
                      </div>

                      {/* Enable Switch */}
                      <label className="relative inline-flex items-center cursor-pointer shrink-0" title={quest.enabled ? 'Enabled' : 'Disabled'}>
                        <input
                          type="checkbox"
                          checked={quest.enabled}
                          onChange={() => handleToggleQuest(quest.id, quest.enabled)}
                          className="sr-only peer"
                        />
                        <div className="w-9 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                      </label>
                    </div>

                    {/* Badges Row */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {getQuestTypeBadge(quest.questType)}
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                        📁 {quest.category}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                        🎯 Goal: {quest.targetValue.toLocaleString()} {getObjectiveLabel(quest.objectiveType)}
                      </span>
                    </div>

                    {/* Rewards List Pills */}
                    <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1.5">
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                        <Gift className="w-3 h-3 text-amber-400" /> Quest Rewards ({quest.rewards?.length || 0})
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {Array.isArray(quest.rewards) && quest.rewards.length > 0 ? (
                          quest.rewards.map((r, idx) => (
                            <span key={idx} className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-800 text-amber-300 border border-slate-700 flex items-center gap-1">
                              {r.rewardType === 'coins' ? (
                                <>
                                  <span>+</span>
                                  {formatCurrency(parseInt(r.rewardValue) || 0, { currencySymbol, currencyName })}
                                </>
                              ) : (
                                <>
                                  {r.rewardType === 'xp' && '⚡'}
                                  {r.rewardType === 'role' && '🛡️'}
                                  {r.rewardType === 'item' && '📦'}
                                  {r.rewardType === 'badge' && '🎖️'}
                                  {r.rewardType === 'title' && '🏷️'}
                                  <span className="capitalize">{r.rewardType}:</span>
                                  <span className="font-mono text-white">{r.rewardValue}</span>
                                </>
                              )}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-500 italic">No rewards attached</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Footer Actions Row */}
                  <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
                    <div className="text-[11px] text-slate-400 flex items-center gap-2">
                      <span>{quest.repeatable ? '🔄 Repeatable' : '1️⃣ One-Time'}</span>
                      <span>•</span>
                      <span>{quest.maxCompletions > 0 ? `Max: ${quest.maxCompletions}` : '∞ Unlimited'}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleDuplicateQuest(quest.id)}
                        className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                        title="Duplicate Quest"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleOpenEditModal(quest)}
                        className="p-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white transition"
                        title="Edit Quest"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteQuest(quest.id)}
                        className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500 text-rose-400 hover:text-white transition"
                        title="Delete Quest"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="glass-panel p-12 text-center rounded-2xl border border-slate-800 space-y-3">
              <Map className="w-10 h-10 text-slate-600 mx-auto" />
              <h3 className="text-base font-bold text-white">No Quests Found</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">No quests match your current search or filter criteria. Click "Create New Quest" to add one.</p>
              <button
                onClick={handleOpenCreateModal}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold"
              >
                Create Quest Now
              </button>
            </div>
          )}

          {/* Pagination Controls */}
          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between glass-panel p-4 rounded-xl border border-slate-800 text-xs">
              <div className="text-slate-400">
                Showing Page <span className="font-bold text-white">{pagination.currentPage}</span> of <span className="font-bold text-white">{pagination.totalPages}</span> ({pagination.totalCount} Quests)
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
                  disabled={page >= pagination.totalPages}
                  className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create / Edit Quest Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn overflow-y-auto">
          <div className="glass-panel max-w-2xl w-full p-6 rounded-2xl border border-slate-700 space-y-5 my-8 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
                  <Map className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">
                    {editingQuest ? 'Edit Quest Definition' : 'Create New Quest'}
                  </h3>
                  <p className="text-xs text-slate-400">Configure basic details, quest type, objective goals, and multiple rewards.</p>
                </div>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white text-xl">✕</button>
            </div>

            {/* Modal Tabs */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
              {[
                { id: 'basic', label: '1. Basic Info' },
                { id: 'objective', label: '2. Type & Goal' },
                { id: 'rewards', label: '3. Multi-Rewards' },
                { id: 'availability', label: '4. Availability' }
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFormTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    formTab === t.id ? 'bg-indigo-600 text-white font-bold' : 'text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleSaveQuest} className="space-y-4">
              {/* TAB 1: BASIC INFO */}
              {formTab === 'basic' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-4 gap-3">
                    <div className="col-span-3">
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Quest Name *</label>
                      <input
                        type="text"
                        required
                        value={questForm.name}
                        onChange={(e) => setQuestForm({ ...questForm, name: e.target.value })}
                        placeholder="e.g. Daily Chat Champion"
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Icon</label>
                      <input
                        type="text"
                        value={questForm.icon}
                        onChange={(e) => setQuestForm({ ...questForm, icon: e.target.value })}
                        placeholder="🗺️"
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 text-center font-bold"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">Description</label>
                    <textarea
                      rows={2}
                      value={questForm.description}
                      onChange={(e) => setQuestForm({ ...questForm, description: e.target.value })}
                      placeholder="Briefly describe what the user must do to complete this quest..."
                      className="w-full bg-slate-900 text-white text-xs p-3 rounded-xl border border-slate-700 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Category</label>
                      <select
                        value={questForm.category}
                        onChange={(e) => setQuestForm({ ...questForm, category: e.target.value })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700"
                      >
                        <option value="General">General</option>
                        <option value="Chat">Chat</option>
                        <option value="Voice">Voice</option>
                        <option value="Economy">Economy</option>
                        <option value="Social">Social</option>
                        <option value="Event">Event</option>
                        <option value="Custom">Custom</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Banner Image URL (Optional)</label>
                      <input
                        type="text"
                        value={questForm.bannerImage}
                        onChange={(e) => setQuestForm({ ...questForm, bannerImage: e.target.value })}
                        placeholder="https://..."
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: TYPE & OBJECTIVE GOAL */}
              {formTab === 'objective' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Quest Type</label>
                      <select
                        value={questForm.questType}
                        onChange={(e) => setQuestForm({ ...questForm, questType: e.target.value })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 font-bold"
                      >
                        <option value="Daily">Daily</option>
                        <option value="Weekly">Weekly</option>
                        <option value="Monthly">Monthly</option>
                        <option value="Manual">Manual</option>
                        <option value="Event">Event</option>
                        <option value="One-Time">One-Time</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Objective Type</label>
                      <select
                        value={questForm.objectiveType}
                        onChange={(e) => setQuestForm({ ...questForm, objectiveType: e.target.value })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 font-bold"
                      >
                        <option value="message_count">Send Messages</option>
                        <option value="voice_minutes">Voice Minutes</option>
                        <option value="earn_xp">Earn XP</option>
                        <option value="spend_coins">Spend Coins</option>
                        <option value="buy_item">Buy Shop Item</option>
                        <option value="invite_members">Invite Members</option>
                        <option value="manual">Manual Verification</option>
                        <option value="custom">Custom Objective</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 block mb-1">Target Goal Value *</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={questForm.targetValue}
                      onChange={(e) => setQuestForm({ ...questForm, targetValue: parseInt(e.target.value) || 1 })}
                      className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 font-mono font-bold"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">Examples: 100 (Messages), 60 (Voice Minutes), 500 (XP), 2000 (Coins).</p>
                  </div>
                </div>
              )}

              {/* TAB 3: MULTI-REWARDS BUILDER */}
              {formTab === 'rewards' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-300">Attached Quest Rewards</label>
                    <button
                      type="button"
                      onClick={handleAddReward}
                      className="flex items-center gap-1 text-xs font-bold text-indigo-400 hover:text-indigo-300"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Reward
                    </button>
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {questForm.rewards.map((r, idx) => (
                      <div key={idx} className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-900 border border-slate-800">
                        <select
                          value={r.rewardType}
                          onChange={(e) => handleUpdateReward(idx, 'rewardType', e.target.value)}
                          className="bg-slate-800 text-white text-xs px-3 py-1.5 rounded-lg border border-slate-700 font-medium"
                        >
                          <option value="coins">Coins</option>
                          <option value="xp">XP</option>
                          <option value="item">Inventory Item</option>
                          <option value="role">Discord Role</option>
                          <option value="badge">Badge</option>
                          <option value="title">Title</option>
                        </select>

                        <input
                          type="text"
                          value={r.rewardValue}
                          onChange={(e) => handleUpdateReward(idx, 'rewardValue', e.target.value)}
                          placeholder="Amount / Role ID / Item ID"
                          className="flex-1 bg-slate-800 text-white text-xs px-3 py-1.5 rounded-lg border border-slate-700 font-mono"
                        />

                        {questForm.rewards.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveReward(idx)}
                            className="p-1.5 text-rose-400 hover:text-white hover:bg-rose-500/20 rounded-lg transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: AVAILABILITY & COOLDOWN */}
              {formTab === 'availability' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Start Date</label>
                      <input
                        type="datetime-local"
                        value={questForm.startDate}
                        onChange={(e) => setQuestForm({ ...questForm, startDate: e.target.value })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">End Date</label>
                      <input
                        type="datetime-local"
                        value={questForm.endDate}
                        onChange={(e) => setQuestForm({ ...questForm, endDate: e.target.value })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Cooldown (Seconds)</label>
                      <input
                        type="number"
                        min={0}
                        value={questForm.cooldown}
                        onChange={(e) => setQuestForm({ ...questForm, cooldown: parseInt(e.target.value) || 0 })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 font-mono"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-300 block mb-1">Max Completions (0 = Unlimited)</label>
                      <input
                        type="number"
                        min={0}
                        value={questForm.maxCompletions}
                        onChange={(e) => setQuestForm({ ...questForm, maxCompletions: parseInt(e.target.value) || 0 })}
                        className="w-full bg-slate-900 text-white text-xs px-3 py-2 rounded-xl border border-slate-700 font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-900 border border-slate-800">
                    <input
                      type="checkbox"
                      id="repeatableCheck"
                      checked={questForm.repeatable}
                      onChange={(e) => setQuestForm({ ...questForm, repeatable: e.target.checked })}
                      className="w-4 h-4 text-indigo-600 rounded bg-slate-800 border-slate-700"
                    />
                    <label htmlFor="repeatableCheck" className="text-xs font-semibold text-slate-300 cursor-pointer">
                      Repeatable Quest (Users can complete this quest multiple times)
                    </label>
                  </div>
                </div>
              )}

              {/* Modal Buttons */}
              <div className="flex items-center justify-between pt-4 border-t border-slate-800">
                <div className="flex items-center gap-2">
                  {formTab !== 'basic' && (
                    <button
                      type="button"
                      onClick={() => setFormTab(formTab === 'availability' ? 'rewards' : formTab === 'rewards' ? 'objective' : 'basic')}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl"
                    >
                      Back
                    </button>
                  )}
                  {formTab !== 'availability' && (
                    <button
                      type="button"
                      onClick={() => setFormTab(formTab === 'basic' ? 'objective' : formTab === 'objective' ? 'rewards' : 'availability')}
                      className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-semibold rounded-xl"
                    >
                      Next
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-xl"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-indigo-600/20"
                  >
                    {editingQuest ? 'Save Changes' : 'Create Quest'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
      </>)}
    </div>
  );
}

function SocialQuestsManager({
  guildId,
  socialQuests,
  socialSubmissions,
  loadingSocial,
  savingSocialQuest,
  onSave,
  onReview
}) {
  const [ytForm, setYtForm] = useState({ title: '', description: '', enabled: true, rewardCoins: 200, targetUrl: '' });
  const [igForm, setIgForm] = useState({ title: '', description: '', enabled: true, rewardCoins: 200, targetUrl: '' });
  const [rejectReason, setRejectReason] = useState({});
  const [showRejectModal, setShowRejectModal] = useState(null);

  useEffect(() => {
    const yt = socialQuests.find(q => q.questType === 'youtube');
    if (yt) setYtForm({ title: yt.title, description: yt.description, enabled: yt.enabled, rewardCoins: yt.rewardCoins, targetUrl: yt.targetUrl });

    const ig = socialQuests.find(q => q.questType === 'instagram');
    if (ig) setIgForm({ title: ig.title, description: ig.description, enabled: ig.enabled, rewardCoins: ig.rewardCoins, targetUrl: ig.targetUrl });
  }, [socialQuests]);

  const getStatusBadge = (status) => {
    const map = {
      pending: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20',
      approved: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
      rejected: 'bg-rose-500/10 text-rose-400 border-rose-500/20'
    };
    return (
      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase border ${map[status] || map.pending}`}>
        {status}
      </span>
    );
  };

  return (
    <div className="space-y-8 select-none">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* YouTube Setup */}
        <div className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <span className="text-lg">📺</span> YouTube Subscription Quest Setup
          </h3>
          <hr className="border-slate-850" />
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div>
                <label className="font-semibold text-slate-200">Enable Quest</label>
                <p className="text-[10px] text-slate-400">Make YouTube quest visible to users</p>
              </div>
              <input
                type="checkbox"
                checked={ytForm.enabled}
                onChange={(e) => setYtForm({ ...ytForm, enabled: e.target.checked })}
                className="w-4 h-4 rounded text-indigo-600 bg-slate-950 border-slate-800"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-400 font-medium">Quest Title</label>
              <input
                type="text"
                value={ytForm.title}
                onChange={(e) => setYtForm({ ...ytForm, title: e.target.value })}
                className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-450 font-medium">Description</label>
              <textarea
                value={ytForm.description}
                onChange={(e) => setYtForm({ ...ytForm, description: e.target.value })}
                rows={2}
                className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white resize-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-400 font-medium">Reward (Coins)</label>
                <input
                  type="number"
                  value={ytForm.rewardCoins}
                  onChange={(e) => setYtForm({ ...ytForm, rewardCoins: parseInt(e.target.value) || 0 })}
                  className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-slate-400 font-medium">Channel URL</label>
                <input
                  type="text"
                  value={ytForm.targetUrl}
                  onChange={(e) => setYtForm({ ...ytForm, targetUrl: e.target.value })}
                  className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSave('youtube', ytForm)}
              disabled={savingSocialQuest === 'youtube'}
              className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl font-bold shadow-lg shadow-indigo-600/10"
            >
              {savingSocialQuest === 'youtube' ? 'Saving...' : 'Save YouTube Quest'}
            </button>
          </div>
        </div>

        {/* Instagram Setup */}
        <div className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <span className="text-lg">📷</span> Instagram Follow Quest Setup
          </h3>
          <hr className="border-slate-850" />
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900 border border-slate-800">
              <div>
                <label className="font-semibold text-slate-200">Enable Quest</label>
                <p className="text-[10px] text-slate-400">Make Instagram quest visible to users</p>
              </div>
              <input
                type="checkbox"
                checked={igForm.enabled}
                onChange={(e) => setIgForm({ ...igForm, enabled: e.target.checked })}
                className="w-4 h-4 rounded text-indigo-600 bg-slate-950 border-slate-800"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-400 font-medium">Quest Title</label>
              <input
                type="text"
                value={igForm.title}
                onChange={(e) => setIgForm({ ...igForm, title: e.target.value })}
                className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-450 font-medium">Description</label>
              <textarea
                value={igForm.description}
                onChange={(e) => setIgForm({ ...igForm, description: e.target.value })}
                rows={2}
                className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white resize-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-400 font-medium">Reward (Coins)</label>
                <input
                  type="number"
                  value={igForm.rewardCoins}
                  onChange={(e) => setIgForm({ ...igForm, rewardCoins: parseInt(e.target.value) || 0 })}
                  className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-slate-400 font-medium">Profile URL</label>
                <input
                  type="text"
                  value={igForm.targetUrl}
                  onChange={(e) => setIgForm({ ...igForm, targetUrl: e.target.value })}
                  className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSave('instagram', igForm)}
              disabled={savingSocialQuest === 'instagram'}
              className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl font-bold shadow-lg shadow-indigo-600/10"
            >
              {savingSocialQuest === 'instagram' ? 'Saving...' : 'Save Instagram Quest'}
            </button>
          </div>
        </div>
      </div>

      {/* Submissions review queue */}
      <div className="glass-panel p-6 rounded-2xl border border-slate-800 space-y-4">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          ⭐ Social Proof Submissions ({socialSubmissions.length})
        </h3>
        <hr className="border-slate-850" />
        {loadingSocial ? (
          <div className="text-center text-xs text-slate-400 py-10">Loading submissions...</div>
        ) : socialSubmissions.length === 0 ? (
          <div className="text-center text-xs text-slate-400 py-10">No submissions found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 font-bold uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">User ID</th>
                  <th className="py-3 px-4">Quest</th>
                  <th className="py-3 px-4">Social Handle</th>
                  <th className="py-3 px-4">Proof Link</th>
                  <th className="py-3 px-4">Submitted At</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-850">
                {socialSubmissions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-slate-900/40 transition">
                    <td className="py-3 px-4 text-white font-medium">
                      <span className="font-mono">{sub.userId}</span>
                    </td>
                    <td className="py-3 px-4 text-indigo-400 font-semibold uppercase">
                      {sub.questType}
                    </td>
                    <td className="py-3 px-4 text-slate-350 font-mono">
                      {sub.username}
                    </td>
                    <td className="py-3 px-4">
                      {sub.proofUrl ? (
                        <a
                          href={sub.proofUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-indigo-400 hover:underline flex items-center gap-1 font-bold"
                        >
                          👁️ View Proof
                        </a>
                      ) : (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-400">
                      {new Date(sub.submittedAt).toLocaleDateString()} {new Date(sub.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="py-3 px-4">
                      {getStatusBadge(sub.status)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {sub.status === 'pending' ? (
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            onClick={() => onReview(sub.id, 'approved')}
                            className="px-3 py-1 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500 hover:text-white transition font-bold"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRejectModal(sub.id)}
                            className="px-3 py-1 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 hover:bg-rose-500 hover:text-white transition font-bold"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <div className="text-slate-450 text-[10px] italic">
                          Reviewed by {sub.moderatorId} {sub.reason ? `(${sub.reason})` : ''}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reject Modal */}
      {showRejectModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              ⚠️ Reject Submission Proof
            </h4>
            <hr className="border-slate-800" />
            <div className="space-y-1.5 text-xs">
              <label className="text-slate-400 font-medium">Rejection Reason</label>
              <input
                type="text"
                placeholder="e.g. Screenshot blur, incorrect account handle, etc."
                value={rejectReason[showRejectModal] || ''}
                onChange={(e) => setRejectReason({ ...rejectReason, [showRejectModal]: e.target.value })}
                className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-2.5 text-white"
              />
            </div>
            <div className="flex justify-end gap-3 text-xs font-bold pt-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onReview(showRejectModal, 'rejected', rejectReason[showRejectModal]);
                  setShowRejectModal(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition"
              >
                Submit Rejection
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
