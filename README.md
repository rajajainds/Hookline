# HookLine

Hook-first DJ set web app that builds and mixes YouTube / YouTube Music tracks straight from each song's hook window, with dual-deck crossfading, curated user playlists, and an admin catalog manager.

---

## Architecture

```
Browser (React 18 + TypeScript + Vite)
  ├── Set Wizard (/): Language → Vibe → Artists → Energy/Crowd → Tonight's Set
  ├── Live Player (/live): Dual-deck YouTube IFrame Player + 60fps CSS orbital mix
  ├── Library (/library): Lazy-loaded search/filter + login-gated Curated Set Builder
  ├── My Sets (/sets): Google Sign-In saved Curated Sets & Generated Sets
  └── Admin: Password-protected catalog, category, playlist import & request management
          │
          │ HTTPS / JSON (CORS + Security Headers + Rate Limiting)
          ▼
FastAPI Backend (Python 3.11+, SQLAlchemy 2.0 Async, Alembic)
  ├── Auth: Google ID Token verification & HMAC-signed HttpOnly session cookies
  ├── Catalog & Queue Builder: Vibe/Energy/Crowd scoring + hook bounds
  └── YouTube Resolver: Data API v3 + oEmbed metadata fallback
          │
          │ asyncpg + TLS (certifi)
          ▼
PostgreSQL 16 (Local Docker or Neon DB)
```

---

## Repository Structure (Tracked on GitHub)

```text
HookLine/
├── .gitignore
├── .pre-commit-config.yaml
├── Makefile
├── README.md
├── docker-compose.yml
├── backend/
│   ├── alembic.ini
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   ├── alembic/
│   │   ├── env.py
│   │   ├── script.py.mako
│   │   └── versions/
│   │       ├── 0001_initial_schema.py
│   │       ├── 0002_users_and_set_ownership.py
│   │       └── 0003_song_request_url.py
│   ├── app/
│   │   ├── config.py
│   │   ├── db.py
│   │   ├── errors.py
│   │   ├── main.py
│   │   ├── security.py
│   │   ├── seed.py
│   │   ├── api/            # FastAPI routers (auth, songs, sets, sessions, vibes, health, youtube)
│   │   ├── models/         # SQLAlchemy ORM models (songs, artists, vibes, sets, sessions, users)
│   │   ├── repositories/   # Async DB queries
│   │   ├── schemas/        # Pydantic v2 request/response models
│   │   └── services/       # Business logic (queue builder, YouTube resolver, auth, export/import)
│   ├── scripts/
│   │   └── migrate_to_neon.py
│   └── tests/              # Pytest + QA security/performance test suite
└── frontend/
    ├── index.html
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/
        ├── App.tsx
        ├── index.css
        ├── main.tsx
        ├── routes.tsx
        ├── api/            # Typed API client & TanStack Query hooks
        ├── components/     # Shared UI (Timeline, Stage, AppShell, LoadingDots, SongRow, etc.)
        ├── engine/         # Dual-deck PlayerEngine, timeline math, YouTube loader, network helpers
        ├── hooks/          # useEngine, useMixVars, useDebouncedValue
        ├── screens/        # Home, Wizard, Library, Live, EndScreen, MySets, Admin, NotFound
        ├── store/          # Zustand stores (wizard & live session)
        ├── tests/          # Vitest + Testing Library + axe-core a11y tests
        └── theme/          # Theme tokens & provider
```

---

## Environment Variables (Configure Locally or in Hosting Dashboard)

Never commit `.env` files. Set these variables in your local `.env` or your hosting provider's environment settings:

### Backend (`backend/.env`)
| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (e.g. local Docker Postgres) |
| `NEON_DATABASE_URL` | Optional Neon Postgres URL (takes precedence when set) |
| `TEST_DATABASE_URL` | Dedicated PostgreSQL database for `pytest` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins |
| `ALLOWED_HOSTS` | Comma-separated allowed `Host` headers |
| `YOUTUBE_API_KEY` | Optional YouTube Data API v3 key for playlist imports |
| `GOOGLE_CLIENT_ID` | Google OAuth Web Client ID for user sign-in |
| `ADMIN_PASSWORD` | Secret password for the Admin dashboard |
| `AUTH_SECRET_KEY` | Random 32+ byte secret for signing session cookies |
| `AUTH_COOKIE_SECURE` | `false` on localhost HTTP, `true` in HTTPS production |

### Frontend (`frontend/.env`)
| Variable | Purpose |
|---|---|
| `VITE_API_URL` | Backend base URL (e.g. `http://localhost:8000` locally) |

---

## Local Development (Windows PowerShell)

1. **Start local PostgreSQL (if not using `NEON_DATABASE_URL`):**
   ```powershell
   docker compose up -d db
   docker compose exec db createdb -U hookline hookline_test
   ```

2. **Backend:**
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements-dev.txt
   alembic upgrade head
   python -m app.seed
   uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-server-header
   ```

3. **Frontend:**
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

---

## Production Deployment Notes

- **Backend (Render / Fly / Railway):** Deploy in the **same cloud region** as your Neon Postgres database (e.g. Singapore `ap-southeast-1`) for ~1–3ms DB latency. Set `AUTH_COOKIE_SECURE=true`, `CORS_ORIGINS` to your frontend domain, and `ALLOWED_HOSTS` to your API hostname.
- **Frontend (Vercel / Render Static / Cloudflare Pages):** Build with `npm run build` and set `VITE_API_URL` to your deployed backend URL.

---

## Verification

```powershell
# Backend
cd backend
.\.venv\Scripts\ruff.exe check .
.\.venv\Scripts\pytest.exe -q

# Frontend
cd frontend
npm test
npm run typecheck
npm run lint
npm run build
```

---

## Author

Created by **Raja Jain** — LinkedIn: [@rajajainds](https://www.linkedin.com/in/rajajainds)
