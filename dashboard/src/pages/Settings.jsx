import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Settings as SettingsIcon, RefreshCw, Save, AlertCircle, Terminal, Clock, Trash2 } from 'lucide-react';

export default function Settings() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({
    prefix: '!',
    logChannel: '',
    autoDeleteEnabled: false,
    autoDeleteDelay: 30
  });
  const [plugins, setPlugins] = useState([]);
  const [botStats, setBotStats] = useState(null);

  const [channels, setChannels] = useState([]);
  const [locks, setLocks] = useState([]);
  const [lockForm, setLockForm] = useState({ dailyChannel: '', shopChannel: '', questChannel: '', leaderboardChannel: '' });

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [settingsRes, statsRes, locksRes, channelsRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/management/settings`),
        api.get('/stats'),
        api.get(`/guilds/${selectedGuild.id}/management/channel-locks`),
        api.get(`/guilds/${selectedGuild.id}/channels`)
      ]);
      if (settingsRes.status === 'fulfilled' && settingsRes.value.data.success) {
        const s = settingsRes.value.data.settings;
        setForm({
          prefix: s.prefix || '!',
          logChannel: s.logChannel || '',
          autoDeleteEnabled: !!s.autoDeleteEnabled,
          autoDeleteDelay: s.autoDeleteDelay ?? 30
        });
        setPlugins(settingsRes.value.data.plugins || []);
      } else if (settingsRes.status === 'rejected') {
        throw settingsRes.reason;
      }
      if (statsRes.status === 'fulfilled' && statsRes.value.data.success) {
        setBotStats(statsRes.value.data.stats || null);
      }
      if (locksRes.status === 'fulfilled' && locksRes.value.data.success) {
        const ls = locksRes.value.data.locks || [];
        setLocks(ls);
        const next = { dailyChannel: '', shopChannel: '', questChannel: '', leaderboardChannel: '' };
        for (const l of ls) {
          const key = { daily: 'dailyChannel', shop: 'shopChannel', quest: 'questChannel', leaderboard: 'leaderboardChannel' }[l.key];
          if (key) next[key] = l.channelId || '';
        }
        setLockForm(next);
      }
      if (channelsRes.status === 'fulfilled' && channelsRes.value.data.success) {
        setChannels(channelsRes.value.data.channels || []);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const handleSave = async () => {
    try {
      setSaving(true);
      const pluginMap = {};
      for (const p of plugins) pluginMap[p.name] = p.enabled;
      const res = await api.post(`/guilds/${selectedGuild.id}/management/settings`, {
        prefix: form.prefix,
        logChannel: form.logChannel.trim() || null,
        autoDeleteEnabled: form.autoDeleteEnabled,
        autoDeleteDelay: form.autoDeleteDelay,
        plugins: pluginMap
      });
      if (res.data.success) {
        const s = res.data.settings;
        setForm({
          prefix: s.prefix || '!',
          logChannel: s.logChannel || '',
          autoDeleteEnabled: !!s.autoDeleteEnabled,
          autoDeleteDelay: s.autoDeleteDelay ?? 30
        });
        if (res.data.plugins) setPlugins(res.data.plugins);
      }
      // Channel locks are saved separately — same button, same toast.
      await api.post(`/guilds/${selectedGuild.id}/management/channel-locks`, {
        dailyChannel: lockForm.dailyChannel || null,
        shopChannel: lockForm.shopChannel || null,
        questChannel: lockForm.questChannel || null,
        leaderboardChannel: lockForm.leaderboardChannel || null
      });
      addToast('✔ Settings saved', 'success');
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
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
            <SettingsIcon className="w-6 h-6 text-slate-300" /> Settings
          </h1>
          <p className="text-xs text-slate-400 mt-1">Bot prefix, mod log channel, auto-delete and per-system toggles for this server</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* Bot identity (read-only) */}
      {botStats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="glass-panel p-5 rounded-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Bot Status</div>
            <div className="text-xl font-extrabold text-white flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${botStats.botStatus === 'Online' ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`}></span>
              {botStats.botStatus || 'Offline'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">v{botStats.botVersion || '1.0.0'} · Node {botStats.nodeVersion || ''}</div>
          </div>
          <div className="glass-panel p-5 rounded-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Uptime</div>
            <div className="text-xl font-extrabold text-white">{Math.floor((botStats.uptimeSeconds || 0) / 3600)}h {Math.floor(((botStats.uptimeSeconds || 0) % 3600) / 60)}m</div>
            <div className="text-[11px] text-slate-500 mt-1">Ping: {botStats.ping || 0} ms</div>
          </div>
          <div className="glass-panel p-5 rounded-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Servers / Users</div>
            <div className="text-xl font-extrabold text-white">{botStats.guildCount || 0} / {(botStats.userCount || 0).toLocaleString()}</div>
            <div className="text-[11px] text-slate-500 mt-1">Database: {botStats.databaseStatus} ({botStats.databaseSizeMB} MB)</div>
          </div>
          <div className="glass-panel p-5 rounded-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">This Server</div>
            <div className="text-xl font-extrabold text-white truncate">{selectedGuild.name}</div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono truncate">{selectedGuild.id}</div>
          </div>
        </div>
      )}

      {/* Core settings */}
      <div className="glass-panel p-6 rounded-2xl space-y-6 max-w-4xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-base">General Settings</h3>
            <p className="text-xs text-slate-400">Stored in this server&apos;s guild configuration</p>
          </div>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Settings'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5"><Terminal className="w-3.5 h-3.5 text-indigo-400" /> Command Prefix</label>
            <input
              type="text"
              maxLength={5}
              value={form.prefix}
              onChange={(e) => setForm({ ...form, prefix: e.target.value })}
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">1–5 characters. Prefix commands are legacy — most features are slash commands.</p>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">Mod Log Channel ID</label>
            <input
              type="text"
              value={form.logChannel}
              onChange={(e) => setForm({ ...form, logChannel: e.target.value })}
              placeholder="Channel ID for moderation + AutoMod logs"
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
            />
            <p className="text-[10px] text-slate-500 mt-1">Same channel the AutoMod page writes to.</p>
          </div>
          <label className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60 cursor-pointer">
            <span>
              <span className="text-xs font-semibold text-white flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5 text-rose-400" /> Auto-Delete Bot Messages</span>
              <span className="text-[10px] text-slate-400">Automatically delete the bot&apos;s own ephemeral-style replies after a delay</span>
            </span>
            <input type="checkbox" checked={form.autoDeleteEnabled} onChange={(e) => setForm({ ...form, autoDeleteEnabled: e.target.checked })} className="w-4 h-4 accent-indigo-500 cursor-pointer shrink-0 ml-4" />
          </label>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-indigo-400" /> Auto-Delete Delay (seconds)</label>
            <input
              type="number"
              min={0}
              max={3600}
              value={form.autoDeleteDelay}
              onChange={(e) => setForm({ ...form, autoDeleteDelay: parseInt(e.target.value || '0', 10) })}
              disabled={!form.autoDeleteEnabled}
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500 disabled:opacity-50"
            />
            <p className="text-[10px] text-slate-500 mt-1">0–3600 seconds. Only applies when auto-delete is enabled.</p>
          </div>
        </div>
      </div>

      {/* Plugin toggles */}
      <div className="glass-panel p-6 rounded-2xl space-y-4 max-w-4xl">
        <h3 className="font-bold text-white text-base">Systems On / Off</h3>
        <p className="text-xs text-slate-400">Turning a system off stops its commands and events for this server. Saved with the button above.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {plugins.map((p) => (
            <label key={p.name} className="flex items-center justify-between p-4 bg-slate-800/40 rounded-xl border border-slate-700/60 cursor-pointer">
              <span className="text-xs font-semibold text-white">{p.label}</span>
              <input
                type="checkbox"
                checked={p.enabled}
                onChange={(e) => setPlugins((prev) => prev.map((x) => (x.name === p.name ? { ...x, enabled: e.target.checked } : x)))}
                className="w-4 h-4 accent-indigo-500 cursor-pointer"
              />
            </label>
          ))}
        </div>
        {plugins.length === 0 && <p className="text-xs text-slate-500 italic">No system toggles loaded.</p>}
      </div>

      {/* Channel locks */}
      <div className="glass-panel p-6 rounded-2xl space-y-4 max-w-4xl">
        <h3 className="font-bold text-white text-base">Channel Locks</h3>
        <p className="text-xs text-slate-400">
          Economy commands only work in their own channel (and in #bot-commands, which allows all of them). Admins / mods bypass the lock.
          Leave a dropdown on “By name” to use the default channel name, or pick a specific channel to pin that lock to it.
          Quest completions are posted publicly in #quest-log (by name), and the leaderboard board in #leaderboard updates every hour.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            { key: 'dailyChannel', label: 'Daily — /daily', def: '#daily' },
            { key: 'shopChannel', label: 'Shop — /shop, /economy, /marketplace, /inventory, /bank', def: '#shop' },
            { key: 'leaderboardChannel', label: 'Leaderboard — /leaderboard', def: '#leaderboard' },
            { key: 'questChannel', label: 'Quests — /quests', def: '#quest' }
          ].map((f) => (
            <div key={f.key}>
              <label className="block text-xs font-semibold text-slate-300 mb-1">{f.label}</label>
              <select
                value={lockForm[f.key]}
                onChange={(e) => setLockForm({ ...lockForm, [f.key]: e.target.value })}
                className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="">By name ({f.def})</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>#{c.name}</option>
                ))}
              </select>
            </div>
          ))}
        </div>
        {locks.length === 0 && <p className="text-xs text-slate-500 italic">Lock mapping not loaded (bot may be offline).</p>}
      </div>

      <p className="text-[11px] text-slate-500 max-w-4xl">
        Dashboard login credentials and the bot token are managed outside this page (server environment / dashboard auth config). Nothing on this page touches them.
      </p>
    </div>
  );
}
