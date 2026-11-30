import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { Palette, RefreshCw, Save, AlertCircle, Sparkles, LogOut } from 'lucide-react';
import CardDesigner from '../components/CardDesigner';

const DEFAULT_WELCOME = {
  theme: 'minimal', bgType: 'theme', bgValue: 'discord',
  customText: 'Welcome to the server!', mode: 'dark'
};
const DEFAULT_GOODBYE = {
  theme: 'minimal', bgType: 'theme', bgValue: 'discord',
  customText: 'Hope to see you again!', mode: 'dark'
};

export default function Themes() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(null); // 'welcome' | 'goodbye' | null
  const [error, setError] = useState(null);

  const [welcomeState, setWelcomeState] = useState({ enabled: true, channelId: '', message: '' });
  const [goodbyeState, setGoodbyeState] = useState({ enabled: true, channelId: '', message: '' });
  const [welcomeConfig, setWelcomeConfig] = useState(DEFAULT_WELCOME);
  const [goodbyeConfig, setGoodbyeConfig] = useState(DEFAULT_GOODBYE);
  const [welcomeText, setWelcomeText] = useState(DEFAULT_WELCOME.customText);
  const [goodbyeText, setGoodbyeText] = useState(DEFAULT_GOODBYE.customText);

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [wRes, gRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/welcome`),
        api.get(`/guilds/${selectedGuild.id}/goodbye`)
      ]);
      if (wRes.status === 'fulfilled' && wRes.value.data.success) {
        const w = wRes.value.data.welcome;
        setWelcomeState({ enabled: w.enabled ?? true, channelId: w.channelId || '', message: w.message || '' });
        setWelcomeText(w.customText || DEFAULT_WELCOME.customText);
        setWelcomeConfig({
          theme: w.theme || 'minimal', bgType: w.bgType || 'theme', bgValue: w.bgValue || 'discord',
          customText: w.customText || DEFAULT_WELCOME.customText, mode: w.mode || 'dark',
          ...(w.cardConfig || {})
        });
      }
      if (gRes.status === 'fulfilled' && gRes.value.data.success) {
        const g = gRes.value.data.goodbye;
        setGoodbyeState({ enabled: g.enabled ?? true, channelId: g.channelId || '', message: g.message || '' });
        setGoodbyeText(g.customText || DEFAULT_GOODBYE.customText);
        setGoodbyeConfig({
          theme: g.theme || 'minimal', bgType: g.bgType || 'theme', bgValue: g.bgValue || 'discord',
          customText: g.customText || DEFAULT_GOODBYE.customText, mode: g.mode || 'dark',
          ...(g.cardConfig || {})
        });
      }
      if (wRes.status === 'rejected' && gRes.status === 'rejected') throw wRes.reason;
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load card themes');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const saveCard = async (which) => {
    const isWelcome = which === 'welcome';
    const state = isWelcome ? welcomeState : goodbyeState;
    const config = isWelcome ? welcomeConfig : goodbyeConfig;
    const text = isWelcome ? welcomeText : goodbyeText;
    try {
      setSaving(which);
      const payload = {
        enabled: state.enabled,
        channelId: state.channelId || undefined,
        message: state.message || undefined,
        theme: config.theme,
        bgType: config.bgType,
        bgValue: config.bgValue,
        customText: text,
        mode: config.mode,
        cardConfig: config
      };
      const res = await api.post(`/guilds/${selectedGuild.id}/${which}`, payload);
      if (res.data.success) {
        addToast(`✔ ${isWelcome ? 'Welcome' : 'Goodbye'} card theme saved`, 'success');
      } else {
        addToast(res.data.error || 'Failed to save card theme', 'error');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save card theme', 'error');
    } finally {
      setSaving(null);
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
            <Palette className="w-6 h-6 text-violet-400" /> Themes &amp; Cards
          </h1>
          <p className="text-xs text-slate-400 mt-1">Design the welcome and goodbye image cards — 15 themes, live canvas preview, saved to the real card settings</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* Welcome card designer */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" /> Welcome Card — current theme: {welcomeConfig.theme}
          </h2>
          <button
            onClick={() => saveCard('welcome')}
            disabled={saving === 'welcome'}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving === 'welcome' ? 'Saving…' : 'Save Welcome Card'}
          </button>
        </div>
        <CardDesigner
          cardType="WELCOME"
          selectedGuild={selectedGuild}
          initialConfig={welcomeConfig}
          subtitleText={welcomeText}
          onSubtitleChange={(val) => setWelcomeText(val)}
          onConfigChange={(cfg) => setWelcomeConfig(cfg)}
        />
      </div>

      {/* Goodbye card designer */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <LogOut className="w-4 h-4 text-rose-400" /> Goodbye Card — current theme: {goodbyeConfig.theme}
          </h2>
          <button
            onClick={() => saveCard('goodbye')}
            disabled={saving === 'goodbye'}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-rose-600/20 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {saving === 'goodbye' ? 'Saving…' : 'Save Goodbye Card'}
          </button>
        </div>
        <CardDesigner
          cardType="GOODBYE"
          selectedGuild={selectedGuild}
          initialConfig={goodbyeConfig}
          subtitleText={goodbyeText}
          onSubtitleChange={(val) => setGoodbyeText(val)}
          onConfigChange={(cfg) => setGoodbyeConfig(cfg)}
        />
      </div>

      <p className="text-[11px] text-slate-500">
        Saving here only changes the card design (theme, background, text, avatar and badge options). The welcome/goodbye message text and channel are edited on the Welcome and Goodbye pages and are left untouched.
      </p>
    </div>
  );
}
