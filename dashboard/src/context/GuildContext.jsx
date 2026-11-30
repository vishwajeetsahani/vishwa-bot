import React, { createContext, useContext, useState, useEffect } from 'react';

const GuildContext = createContext();

export function GuildProvider({ children }) {
  const [selectedGuild, setSelectedGuild] = useState(() => {
    try {
      const saved = localStorage.getItem('vishwa_selected_guild');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const selectGuild = (guild) => {
    setSelectedGuild(guild);
    if (guild) {
      localStorage.setItem('vishwa_selected_guild', JSON.stringify(guild));
    } else {
      localStorage.removeItem('vishwa_selected_guild');
    }
  };

  return (
    <GuildContext.Provider value={{ selectedGuild, selectGuild }}>
      {children}
    </GuildContext.Provider>
  );
}

export function useGuild() {
  return useContext(GuildContext);
}
