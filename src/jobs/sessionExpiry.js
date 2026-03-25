const cron = require('node-cron');
const { query } = require('../config/database');
const { sendEmail } = require('./emailService');
const logger = require('../config/logger');

// Expire sessions and their enrollments
const expireSessionsJob = async () => {
  try {
    logger.info('[CRON] Running session expiry job...');

    // Find sessions that should be expired
    const expiredSessions = await query(
      `UPDATE sessions
       SET status = 'expired', updated_at = NOW()
       WHERE status = 'active' AND end_date < CURRENT_DATE
       RETURNING id, name, admin_id`
    );

    if (!expiredSessions.rows.length) {
      logger.info('[CRON] No sessions to expire');
      return;
    }

    for (const session of expiredSessions.rows) {
      // Expire all active enrollments in this session
      const expiredEnrollments = await query(
        `UPDATE enrollments
         SET status = 'expired'
         WHERE session_id = $1 AND status = 'active'
         RETURNING user_id`,
        [session.id]
      );

      logger.info(`[CRON] Expired session "${session.name}" — ${expiredEnrollments.rows.length} enrollments affected`);

      // Notify each affected user
      for (const enrollment of expiredEnrollments.rows) {
        const userResult = await query('SELECT email FROM users WHERE id = $1', [enrollment.user_id]);
        if (userResult.rows.length) {
          sendEmail({
            to: userResult.rows[0].email,
            template: 'session_expired',
            data: { session_name: session.name },
          }).catch(() => {});
        }
      }

      // Notify the admin whose session just expired
      const adminResult = await query('SELECT email FROM users WHERE id = $1', [session.admin_id]);
      if (adminResult.rows.length) {
        sendEmail({
          to: adminResult.rows[0].email,
          subject: `Your session "${session.name}" has expired`,
          html: `<p>Your session <strong>${session.name}</strong> has ended. Contact the superadmin to create a new session.</p>`,
        }).catch(() => {});
      }
    }
  } catch (err) {
    logger.error('[CRON] Session expiry job failed:', err);
  }
};

// Send 7-day and 3-day warning emails
const sessionWarningJob = async () => {
  try {
    for (const daysRemaining of [7, 3]) {
      const targetDate = new Date();
      targetDate.setDate(targetDate.getDate() + daysRemaining);
      const dateStr = targetDate.toISOString().split('T')[0];

      const sessions = await query(
        `SELECT s.id, s.name, s.admin_id FROM sessions s
         WHERE s.status = 'active' AND s.end_date::text = $1`,
        [dateStr]
      );

      for (const session of sessions.rows) {
        // Warn admin
        const adminResult = await query('SELECT email FROM users WHERE id = $1', [session.admin_id]);
        if (adminResult.rows.length) {
          sendEmail({
            to: adminResult.rows[0].email,
            template: 'admin_expiry_warning',
            data: { session_name: session.name, days_remaining: daysRemaining },
          }).catch(() => {});
        }

        // Warn enrolled users
        const enrolled = await query(
          `SELECT u.email FROM enrollments e
           JOIN users u ON u.id = e.user_id
           WHERE e.session_id = $1 AND e.status = 'active'`,
          [session.id]
        );

        for (const u of enrolled.rows) {
          sendEmail({
            to: u.email,
            template: 'session_expiry_warning',
            data: { session_name: session.name, days_remaining: daysRemaining },
          }).catch(() => {});
        }
      }
    }
  } catch (err) {
    logger.error('[CRON] Session warning job failed:', err);
  }
};

const startCronJobs = () => {
  // Run expiry check every hour
  cron.schedule('0 * * * *', expireSessionsJob);

  // Run warning emails daily at 9am UTC
  cron.schedule('0 9 * * *', sessionWarningJob);

  logger.info('[CRON] Cron jobs scheduled');

  // Run once on startup to catch any missed expirations
  expireSessionsJob();
};

module.exports = { startCronJobs, expireSessionsJob };
