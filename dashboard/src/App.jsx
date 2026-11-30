import React, { useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { GuildProvider, useGuild } from './context/GuildContext';
import ErrorBoundary from './components/ErrorBoundary';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import Login from './pages/Login';
import Overview from './pages/Overview';
import ServerSelect from './pages/ServerSelect';
import Welcome from './pages/Welcome';
import Goodbye from './pages/Goodbye';
import Economy from './pages/Economy';
import Xp from './pages/Xp';
import Quests from './pages/Quests';
import SocialReviews from './pages/SocialReviews';
import StatChannels from './pages/StatChannels';
import AnalyticsReports from './pages/AnalyticsReports';
import Developer from './pages/Developer';
import Database from './pages/Database';
import QuestPanelManager from './pages/QuestPanelManager';
import EconomyPanelManager from './pages/EconomyPanelManager';
import ShopPanelManager from './pages/ShopPanelManager';
import InteractionSettings from './pages/InteractionSettings';
import Notifications from './pages/Notifications';
import Moderation from './pages/Moderation';
import AutoMod from './pages/AutoMod';
import Roles from './pages/Roles';
import Community from './pages/Community';
import Themes from './pages/Themes';
import Analytics from './pages/Analytics';
import Logs from './pages/Logs';
import Settings from './pages/Settings';

function DashboardContent() {
  const { user, loading } = useAuth();
  const { selectedGuild } = useGuild();
  const [activeTab, setActiveTab] = useState('overview');

  if (loading) {
    return (
      <div className="min-h-screen bg-[#090d16] flex items-center justify-center text-slate-400 text-sm">
        <div className="animate-spin w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full mr-3"></div>
        Loading Vishwa Dashboard...
      </div>
    );
  }

  if (!user) {
    return <Login />;
  }

  const renderTabContent = () => {
    switch (activeTab) {
      case 'overview':
        return <Overview />;
      case 'servers':
        return <ServerSelect onGuildSelected={() => setActiveTab('overview')} />;
      case 'welcome':
        return <Welcome />;
      case 'goodbye':
        return <Goodbye />;
      case 'stats-channels':
        return <StatChannels />;
      case 'analytics-reports':
        return <AnalyticsReports />;
      case 'economy':
        return <Economy />;
      case 'xp':
        return <Xp />;
      case 'quests':
        return <Quests />;
      case 'social-reviews':
        return <SocialReviews />;
      case 'quest-panel-manager':
        return <QuestPanelManager />;
      case 'economy-panel-manager':
        return <EconomyPanelManager />;
      case 'shop-panel-manager':
        return <ShopPanelManager />;
      case 'interaction-settings':
        return <InteractionSettings />;
      case 'notifications':
        return <Notifications />;
      case 'moderation':
        return <Moderation />;
      case 'automod':
        return <AutoMod />;
      case 'roles':
        return <Roles />;
      case 'community':
        return <Community />;
      case 'themes':
        return <Themes />;
      case 'analytics':
        return <Analytics />;
      case 'logs':
        return <Logs />;
      case 'settings':
        return <Settings />;
      case 'database':
        return <Database />;
      case 'developer':
        return <Developer />;
      default:
        return (
          <div className="p-8 max-w-4xl mx-auto">
            <div className="glass-panel p-8 rounded-2xl text-center space-y-3">
              <h2 className="text-xl font-bold text-white capitalize">{activeTab} Page</h2>
              <p className="text-xs text-slate-400">
                This module is scheduled for connection in the upcoming phases.
              </p>
              <div className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                Phase Ready
              </div>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="flex min-h-screen bg-[#090d16]">
      <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} selectedGuild={selectedGuild} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header selectedGuild={selectedGuild} onSelectServerClick={() => setActiveTab('servers')} />
        <main className="flex-1 overflow-y-auto">
          <ErrorBoundary>
            {renderTabContent()}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ToastProvider>
          <GuildProvider>
            <DashboardContent />
          </GuildProvider>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
