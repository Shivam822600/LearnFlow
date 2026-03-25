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

## 4. Operational Deliverables
Detailed operational strategies are maintained in separate documents to ensure full compliance with the system design requirements:

- **[Session Lifecycle Strategy](./session_lifecycle.md)**: Handling active/expired states, user access control, and re-enrollment logic.
- **[Edge Cases & Solutions](./edge_cases.md)**: Exhaustive list of 10+ identified scenarios and their technical mitigations.
