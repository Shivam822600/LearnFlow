# Session Lifecycle Strategy — LearnFlow

This document details how LearnFlow manages the lifecycle of sessions, user access, and data preservation.

## 1. Active vs. Expired Sessions
Sessions are the primary container for learning content. 
- **Active**: A session is active if its `start_date` has passed, it is within its 30-day window, and its status is set to `active`.
- **Expired**: After exactly 30 days from the `start_date`, a background job (`src/jobs/sessionExpiry.js`) marks the session as `expired`.
- **Cancelled**: Superadmins can manually cancel a session if needed.

## 2. User Access Control After Expiry
Access is strictly gated by the enrollment expiration date:
- **During Session**: Users have full access to watch 1 video and attempt 1 quiz daily.
- **After Expiry**: 
    - Content URLs (S3) are hidden from the API response.
    - Users can still view their **Scores** and **Access History**.
    - Users cannot "Attempt" new quizzes or "Access" new videos.
    - This is enforced via `requireActiveEnrollment` middleware which checks `e.expires_at > NOW()`.

## 3. Re-enrollment Without Data Loss
LearnFlow preserves historical data across multiple enrollments:
- **Permanent Records**: All `quiz_submissions` and `user_content_access` logs are tied to `user_id` and `session_id`.
- **New Sessions**: When a user enrolls in a new session (after a previous one expires), a new row is created in the `enrollments` table.
- **Data Integrity**: Foreign keys use `ON DELETE RESTRICT` to ensure that historical performance data remains even if a user is no longer actively enrolled.

## 4. "No Active Admin" Scenario
The MVP requires an active admin session for new users to complete their profiles:
- **Gatekeeper**: The `requireActiveSession` middleware prevents `PUT /api/v1/users/me/profile` if no sessions are currently marked as `active`.
- **User Experience**: Users receive a `403 NO_ACTIVE_SESSION` error, notifying them to wait for the next cohort/session to begin.
- **Rationale**: This ensures that users only enter the system when there is an Admin available to provide content and support.
