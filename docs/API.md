# API Reference

Base URL: `http://localhost:3000` (configurable via `PORT`).

All `/api/*` routes require:

```
Authorization: Bearer <Firebase ID token>
```

Errors are JSON: `{ "error": "<type>", "message": "<detail>" }`.

Validation failures (zod) return **400** with field-level details:

```json
{
  "error": "Validation Error",
  "message": "Invalid request",
  "details": [{ "path": "body.uid", "message": "UID is required" }]
}
```

Unknown fields in request bodies/queries/params are rejected (`strict` schemas), and valid values replace the raw inputs.

Rate limit: 100 requests per 15 minutes per IP on `/api/*`.

---

## `GET /health`

No authentication.

**200**
```json
{
  "status": "OK",
  "timestamp": "2027-01-01T00:00:00.000Z",
  "service": "Firebase Multi-Account Server"
}
```

---

## `POST /api/generateCustomToken`

Generates a Firebase custom token for the authenticated user so the client can switch back to this account later. A user may only request a token for their own UID.

**Request body**
```json
{ "uid": "<firebase uid>" }
```

**Responses**

| Status | Meaning | Body |
|---|---|---|
| 200 | Success | `{ "success": true, "customToken": "...", "expiresIn": "1h" }` |
| 400 | Invalid/missing body (e.g. `uid` missing, extra field) | `{ "error": "Validation Error", "message": "Invalid request", "details": [...] }` |
| 401 | Missing/invalid token | `{ "error": "Unauthorized", "message": "..." }` |
| 403 | Token UID differs from body `uid` | `{ "error": "Forbidden", "message": "..." }` |
| 500 | Firebase failure | `{ "error": "Internal Server Error", "message": "Failed to generate custom token" }` |

`details` is included on 500 only when `NODE_ENV=development`.

---

## `GET /api/userProfile/:uid`

Returns a Firebase user profile. Allowed for the user themselves or a caller whose ID token carries the `admin` custom claim.

**Responses**

| Status | Meaning | Body |
|---|---|---|
| 200 | Success | `{ "success": true, "user": { uid, email, displayName, photoURL, emailVerified, creationTime, lastSignInTime } }` |
| 400 | Invalid `:uid` param | `{ "error": "Validation Error", "message": "Invalid request", "details": [...] }` |
| 401 | Missing/invalid token | `{ "error": "Unauthorized", ... }` |
| 403 | Not self and not admin | `{ "error": "Forbidden", "message": "Access denied" }` |
| 500 | Firebase failure | `{ "error": "Internal Server Error", "message": "Failed to fetch user profile" }` |

---

## Unknown routes

**404**
```json
{ "error": "Not Found", "message": "Endpoint not found" }
```
