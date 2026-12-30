import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Bot, Check, ChevronRight, CircleAlert,
  ClipboardList, Compass, FolderKanban, LayoutDashboard, LoaderCircle,
  RotateCcw, Sparkles, Users, X,
} from 'lucide-react';
import { fmtNum, inr } from '../api.js';
import { PreviewForm, useBudgetPreview } from './PreviewForm.jsx';
import { FlightArt, PilotMark } from './FlightArt.jsx';
import './tour.css';

const preference = 'pennypilot.tour.v1';

const stages = ['Budget', 'Creators', 'Next steps'];
const headings = [
  'Welcome to PennyPilot',
  'What could your budget cover?',
  'Experiment with the mix',
  'Where would you like to start?',
];
const RULE_PILLS = ['4+ creators', '1–3 posts each', '≤35% per creator', '≤2 mega (1M+)'];

function isInteractiveInput(node) {
  if (!node) return false;
  const tag = node.tagName;
  return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || node.isContentEditable;
}

function BudgetExplorer({ preview, creators }) {
  const amount = Number(preview.amount);
  const minimum = preview.minimum;
  if (!minimum) return null;
  const cap = Math.floor(amount * 35 / 100);
  const fits = creators.filter(c => c.predicted_likes != null && c.score_per_post != null && c.price_per_post <= cap).length;
  const max = Math.min(100000000, minimum * 10);
  return (
    <div className="tour-budget-explorer">
      {amount <= max && (
        <input type="range" min="0" max={max} step="1000" disabled={preview.busy}
          aria-label="Explore a budget in rupees" aria-valuetext={inr(Math.round(amount / 1000) * 1000)}
          value={amount} onChange={e => preview.changeAmount(e.target.value)} />
      )}
      <small aria-live="polite">
        {!preview.valid ? <>Try <strong>{inr(minimum)}</strong> or more for four creators.</>
          : amount < minimum ? <>Add <strong>{inr(minimum - amount)}</strong> to cover four creators.</>
          : <><strong>{fits} profiles</strong> fit one post under the 35% cap of <strong>{inr(cap)}</strong> per creator.</>}
      </small>
    </div>
  );
}

function PracticePlan({ plan, counts, included, practice, setPractice }) {
  const capFraction = plan.constraints?.maximum_budget_fraction_per_creator ?? 0.35;
  const minCreators = plan.constraints?.minimum_distinct_creators ?? 4;
  const maxMega = plan.constraints?.maximum_creators_with_1m_plus_followers ?? 2;
  const cap = Math.floor(plan.budget * capFraction);
  const capPct = Math.round(capFraction * 100);

  const summary = useMemo(() => {
    let spend = 0;
    let totalLikes = 0;
    let baselineLikes = 0;
    let likesComplete = true;
    let activeCount = 0;
    let totalPosts = 0;
    let megaCount = 0;
    const overCapCreators = [];

    plan.plan.forEach((item, i) => {
      const baseLikes = item.predicted_likes;
      if (baseLikes == null) likesComplete = false;
      else baselineLikes += item.post_count * baseLikes;

      if (!included[i]) return;
      const posts = counts[i];
      const cost = posts * item.price_per_post;
      spend += cost;
      totalPosts += posts;
      activeCount += 1;
      if ((item.followers || 0) >= 1000000) megaCount += 1;
      if (cost > cap) overCapCreators.push(item.creator);
      if (baseLikes != null) totalLikes += posts * baseLikes;
    });

    const remaining = plan.budget - spend;
    const utilization = plan.budget > 0 ? Math.round((spend / plan.budget) * 100) : 0;
    const changed = plan.plan.some((c, i) => !included[i] || counts[i] !== c.post_count);

    return {
      spend,
      remaining,
      utilization,
      totalLikes,
      likesDelta: totalLikes - baselineLikes,
      likesComplete,
      activeCount,
      totalPosts,
      megaCount,
      overCapCreators,
      changed,
    };
  }, [plan, counts, included, cap]);

  const rules = [
    {
      label: 'Within budget',
      detail: summary.remaining < 0 ? `${inr(Math.abs(summary.remaining))} over` : `${inr(summary.remaining)} left`,
      ok: summary.remaining >= 0,
    },
    {
      label: `Min ${minCreators} creators`,
      detail: `${summary.activeCount} active`,
      ok: summary.activeCount >= minCreators,
    },
    {
      label: `≤${capPct}% cap (${inr(cap)})`,
      detail: summary.overCapCreators.length ? `${summary.overCapCreators.length} over` : 'All under cap',
      ok: summary.overCapCreators.length === 0,
    },
    {
      label: `Max ${maxMega} mega (1M+)`,
      detail: `${summary.megaCount} active`,
      ok: summary.megaCount <= maxMega,
    },
  ];
  const allValid = rules.every(r => r.ok);

  function edit(nextCounts, nextIncluded) {
    setPractice({
      counts: nextCounts, included: nextIncluded,
      triedPosts: practice.triedPosts || nextCounts !== counts,
      triedPause: practice.triedPause || nextIncluded.includes(false),
      previous: { counts, included },
    });
  }

  function setPostCount(index, nextPosts) {
    if (counts[index] !== nextPosts) edit(counts.map((n, i) => i === index ? nextPosts : n), included);
  }

  function toggleCreator(index) {
    edit(counts, included.map((active, i) => i === index ? !active : active));
  }

  function resetMix() {
    setPractice({ ...practice, counts: plan.plan.map(c => c.post_count),
      included: plan.plan.map(() => true), previous: { counts, included } });
  }

  const complete = practice.triedPosts && practice.triedPause && allValid;
  function nextMove() {
    const paused = included.indexOf(false);
    if (paused >= 0 && summary.activeCount < minCreators) {
      return { hint: `You have ${summary.activeCount} of the ${minCreators} required creators. Restore ${plan.plan[paused].creator} for ${inr(counts[paused] * plan.plan[paused].price_per_post)}.`,
        label: 'Restore creator', run: () => toggleCreator(paused) };
    }
    if (!allValid) {
      const over = plan.plan.findIndex((c, i) => included[i] && counts[i] * c.price_per_post > cap);
      const index = over >= 0 ? over : plan.plan.findIndex((c, i) => included[i] && counts[i] > c.post_count);
      if (index < 0) return { hint: 'Return to the suggested mix to meet all four rules.', label: 'Reset mix', run: resetMix };
      const item = plan.plan[index];
      return { hint: `${over >= 0 ? 'One creator can use up to ' + inr(cap) + '.' : 'You’re over budget.'} Remove one post from ${item.creator} to free up ${inr(item.price_per_post)}.`,
        label: 'Remove one post', run: () => setPostCount(index, counts[index] - 1) };
    }
    const i = included.indexOf(true);
    const item = plan.plan[i];
    if (!practice.triedPosts) {
      const add = counts[i] < 3;
      return { hint: `What happens if you ${add ? 'add' : 'remove'} one ${inr(item.price_per_post)} post for ${item.creator}? Watch spend and estimated likes.`,
        label: add ? 'Add one post' : 'Remove one post', run: () => setPostCount(i, counts[i] + (add ? 1 : -1)) };
    }
    if (!practice.triedPause) return { hint: `Pause ${item.creator} to free up ${inr(counts[i] * item.price_per_post)}. Will you still have ${minCreators} creators?`,
      label: 'Pause creator', run: () => toggleCreator(i) };
    return { hint: 'You changed the post count and paused a creator. All four rules pass. Keep exploring or choose Next steps.' };
  }
  const move = nextMove();

  const deltaPrefix = summary.likesDelta > 0 ? '+' : summary.likesDelta < 0 ? '−' : '';

  return (
    <>
      <p>
        PennyPilot picked <strong>{plan.creator_count} creators</strong> for{' '}
        <strong>{inr(plan.budget)}</strong>. Adjust post counts or pause a creator below to see
        how spend, estimated likes, and the four rules respond live.
      </p>

      <div className="tour-summary-grid" role="status" aria-live="polite" aria-atomic="true">
        <div className="tour-stat">
          <small>Total spend</small>
          <strong>{inr(summary.spend)}</strong>
          <span>{summary.utilization}% of budget</span>
        </div>
        <div className={'tour-stat ' + (summary.remaining < 0 ? 'is-warn' : '')}>
          <small>{summary.remaining < 0 ? 'Over budget' : 'Remaining'}</small>
          <strong>{inr(Math.abs(summary.remaining))}</strong>
          <span>{summary.remaining < 0 ? 'Trim posts or pause one' : 'Still unallocated'}</span>
        </div>
        <div className="tour-stat">
          <small>Est. likes</small>
          <strong>{summary.likesComplete ? fmtNum(summary.totalLikes) : '—'}</strong>
          <span className={summary.likesDelta > 0 ? 'is-gain' : summary.likesDelta < 0 ? 'is-warn' : ''}>
            {summary.likesComplete
              ? summary.likesDelta === 0
                ? 'Matches suggested'
                : `${deltaPrefix}${fmtNum(Math.abs(summary.likesDelta))} vs plan`
              : 'Partial estimate'}
          </span>
        </div>
        <div className="tour-stat">
          <small>Active mix</small>
          <strong>{summary.activeCount} / {plan.plan.length}</strong>
          <span>{summary.totalPosts} {summary.totalPosts === 1 ? 'post' : 'posts'}</span>
        </div>
      </div>

      <div className="tour-meter-wrap" aria-hidden="true">
        <div className="tour-meter">
          <span
            className={!allValid ? 'is-warn' : ''}
            style={{ width: Math.min(100, Math.max(0, (summary.spend / plan.budget) * 100)) + '%' }}
          />
        </div>
        {summary.utilization > 100 && <small className="tour-overrun">{summary.utilization}% used</small>}
      </div>

      <ul className="tour-rules" aria-label="Live campaign rules">
        {rules.map(rule => (
          <li key={rule.label} className={rule.ok ? 'is-ok' : 'is-warn'}>
            {rule.ok ? <Check size={13} aria-hidden="true" /> : <CircleAlert size={13} aria-hidden="true" />}
            <span><strong>{rule.label}</strong> · {rule.detail}</span>
          </li>
        ))}
      </ul>

      <div className={'tour-challenge ' + (complete ? 'is-done' : '')}>
        <div role="status">
          <strong>{complete ? <Check size={15} /> : <Sparkles size={15} />}
            {complete ? 'Practice complete' : !allValid ? 'Bring the mix back within the rules' : !practice.triedPosts ? 'Try a different post count' : 'Test the creator minimum'}
          </strong>
          {move.hint}
        </div>
        {move.run && <button type="button" className="btn btn-secondary btn-sm" onClick={move.run}>{move.label}</button>}
        {practice.previous && <button type="button" className="tour-link" onClick={() => setPractice({ ...practice, ...practice.previous, previous: null })}>Undo</button>}
      </div>

      <div className="tour-mix-list" role="region" aria-label="Practice creator mix">
        {plan.plan.map((item, i) => {
          const active = included[i];
          const posts = counts[i];
          const rowCost = active ? posts * item.price_per_post : 0;
          const sharePct = plan.budget > 0 ? Math.round((rowCost / plan.budget) * 100) : 0;
          const barWidth = Math.min(100, (sharePct / 50) * 100);
          const capMarkerLeft = Math.min(100, (capPct / 50) * 100);
          const rowOverCap = active && rowCost > cap;
          const diff = posts - item.post_count;
          const isMega = (item.followers || 0) >= 1000000;

          return (
            <div
              key={item.creator}
              className={'tour-creator-card' + (!active ? ' is-paused' : '') + (rowOverCap ? ' is-overcap' : '')}
            >
              <div className="tour-creator-top">
                <div className="tour-creator-meta">
                  <div className="tour-creator-name">
                    <strong>{item.creator}</strong>
                    {isMega && <span className="tour-tag tour-tag-mega">1M+</span>}
                    {!active ? (
                      <span className="tour-tag tour-tag-muted">Paused</span>
                    ) : diff === 0 ? (
                      <span className="tour-tag tour-tag-ok">Suggested</span>
                    ) : (
                      <span className="tour-tag tour-tag-edit">{diff > 0 ? `+${diff}` : diff} {Math.abs(diff) === 1 ? 'post' : 'posts'}</span>
                    )}
                  </div>
                  <small>
                    {inr(item.price_per_post)} / post
                    {item.predicted_likes != null ? ` · ${fmtNum(item.predicted_likes)} est. likes` : ''}
                  </small>
                </div>

                <div className="tour-creator-actions">
                  <div className="tour-counts" role="group" aria-label={`Posts for ${item.creator}`}>
                    {[1, 2, 3].map(n => (
                      <button
                        key={n}
                        type="button"
                        disabled={!active}
                        aria-pressed={active && posts === n}
                        onClick={() => setPostCount(i, n)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="tour-toggle-btn"
                    aria-pressed={active}
                    onClick={() => toggleCreator(i)}
                  >
                    {active ? 'Pause' : 'Restore'}
                  </button>
                </div>
              </div>

              <div className="tour-share-row">
                <div className="tour-share-track" aria-hidden="true">
                  <span
                    className={rowOverCap ? 'is-warn' : ''}
                    style={{ width: barWidth + '%' }}
                  />
                  <i style={{ left: capMarkerLeft + '%' }} title={`${capPct}% cap`} />
                </div>
                <span className={'tour-share-value ' + (rowOverCap ? 'warn-text' : '')}>
                  {active ? `${inr(rowCost)} · ${sharePct}%` : 'Excluded'}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="tour-row tour-mix-footer">
        <small>Vertical tick marks the {capPct}% per-creator cap ({inr(cap)}). Practice edits never save.</small>
        <button className="tour-link" type="button" disabled={!summary.changed} onClick={resetMix}>
          <RotateCcw size={13} aria-hidden="true" /> Reset mix
        </button>
      </div>
    </>
  );
}

function Destinations({ active, unsaved, onChoose }) {
  const primaryTarget = active || unsaved ? 'resume' : 'new';
  const options = [
    [
      primaryTarget,
      active || unsaved ? FolderKanban : ClipboardList,
      active || unsaved ? 'Continue campaign' : 'Create campaign',
      active || unsaved
        ? 'Pick up your brief, selections, or saved budget plan.'
        : 'Add your brief and budget, then review AI insights.',
      true,
    ],
    ['creators', Users, 'Explore creators', 'Compare estimated likes, outlier rates, and tier pricing.', false],
    ...(!unsaved ? [['chat', Bot, 'PennyPilot Assistant', 'Ask for a plan or tweak allocations in plain language.', false]] : []),
    ['dashboard', LayoutDashboard, 'Browse Overview', 'Open the dashboard and run budget previews anytime.', false],
  ];

  return (
    <>
      <p>
        Pick a starting workspace. PennyPilot turns on the live <strong>Campaign Guide</strong> with
        checklists and <strong>Show me</strong> spotlights so you always know the next click.
      </p>
      <div className="tour-options">
        {options.map(([target, Icon, label, copy, recommended]) => (
          <button key={target} type="button" className={recommended ? 'is-recommended' : ''} onClick={() => onChoose(target)}>
            <Icon size={20} aria-hidden="true" />
            <span>
              <strong>
                {label}
                {recommended && <em className="tour-rec-badge">Recommended</em>}
              </strong>
              <small>{copy}</small>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="tour-guide-callout">
        <Compass size={16} aria-hidden="true" />
        <span>Replay this sandbox anytime from <strong>Take a tour</strong> in the sidebar or inside the guide banner.</span>
      </div>
      <p className="tour-note">
        <BadgeCheck size={18} aria-hidden="true" />
        Review is always the final step. Approving saves a record without spending money or contacting creators.
      </p>
    </>
  );
}

export function ProductTour({ creators, active, unsaved, onExit }) {
  const dialog = useRef(null);
  const content = useRef(null);
  const title = useRef(null);
  const [step, setStep] = useState(0);
  const [practice, setPractice] = useState(null);
  const [skipped, setSkipped] = useState(false);
  const [activePreset, setActivePreset] = useState(null);
  const preview = useBudgetPreview(creators);

  const hasPlan = !!preview.plan;

  useLayoutEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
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

  function applyResult(result) {
    setSkipped(false);
    setPractice({ counts: result.plan.map(c => c.post_count), included: result.plan.map(() => true) });
    setActivePreset(null);
    setStep(2);
  }

  async function runPreset(amount) {
    if (preview.busy) return;
    setActivePreset(amount);
    const result = await preview.previewAmount(amount);
    if (result) applyResult(result);
    else setActivePreset(null);
  }

  function jumpTo(targetStep) {
    if (preview.busy) return;
    if (targetStep === 2 && !hasPlan) return;
    if (targetStep === 3 && !hasPlan) setSkipped(true);
    setStep(targetStep);
  }

  function handleKeyDown(event) {
    if (preview.busy || isInteractiveInput(event.target)) return;
    if (event.key === 'ArrowRight' && step < 3) {
      if (step === 1 && !hasPlan) return;
      event.preventDefault();
      setStep(step + 1);
    } else if (event.key === 'ArrowLeft' && step > 0) {
      event.preventDefault();
      setStep(step === 3 && skipped ? 1 : step - 1);
    }
  }

  function handleBackdropClick(event) {
    if (event.target === dialog.current) exit();
  }

  const presets = useMemo(() => {
    if (!preview.minimum || preview.minimum <= 0) return [];
    return [
      { label: 'Starter', amount: preview.minimum, hint: 'Minimum 4 creators' },
      { label: 'Balanced', amount: preview.minimum * 5, hint: 'Room to mix post counts' },
      { label: 'Growth', amount: preview.minimum * 10, hint: 'Broader creator reach' },
    ].filter(p => p.amount <= 100000000);
  }, [preview.minimum]);

  return (
    <dialog
      ref={dialog}
      className={'product-tour' + (step === 2 ? ' is-wide' : '')}
      aria-labelledby="tour-heading"
      onCancel={event => { event.preventDefault(); exit(); }}
      onClick={handleBackdropClick}
      onKeyDown={handleKeyDown}
    >
      <div className="tour-bar">
        <span>
          <PilotMark /> PennyPilot
          <small>Guided tour{step > 0 ? ` · ${step}/3` : ''}</small>
        </span>
        <button type="button" aria-label="Close tour" className="tour-x" onClick={() => exit()}>
          <X size={18} />
        </button>
      </div>

      {step === 0 ? (
        <div className="tour-illustration" aria-hidden="true">
          <FlightArt />
        </div>
      ) : (
        <ol className="tour-progress" aria-label="Tour progress">
          {stages.map((stage, i) => {
            const target = i + 1;
            const reachable = target !== 2 || hasPlan;
            const done = step > target && !(target === 2 && skipped);
            return (
              <li key={stage} className={step >= target ? 'reached' : ''}>
                <button
                  type="button"
                  disabled={!reachable || preview.busy}
                  aria-current={step === target ? 'step' : undefined}
                  onClick={() => jumpTo(target)}
                >
                  <span className="tour-step-dot" aria-hidden="true">
                    {done ? <Check size={12} /> : target}
                  </span>
                  {stage}
                </button>
              </li>
            );
          })}
        </ol>
      )}

      <div className="tour-content" ref={content} key={step}>
        <h2 id="tour-heading" ref={title} tabIndex={-1}>{headings[step]}</h2>

        {step === 0 && (
          <>
            <p>See how PennyPilot turns a rupee budget into a balanced creator plan—in under a minute.</p>
            <ol className="tour-roadmap" aria-label="What you will do">
              <li><span>1</span><div><strong>Try a budget</strong><small>Run a real solver preview on historical profiles.</small></div></li>
              <li><span>2</span><div><strong>Test the mix</strong><small>Edit post counts, pause creators, and watch the 4 rules react.</small></div></li>
              <li><span>3</span><div><strong>Start guided</strong><small>Jump into any workspace with live Show me spotlights.</small></div></li>
            </ol>
            <p className="tour-note">
              <BadgeCheck size={18} aria-hidden="true" />
              {active || unsaved
                ? 'Your current campaign stays untouched. Nothing here saves changes or spends money.'
                : 'Practice only. No saved campaigns, messages, or spending. Press Esc anytime to close.'}
            </p>
          </>
        )}

        {step === 1 && (
          <>
            <p>Choose a preset to build a plan, or move the slider to see which rates fit your budget.</p>

            <ul className="tour-rule-strip" aria-label="Solver rules preview">
              {RULE_PILLS.map(label => <li key={label}>{label}</li>)}
            </ul>

            {presets.length > 0 && (
              <div className="tour-presets" role="group" aria-label="Quick budget scenarios">
                {presets.map(preset => {
                  const isLoadingThis = preview.busy && activePreset === preset.amount;
                  const isCurrent = hasPlan && preview.plan.budget === preset.amount;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={preview.busy}
                      className={'tour-preset-card' + (isCurrent ? ' is-active' : '')}
                      onClick={() => runPreset(preset.amount)}
                    >
                      <span className="tour-preset-label">
                        {preset.label}
                        {isLoadingThis && <LoaderCircle size={13} className="spin" aria-hidden="true" />}
                      </span>
                      <strong>{inr(preset.amount)}</strong>
                      <small>{preset.hint}</small>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="preview tour-input">
              <div className="tour-custom-label">Or adjust your own budget</div>
              <BudgetExplorer preview={preview} creators={creators} />
              <PreviewForm state={preview} guided showSuggestions={false} onResult={applyResult} />
            </div>

            {!creators.length && (
              <p className="callout callout-info mt-16">
                <CircleAlert size={15} aria-hidden="true" />
                <span>Creator records haven’t loaded yet. You can select <strong>Skip preview</strong> to explore the guided workspace.</span>
              </p>
            )}

            <p className="tour-note">
              Uses {creators.length} historical profiles and tier rate estimates. In a saved campaign,
              attach creator captions CSV to match your own brief.
            </p>
          </>
        )}

        {step === 2 && preview.plan && (
          <PracticePlan
            plan={preview.plan}
            counts={practice.counts}
            included={practice.included}
            practice={practice}
            setPractice={setPractice}
          />
        )}

        {step === 3 && <Destinations active={active} unsaved={unsaved} onChoose={exit} />}
      </div>

      <div className="tour-footer">
        {step > 0 && (
          <button
            type="button"
            className="tour-link"
            disabled={preview.busy}
            onClick={() => setStep(step === 3 && skipped ? 1 : step - 1)}
          >
            <ArrowLeft size={15} aria-hidden="true" /> Back
          </button>
        )}
        {step < 3 && (
          <button type="button" className="tour-link tour-skip" onClick={() => exit()}>
            Skip tour
          </button>
        )}
        {step === 1 ? (
          <div className="tour-footer-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={preview.busy}
              onClick={() => { setSkipped(true); setStep(3); }}
            >
              Skip preview
            </button>
            {hasPlan && (
              <button type="button" className="btn btn-primary tour-next" disabled={preview.busy} onClick={() => jumpTo(2)}>
                Review plan <ArrowRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-primary tour-next"
            onClick={() => (step === 3 ? exit() : setStep(step + 1))}
          >
            {step === 0 ? 'Start tour' : step === 3 ? 'Finish tour' : 'Next steps'}
            {step === 3 ? <Check size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
          </button>
        )}
      </div>
    </dialog>
  );
}
