const { body, validationResult } = require('express-validator');
const { query } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler');

const sessionValidators = [
  body('name').trim().isLength({ min: 3, max: 200 }).withMessage('Session name required (3–200 chars)'),
  body('start_date').isISO8601().withMessage('Valid start_date required (YYYY-MM-DD)'),
  body('admin_id').isUUID().withMessage('Valid admin_id required'),
  body('description').optional().isLength({ max: 1000 }),
  body('enrollment_fee').optional().isFloat({ min: 0 }),
  body('max_enrollments').optional().isInt({ min: 1 }),
];

// POST /api/v1/sessions — Superadmin creates a session for an admin
const createSession = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { name, description, start_date, admin_id, enrollment_fee, max_enrollments } = req.body;

  // Verify target is an admin
  const adminCheck = await query(
    "SELECT id FROM users WHERE id = $1 AND role = 'admin' AND is_active = true",
    [admin_id]
  );
  if (!adminCheck.rows.length) {
    return res.status(400).json({ error: 'INVALID_ADMIN', message: 'Target user is not an active admin' });
  }

  // Check admin doesn't already have an active session
  const existing = await query(
    "SELECT id FROM sessions WHERE admin_id = $1 AND status = 'active'",
    [admin_id]
  );
  if (existing.rows.length) {
    return res.status(409).json({
      error: 'ADMIN_HAS_ACTIVE_SESSION',
      message: 'This admin already has an active session',
    });
  }

  const result = await query(
    `INSERT INTO sessions (name, description, start_date, admin_id, enrollment_fee, max_enrollments)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, description, start_date, end_date, status, enrollment_fee, admin_id, created_at`,
    [name, description, start_date, admin_id, enrollment_fee || 100.00, max_enrollments]
  );

  res.status(201).json(result.rows[0]);
});

// GET /api/v1/sessions — list sessions (public: only active; admin+: all)
const listSessions = asyncHandler(async (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);

  const isPrivileged = req.user && ['superadmin', 'admin'].includes(req.user.role);
  const defaultStatus = isPrivileged ? null : 'active';
  const filterStatus = status || defaultStatus;

  const conditions = filterStatus ? `WHERE s.status = $3` : '';
  const params = filterStatus
    ? [parseInt(limit), offset, filterStatus]
    : [parseInt(limit), offset];

  const result = await query(
    `SELECT s.id, s.name, s.description, s.start_date, s.end_date, s.status,
            s.enrollment_fee, s.max_enrollments,
            u.full_name AS admin_name,
            (SELECT COUNT(*) FROM enrollments e WHERE e.session_id = s.id AND e.status = 'active') AS enrolled_count
     FROM sessions s
     JOIN users u ON u.id = s.admin_id
     ${conditions}
     ORDER BY s.start_date DESC
     LIMIT $1 OFFSET $2`,
    params
  );

  res.json({ sessions: result.rows, page: parseInt(page), limit: parseInt(limit) });
});

// GET /api/v1/sessions/:id — get single session
const getSession = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT s.*, u.full_name AS admin_name, u.email AS admin_email,
            (SELECT COUNT(*) FROM enrollments e WHERE e.session_id = s.id AND e.status = 'active') AS enrolled_count
     FROM sessions s
     JOIN users u ON u.id = s.admin_id
     WHERE s.id = $1`,
    [req.params.id]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Session not found' });
  }

  res.json(result.rows[0]);
});

// PATCH /api/v1/sessions/:id/cancel — Superadmin cancels a session
const cancelSession = asyncHandler(async (req, res) => {
  const result = await query(
    `UPDATE sessions SET status = 'cancelled', updated_at = NOW()
     WHERE id = $1 AND status = 'active'
     RETURNING id, name, status`,
    [req.params.id]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Active session not found' });
  }

  // Also expire all enrollments in this session
  await query(
    `UPDATE enrollments SET status = 'expired' WHERE session_id = $1 AND status = 'active'`,
    [req.params.id]
  );

  res.json(result.rows[0]);
});

// GET /api/v1/sessions/:id/enrollments — list enrollments for a session (admin+)
const getSessionEnrollments = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT e.id, e.user_id, u.email, u.full_name, e.status,
            e.amount_paid, e.enrolled_at, e.expires_at, o.name AS sponsored_by
     FROM enrollments e
     JOIN users u ON u.id = e.user_id
     LEFT JOIN organizations o ON o.id = e.paid_by_org_id
     WHERE e.session_id = $1
     ORDER BY e.enrolled_at DESC`,
    [req.params.id]
  );

  res.json({ enrollments: result.rows });
});

module.exports = {
  createSession,
  listSessions,
  getSession,
  cancelSession,
  getSessionEnrollments,
  sessionValidators,
};
