import React, { useEffect, useState } from 'react';
import api from '../api/client';
import {
  Activity,
  Cpu,
  Database,
  Globe,
  HardDrive,
  RefreshCw,
  Server,
  Users,
  Wifi,
  ShieldCheck,
  Code
} from 'lucide-react';

export default function Overview() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchStats = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get('/stats');
      if (res.data.success) {
        setStats(res.data.stats);
      }
    } catch (err) {
      setError(err.message || 'Failed to load system metrics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 10000); // Auto refresh every 10s
    return () => clearInterval(interval);
  }, []);

  if (loading && !stats) {
    return (
      <div className="p-8 space-y-6">
        <div className="h-8 w-64 bg-slate-800 rounded-lg animate-pulse"></div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-28 bg-slate-800/60 rounded-xl animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 space-y-8 max-w-7xl mx-auto">
      {/* Overview Title Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit']">System Overview</h1>
          <p className="text-xs text-slate-400 mt-1">Real-time telemetry and bot performance diagnostics</p>
        </div>
        <button
          onClick={fetchStats}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 transition-colors border border-slate-700/60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Stats
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">
          {error}
        </div>
      )}

      {/* Metric Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Bot Status */}
        <div className="glass-panel glass-panel-hover p-5 rounded-2xl">
          <div className="flex items-center justify-between text-slate-400 mb-3">
            <span className="text-xs font-bold uppercase tracking-wider">Bot Status</span>
            <div className={`p-2 rounded-xl ${stats?.botStatus === 'Online' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-extrabold text-white">{stats?.botStatus || 'Offline'}</span>
            <span className="text-xs text-slate-400">v{stats?.botVersion || '1.0.0'}</span>
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex items-center gap-1.5">
            <span className={`w-2 h-2 rounded-full ${stats?.botStatus === 'Online' ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`}></span>
            Discord: {stats?.discordConnection || 'Disconnected'}
          </div>
        </div>

        {/* Latency / Ping */}
        <div className="glass-panel glass-panel-hover p-5 rounded-2xl">
          <div className="flex items-center justify-between text-slate-400 mb-3">
            <span className="text-xs font-bold uppercase tracking-wider">WebSocket Ping</span>
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
              <Wifi className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-white">{stats?.ping || 0} ms</div>
          <div className="mt-2 text-[11px] text-slate-400">
            Uptime: {Math.floor((stats?.uptimeSeconds || 0) / 3600)}h {Math.floor(((stats?.uptimeSeconds || 0) % 3600) / 60)}m
          </div>
        </div>

        {/* Memory Usage */}
        <div className="glass-panel glass-panel-hover p-5 rounded-2xl">
          <div className="flex items-center justify-between text-slate-400 mb-3">
            <span className="text-xs font-bold uppercase tracking-wider">RAM Usage</span>
            <div className="p-2 rounded-xl bg-violet-500/10 text-violet-400">
              <HardDrive className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-white">{stats?.ramUsageMB || 0} MB</div>
          <div className="mt-2 text-[11px] text-slate-400">
            System RAM Used: {stats?.systemRamUsedPct || 0}%
          </div>
        </div>

        {/* CPU Load */}
        <div className="glass-panel glass-panel-hover p-5 rounded-2xl">
          <div className="flex items-center justify-between text-slate-400 mb-3">
            <span className="text-xs font-bold uppercase tracking-wider">CPU Load</span>
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400">
              <Cpu className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-white">{stats?.cpuLoad || 'N/A'}</div>
          <div className="mt-2 text-[11px] text-slate-400">
            Node.js: {stats?.nodeVersion || 'N/A'}
          </div>
        </div>
      </div>

      {/* Secondary Metrics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Database & Guild Status */}
        <div className="glass-panel p-6 rounded-2xl space-y-4">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-400" /> Database & Scope
          </h2>
          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-slate-800">
              <span className="text-slate-400">SQLite Engine</span>
              <span className="font-semibold text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> {stats?.databaseStatus}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-800">
              <span className="text-slate-400">Database Storage</span>
              <span className="font-semibold text-white">{stats?.databaseSizeMB} MB</span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-800">
              <span className="text-slate-400">Active Guilds</span>
              <span className="font-semibold text-white">{stats?.guildCount || 0} servers</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-slate-400">Total Users Tracked</span>
              <span className="font-semibold text-white">{stats?.userCount || 0} members</span>
            </div>
          </div>
        </div>

        {/* System Activity Stream */}
        <div className="glass-panel p-6 rounded-2xl lg:col-span-2 space-y-4">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Activity className="w-4 h-4 text-violet-400" /> System Activity Feed
          </h2>
          <div className="space-y-3">
            {stats?.latestActivity && stats.latestActivity.length > 0 ? (
              stats.latestActivity.map((item, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-slate-800/50 border border-slate-700/40 flex items-start gap-3">
                  <div className={`mt-0.5 p-1.5 rounded-lg ${item.type === 'error' ? 'bg-rose-500/20 text-rose-400' : 'bg-indigo-500/20 text-indigo-400'}`}>
                    <Code className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 overflow-hidden">
                    <p className="text-xs text-slate-200 font-medium truncate">{item.message}</p>
                    <span className="text-[10px] text-slate-500">
                      {new Date(item.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-xs text-slate-500 italic">No recent error events recorded.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
