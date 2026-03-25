# Edge Cases & Solutions — LearnFlow

The following 10 edge cases have been identified and addressed in the LearnFlow system architecture.

### 1. Session Overlap
**Problem**: An Admin is assigned to two overlapping 30-day sessions.
**Solution**: `sessionController.js` performs a check before session creation to ensure the target `admin_id` has no other sessions with `status = 'active'`.

### 2. Late Enrollments
**Problem**: A user enrolls on day 25 of a 30-day session. Do they get 30 days?
**Solution**: No. The `expires_at` date for an enrollment is strictly tied to the session's absolute `end_date` (generated from `start_date + 30 days`).

### 3. Payment Conflict (Stripe vs. DB)
**Problem**: Payment succeeds in Stripe, but the server crashes before saving the enrollment record.
**Solution**: Webhooks and Idempotency keys. The system uses Stripe webhooks (`handleWebhook`) to reconcile payments and an `idempotency_key` in the `enrollments` table to prevent double-charging or double-enrolling.

### 4. No Active Admin Scenario
**Problem**: A user registers when no Admin has an active session.
**Solution**: Profile completion is blocked by `requireActiveSession` middleware until a Superadmin creates an active session for an Admin.

### 5. Concurrent Daily Access
**Problem**: A user attempts to watch two videos simultaneously using two browser tabs.
**Solution**: A triple unique key constraint on `user_content_access(user_id, content_type, accessed_date)` prevents more than one log entry per type per day, even with race conditions.

### 6. Admin Token Expiry Mid-Session
**Problem**: An Admin's JWT expires while they are uploading content.
**Solution**: Standard JWT expiration handling in `auth.js` middleware returns `401 TOKEN_EXPIRED`, forcing a re-login without data loss.

### 7. Timezone Anomalies
**Problem**: A user in UTC+12 tries to get an extra video right before midnight.
**Solution**: All dates are handled as `TIMESTAMPTZ`. The daily limit check uses `CURRENT_DATE` relative to the server's time (recommended UTC) or user-specified timezone to ensure consistent 24-hour windows.

### 8. Organization Double-Sponsorship
**Problem**: An Organization tries to sponsor a user who already self-paid.
**Solution**: `organizationController.js` check: the system blocks sponsorship if an active enrollment already exists for that user and session.

### 9. Refund After Access
**Problem**: A user watches a video and then requests a refund to "gaming" the $100 fee.
**Solution**: The `enrollment_status` enum includes `refunded`. When set, the `requireActiveEnrollment` middleware immediately revokes access, and the access history remains for auditing.

### 10. Admin Deactivation
**Problem**: A Superadmin deactivates an Admin who has an active session.
**Solution**: Cascading logic. Deactivating a user (`is_active = false`) immediately fails the `authenticate` middleware, preventing the Admin from managing their session further.
