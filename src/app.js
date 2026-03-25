require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const logger = require('./config/logger');
const { errorHandler } = require('./middleware/errorHandler');
const { defaultLimiter } = require('./middleware/rateLimiter');
const { handleWebhook } = require('./services/paymentService');
const { startCronJobs } = require('./jobs/sessionExpiry');

// Route imports
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const sessionRoutes = require('./routes/sessions');
const enrollmentRoutes = require('./routes/enrollments');
const organizationRoutes = require('./routes/organizations');
const contentRoutes = require('./routes/content');

const app = express();

// ── Security & utility middleware ──────────────────────────────────
app.use(helmet());
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(morgan('combined', { stream: { write: (msg) => logger.info(msg.trim()) } }));
app.use(defaultLimiter);

// ── Stripe webhook (raw body required — must come before json parser) ──
app.post(
  '/api/v1/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  handleWebhook
);

// ── Body parsers ────────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// ── Health check ────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'learnflow-api',
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV,
  });
});

// ── API routes ──────────────────────────────────────────────────────
const API = '/api/v1';

app.use(`${API}/auth`, authRoutes);
app.use(`${API}/users`, userRoutes);
app.use(`${API}/sessions`, sessionRoutes);
app.use(`${API}/sessions/:session_id/enroll`, enrollmentRoutes);
app.use(`${API}/sessions/:session_id/content`, contentRoutes);
app.use(`${API}/organizations`, organizationRoutes);

// ── 404 handler ─────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    error: 'NOT_FOUND',
    message: `Route ${req.method} ${req.path} not found`,
  });
});

// ── Global error handler ─────────────────────────────────────────────
app.use(errorHandler);

// ── Start server ─────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;

if (require.main === module) {
  app.listen(PORT, () => {
    logger.info(`LearnFlow API running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);
    startCronJobs();
  });
}

module.exports = app; // Export for testing
