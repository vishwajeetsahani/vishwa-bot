import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { ShieldAlert, RefreshCw, Save, AlertCircle, Link2, UserX, Zap, History } from 'lucide-react';

function ToggleRow({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60 cursor-pointer">
      <span>
        <span className="text-xs font-semibold text-white block">{label}</span>
        <span className="text-[10px] text-slate-400">{hint}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-rose-500 cursor-pointer shrink-0 ml-4" />
    </label>
  );
}

export default function AutoMod() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({
    antiLink: false,
    antiInvite: false,
    antiSpam: false,
    spamThreshold: 5,
    spamInterval: 5000,
    logChannel: ''
  });
  const [antiFarmLogs, setAntiFarmLogs] = useState([]);

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [autoRes, logsRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/management/automod`),
        api.get(`/guilds/${selectedGuild.id}/xp/logs?limit=25`)
      ]);
      if (autoRes.status === 'fulfilled' && autoRes.value.data.success) {
        const a = autoRes.value.data.automod;
        setForm({
          antiLink: !!a.antiLink,
          antiInvite: !!a.antiInvite,
          antiSpam: !!a.antiSpam,
          spamThreshold: a.spamThreshold ?? 5,
          spamInterval: a.spamInterval ?? 5000,
          logChannel: a.logChannel || ''
        });
      } else if (autoRes.status === 'rejected') {
        throw autoRes.reason;
      }
      if (logsRes.status === 'fulfilled' && logsRes.value.data.success) {
        setAntiFarmLogs(logsRes.value.data.logs || []);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load AutoMod settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/management/automod`, {
        ...form,
        logChannel: form.logChannel.trim() || null
      });
      if (res.data.success) {
        const a = res.data.automod;
        setForm({
          antiLink: !!a.antiLink,
          antiInvite: !!a.antiInvite,
          antiSpam: !!a.antiSpam,
          spamThreshold: a.spamThreshold ?? 5,
          spamInterval: a.spamInterval ?? 5000,
          logChannel: a.logChannel || ''
        });
        addToast('✔ AutoMod settings saved', 'success');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save AutoMod settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeCount = [form.antiLink, form.antiInvite, form.antiSpam].filter(Boolean).length;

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
            <ShieldAlert className="w-6 h-6 text-rose-400" /> AutoMod
          </h1>
          <p className="text-xs text-slate-400 mt-1">Automatic message filters enforced by the bot in Discord</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${activeCount > 0 ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-slate-500/10 text-slate-400 border-slate-500/20'}`}>
            {activeCount} of 3 filters active
          </span>
          <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      <div className="glass-panel p-6 rounded-2xl space-y-6 max-w-4xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base">Message Filters</h3>
            <p className="text-xs text-slate-400">These are the same flags the /antilink, /antiinvite and /antispam setup commands write</p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-rose-600/20 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Filters'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <ToggleRow
            label="Anti-Link"
            hint="Delete messages containing links"
            checked={form.antiLink}
            onChange={(v) => setForm({ ...form, antiLink: v })}
          />
          <ToggleRow
            label="Anti-Invite"
            hint="Delete Discord server invite links"
            checked={form.antiInvite}
            onChange={(v) => setForm({ ...form, antiInvite: v })}
          />
          <ToggleRow
            label="Anti-Spam"
            hint="Rate-limit rapid repeat messages"
            checked={form.antiSpam}
            onChange={(v) => setForm({ ...form, antiSpam: v })}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5"><Zap className="w-3.5 h-3.5 text-amber-400" /> Spam Threshold (messages)</label>
            <input
              type="number"
              min={1}
              max={50}
              value={form.spamThreshold}
              onChange={(e) => setForm({ ...form, spamThreshold: parseInt(e.target.value || '5', 10) })}
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">Messages within the window below count as spam (1–50).</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Spam Window (ms)</label>
            <input
              type="number"
              min={1000}
              max={60000}
              step={500}
              value={form.spamInterval}
              onChange={(e) => setForm({ ...form, spamInterval: parseInt(e.target.value || '5000', 10) })}
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">Time window in milliseconds (1000–60000).</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5 text-indigo-400" /> Mod Log Channel ID</label>
            <input
              type="text"
              value={form.logChannel}
              onChange={(e) => setForm({ ...form, logChannel: e.target.value })}
              placeholder="Channel ID for filter logs"
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">Where deleted/filtered message notices are sent.</p>
          </div>
        </div>
      </div>

      {/* Recent anti-farm / spam blocks */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <History className="w-4 h-4 text-amber-400" /> Recent Spam Blocks ({antiFarmLogs.length})
        </h2>
        {antiFarmLogs.length === 0 ? (
          <p className="text-xs text-slate-500 italic">No spam blocks recorded yet. Blocked XP-farming / spam events will appear here.</p>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {antiFarmLogs.map((l, i) => (
              <div key={l.id || i} className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/40 flex flex-wrap items-center gap-3 text-xs">
                <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold">{l.reason || 'spam'}</span>
                <span className="text-slate-300">User: <span className="font-mono">{l.userId || l.user_id || '—'}</span></span>
                <span className="text-slate-400">Channel: <span className="font-mono">{l.channelId || l.channel_id || '—'}</span></span>
                <span className="text-[10px] text-slate-500 ml-auto">{l.timestamp ? new Date(l.timestamp).toLocaleString() : ''}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500 flex items-start gap-2">
        <UserX className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>AutoMod only deletes / rate-limits messages — it never bans or kicks. Word-list filtering and per-channel exemptions are not built into this bot yet; use the XP anti-farm log above to see what was blocked.</span>
      </p>
    </div>
  );
}
