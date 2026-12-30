import React from 'react';
import {
  Activity,
  ArrowUpRight,
  Bot,
  CircleAlert,
  Clock,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { FlightArt } from './FlightArt.jsx';
import { BudgetPreview } from './BudgetPreview.jsx';
import { CampaignList, titleOf } from './Workflow.jsx';
import { StatusBadge } from './StatusBadge.jsx';
import { fmtNum, inr } from '../api.js';
import { serviceMessage } from '../errors.js';

function CreatorPool({ creators, onExplore }) {
  const tiers = new Map();
  for (const creator of [...creators].sort((a, b) => a.followers - b.followers)) {
    const label = creator.category || 'Unspecified';
    tiers.set(label, (tiers.get(label) || 0) + 1);
  }
  const peak = Math.max(1, ...tiers.values());

  return (
    <section className="card creator-pool">
      <div className="card-head">
        <h2>Creator pool</h2>
        <button className="text-action" onClick={onExplore}>Explore <ArrowUpRight size={16}/></button>
      </div>
      <p className="field-hint">{creators.length
        ? fmtNum(creators.length) + ' historical profiles by follower count'
        : 'No historical profiles loaded.'}</p>
      <dl className="pool-bars">
        {Array.from(tiers, ([tier, count]) => (
          <div key={tier}>
            <dt>{tier}</dt>
            <dd><span aria-hidden="true"><i style={{ width: (100 * count / peak) + '%' }} /></span>{fmtNum(count)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function DashboardView({
  health,
  campaign,
  campaigns,
  activity,
  onSelectCampaign,
  onNavigate,
  hasDraft,
  creators,
}) {
  const plan = campaign?.plan;
  const budget = campaign?.budget;
  const allocated = plan?.total_spend || 0;
  const remaining = plan ? plan.remaining_budget : budget;
  const creatorCount = plan?.creator_count || 0;

  const agentEntries = health?.agents ? Object.entries(health.agents) : [];
  const serviceEntries = health?.services ? Object.entries(health.services) : [];

  return (
    <div className="page-stack dashboard">
      <header className="overview-hero">
        <div>
          <h1>Campaign overview<span>.</span></h1>
          <p>{campaign || hasDraft
            ? 'Pick up where you left off or test a different budget below.'
            : 'Set your budget, find creators and decide how many posts to fund.'}</p>
          <div className="hero-actions">
            <button className="btn btn-primary btn-lg" onClick={() => onNavigate(campaign || hasDraft ? 'resume' : 'new')}>
              {campaign || hasDraft ? 'Continue campaign' : 'Create campaign'} <ArrowUpRight size={18} />
            </button>
            <button className="btn btn-secondary btn-lg" onClick={() => onNavigate('chat')}>
              <Bot size={18} /> Open assistant
            </button>
          </div>
        </div>
        <FlightArt className="overview-art" />
      </header>

      {campaign && <div className="grid-4">
        <div className="metric-tile">
          <div className="kpi-icon"><Wallet size={18} /></div>
          <small>Total budget</small>
          <strong>{inr(budget)}</strong>
          <span>{titleOf(campaign)}</span>
        </div>
        <div className="metric-tile">
          <div className="kpi-icon violet"><Activity size={18} /></div>
          <small>Allocated spend</small>
          <strong>{inr(allocated)}</strong>
          <span>{plan ? `${Math.round((plan.budget_utilization || 0) * 100)}% utilized` : 'Not planned yet'}</span>
        </div>
        <div className="metric-tile">
          <div className="kpi-icon teal"><ShieldCheck size={18} /></div>
          <small>Remaining budget</small>
          <strong>{inr(remaining)}</strong>
          <span>{plan?.valid ? 'Constraints satisfied' : plan ? 'Review constraints' : 'Full budget open'}</span>
        </div>
        <div className="metric-tile">
          <div className="kpi-icon amber"><Users size={18} /></div>
          <small>Selected creators</small>
          <strong>{fmtNum(creatorCount)}</strong>
          <span>{plan?.total_posts ? `${plan.total_posts} total posts` : 'Min 4 required'}</span>
        </div>
      </div>}

      <div className="overview-tools">
        <BudgetPreview creators={creators} />
        <CreatorPool creators={creators} onExplore={() => onNavigate('creators')} />
      </div>

      <div className="grid-2">
        <CampaignList compact {...{ campaigns, campaign, onSelectCampaign, onNavigate }} />
        <section className="card">
          <div className="card-head"><h2>Recent activity</h2><Clock size={18} /></div>
          {!activity.length && <p className="text-muted">Activity appears here when you save a campaign.</p>}
          <div className="activity-feed">
            {activity.slice(0, 5).map(ev => <div className="activity-row" key={ev.id}>
              <span className="activity-dot" />
              <div><strong>{ev.summary}</strong><small>{new Date(ev.created_at).toLocaleString()}</small></div>
            </div>)}
          </div>
        </section>
      </div>
      <details className="card">
        <summary>System status · {health?.status || 'Connecting…'}</summary>
          {!health ? (
            <p className="text-muted">Connecting to PennyPilot…</p>
          ) : (
            <div className="readiness-list">
              {agentEntries.map(([key, item]) => (
                <div className="readiness-row" key={key}>
                  <div>
                    <strong>{key.replaceAll('_', ' ')}</strong>
                    {!item.available && <small className="warn-text">{serviceMessage(key, item)}</small>}
                    {item.sample_limitation && <small>{item.sample_limitation}</small>}
                  </div>
                  <StatusBadge status={item.status || (item.available ? 'available' : 'unavailable')} />
                </div>
              ))}
              {serviceEntries.map(([key, item]) => (
                <div className="readiness-row" key={key}>
                  <div>
                    <strong>{key.replaceAll('_', ' ')}</strong>
                    {item.model && <small>Model: {item.model}</small>}
                    {!item.available && <small className="warn-text">{serviceMessage(key, item)}</small>}
                  </div>
                  <StatusBadge status={item.status || (item.available ? 'available' : 'unavailable')} />
                </div>
              ))}
            </div>
          )}
          {health?.agents && Object.values(health.agents).some((a) => !a.available) && (
            <div className="callout callout-info">
              <CircleAlert size={15} />
              <span>
                Some tools are loading or unavailable. Check their status above. You can still browse saved profiles and plan when the planner is available.
              </span>
            </div>
          )}
      </details>
    </div>
  );
}
