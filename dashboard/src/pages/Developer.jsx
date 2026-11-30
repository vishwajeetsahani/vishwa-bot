import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { Terminal, Cpu, HardDrive, Shield, Activity, RefreshCw, Server } from 'lucide-react';

export default function Developer() {
  const [diagnostics, setDiagnostics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchDiagnostics = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get('/developer/diagnostics');
      if (res.data.success) {
        setDiagnostics(res.data.diagnostics);
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch developer diagnostics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDiagnostics();
  }, []);

  if (loading && !diagnostics) {
    return (
      <div className="p-8 max-w-5xl mx-auto space-y-6">
        <div className="h-8 w-64 bg-slate-800 rounded-lg animate-pulse"></div>
        <div className="h-64 bg-slate-800/60 rounded-2xl animate-pulse"></div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <Terminal className="w-6 h-6 text-amber-400" /> Developer Diagnostics
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Internal process inspection, service container status, and memory metrics
          </p>
        </div>
        <button
          onClick={fetchDiagnostics}
          className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh Diagnostics
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">
          {error}
        </div>
      )}

      {/* Diagnostics Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="glass-panel p-5 rounded-2xl space-y-3">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <Cpu className="w-4 h-4 text-indigo-400" /> Process Environment
          </h3>
          <div className="text-xs space-y-2 text-slate-300">
            <div className="flex justify-between py-1 border-b border-slate-800">
              <span className="text-slate-500">Node.js Version</span>
              <span className="font-mono text-white">{diagnostics?.nodeVersion}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-800">
              <span className="text-slate-500">Platform / Arch</span>
              <span className="font-mono text-white">{diagnostics?.platform} ({diagnostics?.arch})</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">CPU Cores</span>
              <span className="font-mono text-white">{diagnostics?.cpus} threads</span>
            </div>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl space-y-3">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-violet-400" /> Process Memory
          </h3>
          <div className="text-xs space-y-2 text-slate-300">
            <div className="flex justify-between py-1 border-b border-slate-800">
              <span className="text-slate-500">RSS Allocation</span>
              <span className="font-mono text-white">{diagnostics?.memoryUsage?.rssMB} MB</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-800">
              <span className="text-slate-500">Heap Total</span>
              <span className="font-mono text-white">{diagnostics?.memoryUsage?.heapTotalMB} MB</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Heap Used</span>
              <span className="font-mono text-white">{diagnostics?.memoryUsage?.heapUsedMB} MB</span>
            </div>
          </div>
        </div>

        <div className="glass-panel p-5 rounded-2xl space-y-3">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <Activity className="w-4 h-4 text-emerald-400" /> Active System Telemetry
          </h3>
          <div className="text-xs space-y-2 text-slate-300">
            <div className="flex justify-between py-1 border-b border-slate-800">
              <span className="text-slate-500">Logged Errors</span>
              <span className="font-mono text-amber-400">{diagnostics?.errorCount || 0} events</span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-800">
              <span className="text-slate-500">Cache Entries</span>
              <span className="font-mono text-white">{diagnostics?.cacheKeys || 0} keys</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-slate-500">Environment</span>
              <span className="font-mono text-emerald-400">{diagnostics?.environment}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Dependency Injection Container Inspector */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <Shield className="w-4 h-4 text-indigo-400" /> Container Service Registry
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {diagnostics?.registeredServices?.map((serviceName) => (
            <div
              key={serviceName}
              className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/50 flex items-center gap-2.5 text-xs text-slate-200 font-mono"
            >
              <span className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse"></span>
              {serviceName}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
