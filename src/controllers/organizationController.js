const { body, validationResult } = require('express-validator');
const { query, withTransaction } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler');
const { processPayment } = require('../services/paymentService');
const { sendEmail } = require('../services/emailService');

const orgValidators = [
  body('name').trim().isLength({ min: 2, max: 300 }),
  body('billing_email').isEmail().normalizeEmail(),
];

const sponsorValidators = [
  body('user_id').isUUID().withMessage('Valid user_id required'),
  body('session_id').isUUID().withMessage('Valid session_id required'),
  body('payment_method_id').notEmpty().withMessage('payment_method_id required'),
  body('idempotency_key').optional().isLength({ max: 300 }),
];

// POST /api/v1/organizations — Superadmin creates org
const createOrganization = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { name, billing_email } = req.body;
  const result = await query(
    `INSERT INTO organizations (name, billing_email)
     VALUES ($1, $2)
     RETURNING id, name, billing_email, created_at`,
    [name, billing_email]
  );

  res.status(201).json(result.rows[0]);
});

// GET /api/v1/organizations — list all orgs (superadmin only)
const listOrganizations = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT o.*, 
            COUNT(ous.id) AS total_sponsorships,
            SUM(e.amount_paid) AS total_spent
     FROM organizations o
     LEFT JOIN org_user_sponsorships ous ON ous.org_id = o.id
     LEFT JOIN enrollments e ON e.paid_by_org_id = o.id
     WHERE o.is_active = true
     GROUP BY o.id
     ORDER BY o.created_at DESC`
  );

  res.json({ organizations: result.rows });
});

// GET /api/v1/organizations/:org_id — get org + its sponsorships
const getOrganization = asyncHandler(async (req, res) => {
  const org = await query('SELECT * FROM organizations WHERE id = $1', [req.params.org_id]);
  if (!org.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Organization not found' });
  }

  const sponsorships = await query(
    `SELECT ous.id, u.email, u.full_name, s.name AS session_name,
            e.status AS enrollment_status, e.amount_paid, e.enrolled_at
     FROM org_user_sponsorships ous
     JOIN users u ON u.id = ous.user_id
     JOIN enrollments e ON e.id = ous.enrollment_id
     JOIN sessions s ON s.id = e.session_id
     WHERE ous.org_id = $1
     ORDER BY e.enrolled_at DESC`,
    [req.params.org_id]
  );

  res.json({ ...org.rows[0], sponsorships: sponsorships.rows });
});

// POST /api/v1/organizations/:org_id/sponsor — org pays for a user's enrollment
const sponsorUser = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { org_id } = req.params;
  const { user_id, session_id, payment_method_id, idempotency_key } = req.body;

  // Verify org exists and is active
  const orgResult = await query(
    'SELECT * FROM organizations WHERE id = $1 AND is_active = true',
    [org_id]
  );
  if (!orgResult.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Organization not found' });
  }

  // Verify target user exists and profile is complete
  const userResult = await query(
    'SELECT id, email, full_name, profile_completed FROM users WHERE id = $1 AND is_active = true',
    [user_id]
  );
  if (!userResult.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'User not found' });
  }
  if (!userResult.rows[0].profile_completed) {
    return res.status(400).json({ error: 'PROFILE_INCOMPLETE', message: 'User must complete their profile first' });
  }

  // Verify session is active
  const sessionResult = await query(
    "SELECT * FROM sessions WHERE id = $1 AND status = 'active' AND end_date >= CURRENT_DATE",
    [session_id]
  );
  if (!sessionResult.rows.length) {
    return res.status(400).json({ error: 'SESSION_UNAVAILABLE', message: 'Session is not active' });
  }

  const session = sessionResult.rows[0];

  // Idempotency check
  if (idempotency_key) {
    const existing = await query(
      'SELECT * FROM enrollments WHERE idempotency_key = $1',
      [idempotency_key]
    );
    if (existing.rows.length) {
      return res.status(200).json({ ...existing.rows[0], duplicate: true });
    }
  }

  const result = await withTransaction(async (client) => {
    const charge = await processPayment({
      amount: Math.round(parseFloat(session.enrollment_fee) * 100),
      currency: 'usd',
      paymentMethodId: payment_method_id,
      description: `LearnFlow sponsorship by ${orgResult.rows[0].name}: ${session.name}`,
      idempotencyKey: idempotency_key,
    });

    const enrollment = await client.query(
      `INSERT INTO enrollments
         (user_id, session_id, paid_by_org_id, status, amount_paid, payment_ref, stripe_charge_id, idempotency_key, expires_at)
       VALUES ($1, $2, $3, 'active', $4, $5, $6, $7,
               (SELECT end_date + INTERVAL '1 day - 1 second' FROM sessions WHERE id = $2))
       RETURNING *`,
      [user_id, session_id, org_id, session.enrollment_fee, charge.id, charge.id, idempotency_key]
    );

    await client.query(
      `INSERT INTO org_user_sponsorships (org_id, user_id, enrollment_id)
       VALUES ($1, $2, $3)`,
      [org_id, user_id, enrollment.rows[0].id]
    );

    return enrollment.rows[0];
  });

  // Notify sponsored user
  sendEmail({
    to: userResult.rows[0].email,
    subject: `${orgResult.rows[0].name} has sponsored your enrollment`,
    template: 'sponsorship_notification',
    data: { org_name: orgResult.rows[0].name, session_name: session.name },
  }).catch(() => {});

  res.status(201).json({
    enrollment_id: result.id,
    sponsored_user_id: user_id,
    session_id,
    paid_by_org_id: org_id,
    amount_paid: result.amount_paid,
    status: result.status,
    enrolled_at: result.enrolled_at,
    expires_at: result.expires_at,
  });
});

module.exports = {
  createOrganization,
  listOrganizations,
  getOrganization,
  sponsorUser,
  orgValidators,
  sponsorValidators,
};
