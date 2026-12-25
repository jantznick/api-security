# Deploy

- **Production and demo** on Railway: [deploy/railway/README.md](../deploy/railway/README.md)
- **Home copy**, private: [deploy/home/README.md](../deploy/home/README.md)
- **Connectors** to npm and the other registries: [NPM_PUBLISH.md](./NPM_PUBLISH.md), [CONNECTOR_PUBLISH.md](./CONNECTOR_PUBLISH.md)

## Local dev

Ports: **core `3001`**, **dashboard `5173`**, **marketing `5174`**, ingest `3002`, docs `5175`, agent `8080`, demo `4000`.

### Minimum (dashboard + API)

```bash
docker-compose up -d   # Postgres (+ collector if you need traffic)

cd backend && cp .env.example .env && npm install && npx prisma generate && npx prisma migrate deploy
cd ../frontend && cp .env.example .env && npm install

# Terminal A
cd backend && npm run dev
# → http://localhost:3001/api/health

# Terminal B
cd frontend && npm run dev
# → http://localhost:5173  (Vite proxy /api → :3001; welcome + AuthModal)
```

| File | Local values |
| --- | --- |
| `backend/.env` | `FRONTEND_URLS=http://localhost:5173,http://localhost:5174`, `MARKETING_URL=http://localhost:5174` |
| `frontend/.env` | `VITE_API_URL=` (empty → proxy), `VITE_MARKETING_URL=http://localhost:5174`, `VITE_APP_URL=http://localhost:5173` |

Both apps serve a tabbed **AuthModal** (password + magic link). Unauthenticated dashboard `/` shows a welcome page with Sign in / Create account. Marketing CTAs open the modal on the current page (`?auth=login|register`).

### Optional: marketing + shared cookie

```bash
cd marketing && cp .env.example .env && npm install && npm run dev
# → http://localhost:5174
```

For **login on marketing → land on dashboard** with a shared session, set **both** frontends to the API host (cookie is host-scoped):

```bash
# frontend/.env and marketing/.env
VITE_API_URL=http://localhost:3001
```

If `VITE_API_URL` is empty, each Vite app proxies `/api` on its own origin (`:5173` vs `:5174`) and session cookies do **not** cross between them.

Misconfig notes:

- Missing/wrong `VITE_MARKETING_URL` → welcome “Product site” links point at production marketing.
- `VITE_API_URL` pointing at a dead host → blank/failed API calls (no proxy fallback).
- Backend `FRONTEND_URLS` missing `:5174` → CORS failures when marketing calls `:3001` directly.

Full checklist (ingest, demo, magic link): [TESTING.md](./TESTING.md).
