const express = require('express');
const rateLimit = require('express-rate-limit');
const prisma = require('../lib/prisma');
const { authenticateToken, requireAdmin, requireTeacher } = require('../middleware/auth');
const emailService = require('../services/email');

const router = express.Router();

const MAX_LEN = 5000;

// Signed-in instructors only, so this is just a guard against a stuck
// client or a double-clicking finger flooding the admins' inboxes.
const feedbackLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => String(req.user.id),
  message: { error: 'That is a lot of feedback in one hour. Please try again later.' }
});

/**
 * Send feedback about PeerEval (instructors)
 * POST /api/feedback
 * Body: { works_well, needs_work } - at least one must have text
 */
router.post('/', authenticateToken, requireTeacher, feedbackLimiter, async (req, res) => {
  try {
    const clean = (v) => (typeof v === 'string' ? v.trim() : '');
    const worksWell = clean(req.body.works_well);
    const needsWork = clean(req.body.needs_work);

    if (!worksWell && !needsWork) {
      return res.status(400).json({ error: 'Please fill in at least one of the two boxes' });
    }
    if (worksWell.length > MAX_LEN || needsWork.length > MAX_LEN) {
      return res.status(400).json({ error: `Please keep each answer under ${MAX_LEN} characters` });
    }

    const feedback = await prisma.instructorFeedback.create({
      data: { userId: req.user.id, worksWell, needsWork }
    });

    // The feedback is saved; an email failure must not fail the request.
    try {
      const [instructor, admins] = await Promise.all([
        prisma.user.findUnique({
          where: { id: req.user.id },
          select: { firstName: true, lastName: true, email: true, university: true, department: true }
        }),
        prisma.user.findMany({ where: { role: 'admin' }, select: { email: true } })
      ]);
      const adminEmails = admins.map(a => a.email);
      if (instructor && adminEmails.length > 0) {
        await emailService.notifyAdminInstructorFeedback({ adminEmails, instructor, worksWell, needsWork });
      }
    } catch (emailErr) {
      console.error('Failed to email admins about instructor feedback:', emailErr);
    }

    res.status(201).json({ id: feedback.id, created_at: feedback.createdAt });
  } catch (err) {
    console.error('Submit feedback error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * All instructor feedback, newest first (admins)
 * GET /api/feedback
 */
router.get('/', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const rows = await prisma.instructorFeedback.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true, university: true, department: true } }
      }
    });

    res.json(rows.map(f => ({
      id: f.id,
      works_well: f.worksWell,
      needs_work: f.needsWork,
      created_at: f.createdAt,
      user: {
        id: f.user.id,
        first_name: f.user.firstName,
        last_name: f.user.lastName,
        email: f.user.email,
        university: f.user.university,
        department: f.user.department
      }
    })));
  } catch (err) {
    console.error('Get feedback error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

/**
 * Delete one piece of feedback (admins)
 * DELETE /api/feedback/:id
 */
router.delete('/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: 'Invalid id' });
    await prisma.instructorFeedback.deleteMany({ where: { id } });
    res.json({ message: 'Feedback deleted' });
  } catch (err) {
    console.error('Delete feedback error:', err);
    res.status(500).json({ error: 'Database error' });
  }
});

module.exports = router;
