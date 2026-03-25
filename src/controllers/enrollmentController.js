const { body, validationResult } = require('express-validator');
const { query, withTransaction } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler');
const { processPayment, refundPayment } = require('../services/paymentService');
const { sendEmail } = require('../services/emailService');

const enrollValidators = [
  body('payment_method_id').notEmpty().withMessage('payment_method_id required'),
  body('idempotency_key').optional().isLength({ max: 300 }),
];

// POST /api/v1/sessions/:session_id/enroll — self-pay enrollment
const enrollInSession = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { session_id } = req.params;
  const { payment_method_id, idempotency_key } = req.body;
  const userId = req.user.id;

  // Check idempotency — return existing enrollment if same key
  if (idempotency_key) {
    const existing = await query(
      'SELECT * FROM enrollments WHERE idempotency_key = $1',
      [idempotency_key]
    );
    if (existing.rows.length) {
      return res.status(200).json({ ...existing.rows[0], duplicate: true });
    }
  }

  // Fetch session and validate
  const sessionResult = await query(
    `SELECT * FROM sessions WHERE id = $1 AND status = 'active' AND end_date >= CURRENT_DATE`,
    [session_id]
  );
  if (!sessionResult.rows.length) {
    return res.status(400).json({ error: 'SESSION_UNAVAILABLE', message: 'Session is not active or has ended' });
  }

  const session = sessionResult.rows[0];

  // Check max enrollments
  if (session.max_enrollments) {
    const count = await query(
      "SELECT COUNT(*) FROM enrollments WHERE session_id = $1 AND status = 'active'",
      [session_id]
    );
    if (parseInt(count.rows[0].count) >= session.max_enrollments) {
      return res.status(409).json({ error: 'SESSION_FULL', message: 'This session is fully enrolled' });
    }
  }

  // Execute in a transaction: payment → enrollment row
  const enrollment = await withTransaction(async (client) => {
    // Process payment first
    const charge = await processPayment({
      amount: Math.round(parseFloat(session.enrollment_fee) * 100), // cents
      currency: 'usd',
      paymentMethodId: payment_method_id,
      description: `LearnFlow enrollment: ${session.name}`,
      idempotencyKey: idempotency_key,
    });

    // Create enrollment row
    const result = await client.query(
      `INSERT INTO enrollments
         (user_id, session_id, status, amount_paid, payment_ref, stripe_charge_id, idempotency_key, expires_at)
       VALUES ($1, $2, 'active', $3, $4, $5, $6,
               (SELECT end_date + INTERVAL '1 day - 1 second' FROM sessions WHERE id = $2))
       RETURNING *`,
      [userId, session_id, session.enrollment_fee, charge.id, charge.id, idempotency_key]
    );

    return result.rows[0];
  });

  // Send confirmation email (non-blocking)
  sendEmail({
    to: req.user.email,
    subject: 'Enrollment confirmed — LearnFlow',
    template: 'enrollment_confirmation',
    data: { session_name: session.name, expires_at: enrollment.expires_at },
  }).catch(() => {});

  res.status(201).json(enrollment);
});

// GET /api/v1/sessions/:session_id/enrollment/status — check user's enrollment
const getEnrollmentStatus = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT e.*, s.name AS session_name, s.end_date
     FROM enrollments e
     JOIN sessions s ON s.id = e.session_id
     WHERE e.user_id = $1 AND e.session_id = $2`,
    [req.user.id, req.params.session_id]
  );

  if (!result.rows.length) {
    return res.status(404).json({ error: 'NOT_ENROLLED', message: 'No enrollment found for this session' });
  }

  const enrollment = result.rows[0];
  res.json({
    ...enrollment,
    session_header: enrollment.status === 'expired' ? 'expired' : 'active',
  });
});

module.exports = { enrollInSession, getEnrollmentStatus, enrollValidators };
