import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Shield, RefreshCw, AlertCircle, AlertTriangle, Trash2, Search, Gavel, FileText } from 'lucide-react';

const ACTION_COLORS = {
  ban: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
  kick: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
  timeout: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  warn: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20',
  clear: 'bg-sky-500/10 text-sky-400 border-sky-500/20'
};

export default function Moderation() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [overview, setOverview] = useState(null);
  const [warnedUsers, setWarnedUsers] = useState([]);
  const [recentWarnings, setRecentWarnings] = useState([]);
  const [logs, setLogs] = useState([]);
  const [search, setSearch] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [clearingUser, setClearingUser] = useState(null);

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const res = await api.get(`/guilds/${selectedGuild.id}/management/moderation`);
      if (res.data.success) {
        setOverview(res.data.overview);
        setWarnedUsers(res.data.warnedUsers || []);
        setRecentWarnings(res.data.recentWarnings || []);
        setLogs(res.data.logs || []);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load moderation data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const handleClearWarnings = async (userId) => {
    if (!window.confirm(`Clear all warnings for user ${userId}? This cannot be undone.`)) return;
    try {
      setClearingUser(userId);
      const res = await api.delete(`/guilds/${selectedGuild.id}/management/moderation/warnings/${userId}`);
      if (res.data.success) {
        addToast(`✔ Cleared ${res.data.cleared} warning(s)`, 'success');
        fetchData();
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to clear warnings', 'error');
    } finally {
      setClearingUser(null);
    }
  };

  const filteredWarned = warnedUsers.filter((u) =>
    !search || u.userId.toLowerCase().includes(search.toLowerCase()) || (u.latestReason || '').toLowerCase().includes(search.toLowerCase())
  );
  const filteredLogs = logs.filter((l) =>
    !logSearch ||
    (l.targetId || '').toLowerCase().includes(logSearch.toLowerCase()) ||
    (l.moderatorId || '').toLowerCase().includes(logSearch.toLowerCase()) ||
    (l.actionType || '').toLowerCase().includes(logSearch.toLowerCase()) ||
    (l.reason || '').toLowerCase().includes(logSearch.toLowerCase())
  );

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
        <div className="grid grid-cols-4 gap-4">{[1, 2, 3, 4].map((i) => <div key={i} className="h-28 bg-slate-800/60 rounded-2xl animate-pulse"></div>)}</div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <Shield className="w-6 h-6 text-rose-400" /> Moderation
          </h1>
          <p className="text-xs text-slate-400 mt-1">Warnings and moderation actions recorded by the bot — bans, kicks, timeouts and clears are done with the Discord slash commands</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* Overview cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          { label: 'Total Warnings', value: overview?.totalWarnings ?? 0, icon: AlertTriangle, color: 'text-amber-400 bg-amber-500/10' },
          { label: 'Warned Users', value: overview?.warnedUsers ?? 0, icon: Gavel, color: 'text-rose-400 bg-rose-500/10' },
          { label: 'Logged Actions', value: overview?.totalActions ?? 0, icon: FileText, color: 'text-indigo-400 bg-indigo-500/10' },
          { label: 'Bans Logged', value: overview?.actionsByType?.ban ?? 0, icon: Shield, color: 'text-orange-400 bg-orange-500/10' }
        ].map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="glass-panel p-5 rounded-2xl">
              <div className="flex items-center justify-between text-slate-400 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider">{c.label}</span>
                <div className={`p-2 rounded-xl ${c.color}`}><Icon className="w-4 h-4" /></div>
              </div>
              <div className="text-2xl font-extrabold text-white">{c.value}</div>
            </div>
          );
        })}
      </div>

      {overview?.actionsByType && Object.keys(overview.actionsByType).length > 0 && (
        <div className="glass-panel p-5 rounded-2xl flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider mr-2">Actions by type:</span>
          {Object.entries(overview.actionsByType).map(([type, count]) => (
            <span key={type} className={`px-3 py-1 rounded-full text-xs font-semibold border ${ACTION_COLORS[type] || 'bg-slate-500/10 text-slate-300 border-slate-500/20'}`}>
              {type}: {count}
            </span>
          ))}
        </div>
      )}

      {/* Warned users */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400" /> Warned Users ({filteredWarned.length})
          </h2>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user ID or reason…"
              className="pl-9 pr-4 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500 w-64"
            />
          </div>
        </div>
        {filteredWarned.length === 0 ? (
          <p className="text-xs text-slate-500 italic">No warnings on record. Warnings issued with /warn in Discord will appear here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-800">
                  <th className="py-2 pr-4 font-semibold">User ID</th>
                  <th className="py-2 pr-4 font-semibold">Warnings</th>
                  <th className="py-2 pr-4 font-semibold">Latest Reason</th>
                  <th className="py-2 pr-4 font-semibold">Latest</th>
                  <th className="py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredWarned.map((u) => (
                  <tr key={u.userId} className="border-b border-slate-800/60 text-slate-200">
                    <td className="py-2.5 pr-4 font-mono">{u.userId}</td>
                    <td className="py-2.5 pr-4"><span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 font-bold">{u.count}</span></td>
                    <td className="py-2.5 pr-4 text-slate-400 max-w-xs truncate">{u.latestReason || '—'}</td>
                    <td className="py-2.5 pr-4 text-slate-500">{u.latestAt ? new Date(u.latestAt).toLocaleString() : '—'}</td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => handleClearWarnings(u.userId)}
                        disabled={clearingUser === u.userId}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-lg font-semibold transition-all disabled:opacity-50 border border-rose-500/20"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Clear
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Moderation log */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <FileText className="w-4 h-4 text-indigo-400" /> Moderation Log ({filteredLogs.length})
          </h2>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Search action, user, reason…"
              className="pl-9 pr-4 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500 w-64"
            />
          </div>
        </div>
        {filteredLogs.length === 0 ? (
          <p className="text-xs text-slate-500 italic">No moderation actions logged yet.</p>
        ) : (
          <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {filteredLogs.map((l) => (
              <div key={l.id} className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/40 flex flex-wrap items-start gap-3">
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${ACTION_COLORS[l.actionType] || 'bg-slate-500/10 text-slate-300 border-slate-500/20'}`}>
                  {l.actionType}
                </span>
                <div className="flex-1 min-w-[200px]">
                  <p className="text-xs text-slate-200">
                    Target: <span className="font-mono">{l.targetId || '—'}</span>
                    {' · '}Moderator: <span className="font-mono">{l.moderatorId}</span>
                  </p>
                  {l.reason && <p className="text-[11px] text-slate-400 mt-0.5">{l.reason}</p>}
                </div>
                <span className="text-[10px] text-slate-500">{l.timestamp ? new Date(l.timestamp).toLocaleString() : ''}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="text-[11px] text-slate-500">
        Recent warnings (latest {Math.min(recentWarnings.length, 100)}) are included in the counts above. To warn, timeout, kick or ban a member, use the matching slash command in Discord — every action is logged here automatically.
      </p>
    </div>
  );
}
