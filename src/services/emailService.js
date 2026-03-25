const nodemailer = require('nodemailer');
const logger = require('../config/logger');

let transporter;

const getTransporter = () => {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT) || 587,
      secure: false,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return transporter;
};

const templates = {
  enrollment_confirmation: (data) => ({
    subject: 'Enrollment confirmed — LearnFlow',
    html: `
      <h2>You're enrolled!</h2>
      <p>You have successfully enrolled in <strong>${data.session_name}</strong>.</p>
      <p>Your access expires on <strong>${new Date(data.expires_at).toLocaleDateString()}</strong>.</p>
      <p>Log in to start learning: <a href="${process.env.APP_URL || 'http://localhost:3000'}">LearnFlow</a></p>
    `,
  }),
  sponsorship_notification: (data) => ({
    subject: `${data.org_name} has sponsored your enrollment`,
    html: `
      <h2>Great news!</h2>
      <p><strong>${data.org_name}</strong> has enrolled you in <strong>${data.session_name}</strong>.</p>
      <p>Log in to start learning: <a href="${process.env.APP_URL || 'http://localhost:3000'}">LearnFlow</a></p>
    `,
  }),
  session_expiry_warning: (data) => ({
    subject: `Your session ends in ${data.days_remaining} days — LearnFlow`,
    html: `
      <h2>Session ending soon</h2>
      <p>Your enrollment in <strong>${data.session_name}</strong> expires in <strong>${data.days_remaining} days</strong>.</p>
      <p>Complete your remaining content before it ends!</p>
    `,
  }),
  session_expired: (data) => ({
    subject: 'Your LearnFlow session has ended',
    html: `
      <h2>Session ended</h2>
      <p>Your enrollment in <strong>${data.session_name}</strong> has ended.</p>
      <p>Your past scores and content history remain accessible. Enroll in a new session to continue learning.</p>
    `,
  }),
  admin_expiry_warning: (data) => ({
    subject: `Admin reminder: Session ending in ${data.days_remaining} days`,
    html: `
      <h2>Session expiry reminder</h2>
      <p>Your session <strong>${data.session_name}</strong> expires in ${data.days_remaining} days.</p>
      <p>Log in to the admin panel to review enrolled users.</p>
    `,
  }),
};

const sendEmail = async ({ to, subject, template, data, html }) => {
  if (!process.env.SMTP_HOST) {
    logger.debug(`[DEV] Email skipped (no SMTP) → To: ${to}, Subject: ${subject || template}`);
    return;
  }

  try {
    const templateContent = template && templates[template] ? templates[template](data || {}) : null;
    const mailOptions = {
      from: process.env.EMAIL_FROM || 'noreply@learnflow.com',
      to,
      subject: subject || templateContent?.subject,
      html: html || templateContent?.html,
    };

    await getTransporter().sendMail(mailOptions);
    logger.info(`Email sent to ${to}`);
  } catch (err) {
    logger.error(`Email failed to ${to}:`, err.message);
    throw err;
  }
};

module.exports = { sendEmail };
