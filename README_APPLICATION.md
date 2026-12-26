# PennyPilot application package

This package creates the application layer around the model artifacts already saved in Google Drive. It contains a FastAPI backend and a React/Vite human-in-the-loop interface.

## Expected project layout in Google Drive

The app expects these existing files under the PennyPilot project root:

- `models/influencer_intel/best_gru_model.pth`
- `models/influencer_intel/scaler_mean.npy`
- `models/influencer_intel/scaler_scale.npy`
- `models/campaign_auditor/anomaly/isolation_forest.joblib`
- `models/campaign_auditor/sentence_transformer/` (Sentence Transformer saved locally)
- `models/trend_scout/forecast/next_four_week_forecast.csv`
- `docs/reference_results/candidate_pool.csv`

The asset-copying step described in the conversation created these locations. The candidate pool is the saved, precomputed planner input; the runtime planner does not retrain the GRU across the full creator dataset.

## Install and run (from the PennyPilot project root)

Backend (Python 3.10+ recommended):

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\\Scripts\\activate
pip install -r backend_requirements.txt
uvicorn src.api.main:app --host 0.0.0.0 --port 8000 --reload
```

Frontend (second terminal):

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The frontend expects the backend at `http://localhost:8000`. To use a different backend URL, set `VITE_API_BASE_URL` before starting Vite.

## Human-in-the-loop workflow

1. Enter a campaign brief, audience, objective, and budget.
2. Run campaign agents to load saved topic forecasts and creator candidates.
3. Select/remove creators and change each creator's post count.
4. Recalculate. The planner checks budget, minimum four creators, no more than three posts per creator, no more than two creators with at least one million followers, and the 35% per-creator budget cap.
5. Explicitly approve. Approval writes a JSON snapshot into `data/approved_campaigns/`. No external campaign action is performed.

## Important model and data qualifications

- Trend Scout serves the saved historical forecast based on data ending March 25, 2019. It is not a live 2026 trend feed.
- Influencer Intel GRU live inference accepts a creator's latest ten post-history rows using the eight E7 sequence features. The campaign planner uses saved predictions in `candidate_pool.csv`.
- Campaign Auditor outlier flags are not proof of fraud. Semantic relevance scores are similarity/ranking signals, not probabilities.
- The saved anomaly model's feature ordering is taken from `metadata.json` when it provides `feature_columns` or `features`. If metadata lacks that field, a documented default order is used; confirm against the original training cell before using anomaly scores for high-stakes decisions.
- Candidate-pool column names are normalized through common aliases. Review the candidate CSV schema before relying on a production allocation.
- The planner uses OR-Tools CP-SAT when installed. A greedy fallback is included if OR-Tools is unavailable; that fallback is not guaranteed globally optimal.
- Expected likes are directional estimates, not guaranteed outcomes or ROI.
