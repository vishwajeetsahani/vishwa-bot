import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useToast } from '../context/ToastContext';
import {
  Database as DatabaseIcon, Save, RefreshCw, HardDrive, ShieldCheck,
  Clock, AlertTriangle, FileArchive, CheckCircle2, RotateCcw,
  Activity, Layers, Info, Trash2
} from 'lucide-react';

export default function Database() {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Status & Backup List States
  const [dbStatus, setDbStatus] = useState(null);
  const [backups, setBackups] = useState([]);
  const [selectedBackupToRestore, setSelectedBackupToRestore] = useState(null);
  const [isRestoreModalOpen, setIsRestoreModalOpen] = useState(false);

  const fetchDatabaseData = async (quiet = false) => {
    if (!quiet) setLoading(true);
    setRefreshing(true);
    try {
      const [statusRes, backupsRes] = await Promise.all([
        api.get('/system/database'),
        api.get('/system/database/backups')
      ]);

      if (statusRes.data.success) {
        setDbStatus(statusRes.data);
      }
      if (backupsRes.data.success) {
        setBackups(backupsRes.data.backups || []);
      }
    } catch (err) {
      console.error('Failed to load database status:', err);
      addToast('error', 'Failed to fetch database status and backups');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDatabaseData();
  }, []);

  // Trigger Instant "Backup Now"
  const handleBackupNow = async () => {
    setBackingUp(true);
    try {
      const res = await api.post('/system/database/backup');
      if (res.data.success) {
        addToast('success', '🎉 Database backup created successfully!');
        fetchDatabaseData(true);
      }
    } catch (err) {
      console.error('Failed to create backup:', err);
      addToast('error', err.response?.data?.error || 'Failed to create database backup');
    } finally {
      setBackingUp(false);
    }
  };

  // Safe Restoration Handler
  const handleRestoreBackup = async () => {
    if (!selectedBackupToRestore) return;
    setRestoring(true);
    try {
      const res = await api.post('/system/database/restore', { filename: selectedBackupToRestore.filename });
      if (res.data.success) {
        addToast('success', `✅ Restored successfully from ${selectedBackupToRestore.filename}! A pre-restore safety snapshot was saved.`);
        setIsRestoreModalOpen(false);
        setSelectedBackupToRestore(null);
        fetchDatabaseData(true);
      }
    } catch (err) {
      console.error('Failed to restore backup:', err);
      addToast('error', err.response?.data?.error || 'Failed to restore backup');
    } finally {
      setRestoring(false);
    }
  };

  const formatBytes = (bytes) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const getBackupBadge = (filename) => {
    if (filename.includes('pre-migration')) {
      return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">Pre-Migration</span>;
    }
    if (filename.includes('pre-restore')) {
      return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20">Pre-Restore Safety</span>;
    }
    if (filename.includes('manual')) {
      return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">Manual</span>;
    }
    return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Auto (6h)</span>;
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-slate-400 text-sm space-y-3">
        <div className="animate-spin w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full mx-auto"></div>
        <p>Connecting to Database & Persistence System...</p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 glass-panel p-6 rounded-2xl border border-slate-800">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-emerald-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
            <DatabaseIcon className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white tracking-wide font-['Outfit']">Database & Data Persistence</h1>
            <p className="text-xs text-slate-400">Instant atomic disk writes, crash-safety, 6-hour automated backups & restore management.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => fetchDatabaseData(true)}
            disabled={refreshing}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium border border-slate-700 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            onClick={handleBackupNow}
            disabled={backingUp}
            className="flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-indigo-600/20 transition disabled:opacity-50"
          >
            <Save className={`w-3.5 h-3.5 ${backingUp ? 'animate-spin' : ''}`} />
            {backingUp ? 'Creating Backup...' : 'Backup Now'}
          </button>
        </div>
      </div>

      {/* System Status Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Persistence Mode</span>
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-base font-bold text-white flex items-center gap-2">
            Instant Disk Sync
          </div>
          <p className="text-[11px] text-emerald-400 flex items-center gap-1 font-medium">
            <CheckCircle2 className="w-3 h-3" /> Write-then-rename atomic safety
          </p>
        </div>

        <div className="glass-panel p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Auto Backups</span>
            <Clock className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-xl font-bold text-white">
            Every 6 Hours
          </div>
          <p className="text-[11px] text-slate-400">
            Retains newest 20 backups automatically
          </p>
        </div>

        <div className="glass-panel p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Database Size</span>
            <HardDrive className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-xl font-bold text-white">
            {formatBytes(dbStatus?.sizeBytes)}
          </div>
          <p className="text-[11px] text-slate-400 font-mono">
            data/vishwa.db
          </p>
        </div>

        <div className="glass-panel p-5 rounded-2xl space-y-2">
          <div className="flex items-center justify-between text-slate-400 text-xs font-medium uppercase tracking-wider">
            <span>Total Backups</span>
            <FileArchive className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-bold text-white">
            {backups.length} / 20 Saved
          </div>
          <p className="text-[11px] text-amber-300 font-medium">
            Latest: {backups[0] ? new Date(backups[0].createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'None'}
          </p>
        </div>
      </div>

      {/* Database Record Metrics Grid */}
      <div className="glass-panel p-6 rounded-2xl space-y-4 border border-slate-800">
        <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2 pb-3 border-b border-slate-800">
          <Activity className="w-4 h-4 text-indigo-400" /> Database Live Record Metrics
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {Object.entries(dbStatus?.tableCounts || {}).map(([table, count]) => (
            <div key={table} className="p-3 rounded-xl bg-slate-800/40 border border-slate-700/50 space-y-1">
              <div className="text-[10px] font-semibold text-slate-400 uppercase truncate">{table.replace('guild_', '')}</div>
              <div className="text-lg font-bold text-indigo-300 font-mono">{count.toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Backup & Restoration Management */}
      <div className="glass-panel p-6 rounded-2xl space-y-5 border border-slate-800">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-emerald-400" /> Available Database Backups
            </h3>
            <p className="text-xs text-slate-400">Select any backup to safely restore. A safety snapshot is automatically created before restoring.</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              <tr>
                <th className="pb-3">Backup Filename</th>
                <th className="pb-3">Type</th>
                <th className="pb-3">Created Date</th>
                <th className="pb-3">Size</th>
                <th className="pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {backups.length > 0 ? (
                backups.map((b) => (
                  <tr key={b.filename} className="hover:bg-slate-800/40 transition">
                    <td className="py-3 font-mono font-medium text-slate-200">{b.filename}</td>
                    <td className="py-3">{getBackupBadge(b.filename)}</td>
                    <td className="py-3 text-slate-400">{new Date(b.createdAt).toLocaleString()}</td>
                    <td className="py-3 font-mono text-slate-300">{formatBytes(b.sizeBytes)}</td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => {
                          setSelectedBackupToRestore(b);
                          setIsRestoreModalOpen(true);
                        }}
                        className="px-3 py-1.5 bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white rounded-lg font-semibold transition border border-indigo-500/30 text-xs flex items-center gap-1.5 ml-auto"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restore Backup
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    No database backups found in <code className="text-slate-400 font-mono">backups/</code> folder. Click "Backup Now" to create one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Confirmation Modal */}
      {isRestoreModalOpen && selectedBackupToRestore && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fadeIn">
          <div className="glass-panel max-w-md w-full p-6 rounded-2xl space-y-5 border border-slate-700 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-400">
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-white text-base">Restore Database Backup?</h3>
                <p className="text-xs text-slate-400">You are restoring: <code className="text-amber-300 font-mono">{selectedBackupToRestore.filename}</code></p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-indigo-950/40 border border-indigo-500/20 text-xs text-indigo-200 leading-relaxed space-y-1">
              <p className="font-semibold flex items-center gap-1.5 text-indigo-300">
                <ShieldCheck className="w-4 h-4 text-emerald-400" /> Automatic Pre-Restore Protection:
              </p>
              <p className="text-[11px] text-slate-300">
                A safety snapshot of your current database state will be saved to <code className="text-indigo-300">backups/vishwa-pre-restore-*.db</code> before the restoration takes place.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setIsRestoreModalOpen(false)}
                disabled={restoring}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleRestoreBackup}
                disabled={restoring}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-emerald-600/20 disabled:opacity-50"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${restoring ? 'animate-spin' : ''}`} />
                {restoring ? 'Restoring...' : 'Confirm Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
