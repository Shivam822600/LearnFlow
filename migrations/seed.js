require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/database');
const logger = require('../src/config/logger');

async function seed() {
  try {
    const email = process.env.SUPERADMIN_EMAIL || 'superadmin@learnflow.com';
    const password = process.env.SUPERADMIN_PASSWORD || 'SuperSecure@123';
    const hash = await bcrypt.hash(password, 12);

    await pool.query(
      `INSERT INTO users (email, password_hash, role, full_name, profile_completed)
       VALUES ($1, $2, 'superadmin', 'Super Admin', true)
       ON CONFLICT (email) DO NOTHING`,
      [email, hash]
    );

    logger.info(`Superadmin seeded: ${email}`);
    process.exit(0);
  } catch (err) {
    logger.error('Seed failed:', err);
    process.exit(1);
  }
}

seed();
