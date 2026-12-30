import React from 'react';
import { fmtNum, inr } from '../api.js';
import { PreviewForm, useBudgetPreview } from './PreviewForm.jsx';

export function BudgetPreview({ creators }) {
  const state = useBudgetPreview(creators);
  const { plan } = state;

  return (
    <section data-stop="preview" className={plan ? "card preview has-plan" : "card preview"}>
      <div className="card-head">
        <h2>Budget preview</h2>
        <span className="preview-label">Practice mode</span>
      </div>
      <p className="field-hint">Test a budget using historical scores and estimated rates. Nothing here changes your saved campaigns.</p>
      <PreviewForm state={state} />
      {plan && <div className="mt-16">
        <p role="status"><strong>{inr(plan.total_spend)} allocated</strong> out of {inr(plan.budget)} · {inr(plan.remaining_budget)} left</p>
        <p className="field-hint">{plan.creator_count} creators · {plan.total_posts} posts · {fmtNum(plan.estimated_likes)} estimated likes</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Creator</th><th>Posts</th><th>Rate per post</th><th>Cost</th><th>Est. likes</th></tr></thead>
            <tbody>{plan.plan.map(row => <tr key={row.creator}>
              <td>{row.creator}</td><td>{row.post_count}</td><td>{inr(row.price_per_post)}</td>
              <td>{inr(row.total_cost)}</td><td>{fmtNum(row.estimated_total_likes)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="field-hint">Cost equals posts × rate. Estimated likes use the creator’s saved prediction per post. Change the budget to try a different mix.</p>
      </div>}
      <details className="mt-16">
        <summary>How does PennyPilot choose creators?</summary>
        <ol className="preview-guide">
          <li><strong>Trends.</strong> In a saved campaign, your brief or topic keywords find matches in the April 2019 forecast. These topics provide context only.</li>
          <li><strong>Performance.</strong> The creator pool includes historical estimates of likes per post. The preview uses the saved research scores, so it needs only a budget.</li>
          <li><strong>Content checks.</strong> The outlier rate tells you how often engagement looked unusual. To rank creators against your own brief, attach their captions when creating a campaign. Without captions, different briefs at the same budget can yield the same plan.</li>
          <li><strong>Allocation.</strong> The planner seeks the highest combined score within budget. It needs at least four creators, allows one to three posts each, caps each creator at 35% of budget and allows up to two with a million or more followers.</li>
        </ol>
        <p className="field-hint">Create a campaign to keep a plan, edit picks or ask the assistant for changes. Approval records your decision. No money moves and no creator is contacted.</p>
      </details>
    </section>
  );
}
