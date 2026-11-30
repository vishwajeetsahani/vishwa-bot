import React from 'react';
import { useAuth } from '../context/AuthContext';
import { LogOut, User, ShieldCheck, Server } from 'lucide-react';

export default function Header({ selectedGuild, onSelectServerClick }) {
  const { user, logout } = useAuth();

  return (
    <header className="h-16 bg-slate-900/80 backdrop-blur-md border-b border-slate-800/80 px-6 flex items-center justify-between sticky top-0 z-20">
      <div className="flex items-center gap-3">
        {selectedGuild ? (
          <div className="flex items-center gap-2 text-slate-300 font-medium text-sm">
            <Server className="w-4 h-4 text-indigo-400" />
            <span className="text-white font-semibold">{selectedGuild.name}</span>
            <button
              onClick={onSelectServerClick}
              className="ml-2 text-xs text-indigo-400 hover:text-indigo-300 underline font-normal"
            >
              Switch Server
            </button>
          </div>
        ) : (
          <div className="text-slate-400 text-sm font-medium">
            System Administration
          </div>
        )}
      </div>

      <div className="flex items-center gap-4">
        {/* User Badge */}
        <div className="flex items-center gap-2.5 bg-slate-800/80 border border-slate-700/60 px-3 py-1.5 rounded-lg">
          <div className="w-6 h-6 rounded-full bg-indigo-600/30 text-indigo-400 flex items-center justify-center font-bold text-xs">
            <User className="w-3.5 h-3.5" />
          </div>
          <div className="text-left">
            <div className="text-xs font-semibold text-white flex items-center gap-1">
              {user?.username || 'admin'}
              <ShieldCheck className="w-3 h-3 text-emerald-400" />
            </div>
            <div className="text-[10px] text-slate-400 capitalize">{user?.role || 'Administrator'}</div>
          </div>
        </div>

        {/* Logout Button */}
        <button
          onClick={logout}
          className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors"
          title="Sign out"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
