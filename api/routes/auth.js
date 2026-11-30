/**
 * api/routes/auth.js
 * -----------------------------------------------------------------------
 * Authentication Routes
 * -----------------------------------------------------------------------
 */

const express = require('express');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

/**
 * POST /api/v1/auth/login
 * Local admin authentication endpoint
 */
router.post('/login', (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (!username || !password) {
      return res.status(400).json({ success: false, error: 'Username and password are required.' });
    }

    if (username !== config.adminUser || password !== config.adminPass) {
      return res.status(401).json({ success: false, error: 'Invalid username or password.' });
    }

    const payload = {
      id: 'admin-1',
      username: config.adminUser,
      role: 'administrator',
      authType: 'local'
    };

    const token = jwt.sign(payload, config.jwtSecret, { expiresIn: config.tokenExpiry });

    return res.json({
      success: true,
      token,
      user: {
        id: payload.id,
        username: payload.username,
        role: payload.role,
        avatar: null
      }
    });
  } catch (err) {
    console.error('[API Auth Login Error]', err);
    return res.status(500).json({ success: false, error: err.message || 'Authentication error' });
  }
});

/**
 * GET /api/v1/auth/me
 * Validate active token session
 */
router.get('/me', authenticateToken, (req, res) => {
  try {
    return res.json({
      success: true,
      user: req.user
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
