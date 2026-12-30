import React, { useEffect, useRef, useState } from 'react';
import { Bot, CircleAlert, Compass, FolderKanban, LayoutDashboard, Plus, Users } from 'lucide-react';
import { apiRequest } from './api.js';
import { PilotMark } from './components/FlightArt.jsx';
import { LandingPage } from './components/LandingPage.jsx';
import { WorkflowGuide } from './components/WorkflowGuide.jsx';
import { ProductTour } from './components/ProductTour.jsx';
import { ButtonTour, readIntroPreference, rememberIntro } from './components/ButtonTour.jsx';
import { DashboardView } from './components/DashboardView.jsx';
import { BriefView } from './components/BriefView.jsx';
import { CampaignList, CampaignSteps, Insights, resumeStep, titleOf } from './components/Workflow.jsx';
import { CreatorsView } from './components/CreatorsView.jsx';
import { PlannerView } from './components/PlannerView.jsx';
import { ChatView } from './components/ChatView.jsx';
import { ApprovalView } from './components/ApprovalView.jsx';

const NAV_ITEMS = [
  ['dashboard', 'Overview', LayoutDashboard, 'Home'],
  ['campaigns', 'My campaigns', FolderKanban, 'Campaigns'],
  ['new', 'Create campaign', Plus, 'Create'],
  ['creators', 'Explore creators', Users, 'Creators'],
  ['chat', 'PennyPilot Assistant', Bot, 'Assistant'],
];

async function campaignIndex() {
  const rows = new Map();
  for (let offset = 0; ; offset += 100) {
    const { campaigns } = await apiRequest('/api/campaigns?summary=true&limit=100&offset=' + offset);
    campaigns.forEach(c => rows.set(c.id, c));
    if (campaigns.length < 100) return [...rows.values()];
  }
}

const campaignPath = id => '/api/campaigns/' + encodeURIComponent(id);
const lastCampaign = 'pennypilot.activeCampaign';

export default function App() {
  const [home, setHome] = useState(() => window.location.hash !== '#workspace');
  const [menu, setMenu] = useState(false);
  const [entry, setEntry] = useState(() => window.location.hash === '#workspace' ? 'workspace' : null);
  const [tab, setTab] = useState('dashboard');
  const [health, setHealth] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [campaign, setCampaign] = useState(null);
  const [activity, setActivity] = useState([]);
  const [poolCreators, setPoolCreators] = useState([]);
  const [selected, setSelected] = useState({});
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState('opening');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [introPreference, setIntroPreference] = useState(readIntroPreference);
  const [intro, setIntro] = useState(() => home && introPreference !== 'dismissed');
  const [guided, setGuided] = useState(false);
  const launcher = useRef(null);
  const tourOpener = useRef(null);
  const main = useRef(null);
  const refreshId = useRef(0);

  const picked = Object.entries(selected).filter(([, v]) => v.selected)
    .map(([creator, v]) => ({ creator, post_count: v.post_count }));
  const planned = campaign?.plan?.plan || [];
  const pending = picked.length !== planned.length ||
    planned.some(row => !selected[row.creator]?.selected || selected[row.creator].post_count !== row.post_count);
  const dirty = !!draft;
  const step = dirty ? 'brief' : pending ? 'creators' : resumeStep(campaign);
  const inFlow = ['brief', 'agents', 'creators', 'planner', 'approval'].includes(tab);
  const blocked = (dirty && ['agents', 'planner', 'approval', 'chat'].includes(tab)) ||
    (pending && ['planner', 'approval', 'chat'].includes(tab));

  function syncPlan(plan) {
    setSelected(Object.fromEntries((plan?.plan || []).map(p => [p.creator, { selected: true, post_count: p.post_count }])));
  }

  function activate(data) {
    setCampaign(data);
    setDraft(null);
    syncPlan(data?.plan);
    if (data) sessionStorage.setItem(lastCampaign, data.id);
    else sessionStorage.removeItem(lastCampaign);
  }

  async function refreshGlobal() {
    const id = ++refreshId.current;
    try {
      const [cs, act] = await Promise.all([campaignIndex(), apiRequest('/api/activity')]);
      if (id !== refreshId.current) return;
      setCampaigns(cs);
      setActivity(act.activity);
    } catch (e) {
      if (id === refreshId.current) setError('Could not refresh the campaign list. ' + e.message);
    }
  }

  useEffect(() => {
    let stopped = false;
    let timer;
    let initialized = false;
    async function connect() {
      try {
        const h = await apiRequest('/api/health');
        if (stopped) return;
        setHealth(h);
        if (!initialized) {
          const pool = await apiRequest('/api/creators?limit=500');
          if (stopped) return;
          setPoolCreators(pool.creators);
          if (!pool.available) setError('Creator profiles are unavailable. You can still work on your brief.');
          const id = sessionStorage.getItem(lastCampaign);
          if (id) {
            try {
              const data = await apiRequest(campaignPath(id));
              if (stopped) return;
              activate(data);
              setTab(resumeStep(data));
            } catch (e) {
              if (e.status !== 404) throw e;
              sessionStorage.removeItem(lastCampaign);
            }
          }
          initialized = true;
          setLoading('');
          refreshGlobal();
        }
        setConnectionError('');
        if (Object.values(h.agents).some(a => a.status === 'loading')) timer = setTimeout(connect, 5000);
        else if (!h.services?.conversational_agent?.available) timer = setTimeout(connect, 30000);
      } catch (e) {
        if (stopped) return;
        setConnectionError(e.message);
        timer = setTimeout(connect, 5000);
      }
    }
    connect();
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!dirty && !pending) return;
    function warn(e) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, pending]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, error, notice]);

  function canSwitch() {
    return !(dirty || pending) || window.confirm('Discard unsaved brief and creator changes to switch campaigns?');
  }

  useEffect(() => {
    function changePage() {
      setHome(window.location.hash !== '#workspace');
      setMenu(false);
      setTourOpen(false);
      setIntro(false);
      setEntry(null);
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', changePage);
    return () => window.removeEventListener('hashchange', changePage);
  }, []);

  function enterWorkspace(target) {
    if (target === 'tour') {
      startIntro();
      return;
    }
    if (home) {
      window.history.pushState(null, '', '#workspace');
      setHome(false);
      window.scrollTo(0, 0);
    }
    setEntry(target);
  }

  useEffect(() => {
    if (!entry || loading) return;
    setEntry(null);
    if (entry === 'workspace' && !introPreference && !campaign && !pending && !dirty) {
      startIntro();
    } else if (entry === 'practice') {
      openTour(document.querySelector('[data-stop="home-tour"]'));
    } else if (entry !== 'workspace') {
      navigate(entry);
    }
  }, [entry, loading]);

  function saveIntroPreference(value) {
    setIntroPreference(value);
    rememberIntro(value);
  }

  function startIntro() {
    if (!introPreference) saveIntroPreference('seen');
    setEntry(null);
    setIntro(true);
  }

  function leaveIntro(target) {
    if (target === 'dismiss') {
      saveIntroPreference('dismissed');
      target = undefined;
    } else if (!introPreference) {
      saveIntroPreference('seen');
    }
    if (target === 'workspace') {
      enterWorkspace('workspace');
      return;
    }
    setIntro(false);
    const trigger = home ? document.querySelector('[data-stop="home-tour"]') : launcher.current;
    if (target === 'practice') {
      if (loading) setEntry('practice');
      else openTour(trigger);
    } else if (target === 'menu') {
      setMenu(true);
      requestAnimationFrame(() => document.querySelector('[data-stop="menu"]')?.focus());
    } else if (target) {
      if (home) enterWorkspace(target);
      else navigate(target);
      setGuided(true);
      requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
    } else {
      requestAnimationFrame(() => trigger?.focus({ preventScroll: false }));
    }
  }

  function openTour(trigger) {
    tourOpener.current = trigger || document.activeElement;
    setTourOpen(true);
  }

  function closeTour(target) {
    setTourOpen(false);
    if (target) {
      if (home) {
        window.history.pushState(null, '', '#workspace');
        setHome(false);
        window.scrollTo(0, 0);
      }
      navigate(target);
      setGuided(true);
    }
    const focusTarget = target ? main.current : (tourOpener.current?.isConnected ? tourOpener.current : launcher.current);
    tourOpener.current = null;
    requestAnimationFrame(() => focusTarget?.focus({ preventScroll: !!target }));
  }

  function navigate(target) {
    if (loading) return;
    if (['dashboard', 'campaigns', 'new'].includes(target)) setGuided(false);
    if (target === 'new') {
      if (!canSwitch()) return;
      activate(null);
      setChatOpen(false);
      target = 'brief';
    }
    if (target === 'chat') setChatOpen(true);
    if (target === 'campaigns' || target === 'dashboard') refreshGlobal();
    setError('');
    setNotice('');
    setTab(target === 'resume' ? step : target);
  }

  async function run(kind, task) {
    if (loading) return;
    setLoading(kind);
    setError('');
    setNotice('');
    try {
      await task();
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading('');
    }
  }

  function selectCampaign(id) {
    if (campaign?.id === id && (dirty || pending)) return navigate('resume');
    if (!canSwitch()) return;
    run('opening', async () => {
      const data = await apiRequest(campaignPath(id));
      activate(data);
      setChatOpen(false);
      setTab(resumeStep(data));
    });
  }

  function saveBrief(payload, { copy = false, analyze = false, file } = {}) {
    if (copy && pending && !canSwitch()) return;
    run(analyze ? 'analysis' : 'save', async () => {
      if (file && (!file.size || file.size > 5000000)) throw new Error('Choose a nonempty caption CSV of at most 5 MB.');
      const body = file ? JSON.stringify({ captions_csv: await file.text() }) : undefined;
      const update = !copy && campaign?.id;
      const saved = await apiRequest(update ? campaignPath(campaign.id) : '/api/campaigns', {
        method: update ? 'PATCH' : 'POST', body: JSON.stringify(payload),
      });
      setCampaign(saved);
      sessionStorage.setItem(lastCampaign, saved.id);
      if (copy || (!pending && !saved.plan)) setSelected({});
      if (!update) setChatOpen(false);
      if (!file) setDraft(null);
      setNotice('Brief saved.');
      refreshGlobal();
      if (!analyze) return;
      const res = await apiRequest(campaignPath(saved.id) + '/analyze', { method: 'POST', body });
      setCampaign(res.campaign);
      if (!pending) syncPlan(res.campaign.plan);
      setDraft(null);
      setNotice('');
      setTab('agents');
      refreshGlobal();
    });
  }

  function planCampaign(action, fillRemaining = false) {
    if (dirty || (!campaign?.analysis && !campaign?.plan)) {
      navigate('brief');
      setNotice('Save and view insights first. Your creator choices will be kept.');
      return;
    }
    if (campaign.status === 'approved' && !window.confirm('Changing this plan will require a new approval. Continue?')) return;
    run('planner', async () => {
      const path = campaignPath(campaign.id);
      const body = action || { selected_creators: picked, fill_remaining: fillRemaining };
      await apiRequest(path + '/plan', { method: action ? 'PUT' : 'POST', body: JSON.stringify(body) });
      const updated = await apiRequest(path);
      activate(updated);
      setTab('planner');
      if (!action) {
        setNotice(updated.plan?.valid ? 'Budget plan saved. Review the allocation before approving.' : 'Plan saved for editing. Resolve the highlighted checks before review.');
      }
      refreshGlobal();
    });
  }

  function approve(reviewerNote) {
    if (!campaign?.plan?.valid || pending || dirty) return;
    run('approve', async () => {
      const path = campaignPath(campaign.id);
      await apiRequest(path + '/approve', {
        method: 'POST',
        body: JSON.stringify({ explicit_confirmation: true, reviewed_at: campaign.updated_at, reviewer_note: reviewerNote }),
      });
      activate(await apiRequest(path));
      refreshGlobal();
    });
  }

  const listProps = { campaign, campaigns, onSelectCampaign: selectCampaign, onNavigate: navigate };
  return (
    <>
      {home && <LandingPage creators={poolCreators} active={!!campaign || dirty || pending}
        menu={menu} setMenu={setMenu}
        invite={introPreference !== 'dismissed' && !entry && !intro && !tourOpen}
        onDismiss={() => saveIntroPreference('dismissed')}
        connectionError={connectionError} onOpen={enterWorkspace} waiting={!!entry} />}
      {intro && <ButtonTour key={home ? 'home' : 'workspace'} home={home} dashboard={tab === 'dashboard'}
        active={!!campaign || dirty || pending} loading={!!loading} onExit={leaveIntro} />}
      {tourOpen && <ProductTour creators={poolCreators} active={!!campaign} unsaved={dirty || pending} onExit={closeTour} />}
      <div hidden={home}>
      <div className="app-shell">
      <aside className="sidebar">
        <a href="#home" className="brand pp-home-link" aria-label="PennyPilot home">
          <PilotMark/>
          <strong>PennyPilot</strong>
        </a>
        <nav className="nav-list" aria-label="Workspace">
          {NAV_ITEMS.map(([id, label, Icon, shortLabel]) => (
            <button key={id} data-stop={id} aria-label={label} disabled={!!loading}
              className="nav-item" aria-current={tab === id || (id === 'new' && tab === 'brief' && !campaign) ? 'page' : undefined}
              onClick={() => navigate(id)}>
              <Icon size={18} /><span className="nav-full">{label}</span><span className="nav-short">{shortLabel}</span>
            </button>
          ))}
          <button className="nav-item tour-launcher" ref={launcher} disabled={!!loading}
            data-stop="workspace-tour" aria-haspopup="dialog" onClick={startIntro}>
            <Compass size={17} /><span>Take a tour</span>
          </button>
        </nav>
        {(campaign || dirty || pending) && <div className="sidebar-active-campaign">
          <small>Active campaign</small>
          <button className="active-campaign-chip" disabled={!!loading} onClick={() => navigate('resume')}>
            <strong>{titleOf(draft || campaign)}</strong>
            <span>{dirty || pending ? 'Unsaved changes' : campaign?.status}</span>
          </button>
        </div>}
        <div className="sidebar-footer">
          <div className="top-meta">
            <span className={'dot ' + (health?.status === 'available' ? 'ok' : health ? 'warn' : '')} />
            {connectionError ? 'Retrying connection…' : health ? 'Connected' : 'Connecting…'}
          </div>
          <small>Approval required · No automatic spending</small>
        </div>
      </aside>
      <main ref={main} tabIndex={-1} className="main-content" aria-busy={!!loading}>
        {connectionError && <div className="callout callout-danger error" role="alert">{connectionError} Retrying automatically.</div>}
        {error && <div className="callout callout-danger error" role="alert">
          <CircleAlert size={16}/><span>{error}</span><button onClick={() => setError('')}>Dismiss</button>
        </div>}
        {notice && <div role="status" className="callout callout-info workflow-note">{notice}</div>}
        {loading === 'opening' && <p role="status">Opening workspace…</p>}
        {inFlow && <CampaignSteps {...{ campaign, tab, navigate, dirty, pending, loading }} />}
        {guided && !blocked && <WorkflowGuide {...{ tab, campaign, dirty, draft, pending, picked, loading }}
          onEnd={() => setGuided(false)} onOpenTour={trigger => openTour(trigger)} />}
        {blocked && <div className="callout callout-warn">
          <span>{dirty ? 'Save your brief before continuing.' : 'Recalculate your creator changes before continuing.'}</span>
          <button className="btn btn-secondary btn-sm" onClick={() => navigate(step)}>{dirty ? 'Edit brief' : 'Review selections'}</button>
          <button className="btn btn-ghost btn-sm" onClick={() => dirty ? setDraft(null) : syncPlan(campaign?.plan)}>
            {dirty ? 'Discard brief edits' : 'Discard selection changes'}
          </button>
        </div>}
        <div inert={loading && loading !== 'chat' ? '' : undefined}>
          {tab === 'dashboard' && <DashboardView {...listProps} creators={poolCreators} health={health} activity={activity} hasDraft={dirty || pending}/>}
          {tab === 'campaigns' && <CampaignList {...listProps} />}
          {tab === 'brief' && <BriefView {...{ campaign, loading, draft }} setDraft={value => { setDraft(value); setNotice(''); }}
            onSaveCampaign={payload => saveBrief(payload)}
            onCreateNew={payload => saveBrief(payload, { copy: true })}
            onAnalyze={(payload, file) => saveBrief(payload, { analyze: true, file })} />}
          {!blocked && tab === 'agents' && campaign?.analysis && <Insights {...{ campaign, health, navigate, pending, loading }}
            onOptimize={() => planCampaign()} />}
          {tab === 'creators' && <CreatorsView
            creators={!dirty && campaign?.analysis?.creators?.length ? campaign.analysis.creators : poolCreators}
            evidence={dirty ? 'Showing saved research scores until you run the updated brief.' :
              campaign?.analysis?.sample_limitation || health?.agents?.campaign_planner?.sample_limitation}
            approved={campaign?.status === 'approved'}
            budget={Number(draft?.budget ?? campaign?.budget) || null}
            {...{ selected, loading, pending }}
            needsBrief={dirty || (!campaign?.analysis && !campaign?.plan)}
            onReset={() => syncPlan(campaign?.plan)}
            onToggle={name => setSelected(prev => ({ ...prev, [name]: { selected: !prev[name]?.selected, post_count: prev[name]?.post_count || 1 } }))}
            onSetPosts={(name, count) => setSelected(prev => ({ ...prev, [name]: { selected: true, post_count: Number(count) } }))}
            onOptimize={fill => planCampaign(null, fill)} />}
          {!blocked && tab === 'planner' && <PlannerView plan={campaign?.plan} budget={campaign?.budget}
            loading={loading} onOptimize={() => planCampaign()} onModifyAction={planCampaign}
            onGoApproval={() => navigate('approval')} />}
          {chatOpen && <div hidden={tab !== 'chat' || blocked}>
            <ChatView {...{ campaign, health }} onResume={() => navigate('resume')} onBusy={busy => setLoading(busy ? 'chat' : '')}
              onCampaignUpdated={updated => {
                activate(updated);
                refreshGlobal();
              }} />
          </div>}
          {!blocked && tab === 'approval' && <ApprovalView key={campaign?.updated_at}
            campaign={campaign} loading={loading} onApprove={approve} />}
        </div>
      </main>
      </div>
      </div>
    </>
  );
}
