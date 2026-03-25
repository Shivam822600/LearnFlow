const logger = require('../config/logger');

// Initialize Stripe — only when key is present
let stripe;
try {
  if (process.env.STRIPE_SECRET_KEY) {
    stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  }
} catch {
  logger.warn('Stripe not initialized — STRIPE_SECRET_KEY not set');
}

/**
 * Process a payment via Stripe
 * @param {object} opts
 * @param {number} opts.amount - amount in cents
 * @param {string} opts.currency
 * @param {string} opts.paymentMethodId
 * @param {string} opts.description
 * @param {string} opts.idempotencyKey
 * @returns {Promise<{id: string, status: string}>}
 */
const processPayment = async ({ amount, currency, paymentMethodId, description, idempotencyKey }) => {
  if (!stripe) {
    // Mock response for dev/test environment
    logger.warn('Using mock payment — Stripe not configured');
    return { id: `mock_charge_${Date.now()}`, status: 'succeeded' };
  }

  const options = idempotencyKey ? { idempotencyKey } : {};

  const paymentIntent = await stripe.paymentIntents.create(
    {
      amount,
      currency,
      payment_method: paymentMethodId,
      description,
      confirm: true,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    },
    options
  );

  if (paymentIntent.status !== 'succeeded') {
    const err = new Error('Payment did not succeed');
    err.type = 'StripeCardError';
    err.statusCode = 402;
    throw err;
  }

  return { id: paymentIntent.id, status: paymentIntent.status };
};

/**
 * Refund a charge
 */
const refundPayment = async (chargeId, reason = 'duplicate') => {
  if (!stripe) {
    logger.warn('Using mock refund');
    return { id: `mock_refund_${Date.now()}`, status: 'succeeded' };
  }

  const refund = await stripe.refunds.create({ charge: chargeId, reason });
  return refund;
};

/**
 * Handle Stripe webhook events
 */
const handleWebhook = async (req, res) => {
  if (!stripe) {
    return res.json({ received: true });
  }

  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body, // Must be raw body
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    logger.error('Webhook signature verification failed:', err.message);
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  const { query } = require('../config/database');

  switch (event.type) {
    case 'payment_intent.payment_failed': {
      const pi = event.data.object;
      // Find and expire any pending enrollment with this payment ref
      await query(
        `UPDATE enrollments SET status = 'refunded'
         WHERE stripe_charge_id = $1 AND status = 'active'`,
        [pi.id]
      );
      logger.info(`Payment failed for intent ${pi.id} — enrollment rolled back`);
      break;
    }
    default:
      logger.debug(`Unhandled Stripe event: ${event.type}`);
  }

  res.json({ received: true });
};

module.exports = { processPayment, refundPayment, handleWebhook };
