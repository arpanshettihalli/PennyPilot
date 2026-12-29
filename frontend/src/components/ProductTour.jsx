import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Bot, Check, ChevronRight, CircleAlert,
  ClipboardList, FolderKanban, Users, X,
} from 'lucide-react';
import { fmtNum, inr } from '../api.js';
import { PreviewForm, useBudgetPreview } from './PreviewForm.jsx';
import { FlightArt, PilotMark } from './FlightArt.jsx';
import './tour.css';

const preference = 'pennypilot.tour.v1';

export function shouldInvite() {
  try {
    return !localStorage.getItem(preference);
  } catch {
    // In restricted browsers the sidebar launcher remains available.
    return false;
  }
}

const stages = ['Budget', 'Creators', 'Next steps'];
const headings = ['Welcome to PennyPilot', 'What could your budget cover?', 'Try changing the mix', 'Where would you like to start?'];

function PracticePlan({ plan, counts, setCounts }) {
  const [index, setIndex] = useState(0);
  const row = plan.plan[index];
  const posts = counts[index];
  const cost = posts * row.price_per_post;
  const spend = plan.plan.reduce((sum, item, i) => sum + counts[i] * item.price_per_post, 0);
  const remaining = plan.budget - spend;
  const cap = Math.floor(plan.budget * 0.35);
  const overCap = plan.plan.find((c, i) => counts[i] * c.price_per_post > cap);
  const changed = plan.plan.some((c, i) => counts[i] !== c.post_count);
  return (
    <>
      <p>The planner picked {plan.creator_count} creators for {inr(plan.budget)}. Change a post count to see the effect on the whole plan.</p>
      <div className="tour-mix">
        <label>Creator
          <select value={index} onChange={event => setIndex(Number(event.target.value))}>
            {plan.plan.map((item, i) => <option key={item.creator} value={i}>{item.creator} · {inr(item.price_per_post)} per post</option>)}
          </select>
        </label>
        <div className="tour-row">
          <div className="tour-counts" role="group" aria-label="Posts for selected creator">
            {[1, 2, 3].map(n => <button key={n} aria-pressed={posts === n}
              onClick={() => setCounts(counts.map((previous, i) => i === index ? n : previous))}>
              {n} {n === 1 ? 'post' : 'posts'}
            </button>)}
          </div>
          <strong>{inr(cost)}</strong>
        </div>
        <div className="tour-meter" aria-hidden="true">
          <span style={{ width: Math.min(100, 100 * spend / plan.budget) + '%', background: remaining < 0 || overCap ? 'var(--warn)' : undefined }} />
        </div>
        <div role="status" aria-atomic="true">
          <div className="tour-row"><strong>{inr(spend)} total</strong>
            <strong className={remaining < 0 ? 'warn-text' : ''}>{inr(Math.abs(remaining))} {remaining < 0 ? 'over budget' : 'left'}</strong>
          </div>
          {overCap && <p className="tour-warning"><CircleAlert size={15}/>{overCap.creator} exceeds the 35% limit of {inr(cap)} per creator.</p>}
          {remaining < 0 && <p className="tour-warning">Reduce a post count to stay within budget.</p>}
        </div>
        <div className="tour-row">
          <small>{fmtNum(row.predicted_likes)} estimated likes per post</small>
          <button className="tour-link" disabled={!changed} onClick={() => setCounts(plan.plan.map(c => c.post_count))}>Reset mix</button>
        </div>
      </div>
      <p className="tour-note">In a campaign, use Creators to keep your picks and let PennyPilot allocate the rest. These practice edits stay here.</p>
    </>
  );
}

function Destinations({ active, unsaved, onChoose }) {
  const options = [
    active || unsaved ? ['resume', FolderKanban, 'Continue campaign', 'Return to your brief, selections or saved plan.'] :
      ['new', ClipboardList, 'Create campaign', 'Add your brief and budget, then review insights.'],
    ['creators', Users, 'Explore creators', 'Compare estimated likes, outlier rates and prices.'],
    ...(!unsaved ? [['chat', Bot, 'PennyPilot Assistant', 'Ask for a plan or request changes in plain language.']] : []),
  ];
  return (
    <>
      <p>Choose a workspace for step-by-step help, or finish here. To replay, select <strong>Take a tour</strong> in the menu.</p>
      <div className="tour-options">
        {options.map(([target, Icon, label, copy]) =>
          <button key={target} onClick={() => onChoose(target)}>
            <Icon size={20} /><span><strong>{label}</strong><small>{copy}</small></span><ChevronRight size={18} />
          </button>)}
      </div>
      <p className="tour-note"><BadgeCheck size={18}/> Review is the final step. Approval saves a record without spending money or contacting creators.</p>
    </>
  );
}

export function ProductTour({ creators, active, unsaved, onExit }) {
  const dialog = useRef(null);
  const title = useRef(null);
  const [step, setStep] = useState(0);
  const [counts, setCounts] = useState([]);
  const [skipped, setSkipped] = useState(false);
  const preview = useBudgetPreview(creators);

  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  useLayoutEffect(() => {
    dialog.current.scrollTop = 0;
    title.current.focus({ preventScroll: true });
  }, [step]);

  function exit(target) {
    try {
      localStorage.setItem(preference, step === 3 ? 'completed' : 'dismissed');
    } catch {
      // The tour can still close if storage is unavailable.
    }
    onExit(target);
  }

  return (
    <dialog ref={dialog} className="product-tour" aria-labelledby="tour-heading"
      onCancel={event => { event.preventDefault(); exit(); }}>
      <div className="tour-bar">
        <span><PilotMark/> PennyPilot <small>Guided tour</small></span>
        <button aria-label="Close tour" className="tour-x" onClick={() => exit()}><X size={18}/></button>
      </div>
      {step === 0 ? <div className="tour-illustration" aria-hidden="true">
        <FlightArt />
      </div> : <ol className="tour-progress" aria-label="Tour progress">
        {stages.map((stage, i) => <li key={stage} aria-current={step === i + 1 ? 'step' : undefined}
          className={step > i ? 'reached' : ''}>
          {step > i + 1 && !skipped ? <Check size={14}/> : i+1} {stage}
        </li>)}
      </ol>}
      <div className="tour-content" key={step}>
        <h2 id="tour-heading" ref={title} tabIndex={-1}>{headings[step]}</h2>
        {step === 0 && <>
          <p>Try a budget, see which creators fit and adjust their post counts to see how the cost changes.</p>
          <p className="tour-note"><BadgeCheck size={18}/> Three steps. No saved changes or spending.</p>
        </>}
        {step === 1 && <>
          <p>Enter a budget or pick an amount below. Select Preview plan to see your creator mix.</p>
          <div className="preview tour-input">
            <PreviewForm state={preview} guided onResult={result => {
              setSkipped(false);
              setCounts(result.plan.map(c => c.post_count));
              setStep(2);
            }} />
          </div>
          <p className="tour-note">This uses {creators.length} historical profiles and estimated rates. In a saved campaign, add creator captions to match your own brief.</p>
        </>}
        {step === 2 && <PracticePlan plan={preview.plan} counts={counts} setCounts={setCounts} />}
        {step === 3 && <Destinations active={active} unsaved={unsaved} onChoose={exit} />}
      </div>
      <div className="tour-footer">
        {step > 0 && <button className="tour-link" disabled={preview.busy}
          onClick={() => setStep(step === 3 && skipped ? 1 : step - 1)}>
          <ArrowLeft size={15} /> Back
        </button>}
        {step < 3 && <button className="tour-link tour-skip" onClick={() => exit()}>Skip tour</button>}
        {step === 1 ? <button className="btn btn-secondary" disabled={preview.busy} onClick={() => { setSkipped(true); setStep(3); }}>Skip preview</button> :
          <button className="btn btn-primary tour-next" onClick={() => step === 3 ? exit() : setStep(step + 1)}>
            {step === 0 ? 'Start tour' : step === 3 ? 'Finish tour' : 'Next'}
            {step === 3 ? <Check size={16}/> : <ArrowRight size={16}/>}
          </button>}
      </div>
    </dialog>
  );
}
