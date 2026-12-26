import React from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  CircleAlert,
  Clock,
  FolderKanban,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from './StatusBadge.jsx';
import { fmtNum, inr } from '../api.js';

export function DashboardView({
  health,
  campaign,
  campaigns,
  activity,
  onSelectCampaign,
  onNavigate,
}) {
  const plan = campaign?.plan;
  const budget = campaign?.budget || 1000000;
  const allocated = plan?.total_spend || 0;
  const remaining = plan ? plan.remaining_budget : budget;
  const creatorCount = plan?.creator_count || 0;

  const agentEntries = health?.agents ? Object.entries(health.agents) : [];
  const serviceEntries = health?.services ? Object.entries(health.services) : [];

  return (
    <div className="view-stack">
      <div className="view-hero">
        <div>
          <div className="eyebrow">CAMPAIGN OVERVIEW</div>
          <h1>
            Welcome to <em>PennyPilot</em>
          </h1>
          <p>
            Coordinate Trend Scout, Influencer Intel, Campaign Auditor, OR-Tools optimization, and
            your Qwen3.5 conversational strategist in one workspace.
          </p>
        </div>
        <div className="hero-actions">
          <button className="primary-button compact" onClick={() => onNavigate('brief')}>
            Edit Campaign Brief <ArrowRight size={15} />
          </button>
          <button className="secondary-button" onClick={() => onNavigate('chat')}>
            <Bot size={15} /> Open AI Assistant
          </button>
        </div>
      </div>

      <div className="kpi-strip">
        <div className="kpi-card">
          <div className="kpi-icon"><Wallet size={18} /></div>
          <small>Total budget</small>
          <strong>{inr(budget)}</strong>
          <span>{campaign?.brand_name || 'Active campaign'}</span>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon violet"><Activity size={18} /></div>
          <small>Allocated spend</small>
          <strong>{inr(allocated)}</strong>
          <span>{plan ? `${Math.round((plan.budget_utilization || 0) * 100)}% utilized` : 'Not planned yet'}</span>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon teal"><ShieldCheck size={18} /></div>
          <small>Remaining budget</small>
          <strong>{inr(remaining)}</strong>
          <span>{plan?.valid ? 'Constraints satisfied' : plan ? 'Review constraints' : 'Full budget open'}</span>
        </div>
        <div className="kpi-card">
          <div className="kpi-icon amber"><Users size={18} /></div>
          <small>Selected creators</small>
          <strong>{fmtNum(creatorCount)}</strong>
          <span>{plan?.total_posts ? `${plan.total_posts} total posts` : 'Min 4 required'}</span>
        </div>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">INFRASTRUCTURE</div>
              <h2>Agent & service readiness</h2>
            </div>
            {health && <StatusBadge status={health.status} label={health.status} />}
          </div>
          {!health ? (
            <p className="muted">Connecting to PennyPilot API…</p>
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
            <div className="notice">
              <CircleAlert size={15} />
              <span>
                One or more Google Drive model artifacts are not installed in the configured paths.
                PennyPilot reports them honestly and never substitutes fake model predictions.
              </span>
            </div>
          )}
        </section>

        <div className="stack-gap">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">WORKSPACE</div>
                <h2>Recent campaigns</h2>
              </div>
              <FolderKanban size={18} className="heading-icon" />
            </div>
            {!campaigns?.length ? (
              <p className="muted">No saved campaigns yet. Create one in Campaign Brief.</p>
            ) : (
              <div className="compact-list">
                {campaigns.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    className={`list-item-btn ${campaign?.id === c.id ? 'active' : ''}`}
                    onClick={() => onSelectCampaign(c.id)}
                  >
                    <div>
                      <strong>{c.brand_name || c.brief.slice(0, 42)}</strong>
                      <small>{inr(c.budget)} · {c.id}</small>
                    </div>
                    <StatusBadge status={c.status} />
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">AUDIT TRAIL</div>
                <h2>Recent activity</h2>
              </div>
              <Clock size={18} className="heading-icon" />
            </div>
            {!activity?.length ? (
              <p className="muted">Activity will appear here as you analyze, plan, and approve.</p>
            ) : (
              <div className="activity-feed">
                {activity.slice(0, 8).map((ev) => (
                  <div className="activity-row" key={ev.id}>
                    <span className="activity-dot" />
                    <div>
                      <strong>{ev.summary}</strong>
                      <small>{new Date(ev.created_at).toLocaleString()}</small>
                    </div>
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
