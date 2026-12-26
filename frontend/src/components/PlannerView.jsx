import React from 'react';
import { BadgeCheck, CircleAlert, LoaderCircle, RefreshCw, Trash2, Wallet } from 'lucide-react';
import { fmtNum, fmtPct, inr } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';

export function PlannerView({ plan, budget, loading, onOptimize, onModifyAction, onGoApproval }) {
  if (!plan) {
    return (
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">CAMPAIGN PLANNER</div>
            <h2>OR-Tools CP-SAT budget allocation</h2>
          </div>
        </div>
        <div className="empty-state">
          <Wallet size={28} />
          <strong>No campaign plan generated yet</strong>
          <span>Run the optimizer for budget {inr(budget)} or manually select creators first.</span>
          <button className="primary-button compact mt-14" onClick={onOptimize} disabled={loading !== ''}>
            {loading === 'planner' ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />}
            Generate Optimal Plan
          </button>
        </div>
      </section>
    );
  }

  const checks = plan.constraints?.checks || [];

  return (
    <div className="view-stack">
      <div className="two-col">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">ALLOCATION RESULT</div>
              <h2>Selected creators & spend</h2>
            </div>
            <div className="inline-actions">
              <StatusBadge status={plan.status} label={plan.status} />
              <StatusBadge status={plan.valid ? 'valid' : 'failed'} label={plan.valid ? 'Valid' : 'Violations'} />
            </div>
          </div>

          <div className="kpi-grid-4">
            <div className="mini-kpi"><small>Total spend</small><strong>{inr(plan.total_spend)}</strong></div>
            <div className="mini-kpi"><small>Remaining</small><strong>{inr(plan.remaining_budget)}</strong></div>
            <div className="mini-kpi"><small>Creators / Posts</small><strong>{plan.creator_count} / {plan.total_posts}</strong></div>
            <div className="mini-kpi"><small>Estimated likes</small><strong>{fmtNum(plan.estimated_likes)}</strong></div>
          </div>

          <div className="budget-meter mt-14">
            <div style={{ width: `${Math.min(100, (plan.budget_utilization || 0) * 100)}%` }} />
          </div>
          <div className="meter-caption">
            {Math.round((plan.budget_utilization || 0) * 100)}% of {inr(plan.budget)} allocated
          </div>

          <div className="table-wrap mt-14">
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
                      <small className="block muted">{item.selection_reason}</small>
                    </td>
                    <td>{fmtNum(item.followers)}</td>
                    <td>
                      <select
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
                        className="icon-btn danger"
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

          <div className="button-row mt-14">
            <button className="secondary-button" onClick={() => onModifyAction({ action: 'remove_highest_anomaly' })} disabled={loading !== ''}>
              Remove Highest Anomaly
            </button>
            <button className="secondary-button" onClick={() => onModifyAction({ action: 'reallocate_remaining' })} disabled={loading !== ''}>
              <RefreshCw size={15} /> Re-optimize Budget
            </button>
            <button className="approve-button compact" onClick={onGoApproval} disabled={!plan.valid}>
              <BadgeCheck size={15} /> Review & Approve
            </button>
          </div>
          {plan.sample_limitation && (
            <p className="notice mt-14">
              <CircleAlert size={15} /> <span>{plan.sample_limitation}</span>
            </p>
          )}
        </section>

        <div className="stack-gap">
          <section className="panel">
            <div className="eyebrow">HARD CONSTRAINTS</div>
            <h2>Validation checklist</h2>
            <div className="readiness-list mt-14">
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
              <ul className="constraint-errors mt-14">
                {plan.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
            <p className="helper mt-14">{plan.objective_note}</p>
          </section>

          <section className="panel">
            <div className="eyebrow">TRANSPARENCY</div>
            <h2>Rejected / excluded candidates</h2>
            {!plan.rejected_candidates?.length ? (
              <p className="muted">No rejected candidate notes for this run.</p>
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
