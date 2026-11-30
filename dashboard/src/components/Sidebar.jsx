import React from 'react';
import {
  LayoutDashboard,
  Sparkles,
  LogOut,
  Coins,
  Zap,
  Bell,
  Shield,
  ShieldAlert,
  Users,
  Palette,
  BarChart3,
  FileText,
  Database,
  Settings,
  Server,
  UserCheck,
  Terminal,
  Inbox,
  Sliders,
  ShoppingCart,
  Landmark
} from 'lucide-react';

const menuItems = [
  { id: 'overview', label: 'Dashboard / Overview', icon: LayoutDashboard, category: 'General' },
  { id: 'servers', label: 'Server Selection', icon: Server, category: 'General' },
  { id: 'welcome', label: 'Welcome System', icon: Sparkles, category: 'Engagement' },
  { id: 'goodbye', label: 'Goodbye System', icon: LogOut, category: 'Engagement' },
  { id: 'stats-channels', label: 'Statistics Channels ⭐', icon: BarChart3, category: 'Engagement' },
  { id: 'analytics-reports', label: 'Analytics Channel ⭐', icon: BarChart3, category: 'Engagement' },
  { id: 'economy', label: 'Economy', icon: Coins, category: 'Features' },
  { id: 'xp', label: 'XP & Levels', icon: Zap, category: 'Features' },
  { id: 'quests', label: 'Quests System ⭐', icon: Sparkles, category: 'Features' },
  { id: 'notifications', label: 'Notifications', icon: Bell, category: 'Features' },
  { id: 'moderation', label: 'Moderation', icon: Shield, category: 'Management' },
  { id: 'automod', label: 'AutoMod', icon: ShieldAlert, category: 'Management' },
  { id: 'roles', label: 'Roles System', icon: UserCheck, category: 'Management' },
  { id: 'community', label: 'Community', icon: Users, category: 'Management' },
  { id: 'social-reviews', label: 'Social Reviews 📥', icon: Inbox, category: 'Management' },
  { id: 'quest-panel-manager', label: 'Quest Panel Manager ⚙️', icon: Sparkles, category: 'Management' },
  { id: 'economy-panel-manager', label: 'Economy Panel Manager ⚙️', icon: Landmark, category: 'Management' },
  { id: 'shop-panel-manager', label: 'Shop Panel Manager ⚙️', icon: ShoppingCart, category: 'Management' },
  { id: 'interaction-settings', label: 'Interaction Settings ⚙️', icon: Sliders, category: 'Management' },
  { id: 'themes', label: 'Themes & Cards', icon: Palette, category: 'Customization' },
  { id: 'analytics', label: 'Analytics', icon: BarChart3, category: 'Insights' },
  { id: 'logs', label: 'Bot Logs', icon: FileText, category: 'Insights' },
  { id: 'database', label: 'Database', icon: Database, category: 'System' },
  { id: 'developer', label: 'Developer Diagnostics', icon: Terminal, category: 'System' },
  { id: 'settings', label: 'Settings', icon: Settings, category: 'System' },
];

export default function Sidebar({ activeTab, setActiveTab, selectedGuild }) {
  const groupedMenu = menuItems.reduce((acc, item) => {
    if (!acc[item.category]) acc[item.category] = [];
    acc[item.category].push(item);
    return acc;
  }, {});

  return (
    <aside className="w-64 bg-slate-900/95 border-r border-slate-800/80 flex flex-col h-screen sticky top-0 z-30 select-none">
      {/* Bot Branding Header */}
      <div className="p-4 border-b border-slate-800/80 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center font-bold text-white shadow-lg shadow-indigo-500/25 text-lg">
          V
        </div>
        <div>
          <h1 className="font-bold text-white tracking-wide text-base font-['Outfit']">Vishwa Bot</h1>
          <p className="text-xs text-indigo-400 font-medium">Dashboard Control</p>
        </div>
      </div>

      {/* Selected Guild Banner if available */}
      {selectedGuild && (
        <div className="mx-3 mt-3 p-2.5 rounded-lg bg-slate-800/60 border border-slate-700/50 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-slate-700 overflow-hidden flex items-center justify-center font-bold text-xs text-indigo-300">
            {selectedGuild.icon ? (
              <img src={selectedGuild.icon} alt={selectedGuild.name} className="w-full h-full object-cover" />
            ) : (
              selectedGuild.name?.charAt(0) || 'S'
            )}
          </div>
          <div className="overflow-hidden">
            <div className="text-xs font-semibold text-white truncate">{selectedGuild.name}</div>
            <div className="text-[10px] text-slate-400">{selectedGuild.memberCount || 0} members</div>
          </div>
        </div>
      )}

      {/* Navigation List */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {Object.entries(groupedMenu).map(([category, items]) => (
          <div key={category}>
            <div className="px-3 mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {category}
            </div>
            <div className="space-y-0.5">
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-all duration-150 ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20 font-semibold'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Footer System Status */}
      <div className="p-3 border-t border-slate-800/80 bg-slate-950/40 text-center">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
          Local Dashboard v1.0
        </span>
      </div>
    </aside>
  );
}
