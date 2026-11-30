/**
 * api/config.js
 * -----------------------------------------------------------------------
 * Central Dashboard & API Configuration
 * -----------------------------------------------------------------------
 */

require('dotenv').config();

module.exports = {
  apiVersion: process.env.API_VERSION || 'v1',
  port: parseInt(process.env.API_PORT || '3001', 10),
  jwtSecret: process.env.JWT_SECRET || 'vishwa_secret_jwt_key_2026_super_secure',
  adminUser: process.env.DASHBOARD_ADMIN_USER || 'admin',
  adminPass: process.env.DASHBOARD_ADMIN_PASS || 'admin123',
  corsOrigins: process.env.CORS_ORIGIN || '*',
  tokenExpiry: '7d',
  
  // System metadata
  appVersion: '1.0.0',
  appName: 'Vishwa Bot Dashboard'
};
