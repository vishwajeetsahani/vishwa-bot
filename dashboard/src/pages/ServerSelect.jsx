import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { Server, Users, Shield, ArrowRight, RefreshCw, Check } from 'lucide-react';

export default function ServerSelect({ onGuildSelected }) {
  const [guilds, setGuilds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const { selectedGuild, selectGuild } = useGuild();

  const fetchGuilds = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get('/guilds');
      if (res.data.success) {
        setGuilds(res.data.guilds || []);
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch Discord servers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGuilds();
  }, []);

  const handleSelect = (guild) => {
    selectGuild(guild);
    if (onGuildSelected) onGuildSelected(guild);
  };

  if (loading) {
    return (
      <div className="p-8 max-w-6xl mx-auto space-y-6">
        <div className="h-8 w-64 bg-slate-800 rounded-lg animate-pulse"></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="h-48 bg-slate-800/60 rounded-2xl animate-pulse"></div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit']">Server Selection</h1>
          <p className="text-xs text-slate-400 mt-1">
            Choose a Discord server where Vishwa Bot is installed to manage its features
          </p>
        </div>
        <button
          onClick={fetchGuilds}
          className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh List
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">
          {error}
        </div>
      )}

      {guilds.length === 0 ? (
        <div className="glass-panel p-12 rounded-2xl text-center space-y-3">
          <Server className="w-12 h-12 text-slate-500 mx-auto" />
          <h3 className="text-base font-bold text-white">No Servers Found</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            The bot is not currently present in any Discord servers or is still initializing. Ensure the bot is invited to a server.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {guilds.map((guild) => {
            const isCurrent = selectedGuild?.id === guild.id;
            return (
              <div
                key={guild.id}
                className={`glass-panel glass-panel-hover p-6 rounded-2xl flex flex-col justify-between space-y-5 transition-all duration-200 ${
                  isCurrent ? 'border-indigo-500/80 bg-indigo-950/20 shadow-lg shadow-indigo-500/10' : ''
                }`}
              >
                <div className="flex items-start gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-slate-800 overflow-hidden flex items-center justify-center font-bold text-lg text-indigo-400 shrink-0 shadow-md">
                    {guild.icon ? (
                      <img src={guild.icon} alt={guild.name} className="w-full h-full object-cover" />
                    ) : (
                      guild.name.charAt(0)
                    )}
                  </div>
                  <div className="overflow-hidden">
                    <h3 className="font-bold text-white text-base truncate">{guild.name}</h3>
                    <p className="text-xs text-slate-400 truncate mt-0.5">Owner: {guild.ownerTag}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-300 font-medium">
                        <Users className="w-3.5 h-3.5 text-indigo-400" /> {guild.memberCount} members
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                        {guild.botStatus}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => handleSelect(guild)}
                  className={`w-full py-2.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all duration-200 ${
                    isCurrent
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20'
                      : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/20'
                  }`}
                >
                  {isCurrent ? (
                    <>
                      <Check className="w-4 h-4" /> Currently Active
                    </>
                  ) : (
                    <>
                      Manage Server <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
