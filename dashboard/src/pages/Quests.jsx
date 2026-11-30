import React from 'react';
import { useGuild } from '../context/GuildContext';
import QuestManager from '../components/QuestManager';

export default function Quests() {
  const { selectedGuild } = useGuild();

  if (!selectedGuild) {
    return (
      <div className="p-8 max-w-2xl mx-auto my-12 text-center glass-panel rounded-2xl">
        <h2 className="text-lg font-bold text-white">No Server Selected</h2>
        <p className="text-xs text-slate-400 mt-1">Please select a server first from Server Selection.</p>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8 select-none">
      <div>
        <h1 className="text-2xl font-bold text-white font-['Outfit']">Quest System & Auto Generator</h1>
        <p className="text-xs text-slate-400 mt-1">
          Configure quest settings, setup daily/weekly/monthly rotations, and create custom manual quests.
        </p>
      </div>

      <QuestManager guildId={selectedGuild.id} />
    </div>
  );
}
