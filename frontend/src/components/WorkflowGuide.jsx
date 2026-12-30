import React, { useEffect, useRef, useState } from 'react';
import { Check, Circle, Compass, MousePointer2, Sparkles } from 'lucide-react';

const STAGE_META = {
  brief: 'Brief · Step 1 of 5',
  agents: 'Insights · Step 2 of 5',
  creators: 'Creators · Step 3 of 5',
  planner: 'Budget · Step 4 of 5',
  approval: 'Review · Step 5 of 5',
  chat: 'Assistant guide',
};

function guideContent({ tab, draft, campaign, picked, dirty, pending }) {
  const plan = campaign?.plan;
  switch (tab) {
    case 'brief': {
      const form = draft || campaign;
      const hasBrief = !!form?.brief?.trim();
      const hasBudget = Number.isInteger(Number(form?.budget)) && Number(form?.budget) >= 1 && Number(form?.budget) <= 100000000;
      const items = [
        { label: 'Describe campaign', target: 'description', done: hasBrief },
        { label: 'Set budget (₹)', target: 'budget', done: hasBudget },
        { label: 'Save & view insights', target: 'analyze', done: !!campaign?.analysis && !dirty },
      ];
      if (!hasBrief) {
        return {
          target: 'description',
          title: 'Describe your campaign',
          body: 'Include your product, audience and goal. Add a budget below to see what fits.',
          items,
        };
      }
      if (!hasBudget) {
        return {
          target: 'budget',
          title: 'Set a spending limit',
          body: 'Enter a whole-rupee amount. The planner needs room for at least four creators.',
          items,
        };
      }
      return {
        target: 'analyze',
        title: 'Save and view insights',
        body: 'Saves your brief and scores creators. Optional: attach a captions CSV first to match against your own brief.',
        items,
      };
    }
    case 'agents': {
      const a = campaign?.analysis;
      const scored = (a?.brief_scored_count || 0) > 0;
      const eligibleCount = (a?.creators || []).filter(
        c => c.predicted_likes != null && c.price_per_post <= (campaign?.budget || 0) * 0.35 && (!scored || c.brief_relevance != null)
      ).length;
      const canBuildPlan = !pending && (!!plan || eligibleCount >= 4);
      const items = [
        { label: 'Analysis ready', done: !!a },
        { label: 'Choose creators', target: 'compare', done: !!plan && !pending },
      ];
      if (pending) {
        return {
          target: 'compare',
          title: 'Review your picks',
          body: 'Your choices are still selected. Set post counts in Creators before recalculating the budget.',
          items,
        };
      }
      return {
        target: 'compare',
        secondaryTarget: canBuildPlan ? 'build-plan' : null,
        secondaryLabel: plan ? 'View plan' : 'Auto-plan',
        title: 'Compare your options',
        body: 'Pick Review creators to choose handles yourself, or use Build suggested plan for an automatic mix.',
        items,
      };
    }
    case 'creators': {
      const needsBrief = dirty || (!campaign?.analysis && !plan);
      const items = [
        { label: `${picked.length} picked · 4 minimum`, target: 'search', done: picked.length >= 4 },
        {
          label: needsBrief ? 'Continue to brief' : 'Recalculate budget plan',
          target: needsBrief ? 'continue' : 'allocate',
          done: !needsBrief && !!plan && !pending,
        },
      ];
      if (!picked.length) {
        return {
          target: 'search',
          title: 'Find a creator',
          body: 'Search by handle or filter by follower tier. Tick a checkbox to pick a creator and set 1–3 posts.',
          items,
        };
      }
      if (needsBrief) {
        return {
          target: 'continue',
          title: 'Bring your picks into a campaign',
          body: 'Continue to the brief to enter your goals and budget. Your selections come with you.',
          items,
        };
      }
      return {
        target: 'allocate',
        title: pending ? 'Recalculate your picks' : 'Explore your allocation',
        body: 'Keep your picks to let PennyPilot add creators, or choose Use only my picks. Saving replaces the current plan.',
        items,
      };
    }
    case 'planner': {
      const items = [
        { label: 'Plan generated', target: !plan ? 'generate' : null, done: !!plan },
        { label: 'All rules passing', target: plan ? 'checks' : null, done: !!plan?.valid },
        { label: 'Open final review', target: plan ? 'review' : null, done: campaign?.status === 'approved' },
      ];
      if (!plan) {
        return {
          target: 'generate',
          title: 'Build a plan',
          body: 'Generate an allocation, then check each creator’s rate and post count.',
          items,
        };
      }
      if (!plan.valid) {
        return {
          target: 'checks',
          title: 'Resolve failed checks',
          body: 'Review the rules checklist and adjust post counts or selections before proceeding.',
          items,
        };
      }
      return {
        target: 'review',
        title: 'Review the allocation',
        body: 'Verify the totals and open Review plan to sign off. Approval is always a separate step.',
        items,
      };
    }
    case 'approval': {
      const approved = campaign?.status === 'approved';
      return {
        target: 'allocation',
        title: approved ? 'Approval recorded' : 'Check the final plan',
        body: 'Verify audience fit and actual quotes. Approval saves a record without spending money or contacting creators.',
        items: [
          { label: 'Review allocation', target: 'allocation', done: approved },
          { label: 'Explicit approval saved', done: approved },
        ],
      };
    }
    case 'chat':
      return {
        target: 'message',
        title: 'Talk to PennyPilot',
        body: plan
          ? 'Ask for a summary of your plan. Requests to edit it update the saved campaign.'
          : 'Describe your goal, audience and budget in rupees. Asking for a new plan saves a campaign.',
        items: [
          { label: campaign ? 'Linked to active campaign' : 'Ready for a new brief', done: true },
        ],
      };
    default:
      return null;
  }
}

export function WorkflowGuide({ onEnd, onOpenTour, loading, ...context }) {
  const guide = guideContent(context);
  const stageLabel = STAGE_META[context.tab] || 'Campaign guide';
  const panel = useRef(null);
  const cleanup = useRef(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setFeedback('');
    return () => {
      cleanup.current?.();
      cleanup.current = null;
    };
  }, [guide?.target, context.tab]);

  function clearSpotlight() {
    cleanup.current?.();
    cleanup.current = null;
    setFeedback('');
  }

  function showTarget(targetKey, customHint) {
    const main = panel.current?.closest('main');
    const control = main?.querySelector('[data-guide="' + targetKey + '"]');
    if (!control || control.disabled) {
      setFeedback('That control isn’t ready yet — complete the step above first.');
      return;
    }

    cleanup.current?.();
    // Auto-expand any collapsed <details> ancestor so the user can actually see the spotlighted control.
    let ancestor = control.parentElement;
    while (ancestor && ancestor !== main) {
      if (ancestor.tagName === 'DETAILS' && !ancestor.open) ancestor.open = true;
      ancestor = ancestor.parentElement;
    }

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    control.classList.add('guide-highlight');
    setFeedback(customHint || 'Highlighted below — click or edit the glowing control.');

    const done = () => {
      window.clearTimeout(timer);
      control.classList.remove('guide-highlight');
      control.removeEventListener('pointerdown', done);
      control.removeEventListener('input', done);
      control.removeEventListener('change', done);
      setFeedback('');
    };

    control.addEventListener('pointerdown', done, { once: true });
    control.addEventListener('input', done, { once: true });
    control.addEventListener('change', done, { once: true });
    const timer = window.setTimeout(done, 6000);

    cleanup.current = () => {
      window.clearTimeout(timer);
      control.classList.remove('guide-highlight');
      control.removeEventListener('pointerdown', done);
      control.removeEventListener('input', done);
      control.removeEventListener('change', done);
    };
  }

  if (!guide) return null;
  const canShowSecondary = !!guide.secondaryTarget;

  return (
    <aside ref={panel} className="workflow-guide" aria-label="Campaign guide">
      <div className="workflow-guide-top">
        <Compass size={20} aria-hidden="true" />
        <div className="workflow-guide-body" role="status" aria-live="polite">
          <div className="workflow-guide-heading">
            <span className="workflow-guide-stage">{stageLabel}</span>
            <strong>{guide.title}</strong>
          </div>
          <p>{guide.body}</p>
        </div>
        <div className="workflow-guide-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!!loading}
            onClick={() => showTarget(guide.target)}
          >
            <MousePointer2 size={14} aria-hidden="true" /> Show me
          </button>
          {canShowSecondary && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={!!loading}
              onClick={() => showTarget(guide.secondaryTarget, 'Highlighted below — select this to build an automatic plan.')}
            >
              <Sparkles size={14} aria-hidden="true" /> {guide.secondaryLabel}
            </button>
          )}
          <span className="workflow-guide-links">
            {onOpenTour && (
              <button type="button" className="tour-link" onClick={e => onOpenTour(e.currentTarget)}>
                Replay tour
              </button>
            )}
            <button type="button" className="tour-link" onClick={() => { clearSpotlight(); onEnd(); }}>
              End guide
            </button>
          </span>
        </div>
      </div>

      {guide.items?.length > 0 && (
        <ul className="workflow-guide-checklist" aria-label="Step checklist">
          {guide.items.map(item => (
            <li key={item.label} className={item.done ? 'is-done' : ''}>
              {item.done ? <Check size={13} aria-hidden="true" /> : <Circle size={11} aria-hidden="true" />}
              {item.target ? (
                <button type="button" disabled={!!loading} aria-label={`Show me: ${item.label}${item.done ? ', complete' : ''}`}
                  onClick={() => showTarget(item.target)}>
                  {item.label}
                </button>
              ) : <span>{item.label}</span>}
            </li>
          ))}
        </ul>
      )}

      {feedback && (
        <div className="workflow-guide-feedback" role="status">
          {feedback}
        </div>
      )}
    </aside>
  );
}
