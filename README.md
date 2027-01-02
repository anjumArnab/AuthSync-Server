# authsync-server

TypeScript/Express backend supporting multi-account Firebase authentication. It verifies Firebase ID tokens and issues Firebase custom tokens so users can keep several accounts linked and switch between them without re-entering credentials.

## What it does

- Verifies `Authorization: Bearer <Firebase ID token>` on every `/api` route, including revocation checks.
- Issues a **custom token** for the caller's own UID or any linked account, which the client exchanges for a fresh Firebase session when switching accounts.
- Rejects stale links when the linked account's Firebase `tokensValidAfterTime` is newer than the link (e.g. after a password reset or token revocation), removing the link and requiring the user to link again.
- Links another account by proving control with a recently authenticated ID token (`auth_time` within 5 minutes, otherwise `REAUTH_REQUIRED`; symmetric links, up to 25 for both caller and target, serializable transaction with `P2034` retries).
- Lists linked accounts with pagination, search, sorting, and a preferred-account flag.
- Unlinks accounts and sets or clears the preferred account.
- **Revokes** an account: signs it out everywhere (Firebase refresh-token revocation), removes all its links, and rejects already-issued tokens.
- Returns a user's Firebase profile (self or admin).
- Stores linked accounts in PostgreSQL via Prisma.
- Provides an unauthenticated `/health` endpoint.

## Architecture

```
Client app --(Bearer ID token)--> Express
                                  |-- helmet / CORS allow-list
                                  |-- rate limit (100 req / 15 min / IP on /api)
                                  |-- verifyFirebaseToken (checkRevoked) --> req.user
                                  |-- GET /health
                                  `-- /api (protected)
                                       |-- POST /generateCustomToken --> Firebase Admin
                                       |-- GET  /userProfile/:uid    --> Firebase Admin
                                       `-- /accounts                 --> services --> Prisma --> PostgreSQL
                                            |-- GET    /
                                            |-- POST   /link
                                            |-- PUT    /preferred
                                            |-- DELETE /:uid
                                            `-- POST   /:uid/revoke
```

```
server.ts                       entry point (dotenv, Firebase init, listen, shutdown)
src/app.ts                      Express app factory (middleware, routes, errors)
src/config/firebase.ts          Firebase Admin SDK initialization
src/db/prisma.ts                Prisma client with PostgreSQL adapter
src/routes/health.ts            GET /health
src/routes/api.ts               protected /api routes
src/routes/accounts.ts          /api/accounts routes
src/middleware/                 token verification, validation, 404/error handlers
src/schemas/                    zod request schemas (common, token, profile, accounts)
src/services/                   token, account, user and Firebase Auth logic
src/lib/                        HttpError and async handler utilities
src/types/                      Express Request augmentation
prisma/schema.prisma            User and LinkedAccount models
prisma/migrations/              SQL migrations
prisma7.config.ts               Prisma CLI configuration (reads DATABASE_URL)
test/                           node:test suite
docs/                           API reference and Postman collection
```

## Getting started

```bash
npm install
cp .env.example .env     # PowerShell: Copy-Item .env.example .env
npm run db:migrate       # apply migrations (requires DATABASE_URL)
npm run dev
```

The server exits at startup if Firebase credentials are missing. Provide either a local `serviceAccountKey.json` (downloaded from Firebase Console -> Project settings -> Service accounts -> Generate new private key) or the JSON on one line in `FIREBASE_SERVICE_ACCOUNT_KEY`.

### Database

PostgreSQL is required. Two local options are supported; pick one and make sure `DATABASE_URL` in `.env` points at it.

#### Option A: Docker Compose (matches `.env.example` defaults)

`docker-compose.yml` defines a PostgreSQL 17 service with user/password/database `authsync` on host port `5434`:

```bash
docker compose up -d db
```

The default `.env.example` `DATABASE_URL` already points there:

```
DATABASE_URL="postgresql://authsync:authsync@localhost:5434/authsync?schema=public"
```

`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` and `POSTGRES_PORT` in `.env` override the compose service settings only; they do not change `DATABASE_URL` for the app.

#### Option B: Existing local PostgreSQL (default port 5432)

If you already run PostgreSQL locally, create a database and role and update `.env`:

```sql
CREATE ROLE authsync_user LOGIN PASSWORD 'change-me' CREATEDB;
CREATE DATABASE authsync_db OWNER authsync_user;
```

```
DATABASE_URL="postgresql://authsync_user:change-me@localhost:5432/authsync_db?schema=public"
```

Grant `CREATEDB` if you plan to run `npm run db:migrate` (`prisma migrate dev` creates a shadow database). For applying existing migrations only, `CREATEDB` is not required.

#### Applying migrations

| Command | Use case |
|---|---|
| `npm run db:migrate` | Development: creates/applies migrations and uses a shadow database |
| `npm run db:deploy` | Applies existing migrations only (CI, staging, production) |
| `npm run db:studio` | Opens Prisma Studio |
| `npm run db:generate` | Regenerates the Prisma client into `generated/` |

Production should supply its own managed PostgreSQL URL via environment variables and use `npm run db:deploy`. Never commit real credentials.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Run with auto-reload (`tsx watch`) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server (`node dist/server.js`) |
| `npm test` | Run tests with `node:test` |
| `npm run typecheck` | Type-check without emitting |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create/apply migrations in development |
| `npm run db:deploy` | Apply committed migrations |
| `npm run db:studio` | Open Prisma Studio |

`postinstall` runs `prisma generate` automatically.

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `PORT` | no | Server port (default `3000`) |
| `NODE_ENV` | no | `development` / `production` |
| `FIREBASE_PROJECT_ID` | yes | Firebase project ID |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | yes* | Service account JSON on one line (*or `serviceAccountKey.json` in the project root) |
| `CORS_ORIGINS` | no | Comma-separated browser origins; unset allows any in development and none in production. Native clients are unaffected. |
| `DATABASE_URL` | yes | PostgreSQL connection string used by Prisma CLI and the runtime |
| `POSTGRES_USER` | no | Docker Compose database user (default `authsync`) |
| `POSTGRES_PASSWORD` | no | Docker Compose database password (default `authsync`) |
| `POSTGRES_DB` | no | Docker Compose database name (default `authsync`) |
| `POSTGRES_PORT` | no | Docker Compose host port (default `5434`) |

## Authentication and authorization

- Every `/api/*` request requires `Authorization: Bearer <Firebase ID token>`.
- ID tokens are verified with `checkRevoked: true`, so tokens belonging to revoked accounts are rejected before expiry.
- `GET /api/userProfile/:uid` allows the caller's own UID or a caller with the `admin` custom claim.
- `POST /api/accounts/:uid/revoke` allows the target UID itself, a linked account, or a caller with the `admin` custom claim.
- Request bodies, queries and params are validated with strict zod schemas; unknown fields are rejected.

## API documentation

- Full endpoint reference: [docs/API.md](docs/API.md)
- Postman collection: [docs/authsync.postman_collection.json](docs/authsync.postman_collection.json) — import into Postman and set the collection variables (`baseUrl`, `idToken`, `uid`, `targetIdToken`, `targetUid`).

## API examples

```bash
# Health (no auth)
curl http://localhost:3000/health

# Generate a custom token for your own UID
curl -X POST http://localhost:3000/api/generateCustomToken \
  -H "Authorization: Bearer <FIREBASE_ID_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"uid":"<YOUR_UID>"}'

# List linked accounts
curl http://localhost:3000/api/accounts \
  -H "Authorization: Bearer <FIREBASE_ID_TOKEN>"

# Fetch a profile (self or admin)
curl http://localhost:3000/api/userProfile/<UID> \
  -H "Authorization: Bearer <FIREBASE_ID_TOKEN>"
```

## License

MIT
