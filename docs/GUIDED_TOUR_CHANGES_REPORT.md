# Guided Tour Changes Report (for Codex)

## Goal & Scope
Upgrade PennyPilot's interactive guided tour (`ProductTour`) and in-workspace contextual guide (`WorkflowGuide`) to be more hands-on, visual, accessible, and user-friendly **while retaining all existing frontend components, design tokens, routes, and backend API contracts**.

- No new npm dependencies added.
- No existing page components (`LandingPage`, `DashboardView`, `BudgetPreview`, `BriefView`, `CreatorsView`, `PlannerView`, `ApprovalView`, `ChatView`, `AgentsView`) were replaced or visually redesigned.
- No backend files were modified.

## Modified Files

| File | Summary |
| --- | --- |
| `frontend/src/components/ProductTour.jsx` | Reworked 4-screen modal (`0`: Welcome, `1`: Budget, `2`: Practice mix, `3`: Next steps) into a hands-on interactive sandbox with one-click budget presets, clickable stepper, live 4-rule validation, inline creator post/pause editing, keyboard/backdrop handling, and Back/Next plan retention. |
| `frontend/src/components/tour.css` | Added styles for pinned modal header/footer with single scrollable `.tour-content`, roadmap cards, preset budget cards, 4-tile live summary grid, rule status pills, challenge banner, creator share bars with 35% cap marker, recommended destination badge, checklist pills, and pulsing spotlight ring. Reuses existing CSS variables from `styles.css`. |
| `frontend/src/components/WorkflowGuide.jsx` | Added stage indicator (`Step X of 5`), live reactive checklist per view, `Show me` spotlight with auto-expanding `<details>` ancestors and interaction-triggered auto-clear, secondary `Auto-plan` spotlight on Insights, graceful unavailable-control feedback, and `Replay tour` button. |
| `frontend/src/components/PreviewForm.jsx` | Backwards-compatible enhancement: extracted `previewAmount(rawValue)` from `useBudgetPreview` and added optional `showSuggestions = true` prop on `PreviewForm`. `BudgetPreview.jsx` behavior and rendering are unchanged. |
| `frontend/src/components/Workflow.jsx` | Added `data-guide="build-plan"` anchor to the existing `Build suggested plan` / `View budget plan` button in `Insights` (zero visual/behavioral change). |
| `frontend/src/App.jsx` | Added `openTour(trigger)` / `tourOpener` ref so dismissing the tour restores focus to the exact button that opened it (e.g., `Replay tour` inside `WorkflowGuide` or sidebar `Take a tour`). Passed `onOpenTour` to `WorkflowGuide`. |

## Detailed Behavioral Changes

### 1. `PreviewForm.jsx` (API-compatible extension)
- `useBudgetPreview(creators)` now also returns `previewAmount(rawValue)` which validates whole rupees (`1..100000000`), checks the 4-creator `minimum`, hits stateless `POST /api/planner/optimize`, sets `plan`/`error`/`busy`, and returns the result.
- `PreviewForm` accepts `showSuggestions = true` (default preserves Overview's `BudgetPreview` unchanged). `ProductTour` passes `showSuggestions={false}` when displaying richer preset cards.

### 2. `ProductTour.jsx` & `tour.css`
- **Storage key preserved:** `pennypilot.tour.v1` (`'completed'` on Step 3 exit, `'dismissed'` otherwise). `shouldInvite()` contract unchanged.
- **Step 0 — Welcome:** Keeps `FlightArt`, adds 3-step roadmap (`Try a budget`, `Test the mix`, `Start guided`), and distinguishes copy when `active || unsaved` ("Your current campaign stays untouched...").
- **Step 1 — Budget:**
  - Displays solver rule pills (`4+ creators`, `1–3 posts each`, `≤35% per creator`, `≤2 mega (1M+)`).
  - Adds 3 one-click preset scenario cards computed from real `preview.minimum`: `Starter` (`1×`), `Balanced` (`5×`), `Growth` (`10×`), filtered to `<= 100000000`. Clicking runs `previewAmount(amount)` directly and advances to Step 2.
  - Retains custom `PreviewForm` input + `Preview plan` button + minimum-budget validation warning.
  - Shows a clear empty-pool fallback notice when `creators.length === 0`.
  - **Bug fixed:** Going `Back` from Step 2 to Step 1 retains `preview.plan` and surfaces a `Review plan` button so the user does not have to re-run the solver to return to Step 2. (Editing the budget input still clears `plan` via `changeAmount`.)
- **Step 2 — Practice Mix (`PracticePlan`):**
  - Replaced single-creator `<select>` dropdown with a full interactive creator mix board displaying all planned creators simultaneously.
  - Live 4-tile summary strip (`Total spend` + `%`, `Remaining`/`Over budget`, `Est. likes` + live delta vs. suggested plan, `Active mix` creators/posts) with `aria-live="polite"`.
  - Live 4-rule validation pills derived from `plan.constraints` (with fallback defaults `4`, `0.35`, `2`):
    1. `Within budget` (`spend <= budget`)
    2. `Min X creators` (`activeCount >= minCreators`)
    3. `≤Y% cap` (`cost <= floor(budget * capFraction)`)
    4. `Max Z mega (1M+)` (`megaCount <= maxMega`)
  - Interactive `"Try it"` challenge banner flips to a completion state once the user edits any post count or pauses/restores a creator.
  - Per-creator card includes follower mega badge (`1M+`), diff badge (`Suggested`, `+N posts`, `-N posts`, `Paused`), inline `1 / 2 / 3` post buttons, `Pause` / `Restore` toggle, and share-of-budget bar (scaled to 50% width) with a vertical cap tick mark.
  - `Reset mix` restores original suggested post counts and active states (single-line, `white-space: nowrap; flex: none` on mobile).
- **Step 3 — Destinations:**
  - Marks primary action (`Create campaign` or `Continue campaign`) with a `Recommended` badge.
  - Adds `Browse Overview` (`dashboard`) option alongside `Explore creators` and `PennyPilot Assistant` (still hidden when `unsaved`).
  - Explains that picking a workspace enables the live Campaign Guide with `Show me` spotlights.
- **Navigation, Layout & Accessibility:**
  - Pinned header & footer inside `.product-tour[open]` (`display: flex; flex-direction: column; overflow: hidden`) with a single scroll container on `.tour-content` (`flex: 1 1 auto; min-height: 0; overflow-y: auto`) — avoids nested scrollbars on desktop and mobile.
  - Note: `.product-tour[open]` is intentionally scoped so closed `<dialog>` retains UA `display: none`.
  - `content.current.scrollTop` resets to `0` on step change; heading receives focus (`preventScroll: true`).
  - Clickable `<ol className="tour-progress">` stepper (Step 2 disabled until `preview.plan` exists).
  - Backdrop click closes dialog (`event.target === dialog.current`); `Escape` closes via `onCancel`.
  - `ArrowLeft` / `ArrowRight` navigate steps only when `!preview.busy` and focus is not inside `INPUT`, `SELECT`, `TEXTAREA`, or `contentEditable`.
  - Step indicator `Guided tour · X/3` in top bar.

### 3. `WorkflowGuide.jsx`
- **New optional prop:** `onOpenTour(triggerElement)`. All existing props preserved.
- Adds stage badge (`Brief · Step 1 of 5`, `Insights · Step 2 of 5`, `Creators · Step 3 of 5`, `Budget · Step 4 of 5`, `Review · Step 5 of 5`, `Assistant guide`).
- Adds live per-step checklist items (`Describe campaign`, `Set budget (₹)`, `Save & view insights`, `X/4 min creators picked`, `Plan generated`, `All rules passing`, etc.).
- **Pure render check for Insights secondary action:** `canBuildPlan` is computed directly from `campaign.analysis` and `campaign.budget` (matching `Workflow.jsx` eligibility rules) instead of reading DOM refs during render, so `Auto-plan` appears on first render when eligible.
- **Spotlight (`Show me` / `Auto-plan`):**
  - If target is missing or disabled, displays a polite inline message instead of failing silently.
  - Auto-expands any collapsed `<details>` ancestor before focusing/scrolling.
  - Applies `.guide-highlight` (pulsing outline, disabled under `prefers-reduced-motion: reduce`), shows feedback strip, and auto-clears on `pointerdown`, `input`, `change`, or after 6 seconds.

### 4. `App.jsx`
- Tracks `tourOpener` ref passed from both sidebar `Take a tour` and `WorkflowGuide`'s `Replay tour`.
- When closing the tour without selecting a destination (`target` falsy), restores focus to `tourOpener.current` if connected, falling back to `launcher.current`.

## Verification Performed

### Build
- `npm ci --prefix frontend` — succeeded (69 packages, 0 vulnerabilities).
- `npm run build --prefix frontend` — succeeded (`dist/assets/index-BFPqjuzN.css` 59.12 kB, `dist/assets/index-ojGR7RVq.js` 265.30 kB).

### Interactive Browser QA (Desktop `1280×800` & Mobile `390×844`)
Tested using a local Vite dev server (`127.0.0.1:5173`) paired with a temporary scratch mock API loading the **real** 439-creator `docs/reference_results/candidate_pool.csv` (because `.venv` / Python backend packages were not installed in this checkout). The scratch server was not added to the repo and was stopped after testing.

Passed checks:
- Landing page loads with `439` creators, **0 console errors** across all flows.
- Step 0 welcome modal fits `1280×800` cleanly (`580×664px`, no scrollbar, pinned header/footer).
- Step 1 shows rule pills, 3 presets (`Starter ₹20,000`, `Balanced ₹1,00,000`, `Growth ₹2,00,000`), custom input; entering `10000` shows the `₹20,000` minimum 4-creator validation alert.
- Clicking `Balanced` runs `/api/planner/optimize` and advances to Step 2 with 6 creators / 11 posts (`₹90,000` spend, `₹10,000` remaining, `39,712` est. likes).
- `Back` from Step 2 to Step 1 retains `Balanced` active state and `Review plan` button without re-fetching.
- Editing posts to 3 triggers live likes delta, over-budget / `≤35% cap` warnings, and switches challenge banner to done state. Pausing creators below 4 flips `Min 4 creators` amber. `Reset mix` restores valid suggested state.
- Step 3 displays `Recommended` badge on `Create campaign`, `Browse Overview`, and pinned footer. Clickable stepper jumps between Step 2 and Step 3 cleanly.
- Brief → Insights (`₹1,00,000`) → Budget (`Step 4 of 5`): `Show me` spotlights description (auto-clears on input), checklist ticks reactively, Insights shows both `Show me` and `Auto-plan` (after aligning mock `/analyze` to return all 439 candidates like `src/agents/analysis.py:list_candidates(limit=500)`).
- `Replay tour` → `Escape` restores focus directly to the `Replay tour` button (not sidebar `Take a tour`).
- Mobile `390×844`: zero horizontal overflow, zero nested scrollbars, pinned header/footer, single-line `Reset mix`.

## Issues Found & Fixed During Testing
1. **Nested vertical scrollbars & footer below fold** (desktop & mobile Step 0/2/3): fixed by switching `.product-tour[open]` to flex column with a single scrollable `.tour-content` and removing `max-height`/`overflow-y` from `.tour-mix-list`.
2. **Mobile `Reset mix` two-line wrap:** fixed via `.tour-mix-footer .tour-link { flex: none; white-space: nowrap; }`.
3. **Focus returning to sidebar on `Replay tour` → `Escape`:** fixed with `tourOpener` ref in `App.jsx` and passing `e.currentTarget` from `WorkflowGuide.jsx`.
4. **First-render timing bug caught during code review:** `WorkflowGuide`'s `Auto-plan` check previously read `panel.current` during render; refactored to compute `canBuildPlan` purely from `campaign.analysis` and `campaign.budget`.

## Known Limitations / Suggested Follow-Ups for Codex
- **Real backend test:** This environment did not have `.venv` / FastAPI / OR-Tools / Ollama installed, so automated tests ran against a scratch mock API using the real `candidate_pool.csv`. Consider running the real backend + `uv run --locked --extra dev pytest -q` and re-checking live OR-Tools plans, brief-specific caption CSV analysis, and `ChatView` guidance with Ollama online.
- **Line endings:** Note the repo files originally used CRLF; check `git diff --ignore-cr-at-eol` if needed when reviewing diffs.
- **Docs update (optional):** `README_APPLICATION.md` has a "Guided tour" section describing the previous tour wording (`select` dropdown / `Finish tour`). Update it if you want docs to reflect the new interactive mix board, preset cards, and `Replay tour` link.
