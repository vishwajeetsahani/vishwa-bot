import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Landmark, Hash, AlertTriangle, CheckCircle, RefreshCw, Trash2, Sliders, Save } from 'lucide-react';

export default function EconomyPanelManager() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [channels, setChannels] = useState([]);
  const [panel, setPanel] = useState(null);
  const [selectedChannel, setSelectedChannel] = useState('');

  const [rewardSettings, setRewardSettings] = useState({
    dailyReward: 100,
    weeklyReward: 750,
    monthlyReward: 3500
  });

  const [activityFeedSettings, setActivityFeedSettings] = useState({
    economyActivityFeedEnabled: true,
    economyActivityChannel: '',
    economyActivityAutoRepost: false,
    economyActivityRepostThreshold: 25,
    economyActivityDeletePrevious: false
  });

  const fetchPanelData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      const [chRes, panelRes, settingsRes, feedRes] = await Promise.all([
        api.get(`/guilds/${selectedGuild.id}/channels`),
        api.get(`/guilds/${selectedGuild.id}/panels`),
        api.get(`/guilds/${selectedGuild.id}/economy/settings`),
        api.get(`/guilds/${selectedGuild.id}/economy/activity-feed`)
      ]);
      
      setChannels(chRes.data.channels || []);
      const economyPanel = panelRes.data.panels?.economy || null;
      setPanel(economyPanel);
      if (economyPanel && economyPanel.channelId) {
        setSelectedChannel(economyPanel.channelId);
      }
      
      if (settingsRes.data.success && settingsRes.data.settings) {
        setRewardSettings({
          dailyReward: settingsRes.data.settings.dailyReward ?? 100,
          weeklyReward: settingsRes.data.settings.weeklyReward ?? 750,
          monthlyReward: settingsRes.data.settings.monthlyReward ?? 3500
        });
      }

      if (feedRes.data.success && feedRes.data.activityFeed) {
        setActivityFeedSettings({
          economyActivityFeedEnabled: feedRes.data.activityFeed.economyActivityFeedEnabled !== false,
          economyActivityChannel: feedRes.data.activityFeed.economyActivityChannel || '',
          economyActivityAutoRepost: !!feedRes.data.activityFeed.economyActivityAutoRepost,
          economyActivityRepostThreshold: feedRes.data.activityFeed.economyActivityRepostThreshold ?? 25,
          economyActivityDeletePrevious: !!feedRes.data.activityFeed.economyActivityDeletePrevious
        });
      }
    } catch (err) {
      console.error('Failed to fetch economy panel data:', err);
      addToast('❌ Failed to load Economy Panel status', 'error');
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
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/economy/create`, { channelId: selectedChannel });
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🎉 Economy Board deployed successfully to Discord!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to deploy Economy Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRefresh = async () => {
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/economy/refresh`);
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🔄 Economy Board refreshed and updated in Discord!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to refresh Economy Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Are you sure you want to delete the Economy Board from Discord?')) return;
    try {
      setActionLoading(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/panels/economy/delete`);
      if (res.data.success) {
        setPanel(res.data.panel);
        addToast('🗑️ Economy Board deleted successfully', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to delete Economy Board', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      setSavingSettings(true);
      const [settingsSave, feedSave] = await Promise.all([
        api.post(`/guilds/${selectedGuild.id}/economy/settings`, rewardSettings),
        api.post(`/guilds/${selectedGuild.id}/economy/activity-feed`, activityFeedSettings)
      ]);

      if (settingsSave.data.success && feedSave.data.success) {
        addToast('💾 Economy settings saved successfully!', 'success');
      } else {
        addToast('❌ Failed to save some settings', 'error');
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
      addToast('❌ Failed to save economy settings', 'error');
    } finally {
      setSavingSettings(false);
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
            <Landmark className="w-8 h-8 text-emerald-400" /> Economy Panel Manager
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Deploy and manage the persistent Economy Board. Allows users to claim daily, weekly, and monthly reward coins directly inside Discord.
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
                    The persistent Economy Board is currently not deployed or has been deleted from Discord. Use the control menu on the right to deploy or recreate it.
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
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-emerald-500 text-sm transition-all"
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
                  className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-lg font-bold text-sm transition-all shadow-md shadow-emerald-600/20 disabled:opacity-50"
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

      {/* Configuration Settings Form */}
      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Login Reward Settings Card */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-emerald-400" /> Login Reward Settings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure coins rewards for Daily, Weekly, and Monthly claims.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Daily Reward Amount</label>
              <input
                type="number"
                min="0"
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-emerald-500 text-sm transition-all"
                value={rewardSettings.dailyReward}
                onChange={(e) => setRewardSettings({ ...rewardSettings, dailyReward: parseInt(e.target.value) || 0 })}
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Weekly Reward Amount</label>
              <input
                type="number"
                min="0"
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-emerald-500 text-sm transition-all"
                value={rewardSettings.weeklyReward}
                onChange={(e) => setRewardSettings({ ...rewardSettings, weeklyReward: parseInt(e.target.value) || 0 })}
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Monthly Reward Amount</label>
              <input
                type="number"
                min="0"
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-emerald-500 text-sm transition-all"
                value={rewardSettings.monthlyReward}
                onChange={(e) => setRewardSettings({ ...rewardSettings, monthlyReward: parseInt(e.target.value) || 0 })}
              />
            </div>
          </div>
        </div>

        {/* Activity Feed Settings Card */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="border-b border-slate-800/80 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-emerald-400" /> Activity Feed Settings
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Configure public activity announcements and automatic feed clean-up/repost rules.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Enable Activity Feed */}
            <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-800 md:col-span-2">
              <div className="space-y-1 pr-4">
                <h3 className="text-sm font-bold text-white">Enable Activity Feed</h3>
                <p className="text-xs text-slate-400">
                  Toggle public activity logging for general economy actions.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={activityFeedSettings.economyActivityFeedEnabled}
                  onChange={(e) => setActivityFeedSettings({ ...activityFeedSettings, economyActivityFeedEnabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            {/* Activity Feed Channel */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-400">Activity Feed Channel</label>
              <select
                className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-emerald-500 text-sm transition-all"
                value={activityFeedSettings.economyActivityChannel}
                onChange={(e) => setActivityFeedSettings({ ...activityFeedSettings, economyActivityChannel: e.target.value })}
              >
                <option value="">Select a channel...</option>
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    # {ch.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Enable Auto Repost */}
            <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-800 md:col-span-2">
              <div className="space-y-1 pr-4">
                <h3 className="text-sm font-bold text-white">Enable Auto Repost</h3>
                <p className="text-xs text-slate-400">
                  Compile activity logs into a single message and repost at the bottom after hitting a threshold.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer mt-1">
                <input
                  type="checkbox"
                  checked={activityFeedSettings.economyActivityAutoRepost}
                  onChange={(e) => setActivityFeedSettings({ ...activityFeedSettings, economyActivityAutoRepost: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            {activityFeedSettings.economyActivityAutoRepost && (
              <>
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-400">Repost Threshold (Messages)</label>
                  <input
                    type="number"
                    min="1"
                    className="w-full bg-slate-950 border border-slate-800 text-white rounded-lg px-3 py-2.5 outline-none focus:border-emerald-500 text-sm transition-all"
                    value={activityFeedSettings.economyActivityRepostThreshold}
                    onChange={(e) => setActivityFeedSettings({ ...activityFeedSettings, economyActivityRepostThreshold: parseInt(e.target.value) || 25 })}
                  />
                </div>

                <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-800 md:col-span-2">
                  <div className="space-y-1 pr-4">
                    <h3 className="text-sm font-bold text-white">Delete Previous Feed</h3>
                    <p className="text-xs text-slate-400">
                      Delete the previous compiled message when a new compiled feed message is reposted.
                    </p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer mt-1">
                    <input
                      type="checkbox"
                      checked={activityFeedSettings.economyActivityDeletePrevious}
                      onChange={(e) => setActivityFeedSettings({ ...activityFeedSettings, economyActivityDeletePrevious: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Save button */}
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={savingSettings}
            className="flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-8 py-3 rounded-xl font-bold text-sm transition-all shadow-lg shadow-emerald-600/25 disabled:opacity-50 min-w-[200px]"
          >
            {savingSettings ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Saving...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" /> Save Settings
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
