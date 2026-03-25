const request = require('supertest');
const app = require('../src/app');
const jwt = require('jsonwebtoken');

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
process.env.JWT_SECRET = 'test_secret_key_that_is_long_enough_32ch';

const token = jwt.sign({ user_id: 'user-uuid', role: 'user' }, process.env.JWT_SECRET);

const mockUser = {
  id: 'user-uuid',
  email: 'user@example.com',
  role: 'user',
  is_active: true,
  profile_completed: true,
};

const SESSION_ID = 'session-uuid';
const CONTENT_ID = 'content-uuid';

describe('Content Access API', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('POST /api/v1/sessions/:session_id/content/:content_id/access', () => {
    const setupActiveEnrollment = () => {
      query
        .mockResolvedValueOnce({ rows: [mockUser] })                   // authenticate
        .mockResolvedValueOnce({ rows: [{ id: 'enroll-uuid' }] });     // requireActiveEnrollment
    };

    it('grants access to video successfully', async () => {
      setupActiveEnrollment();
      // fetch content
      query.mockResolvedValueOnce({
        rows: [{ id: CONTENT_ID, type: 'video', title: 'Intro Video', session_id: SESSION_ID }],
      });
      // insert daily access record (success)
      query.mockResolvedValueOnce({ rows: [] });
      // fetch full content for response
      query.mockResolvedValueOnce({
        rows: [{ id: CONTENT_ID, type: 'video', title: 'Intro Video', s3_url: 'https://s3.example.com/video.mp4' }],
      });

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/content/${CONTENT_ID}/access`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.access_granted).toBe(true);
    });

    it('returns 429 when daily video limit reached', async () => {
      setupActiveEnrollment();
      query.mockResolvedValueOnce({
        rows: [{ id: CONTENT_ID, type: 'video', title: 'Intro Video', session_id: SESSION_ID }],
      });

      // Simulate unique constraint violation (already accessed today)
      const uniqueErr = new Error('duplicate key value violates unique constraint');
      uniqueErr.code = '23505';
      query.mockRejectedValueOnce(uniqueErr);

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/content/${CONTENT_ID}/access`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(429);
      expect(res.body.error).toBe('DAILY_LIMIT_REACHED');
    });

    it('returns 403 when not enrolled', async () => {
      query
        .mockResolvedValueOnce({ rows: [mockUser] })   // authenticate
        .mockResolvedValueOnce({ rows: [] });            // no active enrollment

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/content/${CONTENT_ID}/access`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('NOT_ENROLLED');
    });

    it('returns 404 for content not in session', async () => {
      setupActiveEnrollment();
      query.mockResolvedValueOnce({ rows: [] }); // content not found

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/content/${CONTENT_ID}/access`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/v1/sessions/:session_id/content/:content_id/submit (quiz)', () => {
    it('grades and saves quiz submission', async () => {
      query
        .mockResolvedValueOnce({ rows: [mockUser] })
        .mockResolvedValueOnce({ rows: [{ id: 'enroll-uuid' }] })
        .mockResolvedValueOnce({
          rows: [{ id: CONTENT_ID, type: 'quiz', title: 'Week 1 Quiz', session_id: SESSION_ID }],
        })
        .mockResolvedValueOnce({
          rows: [
            { id: 'q1', question: 'What is 2+2?', options: ['1','2','3','4'], correct_option: 3, order_index: 0 },
            { id: 'q2', question: 'What is 3+3?', options: ['4','5','6','7'], correct_option: 2, order_index: 1 },
          ],
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'sub-uuid', score: 2, total_questions: 2, submitted_at: new Date() }],
        })
        .mockResolvedValueOnce({ rows: [] }); // daily access insert

      const res = await request(app)
        .post(`/api/v1/sessions/${SESSION_ID}/content/${CONTENT_ID}/submit`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          answers: [
            { question_id: 'q1', selected_option: 3 },
            { question_id: 'q2', selected_option: 2 },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.score).toBe(2);
      expect(res.body.percentage).toBe(100);
    });
  });
});
