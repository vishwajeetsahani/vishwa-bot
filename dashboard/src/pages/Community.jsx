import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Users, RefreshCw, Save, AlertCircle, Megaphone, CalendarDays, Trophy, BarChart3, CheckCircle2, XCircle } from 'lucide-react';

export default function Community() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [channels, setChannels] = useState([]);
  const [form, setForm] = useState({
    communityChannel: '',
    announcementChannel: '',
    eventChannel: '',
    leaderboardChannel: ''
  });
  const [statOverview, setStatOverview] = useState(null);
  const [reportOverview, setReportOverview] = useState(null);

  const channelName = (id) => {
    if (!id) return 'Not set';
    const c = channels.find((x) => x.id === id);
    return c ? `#${c.name}` : id;
  };

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [commRes, chanRes, statRes, repRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/management/community`),
        api.get(`/guilds/${selectedGuild.id}/channels`),
        api.get(`/guilds/${selectedGuild.id}/stat-channels`),
        api.get(`/guilds/${selectedGuild.id}/analytics-reports`)
      ]);
      if (commRes.status === 'fulfilled' && commRes.value.data.success) {
        const c = commRes.value.data.community;
        setForm({
          communityChannel: c.communityChannel || '',
          announcementChannel: c.announcementChannel || '',
          eventChannel: c.eventChannel || '',
          leaderboardChannel: c.leaderboardChannel || ''
        });
      } else if (commRes.status === 'rejected') {
        throw commRes.reason;
      }
      if (chanRes.status === 'fulfilled' && chanRes.value.data.success) setChannels(chanRes.value.data.channels || []);
      if (statRes.status === 'fulfilled' && statRes.value.data.success) setStatOverview(statRes.value.data.overview || null);
      if (repRes.status === 'fulfilled' && repRes.value.data.success) setReportOverview(repRes.value.data.overview || null);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load community settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/management/community`, {
        communityChannel: form.communityChannel || null,
        announcementChannel: form.announcementChannel || null,
        eventChannel: form.eventChannel || null,
        leaderboardChannel: form.leaderboardChannel || null
      });
      if (res.data.success) {
        const c = res.data.community;
        setForm({
          communityChannel: c.communityChannel || '',
          announcementChannel: c.announcementChannel || '',
          eventChannel: c.eventChannel || '',
          leaderboardChannel: c.leaderboardChannel || ''
        });
        addToast('✔ Community channels saved', 'success');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save community channels', 'error');
    } finally {
      setSaving(false);
    }
  };

  const fields = [
    { key: 'communityChannel', label: 'Community Channel', hint: 'General community announcements & level-up posts', icon: Users },
    { key: 'announcementChannel', label: 'Announcement Channel', hint: 'Level-up announcements (notification category: level_up)', icon: Megaphone },
    { key: 'eventChannel', label: 'Event Channel', hint: 'Event announcements (notification category: event)', icon: CalendarDays },
    { key: 'leaderboardChannel', label: 'Leaderboard Channel', hint: 'Leaderboard posts (notification category: leaderboard)', icon: Trophy }
  ];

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
            <Users className="w-6 h-6 text-indigo-400" /> Community
          </h1>
          <p className="text-xs text-slate-400 mt-1">Community, announcement, event and leaderboard channels — plus live status of the community features that post into them</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* Live status cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="glass-panel p-5 rounded-2xl">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Members</div>
          <div className="text-2xl font-extrabold text-white">{selectedGuild.memberCount?.toLocaleString() || 0}</div>
          <div className="text-[11px] text-slate-500 mt-1">{selectedGuild.name}</div>
        </div>
        <div className="glass-panel p-5 rounded-2xl">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Stat Channels</div>
          <div className="text-2xl font-extrabold text-white">{statOverview ? statOverview.totalChannels : '—'}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {statOverview ? `${statOverview.voiceCount} voice · ${statOverview.textCount} text · ${statOverview.systemStatus}` : 'Stat channels data unavailable'}
          </div>
        </div>
        <div className="glass-panel p-5 rounded-2xl">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Analytics Reports</div>
          <div className="text-2xl font-extrabold text-white flex items-center gap-2">
            {reportOverview ? (reportOverview.enabled ? <CheckCircle2 className="w-5 h-5 text-emerald-400" /> : <XCircle className="w-5 h-5 text-rose-400" />) : '—'}
            {reportOverview ? (reportOverview.enabled ? 'On' : 'Off') : ''}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {reportOverview ? `Every ${reportOverview.reportInterval || '—'} · last edit ${reportOverview.lastEditedAt || 'never'}` : 'Analytics reports data unavailable'}
          </div>
        </div>
        <div className="glass-panel p-5 rounded-2xl">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Channels Set</div>
          <div className="text-2xl font-extrabold text-white">{Object.values(form).filter(Boolean).length} / 4</div>
          <div className="text-[11px] text-slate-500 mt-1">Community destination channels configured</div>
        </div>
      </div>

      {/* Channel assignment */}
      <div className="glass-panel p-6 rounded-2xl space-y-6 max-w-4xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base">Community Channels</h3>
            <p className="text-xs text-slate-400">Pick channels from the live server list. Notifications for each category only send when its channel is set.</p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Channels'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {fields.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.key}>
                <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 text-indigo-400" /> {f.label}
                </label>
                <select
                  value={form[f.key]}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="">Not set</option>
                  {channels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
                </select>
                <p className="text-[10px] text-slate-500 mt-1">{f.hint}</p>
                {form[f.key] && <p className="text-[10px] text-slate-400 mt-0.5">Now: <span className="font-mono">{channelName(form[f.key])}</span></p>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="glass-panel p-5 rounded-2xl flex items-start gap-3">
        <BarChart3 className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" />
        <p className="text-xs text-slate-400">
          Stat channels and analytics reports are managed on their own pages (Statistics Channels, Analytics Channel) — this page shows their live status and owns the four community destination channels above.
        </p>
      </div>
    </div>
  );
}
