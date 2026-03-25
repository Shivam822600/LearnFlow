const logger = require('../config/logger');

const errorHandler = (err, req, res, next) => {
  logger.error({
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    user: req.user?.id,
  });

  // Postgres unique violation
  if (err.code === '23505') {
    return res.status(409).json({
      error: 'CONFLICT',
      message: 'A record with this data already exists',
      detail: err.detail,
    });
  }

  // Postgres foreign key violation
  if (err.code === '23503') {
    return res.status(400).json({
      error: 'INVALID_REFERENCE',
      message: 'Referenced record does not exist',
    });
  }

  // Stripe errors
  if (err.type === 'StripeCardError') {
    return res.status(402).json({
      error: 'PAYMENT_FAILED',
      message: err.message,
    });
  }

  if (err.statusCode) {
    return res.status(err.statusCode).json({
      error: err.code || 'ERROR',
      message: err.message,
    });
  }

  res.status(500).json({
    error: 'INTERNAL_SERVER_ERROR',
    message: process.env.NODE_ENV === 'production' ? 'Something went wrong' : err.message,
  });
};

// Wrap async route handlers to forward errors
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { errorHandler, asyncHandler };
