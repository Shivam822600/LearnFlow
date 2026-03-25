const router = require('express').Router();
const { register, login, me, registerValidators, loginValidators } = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { authLimiter, registrationLimiter } = require('../middleware/rateLimiter');

router.post('/register', registrationLimiter, registerValidators, register);
router.post('/login', authLimiter, loginValidators, login);
router.get('/me', authenticate, me);

module.exports = router;
