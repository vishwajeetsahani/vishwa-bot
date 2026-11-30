import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Sparkles, Hash, AlertTriangle, CheckCircle, RefreshCw, Trash2, Calendar, MessageSquare } from 'lucide-react';

export default function QuestPanelManager() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [channels, setChannels] = useState([]);
  const [panel, setPanel] = useState(null);
  const [selectedChannel, setSelectedChannel] = useState('');

  const fetchPanelData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      const [chRes, panelRes] = await Promise.all([
        api.get(`/guilds/${selectedGuild.id}/channels`),
        api.get(`/guilds/${selectedGuild.id}/panels`)
      ]);
      
      setChannels(chRes.data.channels || []);
      const questPanel = panelRes.data.panels?.quest || null;
      setPanel(questPanel);
      if (questPanel && questPanel.channelId) {
        setSelectedChannel(questPanel.channelId);
      }
    } catch (err) {
      console.error('Failed to fetch quest panel data:', err);
      addToast('❌ Failed to load Quest Panel status', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPanelData();
  }, [selectedGuild]);

  const handleCreate = async () => {
    if (!selectedChannel) {
      addToast('⚠️ Please select a channel first', 'warning');
      return;
    }
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/quest/create`, { channelId: selectedChannel });
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🎉 Quest Board deployed successfully to Discord!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to deploy Quest Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefresh = async () => {
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/quest/refresh`);
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🔄 Quest Board refreshed and updated in Discord!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to refresh Quest Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete the Quest Board from Discord?')) return;
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/quest/delete`);
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🗑️ Quest Board deleted successfully', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to delete Quest Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-indigo-500"></div>
      </div>
    );
  }

  const isMissing = !panel || panel.status === '🔴 Missing';

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-extrabold text-white flex items-center gap-3">
            <Sparkles className="w-8 h-8 text-indigo-400" /> Quest Panel Manager
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Deploy and manage the persistent Quest Board in your server. Players can interact with it natively in Discord to view and claim rewards.
          </p>
        </div>
      </div>

      {/* Main Panel Card */}
      <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          
          {/* Status Display */}
          <div className="space-y-6">
            <h2 className="text-lg font-bold text-white mb-4">Current Panel Status</h2>
            
            <div className="flex flex-col gap-4">
              <div className="flex justify-between items-center py-3 border-b border-slate-800/50">
                <span className="text-slate-400">Board Status</span>
                <span className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  panel?.status?.includes('🟢') 
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                    : panel?.status?.includes('🟡')
                      ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                }`}>
                  {panel?.status || '🔴 Missing'}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b border-slate-800/50">
                <span className="text-slate-400">Discord Channel</span>
                <span className="text-white font-mono text-sm">
                  {panel?.channelId ? (
                    <span className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded">
                      <Hash className="w-3.5 h-3.5 text-slate-500" />
                      {channels.find(c => c.id === panel.channelId)?.name || panel.channelId}
                    </span>
                  ) : (
                    'Not Deployed'
                  )}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b border-slate-800/50">
                <span className="text-slate-400">Message ID</span>
                <span className="text-white font-mono text-xs bg-slate-800 px-2.5 py-1 rounded">
                  {panel?.messageId || 'None'}
                </span>
              </div>

              <div className="flex justify-between items-center py-3 border-b border-slate-800/50">
                <span className="text-slate-400">Last Updated</span>
                <span className="text-white text-sm">
                  {panel?.updatedAt ? new Date(panel.updatedAt).toLocaleString() : 'Never'}
                </span>
              </div>
            </div>

            {/* Recovery Alert if missing */}
            {isMissing && (
              <div className="flex items-start gap-3 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-xl p-4 mt-4">
                <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-bold text-sm">⚠️ Panel Missing</h4>
                  <p className="text-xs text-rose-400/80 mt-0.5">
                    The persistent Quest Panel is currently not deployed or has been deleted from Discord. Use the control menu on the right to deploy or recreate it.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Settings & Control Menu */}
          <div className="space-y-6 border-t md:border-t-0 md:border-l border-slate-800/80 md:pl-8 pt-6 md:pt-0">
            <h2 className="text-lg font-bold text-white mb-4">Control Panel</h2>

            {/* Target Channel Select */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Target Channel Select</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-indigo-500 text-sm transition-all"
                value={selectedChannel}
                onChange={(e) => setSelectedChannel(e.target.value)}
                disabled={actionLoading}
              >
                <option value="">Select a channel...</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    # {ch.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Actions Menu */}
            <div className="flex flex-col gap-3 pt-4">
              {isMissing ? (
                <button
                  onClick={handleCreate}
                  disabled={actionLoading}
                  className="w-full flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all shadow-md shadow-indigo-600/20 disabled:opacity-50"
                >
                  <CheckCircle className="w-4 h-4" /> Create Board
                </button>
              ) : (
                <>
                  <button
                    onClick={handleRefresh}
                    disabled={actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${actionLoading ? 'animate-spin' : ''}`} /> Refresh Panel
                  </button>

                  <button
                    onClick={handleCreate}
                    disabled={actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all disabled:opacity-50"
                  >
                    <RefreshCw className="w-4 h-4" /> Recreate Panel
                  </button>

                  <button
                    onClick={handleDelete}
                    disabled={actionLoading}
                    className="w-full flex items-center justify-center gap-2 bg-rose-600/10 border border-rose-500/20 hover:bg-rose-600/20 text-rose-400 py-2.5 rounded-lg font-bold text-sm transition-all disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" /> Delete Panel
                  </button>
                </>
              )}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
