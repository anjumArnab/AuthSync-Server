# Contributing

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and fill in Firebase credentials (or place `serviceAccountKey.json` in the project root).
3. Create a branch, make your change, and run before opening a PR:

```bash
npm run typecheck
npm test
npm run build
```

Keep changes small and focused, and add or update tests for behavior changes. Never commit `.env` or `serviceAccountKey.json`.
