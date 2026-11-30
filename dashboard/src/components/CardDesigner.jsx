import React, { useState, useEffect, useRef } from 'react';
import api from '../api/client';
import {
  Palette, Image as ImageIcon, User, Type, Award, Layout, Sliders,
  Sparkles, RotateCcw, Copy, Download, Upload, Star, Search, Check, RefreshCw
} from 'lucide-react';

const THEMES = [
  { id: 'minimal', name: 'Minimal', desc: 'Clean slate dark/light matte', primary: '#8E9297', secondary: '#4F545C', bg: '#1E1F22' },
  { id: 'banner', name: 'Banner', desc: 'Top colored header banner', primary: '#5865F2', secondary: '#404EED', bg: '#18191C' },
  { id: 'classic', name: 'Classic', desc: 'Retro Discord style', primary: '#7289DA', secondary: '#99AAB5', bg: '#2F3136' },
  { id: 'modern', name: 'Modern', desc: 'Sleek sky blue geometry', primary: '#38BDF8', secondary: '#818CF8', bg: '#0F172A' },
  { id: 'discord', name: 'Discord', desc: 'Official blurple brand aura', primary: '#5865F2', secondary: '#EB459E', bg: '#36393F' },
  { id: 'neon', name: 'Neon', desc: 'Electric pink & cyan glow', primary: '#FF007F', secondary: '#00FFFF', bg: '#05050A' },
  { id: 'glass', name: 'Glassmorphism', desc: 'Frosted purple glow surface', primary: '#A855F7', secondary: '#EC4899', bg: '#090D16' },
  { id: 'gaming', name: 'Gaming Cyber', desc: 'Cyberpunk grid & neon cyan', primary: '#00F0FF', secondary: '#9A00FF', bg: '#0D0E11' },
  { id: 'premium', name: 'Premium Gold', desc: 'Luxurious metallic ribbons', primary: '#D4AF37', secondary: '#F59E0B', bg: '#111111' },
  { id: 'elegant', name: 'Royal Velvet', desc: 'Champagne gold on violet', primary: '#E0A96D', secondary: '#9333EA', bg: '#1A0B2E' },
  { id: 'anime', name: 'Anime Sakura', desc: 'Sakura pink radial glow', primary: '#FF73B9', secondary: '#FFC0CB', bg: '#FFF0F5' },
  { id: 'cyber', name: 'Cyber Matrix', desc: 'Green tech grid lines', primary: '#00FF66', secondary: '#00E5FF', bg: '#020B14' },
  { id: 'gradient', name: 'Vivid Gradient', desc: 'Multi-stop linear gradient', primary: '#6366F1', secondary: '#EC4899', bg: '#1E1B4B' },
  { id: 'dark_pro', name: 'Dark Pro', desc: 'Stealth dark matte black', primary: '#E4E4E7', secondary: '#27272A', bg: '#09090B' },
  { id: 'light_pro', name: 'Light Pro', desc: 'Crisp professional white', primary: '#0284C7', secondary: '#0EA5E9', bg: '#FFFFFF' }
];

export default function CardDesigner({
  cardType = 'WELCOME',
  initialConfig = {},
  selectedGuild,
  subtitleText = '',
  onSubtitleChange,
  onConfigChange
}) {
  const [activeTab, setActiveTab] = useState('themes');
  const [searchQuery, setSearchQuery] = useState('');
  const [favorites, setFavorites] = useState(['gaming', 'neon', 'discord']);

  // Card Config State
  const [config, setConfig] = useState({
    theme: 'minimal',
    bgType: 'theme',
    bgValue: 'discord',
    bgBlur: 0,
    overlayOpacity: 0.45,
    mode: 'dark',
    customText: subtitleText || 'Welcome to the server!',

    avatarPosition: 'left',
    avatarSize: 65,
    avatarBorderWidth: 4,
    avatarBorderColor: '',
    avatarShadow: true,

    usernameFontSize: 32,
    usernameFontWeight: 'bold',
    usernameColor: '',
    usernameGlow: false,
    subtitleFont: 'sans-serif',
    subtitleSize: 18,
    subtitleColor: '',

    badgeStyle: 'pill',
    badgeShape: 'rounded',
    badgeColor: '',

    borderRadius: 16,
    padding: 20,
    cardShadow: true,
    transparency: 0.45,

    primaryColor: '',
    secondaryColor: '',
    ...initialConfig
  });

  // Live Preview State
  const [previewImage, setPreviewImage] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (initialConfig && Object.keys(initialConfig).length > 0) {
      setConfig((prev) => ({ ...prev, ...initialConfig }));
    }
  }, [initialConfig]);

  const updateOption = (key, val) => {
    setConfig((prev) => {
      const next = { ...prev, [key]: val };
      if (onConfigChange) onConfigChange(next);
      return next;
    });
  };

  // Sync subtitle text if passed from parent form
  useEffect(() => {
    if (subtitleText !== undefined && subtitleText !== config.customText) {
      updateOption('customText', subtitleText);
    }
  }, [subtitleText]);

  // Debounced API Live PNG Preview
  useEffect(() => {
    if (!selectedGuild) return;

    setPreviewLoading(true);
    const timer = setTimeout(async () => {
      try {
        const payload = {
          guildId: selectedGuild.id,
          cardType,
          username: 'SampleUser#1234',
          avatar: 'https://cdn.discordapp.com/embed/avatars/0.png',
          memberCount: selectedGuild.memberCount || 100,
          serverName: selectedGuild.name || 'Sample Server',
          ...config,
          subtitle: config.customText
        };

        const res = await api.post('/cards/preview', payload);
        if (res.data.success && res.data.image) {
          setPreviewImage(res.data.image);
        }
      } catch (err) {
        console.error('[CardDesigner] Preview rendering failed:', err);
      } finally {
        setPreviewLoading(false);
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [selectedGuild, cardType, config]);

  // Theme Helpers
  const selectTheme = (tId) => {
    const found = THEMES.find((t) => t.id === tId);
    updateOption('theme', tId);
    if (found) {
      updateOption('primaryColor', found.primary);
      updateOption('secondaryColor', found.secondary);
      updateOption('avatarBorderColor', found.primary);
      updateOption('badgeColor', found.primary);
    }
  };

  const toggleFavorite = (tId, e) => {
    e.stopPropagation();
    setFavorites((prev) =>
      prev.includes(tId) ? prev.filter((id) => id !== tId) : [...prev, tId]
    );
  };

  const resetTheme = () => {
    const currentTheme = THEMES.find((t) => t.id === config.theme) || THEMES[0];
    setConfig({
      theme: currentTheme.id,
      bgType: 'theme',
      bgValue: 'discord',
      bgBlur: 0,
      overlayOpacity: 0.45,
      mode: 'dark',
      customText: subtitleText || (cardType === 'GOODBYE' ? 'Hope to see you again!' : 'Welcome to the server!'),

      avatarPosition: 'left',
      avatarSize: 65,
      avatarBorderWidth: 4,
      avatarBorderColor: currentTheme.primary,
      avatarShadow: true,

      usernameFontSize: 32,
      usernameFontWeight: 'bold',
      usernameColor: '#FFFFFF',
      usernameGlow: false,
      subtitleFont: 'sans-serif',
      subtitleSize: 18,
      subtitleColor: '#B9BBBE',

      badgeStyle: 'pill',
      badgeShape: 'rounded',
      badgeColor: currentTheme.primary,

      borderRadius: 16,
      padding: 20,
      cardShadow: true,
      transparency: 0.45,

      primaryColor: currentTheme.primary,
      secondaryColor: currentTheme.secondary
    });
  };

  const exportConfigJson = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(config, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `${cardType.toLowerCase()}_card_theme_${config.theme}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportJson = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (parsed && typeof parsed === 'object') {
          setConfig((prev) => ({ ...prev, ...parsed }));
        }
      } catch (err) {
        alert('Invalid JSON theme file format.');
      }
    };
    reader.readAsText(file);
  };

  const filteredThemes = THEMES.filter((t) =>
    t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    t.desc.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
      {/* Left Column: Complete Card Customizer */}
      <div className="lg:col-span-7 space-y-6">
        <div className="glass-panel p-6 rounded-2xl space-y-5">
          {/* Header Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h3 className="font-bold text-white text-base font-['Outfit'] flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-400" />
                {cardType === 'GOODBYE' ? 'Goodbye Card Designer' : 'Welcome Card Designer'}
              </h3>
              <p className="text-xs text-slate-400">Full Canva-style visual card customizer</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetTheme}
                title="Reset Theme"
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs flex items-center gap-1.5 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>

              <button
                type="button"
                onClick={exportConfigJson}
                title="Export Theme JSON"
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs flex items-center gap-1.5 transition-all"
              >
                <Download className="w-3.5 h-3.5" /> Export
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Import Theme JSON"
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs flex items-center gap-1.5 transition-all"
              >
                <Upload className="w-3.5 h-3.5" /> Import
              </button>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleImportJson}
                accept=".json"
                className="hidden"
              />
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none border-b border-slate-800/60">
            {[
              { id: 'themes', label: 'Themes', icon: Palette },
              { id: 'background', label: 'Background', icon: ImageIcon },
              { id: 'avatar', label: 'Avatar', icon: User },
              { id: 'typography', label: 'Text', icon: Type },
              { id: 'badge', label: 'Badge', icon: Award },
              { id: 'surface', label: 'Surface', icon: Layout },
              { id: 'accents', label: 'Accents', icon: Sliders }
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-indigo-600/90 text-white shadow-md shadow-indigo-600/20'
                      : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: Theme Gallery */}
          {activeTab === 'themes' && (
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between gap-4">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search 15 theme presets..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 bg-slate-800/80 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div className="text-[11px] text-slate-400 whitespace-nowrap">
                  15 Themes Available
                </div>
              </div>

              {/* Theme Cards Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-1">
                {filteredThemes.map((t) => {
                  const isSelected = config.theme === t.id;
                  const isFav = favorites.includes(t.id);
                  return (
                    <div
                      key={t.id}
                      onClick={() => selectTheme(t.id)}
                      className={`relative p-3 rounded-xl border cursor-pointer transition-all ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-950/30 shadow-lg shadow-indigo-500/10'
                          : 'border-slate-800 bg-slate-800/40 hover:border-slate-700 hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="font-bold text-xs text-white">{t.name}</span>
                        <button
                          type="button"
                          onClick={(e) => toggleFavorite(t.id, e)}
                          className="text-slate-500 hover:text-amber-400 transition-colors"
                        >
                          <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`} />
                        </button>
                      </div>

                      {/* Visual Swatch Preview */}
                      <div className="h-10 rounded-lg p-1.5 flex items-center justify-between relative overflow-hidden" style={{ backgroundColor: t.bg }}>
                        <div className="w-5 h-5 rounded-full border-2" style={{ borderColor: t.primary, backgroundColor: 'rgba(255,255,255,0.2)' }} />
                        <div className="flex gap-1">
                          <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.primary }} />
                          <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.secondary }} />
                        </div>
                      </div>

                      <p className="text-[10px] text-slate-400 mt-1.5 truncate">{t.desc}</p>

                      {isSelected && (
                        <div className="absolute top-2 right-2 w-4 h-4 rounded-full bg-indigo-500 flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: Background Controls */}
          {activeTab === 'background' && (
            <div className="space-y-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Background Mode</label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: 'theme', label: 'Theme Preset' },
                    { id: 'color', label: 'Solid Color' },
                    { id: 'gradient', label: 'Gradient' },
                    { id: 'upload', label: 'Custom Image' }
                  ].map((bgOption) => (
                    <button
                      key={bgOption.id}
                      type="button"
                      onClick={() => updateOption('bgType', bgOption.id)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all ${
                        config.bgType === bgOption.id
                          ? 'border-indigo-500 bg-indigo-600/20 text-white'
                          : 'border-slate-800 bg-slate-800/40 text-slate-400 hover:text-white'
                      }`}
                    >
                      {bgOption.label}
                    </button>
                  ))}
                </div>
              </div>

              {config.bgType === 'color' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Color Hex</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.bgValue.startsWith('#') ? config.bgValue : '#2F3136'}
                      onChange={(e) => updateOption('bgValue', e.target.value)}
                      className="w-9 h-9 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={config.bgValue}
                      onChange={(e) => updateOption('bgValue', e.target.value)}
                      className="flex-1 px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                      placeholder="#2F3136"
                    />
                  </div>
                </div>
              )}

              {config.bgType === 'gradient' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Linear Gradient Stops (Color1,Color2)</label>
                  <input
                    type="text"
                    value={config.bgValue}
                    onChange={(e) => updateOption('bgValue', e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                    placeholder="#1E1B4B,#EC4899"
                  />
                </div>
              )}

              {(config.bgType === 'upload' || config.bgType === 'banner') && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Image URL</label>
                  <input
                    type="text"
                    value={config.bgValue}
                    onChange={(e) => updateOption('bgValue', e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                    placeholder="https://example.com/banner.png"
                  />
                </div>
              )}

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Glass Overlay Tint Opacity</span>
                  <span>{Math.round(config.overlayOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={config.overlayOpacity}
                  onChange={(e) => updateOption('overlayOpacity', parseFloat(e.target.value))}
                  className="w-full accent-indigo-500"
                />
              </div>
            </div>
          )}

          {/* TAB 3: Avatar Controls */}
          {activeTab === 'avatar' && (
            <div className="space-y-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Avatar Alignment</label>
                <div className="grid grid-cols-3 gap-2">
                  {['left', 'center', 'right'].map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => updateOption('avatarPosition', pos)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize border transition-all ${
                        config.avatarPosition === pos
                          ? 'border-indigo-500 bg-indigo-600/20 text-white'
                          : 'border-slate-800 bg-slate-800/40 text-slate-400 hover:text-white'
                      }`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Avatar Radius Size</span>
                    <span>{config.avatarSize}px</span>
                  </div>
                  <input
                    type="range"
                    min="45"
                    max="85"
                    value={config.avatarSize}
                    onChange={(e) => updateOption('avatarSize', parseInt(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Border Ring Width</span>
                    <span>{config.avatarBorderWidth}px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="10"
                    value={config.avatarBorderWidth}
                    onChange={(e) => updateOption('avatarBorderWidth', parseInt(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Border Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.avatarBorderColor || config.primaryColor || '#5865F2'}
                      onChange={(e) => updateOption('avatarBorderColor', e.target.value)}
                      className="w-8 h-8 rounded border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={config.avatarBorderColor || ''}
                      onChange={(e) => updateOption('avatarBorderColor', e.target.value)}
                      placeholder="Theme Accent"
                      className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>

                <div className="pt-4">
                  <label className="inline-flex items-center cursor-pointer gap-2">
                    <input
                      type="checkbox"
                      checked={config.avatarShadow}
                      onChange={(e) => updateOption('avatarShadow', e.target.checked)}
                      className="rounded bg-slate-800 border-slate-700 text-indigo-600 focus:ring-0"
                    />
                    <span className="text-xs text-slate-300 font-semibold">Enable Outer Glow</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Typography */}
          {activeTab === 'typography' && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Username Font Size</span>
                    <span>{config.usernameFontSize}px</span>
                  </div>
                  <input
                    type="range"
                    min="22"
                    max="44"
                    value={config.usernameFontSize}
                    onChange={(e) => updateOption('usernameFontSize', parseInt(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Username Weight</label>
                  <select
                    value={config.usernameFontWeight}
                    onChange={(e) => updateOption('usernameFontWeight', e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                  >
                    <option value="normal">Normal</option>
                    <option value="bold">Bold</option>
                    <option value="900">Heavy (900)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Custom Subtitle Text</label>
                <input
                  type="text"
                  value={config.customText}
                  onChange={(e) => {
                    updateOption('customText', e.target.value);
                    if (onSubtitleChange) onSubtitleChange(e.target.value);
                  }}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Subtitle Font</label>
                  <select
                    value={config.subtitleFont}
                    onChange={(e) => updateOption('subtitleFont', e.target.value)}
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                  >
                    <option value="sans-serif">Sans-Serif</option>
                    <option value="serif">Serif</option>
                    <option value="monospace">Monospace</option>
                    <option value="Outfit">Outfit</option>
                    <option value="Arial">Arial</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Subtitle Size</span>
                    <span>{config.subtitleSize}px</span>
                  </div>
                  <input
                    type="range"
                    min="12"
                    max="24"
                    value={config.subtitleSize}
                    onChange={(e) => updateOption('subtitleSize', parseInt(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: Member Badge */}
          {activeTab === 'badge' && (
            <div className="space-y-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">Badge Style</label>
                <div className="grid grid-cols-3 gap-2">
                  {['pill', 'badge', 'none'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateOption('badgeStyle', st)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize border transition-all ${
                        config.badgeStyle === st
                          ? 'border-indigo-500 bg-indigo-600/20 text-white'
                          : 'border-slate-800 bg-slate-800/40 text-slate-400 hover:text-white'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {config.badgeStyle !== 'none' && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">Badge Shape</label>
                    <select
                      value={config.badgeShape}
                      onChange={(e) => updateOption('badgeShape', e.target.value)}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                    >
                      <option value="pill">Pill Rounded</option>
                      <option value="rounded">Soft Rounded</option>
                      <option value="square">Square</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">Badge Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.badgeColor || config.primaryColor || '#5865F2'}
                        onChange={(e) => updateOption('badgeColor', e.target.value)}
                        className="w-8 h-8 rounded border-0 cursor-pointer bg-transparent"
                      />
                      <input
                        type="text"
                        value={config.badgeColor || ''}
                        onChange={(e) => updateOption('badgeColor', e.target.value)}
                        placeholder="Theme Primary"
                        className="w-full px-2.5 py-1.5 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: Surface & Container */}
          {activeTab === 'surface' && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Card Border Radius</span>
                    <span>{config.borderRadius}px</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="32"
                    value={config.borderRadius}
                    onChange={(e) => updateOption('borderRadius', parseInt(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Inner Padding</span>
                    <span>{config.padding}px</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="35"
                    value={config.padding}
                    onChange={(e) => updateOption('padding', parseInt(e.target.value))}
                    className="w-full accent-indigo-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: Accent Colors */}
          {activeTab === 'accents' && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Primary Accent Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.primaryColor || '#5865F2'}
                      onChange={(e) => updateOption('primaryColor', e.target.value)}
                      className="w-9 h-9 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={config.primaryColor || ''}
                      onChange={(e) => updateOption('primaryColor', e.target.value)}
                      placeholder="#5865F2"
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Secondary Accent Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={config.secondaryColor || '#EC4899'}
                      onChange={(e) => updateOption('secondaryColor', e.target.value)}
                      className="w-9 h-9 rounded-lg border-0 cursor-pointer bg-transparent"
                    />
                    <input
                      type="text"
                      value={config.secondaryColor || ''}
                      onChange={(e) => updateOption('secondaryColor', e.target.value)}
                      placeholder="#EC4899"
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-lg text-xs text-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Live WYSIWYG PNG Card Preview */}
      <div className="lg:col-span-5 space-y-6">
        <div className="glass-panel p-6 rounded-2xl sticky top-24 space-y-4">
          <h3 className="font-bold text-white text-sm flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 text-emerald-400 ${previewLoading ? 'animate-spin' : ''}`} />
            True WYSIWYG Discord Card Preview
          </h3>

          <div className="p-4 rounded-xl bg-[#313338] border border-slate-800 text-slate-200 text-xs space-y-3 font-sans">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-indigo-600 flex items-center justify-center font-bold text-xs text-white">
                VB
              </div>
              <div>
                <span className="font-bold text-white text-xs mr-2">Vishwa Bot</span>
                <span className="bg-indigo-500 text-white text-[9px] px-1.5 py-0.2 rounded font-semibold">BOT</span>
              </div>
            </div>

            <p className="text-slate-300 text-xs leading-relaxed font-sans">
              Sample message simulation: Welcome <span className="text-indigo-400 font-semibold">@SampleUser</span> to <strong>{selectedGuild?.name || 'Server'}</strong>!
            </p>

            <div className="mt-3 relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 min-h-[180px] flex items-center justify-center">
              {previewLoading && (
                <div className="absolute inset-0 bg-slate-950/65 backdrop-blur-[1px] flex items-center justify-center z-10">
                  <span className="text-[11px] font-semibold text-indigo-300 bg-slate-900/90 px-3.5 py-1.5 rounded-full border border-indigo-500/30 shadow-lg flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-indigo-400 animate-ping" />
                    Rendering Canvas PNG...
                  </span>
                </div>
              )}

              {previewImage ? (
                <img
                  src={previewImage}
                  alt="Live PNG Card Preview"
                  className="w-full h-auto rounded-xl object-contain block shadow-lg"
                />
              ) : (
                <div className="p-6 text-center text-xs text-slate-500 animate-pulse">
                  Rendering true PNG preview...
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
