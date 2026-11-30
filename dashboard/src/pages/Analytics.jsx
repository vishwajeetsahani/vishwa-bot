import React, { useEffect, useState } from 'react';
import api from '../api/client';
import { useGuild } from '../context/GuildContext';
import { BarChart3, RefreshCw, AlertCircle, Coins, Zap, MessageSquare, ShieldAlert, Trophy, Hash } from 'lucide-react';

function BarChart({ title, icon: Icon, color, data, valueKey, formatValue }) {
  const max = Math.max(1, ...data.map((d) => d[valueKey] || 0));
  return (
    <div className="glass-panel p-6 rounded-2xl space-y-4">
      <h3 className="text-sm font-bold text-white flex items-center gap-2">
        <Icon className="w-4 h-4" style={{ color }} /> {title}
      </h3>
      {data.every((d) => !(d[valueKey] || 0)) ? (
        <p className="text-xs text-slate-500 italic">No {title.toLowerCase()} recorded in this period yet.</p>
      ) : (
        <div className="flex items-end gap-1.5 h-36">
          {data.map((d) => {
            const v = d[valueKey] || 0;
            const h = Math.max(v > 0 ? 4 : 1, Math.round((v / max) * 100));
            return (
              <div key={d.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end group relative" title={`${d.date}: ${formatValue ? formatValue(v) : v}`}>
                <span className="text-[9px] text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity absolute -top-1">{formatValue ? formatValue(v) : v}</span>
                <div className="w-full rounded-t-md transition-all" style={{ height: `${h}%`, backgroundColor: color, opacity: v > 0 ? 0.9 : 0.15, minHeight: '3px' }}></div>
                <span className="text-[9px] text-slate-500">{d.date.slice(5)}</span>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex justify-between text-[10px] text-slate-500">
        <span>{data[0]?.date}</span>
        <span>{data[data.length - 1]?.date}</span>
      </div>
    </div>
  );
}

export default function Analytics() {
  const { selectedGuild } = useGuild();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [days, setDays] = useState(14);
  const [series, setSeries] = useState([]);
  const [totals, setTotals] = useState(null);
  const [xpAnalytics, setXpAnalytics] = useState(null);
  const [economyOverview, setEconomyOverview] = useState(null);
  const [botStats, setBotStats] = useState(null);

  const fetchData = async () => {
    if (!selectedGuild) return;
    try {
      setLoading(true);
      setError(null);
      const [seriesRes, xpRes, ecoRes, statsRes] = await Promise.allSettled([
        api.get(`/guilds/${selectedGuild.id}/management/analytics?days=${days}`),
        api.get(`/guilds/${selectedGuild.id}/xp/analytics`),
        api.get(`/guilds/${selectedGuild.id}/economy/overview`),
        api.get('/stats')
      ]);
      if (seriesRes.status === 'fulfilled' && seriesRes.value.data.success) {
        setSeries(seriesRes.value.data.series || []);
        setTotals(seriesRes.value.data.totals || null);
      } else if (seriesRes.status === 'rejected') {
        throw seriesRes.reason;
      }
      if (xpRes.status === 'fulfilled' && xpRes.value.data.success) setXpAnalytics(xpRes.value.data.analytics || null);
      if (ecoRes.status === 'fulfilled' && ecoRes.value.data.success) setEconomyOverview(ecoRes.value.data.overview || null);
      if (statsRes.status === 'fulfilled' && statsRes.value.data.success) setBotStats(statsRes.value.data.stats || null);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, [selectedGuild, days]);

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
        <div className="grid grid-cols-4 gap-4">{[1, 2, 3, 4].map((i) => <div key={i} className="h-28 bg-slate-800/60 rounded-2xl animate-pulse"></div>)}</div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <BarChart3 className="w-6 h-6 text-indigo-400" /> Analytics
          </h1>
          <p className="text-xs text-slate-400 mt-1">Real activity from this server — XP, coins, messages and spam blocks, straight from the bot database</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(parseInt(e.target.value, 10))}
            className="px-3 py-2 bg-slate-800 border border-slate-700/80 rounded-xl text-xs text-white focus:outline-none focus:border-indigo-500"
          >
            <option value={7}>Last 7 days</option>
            <option value={14}>Last 14 days</option>
            <option value={30}>Last 30 days</option>
          </select>
          <button onClick={fetchData} className="flex items-center gap-2 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300 rounded-xl transition-colors border border-slate-700/60">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">{error}</div>
      )}

      {/* KPI cards — period totals from the daily series */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
        {[
          { label: 'XP Given', value: totals?.xpGiven ?? 0, icon: Zap, color: 'text-violet-400 bg-violet-500/10' },
          { label: 'Coins Given', value: totals?.coinsGiven ?? 0, icon: Coins, color: 'text-amber-400 bg-amber-500/10' },
          { label: 'Messages Rewarded', value: totals?.messagesRewarded ?? 0, icon: MessageSquare, color: 'text-emerald-400 bg-emerald-500/10' },
          { label: 'Messages Ignored', value: totals?.messagesIgnored ?? 0, icon: Hash, color: 'text-slate-400 bg-slate-500/10' },
          { label: 'Spam Blocked', value: totals?.spamBlocked ?? 0, icon: ShieldAlert, color: 'text-rose-400 bg-rose-500/10' }
        ].map((c) => {
          const Icon = c.icon;
          return (
            <div key={c.label} className="glass-panel p-5 rounded-2xl">
              <div className="flex items-center justify-between text-slate-400 mb-3">
                <span className="text-xs font-bold uppercase tracking-wider">{c.label}</span>
                <div className={`p-2 rounded-xl ${c.color}`}><Icon className="w-4 h-4" /></div>
              </div>
              <div className="text-2xl font-extrabold text-white">{(c.value || 0).toLocaleString()}</div>
              <div className="text-[11px] text-slate-500 mt-1">Last {days} days</div>
            </div>
          );
        })}
      </div>

      {/* Daily charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <BarChart title={`XP Given Per Day (${days}d)`} icon={Zap} color="#8b5cf6" data={series} valueKey="xpGiven" formatValue={(v) => v.toLocaleString()} />
        <BarChart title={`Coins Given Per Day (${days}d)`} icon={Coins} color="#f59e0b" data={series} valueKey="coinsGiven" formatValue={(v) => v.toLocaleString()} />
        <BarChart title={`Messages Rewarded Per Day (${days}d)`} icon={MessageSquare} color="#10b981" data={series} valueKey="messagesRewarded" formatValue={(v) => v.toLocaleString()} />
        <BarChart title={`Spam Blocked Per Day (${days}d)`} icon={ShieldAlert} color="#f43f5e" data={series} valueKey="spamBlocked" formatValue={(v) => v.toLocaleString()} />
      </div>

      {/* Tables: top users + top channels + economy totals */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="glass-panel p-6 rounded-2xl space-y-4 lg:col-span-1">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" /> Top XP Earners
          </h2>
          {!xpAnalytics?.topUsers || xpAnalytics.topUsers.length === 0 ? (
            <p className="text-xs text-slate-500 italic">No XP records yet.</p>
          ) : (
            <div className="space-y-2">
              {xpAnalytics.topUsers.map((u, i) => (
                <div key={u.userId} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-800/50 border border-slate-700/40 text-xs">
                  <span className="w-6 h-6 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center font-extrabold">{i + 1}</span>
                  <span className="font-mono text-slate-200 flex-1 truncate">{u.userId}</span>
                  <span className="text-slate-400">Lv {u.level}</span>
                  <span className="font-bold text-white">{(u.xp || 0).toLocaleString()} XP</span>
                </div>
              ))}
            </div>
          )}
          <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-500 space-y-1">
            <div className="flex justify-between"><span>XP today</span><span className="text-white font-semibold">{(xpAnalytics?.xpToday || 0).toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Coins today</span><span className="text-white font-semibold">{(xpAnalytics?.coinsToday || 0).toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Messages rewarded today</span><span className="text-white font-semibold">{(xpAnalytics?.rewardedMessagesToday || 0).toLocaleString()}</span></div>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-2xl space-y-4 lg:col-span-1">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Hash className="w-4 h-4 text-rose-400" /> Most-Blocked Channels
          </h2>
          {!xpAnalytics?.topChannels || xpAnalytics.topChannels.length === 0 ? (
            <p className="text-xs text-slate-500 italic">No spam blocks recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {xpAnalytics.topChannels.map((c) => (
                <div key={c.channelId} className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-800/50 border border-slate-700/40 text-xs">
                  <span className="font-mono text-slate-200 flex-1 truncate">{c.channelId}</span>
                  <span className="font-bold text-rose-400">{c.blockedCount} blocked</span>
                </div>
              ))}
            </div>
          )}
          <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-500">
            Spam blocked today: <span className="text-white font-semibold">{xpAnalytics?.spamBlockedToday || 0}</span>
          </div>
        </div>

        <div className="glass-panel p-6 rounded-2xl space-y-4 lg:col-span-1">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Coins className="w-4 h-4 text-amber-400" /> Economy Snapshot
          </h2>
          {!economyOverview ? (
            <p className="text-xs text-slate-500 italic">Economy data unavailable.</p>
          ) : (
            <div className="text-xs space-y-2">
              <div className="flex justify-between py-2 border-b border-slate-800"><span className="text-slate-400">Total currency in circulation</span><span className="font-bold text-white">{(economyOverview.totalCurrency || 0).toLocaleString()}</span></div>
              <div className="flex justify-between py-2 border-b border-slate-800"><span className="text-slate-400">Active wallets</span><span className="font-bold text-white">{(economyOverview.totalWallets || 0).toLocaleString()}</span></div>
              <div className="flex justify-between py-2 border-b border-slate-800"><span className="text-slate-400">Daily claims</span><span className="font-bold text-white">{(economyOverview.dailyClaims || 0).toLocaleString()}</span></div>
              <div className="flex justify-between py-2"><span className="text-slate-400">System</span><span className={`font-bold ${economyOverview.enabled ? 'text-emerald-400' : 'text-rose-400'}`}>{economyOverview.enabled ? 'Active' : 'Disabled'}</span></div>
            </div>
          )}
          <div className="pt-2 border-t border-slate-800 text-[11px] text-slate-500 space-y-1">
            <div className="flex justify-between"><span>Bot status</span><span className="text-white font-semibold">{botStats?.botStatus || 'Unknown'}</span></div>
            <div className="flex justify-between"><span>Guilds</span><span className="text-white font-semibold">{botStats?.guildCount ?? 0}</span></div>
            <div className="flex justify-between"><span>Users tracked</span><span className="text-white font-semibold">{(botStats?.userCount || 0).toLocaleString()}</span></div>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-slate-500">Daily figures come from xp_daily_stats, written by the bot as members earn XP and coins. Days with no activity show as zero — nothing here is estimated or sampled.</p>
    </div>
  );
}
