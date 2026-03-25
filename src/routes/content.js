const router = require('express').Router({ mergeParams: true });
const {
  listContent,
  accessContent,
  submitQuiz,
  createContent,
  submitValidators,
  contentValidators,
} = require('../controllers/contentController');
const {
  authenticate,
  requireRole,
  requireProfileComplete,
  requireActiveEnrollment,
} = require('../middleware/auth');

// GET /api/v1/sessions/:session_id/content — list (enrollment status determines URL access)
router.get('/', authenticate, listContent);

// POST /api/v1/sessions/:session_id/content — admin creates content
router.post(
  '/',
  authenticate,
  requireRole('admin', 'superadmin'),
  contentValidators,
  createContent
);

// POST /api/v1/sessions/:session_id/content/:content_id/access — log video watch
router.post(
  '/:content_id/access',
  authenticate,
  requireProfileComplete,
  requireActiveEnrollment,
  accessContent
);

// POST /api/v1/sessions/:session_id/content/:content_id/submit — submit quiz
router.post(
  '/:content_id/submit',
  authenticate,
  requireProfileComplete,
  requireActiveEnrollment,
  submitValidators,
  submitQuiz
);

module.exports = router;
