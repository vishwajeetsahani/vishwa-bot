import React, { useEffect, useState } from 'react';
import { useGuild } from '../context/GuildContext';
import { useToast } from '../context/ToastContext';
import api from '../api/client';
import EmojiRenderer from '../components/EmojiRenderer';
import { formatCurrency, formatCurrencyText } from '../utils/currency';
import { 
  Inbox, 
  Check, 
  X, 
  Clock, 
  Calendar, 
  Image as ImageIcon, 
  RefreshCw, 
  User, 
  Award,
  AlertTriangle
} from 'lucide-react';

export default function SocialReviews() {
  const { selectedGuild } = useGuild();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submissions, setSubmissions] = useState([]);
  const [quests, setQuests] = useState([]);
  const [error, setError] = useState(null);
  const [currencySymbol, setCurrencySymbol] = useState('🪙');
  const [currencyName, setCurrencyName] = useState('Coins');

  // Reject modal state
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectId, setRejectId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const fetchSubmissions = async (silent = false) => {
    if (!selectedGuild) return;
    if (!silent) setLoading(true);
    else setRefreshing(true);
    setError(null);

    try {
      const res = await api.get(`/guilds/${selectedGuild.id}/social-quests`);
      if (res.data.success) {
        setSubmissions(res.data.submissions || []);
        setQuests(res.data.quests || []);
        setCurrencySymbol(res.data.currencySymbol || '🪙');
        setCurrencyName(res.data.currencyName || 'Coins');
      } else {
        setError(res.data.error || 'Failed to fetch social media quest submissions');
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'An error occurred');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchSubmissions();
  }, [selectedGuild]);

  const handleReview = async (submissionId, status, reason = '') => {
    if (!selectedGuild) return;
    setSubmittingReview(true);

    try {
      const res = await api.post(
        `/guilds/${selectedGuild.id}/social-quests/submissions/${submissionId}/review`,
        {
          status,
          reason,
          adminName: 'Admin'
        }
      );

      if (res.data.success) {
        addToast(
          'success', 
          `✔ Quest proof has been successfully ${status === 'approved' ? 'approved' : 'rejected'}!`
        );
        setShowRejectModal(false);
        setRejectId(null);
        setRejectReason('');
        // Refresh the list immediately
        fetchSubmissions(true);
      } else {
        addToast('error', res.data.error || 'Failed to submit review');
      }
    } catch (err) {
      addToast('error', err.response?.data?.error || err.message || 'Error executing review');
    } finally {
      setSubmittingReview(false);
    }
  };

  const openRejectModal = (submissionId) => {
    setRejectId(submissionId);
    setRejectReason('');
    setShowRejectModal(true);
  };

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-2xl mx-auto my-12 text-center glass-panel rounded-2xl">
        <h2 className="text-lg font-bold text-white">No Server Selected</h2>
        <p className="text-xs text-slate-400 mt-1">Please select a server first from Server Selection.</p>
      </div>
    );
  }

  // Filter for pending submissions
  const pendingSubmissions = submissions.filter(sub => sub.status === 'pending');

  // Match quest type to config to get the beautiful title and icon
  const getQuestDetails = (questType) => {
    const qConfig = quests.find(q => q.questType === questType);
    const icon = questType === 'youtube' ? '📺' : (questType === 'instagram' ? '📷' : '⭐');
    
    return {
      title: qConfig ? qConfig.title : `${questType.charAt(0).toUpperCase() + questType.slice(1)} Quest`,
      icon: icon,
      rewardCoins: qConfig ? qConfig.rewardCoins : 200
    };
  };

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8 select-none">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white font-['Outfit'] flex items-center gap-2.5">
            <Inbox className="w-6 h-6 text-indigo-400" /> Pending Social Media Reviews
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Review screenshots submitted by users in Discord DMs and manage approvals or rejections.
          </p>
        </div>
        
        <button
          onClick={() => fetchSubmissions(true)}
          disabled={loading || refreshing}
          className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-55 text-xs font-semibold text-slate-300 rounded-xl transition-all border border-slate-700/60 shadow-md"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing...' : 'Refresh List'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="glass-panel h-96 rounded-2xl animate-pulse bg-slate-800/25 border border-slate-800/80"></div>
          ))}
        </div>
      ) : pendingSubmissions.length === 0 ? (
        <div className="glass-panel p-12 text-center rounded-2xl border border-slate-800 max-w-2xl mx-auto space-y-4">
          <div className="w-14 h-14 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto text-xl font-bold">
            ✓
          </div>
          <h3 className="text-base font-bold text-white">Queue is Empty</h3>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            All submitted social media quests have been reviewed. Good work!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {pendingSubmissions.map((sub) => {
            const questDetails = getQuestDetails(sub.questType);
            const submissionDate = new Date(sub.submittedAt);
            
            return (
              <div 
                key={sub.id} 
                className="glass-panel rounded-2xl border border-slate-800 overflow-hidden flex flex-col justify-between hover:border-slate-700/80 transition-all duration-300 shadow-xl group hover:shadow-indigo-600/5"
              >
                {/* Image Preview Header */}
                <div className="relative aspect-video bg-slate-950 overflow-hidden border-b border-slate-800/50 flex items-center justify-center group-hover:bg-slate-900 transition-colors">
                  {sub.proofUrl ? (
                    <>
                      <img 
                        src={sub.proofUrl} 
                        alt="Proof screenshot" 
                        className="w-full h-full object-contain hover:scale-105 transition-transform duration-500 cursor-pointer"
                        onClick={() => window.open(sub.proofUrl, '_blank')}
                      />
                      <span className="absolute top-3 right-3 bg-black/70 hover:bg-black text-[10px] text-white px-2 py-1 rounded-md border border-slate-800 font-semibold cursor-pointer select-none transition-all flex items-center gap-1" onClick={() => window.open(sub.proofUrl, '_blank')}>
                        <ImageIcon className="w-3 h-3" /> Click to Expand
                      </span>
                    </>
                  ) : (
                    <div className="text-center p-6 text-slate-500">
                      <ImageIcon className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      <span className="text-xs font-mono">No Image attachment</span>
                    </div>
                  )}
                </div>

                {/* Content Body */}
                <div className="p-5 space-y-4 flex-1">
                  <div className="space-y-3">
                    {/* User info */}
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700/50 flex items-center justify-center text-slate-300">
                        <User className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-white truncate max-w-[200px]">
                          {sub.username || 'User'}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          ID: {sub.userId}
                        </div>
                      </div>
                    </div>

                    <hr className="border-slate-800/80" />

                    {/* Quest info */}
                    <div className="space-y-2">
                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-400 font-medium">Quest</span>
                        <span className="font-semibold text-white flex items-center gap-1">
                          {questDetails.icon} {questDetails.title}
                        </span>
                      </div>

                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-400 font-medium">Status</span>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                          <Clock className="w-2.5 h-2.5 animate-pulse" />
                          Pending
                        </span>
                      </div>

                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-400 font-medium">Submitted</span>
                        <span className="text-slate-350 font-mono text-[11px] flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-500" />
                          {submissionDate.toLocaleDateString()} {submissionDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>

                      <div className="flex justify-between items-center text-xs">
                        <span className="text-slate-400 font-medium">Reward</span>
                        <span className="font-bold text-emerald-400 flex items-center gap-1 font-['Outfit']">
                          <Award className="w-3.5 h-3.5 text-emerald-400" />
                          {formatCurrency(questDetails.rewardCoins, { currencySymbol, currencyName })}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions Footer */}
                <div className="p-4 bg-slate-900/40 border-t border-slate-850 flex gap-3">
                  <button
                    type="button"
                    onClick={() => handleReview(sub.id, 'approved')}
                    className="flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 active:scale-98 text-white text-xs font-bold transition-all shadow-lg shadow-emerald-500/10 flex items-center justify-center gap-1.5 border border-emerald-400/10"
                  >
                    <Check className="w-4 h-4" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => openRejectModal(sub.id)}
                    className="flex-1 py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500 hover:text-white active:scale-98 text-rose-400 text-xs font-bold transition-all border border-rose-500/20 hover:border-transparent flex items-center justify-center gap-1.5"
                  >
                    <X className="w-4 h-4" /> Reject
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Modal */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm select-none p-4">
          <div className="glass-panel w-full max-w-md rounded-2xl border border-slate-800 shadow-2xl p-6 space-y-4 animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-start">
              <h3 className="text-base font-bold text-white font-['Outfit'] flex items-center gap-2">
                <X className="w-5 h-5 text-rose-500" /> Enter Rejection Reason
              </h3>
              <button
                onClick={() => setShowRejectModal(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <p className="text-xs text-slate-400">
              Please enter the reason for rejecting this proof. This message will be sent to the player in their Discord DM.
            </p>

            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Screenshot must show the subscribe status clearly with your profile icon visible."
              rows={4}
              className="w-full bg-[#0a0f1d] border border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-200 focus:outline-none focus:border-indigo-500 placeholder-slate-650 resize-none"
            />

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReview || !rejectReason.trim()}
                onClick={() => handleReview(rejectId, 'rejected', rejectReason.trim())}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-lg shadow-rose-600/15 transition flex items-center gap-1.5"
              >
                {submittingReview ? 'Submitting...' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
