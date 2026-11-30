import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Bell, RefreshCw, Save, AlertCircle, BarChart3, Coins, CheckCircle2 } from 'lucide-react';

const MENTION_OPTIONS = [
  { value: 'none', label: 'No mention' },
  { value: 'everyone', label: '@everyone' },
  { value: 'here', label: '@here' },
  { value: 'role', label: 'Specific role' }
];

export default function Notifications() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState(null);
  const [error, setError] = useState(null);
  const [categories, setCategories] = useState([]);
  const [roles, setRoles] = useState([]);
  const [reportSettings, setReportSettings] = useState(null);
  const [savingReports, setSavingReports] = useState(false);
  const [activityFeed, setActivityFeed] = useState({ economyActivityChannel: '', economyActivityFeedEnabled: true });
  const [savingFeed, setSavingFeed] = useState(false);

  const fetchAll = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [notifRes, rolesRes, reportsRes, feedRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/management/notifications`),
        api.get(`/guilds/${selectedGuild.id}/roles`),
        api.get(`/guilds/${selectedGuild.id}/analytics-reports`),
        api.get(`/guilds/${selectedGuild.id}/economy/activity-feed`)
      ]);
      if (notifRes.status === 'fulfilled' && notifRes.value.data.success) {
        setCategories(notifRes.value.data.categories || []);
      } else if (notifRes.status === 'rejected') {
        throw notifRes.reason;
      }
      if (rolesRes.status === 'fulfilled' && rolesRes.value.data.success) setRoles(rolesRes.value.data.roles || []);
      if (reportsRes.status === 'fulfilled' && reportsRes.value.data.success) setReportSettings(reportsRes.value.data.settings || null);
      if (feedRes.status === 'fulfilled' && feedRes.value.data.success && feedRes.value.data.activityFeed) {
        setActivityFeed({
          economyActivityChannel: feedRes.value.data.activityFeed.economyActivityChannel || '',
          economyActivityFeedEnabled: feedRes.value.data.activityFeed.economyActivityFeedEnabled !== false
        });
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load notification settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAll(); }, [selectedGuild]);

  const updateCategory = (key, patch) => {
    setCategories((prev) => prev.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  };

  const saveCategory = async (cat) => {
    try {
      setSavingKey(cat.key);
      const res = await api.post(`/guilds/${selectedGuild.id}/management/notifications`, {
        key: cat.key,
        enabled: cat.enabled,
        mentionType: cat.mentionType,
        mentionRoleId: cat.mentionRoleId
      });
      if (res.data.success) {
        addToast(`✔ ${cat.label} notification saved`, 'success');
        if (res.data.category) updateCategory(cat.key, res.data.category);
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save notification', 'error');
      fetchAll();
    } finally {
      setSavingKey(null);
    }
  };

  const saveReportSettings = async () => {
    try {
      setSavingReports(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/analytics-reports/settings`, reportSettings);
      if (res.data.success) {
        setReportSettings(res.data.settings);
        addToast('✔ Analytics report notifications saved', 'success');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save report settings', 'error');
    } finally {
      setSavingReports(false);
    }
  };

  const saveActivityFeed = async () => {
    try {
      setSavingFeed(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/economy/activity-feed`, {
        economyActivityChannel: activityFeed.economyActivityChannel?.trim() || null,
        economyActivityFeedEnabled: activityFeed.economyActivityFeedEnabled
      });
      if (res.data.success) addToast('✔ Economy activity feed saved', 'success');
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save activity feed', 'error');
    } finally {
      setSavingFeed(false);
    }
  };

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
        <div className="h-64 bg-slate-800/60 rounded-2xl animate-pulse"></div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <Bell className="w-6 h-6 text-indigo-400" /> Notifications
          </h1>
          <p className="text-xs text-slate-400 mt-1">Which bot announcements go out, where they go, and who gets mentioned</p>
        </div>
        <button onClick={fetchAll} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* Per-category notification toggles */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <Bell className="w-4 h-4 text-indigo-400" /> Announcement Categories
        </h2>
        <p className="text-xs text-slate-400">
          Each category is only sent when its destination channel is set (shown below) and the toggle is on.
          Channel assignment itself lives on the Community page.
        </p>
        {categories.length === 0 ? (
          <p className="text-xs text-slate-500 italic">No notification categories found.</p>
        ) : (
          <div className="space-y-3">
            {categories.map((cat) => (
              <div key={cat.key} className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/40 flex flex-wrap items-center gap-4">
                <div className="flex-1 min-w-[180px]">
                  <div className="text-sm font-semibold text-white">{cat.label}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {cat.channelId ? <>Channel: <span className="font-mono text-slate-300">{cat.channelId}</span></> : 'No destination channel set'}
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <span>Enabled</span>
                  <input type="checkbox" checked={cat.enabled} onChange={(e) => updateCategory(cat.key, { enabled: e.target.checked })} className="w-4 h-4 accent-indigo-500 cursor-pointer" />
                </label>
                <select
                  value={cat.mentionType}
                  onChange={(e) => updateCategory(cat.key, { mentionType: e.target.value })}
                  className="px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  {MENTION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                {cat.mentionType === 'role' && (
                  <select
                    value={cat.mentionRoleId || ''}
                    onChange={(e) => updateCategory(cat.key, { mentionRoleId: e.target.value || null })}
                    className="px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="">Select role…</option>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                )}
                <button
                  onClick={() => saveCategory(cat)}
                  disabled={savingKey === cat.key}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs transition-all disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" /> {savingKey === cat.key ? 'Saving…' : 'Save'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Analytics / milestone reports */}
      {reportSettings && (
        <div className="glass-panel p-6 rounded-2xl space-y-4">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-violet-400" /> Member Milestone &amp; Analytics Reports
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <label className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60">
              <span>
                <span className="text-xs font-semibold text-white block">Enabled</span>
                <span className="text-[10px] text-slate-400">Post milestone + analytics messages to the report channel</span>
              </span>
              <input type="checkbox" checked={!!reportSettings.enabled} onChange={(e) => setReportSettings({ ...reportSettings, enabled: e.target.checked })} className="w-4 h-4 accent-indigo-500 cursor-pointer" />
            </label>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">Report Channel ID</label>
              <input
                type="text"
                value={reportSettings.channelId || ''}
                onChange={(e) => setReportSettings({ ...reportSettings, channelId: e.target.value })}
                placeholder="Channel ID"
                className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
          <button
            onClick={saveReportSettings}
            disabled={savingReports}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {savingReports ? 'Saving…' : 'Save Report Settings'}
          </button>
        </div>
      )}

      {/* Economy activity feed */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <Coins className="w-4 h-4 text-amber-400" /> Economy Activity Feed
        </h2>
        <p className="text-xs text-slate-400">Public, privacy-safe announcements when players claim rewards or buy items. Never exposes wallet, bank, or amounts.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Activity Channel ID</label>
            <input
              type="text"
              value={activityFeed.economyActivityChannel}
              onChange={(e) => setActivityFeed({ ...activityFeed, economyActivityChannel: e.target.value })}
              placeholder="Channel ID"
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
          <label className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60 h-fit self-end">
            <span>
              <span className="text-xs font-semibold text-white block">Enable Activity Feed</span>
              <span className="text-[10px] text-slate-400">When off, only ephemeral replies are sent to the player</span>
            </span>
            <input type="checkbox" checked={activityFeed.economyActivityFeedEnabled} onChange={(e) => setActivityFeed({ ...activityFeed, economyActivityFeedEnabled: e.target.checked })} className="w-4 h-4 accent-emerald-500 cursor-pointer" />
          </label>
        </div>
        <button
          onClick={saveActivityFeed}
          disabled={savingFeed}
          className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-emerald-600/20 transition-all disabled:opacity-50"
        >
          <Save className="w-4 h-4" /> {savingFeed ? 'Saving…' : 'Save Activity Feed'}
        </button>
        <div className="p-4 bg-slate-900/60 border border-slate-700/40 rounded-xl space-y-1.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Example Feed Messages</p>
          {["🎉 @User claimed today's Daily Reward!", "🛒 @User purchased **Premium Role**.", "🏆 @User reached Level **10**!"].map((ex, i) => (
            <p key={i} className="text-xs text-slate-300 font-mono">{ex}</p>
          ))}
        </div>
      </div>

      <div className="flex items-start gap-2 text-[11px] text-slate-500">
        <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-400" />
        <span>Notification delivery itself runs in Discord — the bot only posts a category when its channel is configured and the toggle above is on.</span>
      </div>
    </div>
  );
}
