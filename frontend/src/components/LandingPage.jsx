import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, ChevronUp, Play, X } from 'lucide-react';
import { apiRequest, fmtNum, inr } from '../api.js';
import { FlightArt, PilotMark } from './FlightArt.jsx';
import './landing.css';

const sections = {
  Discover: [
    ['trend', 'Content trends', 'Find topics for your brief', 'brief', 'Start a brief'],
    ['network', 'Creator discovery', 'Compare profiles and rates', 'creators', 'Explore creators'],
    ['pulse', 'Performance forecast', 'Estimate likes per post', 'creators', 'Compare estimates'],
    ['shield', 'Creator checks', 'Spot unusual engagement', 'creators', 'View outlier rates'],
  ],
  Plan: [
    ['target', 'Campaign brief', 'Set your goals and spending limit', 'brief', 'Open brief'],
    ['budget', 'Budget preview', 'Try an allocation without saving', 'tour', 'Try the planner'],
    ['network', 'Creator selection', 'Choose creators and post counts', 'creators', 'Choose creators'],
    ['pulse', 'PennyPilot Assistant', 'Plan and make changes in chat', 'chat', 'Open assistant'],
  ],
  Review: [
    ['budget', 'Budget rules', 'See how spending is capped', 'resume', 'Open campaign'],
    ['shield', 'Manual checks', 'Check fit and confirm rates', 'creators', 'Review creators'],
    ['target', 'Final approval', 'Sign off on the exact allocation', 'resume', 'Open campaign'],
    ['trend', 'Saved campaigns', 'Return to a saved plan', 'campaigns', 'My campaigns'],
  ],
};

function toolDescription(label, topics, creators) {
  const rates = creators.map(c => c.price_per_post).filter(Number.isFinite);
  const descriptions = {
    'Content trends': 'Trend Scout matches your keywords to ' + (topics ? topics + ' topics in the' : 'topics in the') + ' April 2019 forecast. Use these historical patterns to explore ideas for a brief.',
    'Creator discovery': 'Search historical profiles and filter by follower tier.' + (rates.length ? ' Estimated rates range from ' + inr(Math.min(...rates)) + ' to ' + inr(Math.max(...rates)) + ' per post.' : ''),
    'Performance forecast': 'Compare each creator’s estimated likes per post. These estimates come from historical performance. Actual results can vary.',
    'Creator checks': 'Review the share of past posts with unusual engagement. For a content match against your own brief, attach a CSV of creator captions.',
    'Campaign brief': 'Describe the product and audience, then enter your maximum spend in rupees. Add creator captions to tailor the similarity scores to your brief.',
    'Budget preview': 'Choose a budget, try different post counts and see the total change. Your practice plan stays separate from saved campaigns.',
    'Creator selection': 'Pick creators and set one to three posts each. Keep those picks and let the planner fill the remaining budget, or use only your selection.',
    'PennyPilot Assistant': 'Ask for a summary, a new plan or a change to your current allocation. Requests to create or edit a campaign are saved.',
    'Budget rules': 'A plan needs at least four creators. Each can use up to 35% of your budget, and at most two can have a million or more followers.',
    'Manual checks': 'Verify the audience, location and creator’s quote. Outliers are a reason to take a closer look and do not establish fraud.',
    'Final approval': 'Review the proposed spend and every selected creator before signing off. Approval saves a record. It never contacts creators or spends money.',
    'Saved campaigns': 'Search by brand or campaign description and filter by stage. Open a saved campaign to pick up where you left off.',
  };
  return descriptions[label];
}

function ToolGlyph({ kind }) {
  const colors = { trend: '#c1f84a', network: '#a08cff', pulse: '#ff8260', shield: '#65dce4', target: '#dec978', budget: '#fd80bf' };
  const art = {
    trend: <><path d="M3 31Q14 31 19 20T35 8"/><path strokeDasharray="3 4" d="M3 20h34"/><circle cx="20" cy="19" r="4"/><circle cx="34" cy="8" r="3"/></>,
    network: <><path d="m7 26 13-15 13 15H7Z"/><circle cx="7" cy="26" r="4"/><circle cx="33" cy="26" r="4"/><circle cx="20" cy="11" r="5"/></>,
    pulse: <><path d="M1 22h8l6-14 8 24 6-17 4 7h6"/><circle cx="15" cy="8" r="3"/><circle cx="23" cy="32" r="3"/></>,
    shield: <><path d="M20 3 6 9v9q0 11 14 18 14-7 14-18V9L20 3Z"/><path d="m13 20 5 5 10-11"/><circle cx="28" cy="14" r="3"/></>,
    target: <><circle cx="19" cy="21" r="14" fill="none"/><circle cx="19" cy="21" r="7" fill="none"/><path d="m19 21 16-16"/><circle cx="19" cy="21" r="3"/></>,
    budget: <><path d="M6 31V19m13 12V7m13 24V14"/><circle cx="6" cy="19" r="3"/><circle cx="19" cy="7" r="3"/><circle cx="32" cy="14" r="3"/></>,
  };
  return <svg viewBox="0 0 40 40" stroke="#dbdce2" strokeWidth="1.65" strokeLinejoin="round" strokeLinecap="round"
    fill="none" style={{ color: colors[kind] }} aria-hidden="true">{art[kind]}</svg>;
}

function PerformanceChart({ creators }) {
  // One point per group, ordered by follower count, using only saved predictions.
  const sorted = creators.filter(c => Number.isFinite(c.predicted_likes)).sort((a, b) => a.followers - b.followers);
  const average = rows => rows.reduce((sum, row) => sum + row.predicted_likes, 0) / rows.length;
  const points = [];
  for (let i = 0; i < sorted.length; i += 8) points.push(average(sorted.slice(i, i + 8)));
  const peak = Math.max(1, ...points);
  const path = points.map((v, i) => (i ? 'L' : 'M') + (i * 500 / Math.max(points.length - 1, 1)) + ',' + (118 - v / peak * 108)).join(' ');
  return (
    <div className="pp-performance">
      <div className="pp-chart-label">Estimated likes per post</div>
      <div className="pp-chart-value">{sorted.length ? fmtNum(average(sorted)) : '—'} <span>Pool average</span></div>
      <svg viewBox="0 0 500 125" preserveAspectRatio="none" role="img" aria-label="Average predicted likes in groups of up to eight historical profiles, ordered by follower count">
        <defs>
          <linearGradient id="pp-lime" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#cafa3a" stopOpacity=".32"/><stop offset="1" stopColor="#cafa3a" stopOpacity=".015"/>
          </linearGradient>
        </defs>
        {[20, 52, 84, 116].map(y => <path key={y} d={'M0 ' + y + 'h500'} stroke="#29292b" strokeDasharray="3 4"/>)}
        {path && <>
          <path d={path + ' L500,125 H0Z'} fill="url(#pp-lime)"/>
          <path d={path} stroke="#bcf047" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke" />
        </>}
      </svg>
      <div className="pp-chart-caption">Historical profiles by follower count <ArrowRight size={14}/></div>
    </div>
  );
}

function Toolkit({ creators, topics, onOpen }) {
  const [category, setCategory] = useState('Discover');
  const [feature, setFeature] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const detailTitle = useRef(null);
  const lastTool = useRef(null);
  const rows = useRef(null);
  useEffect(() => { if (feature) detailTitle.current?.focus({ preventScroll: true }); }, [feature]);

  function back() {
    setFeature(null);
    requestAnimationFrame(() => rows.current?.children[lastTool.current]?.focus({ preventScroll: true }));
  }

  return (
    <section className={'pp-device' + (collapsed ? ' pp-expanded' : '')} aria-label="PennyPilot planner preview">
      <PerformanceChart creators={creators}/>
      <div className="pp-sheet">
        <div className="pp-sheet-title">
          {feature && !collapsed && <button aria-label="Back to tools" className="pp-go-back" onClick={back}><ChevronLeft /></button>}
          <h2 tabIndex={-1} ref={detailTitle}>{feature && !collapsed ? feature[1] : 'Campaign toolkit'}</h2>
          <button aria-label={collapsed ? 'Show toolkit' : 'Minimize toolkit'} aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <ChevronUp/> : <X/>}
          </button>
        </div>
        {!collapsed && (feature ? <div className="pp-tool-detail">
          <ToolGlyph kind={feature[0]}/>
          <p>{toolDescription(feature[1], topics, creators)}</p>
          <button className="pp-link" onClick={() => onOpen(feature[3])}>{feature[4]} <ArrowUpRight size={18}/></button>
        </div> : <>
          <div className="pp-tabs" role="group" aria-label="Campaign stage">
            {Object.keys(sections).map(key => <button key={key} aria-pressed={category === key} onClick={() => setCategory(key)}>{key}</button>)}
          </div>
          <div className="pp-tools" ref={rows}>
            {sections[category].map((item, index) =>
              <button key={item[1]} onClick={() => { lastTool.current = index; setFeature(item); }}>
                <ToolGlyph kind={item[0]}/>
                <span>{item[1]}<small>{item[2]}</small></span>
                <ChevronRight size={18}/>
              </button>)}
          </div>
        </>)}
      </div>
    </section>
  );
}

export function LandingPage({ creators, active, onOpen, connectionError, waiting, invite, onDismiss, menu, setMenu }) {
  const [topics, setTopics] = useState(null);
  const header = useRef(null);
  const toggle = useRef(null);

  useEffect(() => {
    if (!creators.length) return;
    let live = true;
    apiRequest('/api/trends?limit=1').then(data => {
      if (live && data.available) setTopics(data.total_topics);
    }).catch(() => { if (live) setTopics(null); });
    return () => { live = false; };
  }, [creators.length]);

  useEffect(() => {
    if (!menu) return;
    function outside(e) { if (!header.current.contains(e.target)) setMenu(false); }
    function escape(e) { if (e.key === 'Escape') { setMenu(false); toggle.current.focus(); } }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  function open(target) {
    setMenu(false);
    onOpen(target);
  }

  return (
    <div className="pp-home">
      <header className="pp-header">
        <div className="pp-logo"><PilotMark/>PennyPilot</div>
        <div className="pp-nav" ref={header}>
          <button className="pp-workspace" data-stop="workspace" onClick={() => open('workspace')}>Open workspace <ArrowUpRight size={17}/></button>
          <button className="pp-toggle" data-stop="menu" ref={toggle} aria-expanded={menu} aria-label={menu ? 'Close menu' : 'Open menu'} onClick={() => setMenu(!menu)}>
            {menu ? <X/> : <svg width="28" height="22" aria-hidden="true" viewBox="0 0 28 22"><path d="M0 7H28M0 15H28" stroke="currentColor" strokeWidth="2.2"/></svg>}
          </button>
          {menu && <nav className="pp-popover" aria-label="Quick links">
            {[['Overview','dashboard'], ['My campaigns','campaigns'], ['Explore creators','creators'], ['PennyPilot Assistant','chat'], ['Take a tour','tour']].map(([label, target]) =>
              <button key={target} onClick={() => open(target)}>{label}<ArrowUpRight size={16}/></button>)}
          </nav>}
        </div>
      </header>
      <main className="pp-hero">
        <div className="pp-copy">
          <div className="pp-intro">
            <h1>Make every<br/>rupee count<span>.</span></h1>
            <p>Find creators, forecast engagement and plan your next campaign with a budget that fits.</p>
            <div className="pp-actions">
              <button className="pp-start" data-stop="plan" onClick={() => open(active ? 'resume' : 'brief')}>{active ? 'Continue campaign' : 'Plan a campaign'}<ArrowUpRight /></button>
              <div className="tour-invite-anchor">
                <button className="pp-watch" data-stop="home-tour" aria-haspopup="dialog" onClick={() => open('tour')}><span><Play size={13} fill="currentColor"/></span>Take a tour</button>
                {invite && <div className="tour-invite">
                  <button onClick={() => open('tour')}><span>First visit? </span>Start here</button>
                  <button aria-label="Dismiss tour hint" onClick={onDismiss}><X size={15}/></button>
                </div>}
              </div>
            </div>
            {connectionError ? <p className="pp-offline" role="alert">Reconnecting to the planner…</p> :
              waiting && <p className="pp-offline" role="status">Opening planner…</p>}
          </div>
          <dl className="pp-stats">
            <div><dt>Creator profiles</dt><dd>{creators.length ? fmtNum(creators.length) : '—'}</dd></div>
            <div><dt>Planning agents</dt><dd>4</dd></div>
            <div><dt>Content topics</dt><dd>{topics ?? '—'}</dd></div>
          </dl>
        </div>
        <FlightArt className="pp-art" />
        <Toolkit creators={creators} topics={topics} onOpen={open}/>
      </main>
    </div>
  );
}
