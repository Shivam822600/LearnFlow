const router = require('express').Router();
const {
  createSession,
  listSessions,
  getSession,
  cancelSession,
  getSessionEnrollments,
  sessionValidators,
} = require('../controllers/sessionController');
const {
  authenticate,
  requireRole,
} = require('../middleware/auth');

// Public (with optional auth for enriched response)
router.get('/', (req, res, next) => {
  // Try to authenticate but don't fail if no token
  const authHeader = req.headers.authorization;
  if (authHeader) {
    return require('../middleware/auth').authenticate(req, res, next);
  }
  next();
}, listSessions);

router.get('/:id', authenticate, getSession);

// Superadmin only
router.post('/', authenticate, requireRole('superadmin'), sessionValidators, createSession);
router.patch('/:id/cancel', authenticate, requireRole('superadmin'), cancelSession);

// Admin+ — view enrollments for a session
router.get('/:id/enrollments', authenticate, requireRole('superadmin', 'admin'), getSessionEnrollments);

module.exports = router;
