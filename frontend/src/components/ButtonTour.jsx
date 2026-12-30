import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Compass, X } from 'lucide-react';
import './button-tour.css';

const preference = 'pennypilot.buttonTour.v1';
export function readIntroPreference() {
  try { return localStorage.getItem(preference); }
  catch { return 'seen'; }
}

export function rememberIntro(value) {
  try { localStorage.setItem(preference, value); }
  catch { /* The invitation still closes for this session. */ }
}

function stopsFor(home, active, dashboard) {
  if (home) return [
    { id: 'home-tour', title: 'Take a tour', body: 'See where each button leads, or jump into a practice campaign. You can explore without saving anything.', action: 'practice' },
    { id: 'plan', title: active ? 'Continue campaign' : 'Plan a campaign',
      body: active ? 'Return to your current brief, creator selections or budget plan.' : 'Open a blank brief to describe your product, choose an audience and set a spending limit.',
      action: active ? 'resume' : 'brief' },
    { id: 'menu', title: 'Quick links', body: 'Use this menu to jump straight to saved campaigns, creator profiles or the assistant.' },
    { id: 'workspace', title: 'Open workspace', body: 'Your workspace brings campaigns, creators and budgets together. See how to get around it next.' },
  ];
  return [
    { id: 'workspace-tour', title: 'Take a tour', body: 'Start here to learn the workspace buttons. You can replay this guide anytime or practice building a plan.', action: 'practice' },
    { id: 'dashboard', title: 'Overview', body: 'Return here to test a budget, see recent activity or pick up a campaign you started.' },
    { id: 'campaigns', title: 'My campaigns', body: 'Search saved campaigns by brand or description. Open one to review its progress and continue working.' },
    { id: 'new', title: 'Create campaign', body: 'Start a fresh brief with your goal, audience and budget. Save it to see insights and creator suggestions.' },
    { id: 'creators', title: 'Explore creators', body: 'Compare rates and estimated likes, filter by follower count and choose creators for your plan.' },
    { id: 'chat', title: 'PennyPilot Assistant', body: 'Open a chat to ask about a plan or request changes. Asking for edits can update your saved campaign.' },
    ...(dashboard ? [{ id: 'preview', title: 'Budget preview', body: 'Enter a budget or choose a preset, then select Preview plan to see which creators fit. This won’t change saved campaigns.', action: 'practice' }] : []),
  ];
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Keep the speech bubble and its pointer aligned with the actual control, including
// when the sidebar becomes a horizontal navigation bar on small screens.
function positionBubble(target, bubble, ring) {
  const { left, top, width, height, right, bottom } = target.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const w = bubble.offsetWidth;
  const gap = 22;
  const margin = 12;
  const side = right + gap + w <= vw - margin ? 'right'
    : left - gap - w >= margin ? 'left'
    : vh - bottom >= top ? 'below' : 'above';
  const horizontal = side === 'left' || side === 'right';
  const available = horizontal ? vh : (side === 'below' ? vh - bottom : top) - gap;
  bubble.style.maxHeight = Math.max(100, available - margin * 2) + 'px';
  const h = bubble.offsetHeight;
  const cx = left + width / 2;
  const cy = top + height / 2;
  const x = horizontal ? (side === 'right' ? right + gap : left - w - gap) : clamp(cx - w / 2, margin, vw - w - margin);
  const y = horizontal ? clamp(cy - h / 2, margin, vh - h - margin) : (side === 'below' ? bottom + gap : top - h - gap);
  bubble.dataset.side = side;
  bubble.style.setProperty('--tip', (horizontal ? clamp(cy - y, 24, h - 24) : clamp(cx - x, 24, w - 24)) + 'px');
  Object.assign(bubble.style, { left: x + 'px', top: y + 'px' });
  Object.assign(ring.style, {
    left: left - 5 + 'px', top: top - 5 + 'px',
    width: width + 10 + 'px', height: height + 10 + 'px',
  });
}

export function ButtonTour({ home, active, dashboard, loading, onExit }) {
  const steps = stopsFor(home, active, dashboard);
  const [current, setIndex] = useState(0);
  const index = Math.min(current, steps.length - 1);
  const dialog = useRef(null);
  const bubble = useRef(null);
  const ring = useRef(null);
  const heading = useRef(null);
  const step = steps[index];
  const last = index === steps.length - 1;
  const action = step.action || step.id;

  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  useLayoutEffect(() => {
    const selector = step.id === 'preview' ? '[data-stop="preview"] form' : `[data-stop="${step.id}"]`;
    const target = document.querySelector(selector);
    const card = bubble.current;
    function align() {
      positionBubble(target, card, ring.current);
    }
    function place() {
      const bounds = target.getBoundingClientRect();
      const height = window.innerHeight;
      const room = Math.max(bounds.top, height - bounds.bottom);
      const needsVerticalSpace = Math.max(bounds.left, window.innerWidth - bounds.right) < card.offsetWidth + 34;
      if (needsVerticalSpace && room < card.firstElementChild.scrollHeight + 46) {
        target.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
      } else if (bounds.top < 10 || bounds.bottom > height - 10) {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      }
      align();
    }
    place();
    heading.current.focus({ preventScroll: true });
    const observer = new ResizeObserver(place);
    observer.observe(target);
    observer.observe(card);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', align, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', align, true);
    };
  }, [step.id]);

  function next() {
    if (!last) setIndex(index + 1);
    else onExit(home ? 'workspace' : undefined);
  }

  return (
    <dialog ref={dialog} className="button-tour" aria-labelledby="stop-title" aria-describedby="stop-description"
      onCancel={event => { event.preventDefault(); onExit(); }}
      onClick={event => { if (event.target === dialog.current) onExit(); }}
      onKeyDown={event => {
        if (event.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
        if (event.key === 'ArrowRight' && !last) next();
      }}>
      <button type="button" ref={ring} className="stop-ring" tabIndex={-1}
        aria-label={action === 'practice' ? 'Open practice tour' : step.title}
        disabled={loading && !home} onClick={() => onExit(action)} />
      <section ref={bubble} className="stop-bubble">
        <div className="stop-inner" key={step.id}>
          <header>
            <Compass size={16} aria-hidden="true" />
            {home ? 'Welcome' : 'Workspace'} · {index + 1} of {steps.length}
            <button type="button" aria-label="Close walkthrough" title="Close and stop showing automatically"
              className="tour-x" onClick={() => onExit('dismiss')}><X size={17}/></button>
          </header>
          <h2 tabIndex={-1} id="stop-title" ref={heading}>{step.title}</h2>
          <p id="stop-description">{step.body}</p>
          <footer>
            {index === 0 ? <button className="tour-link" onClick={() => onExit()}>Skip</button>
              : <button className="tour-link" onClick={() => setIndex(index - 1)}><ArrowLeft size={14}/> Back</button>}
            {(!last || !home) && <button className="tour-link stop-open" disabled={loading && !home} onClick={() => onExit(action)}>
              {action === 'practice' ? 'Practice tour' : 'Open'} <ArrowUpRight size={14}/>
            </button>}
            <button className="btn btn-primary btn-sm" onClick={next}>
              {last ? (home ? 'Show workspace' : 'Finish') : index ? 'Next' : home ? 'Show me around' : 'Start guide'}
              {(!last || home) && <ArrowRight size={15}/>}
            </button>
          </footer>
          <div className="stop-progress" aria-hidden="true">
            {steps.map((item, i) => <span key={item.id} className={i <= index ? 'filled' : ''}/>)}
          </div>
        </div>
      </section>
    </dialog>
  );
}
