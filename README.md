- Created: 2026-03-24T17:44:31Z
- [x] Architecture Design ([docs/architecture.md](docs/architecture.md))
- [x] Database Design ([docs/database.md](docs/database.md))
- [x] API Design Specs ([docs/api_design.md](docs/api_design.md))
- [x] 10 Edge Cases Documented ([docs/architecture.md#4-edge-cases--solutions](docs/architecture.md#4-edge-cases--solutions))

---

## Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 18+ |
| Framework | Express 4 |
| Database | PostgreSQL 14+ |
| Auth | JWT (jsonwebtoken) |
| Payments | Stripe |
| Email | Nodemailer (SMTP) |
| Scheduling | node-cron |
| Testing | Jest + Supertest |
| Logging | Winston |

---

## Project Structure

```
learnflow/
├── src/
│   ├── app.js                  # Express app + route wiring
│   ├── config/
│   │   ├── database.js         # pg Pool + withTransaction helper
│   │   └── logger.js           # Winston logger
│   ├── controllers/
│   │   ├── authController.js   # register, login, me
│   │   ├── userController.js   # profile, user management
│   │   ├── sessionController.js# create/list/cancel sessions
│   │   ├── enrollmentController.js  # self-pay enrollment
│   │   ├── organizationController.js# org creation + sponsorships
│   │   └── contentController.js# videos, quizzes, daily access
│   ├── middleware/
│   │   ├── auth.js             # JWT auth, role guards, enrollment checks
│   │   ├── errorHandler.js     # global error handler + asyncHandler
│   │   └── rateLimiter.js      # express-rate-limit configs
│   ├── routes/
│   │   ├── auth.js
│   │   ├── users.js
│   │   ├── sessions.js
│   │   ├── enrollments.js
│   │   ├── organizations.js
│   │   └── content.js
│   ├── services/
│   │   ├── paymentService.js   # Stripe integration + webhook
│   │   └── emailService.js     # nodemailer + templates
│   └── jobs/
│       └── sessionExpiry.js    # cron: expire sessions + send emails
├── migrations/
│   ├── migrate.js              # run to create all tables
│   └── seed.js                 # creates superadmin account
├── tests/
│   ├── auth.test.js
│   ├── enrollment.test.js
│   └── content.test.js
├── .env.example
├── package.json
└── README.md
```

---

## Quick Start

### 1. Prerequisites
- Node.js 18+
- PostgreSQL 14+

### 2. Install dependencies
```bash
cd learnflow
npm install
```

### 3. Configure environment
```bash
cp .env.example .env
# Fill in your DB credentials, JWT secret, Stripe keys, SMTP config
```

### 4. Create database
```sql
CREATE DATABASE learnflow;
```

### 5. Run migrations
```bash
npm run migrate
```

### 6. Seed superadmin
```bash
npm run seed
# Creates: superadmin@learnflow.com / SuperSecure@123 (or from .env)
```

### 7. Start the server
```bash
npm run dev    # development (nodemon)
npm start      # production
```

---

## API Reference

Base URL: `http://localhost:3000/api/v1`

### Authentication
All protected routes require: `Authorization: Bearer <token>`

---

### Auth
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/auth/register` | — | Register new user |
| POST | `/auth/login` | — | Login, returns JWT |
| GET | `/auth/me` | User | Get current user |

### Users
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| PUT | `/users/me/profile` | User | Complete profile (requires active session) |
| GET | `/users/me/enrollments` | User | List own enrollments |
| GET | `/users/me/history` | User | Content access + quiz scores |
| GET | `/users` | Admin+ | List all users |
| POST | `/users/admin` | Superadmin | Create admin account |
| PATCH | `/users/:id/deactivate` | Superadmin | Deactivate user |

### Sessions
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/sessions` | Superadmin | Create session (assign to admin) |
| GET | `/sessions` | Optional | List sessions |
| GET | `/sessions/:id` | User | Get session detail |
| PATCH | `/sessions/:id/cancel` | Superadmin | Cancel session |
| GET | `/sessions/:id/enrollments` | Admin+ | List session enrollments |

### Enrollments
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/sessions/:id/enroll` | User | Enroll + pay for session |
| GET | `/sessions/:id/enrollment/status` | User | Check enrollment status |

### Content
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/sessions/:id/content` | User | List content (URL only if enrolled) |
| POST | `/sessions/:id/content` | Admin | Create video or quiz |
| POST | `/sessions/:id/content/:cid/access` | Enrolled User | Log video access (1/day limit) |
| POST | `/sessions/:id/content/:cid/submit` | Enrolled User | Submit quiz answers |

### Organizations
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/organizations` | Superadmin | Create organization |
| GET | `/organizations` | Superadmin | List all organizations |
| GET | `/organizations/:id` | Superadmin | Get org + sponsorships |
| POST | `/organizations/:id/sponsor` | Superadmin | Sponsor a user into a session |

---

## Key Design Decisions

### Daily content limits
Enforced at the **database level** using a UNIQUE constraint:
```sql
UNIQUE(user_id, content_type, session_id, accessed_date)
```
The first INSERT succeeds; a second returns a `23505` unique violation → API returns `429`. No application-level locking, no race conditions.

### Payment + enrollment atomicity
Both payment and enrollment row creation happen inside a **database transaction**. If the DB insert fails after a successful Stripe charge, the transaction rolls back. A Stripe webhook reconciliation job catches any orphaned charges and refunds them.

### Session expiry
A cron job runs every hour and updates sessions where `end_date < CURRENT_DATE` to `expired`, then cascades the status to all active enrollments. A second cron runs daily at 9am UTC to send 7-day and 3-day warning emails.

### Historical data preservation
Enrollment rows are **never deleted** — only their `status` field changes. All `user_content_access` and `quiz_submissions` records are permanent. Users always have read access to past session data via `/me/history`.

### Idempotency
Payment endpoints accept an optional `idempotency_key`. If a request with the same key is received twice, the existing enrollment is returned without re-charging. The key is stored in the `enrollments` table with a UNIQUE constraint.

---

## Running Tests
```bash
npm test
```

Tests use mocked DB and payment service — no live database required.

---

## Environment Variables

| Variable | Description |
|---|---|
| `PORT` | Server port (default 3000) |
| `DB_HOST / DB_PORT / DB_NAME / DB_USER / DB_PASSWORD` | PostgreSQL connection |
| `JWT_SECRET` | Min 32 character secret for signing JWTs |
| `JWT_EXPIRES_IN` | Token expiry (default `7d`) |
| `STRIPE_SECRET_KEY` | Stripe secret key |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |
| `SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS` | Email config |
| `EMAIL_FROM` | Sender address |
| `SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD` | Seeded superadmin credentials |
| `ENROLLMENT_FEE` | Default enrollment fee (default `100.00`) |

---

## Stripe Webhook Setup
```bash
# In production, configure Stripe dashboard to send events to:
POST https://yourdomain.com/api/v1/webhooks/stripe

# Events to enable:
# - payment_intent.payment_failed
# - payment_intent.succeeded
```
