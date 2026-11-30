import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { FileText, RefreshCw, AlertCircle, AlertTriangle, Shield, Coins, Zap, ChevronDown, ChevronUp } from 'lucide-react';

const TABS = [
  { id: 'errors', label: 'Error / Crash Logs', icon: AlertTriangle },
  { id: 'moderation', label: 'Moderation Logs', icon: Shield },
  { id: 'economy', label: 'Economy Logs', icon: Coins },
  { id: 'antifarm', label: 'Anti-Farm Logs', icon: Zap }
];

export default function Logs() {
  const { selectedGuild } = useGuild();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('errors');
  const [data, setData] = useState({ errors: [], moderation: [], economy: [], antifarm: [] });
  const [expandedError, setExpandedError] = useState(null);
  const [search, setSearch] = useState('');

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const res = await api.get(`/guilds/${selectedGuild.id}/management/logs?limit=100`);
      if (res.data.success) {
        setData({
          errors: res.data.errors || [],
          moderation: res.data.moderation || [],
          economy: res.data.economy || [],
          antifarm: res.data.antifarm || []
        });
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const counts = {
    errors: data.errors.length,
    moderation: data.moderation.length,
    economy: data.economy.length,
    antifarm: data.antifarm.length
  };

  const filterBySearch = (items, fields) => {
    if (!search) return items;
    const q = search.toLowerCase();
    return items.filter((it) => fields.some((f) => String(it[f] ?? '').toLowerCase().includes(q)));
  };

  const renderList = () => {
    if (activeTab === 'errors') {
      const items = filterBySearch(data.errors, ['message', 'context', 'name', 'errorId']);
      if (items.length === 0) return <p className="text-xs text-slate-500 italic">No crash/error dumps recorded. The bot writes one to data/errors whenever an unhandled error is caught.</p>;
      return (
        <div className="space-y-2">
          {items.map((e, i) => {
            const key = e.errorId || `${e.timestamp}-${i}`;
            const open = expandedError === key;
            return (
              <div key={key} className="rounded-xl bg-slate-800/50 border border-slate-700/40 overflow-hidden">
                <button onClick={() => setExpandedError(open ? null : key)} className="w-full p-3 flex items-start gap-3 text-left">
                  <span className="p-1.5 rounded-lg bg-rose-500/20 text-rose-400 shrink-0 mt-0.5"><AlertTriangle className="w-3.5 h-3.5" /></span>
                  <span className="flex-1 min-w-0">
                    <span className="text-xs text-slate-200 font-medium block truncate">{e.message}</span>
                    <span className="text-[10px] text-slate-500">
                      {e.context} · {e.name}{e.errorId ? ` · ID ${e.errorId}` : ''} · {e.timestamp ? new Date(e.timestamp).toLocaleString() : ''}
                    </span>
                  </span>
                  {open ? <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />}
                </button>
                {open && (
                  <div className="px-4 pb-3">
                    <pre className="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-700/40 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-words">{JSON.stringify(e, null, 2)}</pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      );
    }
    if (activeTab === 'moderation') {
      const items = filterBySearch(data.moderation, ['actionType', 'moderatorId', 'targetId', 'reason']);
      if (items.length === 0) return <p className="text-xs text-slate-500 italic">No moderation actions logged yet.</p>;
      return (
        <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
          {items.map((l) => (
            <div key={l.id} className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/40 flex flex-wrap items-center gap-3 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-bold">{l.actionType}</span>
              <span className="text-slate-300">Target: <span className="font-mono">{l.targetId || '—'}</span></span>
              <span className="text-slate-400">Mod: <span className="font-mono">{l.moderatorId}</span></span>
              {l.reason && <span className="text-slate-400 truncate max-w-xs">{l.reason}</span>}
              <span className="text-[10px] text-slate-500 ml-auto">{l.timestamp ? new Date(l.timestamp).toLocaleString() : ''}</span>
            </div>
          ))}
        </div>
      );
    }
    if (activeTab === 'economy') {
      const items = filterBySearch(data.economy, ['action', 'moderatorId', 'targetId', 'reason']);
      if (items.length === 0) return <p className="text-xs text-slate-500 italic">No economy admin actions logged yet (add/remove/set/reset coins).</p>;
      return (
        <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
          {items.map((l) => (
            <div key={l.id} className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/40 flex flex-wrap items-center gap-3 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-bold">{l.action}</span>
              <span className="text-slate-300">Target: <span className="font-mono">{l.targetId || '—'}</span></span>
              <span className="text-slate-400">By: <span className="font-mono">{l.moderatorId}</span></span>
              <span className="text-slate-400">{l.previousValue} → {l.newValue}</span>
              {l.reason && <span className="text-slate-400 truncate max-w-xs">{l.reason}</span>}
              <span className="text-[10px] text-slate-500 ml-auto">{l.timestamp ? new Date(l.timestamp).toLocaleString() : ''}</span>
            </div>
          ))}
        </div>
      );
    }
    const items = filterBySearch(data.antifarm, ['reason', 'userId', 'channelId']);
    if (items.length === 0) return <p className="text-xs text-slate-500 italic">No anti-farm blocks recorded yet.</p>;
    return (
      <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
        {items.map((l, i) => (
          <div key={l.id || i} className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/40 flex flex-wrap items-center gap-3 text-xs">
            <span className="px-2.5 py-1 rounded-full bg-violet-500/10 text-violet-400 border border-violet-500/20 font-bold">{l.reason || 'blocked'}</span>
            <span className="text-slate-300">User: <span className="font-mono">{l.userId || '—'}</span></span>
            <span className="text-slate-400">Channel: <span className="font-mono">{l.channelId || '—'}</span></span>
            <span className="text-[10px] text-slate-500 ml-auto">{l.timestamp ? new Date(l.timestamp).toLocaleString() : ''}</span>
          </div>
        ))}
      </div>
    );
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
            <FileText className="w-6 h-6 text-indigo-400" /> Bot Logs
          </h1>
          <p className="text-xs text-slate-400 mt-1">Real logs from the bot: crash dumps, moderation actions, economy admin actions and anti-farm blocks</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-800">
        {TABS.map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all whitespace-nowrap ${isActive ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/20' : 'text-slate-400 hover:text-white hover:bg-slate-800/60'}`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${isActive ? 'bg-slate-950 text-indigo-300' : 'bg-slate-800 text-slate-300'}`}>{counts[t.id]}</span>
            </button>
          );
        })}
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search this log…"
          className="ml-auto px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500 w-56"
        />
      </div>

      <div className="glass-panel p-6 rounded-2xl">
        {renderList()}
      </div>

      <p className="text-[11px] text-slate-500">Showing up to 100 entries per category, newest first. Error dumps are read from the bot&apos;s data/errors folder; the other three lists come straight from the database tables the bot writes to.</p>
    </div>
  );
}
