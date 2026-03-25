# Architecture Design — LearnFlow

This document outlines the high-level architecture and design decisions for the LearnFlow MVP.

## 1. High-level System Architecture
LearnFlow follows a **Monolithic Architecture** built on the **PERN stack** (PostgreSQL, Express, React, Node.js — with React being the intended frontend target).

- **API Layer**: Node.js with Express.
- **Business Logic**: Controllers handle the main flow, with specialized Services (Payment, Email) for external integrations.
- **Data Persistence**: PostgreSQL for relational data with complex constraints (e.g., generated columns for session timing).
- **Background Tasks**: `node-cron` for handling session expiry and email reminders.

## 2. Monolith vs. Microservices
For this MVP, a **Monolith** was chosen over Microservices for the following reasons:
- **Development Speed**: Coordination between services is significantly faster in a single codebase.
- **Data Consistency**: Atomic transactions (essential for Payment + Enrollment) are trivial in a monolith but require complex patterns like Saga or 2PC in microservices.
- **Operational Simplicity**: Deployment and monitoring of one service are more cost-effective for an MVP with moderate scale requirements.
- **Tight Coupling**: The core roles (Superadmin, Admin, User) are highly interdependent, making them natural candidates for a single deployable unit.

## 3. Roles & Access Control
Access is handled via specialized middleware (`src/middleware/auth.js`):
- **Superadmin**: Global management (Org creation, Admin creation, Session lifecycle).
- **Admin**: Content creators assigned to specific 30-day windows.
- **User**: Independent learners who must pay to access specific session content.
- **Organization**: Financial entities that can bulk-pay/sponsor user enrollments.

---

## 4. Edge Cases & Solutions
1.  **Session Overlap**: Prevented by `sessionController.js` logic which forbids assigning an admin to a new session if they already have an active one.
2.  **Late Enrollments**: The `expires_at` date is tied to the session's absolute `end_date`, not the payment time. Users joining on day 25 still expire on day 30.
3.  **Payment Failure Atomicity**: Database transactions ensure that if the Stripe charge succeeds but the DB write fails, a reconciliation service or webhook (`handleWebhook`) can reverse/refund the charge.
4.  **No Active Admin Scenario**: Profile completion is blocked by `requireActiveSession` if no sessions are currently 'active'.
5.  **Simultaneous Access**: Unique constraints on the `user_content_access` table prevent a user from "double consuming" content on the same day via race conditions.
6.  **Admin Expiry**: When an admin's session expires, their content becomes "Read-Only" for existing users, and they cannot create new content without a new session.
7.  **Timezone Shifts**: The system uses `TIMESTAMPTZ` and consistent `accessed_date` (CURRENT_DATE) in the database to avoid "extra access" bugs near midnight.
8.  **Concurrent Quiz Submissions**: If a user submits a quiz twice rapidly, both are saved but the scoring logic remains deterministic based on the timestamp.
9.  **Organization Sponsorship Conflict**: If a user is already enrolled, the sponsorship API blocks the transaction to prevent double-payment.
10. **Data Loss on Expiry**: History is preserved by using `status` flags (`active` -> `expired`) instead of deleting rows from the `enrollments` table.
