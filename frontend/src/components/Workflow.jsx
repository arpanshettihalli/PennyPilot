import React, { useState } from 'react';
import { ArrowRight, Check, FolderKanban, Search } from 'lucide-react';
import { inr, fmtNum, fmtPct } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';
import { AgentsView } from './AgentsView.jsx';

const stages = [
  ['brief', 'Brief'], ['agents', 'Insights'], ['creators', 'Creators'],
  ['planner', 'Budget'], ['approval', 'Review'],
];

export const titleOf = c => c?.brand_name || c?.brief?.slice(0, 60) || 'New campaign';

export function resumeStep(c) {
  if (c?.status === 'approved') return 'approval';
  if (c?.plan) return 'planner';
  return c?.analysis ? 'agents' : 'brief';
}

export function CampaignSteps({ campaign, tab, navigate, dirty, pending, loading }) {
  const complete = [!!campaign && !dirty, !!campaign?.analysis, !!campaign?.plan && !pending,
    campaign?.plan?.valid && !pending, campaign?.status === 'approved' && !pending];
  const enabled = [true, !!campaign?.analysis, true, !!campaign?.analysis || !!campaign?.plan, !!campaign?.plan?.valid];
  return (
    <section className="stepper-wrap">
      <div className="stepper-top">
        <div className="stepper-campaign-title">
          <strong>{titleOf(campaign)}</strong>
          {campaign && <span>{inr(campaign.budget)}</span>}
        </div>
        <StatusBadge status={dirty || pending ? 'warn' : campaign?.status || 'draft'}
          label={dirty ? 'Unsaved brief' : pending ? 'Unsaved selections' : campaign?.status || 'draft'} />
      </div>
      <nav className="stepper-list" aria-label="Campaign progress">
        {stages.map(([id, label], i) => (
          <button key={id} className={'step-btn ' + (id === tab ? 'active' : complete[i] ? 'done' : '')}
            disabled={!enabled[i] || !!loading} aria-current={id === tab ? 'step' : undefined} onClick={() => navigate(id)}>
            <span className="step-num" aria-hidden="true">{complete[i] ? <Check size={14}/> : i+1}</span>
            <span className="step-label">{label}</span>
          </button>
        ))}
      </nav>
    </section>
  );
}

export function CampaignList({ campaigns, campaign, onSelectCampaign, onNavigate, compact = false }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const visible = compact ? campaigns.slice(0, 5) : campaigns.filter(c =>
    (!status || c.status === status) &&
    [c.brand_name, c.brief, c.id].some(s => s?.toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <section className={compact ? "card" : "card campaign-library"}>
      <div className="card-head">
        <h2>{compact ? 'Recent campaigns' : 'My campaigns'}</h2>
        <button className={compact ? "text-action" : "btn btn-primary"} onClick={() => onNavigate(compact ? 'campaigns' : 'new')}>
          {compact ? 'View all' : 'Create campaign'} <ArrowRight size={14} />
        </button>
      </div>
      {!compact && campaigns.length > 0 && <div className="toolbar">
        <div className="search-box"><Search size={16} /><input aria-label="Search campaigns" placeholder="Search by brand, brief or ID"
          value={query} onChange={e => setQuery(e.target.value)} /></div>
        <select aria-label="Campaign status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All stages</option>
          {['draft', 'analyzed', 'planned', 'approved'].map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </div>}
      <div className="compact-list">
        {visible.map(c => <button key={c.id} onClick={() => onSelectCampaign(c.id)}
          className={'conv-btn ' + (campaign?.id === c.id ? 'active' : '')}>
          <div><strong>{titleOf(c)}</strong>
            <small>{inr(c.budget)} · {new Date(c.updated_at).toLocaleString()}</small>
            {!compact && <small>{c.id} · {c.brief.slice(0, 110)}</small>}
          </div>
          <StatusBadge status={c.status} />
        </button>)}
        {!visible.length && (!compact && !campaigns.length ? (
          <div className="empty-box">
            <span className="empty-icon"><FolderKanban size={22}/></span>
            <h3>No saved campaigns yet</h3>
            <p>Create a campaign and save your brief to return here for creator selections, budget plans and approvals.</p>
          </div>
        ) : <p className="text-muted">{campaigns.length ? 'No matching campaigns.' : 'Your saved campaigns will appear here.'}</p>)}
      </div>
    </section>
  );
}

export function Insights({ campaign, health, navigate, onOptimize, pending, loading }) {
  const a = campaign.analysis;
  const topics = (a.trends?.topics || []).filter(t => t.query_match_score > 0).slice(0, 3);
  const scored = a.brief_scored_count > 0;
  const candidates = a.creators.filter(c => c.predicted_likes != null && c.price_per_post <= campaign.budget * 0.35 &&
    (!scored || c.brief_relevance != null));
  if (!scored) candidates.sort((a,b) => b.predicted_likes - a.predicted_likes);
  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-head">
          <div><div className="eyebrow">Campaign insights</div><h2>Choose how to build your plan</h2></div>
          <div className="toolbar-inline">
            <button className="btn btn-secondary" data-guide="compare" onClick={() => navigate('creators')}>Review creators</button>
            {!pending && <button className="btn btn-primary" data-guide="build-plan" disabled={!!loading || (!campaign.plan && candidates.length < 4)}
              onClick={() => campaign.plan ? navigate('planner') : onOptimize()}>
              {campaign.plan ? 'View budget plan' : loading ? 'Building plan…' : 'Build suggested plan'} <ArrowRight size={15}/>
            </button>}
          </div>
        </div>
        <p>{a.sample_limitation}</p>
        {pending && <p className="field-hint">Review your selected creators to calculate a new plan.</p>}
        {candidates.length < 4 && <p className="callout callout-warn">Automatic planning needs four eligible creators. Check your budget and caption coverage.</p>}
      </section>
      <div className="grid-2">
        <section className="card">
          <div className="eyebrow">Creator performance</div>
          <h2>{scored ? 'Closest caption matches' : 'Highest estimated likes per post'}</h2>
          <p className="field-hint">Profiles within the 35% per-creator cap. The final mix also depends on cost and engagement patterns.</p>
          {candidates.slice(0, 4).map(c => <div className="readiness-row" key={c.creator}>
            <div><strong>{c.creator}</strong><small>{fmtNum(c.predicted_likes)} estimated likes · {fmtPct(c.anomaly_rate)} outlier rate</small></div>
            <strong>{inr(c.price_per_post)} / post</strong>
          </div>)}
        </section>
        <section className="card page-stack">
          <div>
            <div className="eyebrow">Content trends and opportunities</div>
            <h2>April 2019 forecast</h2>
            <p className="field-hint">{topics.length ? 'Historical topics matching your keywords' : a.trends?.available ? 'No historical topics matched your keywords.' : 'Historical trends are unavailable.'}</p>
            {topics.map(t => <div className="readiness-row" key={t.topic}>
              <strong>{t.topic.replaceAll('_',' ')}</strong>
              {t.forecast_post_penetration_pct != null && <span>{fmtNum(t.forecast_post_penetration_pct, 2)}% of posts</span>}
            </div>)}
          </div>
          <div><div className="eyebrow">Creator and content checks</div>
            <p>Higher similarity means closer wording or meaning. Outliers are unusual engagement patterns worth checking. Verify audience, location and brand requirements yourself.</p>
          </div>
        </section>
      </div>
      <details className="card"><summary>Detailed forecasts, model checks and individual tests</summary>
        <div className="mt-16"><AgentsView campaign={campaign} health={health} analysis={a} /></div>
      </details>
    </div>
  );
}
