import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Sliders, HelpCircle, Save } from 'lucide-react';

export default function InteractionSettings() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [delay, setDelay] = useState(30);

  const fetchSettings = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      const res = await api.get(`/guilds/${selectedGuild.id}/interaction-settings`);
      setEnabled(res.data.autoDeleteEnabled);
      setDelay(res.data.autoDeleteDelay || 30);
    } catch (err) {
      console.error('Failed to fetch interaction settings:', err);
      addToast('❌ Failed to fetch interaction settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, [selectedGuild]);

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/interaction-settings`, {
        autoDeleteEnabled: enabled,
        autoDeleteDelay: delay
      });
      if (res.data.success) {
        setEnabled(res.data.autoDeleteEnabled);
        setDelay(res.data.autoDeleteDelay);
        addToast('💾 Settings saved successfully!', 'success');
      }
    } catch (err) {
      addToast('❌ Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-indigo-500"></div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-extrabold text-white flex items-center gap-3">
          <Sliders className="w-8 h-8 text-indigo-400" /> Interaction Settings
        </h1>
        <p className="text-xs text-slate-400 mt-1">
          Configure how the bot manages temporary command and button replies in your channels.
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-slate-900/50 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
        
        {/* Toggle option */}
        <div className="flex items-start justify-between p-4 bg-slate-950/40 rounded-xl border border-slate-850">
          <div className="space-y-1 pr-4">
            <h3 className="text-sm font-bold text-white">Enable Auto Delete</h3>
            <p className="text-xs text-slate-400">
              When enabled, the bot will automatically delete temporary reply and confirmation messages (e.g. daily claim receipts, quest listings) after the configured delay.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer mt-1">
            <input 
              type="checkbox" 
              checked={enabled} 
              onChange={(e) => setEnabled(e.target.checked)}
              className="sr-only peer" 
            />
            <div className="w-11 h-6 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
          </label>
        </div>

        {/* Delay select dropdown */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <label className="block text-xs font-semibold text-slate-400">Delete Delay</label>
            <div className="group relative">
              <HelpCircle className="w-3.5 h-3.5 text-slate-500 cursor-help" />
              <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 hidden group-hover:block bg-slate-950 text-slate-300 border border-slate-850 text-[10px] p-2 rounded shadow-xl w-60 z-55 pointer-events-none">
                Persistent messages (like Quest Boards, Economy Panels, and Store Boards) or logs and admin alerts will **never** be auto-deleted. Only temporary interaction responses.
              </div>
            </div>
          </div>
          
          <select
            className="w-full bg-slate-950 border border-slate-850 text-white rounded-lg px-3 py-2.5 outline-none focus:border-indigo-500 text-sm transition-all"
            value={delay}
            onChange={(e) => setDelay(parseInt(e.target.value))}
            disabled={!enabled || saving}
          >
            <option value={30}>30 Seconds</option>
            <option value={60}>60 Seconds</option>
            <option value={120}>120 Seconds (2 Minutes)</option>
            <option value={300}>300 Seconds (5 Minutes)</option>
          </select>
        </div>

        {/* Submit */}
        <div className="flex justify-end pt-4">
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-lg font-bold text-sm transition-all shadow-md shadow-indigo-600/20 disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> Save Settings
          </button>
        </div>

      </form>
    </div>
  );
}
