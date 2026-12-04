const express = require('express');
const path = require('path');
const { authenticateToken, requireTeacher } = require('../middleware/auth');

const router = express.Router();

// The instructor tutorial videos and their captions. They are kept out of the
// public frontend build and served only to signed-in instructors, so the
// bandwidth they cost is limited to the people they were made for.
const DIR = path.join(__dirname, '../tutorials');
const TYPES = { mp4: 'video/mp4', vtt: 'text/vtt' };

/**
 * One tutorial file
 * GET /api/tutorials/:file   (e.g. getting-started.mp4, getting-started.vtt)
 */
router.get('/:file', authenticateToken, requireTeacher, (req, res) => {
  const match = /^([a-z][a-z-]*)\.(mp4|vtt)$/.exec(req.params.file);
  if (!match) return res.status(404).json({ error: 'Not found' });

  res.sendFile(req.params.file, {
    root: DIR,
    headers: { 'Content-Type': TYPES[match[2]], 'Cache-Control': 'private, max-age=86400' }
  }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Not found' });
  });
});

module.exports = router;
