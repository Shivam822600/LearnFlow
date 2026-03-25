const router = require('express').Router();
const {
  createOrganization,
  listOrganizations,
  getOrganization,
  sponsorUser,
  orgValidators,
  sponsorValidators,
} = require('../controllers/organizationController');
const { authenticate, requireRole } = require('../middleware/auth');

router.post('/', authenticate, requireRole('superadmin'), orgValidators, createOrganization);
router.get('/', authenticate, requireRole('superadmin'), listOrganizations);
router.get('/:org_id', authenticate, requireRole('superadmin'), getOrganization);
router.post('/:org_id/sponsor', authenticate, requireRole('superadmin'), sponsorValidators, sponsorUser);

module.exports = router;
