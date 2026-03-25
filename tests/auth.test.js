const request = require('supertest');
const app = require('../src/app');

// Mock DB and payment service for unit tests
jest.mock('../src/config/database', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  pool: { on: jest.fn(), end: jest.fn() },
}));

jest.mock('../src/services/paymentService', () => ({
  processPayment: jest.fn(),
  refundPayment: jest.fn(),
  handleWebhook: (req, res) => res.json({ received: true }),
}));

jest.mock('../src/services/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue(true),
}));

const { query } = require('../src/config/database');
const bcrypt = require('bcryptjs');

describe('Auth API', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('POST /api/v1/auth/register', () => {
    it('creates a new user and returns a token', async () => {
      query.mockResolvedValueOnce({
        rows: [{
          id: 'test-uuid',
          email: 'test@example.com',
          role: 'user',
          profile_completed: false,
          created_at: new Date(),
        }],
      });

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'test@example.com', password: 'SecurePass1' });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('token');
      expect(res.body.email).toBe('test@example.com');
      expect(res.body.role).toBe('user');
    });

    it('returns 422 for weak password', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'test@example.com', password: 'weak' });

      expect(res.status).toBe(422);
      expect(res.body.error).toBe('VALIDATION_ERROR');
    });

    it('returns 422 for invalid email', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'not-an-email', password: 'SecurePass1' });

      expect(res.status).toBe(422);
    });

    it('returns 409 for duplicate email', async () => {
      const dupError = new Error('duplicate key');
      dupError.code = '23505';
      dupError.detail = 'Key (email)=(test@example.com) already exists.';
      query.mockRejectedValueOnce(dupError);

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'test@example.com', password: 'SecurePass1' });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('CONFLICT');
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('returns token on valid credentials', async () => {
      const hash = await bcrypt.hash('SecurePass1', 10);
      query.mockResolvedValueOnce({
        rows: [{
          id: 'test-uuid',
          email: 'user@example.com',
          password_hash: hash,
          role: 'user',
          profile_completed: true,
          is_active: true,
        }],
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'user@example.com', password: 'SecurePass1' });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('token');
    });

    it('returns 401 for wrong password', async () => {
      const hash = await bcrypt.hash('CorrectPass1', 10);
      query.mockResolvedValueOnce({
        rows: [{
          id: 'test-uuid',
          email: 'user@example.com',
          password_hash: hash,
          role: 'user',
          is_active: true,
        }],
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'user@example.com', password: 'WrongPass1' });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe('INVALID_CREDENTIALS');
    });

    it('returns 401 for non-existent user', async () => {
      query.mockResolvedValueOnce({ rows: [] });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'ghost@example.com', password: 'SecurePass1' });

      expect(res.status).toBe(401);
    });
  });

  describe('GET /api/v1/auth/me', () => {
    it('returns 401 without token', async () => {
      const res = await request(app).get('/api/v1/auth/me');
      expect(res.status).toBe(401);
    });

    it('returns user data with valid token', async () => {
      const jwt = require('jsonwebtoken');
      process.env.JWT_SECRET = 'test_secret_key_that_is_long_enough_32ch';
      const token = jwt.sign({ user_id: 'test-uuid', role: 'user' }, process.env.JWT_SECRET);

      // Mock authenticate query + me query
      query
        .mockResolvedValueOnce({ rows: [{ id: 'test-uuid', role: 'user', is_active: true, profile_completed: true }] })
        .mockResolvedValueOnce({ rows: [{ id: 'test-uuid', email: 'user@example.com', role: 'user' }] });

      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe('test-uuid');
    });
  });
});
