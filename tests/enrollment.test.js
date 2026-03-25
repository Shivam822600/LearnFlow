const request = require('supertest');
const app = require('../src/app');
const jwt = require('jsonwebtoken');

jest.mock('../src/config/database', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  pool: { on: jest.fn(), end: jest.fn() },
}));

jest.mock('../src/services/paymentService', () => ({
  processPayment: jest.fn().mockResolvedValue({ id: 'ch_test_123', status: 'succeeded' }),
  refundPayment: jest.fn(),
  handleWebhook: (req, res) => res.json({ received: true }),
}));

jest.mock('../src/services/emailService', () => ({
  sendEmail: jest.fn().mockResolvedValue(true),
}));

const { query, withTransaction } = require('../src/config/database');

process.env.JWT_SECRET = 'test_secret_key_that_is_long_enough_32ch';

const makeToken = (overrides = {}) =>
  jwt.sign(
    { user_id: 'user-uuid', role: 'user', ...overrides },
    process.env.JWT_SECRET
  );

const mockUser = {
  id: 'user-uuid',
  email: 'user@example.com',
  role: 'user',
  is_active: true,
  profile_completed: true,
};

describe('Enrollment API', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('POST /api/v1/sessions/:session_id/enroll', () => {
    const SESSION_ID = 'session-uuid';
    const token = makeToken();

    it('enrolls user successfully', async () => {
      // authenticate
      query.mockResolvedValueOnce({ rows: [mockUser] });
      // idempotency check
      query.mockResolvedValueOnce({ rows: [] });
      // fetch session
      query.mockResolvedValueOnce({
        rows: [{
          id: SESSION_ID,
          name: 'Test Session',
          status: 'active',
          enrollment_fee: '100.00',
          max_enrollments: null,
        }],
      });

      withTransaction.mockResolvedValueOnce({
        id: 'enroll-uuid',
        user_id: 'user-uuid',
        session_id: SESSION_ID,
        status: 'active',
        amount_paid: '100.00',
        payment_ref: 'ch_test_123',
        enrolled_at: new Date(),
        expires_at: new Date(),
      });

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/enroll`)
        .set('Authorization', `Bearer ${token}`)
        .send({ payment_method_id: 'pm_test_123' });

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('active');
    });

    it('returns 400 when session is expired', async () => {
      query.mockResolvedValueOnce({ rows: [mockUser] });
      query.mockResolvedValueOnce({ rows: [] }); // idempotency
      query.mockResolvedValueOnce({ rows: [] }); // no active session found

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/enroll`)
        .set('Authorization', `Bearer ${token}`)
        .send({ payment_method_id: 'pm_test_123' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('SESSION_UNAVAILABLE');
    });

    it('returns 403 when user profile is incomplete', async () => {
      query.mockResolvedValueOnce({
        rows: [{ ...mockUser, profile_completed: false }],
      });

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/enroll`)
        .set('Authorization', `Bearer ${token}`)
        .send({ payment_method_id: 'pm_test_123' });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('PROFILE_INCOMPLETE');
    });

    it('returns 403 when role is not user', async () => {
      const adminToken = makeToken({ role: 'admin' });
      query.mockResolvedValueOnce({
        rows: [{ ...mockUser, role: 'admin' }],
      });

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/enroll`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ payment_method_id: 'pm_test_123' });

      expect(res.status).toBe(403);
    });

    it('returns 409 when session is full', async () => {
      query.mockResolvedValueOnce({ rows: [mockUser] });
      query.mockResolvedValueOnce({ rows: [] }); // idempotency
      query.mockResolvedValueOnce({
        rows: [{
          id: SESSION_ID, name: 'Full Session', status: 'active',
          enrollment_fee: '100.00', max_enrollments: 2,
        }],
      });
      query.mockResolvedValueOnce({ rows: [{ count: '2' }] }); // enrollment count

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/enroll`)
        .set('Authorization', `Bearer ${token}`)
        .send({ payment_method_id: 'pm_test_123' });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('SESSION_FULL');
    });

    it('returns existing enrollment on duplicate idempotency key', async () => {
      query.mockResolvedValueOnce({ rows: [mockUser] });
      query.mockResolvedValueOnce({
        rows: [{
          id: 'existing-enroll-uuid',
          status: 'active',
          amount_paid: '100.00',
        }],
      });

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/enroll`)
        .set('Authorization', `Bearer ${token}`)
        .send({ payment_method_id: 'pm_test_123', idempotency_key: 'key-abc' });

      expect(res.status).toBe(200);
      expect(res.body.duplicate).toBe(true);
    });
  });
});
