const { body, validationResult } = require('express-validator');
const { query, withTransaction } = require('../config/database');
const { asyncHandler } = require('../middleware/errorHandler');

// GET /api/v1/sessions/:session_id/content — list content for session
const listContent = asyncHandler(async (req, res) => {
  const { session_id } = req.params;

  // Check user's enrollment status for this session
  let enrollmentStatus = null;
  if (req.user) {
    const enrollment = await query(
      `SELECT e.status, e.expires_at FROM enrollments e
       WHERE e.user_id = $1 AND e.session_id = $2
       ORDER BY e.enrolled_at DESC LIMIT 1`,
      [req.user.id, session_id]
    );
    if (enrollment.rows.length) {
      enrollmentStatus = enrollment.rows[0].status;
    }
  }

  const content = await query(
    `SELECT id, type, title, description, order_index, duration_seconds,
            CASE WHEN $2 = true THEN s3_url ELSE NULL END AS s3_url,
            created_at
     FROM content
     WHERE session_id = $1 AND is_published = true
     ORDER BY order_index ASC`,
    [session_id, enrollmentStatus === 'active']
  );

  // For active users, include their daily access status
  if (enrollmentStatus === 'active') {
    const todayAccess = await query(
      `SELECT content_type, COUNT(*) as count
       FROM user_content_access
       WHERE user_id = $1 AND session_id = $2 AND accessed_date = CURRENT_DATE
       GROUP BY content_type`,
      [req.user.id, session_id]
    );

    const accessMap = {};
    todayAccess.rows.forEach((r) => { accessMap[r.content_type] = parseInt(r.count); });

    return res.json({
      content: content.rows,
      enrollment_status: enrollmentStatus,
      daily_access: {
        video_watched_today: (accessMap.video || 0) >= 1,
        quiz_attempted_today: (accessMap.quiz || 0) >= 1,
      },
    });
  }

  res.json({ content: content.rows, enrollment_status: enrollmentStatus });
});

// POST /api/v1/sessions/:session_id/content/:content_id/access — log video access
const accessContent = asyncHandler(async (req, res) => {
  const { session_id, content_id } = req.params;
  const userId = req.user.id;

  // Verify content belongs to session
  const contentResult = await query(
    'SELECT * FROM content WHERE id = $1 AND session_id = $2 AND is_published = true',
    [content_id, session_id]
  );
  if (!contentResult.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Content not found' });
  }

  const content = contentResult.rows[0];

  // Attempt to insert daily access record (UNIQUE constraint enforces 1/day)
  try {
    await query(
      `INSERT INTO user_content_access (user_id, content_id, session_id, content_type, accessed_date)
       VALUES ($1, $2, $3, $4, CURRENT_DATE)`,
      [userId, content_id, session_id, content.type]
    );
  } catch (err) {
    if (err.code === '23505') {
      // Already accessed today — but still return content (just can't "access new" today)
      return res.status(429).json({
        error: 'DAILY_LIMIT_REACHED',
        message: `You have already accessed a ${content.type} today. Come back tomorrow!`,
        resets_at: 'midnight UTC',
      });
    }
    throw err;
  }

  // Return content with URL
  const fullContent = await query(
    'SELECT * FROM content WHERE id = $1',
    [content_id]
  );

  res.json({
    content: fullContent.rows[0],
    access_granted: true,
    accessed_at: new Date().toISOString(),
  });
});

// POST /api/v1/sessions/:session_id/content/:content_id/submit — submit quiz answers
const submitQuiz = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { session_id, content_id } = req.params;
  const { answers } = req.body; // Array of { question_id, selected_option }
  const userId = req.user.id;

  // Verify it's a quiz
  const contentResult = await query(
    "SELECT * FROM content WHERE id = $1 AND session_id = $2 AND type = 'quiz' AND is_published = true",
    [content_id, session_id]
  );
  if (!contentResult.rows.length) {
    return res.status(404).json({ error: 'NOT_FOUND', message: 'Quiz not found' });
  }

  // Fetch questions
  const questionsResult = await query(
    'SELECT * FROM quiz_questions WHERE content_id = $1 ORDER BY order_index',
    [content_id]
  );

  const questions = questionsResult.rows;
  if (!questions.length) {
    return res.status(400).json({ error: 'NO_QUESTIONS', message: 'This quiz has no questions' });
  }

  // Calculate score
  let correct = 0;
  const gradedAnswers = answers.map((ans) => {
    const question = questions.find((q) => q.id === ans.question_id);
    if (!question) return { ...ans, correct: false };
    const isCorrect = question.correct_option === ans.selected_option;
    if (isCorrect) correct++;
    return { ...ans, correct: isCorrect, correct_option: question.correct_option };
  });

  // Save submission (not unique — user can retake, all attempts saved)
  const submission = await query(
    `INSERT INTO quiz_submissions (user_id, content_id, session_id, answers, score, total_questions)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, score, total_questions, submitted_at`,
    [userId, content_id, session_id, JSON.stringify(gradedAnswers), correct, questions.length]
  );

  // Log daily access (may already be logged from access step — ignore unique violation)
  try {
    await query(
      `INSERT INTO user_content_access (user_id, content_id, session_id, content_type, accessed_date)
       VALUES ($1, $2, $3, 'quiz', CURRENT_DATE)`,
      [userId, content_id, session_id]
    );
  } catch (err) {
    if (err.code !== '23505') throw err;
  }

  res.json({
    submission_id: submission.rows[0].id,
    score: correct,
    total_questions: questions.length,
    percentage: Math.round((correct / questions.length) * 100),
    graded_answers: gradedAnswers,
    submitted_at: submission.rows[0].submitted_at,
  });
});

// POST /api/v1/sessions/:session_id/content — Admin creates content
const createContent = asyncHandler(async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({ error: 'VALIDATION_ERROR', errors: errors.array() });
  }

  const { session_id } = req.params;
  const { type, title, description, s3_url, duration_seconds, order_index, questions } = req.body;

  // Verify admin owns this session
  const sessionCheck = await query(
    "SELECT id FROM sessions WHERE id = $1 AND admin_id = $2 AND status = 'active'",
    [session_id, req.user.id]
  );
  if (!sessionCheck.rows.length && req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'You do not own this session' });
  }

  const contentResult = await withTransaction(async (client) => {
    const c = await client.query(
      `INSERT INTO content (session_id, type, title, description, s3_url, duration_seconds, order_index)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [session_id, type, title, description, s3_url, duration_seconds, order_index || 0]
    );

    if (type === 'quiz' && questions && questions.length) {
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i];
        await client.query(
          `INSERT INTO quiz_questions (content_id, question, options, correct_option, order_index)
           VALUES ($1, $2, $3, $4, $5)`,
          [c.rows[0].id, q.question, JSON.stringify(q.options), q.correct_option, i]
        );
      }
    }

    return c.rows[0];
  });

  res.status(201).json(contentResult);
});

const submitValidators = [
  body('answers').isArray({ min: 1 }).withMessage('Answers array required'),
  body('answers.*.question_id').isUUID(),
  body('answers.*.selected_option').isInt({ min: 0 }),
];

const contentValidators = [
  body('type').isIn(['video', 'quiz']).withMessage('Type must be video or quiz'),
  body('title').trim().isLength({ min: 2, max: 300 }),
  body('s3_url').optional().isURL(),
];

module.exports = {
  listContent,
  accessContent,
  submitQuiz,
  createContent,
  submitValidators,
  contentValidators,
};
