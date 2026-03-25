const router = require('express').Router();
const {
  completeProfile,
  getMyEnrollments,
  getMyHistory,
  listUsers,
  createAdmin,
  deactivateUser,
  profileValidators,
  createAdminValidators,
} = require('../controllers/userController');
const {
  authenticate,
  requireRole,
  requireActiveSession,
} = require('../middleware/auth');

// Current user routes
router.put('/me/profile', authenticate, requireActiveSession, profileValidators, completeProfile);
router.get('/me/enrollments', authenticate, getMyEnrollments);
router.get('/me/history', authenticate, getMyHistory);

// Admin management (superadmin only)
router.get('/', authenticate, requireRole('superadmin', 'admin'), listUsers);
router.post('/admin', authenticate, requireRole('superadmin'), createAdminValidators, createAdmin);
router.patch('/:id/deactivate', authenticate, requireRole('superadmin'), deactivateUser);

module.exports = router;
