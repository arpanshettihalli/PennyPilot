import React, { useEffect, useRef } from 'react';
import { Compass, MousePointer2 } from 'lucide-react';

function nextTip({ tab, draft, campaign, picked, dirty, pending }) {
  const plan = campaign?.plan;
  switch (tab) {
    case 'brief': {
      const form = draft || campaign;
      if (!form?.brief?.trim()) return ['description', 'Describe your campaign', 'Include your product, audience and goal. Add a budget below to see what fits.'];
      if (!Number.isInteger(Number(form.budget)) || form.budget < 1 || form.budget > 100000000)
        return ['budget', 'Set a spending limit', 'Enter a whole-rupee amount. The planner needs room for at least four creators.'];
      return ['analyze', 'Save and view insights', 'This saves your brief. For matching against your own brief, attach creator captions before running the analysis.'];
    }
    case 'agents':
      if (pending) return ['compare', 'Review your picks', 'Your choices are still selected. Set post counts in Creators before recalculating the budget.'];
      return ['compare', 'Compare your options', 'Choose Review creators to make your own picks. The suggested plan uses historical estimates and the available caption scores.'];
    case 'creators':
      if (!picked.length) return ['search', 'Find a creator', 'Search by handle or filter by follower tier. Tick the box beside a creator to choose how many posts to include.'];
      if (dirty || (!campaign?.analysis && !plan))
        return ['continue', 'Bring your picks into a campaign', 'Continue to the brief to enter your goals and budget. Your selections come with you.'];
      return ['allocate', pending ? 'Recalculate your picks' : 'Explore your allocation', 'Keep your picks to let PennyPilot add creators, or use just your selection. Saving a new allocation replaces the current plan.'];
    case 'planner':
      if (!plan) return ['generate', 'Build a plan', 'Generate an allocation, then check each rate and post count.'];
      if (!plan.valid) return ['checks', 'Resolve failed checks', 'Review the rules and adjust your selection in Creators before continuing.'];
      return ['review', 'Review the allocation', 'Check the totals, then open Review plan to compare the allocation with your brief. Approval is a separate step.'];
    case 'approval':
      return ['allocation', campaign.status === 'approved' ? 'Approval recorded' : 'Check the final plan', 'Verify audience fit and actual prices. Approval records your decision without spending money or contacting creators.'];
    case 'chat':
      return ['message', 'Talk to PennyPilot', plan ? 'Ask for a summary of your plan. Requests to change it update the saved campaign.' : 'Describe your goal, audience and budget in rupees. Asking for a new plan saves a campaign.'];
    default:
      return null;
  }
}

export function WorkflowGuide({ onEnd, loading, ...context }) {
  const tip = nextTip(context);
  const target = tip?.[0];
  const panel = useRef(null);
  const cleanup = useRef(null);
  useEffect(() => () => cleanup.current?.(), [target]);

  function showTarget() {
    const control = panel.current.closest('main').querySelector('[data-guide="' + target + '"]');
    if (!control) return;
    cleanup.current?.();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    control.focus({ preventScroll: true });
    control.scrollIntoView({ block: 'center', behavior: reduced ? 'instant' : 'smooth' });
    control.classList.add('guide-highlight');
    const timer = window.setTimeout(() => control.classList.remove('guide-highlight'), 3500);
    cleanup.current = () => {
      window.clearTimeout(timer);
      control.classList.remove('guide-highlight');
    };
  }

  if (!tip) return null;
  return (
    <aside ref={panel} className="workflow-guide" aria-label="Campaign guide">
      <Compass size={20} aria-hidden="true"/>
      <div role="status"><strong>{tip[1]}</strong><p>{tip[2]}</p></div>
      <div className="toolbar-inline">
        <button className="btn btn-secondary btn-sm" disabled={!!loading} onClick={showTarget}><MousePointer2 size={14}/>Show me</button>
        <button className="tour-link" onClick={onEnd}>End guide</button>
      </div>
    </aside>
  );
}
