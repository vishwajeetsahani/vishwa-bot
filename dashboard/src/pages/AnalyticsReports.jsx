import React, { useEffect, useState, useMemo } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import {
  BarChart3, RefreshCw, Plus, Trash2, Hash, Clock, CheckCircle2,
  AlertCircle, Save, Sparkles, RotateCcw, Eye, Settings as SettingsIcon,
  Zap, Shield, Image, AlignLeft, ToggleLeft, ToggleRight, Radio,
  Send, Edit3, Users, Bot, Wifi, CalendarDays, MessageSquare, Mic,
  Trophy, ShoppingCart, Coins, Star
} from 'lucide-react';

// -----------------------------------------------------------------------
// CONSTANTS
// -----------------------------------------------------------------------

const METRICS_OPTIONS = [
  { id: 'members',    label: 'Total Members',     icon: Users,        emoji: '👥', category: 'Members' },
  { id: 'humans',     label: 'Humans',            icon: Users,        emoji: '👤', category: 'Members' },
  { id: 'bots',       label: 'Bots',              icon: Bot,          emoji: '🤖', category: 'Members' },
  { id: 'online',     label: 'Online Members',    icon: Wifi,         emoji: '🟢', category: 'Members' },
  { id: 'joins_today',label: 'Joined Today',      icon: CalendarDays, emoji: '📅', category: 'Growth' },
  { id: 'joins_3d',   label: 'Joined 3 Days',     icon: CalendarDays, emoji: '📈', category: 'Growth' },
  { id: 'joins_7d',   label: 'Joined 7 Days',     icon: CalendarDays, emoji: '📊', category: 'Growth' },
  { id: 'joins_14d',  label: 'Joined 14 Days',    icon: CalendarDays, emoji: '🗓️', category: 'Growth' },
  { id: 'joins_30d',  label: 'Joined 30 Days',    icon: CalendarDays, emoji: '📆', category: 'Growth' },
  { id: 'joins_45d',  label: 'Joined 45 Days',    icon: CalendarDays, emoji: '🗓️', category: 'Growth' },
  { id: 'messages',   label: 'Messages',          icon: MessageSquare,emoji: '💬', category: 'Activity' },
  { id: 'voice',      label: 'Voice Activity',    icon: Mic,          emoji: '🎙️', category: 'Activity' },
  { id: 'xp',         label: 'XP',                icon: Zap,          emoji: '✨', category: 'Economy' },
  { id: 'coins',      label: 'Coins',             icon: Coins,        emoji: '🪙', category: 'Economy' },
  { id: 'purchases',  label: 'Purchases',         icon: ShoppingCart, emoji: '🛒', category: 'Economy' },
  { id: 'top_user',   label: 'Top Active Member', icon: Trophy,       emoji: '🏆', category: 'Economy' }
];

const INTERVAL_OPTIONS = [
  { value: 60,    label: '1 Minute' },
  { value: 300,   label: '5 Minutes' },
  { value: 900,   label: '15 Minutes' },
  { value: 1800,  label: '30 Minutes' },
  { value: 3600,  label: '1 Hour' }
];

const METRIC_CATEGORIES = ['Members', 'Growth', 'Activity', 'Economy'];

// -----------------------------------------------------------------------
// LIVE DISCORD EMBED PREVIEW COMPONENT
// -----------------------------------------------------------------------

function DiscordEmbedPreview({ settings }) {
  const color = settings.embedColor || '#5865F2';
  const title = settings.embedTitle || '📊 Server Analytics';
  const footer = settings.embedFooter || '🎮 Live Server Analytics • Vishwa Bot';
  const included = settings.includedMetrics || [];

  const sampleData = {
    members: '3,247', humans: '3,102', bots: '145', online: '892',
    joins_today: '24', joins_3d: '67', joins_7d: '128', joins_14d: '256',
    joins_30d: '512', joins_45d: '734', messages: '1,892', voice: '42 active',
    xp: '128,450', coins: '892,310', purchases: '38', top_user: '@Vishwa'
  };

  const activeMetrics = METRICS_OPTIONS.filter(m => included.includes(m.id));

  return (
    <div className="rounded-xl overflow-hidden bg-[#2b2d31] shadow-2xl shadow-black/40">
      {/* Discord Chat Header */}
      <div className="px-4 py-2.5 bg-[#313338] border-b border-[#1e1f22] flex items-center gap-2">
        <Hash className="w-4 h-4 text-[#80848e]" />
        <span className="text-sm font-semibold text-[#f2f3f5]">analytics</span>
      </div>

      {/* Message Area */}
      <div className="p-4 space-y-3 min-h-[320px]">
        {/* Bot Message */}
        <div className="flex gap-3">
          {/* Bot Avatar */}
          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white text-sm font-bold shrink-0 shadow-lg">
            V
          </div>

          <div className="flex-1 min-w-0">
            {/* Bot Name & Timestamp */}
            <div className="flex items-center gap-2 mb-1">
              <span className="text-sm font-semibold text-[#f2f3f5]">Vishwa Bot</span>
              <span className="px-1 py-px rounded text-[10px] font-semibold bg-[#5865f2] text-white">BOT</span>
              <span className="text-[11px] text-[#80848e]">Today at {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            </div>

            {/* Embed */}
            <div className="max-w-[420px] rounded bg-[#2f3136] border-l-4 overflow-hidden" style={{ borderLeftColor: color }}>
              <div className="p-3">
                {/* Embed Title */}
                <div className="text-sm font-semibold text-white mb-2">{title}</div>

                {/* Thumbnail */}
                {settings.showServerIcon && (
                  <div className="float-right ml-3 mb-2">
                    <div className="w-16 h-16 rounded-lg bg-gradient-to-br from-slate-600 to-slate-700 flex items-center justify-center text-white text-lg font-bold shadow-inner">
                      S
                    </div>
                  </div>
                )}

                {/* Fields */}
                {activeMetrics.length > 0 ? (
                  <div className="grid grid-cols-3 gap-y-2.5 gap-x-1 mt-1 clear-both">
                    {activeMetrics.map(m => (
                      <div key={m.id} className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#00a8fc] leading-tight truncate">
                          {m.emoji} {m.label}
                        </div>
                        <div className="text-xs text-[#dbdee1] font-medium">
                          {sampleData[m.id] || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-[#80848e] italic py-3">No metrics selected</div>
                )}

                {/* Footer */}
                <div className="flex items-center gap-1.5 mt-3 pt-2 border-t border-[#3f4147]">
                  <span className="text-[10px] text-[#80848e]">
                    {footer} {settings.showTimestamp ? `• ${new Date().toLocaleString()}` : ''}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------
// MAIN COMPONENT
// -----------------------------------------------------------------------

export default function AnalyticsReports() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [channels, setChannels] = useState([]);
  const [logsList, setLogsList] = useState([]);

  const [settings, setSettings] = useState({
    enabled: true,
    channelId: '',
    messageId: '',
    status: 'NOT_CREATED',
    updateMode: 'edit',
    reportInterval: 300,
    includedMetrics: METRICS_OPTIONS.map(m => m.id),
    embedTitle: '📊 Server Analytics',
    embedColor: '#5865F2',
    embedFooter: '🎮 Live Server Analytics • Vishwa Bot',
    showServerIcon: true,
    showTimestamp: true,
    lastEditedAt: null
  });

  // -----------------------------------------------------------------------
  // DATA FETCHING
  // -----------------------------------------------------------------------

  const fetchData = async (quiet = false) => {
    if (!selectedGuild?.id) return;
    if (!quiet) setLoading(true);

    try {
      const [reportRes, chRes] = await Promise.all([
        api.get(`/guilds/${selectedGuild.id}/analytics-reports`),
        api.get(`/guilds/${selectedGuild.id}/channels`)
      ]);

      if (reportRes.data.success) {
        if (reportRes.data.settings) setSettings(reportRes.data.settings);
        if (reportRes.data.logs) setLogsList(reportRes.data.logs);
      }

      if (chRes.data.success) {
        setChannels(chRes.data.channels || []);
      }
    } catch (err) {
      console.error('Failed to load Analytics Channel settings:', err);
      if (!quiet) addToast('Failed to load Analytics Channel settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedGuild?.id]);

  // -----------------------------------------------------------------------
  // ACTIONS
  // -----------------------------------------------------------------------

  const handleSave = async () => {
    if (!selectedGuild?.id) return;
    setSaving(true);

    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/analytics-reports/settings`, settings);
      if (res.data.success) {
        setSettings(res.data.settings);
        addToast('✔ Analytics Channel settings saved!', 'success');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateMessage = async () => {
    if (!selectedGuild?.id || !settings.channelId) {
      addToast('Please select a target channel first.', 'error');
      return;
    }
    setActionLoading(true);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/analytics-reports/create-message`, { channelId: settings.channelId });
      if (res.data.success) {
        addToast('✔ Created Analytics Message in Discord!', 'success');
        fetchData(true);
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to create message', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefreshNow = async () => {
    if (!selectedGuild?.id) return;
    setActionLoading(true);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/analytics-reports/refresh-now`);
      if (res.data.success) {
        if (res.data.result?.missing) {
          addToast('Analytics Message Missing! It was deleted in Discord.', 'error');
        } else {
          addToast('✔ Analytics message updated with live metrics!', 'success');
        }
        fetchData(true);
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to refresh message', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteMessage = async () => {
    if (!selectedGuild?.id) return;
    setActionLoading(true);
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/analytics-reports/message`);
      if (res.data.success) {
        addToast('✔ Analytics Message deleted from Discord', 'success');
        fetchData(true);
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to delete message', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRecreateMessage = async () => {
    if (!selectedGuild?.id) return;
    setActionLoading(true);
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/analytics-reports/recreate`);
      if (res.data.success) {
        addToast('✔ Re-created Analytics Message!', 'success');
        fetchData(true);
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to re-create message', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const toggleMetric = (metricId) => {
    setSettings(prev => {
      const current = new Set(prev.includedMetrics || []);
      if (current.has(metricId)) current.delete(metricId);
      else current.add(metricId);
      return { ...prev, includedMetrics: Array.from(current) };
    });
  };

  const toggleAllInCategory = (category) => {
    const catMetrics = METRICS_OPTIONS.filter(m => m.category === category).map(m => m.id);
    const allSelected = catMetrics.every(id => (settings.includedMetrics || []).includes(id));

    setSettings(prev => {
      const current = new Set(prev.includedMetrics || []);
      catMetrics.forEach(id => {
        if (allSelected) current.delete(id);
        else current.add(id);
      });
      return { ...prev, includedMetrics: Array.from(current) };
    });
  };

  // -----------------------------------------------------------------------
  // RENDER GUARDS
  // -----------------------------------------------------------------------

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-2xl mx-auto my-12 text-center glass-panel rounded-2xl">
        <AlertCircle className="w-12 h-12 text-indigo-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-white">No Server Selected</h2>
        <p className="text-xs text-slate-400 mt-1">Please select a server first from Server Selection.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8 max-w-5xl mx-auto space-y-6">
        <div className="h-8 w-64 bg-slate-800 rounded-lg animate-pulse"></div>
        <div className="h-64 bg-slate-800/60 rounded-2xl animate-pulse"></div>
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // MAIN RENDER
  // -----------------------------------------------------------------------

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Title & Save Bar */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <BarChart3 className="w-6 h-6 text-indigo-400" /> Analytics Channel
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Post a single persistent analytics embed in Discord that automatically refreshes with live server statistics
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchData(true)}
            className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* MISSING MESSAGE ALERT */}
      {settings.status === 'MISSING' && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-rose-300">Analytics Message Missing</h3>
              <p className="text-xs text-rose-400/80">The analytics message was manually deleted in Discord. Click Re-create to post a fresh embed.</p>
            </div>
          </div>
          <button
            onClick={handleRecreateMessage}
            disabled={actionLoading}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shrink-0 shadow-lg shadow-rose-600/20 transition disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Re-create Message
          </button>
        </div>
      )}

      {/* ===== TWO-COLUMN LAYOUT: SETTINGS | PREVIEW ===== */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_420px] gap-8 items-start">

        {/* LEFT COLUMN — SETTINGS */}
        <div className="space-y-6">

          {/* Section 1: Enable & Channel & Interval */}
          <div className="glass-panel p-6 rounded-2xl space-y-5">
            {/* Enable Toggle */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div>
                <h3 className="font-bold text-white text-sm">Enable Analytics Channel</h3>
                <p className="text-xs text-slate-400">Automatically refresh the analytics embed on schedule</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Channel Selection */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-indigo-400" /> Analytics Channel
                </label>
                <select
                  value={settings.channelId || ''}
                  onChange={(e) => setSettings({ ...settings, channelId: e.target.value })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="">Select a channel...</option>
                  {channels.map((ch) => (
                    <option key={ch.id} value={ch.id}>#{ch.name}</option>
                  ))}
                </select>
              </div>

              {/* Refresh Interval */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-indigo-400" /> Refresh Interval
                </label>
                <select
                  value={settings.reportInterval}
                  onChange={(e) => setSettings({ ...settings, reportInterval: parseInt(e.target.value) || 300 })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  {INTERVAL_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Update Mode */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2 uppercase tracking-wider flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-indigo-400" /> Update Mode
              </label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { value: 'edit', label: 'Edit Existing Message', desc: 'Edits the same embed in-place (recommended)', icon: Edit3 },
                  { value: 'send', label: 'Send New Message', desc: 'Sends a fresh embed each interval', icon: Send }
                ].map(mode => {
                  const Icon = mode.icon;
                  const isActive = settings.updateMode === mode.value;
                  return (
                    <button
                      key={mode.value}
                      onClick={() => setSettings({ ...settings, updateMode: mode.value })}
                      className={`p-3.5 rounded-xl border text-left transition-all ${
                        isActive
                          ? 'bg-indigo-600/10 border-indigo-500/40 ring-1 ring-indigo-500/30'
                          : 'bg-slate-800/40 border-slate-700/60 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Icon className={`w-4 h-4 ${isActive ? 'text-indigo-400' : 'text-slate-500'}`} />
                        <span className={`text-xs font-bold ${isActive ? 'text-white' : 'text-slate-400'}`}>{mode.label}</span>
                      </div>
                      <p className="text-[11px] text-slate-500">{mode.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Status Badge + Action Buttons */}
            <div className="pt-4 border-t border-slate-800 space-y-4">
              <div className="flex items-center gap-4">
                <span className="text-xs text-slate-400 font-medium">Status:</span>
                {settings.status === 'ACTIVE' && (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> ACTIVE
                  </span>
                )}
                {settings.status === 'MISSING' && (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-rose-500/10 text-rose-400 border border-rose-500/30 flex items-center gap-1.5">
                    <AlertCircle className="w-3 h-3" /> MISSING
                  </span>
                )}
                {settings.status === 'NOT_CREATED' && (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-slate-800 text-slate-400 border border-slate-700">NOT CREATED</span>
                )}

                {settings.messageId && (
                  <span className="text-[10px] text-slate-500 font-mono">ID: {settings.messageId}</span>
                )}

                {settings.lastEditedAt && (
                  <span className="text-[10px] text-slate-500">Last updated: {new Date(settings.lastEditedAt).toLocaleString()}</span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={handleCreateMessage}
                  disabled={actionLoading || !settings.channelId}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Create Analytics Message
                </button>
                <button
                  onClick={handleRefreshNow}
                  disabled={actionLoading || settings.status !== 'ACTIVE'}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${actionLoading ? 'animate-spin' : ''}`} /> Refresh Now
                </button>
                <button
                  onClick={handleDeleteMessage}
                  disabled={actionLoading || settings.status === 'NOT_CREATED'}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-rose-600/20 text-slate-300 hover:text-rose-300 text-xs font-semibold border border-slate-700 hover:border-rose-500/40 transition disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Message
                </button>
              </div>
            </div>
          </div>

          {/* Section 2: Metrics Selection */}
          <div className="glass-panel p-6 rounded-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-400" /> Metrics Selection
              </h3>
              <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-wider">
                {(settings.includedMetrics || []).length} / {METRICS_OPTIONS.length} active
              </span>
            </div>

            {METRIC_CATEGORIES.map(cat => {
              const catMetrics = METRICS_OPTIONS.filter(m => m.category === cat);
              const allSelected = catMetrics.every(m => (settings.includedMetrics || []).includes(m.id));

              return (
                <div key={cat} className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">{cat}</span>
                    <button
                      onClick={() => toggleAllInCategory(cat)}
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 font-semibold transition"
                    >
                      {allSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {catMetrics.map(m => {
                      const isActive = (settings.includedMetrics || []).includes(m.id);
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          onClick={() => toggleMetric(m.id)}
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition-all ${
                            isActive
                              ? 'bg-indigo-600/8 border-indigo-500/30 text-white'
                              : 'bg-slate-900/30 border-slate-800 text-slate-500 hover:border-slate-700'
                          }`}
                        >
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-sm ${isActive ? 'bg-indigo-500/15' : 'bg-slate-800'}`}>
                            {m.emoji}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className={`text-xs font-semibold truncate ${isActive ? 'text-white' : 'text-slate-400'}`}>{m.label}</div>
                          </div>
                          <div className={`w-4 h-4 rounded border-2 flex items-center justify-center transition ${
                            isActive ? 'bg-indigo-600 border-indigo-500' : 'border-slate-600'
                          }`}>
                            {isActive && <CheckCircle2 className="w-3 h-3 text-white" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Section 3: Appearance */}
          <div className="glass-panel p-6 rounded-2xl space-y-5">
            <h3 className="font-bold text-white text-sm flex items-center gap-2 pb-3 border-b border-slate-800">
              <Sparkles className="w-4 h-4 text-indigo-400" /> Appearance
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider">
                  Embed Title
                </label>
                <input
                  type="text"
                  value={settings.embedTitle || ''}
                  onChange={(e) => setSettings({ ...settings, embedTitle: e.target.value })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider">
                  Embed Color
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={settings.embedColor || '#5865F2'}
                    onChange={(e) => setSettings({ ...settings, embedColor: e.target.value })}
                    className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 cursor-pointer p-0.5"
                  />
                  <input
                    type="text"
                    value={settings.embedColor || '#5865F2'}
                    onChange={(e) => setSettings({ ...settings, embedColor: e.target.value })}
                    className="flex-1 px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider">
                Footer Text
              </label>
              <input
                type="text"
                value={settings.embedFooter || ''}
                onChange={(e) => setSettings({ ...settings, embedFooter: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Toggle Options */}
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/40 border border-slate-700/50">
                <div className="flex items-center gap-2">
                  <Image className="w-4 h-4 text-indigo-400" />
                  <span className="text-xs font-semibold text-slate-300">Server Icon</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.showServerIcon}
                    onChange={(e) => setSettings({ ...settings, showServerIcon: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-800/40 border border-slate-700/50">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-indigo-400" />
                  <span className="text-xs font-semibold text-slate-300">Timestamp</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.showTimestamp}
                    onChange={(e) => setSettings({ ...settings, showTimestamp: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-700 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
                </label>
              </div>
            </div>
          </div>

          {/* Section 4: Audit Logs */}
          <div className="glass-panel p-6 rounded-2xl space-y-4">
            <h3 className="font-bold text-white text-sm flex items-center gap-2 pb-3 border-b border-slate-800">
              <AlignLeft className="w-4 h-4 text-indigo-400" /> Audit Logs
            </h3>

            {logsList.length > 0 ? (
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {logsList.map((log) => (
                  <div key={log.id} className="flex items-start gap-3 p-3 rounded-lg bg-slate-800/30 border border-slate-800/60 hover:border-slate-700 transition">
                    <div className={`w-2 h-2 mt-1.5 rounded-full shrink-0 ${
                      log.status === 'FAILED' || log.status === 'MISSING' ? 'bg-rose-500' :
                      log.status === 'CREATED' ? 'bg-emerald-500' :
                      log.status === 'DELETED' ? 'bg-amber-500' : 'bg-indigo-500'
                    }`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                          log.status === 'FAILED' || log.status === 'MISSING' ? 'bg-rose-500/10 text-rose-400' :
                          log.status === 'CREATED' ? 'bg-emerald-500/10 text-emerald-400' :
                          log.status === 'DELETED' ? 'bg-amber-500/10 text-amber-400' : 'bg-indigo-500/10 text-indigo-400'
                        }`}>{log.status}</span>
                        <span className="text-[10px] text-slate-500">{new Date(log.timestamp).toLocaleString()}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 truncate">{log.details || 'No details'}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-xs text-slate-500">No audit logs recorded yet.</div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN — LIVE PREVIEW (STICKY) */}
        <div className="lg:sticky lg:top-6 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <Eye className="w-4 h-4 text-indigo-400" />
            <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">Live Discord Preview</span>
          </div>
          <DiscordEmbedPreview settings={settings} />

          <div className="p-3 rounded-xl bg-slate-800/30 border border-slate-700/40">
            <p className="text-[10px] text-slate-500 text-center">
              This preview updates instantly as you change settings. The actual Discord embed will match this layout.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
