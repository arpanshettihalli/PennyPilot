import React from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  CircleAlert,
  Clock,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { BudgetPreview } from './BudgetPreview.jsx';
import { CampaignList, titleOf } from './Workflow.jsx';
import { StatusBadge } from './StatusBadge.jsx';
import { fmtNum, inr } from '../api.js';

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
    <div className="page-stack">
      <div className="hero-card">
        <div>
          <div className="eyebrow">CAMPAIGN OVERVIEW</div>
          <h1>
            Welcome to <em>PennyPilot</em>
          </h1>
          <p>
            Describe your campaign, compare creators and review how the budget would be split. Nothing is booked or spent.
          </p>
        </div>
        <div className="hero-actions">
          <button className="btn btn-primary btn-sm" onClick={() => onNavigate(campaign || hasDraft ? 'resume' : 'new')}>
            {campaign || hasDraft ? 'Continue campaign' : 'Create campaign'} <ArrowRight size={15} />
          </button>
          <button className="btn btn-secondary" onClick={() => onNavigate('chat')}>
            <Bot size={15} /> Open assistant
          </button>
        </div>
      </div>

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

      <BudgetPreview creators={creators} />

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
        <summary>Campaign tools and service status · {health?.status || 'Connecting…'}</summary>
          {!health ? (
            <p className="text-muted">Connecting to PennyPilot API…</p>
          ) : (
            <div className="readiness-list">
              {agentEntries.map(([key, item]) => (
                <div className="readiness-row" key={key}>
                  <div>
                    <strong>{key.replaceAll('_', ' ')}</strong>
                    {item.detail && <small className="warn-text">{item.detail}</small>}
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
                    {item.detail && <small className="warn-text">{item.detail}</small>}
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
