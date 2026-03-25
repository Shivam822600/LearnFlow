const router = require('express').Router({ mergeParams: true });
const {
  enrollInSession,
  getEnrollmentStatus,
  enrollValidators,
} = require('../controllers/enrollmentController');
const {
  authenticate,
  requireRole,
  requireProfileComplete,
} = require('../middleware/auth');

// POST /api/v1/sessions/:session_id/enroll
router.post(
  '/',
  authenticate,
  requireRole('user'),
  requireProfileComplete,
  enrollValidators,
  enrollInSession
);

// GET /api/v1/sessions/:session_id/enrollment/status
router.get('/status', authenticate, getEnrollmentStatus);

module.exports = router;
