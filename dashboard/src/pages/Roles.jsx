import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import { UserCheck, RefreshCw, Save, AlertCircle, Plus, Trash2, Award, Users } from 'lucide-react';

export default function Roles() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [discordRoles, setDiscordRoles] = useState([]);
  const [autoRole, setAutoRole] = useState('');
  const [savingAutoRole, setSavingAutoRole] = useState(false);
  const [levelRewards, setLevelRewards] = useState([]);
  const [newLevel, setNewLevel] = useState('');
  const [newRoleId, setNewRoleId] = useState('');

  const roleName = (id) => {
    const r = discordRoles.find((x) => x.id === id);
    return r ? r.name : id;
  };
  const roleColor = (id) => {
    const r = discordRoles.find((x) => x.id === id);
    return r && r.color && r.color !== '#000000' ? r.color : '#6366f1';
  };

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [rolesRes, mgmtRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/roles`),
        api.get(`/guilds/${selectedGuild.id}/management/roles`)
      ]);
      if (rolesRes.status === 'fulfilled' && rolesRes.value.data.success) {
        setDiscordRoles(rolesRes.value.data.roles || []);
      }
      if (mgmtRes.status === 'fulfilled' && mgmtRes.value.data.success) {
        setAutoRole(mgmtRes.value.data.autoRole || '');
        setLevelRewards(mgmtRes.value.data.levelRewards || []);
      } else if (mgmtRes.status === 'rejected') {
        throw mgmtRes.reason;
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load roles data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild]);

  const saveAutoRole = async () => {
    try {
      setSavingAutoRole(true);
      const res = await api.post(`/guilds/${selectedGuild.id}/management/roles/auto-role`, { roleId: autoRole || null });
      if (res.data.success) {
        setAutoRole(res.data.autoRole || '');
        addToast('✔ Auto-role saved — new members will get this role on join', 'success');
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to save auto-role', 'error');
    } finally {
      setSavingAutoRole(false);
    }
  };

  const addLevelReward = async () => {
    const lvl = parseInt(newLevel, 10);
    if (!Number.isFinite(lvl) || lvl < 1 || lvl > 200) {
      addToast('Level must be between 1 and 200', 'error');
      return;
    }
    if (!newRoleId) {
      addToast('Pick a role to grant', 'error');
      return;
    }
    try {
      const res = await api.post(`/guilds/${selectedGuild.id}/management/roles/level-rewards`, { level: lvl, roleId: newRoleId });
      if (res.data.success) {
        addToast(`✔ Level ${lvl} now grants ${roleName(newRoleId)}`, 'success');
        setNewLevel('');
        setNewRoleId('');
        fetchData();
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to add level reward', 'error');
    }
  };

  const removeLevelReward = async (level) => {
    if (!window.confirm(`Remove the role reward for level ${level}?`)) return;
    try {
      const res = await api.delete(`/guilds/${selectedGuild.id}/management/roles/level-rewards/${level}`);
      if (res.data.success) {
        addToast(`✔ Level ${level} reward removed`, 'success');
        fetchData();
      }
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to remove level reward', 'error');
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
            <UserCheck className="w-6 h-6 text-indigo-400" /> Roles System
          </h1>
          <p className="text-xs text-slate-400 mt-1">Auto-role for new members, XP level rewards, and the live role list from Discord</p>
        </div>
        <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* Auto-role */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider">Auto-Role on Join</h2>
        <p className="text-xs text-slate-400">Every new member automatically receives this role when they join (same setting as /setup-autorole).</p>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={autoRole}
            onChange={(e) => setAutoRole(e.target.value)}
            className="flex-1 min-w-[220px] px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
          >
            <option value="">No auto-role</option>
            {discordRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button
            onClick={saveAutoRole}
            disabled={savingAutoRole}
            className="flex items-center gap-2 px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-semibold rounded-xl text-xs shadow-lg shadow-indigo-600/25 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {savingAutoRole ? 'Saving…' : 'Save Auto-Role'}
          </button>
        </div>
        {autoRole && (
          <p className="text-xs text-slate-400">
            Currently: <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold" style={{ backgroundColor: `${roleColor(autoRole)}20`, color: roleColor(autoRole) }}>
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: roleColor(autoRole) }}></span>{roleName(autoRole)}
            </span>
          </p>
        )}
      </div>

      {/* Level role rewards */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <Award className="w-4 h-4 text-amber-400" /> XP Level Role Rewards ({levelRewards.length})
        </h2>
        <p className="text-xs text-slate-400">Roles granted automatically when a member reaches an XP level. One role per level.</p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="number"
            min={1}
            max={200}
            value={newLevel}
            onChange={(e) => setNewLevel(e.target.value)}
            placeholder="Level (e.g. 10)"
            className="w-36 px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
          />
          <select
            value={newRoleId}
            onChange={(e) => setNewRoleId(e.target.value)}
            className="flex-1 min-w-[220px] px-4 py-2.5 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"
          >
            <option value="">Select role to grant…</option>
            {discordRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button
            onClick={addLevelReward}
            className="flex items-center gap-2 px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs shadow-lg shadow-amber-500/20 transition-all"
          >
            <Plus className="w-4 h-4" /> Add Reward
          </button>
        </div>
        {levelRewards.length === 0 ? (
          <p className="text-xs text-slate-500 italic">No level role rewards configured yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {levelRewards.map((r) => (
              <div key={r.level} className="p-4 rounded-xl bg-slate-800/50 border border-slate-700/40 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400 font-extrabold text-sm">
                  {r.level}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{roleName(r.roleId)}</div>
                  <div className="text-[10px] text-slate-500 font-mono truncate">{r.roleId}</div>
                </div>
                <button
                  onClick={() => removeLevelReward(r.level)}
                  className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-lg transition-all border border-rose-500/20"
                  title="Remove reward"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live role directory */}
      <div className="glass-panel p-6 rounded-2xl space-y-4">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
          <Users className="w-4 h-4 text-violet-400" /> Server Roles ({discordRoles.length})
        </h2>
        <p className="text-xs text-slate-400">Live from Discord. Roles are created / edited in Discord itself — this list is for picking auto-role and reward roles above.</p>
        {discordRoles.length === 0 ? (
          <p className="text-xs text-slate-500 italic">No roles found (bot may be offline or not in this server).</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {discordRoles.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border"
                style={{ backgroundColor: `${r.color && r.color !== '#000000' ? r.color : '#6366f1'}15`, color: r.color && r.color !== '#000000' ? r.color : '#a5b4fc', borderColor: `${r.color && r.color !== '#000000' ? r.color : '#6366f1'}30` }}
                title={r.id}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: r.color && r.color !== '#000000' ? r.color : '#6366f1' }}></span>
                {r.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
