/**
 * api/index.js
 * -----------------------------------------------------------------------
 * Vishwa Bot Dashboard REST API Server (v1 Versioned)
 * -----------------------------------------------------------------------
 */

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const config = require('./config');
const authRoutes = require('./routes/auth');
const statsRoutes = require('./routes/stats');
const guildsRoutes = require('./routes/guilds');
const welcomeRoutes = require('./routes/welcome');
const goodbyeRoutes = require('./routes/goodbye');
const developerRoutes = require('./routes/developer');
const cardsRoutes = require('./routes/cards');
const economyRoutes = require('./routes/economy');
const xpRoutes = require('./routes/xp');
const statChannelsRoutes = require('./routes/statChannels');
const analyticsReportsRoutes = require('./routes/analyticsReports');
const databaseRoutes = require('./routes/database');
const questsRoutes = require('./routes/quests');
const socialQuestsRoutes = require('./routes/socialQuests');
const panelsRoutes = require('./routes/panels');
const interactionSettingsRoutes = require('./routes/interactionSettings');
const managementRoutes = require('./routes/management');

function createApiServer() {
  const app = express();

  // Middleware
  app.use(cors());
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // API Version 1 Router
  const v1Router = express.Router();

  v1Router.use('/auth', authRoutes);
  v1Router.use('/stats', statsRoutes);
  v1Router.use('/guilds', guildsRoutes);
  v1Router.use('/guilds/:guildId/welcome', welcomeRoutes);
  v1Router.use('/guilds/:guildId/goodbye', goodbyeRoutes);
  v1Router.use('/guilds/:guildId/economy', economyRoutes);
  v1Router.use('/guilds/:guildId/xp', xpRoutes);
  v1Router.use('/guilds/:guildId/stat-channels', statChannelsRoutes);
  v1Router.use('/guilds/:guildId/analytics-reports', analyticsReportsRoutes);
  v1Router.use('/guilds/:guildId/quests', questsRoutes);
  v1Router.use('/guilds/:guildId/social-quests', socialQuestsRoutes);
  v1Router.use('/guilds/:guildId/panels', panelsRoutes);
  v1Router.use('/guilds/:guildId/interaction-settings', interactionSettingsRoutes);
  v1Router.use('/guilds/:guildId/management', managementRoutes);
  v1Router.use('/cards', cardsRoutes);
  v1Router.use('/developer', developerRoutes);
  v1Router.use('/database', databaseRoutes);
  v1Router.use('/system/database', databaseRoutes);

  v1Router.get('/health', (req, res) => {
    res.json({
      success: true,
      status: 'API v1 operational',
      version: config.apiVersion,
      timestamp: new Date().toISOString()
    });
  });

  // Mount API Router under /api/v1 and /api (alias)
  app.use('/api/v1', v1Router);
  app.use('/api', v1Router);

  // Serve Dashboard Frontend in Production if built
  const distPath = path.join(__dirname, '..', 'dashboard', 'dist');
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      if (req.method === 'GET') {
        return res.sendFile(path.join(distPath, 'index.html'));
      }
      next();
    });
  }

  return app;
}

let serverInstance = null;

function startApiServer(port = config.port) {
  if (serverInstance) return serverInstance;

  const app = createApiServer();
  // v5 fix: the passed port used to be ignored (`config.port || port`
  // always picked config.port, so tests calling startApiServer(3199) got
  // ECONNREFUSED on 3199 while the server listened on 3001). An explicit
  // argument now wins; otherwise fall back to config.
  const PORT = port || config.port;

  serverInstance = app.listen(PORT, () => {
    console.log(`[Dashboard API] Server running on http://localhost:${PORT} (Version: ${config.apiVersion})`);
  });

  return serverInstance;
}

module.exports = {
  createApiServer,
  startApiServer
};
