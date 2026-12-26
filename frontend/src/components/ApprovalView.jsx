import React, { useState } from 'react';
import { BadgeCheck, CircleAlert, LoaderCircle, ShieldCheck } from 'lucide-react';
import { fmtNum, fmtPct, inr } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';

export function ApprovalView({ campaign, loading, onApprove }) {
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);

  const plan = campaign?.plan;
  const isApproved = campaign?.status === 'approved';

  return (
    <div className="view-stack">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">FINAL HUMAN APPROVAL</div>
            <h2>Review & sign off on campaign plan</h2>
          </div>
          <StatusBadge
            status={isApproved ? 'approved' : plan?.valid ? 'valid' : 'warn'}
            label={isApproved ? 'Approved' : plan?.valid ? 'Ready for review' : 'Incomplete'}
          />
        </div>

        {!plan ? (
          <div className="empty-state">
            <ShieldCheck size={28} />
            <strong>No plan ready for approval</strong>
            <span>Generate and validate a campaign plan in the Campaign Planner first.</span>
          </div>
        ) : (
          <>
            <div className="kpi-grid-4">
              <div className="mini-kpi"><small>Campaign</small><strong>{campaign?.brand_name || campaign?.id}</strong></div>
              <div className="mini-kpi"><small>Total spend</small><strong>{inr(plan.total_spend)}</strong></div>
              <div className="mini-kpi"><small>Creators / Posts</small><strong>{plan.creator_count} / {plan.total_posts}</strong></div>
              <div className="mini-kpi"><small>Solver status</small><strong>{plan.status}</strong></div>
            </div>

            <div className="table-wrap mt-14">
              <table>
                <thead>
                  <tr>
                    <th>Creator</th>
                    <th>Posts</th>
                    <th>Followers</th>
                    <th>Allocation</th>
                    <th>Relevance</th>
                    <th>Outlier rate</th>
                  </tr>
                </thead>
                <tbody>
                  {(plan.plan || []).map((item) => (
                    <tr key={item.creator}>
                      <td><strong>{item.creator}</strong></td>
                      <td>{item.post_count}</td>
                      <td>{fmtNum(item.followers)}</td>
                      <td>{inr(item.total_cost)}</td>
                      <td>{item.relevance_score ?? '—'}</td>
                      <td>{item.anomaly_rate !== null ? fmtPct(item.anomaly_rate) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="disclaimer mt-14">
              <ShieldCheck size={18} />
              <p>
                <strong>Human-in-the-loop by design:</strong> Clicking Approve persists this reviewed
                plan inside PennyPilot's database and writes an approval snapshot to{' '}
                <code>data/approved_campaigns/</code>. PennyPilot never contacts creators, purchases
                posts, or executes external transactions.
              </p>
            </div>

            {!plan.valid && (
              <div className="notice strong-warn mt-14">
                <CircleAlert size={15} />
                <span>Cannot approve: resolve constraint violations in Campaign Planner first.</span>
              </div>
            )}

            {isApproved ? (
              <div className="approved-message mt-14">
                <BadgeCheck size={19} />
                <span>
                  <strong>Campaign approved</strong>
                  <br />
                  <small>Approved at: {campaign.approved_at ? new Date(campaign.approved_at).toLocaleString() : 'Saved'}</small>
                </span>
              </div>
            ) : (
              <div className="approval-controls mt-14">
                <label>
                  Reviewer note (optional)
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Add review notes or sign-off rationale..."
                  />
                </label>
                <label className="creator-check mt-14">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  <span>I have reviewed all creators, budget allocations, risks, and constraint checks and explicitly approve this plan.</span>
                </label>
                <button
                  className="approve-button mt-14"
                  disabled={!plan.valid || !confirmed || loading !== ''}
                  onClick={() => onApprove(note)}
                >
                  {loading === 'approve' ? <LoaderCircle className="spin" size={16} /> : <BadgeCheck size={16} />}
                  Approve Campaign Plan
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
