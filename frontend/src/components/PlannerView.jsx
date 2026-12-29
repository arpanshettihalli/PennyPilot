import React from 'react';
import { BadgeCheck, CircleAlert, LoaderCircle, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { fmtNum, fmtPct, inr } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';

export function PlannerView({ plan, budget, loading, onOptimize, onModifyAction, onGoApproval }) {
  if (!plan) {
    return (
      <section className="card">
        <div className="card-head">
          <div>
            <div className="eyebrow">CAMPAIGN PLANNER</div>
            <h2>Campaign budget planner</h2>
          </div>
        </div>
        <div className="empty-box">
          <Wallet size={28} />
          <strong>No campaign plan generated yet</strong>
          <span>Run the optimizer for budget {inr(budget)} or manually select creators first.</span>
          <button className="btn btn-primary btn-sm mt-16" data-guide="generate" onClick={onOptimize} disabled={loading !== ''}>
            {loading === 'planner' ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
            Generate Plan
          </button>
        </div>
      </section>
    );
  }

  const checks = plan.constraints?.checks || [];

  return (
    <div className="page-stack">
      <div className="split-layout">
        <section className="card">
          <div className="card-head">
            <div>
              <div className="eyebrow">ALLOCATION RESULT</div>
              <h2>Selected creators & spend</h2>
            </div>
            <div className="toolbar-inline">
              <StatusBadge status={plan.status} label={plan.status} />
              <StatusBadge status={plan.valid ? 'valid' : 'failed'} label={plan.valid ? 'Valid' : 'Violations'} />
            </div>
          </div>

          <div className="grid-4">
            <div className="metric-tile"><small>Total spend</small><strong>{inr(plan.total_spend)}</strong></div>
            <div className="metric-tile"><small>Remaining</small><strong>{inr(plan.remaining_budget)}</strong></div>
            <div className="metric-tile"><small>Creators / Posts</small><strong>{plan.creator_count} / {plan.total_posts}</strong></div>
            <div className="metric-tile"><small>Estimated likes</small><strong>{fmtNum(plan.estimated_likes)}</strong></div>
          </div>

          <div className="budget-track mt-16">
            <div className="budget-fill" style={{ width: `${Math.min(100, (plan.budget_utilization || 0) * 100)}%` }} />
          </div>
          <div className="meter-caption">
            {Math.round((plan.budget_utilization || 0) * 100)}% of {inr(plan.budget)} allocated
          </div>

          <div className="table-wrap mt-16">
            <table>
              <thead>
                <tr>
                  <th>Creator</th>
                  <th>Followers</th>
                  <th>Posts</th>
                  <th>Cost / post</th>
                  <th>Total cost</th>
                  <th>Relevance</th>
                  <th>Outlier</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(plan.plan || []).map((item) => (
                  <tr key={item.creator}>
                    <td>
                      <strong>{item.creator}</strong>
                      <small className="block text-muted">{item.selection_reason}</small>
                    </td>
                    <td>{fmtNum(item.followers)}</td>
                    <td>
                      <select
                        aria-label={String(item.creator) + ' posts'}
                        disabled={loading !== ''}
                        value={item.post_count}
                        onChange={(e) =>
                          onModifyAction({
                            action: 'set_post_count',
                            creator_name: item.creator,
                            post_count: Number(e.target.value),
                          })
                        }
                      >
                        <option value={1}>1</option>
                        <option value={2}>2</option>
                        <option value={3}>3</option>
                      </select>
                    </td>
                    <td>{inr(item.price_per_post)}</td>
                    <td><strong>{inr(item.total_cost)}</strong></td>
                    <td>{item.relevance_score ?? '—'}</td>
                    <td>{item.anomaly_rate !== null ? fmtPct(item.anomaly_rate) : '—'}</td>
                    <td>
                      <button
                        className="btn btn-ghost btn-sm danger"
                        disabled={loading !== ''}
                        title="Remove creator"
                        onClick={() => onModifyAction({ action: 'remove_creator', creator_name: item.creator })}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="toolbar-inline mt-16">
            <button className="btn btn-secondary" onClick={() => onModifyAction({ action: 'remove_highest_anomaly' })} disabled={loading !== ''}>
              Remove highest outlier rate
            </button>
            <button className="btn btn-secondary" onClick={() => onModifyAction({ action: 'reallocate_remaining' })} disabled={loading !== ''}>
              <RefreshCw size={15} /> Rebuild plan
            </button>
            <button className="btn btn-success btn-sm" data-guide="review" onClick={onGoApproval} disabled={!plan.valid}>
              <BadgeCheck size={15} /> Review plan
            </button>
          </div>
          <p className="field-hint">Rebuilding can change all post counts and creators. To keep specific choices, use the Creators step.</p>
          {plan.historical_topics?.length > 0 && (
            <p className="field-hint">April 2019 topics matching your brief — {plan.historical_topics.map(t => t.replaceAll('_', ' ')).join(', ')}. Historical context only.</p>
          )}
          {plan.excluded_creators?.length > 0 && (
            <p className="field-hint">Excluded from recalculation — {plan.excluded_creators.join(', ')}. Select them again in Creators to include them.</p>
          )}
          {plan.sample_limitation && (
            <p className="callout callout-info mt-16">
              <CircleAlert size={15} /> <span>{plan.sample_limitation}</span>
            </p>
          )}
        </section>

        <div className="page-stack">
          <section className="card">
            <div className="eyebrow">Budget and creator rules</div>
            <h2 data-guide="checks" tabIndex={-1}>Validation checklist</h2>
            <div className="readiness-list mt-16">
              {checks.map((chk, idx) => (
                <div className="readiness-row" key={idx}>
                  <div>
                    <strong>{chk.name}</strong>
                    <small>Rule: {chk.rule} · Actual: {String(chk.actual)}</small>
                  </div>
                  <StatusBadge status={chk.passed ? 'passed' : 'failed'} label={chk.passed ? 'Pass' : 'Fail'} />
                </div>
              ))}
            </div>
            {plan.errors?.length > 0 && (
              <ul className="constraint-errors mt-16">
                {plan.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
            <p className="field-hint mt-16">{plan.objective_note}</p>
          </section>

          <section className="card">
            <div className="eyebrow">TRANSPARENCY</div>
            <h2>Rejected / excluded candidates</h2>
            {!plan.rejected_candidates?.length ? (
              <p className="text-muted">No rejected candidate notes for this run.</p>
            ) : (
              <div className="rejected-list">
                {plan.rejected_candidates.slice(0, 12).map((r, i) => (
                  <div className="rejected-row" key={i}>
                    <strong>{r.creator}</strong>
                    <small>{r.reason}</small>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
