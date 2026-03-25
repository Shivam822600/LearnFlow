# API Design — Core Flows

This document details the design for the four primary business flows required for the LearnFlow MVP.

---

## 1. User Registration
Allows new users to create an account independently. All new accounts default to the `user` role.

- **Endpoint**: `POST /api/v1/auth/register`
- **Method**: `POST`
- **Auth**: None
- **Sample Request**:
```json
{
  "email": "student@example.com",
  "password": "SuperSecretPassword1"
}
```
- **Key Validations**:
  - Email must be valid.
  - Password: Min 8 chars, 1 Uppercase, 1 Number.
- **Sample Response (201)**:
```json
{
  "user_id": "uuid...",
  "token": "jwt_token...",
  "role": "user"
}
```

---

## 2. Complete Profile (Admin-dependent)
Users must complete their profile before enrolling. This is gated by the existence of an active admin session.

- **Endpoint**: `PUT /api/v1/users/me/profile`
- **Method**: `PUT`
- **Auth**: User JWT
- **Sample Request**:
```json
{
  "full_name": "John Doe",
  "phone": "+1234567890",
  "date_of_birth": "1995-05-15"
}
```
- **Key Validations**:
  - **Admin-dependent**: Middleware checks for at least one `active` session. If none, returns `403 NO_ACTIVE_SESSION`.
- **Sample Response (200)**:
```json
{
  "id": "uuid...",
  "profile_completed": true
}
```

---

## 3. Session Enrollment
Users self-pay to join a session. Requires a completed profile.

- **Endpoint**: `POST /api/v1/sessions/:session_id/enroll`
- **Method**: `POST`
- **Auth**: User JWT
- **Sample Request**:
```json
{
  "payment_method_id": "pm_card_visa",
  "idempotency_key": "unique_str_123"
}
```
- **Key Validations**:
  - Requires `profile_completed: true`.
  - Enrollment fee defaults to `$100.00`.
- **Sample Response (201)**:
```json
{
  "id": "uuid...",
  "status": "active",
  "amount_paid": "100.00",
  "expires_at": "2024-04-20T23:59:59Z"
}
```

---

## 4. Organization Sponsorship
Superadmins can enroll users on behalf of a sponsoring organization.

- **Endpoint**: `POST /api/v1/organizations/:org_id/sponsor`
- **Method**: `POST`
- **Auth**: Superadmin JWT
- **Sample Request**:
```json
{
  "user_id": "uuid_student_123",
  "session_id": "uuid_session_456",
  "payment_method_id": "pm_org_card_789"
}
```
- **Key Validations**:
  - Target user must have a completed profile.
  - Organization must be `is_active: true`.
- **Sample Response (201)**:
```json
{
  "enrollment_id": "uuid...",
  "paid_by_org_id": "uuid_org_id",
  "status": "active"
}
```
