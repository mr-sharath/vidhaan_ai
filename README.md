# Vidhaan AI (v0.3.2) ⚖️

Vidhaan AI is a production-grade, sovereign legal intelligence assistant mapping the codification landscape of Indian Law. Grounded directly in verified legislative drafts, it utilizes an agentic hybrid dense-sparse RAG pipeline to deliver highly accurate, citations-backed responses.

## 🏗️ Core Architecture & Technical Stack

Vidhaan AI is designed with a high-performance decoupled architecture:

```mermaid
graph TD
    A[Next.js Client v0.3.2] -->|HTTP / SSE Stream| B[FastAPI Backend Node]
    B -->|Dense Query Vector| C[Google Gemini Embeddings]
    B -->|Sparse Search Query| D[(PostgreSQL Database)]
    B -->|Hybrid Reciprocal Rank Fusion| E[RRF Rank Merger]
    E -->|Context Injection| F[LLaMA-3.3-70B via Groq]
    F -->|Real-Time Token Streams| A
```

### 🧠 Model Specifications
*   **Primary Inference LLM**: `openai/gpt-oss-120b` (configured via Groq Cloud API for sub-second responses).
*   **High-Fidelity Fallback LLM**: `gemini-2.5-flash` (configured via Google GenAI SDK).
*   **Dense Vector Embeddings**: `gemini-embedding-2` generating 768-dimensional vectors with Matryoshka Representation Learning (MRL) support.
*   **Sparse Text Search**: PostgreSQL Full-Text Search using `ts_rank` and custom legal stop-words configuration.
*   **RAG Fusion Re-ranker**: Custom Reciprocal Rank Fusion (RRF) matching dense-vector distances with sparse coverage scores, featuring parent-document deduplication.

### 💻 Technology Stack
*   **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Vanilla CSS (harmonious Ashoka Navy Blue and saffron HSL styling).
*   **Backend**: FastAPI, Python 3.12, Uvicorn, Pydantic, SQLAlchemy, Alembic.
*   **Database**: PostgreSQL with `pgvector` extension for storing statutory section vector tokens.
*   **Object storage**: local disk (development) or AWS S3 / Cloudflare R2 with presigned URLs (production).

---

## 🔐 Security Model

Vidhaan AI ships with the following guarantees. Please read this before deploying.

| Area | Behaviour |
| --- | --- |
| **Admin account** | Provisioned **only** from `ADMIN_EMAIL` / `ADMIN_PASSWORD`. The password is (re)hashed from the environment on every boot and is never printed. There is no seeded or default credential. Production refuses to boot without a strong `ADMIN_PASSWORD`. |
| **Password hashing** | PBKDF2-HMAC-SHA256, 600,000 iterations, 16-byte per-user random salt, constant-time comparison. Legacy 100k-iteration hashes still verify and are transparently upgraded on sign-in. |
| **Access tokens** | 60-minute JWT, `typ=access`, `ver=<token_version>`. Held **in browser memory only** — never in `localStorage`, `sessionStorage` or a cookie. |
| **Refresh tokens** | 7-day JWT in an `httpOnly; Secure; SameSite=None` cookie scoped to `/api/auth`. Rotated on every use. Only the SHA-256 hash is stored server-side. |
| **Revocation** | `users.token_version` invalidates every outstanding token for an account; individual refresh sessions can be revoked. |
| **OAuth** | The Google callback issues a single-use code with a 120-second TTL and redirects with `?code=`. The browser exchanges it over `POST /api/auth/oauth/exchange`. **No JWT ever travels in a URL.** Redirect targets are validated against an exact origin allow-list. |
| **CORS** | Explicit origin allow-list only (`FRONTEND_URL` + `ALLOWED_REDIRECT_ORIGINS`). No wildcard regex. |
| **Rate limits** | Per-IP limits on sign-in/sign-up/refresh and per-user `rate_limit_rpm` **and** `rate_limit_rph` budgets on `/api/chat`. |
| **Uploads** | Stored in S3/R2 with presigned URLs; the local-disk backend is for development only (ephemeral hosts lose local files). Ingestion runs in a background worker with its own database session. |

---

## 🚀 Getting Started

### 1. Prerequisites
Ensure you have the following installed:
*   Node.js (v18+)
*   Python (v3.12+)
*   PostgreSQL database instance with `pgvector` enabled

### 2. Environment Configurations

#### Backend (`/backend/.env`)
Create a `.env` file in the backend directory matching the `.env.example`:
```env
DATABASE_URL=postgresql://username:password@localhost:5432/vidhaan_db
GEMINI_API_KEY=your_gemini_api_key_here
GROQ_API_KEY=your_groq_api_key_here

# No defaults exist for these - generate them and keep them secret.
JWT_SECRET=<python -c "import secrets; print(secrets.token_urlsafe(48))">
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=<a strong password of at least 12 characters>

# Comma separated EXACT origins (no wildcards).
ALLOWED_REDIRECT_ORIGINS=http://localhost:3000

# local (development) or s3 (production)
STORAGE_BACKEND=local
```

> **Production note:** in `ENVIRONMENT=production` the API refuses to start when
> `JWT_SECRET` is missing/weak or `ADMIN_PASSWORD` is missing/weak, and when
> `STORAGE_BACKEND=s3` without the `S3_*` credentials.

#### Frontend (`/frontend/.env.local`)
Next.js naturally hooks to the FastAPI server running on localhost:
```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

### 3. Startup Instructions

#### Backend Setup
1. Navigate to the backend folder:
   ```bash
   cd backend
   ```
2. Create and activate a Python virtual environment:
   ```bash
   python -m venv venv
   source venv/bin/activate
   ```
3. Install the dependencies (fully pinned):
   ```bash
   pip install -r requirements.txt
   ```
4. Apply the database migrations:
   ```bash
   alembic upgrade head
   ```
   > For a database created by the old ad-hoc SQL scripts, run
   > `alembic stamp 0001_baseline` first, then `alembic upgrade head`.
5. (Optional) Run the statutory document ingestion script:
   ```bash
   python scripts/ingest.py
   ```
6. Run the FastAPI development server:
   ```bash
   uvicorn app.main:app --reload
   ```

#### Frontend Setup
1. Navigate to the frontend folder:
   ```bash
   cd ../frontend
   ```
2. Install npm packages:
   ```bash
   npm ci
   ```
3. Launch Next.js in development mode:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000) to access the Vidhaan AI Sovereign Workbench.

---

## 🧪 Tests & CI

```bash
# Backend unit tests (no database required)
cd backend && pytest -q

# Backend tests including the database backed suite
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/vidhaan_test pytest -q

# Frontend
cd frontend && npx tsc --noEmit && npm run lint && npm run build
```

Database backed tests are skipped automatically when `TEST_DATABASE_URL` is not
set. GitHub Actions (`.github/workflows/ci.yml`) runs the whole matrix against
a `pgvector/pgvector` service container on every push and pull request, and
also fails the build if a user upload or a published default credential is
committed.

---

## 🏛️ Project Structure
```
vidhaan_ai/
├── backend/
│   ├── alembic/versions/     # Schema migrations (the single source of truth)
│   ├── app/                  # FastAPI app, security, storage, search, LLM helpers
│   ├── scripts/              # Document ingestion + manual smoke tests
│   ├── tests/                # pytest suite
│   └── requirements.txt      # Fully pinned Python dependencies
├── frontend/
│   ├── src/app/              # Next.js main UI views, authentication flow, layout
│   ├── src/lib/session.ts    # In-memory token + httpOnly refresh cookie helpers
│   └── package.json          # Node scripts & dependencies
├── .github/workflows/ci.yml  # Backend + frontend CI
└── data/                     # Legislative PDF directories and source materials
```

---

## 📜 Institutional Disclaimer
Vidhaan AI is a developmental MVP and research tool. It is **not** an official website of the Legislative Department or any Government of India agency. AI-generated legal insights must be verified against official gazettes before usage in litigation.
