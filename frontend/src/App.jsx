import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Bot,
  CircleAlert,
  ClipboardCheck,
  LayoutDashboard,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { apiRequest } from './api.js';
import { DashboardView } from './components/DashboardView.jsx';
import { BriefView } from './components/BriefView.jsx';
import { AgentsView } from './components/AgentsView.jsx';
import { CreatorsView } from './components/CreatorsView.jsx';
import { PlannerView } from './components/PlannerView.jsx';
import { ChatView } from './components/ChatView.jsx';
import { ApprovalView } from './components/ApprovalView.jsx';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'brief', label: 'Campaign Brief', icon: ClipboardCheck },
  { id: 'agents', label: 'Agent Intelligence', icon: ShieldCheck },
  { id: 'creators', label: 'Creator Selection', icon: Users },
  { id: 'planner', label: 'Campaign Planner', icon: Wallet },
  { id: 'chat', label: 'AI Assistant', icon: Bot },
  { id: 'approval', label: 'Final Approval', icon: BadgeCheck },
];

export default function App() {
  const [tab, setTab] = useState('dashboard');
  const [health, setHealth] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [campaign, setCampaign] = useState(null);
  const [activity, setActivity] = useState([]);
  const [poolCreators, setPoolCreators] = useState([]);
  const [selected, setSelected] = useState({});
  const [loading, setLoading] = useState('');
  const [error, setError] = useState('');

  const refreshGlobal = async () => {
    const [h, cs, act] = await Promise.allSettled([
      apiRequest('/api/health'),
      apiRequest('/api/campaigns'),
      apiRequest('/api/activity'),
    ]);
    if (h.status === 'fulfilled') setHealth(h.value);
    if (cs.status === 'fulfilled') setCampaigns(cs.value.campaigns || []);
    if (act.status === 'fulfilled') setActivity(act.value.activity || []);
  };

  useEffect(() => {
    refreshGlobal();
    apiRequest('/api/creators?limit=500')
      .then((d) => setPoolCreators(d.creators || []))
      .catch(() => {});
  }, []);

  const syncSelectedFromPlan = (planObj) => {
    if (!planObj?.plan) return;
    const next = {};
    planObj.plan.forEach((p) => {
      next[p.creator] = { selected: true, post_count: Number(p.post_count || 1) };
    });
    setSelected(next);
  };

  const selectCampaign = async (campaignId) => {
    setError('');
    try {
      const data = await apiRequest(`/api/campaigns/${campaignId}`);
      setCampaign(data);
      syncSelectedFromPlan(data.plan);
    } catch (e) {
      setError(e.message);
    }
  };

  const ensureCampaign = async (payload) => {
    if (campaign?.id) {
      const updated = await apiRequest(`/api/campaigns/${campaign.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setCampaign(updated);
      return updated;
    }
    const created = await apiRequest('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setCampaign(created);
    return created;
  };

  const handleCreateNew = async (payload) => {
    setLoading('save');
    setError('');
    try {
      const created = await apiRequest('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setCampaign(created);
      setSelected({});
      refreshGlobal();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  };

  const handleSaveCampaign = async (payload) => {
    setLoading('save');
    setError('');
    try {
      await ensureCampaign(payload);
      refreshGlobal();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  };

  const handleAnalyze = async (payload) => {
    setLoading('analysis');
    setError('');
    try {
      const c = await ensureCampaign(payload);
      const res = await apiRequest(`/api/campaigns/${c.id}/analyze`, { method: 'POST' });
      setCampaign(res.campaign);
      if (res.creators?.length) setPoolCreators(res.creators);
      setTab('agents');
      refreshGlobal();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  };

  const toggleCreator = (name) =>
    setSelected((prev) => ({
      ...prev,
      [name]: { selected: !prev[name]?.selected, post_count: prev[name]?.post_count || 1 },
    }));

  const setPosts = (name, count) =>
    setSelected((prev) => ({
      ...prev,
      [name]: { selected: true, post_count: Number(count) },
    }));

  const handleOptimize = async () => {
    setLoading('planner');
    setError('');
    try {
      let c = campaign;
      if (!c?.id) {
        c = await apiRequest('/api/campaigns', {
          method: 'POST',
          body: JSON.stringify({
            brief: 'Campaign created for budget optimization',
            budget: 1000000,
          }),
        });
        setCampaign(c);
      }
      const picked = Object.entries(selected)
        .filter(([, v]) => v.selected)
        .map(([creator, v]) => ({ creator, post_count: Number(v.post_count || 1) }));
      const plan = await apiRequest(`/api/campaigns/${c.id}/plan`, {
        method: 'POST',
        body: JSON.stringify({ budget: c.budget, selected_creators: picked }),
      });
      setCampaign((prev) => ({ ...prev, plan, status: 'planned' }));
      syncSelectedFromPlan(plan);
      setTab('planner');
      refreshGlobal();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  };

  const handleModifyAction = async (body) => {
    if (!campaign?.id) return;
    setLoading('planner');
    setError('');
    try {
      const plan = await apiRequest(`/api/campaigns/${campaign.id}/plan`, {
        method: 'PUT',
        body: JSON.stringify({ ...body, budget: campaign.budget }),
      });
      setCampaign((prev) => ({ ...prev, plan, status: 'planned' }));
      syncSelectedFromPlan(plan);
      refreshGlobal();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  };

  const handleApprove = async (reviewerNote) => {
    if (!campaign?.id) return;
    setLoading('approve');
    setError('');
    try {
      const res = await apiRequest(`/api/campaigns/${campaign.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ explicit_confirmation: true, reviewer_note: reviewerNote }),
      });
      setCampaign((prev) => ({ ...prev, status: 'approved', approved_at: res.approved_at }));
      refreshGlobal();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  };

  const activeCreators = campaign?.analysis?.creators?.length
    ? campaign.analysis.creators
    : poolCreators;

  return (
    <div className="app-frame">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Sparkles size={19} /></div>
          <div>
            <strong>PennyPilot</strong>
            <span>Campaign Intelligence</span>
          </div>
        </div>
        <nav className="nav-list">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-btn ${tab === id ? 'active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={17} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="top-meta">
            <span className={`live-dot ${health?.status === 'available' ? 'ok' : health ? 'warn' : ''}`} />
            {health ? `API ${health.status}` : 'Connecting…'}
          </div>
          <small>v1.0 · Human-in-the-loop</small>
        </div>
      </aside>

      <main className="content-area">
        {error && (
          <div className="alert error">
            <CircleAlert size={16} />
            <span>{error}</span>
            <button onClick={() => setError('')}>Dismiss</button>
          </div>
        )}

        {tab === 'dashboard' && (
          <DashboardView
            health={health}
            campaign={campaign}
            campaigns={campaigns}
            activity={activity}
            onSelectCampaign={selectCampaign}
            onNavigate={setTab}
          />
        )}
        {tab === 'brief' && (
          <BriefView
            campaign={campaign}
            loading={loading}
            onSaveCampaign={handleSaveCampaign}
            onCreateNew={handleCreateNew}
            onAnalyze={handleAnalyze}
          />
        )}
        {tab === 'agents' && (
          <AgentsView
            health={health}
            campaign={campaign}
            analysis={campaign?.analysis}
          />
        )}
        {tab === 'creators' && (
          <CreatorsView
            creators={activeCreators}
            budget={campaign?.budget || 1000000}
            selected={selected}
            onToggle={toggleCreator}
            onSetPosts={setPosts}
            onOptimize={handleOptimize}
            loading={loading}
          />
        )}
        {tab === 'planner' && (
          <PlannerView
            plan={campaign?.plan}
            budget={campaign?.budget || 1000000}
            loading={loading}
            onOptimize={handleOptimize}
            onModifyAction={handleModifyAction}
            onGoApproval={() => setTab('approval')}
          />
        )}
        {tab === 'chat' && (
          <ChatView
            campaign={campaign}
            health={health}
            onCampaignUpdated={(updated) => {
              setCampaign(updated);
              syncSelectedFromPlan(updated.plan);
              refreshGlobal();
            }}
          />
        )}
        {tab === 'approval' && (
          <ApprovalView
            campaign={campaign}
            loading={loading}
            onApprove={handleApprove}
          />
        )}
      </main>
    </div>
  );
}
