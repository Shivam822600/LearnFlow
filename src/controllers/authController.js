const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const { query } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler');

const generateToken = (user) =>
  jwt.sign(
    { user_id: user.id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );

// Validators
const registerValidators = [
  body('email').isEmail().normalizeEmail().withMessage('Valid email required'),
  body('password')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Z]/).withMessage('Password must contain an uppercase letter')
    .matches(/[0-9]/).withMessage('Password must contain a number'),
];

const loginValidators = [
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty(),
];

// POST /api/v1/auth/register
const register = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { email, password } = req.body;
  const passwordHash = await bcrypt.hash(password, 12);

  const result = await query(
    `INSERT INTO users (email, password_hash, role)
     VALUES ($1, $2, 'user')
     RETURNING id, email, role, profile_completed, created_at`,
    [email, passwordHash]
  );

  const user = result.rows[0];
  const token = generateToken(user);

  res.status(201).json({
    user_id: user.id,
    email: user.email,
    role: user.role,
    profile_completed: user.profile_completed,
    token,
  });
});

// POST /api/v1/auth/login
const login = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { email, password } = req.body;
  const result = await query(
    'SELECT id, email, password_hash, role, profile_completed, is_active FROM users WHERE email = $1',
    [email]
  );

  const user = result.rows[0];
  if (!user || !user.is_active) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
  }

  const passwordMatch = await bcrypt.compare(password, user.password_hash);
  if (!passwordMatch) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
  }

  const token = generateToken(user);
  res.json({
    user_id: user.id,
    email: user.email,
    role: user.role,
    profile_completed: user.profile_completed,
    token,
  });
});

// GET /api/v1/auth/me
const me = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT id, email, role, full_name, phone, date_of_birth, bio, timezone,
            profile_completed, created_at
     FROM users WHERE id = $1`,
    [req.user.id]
  );
  res.json(result.rows[0]);
});

module.exports = { register, login, me, registerValidators, loginValidators };
