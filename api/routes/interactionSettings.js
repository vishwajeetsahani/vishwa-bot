const express = require('express');
const router = express.Router({ mergeParams: true });
const db = require('../../utils/database');
const { authenticateToken } = require('../middleware/auth');

router.get('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const config = db.guildConfigs.get(guildId);
    res.json({
      success: true,
      autoDeleteEnabled: !!config.autoDeleteEnabled,
      autoDeleteDelay: config.autoDeleteDelay !== undefined ? config.autoDeleteDelay : 30
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/', authenticateToken, (req, res) => {
  try {
    const { guildId } = req.params;
    const { autoDeleteEnabled, autoDeleteDelay } = req.body || {};
    
    const updated = db.guildConfigs.update(guildId, {
      autoDeleteEnabled: !!autoDeleteEnabled,
      autoDeleteDelay: parseInt(autoDeleteDelay) || 30
    });

    res.json({
      success: true,
      autoDeleteEnabled: !!updated.autoDeleteEnabled,
      autoDeleteDelay: updated.autoDeleteDelay
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
