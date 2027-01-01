# authsync-server

TypeScript/Express backend supporting the **authsync** Flutter client. It verifies Firebase ID tokens and issues Firebase custom tokens so users can keep several accounts signed in and switch back to an earlier one without re-entering credentials.

## What it does

- Verifies `Authorization: Bearer <Firebase ID token>` on every `/api` route.
- Issues a **custom token** for the caller's own UID or any linked account, which the client exchanges for a fresh Firebase session when switching accounts.
- Supports **revoking** an account: signs it out everywhere (Firebase refresh-token revocation), removes all its links, and rejects already-issued tokens via revocation-checked verification.
- Returns a user's Firebase profile (self or admin).
- Stores linked accounts in PostgreSQL (Prisma): link/unlink another account by proving control with its ID token, list linked accounts with pagination/search/preferred flag, and set a preferred account.
- Provides an unauthenticated `/health` endpoint.

## Architecture

```
Flutter app ──(ID token)──▶ Express
                              ├─ helmet / CORS allow-list
                              ├─ rate limit (100 req / 15 min / IP on /api)
                              ├─ verifyFirebaseToken ──▶ req.user
                              ├─ /api/generateCustomToken ──▶ Firebase Admin
                              ├─ /api/userProfile/:uid    ──▶ Firebase Admin
                              └─ /health
```

```
server.ts                  entry point (dotenv, Firebase init, listen, shutdown)
src/app.ts                 Express app factory (middleware, routes, errors)
src/config/firebase.ts     Firebase Admin SDK initialization
src/routes/health.ts       GET /health
src/routes/api.ts          protected /api routes
src/middleware/            token verification, 404/error handlers
src/types/                 Express Request augmentation
test/                      node:test suite
```

## Getting started

```bash
npm install
cp .env.example .env     # PowerShell: Copy-Item .env.example .env
docker compose up -d db  # local PostgreSQL (port 5434 by default)
npm run db:migrate       # apply migrations
npm run dev
```

The server exits at startup if Firebase credentials are missing. Provide either a local `serviceAccountKey.json` (downloaded from Firebase Console → Project settings → Service accounts → Generate new private key) or the JSON on one line in `FIREBASE_SERVICE_ACCOUNT_KEY`.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Run with auto-reload (`tsx watch`) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server (`node dist/server.js`) |
| `npm test` | Run tests with `node:test` |
| `npm run typecheck` | Type-check without emitting |

### Environment variables

| Variable | Required | Description |
|---|---|---|
| `PORT` | no | Server port (default `3000`) |
| `NODE_ENV` | no | `development` / `production` |
| `FIREBASE_PROJECT_ID` | yes | Firebase project ID |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | yes* | Service account JSON on one line (*or `serviceAccountKey.json` in the project root) |
| `CORS_ORIGINS` | no | Comma-separated browser origins; unset allows any in dev and none in production. Native clients are unaffected. |
| `DATABASE_URL` | yes | PostgreSQL connection string used by Prisma and the app (see **Database** below) |

### Database

PostgreSQL is required for the database layer. A local instance is defined in `docker-compose.yml` (user/password/db `authsync`, host port `5434` by default to avoid clashing with an existing local Postgres). Start it with `docker compose up -d db` and apply migrations with `npm run db:migrate`. Override `DATABASE_URL` (and `POSTGRES_PORT` for compose) as needed; production should supply its own managed Postgres URL via environment variables and never commit real credentials.

## API examples

```bash
# Health (no auth)
curl http://localhost:3000/health

# Generate a custom token for your own UID
curl -X POST http://localhost:3000/api/generateCustomToken \
  -H "Authorization: Bearer <FIREBASE_ID_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"uid":"<YOUR_UID>"}'

# Fetch a profile (self or admin)
curl http://localhost:3000/api/userProfile/<UID> \
  -H "Authorization: Bearer <FIREBASE_ID_TOKEN>"
```

See [docs/API.md](docs/API.md) for the full endpoint reference.

## License

MIT
