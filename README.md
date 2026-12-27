# PennyPilot — AI-Powered Influencer Campaign Intelligence Platform

PennyPilot is a human-in-the-loop web application integrating three specialized ML agents, an OR-Tools CP-SAT budget optimizer, and a multi-turn conversational AI strategist powered by Ollama (`qwen3.5:2b`) with controlled backend tool calling.

---

## Architecture

```
Browser
  └── Hosted React + Vite Frontend (served by Nginx in production)
        └── /api/* reverse proxy (same-origin)
              └── FastAPI Backend
                    ├── Trend Scout (saved historical forecasts, March/April 2019)
                    ├── Influencer Intel (PyTorch 2-layer GRU, 39,233 params)
                    ├── Campaign Auditor (Isolation Forest + local all-MiniLM-L6-v2)
                    ├── Campaign Planner (OR-Tools CP-SAT solver + rate card rules)
                    ├── SQLite Persistence (campaigns, conversations, activity, approvals)
                    └── Private Ollama Service (qwen3.5:2b, internal network only)
```

- Evaluators and end users only need a web browser.
- **Ollama is never exposed publicly.** It communicates exclusively with the FastAPI backend over a private network (`pennypilot_internal` in Docker Compose).
- Backend tools calculate predictions, constraints and plan totals. Review the stored results before approval.

---

## Required Google Drive Model & Data Artifacts

PennyPilot **never retrains models** and **never fabricates fake model outputs**. Place your saved artifacts in these locations (or override via `.env`):

| Component | Required Path |
|---|---|
| Influencer Intel (GRU) | `models/influencer_intel/best_gru_model.pth`, `scaler_mean.npy`, `scaler_scale.npy`, `metadata.json` |
| Campaign Auditor (Anomaly) | `models/campaign_auditor/anomaly/isolation_forest.joblib`, `metadata.json` |
| Campaign Auditor (Relevance) | `models/campaign_auditor/sentence_transformer/` (local `all-MiniLM-L6-v2`) |
| Trend Scout | `models/trend_scout/forecast/next_four_week_forecast.csv`, `next_four_weekly_forecasts.csv`, `metadata.json`, `models/trend_scout/topic_taxonomy.json` |
| Candidate Pool (Planner) | `docs/reference_results/candidate_pool.csv` |

If any artifact is missing, `GET /api/health` honestly reports it as `unavailable` or `degraded` along with the exact missing path.

---

## Local Development (`uv` + `npm`)

### 1. Environment Setup

```bash
cp .env.example .env
```

### 2. Backend Setup (with `uv`)

```bash
# Create/sync virtual environment using uv (do not use pip or conda)
uv sync --locked --extra dev

# Run the FastAPI backend
uv run --locked --extra dev uvicorn src.api.main:app --host 127.0.0.1 --port 8000
```

Interactive OpenAPI docs: `http://localhost:8000/docs`

> **GPU compatibility note:** The backend automatically verifies that PyTorch CUDA kernels actually execute on the host GPU (e.g., older Pascal GPUs such as GTX 1050 Ti / `sm_61` with CUDA 13.x wheels). If incompatible, Influencer Intel automatically falls back to CPU.

### 3. Local Ollama Setup (for Conversational AI in dev)

```bash
ollama serve
ollama pull qwen3.5:2b
```

Configure via `.env`:
```env
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen3.5:2b
```

### 4. Frontend Setup (`npm`)

```bash
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173`.

### 5. Verify the workflow

Run `uv run --locked --extra dev pytest -q` from the repository root. Set `TEST_OLLAMA=1` to include a two-turn test against the running private model. The integration tests use temporary campaigns and approval snapshots. See [the workflow guide](README_APPLICATION.md) for caption scoring and Windows startup.

### 6. Production Build Check (Frontend)

```bash
npm --prefix frontend run build
```

---

## Central deployment (Docker Compose)

This is a shared workspace. Restrict access to trusted evaluators. Configure TLS and authentication before exposing it, and use isolated workspaces for unrelated users.

The included [docker-compose.yml](docker-compose.yml) runs:
1. `ollama` — private inference service (no host port exposed, persistent `ollama_data` volume)
2. `ollama-init` — one-shot job that pulls `OLLAMA_MODEL` once into persistent storage
3. `backend` — FastAPI + ML agents + OR-Tools + SQLite (mounts `./models` and `./docs/reference_results` read-only)
4. `frontend` — Nginx serving the built React SPA and reverse-proxying `/api/` to `backend:8000`

```bash
# 1. Copy environment config and review values
cp .env.example .env

# 2. Build and start all services
docker compose up -d --build

# 3. Monitor model pull (first run only)
docker compose logs -f ollama-init

# 4. Open in browser
# http://localhost:8080 (or FRONTEND_PORT)
```

> **Infrastructure & cost transparency:** Running PennyPilot publicly (especially PyTorch, Sentence Transformers, and Qwen3.5 via Ollama) requires dedicated CPU/RAM or GPU hosting. It does **not** run at zero compute cost. For low-latency conversational responses, a GPU-backed host or larger CPU instance is recommended. Uncomment the GPU `deploy.resources` block in `docker-compose.yml` when deploying on an NVIDIA GPU host.

---

## Key API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Per-agent, DB, and Ollama readiness (`available` / `degraded` / `unavailable`) |
| `POST` | `/api/campaigns` | Create campaign brief |
| `GET` | `/api/campaigns/{id}` | Retrieve campaign state, analysis, plan, approval |
| `PATCH` | `/api/campaigns/{id}` | Update campaign brief |
| `POST` | `/api/campaigns/{id}/analyze` | Run Trend Scout + candidate pool + relevance ranking |
| `POST` | `/api/agents/trends` | Query historical Trend Scout forecasts |
| `POST` | `/api/agents/influencer-intel` | Run live 10-post PyTorch GRU inference |
| `POST` | `/api/agents/audit` | Run Isolation Forest anomaly + MiniLM relevance audit |
| `POST` | `/api/campaigns/{id}/plan` | Generate a CP-SAT plan or validate manual selection |
| `PUT` | `/api/campaigns/{id}/plan` | Modify plan (`remove_highest_anomaly`, `remove_creator`, `add_creator`, `set_post_count`, `reallocate_remaining`) |
| `POST` | `/api/campaigns/{id}/approve` | Persist explicit human approval (`explicit_confirmation: true`) |
| `POST` | `/api/chat` | Multi-turn Ollama conversational agent with allowlisted tool calling |
| `GET` | `/api/chat/{conversation_id}` | Fetch persisted conversation history and tool activity |

---

## Hard Constraints & Rate Card

Loaded from [config/rate_card.json](config/rate_card.json) and enforced inside the OR-Tools CP-SAT solver:

- Minimum **4** distinct creators
- Maximum **3** posts per creator
- Maximum **35%** of total campaign budget per creator
- Maximum **2** creators with **1,000,000+** followers
- Total spend ≤ campaign budget (default **₹10,00,000**)

| Follower Tier | Rate per Post (INR) |
|---|---|
| `< 10,000` | ₹5,000 |
| `10,000 – 49,999` | ₹12,000 |
| `50,000 – 249,999` | ₹40,000 |
| `250,000 – 999,999` | ₹1,20,000 |
| `1,000,000+` | ₹3,00,000 |

---

## Important Limitations & Disclosures

1. The checked-in pool contains saved predictions and audit summaries. For new relevance scores, supply the original captions as described in [the workflow guide](README_APPLICATION.md).
2. **Trend Scout Historical Cutoff:** The underlying dataset ends in **May 2019**; forecasting was conservatively cut off around **March 25, 2019** due to collection-quality deterioration. Forecasts cover **April 2019** and are **not** live 2026 trends.
3. **Anomaly ≠ Fraud:** The dataset has no verified fraud labels. Isolation Forest flags indicate unusual engagement patterns requiring human review — never confirmed fraud.
4. **Similarity ≠ Probability:** Sentence Transformer cosine similarity is a textual ranking signal, not a probability or guaranteed brand suitability score.
5. **No Calibrated Confidence Intervals:** Influencer Intel exposes point estimates (`predicted_relative_performance` and inverted `estimated_likes` when a valid median baseline exists) without calibrated uncertainty bounds.
6. The research sample included 500 creators. This export contains the 439 with saved predictions.
7. **Human-in-the-Loop Only:** Approving a plan only saves a JSON snapshot and database state. PennyPilot never contacts creators, spends money, or executes external transactions.
