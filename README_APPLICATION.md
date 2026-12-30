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

## Local startup

From the project root, run `uv sync --locked --extra dev` and `npm ci --prefix frontend`. Use separate terminals for the private Ollama server, FastAPI and Vite. The [main README](README.md) covers standard ports and Compose.

On this Windows workspace the portable Ollama runtime and model files live in the ignored virtual environment. Recreating that directory removes the local runtime and model cache. If using a system installation, use `ollama serve` and `ollama pull qwen3.5:2b` with its normal storage instead. Only the server needs Ollama.

To restart the portable setup after stopping existing processes, run each block in a separate PowerShell terminal.

```powershell
$env:OLLAMA_MODELS = "$PWD\.venv\ollama\models"
$env:OLLAMA_HOST = "127.0.0.1:11434"
.venv/ollama/ollama.exe serve
```

```powershell
uv run --locked --extra dev uvicorn src.api.main:app --host 127.0.0.1 --port 8000
```

```powershell
npm run dev --prefix frontend -- --host 127.0.0.1 --port 5173
```

Open [PennyPilot](http://127.0.0.1:5173/) and [service status](http://127.0.0.1:5173/api/health). The pool and planner can be used during model loading. The first assistant response may take longer while Qwen loads.

## Landing page

Choose **Plan a campaign** to open a brief or **Continue campaign** to return to work in progress. **Open workspace** takes you into the app. You can bookmark the [workspace](http://127.0.0.1:5173/#workspace) directly. Click the PennyPilot logo to return home without clearing the current draft.

Select **Discover**, **Plan** or **Review** in the campaign toolkit to explore a feature and open its workspace. The chart groups historical profiles by follower count in batches of up to eight and plots each group's mean predicted likes per post. The number above it is the mean across individual profiles. These estimates do not measure campaign results.

## Guided tour

The homepage opens with a spotlight on **Take a tour**. Choose **Show me around** to follow the highlights. **Show workspace** continues the walkthrough in the workspace. **Skip** closes the spotlight for this visit. **×** stops automatic invitations in this browser. You can still replay the guide from **Take a tour**. Opening the workspace directly also introduces the navigation on your first visit, unless you are resuming a campaign.

Use **Next** and **Back** or the arrow keys to move between buttons. **Open** takes you to the highlighted destination. Press Escape to leave and use **Take a tour** to replay the guide.

Choose **Practice tour** to try a plan without saving changes.

1. Pick a preset for an instant plan, or adjust the slider or amount and select **Preview plan**. **Skip preview** goes directly to workspace choices.
2. Change a post count or pause a creator. Watch how the rules and estimated likes change. **Undo** reverses the last edit and **Reset mix** restores the suggested plan.
3. Choose a workspace for contextual help. Select a checklist link or **Show me** to focus a control. **End guide** hides the tips. **Finish tour** returns to the previous screen.

The guided workspace uses normal save behavior. Saving a brief or requesting a campaign in chat creates a real record. The tour never sends messages or approves a plan.

## Try it without saving anything

1. On **Overview**, enter a whole-rupee amount under **Try the planner without saving**. Choose **Preview plan**. The preview runs the budget solver on the historical pool. It ignores the active brief and any saved selections.
2. Compare ₹50,000 with ₹5,00,000. Multiply each creator’s post count by their tier rate. The row costs should sum to the allocated amount, and allocated plus remaining should equal your input. The number of creators and posts can change. With the current rate card, ₹10,000 cannot cover the minimum four creators.
3. Choose **Clear**. Check **My campaigns** and recent activity. Neither should have a new entry. The preview has no approval action.

### What the four parts do

| Component | What to check |
| --- | --- |
| Trend Scout | In Insights, compare topic keywords with the saved April 2019 forecast. These topics provide context only. |
| Influencer Intel | In Creators, estimated likes per post come from saved GRU predictions. The advanced test requires your own post history. |
| Campaign Auditor | Review unusual engagement and text similarity. Without new captions, similarity uses the original research brief. |
| Campaign Planner | Check the allocation against the budget, at least four creators, one to three posts per creator, at most 35% per creator and up to two creators with a million or more followers. |

The assistant calls these tools in response to your requests. The creator prices follow the follower tiers in [the rate card](config/rate_card.json). Confirm actual quotes separately. A saved campaign or chat persists in your workspace.

## Campaign workflow

1. Choose **Create campaign** to start with a blank brief. Enter a description and INR budget. **Save brief** keeps a draft. **Save as New Campaign** copies the brief into a separate draft. **My campaigns** searches by name, brief or ID and opens the last saved stage. This tab remembers the active campaign ID on refresh. Unsaved edits and uploads stay in memory only while navigating inside the app.
2. For brief-specific similarity attach a UTF-8 CSV of up to 5 MB with columns `username,caption`. Put one post on each row, newest first. Quote commas and line breaks according to CSV rules. Choose **Save and view insights**. The analysis API accepts the same text in `captions_csv`.
3. MiniLM matches handles case-insensitively, ignoring leading @, and scores up to ten distinct captions per creator. It averages cosine similarity to the brief. The campaign stores the scores and counts. Attach the file again for a new analysis. A server administrator can instead provide `creator_captions.csv` beside the candidate CSV.
4. Without captions, selection uses saved research utility and similarity. With captions, automatic selection only considers matched creators and weights estimated likes by nonnegative similarity and one minus the outlier rate. At least four eligible creators must fit the budget. An unmatched creator can be manually reviewed without a similarity value.
5. In **Insights**, build a suggested plan or review creators. In **Creators**, choose **Keep my picks and fill budget** to fix your post counts and let the solver add other eligible creators. **Use only my picks** checks the exact selection, including incomplete drafts. Unchecking an existing creator excludes them from automatic allocation until selected again. **Rebuild plan** in **Budget** can change the whole mix while honoring exclusions. Check geographic, audience and custom requirements manually.
6. The assistant can analyze, generate and edit a plan. Only **Review** records your explicit sign-off. It saves the reviewed version in SQLite and a JSON snapshot under `data/approved_campaigns/`. Editing a campaign invalidates approval. No purchases, messages or campaign execution occur.

## Evidence and limits

The forecast covers April 2019. The 439 saved estimates use historical creator profiles. The upload contains captions only and does not refresh post histories. Live GRU inference takes ten chronological rows in the original eight-feature training representation before standardization. Keep the saved scaler and feature order. Confirm the exact raw feature transformations against the original notebook before importing raw post histories.

Model estimates are directional. An anomaly flag calls for human review. Similarity measures text alignment. Neither provides fraud verification or financial returns.

## Tests

```powershell
$env:TEST_OLLAMA = "1"
uv run --locked --extra dev pytest -q
npm run build --prefix frontend
```

The live test sends a development brief to the configured Ollama server. Omit the environment variable to skip it. Tests use a temporary database for campaign changes and approval snapshots.
