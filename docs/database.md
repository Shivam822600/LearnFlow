# Database Design — LearnFlow

## 1. ER Diagram

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : "manages (Admin)"
    USERS ||--o{ ENROLLMENTS : "enrollee"
    ORGANIZATIONS ||--o{ ENROLLMENTS : "sponsors"
    SESSIONS ||--o{ ENROLLMENTS : "has"
    SESSIONS ||--o{ CONTENT : "contains"
    CONTENT ||--o{ QUIZ_QUESTIONS : "has"
    USERS ||--o{ USER_CONTENT_ACCESS : "logs"
    CONTENT ||--o{ USER_CONTENT_ACCESS : "tracked"
    USERS ||--o{ QUIZ_SUBMISSIONS : "submits"
    CONTENT ||--o{ QUIZ_SUBMISSIONS : "for"

    USERS {
        uuid id
        string email
        user_role role
        boolean profile_completed
    }

    SESSIONS {
        uuid id
        uuid admin_id
        date start_date
        date end_date
        session_status status
    }

    ENROLLMENTS {
        uuid id
        uuid user_id
        uuid session_id
        uuid paid_by_org_id
        enrollment_status status
        timestamp expires_at
    }

    CONTENT {
        uuid id
        uuid session_id
        content_type type
        string s3_url
    }
```

## 2. Table Relationships & Logic
- **Sessions & Admins**: One admin manages zero or one active session at a time. The `end_date` is a PostgreSQL **generated column** (`start_date + 30 days`), ensuring data integrity.
- **Enrollment Tracking**: The `enrollments` table tracks who is in which session. The `expires_at` column is calculated at the moment of enrollment to match the session's fixed end date.
- **Daily Progress**: The `user_content_access` table uses a triple unique key `(user_id, content_type, accessed_date)` to enforce the 1 video/1 quiz per day rule.

## 3. Historical Data Preservation
- **Soft Expiry**: Instead of deleting data, the system uses status Enums (`active`, `expired`, `cancelled`).
- **Permanent Records**: Access logs and quiz scores are never deleted, allowing users to view their "History" even years after a session has ended.
- **Foreign Key Constraints**: Uses `ON DELETE RESTRICT` for enrollments to prevent accidental deletion of financial records.
