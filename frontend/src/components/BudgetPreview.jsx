import React, { useState } from 'react';
import { Calculator, LoaderCircle } from 'lucide-react';
import { apiRequest, fmtNum, inr } from '../api.js';

export function BudgetPreview({ creators }) {
  const [amount, setAmount] = useState('');
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const budget = Number(amount);
  const valid = Number.isInteger(budget) && budget > 0 && budget <= 100000000;

  function changeAmount(value) {
    setAmount(value);
    setPlan(null);
    setError('');
  }

  const cheapest = creators.filter(c => c.predicted_likes != null && c.score_per_post != null)
    .map(c => c.price_per_post).sort((a, b) => a - b).slice(0, 4);
  const minimum = cheapest.length === 4 ? cheapest.reduce((sum, price) => sum + price, 0) : null;

  async function preview(event) {
    event.preventDefault();
    if (!valid || busy) return;
    if (minimum && budget < minimum) {
      setError(`A plan needs four creators. One post each from the four lowest-priced eligible profiles costs ${inr(minimum)}. Increase the budget by at least ${inr(minimum - budget)}.`);
      return;
    }
    setBusy(true);
    setError('');
    setPlan(null);
    try {
      // The stateless solver endpoint never writes a campaign or activity entry.
      const result = await apiRequest('/api/planner/optimize', {
        method: 'POST', body: JSON.stringify({ budget }),
      });
      if (result.valid) setPlan(result);
      else setError('No valid allocation found. Try a larger budget to fit at least four creators.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card preview">
      <div className="eyebrow">Budget preview</div>
      <h2>Try the planner without saving</h2>
      <p className="field-hint">
        Enter a budget to see which creators fit. This preview uses historical scores and estimated rates.
        It ignores any active campaign and leaves your workspace unchanged.
      </p>
      <form className="toolbar-inline" onSubmit={preview}>
        <input type="number" min="1" max="100000000" step="1" required aria-label="Preview budget in rupees"
          placeholder="Budget in ₹" value={amount} disabled={busy} onChange={e => changeAmount(e.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={busy || !valid}>
          {busy ? <LoaderCircle size={16} className="spin" /> : <Calculator size={16}/>}
          {busy ? 'Calculating…' : 'Preview plan'}
        </button>
        {amount && <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => changeAmount('')}>Clear</button>}
      </form>
      {amount && !valid && <p className="field-hint">Use whole rupees between ₹1 and ₹10,00,00,000.</p>}
      {error && <p role="alert" className="callout callout-warn mt-16">{error}</p>}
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
