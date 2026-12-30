import React, { useState } from 'react';
import { Calculator, LoaderCircle } from 'lucide-react';
import { apiRequest, inr } from '../api.js';

export function useBudgetPreview(creators) {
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

  async function previewAmount(rawValue) {
    const nextBudget = Number(rawValue);
    const nextValid = Number.isInteger(nextBudget) && nextBudget > 0 && nextBudget <= 100000000;
    if (!nextValid || busy) return;
    setAmount(String(nextBudget));
    if (minimum && nextBudget < minimum) {
      setPlan(null);
      setError(`A plan needs four creators. One post each from the four lowest-priced eligible profiles costs ${inr(minimum)}. Increase the budget by at least ${inr(minimum - nextBudget)}.`);
      return;
    }
    setBusy(true);
    setError('');
    setPlan(null);
    try {
      // The stateless solver endpoint never writes a campaign or activity entry.
      const result = await apiRequest('/api/planner/optimize', {
        method: 'POST', body: JSON.stringify({ budget: nextBudget }),
      });
      if (result.valid) {
        setPlan(result);
        return result;
      }
      setError('No valid allocation found. Try a larger budget to fit at least four creators.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function preview(event) {
    event.preventDefault();
    return previewAmount(amount);
  }

  return { amount, plan, error, busy, valid, minimum, preview, previewAmount, changeAmount };
}

export function PreviewForm({ state, onResult, guided = false, showSuggestions = true }) {
  const { amount, error, busy, valid, minimum, preview, changeAmount } = state;
  async function submit(event) {
    const result = await preview(event);
    if (result) onResult?.(result);
  }

  return (
    <>
      <form className="toolbar-inline" onSubmit={submit}>
        <input type="number" min="1" max="100000000" step="1" required aria-label="Preview budget in rupees"
          placeholder="Budget in ₹" value={amount} disabled={busy} onChange={e => changeAmount(e.target.value)} />
        <button className="btn btn-primary" type="submit" disabled={busy || !valid}>
          {busy ? <LoaderCircle size={16} className="spin" /> : <Calculator size={16}/>}
          {busy ? 'Calculating…' : 'Preview plan'}
        </button>
        {!guided && amount && <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => changeAmount('')}>Clear</button>}
      </form>
      {amount && !valid && <p className="field-hint">Use whole rupees between ₹1 and ₹10,00,00,000.</p>}
      {error && <p role="alert" className="callout callout-warn mt-16">{error}</p>}
      {showSuggestions && minimum > 0 && (
        <div className="budget-suggestions">
          <span>Try a budget</span>
          {[minimum, minimum * 5, minimum * 10].filter(n => n <= 100000000).map(n =>
            <button className="chip-toggle" key={n} disabled={busy} type="button"
              aria-pressed={Number(amount) === n} onClick={() => changeAmount(String(n))}>{inr(n)}</button>
          )}
        </div>
      )}
    </>
  );
}
