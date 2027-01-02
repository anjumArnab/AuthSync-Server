# API Reference

Base URL: `http://localhost:3000` (configurable via `PORT`).

All `/api/*` routes require:

```
Authorization: Bearer <Firebase ID token>
```

Errors are JSON: `{ "error": "<type>", "message": "<detail>" }`. Some errors also include a machine-readable `code`, e.g. `"code": "REAUTH_REQUIRED"`.

Validation failures (zod) return **400** with field-level details:

```json
{
  "error": "Validation Error",
  "message": "Invalid request",
  "details": [{ "path": "body.uid", "message": "UID is required" }]
}
```

Unknown fields in request bodies, queries and params are rejected (`strict` schemas), and valid values replace the raw inputs.

Unhandled server errors return **500**:

```json
{ "error": "Internal Server Error", "message": "Something went wrong!" }
```

Rate limit: 100 requests per 15 minutes per IP on `/api/*`. Exceeding it returns **429** with the plain-text message `Too many requests from this IP, please try again later.`

ID tokens are verified with **revocation checking** enabled (`checkRevoked`), so tokens for revoked accounts are rejected before their natural expiry.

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

Generates a Firebase custom token so the client can switch to another account. The requested `uid` must be the caller's own UID or an account directly linked to the caller. Switching to a linked account updates its `lastUsedAt`; requesting a token for yourself updates your `lastActiveAt`. Custom tokens expire after 1 hour.

When the target is a linked (non-self) account, the server checks the target's Firebase `tokensValidAfterTime` before creating the token. If the link was created earlier than that time (for example after a password change/reset, email change, or token revocation), the link is stale: both link directions are deleted, any `preferredUid` between the two accounts is cleared, and the request fails with **403**. The user must link the account again.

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
| 403 | Target `uid` is neither the caller nor a linked account | `{ "error": "Forbidden", "message": "You do not have permission to request a custom token for this UID" }` |
| 403 | Linked target's credentials changed after the link was created (stale link removed) | `{ "error": "Forbidden", "message": "Account credentials changed. Please link the account again" }` |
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

## `GET /api/accounts`

Lists accounts linked to the authenticated user, with pagination, search and sorting.

**Query parameters**

| Param | Type | Default | Description |
|---|---|---|---|
| `limit` | integer 1-100 | `20` | Page size |
| `offset` | integer >= 0 | `0` | Number of records to skip |
| `q` | string, max 100 | — | Case-insensitive search over nickname, linked email, linked display name |
| `sort` | `createdAt` \| `lastUsedAt` \| `displayName` | `createdAt` | Sort field |
| `order` | `asc` \| `desc` | `desc` | Sort direction |

**200**
```json
{
  "success": true,
  "preferredUid": "uidWork",
  "accounts": [
    {
      "uid": "uidWork",
      "email": "work@example.com",
      "displayName": "Arnab",
      "photoURL": null,
      "emailVerified": true,
      "nickname": "Work",
      "isPreferred": true,
      "linkedAt": "2027-01-01T00:00:00.000Z",
      "lastUsedAt": null
    }
  ],
  "pagination": { "limit": 20, "offset": 0, "total": 1 }
}
```

**Errors:** 400 validation, 401 unauthorized, 500 internal error.

---

## `POST /api/accounts/link`

Links another Firebase account to the caller. The body must include a valid ID token for the account being linked (proof of control). The target account's token must have been authenticated within the last 5 minutes (`auth_time`); otherwise the request fails with `401` and `code: "REAUTH_REQUIRED"`. The client must reauthenticate the target account (sign in to it again) before linking. Links are stored symmetrically so either account can switch to the other. A maximum of **25** linked accounts applies to both the caller and the target account. The link is created in a `Serializable` transaction; if PostgreSQL raises a serialization/write conflict (Prisma `P2034`), the server retries up to 3 times before returning `409`.

**Request body**
```json
{ "idToken": "<fresh Firebase ID token for the account to link>", "nickname": "Work" }
```
`nickname` is optional (1-50 chars after trimming).

**201**
```json
{
  "success": true,
  "account": { "uid": "...", "email": "...", "displayName": "...", "photoURL": null,
    "emailVerified": true, "nickname": "Work", "isPreferred": false,
    "linkedAt": "2027-01-01T00:00:00.000Z", "lastUsedAt": null }
}
```

**Errors**

| Status | Meaning |
|---|---|
| 400 | Validation error, invalid/expired account `idToken`, self-linking, or caller/target account limit reached |
| 401 | Missing/invalid caller token |
| 401 | Target account token's `auth_time` is older than 5 minutes or missing — client must reauthenticate the target account and retry; response includes `code: "REAUTH_REQUIRED"` |
| 409 | Account already linked |
| 409 | Concurrent link conflict after 3 retries (`P2034`) |
| 500 | Internal error |

Reauthentication error response:
```json
{
  "error": "Reauthentication Required",
  "code": "REAUTH_REQUIRED",
  "message": "Sign in to the account you are linking again, then retry"
}
```

---

## `PUT /api/accounts/preferred`

Marks which linked account should be preselected when switching, or clears the preference.

**Request body**
```json
{ "uid": "uidWork" }
```
Send `{ "uid": null }` to clear.

**200**
```json
{ "success": true, "preferredUid": "uidWork" }
```

**Errors:** 400 validation, 401 unauthorized, 404 `{ "error": "Not Found", "message": "Account is not linked" }`, 500 internal error.

---

## `DELETE /api/accounts/:uid`

Unlinks an account in both directions and clears any preference pointing at either account.

**200**
```json
{ "success": true }
```

**Errors:** 400 invalid UID, 401 unauthorized, 404 `{ "error": "Not Found", "message": "Account is not linked" }`, 500 internal error.

---

## `POST /api/accounts/:uid/revoke`

Revokes Firebase refresh tokens for `:uid` ("sign out everywhere"), removes every link involving that account in either direction, and clears preferences pointing at it (including the target's own preference). Allowed when `:uid` is the caller, the caller is linked to `:uid`, or the caller has the `admin` custom claim.

**200**
```json
{ "success": true }
```

**Errors:** 400 invalid UID, 401 unauthorized, 403 `{ "error": "Forbidden", "message": "You do not have permission to revoke this account" }`, 500 internal error.

---

## Unknown routes

**404**
```json
{ "error": "Not Found", "message": "Endpoint not found" }
```
