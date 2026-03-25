const { body, validationResult } = require('express-validator');
const { query } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler');

const profileValidators = [
  body('full_name').trim().isLength({ min: 2, max: 200 }).withMessage('Full name must be 2–200 characters')
    .matches(/^[a-zA-Z\s'-]+$/).withMessage('Full name contains invalid characters'),
  body('phone').optional().matches(/^\+?[\d\s\-()]{7,20}$/).withMessage('Invalid phone format'),
  body('date_of_birth').optional().isISO8601().withMessage('Invalid date format'),
  body('bio').optional().isLength({ max: 500 }).withMessage('Bio must be under 500 characters'),
  body('timezone').optional().isLength({ max: 50 }),
];

// PUT /api/v1/users/me/profile
// Requires active session to exist (enforced by requireActiveSession middleware)
const completeProfile = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { full_name, phone, date_of_birth, bio, timezone } = req.body;

  const result = await query(
    `UPDATE users SET
       full_name = COALESCE($1, full_name),
       phone = COALESCE($2, phone),
       date_of_birth = COALESCE($3, date_of_birth),
       bio = COALESCE($4, bio),
       timezone = COALESCE($5, timezone),
       profile_completed = true,
       updated_at = NOW()
     WHERE id = $6
     RETURNING id, email, full_name, phone, date_of_birth, bio, timezone, profile_completed, updated_at`,
    [full_name, phone, date_of_birth, bio, timezone, req.user.id]
  );

  res.json(result.rows[0]);
});

// GET /api/v1/users/me/enrollments  — list user's past and current enrollments
const getMyEnrollments = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT e.id, e.session_id, s.name AS session_name, s.start_date, s.end_date,
            e.status, e.amount_paid, e.enrolled_at, e.expires_at,
            o.name AS sponsored_by
     FROM enrollments e
     JOIN sessions s ON s.id = e.session_id
     LEFT JOIN organizations o ON o.id = e.paid_by_org_id
     WHERE e.user_id = $1
     ORDER BY e.enrolled_at DESC`,
    [req.user.id]
  );

  res.json({ enrollments: result.rows });
});

// GET /api/v1/users/me/history — past content access & scores
const getMyHistory = asyncHandler(async (req, res) => {
  const { session_id } = req.query;

  const accessQuery = session_id
    ? `SELECT uca.*, c.title, c.type FROM user_content_access uca
       JOIN content c ON c.id = uca.content_id
       WHERE uca.user_id = $1 AND uca.session_id = $2
       ORDER BY uca.accessed_at DESC`
    : `SELECT uca.*, c.title, c.type FROM user_content_access uca
       JOIN content c ON c.id = uca.content_id
       WHERE uca.user_id = $1
       ORDER BY uca.accessed_at DESC`;

  const params = session_id ? [req.user.id, session_id] : [req.user.id];
  const access = await query(accessQuery, params);

  const scoresQuery = session_id
    ? `SELECT qs.*, c.title FROM quiz_submissions qs
       JOIN content c ON c.id = qs.content_id
       WHERE qs.user_id = $1 AND qs.session_id = $2
       ORDER BY qs.submitted_at DESC`
    : `SELECT qs.*, c.title FROM quiz_submissions qs
       JOIN content c ON c.id = qs.content_id
       WHERE qs.user_id = $1
       ORDER BY qs.submitted_at DESC`;

  const scores = await query(scoresQuery, params);

  res.json({
    content_access: access.rows,
    quiz_scores: scores.rows,
  });
});

// --- Admin/Superadmin user management ---

// GET /api/v1/users — list all users (admin+)
const listUsers = asyncHandler(async (req, res) => {
  const { role, page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);

  const conditions = role ? `WHERE role = $3` : '';
  const params = role
    ? [parseInt(limit), offset, role]
    : [parseInt(limit), offset];

  const result = await query(
    `SELECT id, email, role, full_name, profile_completed, is_active, created_at
     FROM users ${conditions}
     ORDER BY created_at DESC
     LIMIT $1 OFFSET $2`,
    params
  );

  const count = await query(
    `SELECT COUNT(*) FROM users ${role ? 'WHERE role = $1' : ''}`,
    role ? [role] : []
  );

  res.json({
    users: result.rows,
    total: parseInt(count.rows[0].count),
    page: parseInt(page),
    limit: parseInt(limit),
  });
});

// POST /api/v1/users/admin — Superadmin creates an admin account
const createAdmin = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const bcrypt = require('bcryptjs');
  const { email, password, full_name } = req.body;
  const passwordHash = await bcrypt.hash(password, 12);

  // Enforce "Only one Superadmin exists in the system"
  if (req.body.role === 'superadmin') {
    const superCount = await query("SELECT COUNT(*) FROM users WHERE role = 'superadmin'");
    if (parseInt(superCount.rows[0].count) > 0) {
      return res.status(400).json({ error: 'LIMIT_REACHED', message: 'Only one Superadmin can exist in the system' });
    }
  }

  const result = await query(
    `INSERT INTO users (email, password_hash, role, full_name, profile_completed)
     VALUES ($1, $2, 'admin', $3, true)
     RETURNING id, email, role, full_name, created_at`,
    [email, passwordHash, full_name]
  );

  res.status(201).json(result.rows[0]);
});

// PATCH /api/v1/users/:id/deactivate — Superadmin deactivates a user
const deactivateUser = asyncHandler(async (req, res) => {
  const { id } = req.params;

  if (id === req.user.id) {
    return res.status(400).json({ error: 'BAD_REQUEST', message: 'Cannot deactivate yourself' });
  }

  const result = await query(
    `UPDATE users SET is_active = false, updated_at = NOW()
     WHERE id = $1 RETURNING id, email, is_active`,
    [id]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'User not found' });
  }

  res.json(result.rows[0]);
});

const createAdminValidators = [
  body('email').isEmail().normalizeEmail(),
  body('password').isLength({ min: 8 }).matches(/[A-Z]/).matches(/[0-9]/),
  body('full_name').trim().isLength({ min: 2, max: 200 }),
];

module.exports = {
  completeProfile,
  getMyEnrollments,
  getMyHistory,
  listUsers,
  createAdmin,
  deactivateUser,
  profileValidators,
  createAdminValidators,
};
