import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Sparkles, Save, Hash, Type, AlertCircle, CheckCircle2 } from 'lucide-react';
import CardDesigner from '../components/CardDesigner';

export default function Welcome() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [channels, setChannels] = useState([]);

  // Form & Card Config State
  const [enabled, setEnabled] = useState(true);
  const [channelId, setChannelId] = useState('');
  const [message, setMessage] = useState("🎮 Welcome {user} to **{server}** — you're member #{membercount}!\nFirst: click ✅ Verify in <#1577318996716290179> to unlock the server, then pick your roles in <#1577389339581612163> and check <#1529121896602533888> for the latest MLBB leaks & events. GLHF! 🏆");
  const [customText, setCustomText] = useState('Welcome to the server!');

  const [cardDesignerConfig, setCardDesignerConfig] = useState({
    theme: 'minimal',
    bgType: 'theme',
    bgValue: 'discord',
    customText: 'Welcome to the server!',
    mode: 'dark'
  });

  useEffect(() => {
    if (!selectedGuild) return;

    const fetchData = async () => {
      try {
        setLoading(true);
        setErrorMsg(null);
        const [chRes, welcomeRes] = await Promise.all([
          api.get(`/guilds/${selectedGuild.id}/channels`),
          api.get(`/guilds/${selectedGuild.id}/welcome`)
        ]);

        if (chRes.data.success) {
          setChannels(chRes.data.channels || []);
        }

        if (welcomeRes.data.success && welcomeRes.data.welcome) {
          const w = welcomeRes.data.welcome;
          setEnabled(w.enabled ?? true);
          setChannelId(w.channelId || '');
          if (w.message) setMessage(w.message);
          if (w.customText) setCustomText(w.customText);

          const savedCardConfig = w.cardConfig || {};
          setCardDesignerConfig({
            theme: w.theme || 'minimal',
            bgType: w.bgType || 'theme',
            bgValue: w.bgValue || 'discord',
            customText: w.customText || 'Welcome to the server!',
            mode: w.mode || 'dark',
            ...savedCardConfig
          });
        }
      } catch (err) {
        const errorText = err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to load welcome settings';
        setErrorMsg(errorText);
        addToast(errorText, 'error');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [selectedGuild]);

  const handleSave = async () => {
    if (!selectedGuild) return;
    try {
      setSaving(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      const payload = {
        enabled,
        channelId: channelId || null,
        message,
        theme: cardDesignerConfig.theme || 'minimal',
        bgType: cardDesignerConfig.bgType || 'theme',
        bgValue: cardDesignerConfig.bgValue || 'discord',
        customText: cardDesignerConfig.customText || customText || 'Welcome to the server!',
        mode: cardDesignerConfig.mode || 'dark',
        cardConfig: cardDesignerConfig
      };

      const res = await api.post(`/guilds/${selectedGuild.id}/welcome`, payload);

      if (res.data.success) {
        setSuccessMsg('✔ Settings Saved');
        addToast('✔ Settings Saved', 'success');

        if (res.data.welcome) {
          const w = res.data.welcome;
          setEnabled(w.enabled ?? true);
          setChannelId(w.channelId || '');
          if (w.message) setMessage(w.message);
          if (w.customText) setCustomText(w.customText);

          const savedCardConfig = w.cardConfig || {};
          setCardDesignerConfig({
            theme: w.theme || 'minimal',
            bgType: w.bgType || 'theme',
            bgValue: w.bgValue || 'discord',
            customText: w.customText || 'Welcome to the server!',
            mode: w.mode || 'dark',
            ...savedCardConfig
          });
        }
      } else {
        const errorText = res.data.error || 'Failed to save settings';
        setErrorMsg(errorText);
        addToast(errorText, 'error');
      }
    } catch (err) {
      const errorText = err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to save welcome settings';
      setErrorMsg(errorText);
      addToast(errorText, 'error');
    } finally {
      setSaving(false);
    }
  };

  const insertVariable = (varName) => {
    setMessage((prev) => prev + ' ' + varName);
  };

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-2xl mx-auto my-12 text-center glass-panel rounded-2xl">
        <AlertCircle className="w-12 h-12 text-indigo-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-white">No Server Selected</h2>
        <p className="text-xs text-slate-400 mt-1">Please select a server first from Server Selection.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8 max-w-5xl mx-auto space-y-6">
        <div className="h-8 w-64 bg-slate-800 rounded-lg animate-pulse"></div>
        <div className="h-64 bg-slate-800/60 rounded-2xl animate-pulse"></div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Title & Save Bar */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <Sparkles className="w-6 h-6 text-indigo-400" /> Welcome System & Card Designer
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Configure automated greeting messages and design high-resolution canvas welcome cards
          </p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>
      </div>

      {/* Error & Success Feedback Banners */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-2.5 text-xs text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Enable & Greeting Message Controls */}
      <div className="glass-panel p-6 rounded-2xl space-y-5">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h3 className="font-bold text-white text-sm">Enable Welcome Messages</h3>
            <p className="text-xs text-slate-400">Send greetings when members join the server</p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Channel Selection */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 uppercase tracking-wider flex items-center gap-1.5">
              <Hash className="w-3.5 h-3.5 text-indigo-400" /> Welcome Channel
            </label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
            >
              <option value="">Select a channel...</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </select>
          </div>

          {/* Message Editor */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Type className="w-3.5 h-3.5 text-indigo-400" /> Greeting Message
              </label>
              <div className="flex items-center gap-1 text-[11px]">
                <span className="text-slate-500">Variables:</span>
                <button
                  type="button"
                  onClick={() => insertVariable('{user}')}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-400 font-mono text-[10px]"
                >
                  {'{user}'}
                </button>
                <button
                  type="button"
                  onClick={() => insertVariable('{server}')}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-400 font-mono text-[10px]"
                >
                  {'{server}'}
                </button>
                <button
                  type="button"
                  onClick={() => insertVariable('{membercount}')}
                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-indigo-400 font-mono text-[10px]"
                >
                  {'{membercount}'}
                </button>
              </div>
            </div>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full p-3 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500 font-sans"
            />
          </div>
        </div>
      </div>

      {/* Full Card Designer Component */}
      <CardDesigner
        cardType="WELCOME"
        selectedGuild={selectedGuild}
        initialConfig={cardDesignerConfig}
        subtitleText={customText}
        onSubtitleChange={(val) => setCustomText(val)}
        onConfigChange={(newCfg) => setCardDesignerConfig(newCfg)}
      />
    </div>
  );
}
