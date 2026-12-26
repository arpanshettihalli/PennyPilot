import React, { useMemo, useState } from 'react';
import { CircleAlert, LoaderCircle, RefreshCw, Search, Users } from 'lucide-react';
import { fmtNum, fmtPct, inr, rateForFollowers } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';

export function CreatorsView({ creators, budget, selected, onToggle, onSetPosts, onOptimize, loading }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [onlySelected, setOnlySelected] = useState(false);

  const categories = useMemo(
    () => ['all', ...Array.from(new Set(creators.map((c) => c.category || 'Unspecified'))).sort()],
    [creators]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return creators.filter((c) => {
      if (onlySelected && !selected[c.creator]?.selected) return false;
      if (category !== 'all' && (c.category || 'Unspecified') !== category) return false;
      if (
        q &&
        !c.creator.toLowerCase().includes(q) &&
        !(c.category || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [creators, search, category, onlySelected, selected]);

  const pickedList = useMemo(
    () =>
      Object.entries(selected)
        .filter(([, v]) => v.selected)
        .map(([name, v]) => {
          const meta = creators.find((c) => c.creator === name);
          const followers = meta?.followers || 0;
          const rate = meta?.price_per_post || rateForFollowers(followers);
          const posts = Number(v.post_count || 1);
          return { creator: name, followers, rate, posts, cost: rate * posts };
        }),
    [selected, creators]
  );

  const totalCost = pickedList.reduce((acc, x) => acc + x.cost, 0);
  const perCreatorCap = Math.floor(budget * 0.35);
  const megaCount = pickedList.filter((x) => x.followers >= 1000000).length;

  const liveWarnings = [];
  if (pickedList.length > 0) {
    if (pickedList.length < 4) liveWarnings.push(`Need at least 4 distinct creators (currently ${pickedList.length}).`);
    if (megaCount > 2) liveWarnings.push(`Max 2 creators with 1M+ followers allowed (currently ${megaCount}).`);
    if (totalCost > budget) liveWarnings.push(`Total cost (${inr(totalCost)}) exceeds budget (${inr(budget)}).`);
    pickedList.forEach((p) => {
      if (p.cost > perCreatorCap) liveWarnings.push(`${p.creator} exceeds 35% cap (${inr(p.cost)} > ${inr(perCreatorCap)}).`);
    });
  }

  return (
    <div className="view-stack">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">CREATOR SELECTION</div>
            <h2>Filter & review candidates</h2>
          </div>
          <span className="count-pill">{pickedList.length} selected · {inr(totalCost)}</span>
        </div>

        <div className="toolbar-row">
          <div className="search-input">
            <Search size={15} />
            <input
              placeholder="Search creators or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'all' ? 'All categories' : cat}
              </option>
            ))}
          </select>
          <label className="checkbox-pill">
            <input
              type="checkbox"
              checked={onlySelected}
              onChange={(e) => setOnlySelected(e.target.checked)}
            />
            Selected only
          </label>
        </div>

        {liveWarnings.length > 0 && (
          <div className="notice strong-warn mt-14">
            <CircleAlert size={15} />
            <div>
              <strong>Constraint preview warnings:</strong>
              {liveWarnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          </div>
        )}

        {!creators.length ? (
          <div className="empty-state">
            <Users size={26} />
            <strong>No candidate pool loaded</strong>
            <span>
              Run Campaign Agents or place your Google Drive <code>candidate_pool.csv</code> in{' '}
              <code>docs/reference_results/</code>.
            </span>
          </div>
        ) : (
          <div className="table-wrap mt-14">
            <table>
              <thead>
                <tr>
                  <th>Creator</th>
                  <th>Followers</th>
                  <th>Pred. likes</th>
                  <th>Relevance</th>
                  <th>Outlier rate</th>
                  <th>Rate / post</th>
                  <th>Posts</th>
                  <th>Creator cost</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 120).map((c) => {
                  const sel = selected[c.creator];
                  const posts = Number(sel?.post_count || 1);
                  const cost = sel?.selected ? c.price_per_post * posts : 0;
                  return (
                    <tr key={c.creator} className={sel?.selected ? 'selected-row' : ''}>
                      <td>
                        <label className="creator-check">
                          <input type="checkbox" checked={!!sel?.selected} onChange={() => onToggle(c.creator)} />
                          <span>
                            <b>{c.creator}</b>
                            <small>{c.category || 'Unspecified'}</small>
                          </span>
                        </label>
                      </td>
                      <td>{fmtNum(c.followers)}</td>
                      <td>{c.predicted_likes !== null ? fmtNum(c.predicted_likes) : <StatusBadge status="unavailable" label="No GRU" />}</td>
                      <td>{c.relevance_score !== null ? c.relevance_score.toFixed(3) : '—'}</td>
                      <td>{c.anomaly_rate !== null ? fmtPct(c.anomaly_rate) : '—'}</td>
                      <td>{inr(c.price_per_post)}</td>
                      <td>
                        <select
                          value={posts}
                          disabled={!sel?.selected}
                          onChange={(e) => onSetPosts(c.creator, Number(e.target.value))}
                        >
                          <option value={1}>1</option>
                          <option value={2}>2</option>
                          <option value={3}>3</option>
                        </select>
                      </td>
                      <td>{sel?.selected ? <strong>{inr(cost)}</strong> : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="button-row mt-14">
          <button className="primary-button" onClick={onOptimize} disabled={loading !== '' || !creators.length}>
            {loading === 'planner' ? <LoaderCircle className="spin" size={16} /> : <RefreshCw size={16} />}
            {pickedList.length > 0 ? 'Recalculate Selected Creators' : 'Auto-Optimize with OR-Tools CP-SAT'}
          </button>
        </div>
      </section>
    </div>
  );
}
