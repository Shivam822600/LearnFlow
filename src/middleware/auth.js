const jwt = require('jsonwebtoken');
const { query } = require('../config/database');

const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Fetch fresh user data on each request
    const result = await query(
      'SELECT id, email, role, profile_completed, is_active FROM users WHERE id = $1',
      [decoded.user_id]
    );

    if (!result.rows.length || !result.rows[0].is_active) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'User not found or inactive' });
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'TOKEN_EXPIRED', message: 'Token has expired' });
    }
    return res.status(401).json({ error: 'INVALID_TOKEN', message: 'Invalid token' });
  }
};

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({
      error: 'FORBIDDEN',
      message: `This action requires one of the following roles: ${roles.join(', ')}`,
    });
  }
  next();
};

const requireProfileComplete = (req, res, next) => {
  if (!req.user.profile_completed) {
    return res.status(403).json({
      error: 'PROFILE_INCOMPLETE',
      message: 'Please complete your profile before proceeding',
    });
  }
  next();
};

// Checks that at least one active session exists (for profile completion gate)
const requireActiveSession = async (req, res, next) => {
  try {
    const result = await query(
      "SELECT id FROM sessions WHERE status = 'active' AND end_date >= CURRENT_DATE LIMIT 1"
    );
    if (!result.rows.length) {
      return res.status(403).json({
        error: 'NO_ACTIVE_SESSION',
        message: 'Profile completion requires an active session. Please check back soon.',
      });
    }
    next();
  } catch (err) {
    next(err);
  }
};

// Checks user has an active enrollment in any current active session
const requireActiveEnrollment = async (req, res, next) => {
  try {
    const sessionId = req.params.session_id || req.body.session_id;
    const result = await query(
      `SELECT e.id FROM enrollments e
       JOIN sessions s ON s.id = e.session_id
       WHERE e.user_id = $1
         AND e.session_id = $2
         AND e.status = 'active'
         AND s.status = 'active'
         AND e.expires_at > NOW()`,
      [req.user.id, sessionId]
    );
    if (!result.rows.length) {
      return res.status(403).json({
        error: 'NOT_ENROLLED',
        message: 'You must be actively enrolled in this session to access content',
      });
    }
    next();
  } catch (err) {
    next(err);
  }
};

module.exports = {
  authenticate,
  requireRole,
  requireProfileComplete,
  requireActiveSession,
  requireActiveEnrollment,
};
