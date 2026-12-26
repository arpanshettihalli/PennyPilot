/**
 * Human-friendly wording layer for PennyPilot.
 * Translates raw model outputs into plain marketing language while preserving
 * exact underlying metrics for expandable "Technical details" sections.
 */

export function campaignStatusMeta(status) {
  switch (String(status || '').toLowerCase()) {
    case 'approved':
      return { label: 'Approved', tone: 'success', step: 5 };
    case 'planned':
      return { label: 'Plan ready', tone: 'info', step: 4 };
    case 'analyzed':
      return { label: 'Ready to review', tone: 'info', step: 3 };
    case 'draft':
    default:
      return { label: 'Draft', tone: 'neutral', step: 1 };
  }
}

export function solverStatusLabel(status) {
  switch (String(status || '').toUpperCase()) {
    case 'OPTIMAL':
      return { label: 'Best available mix', tone: 'success', note: 'PennyPilot found the highest-scoring plan that fits all campaign rules and your budget.' };
    case 'FEASIBLE':
      return { label: 'Valid plan found', tone: 'info', note: 'This plan follows every rule and budget cap.' };
    case 'MANUAL_REVIEW':
      return { label: 'Custom selection', tone: 'info', note: 'You customized this creator mix. All budget and rule checks below reflect your exact choices.' };
    case 'INFEASIBLE':
      return { label: 'Budget or rules too tight', tone: 'danger', note: 'No creator mix could fit all rules with this budget.' };
    case 'GREEDY_FALLBACK_OR_TOOLS_MISSING':
      return { label: 'Approximate mix', tone: 'warning', note: 'Generated without the full optimization solver.' };
    default:
      return { label: status || 'Not planned', tone: 'neutral', note: '' };
  }
}

export function relativePerformanceInfo(relLog, predictedLikes, medianLikes) {
  if (relLog === null || relLog === undefined || Number.isNaN(Number(relLog))) {
    if (predictedLikes !== null && predictedLikes !== undefined && medianLikes) {
      const ratio = (Number(predictedLikes) - Number(medianLikes)) / Math.max(1, Number(medianLikes));
      const pct = Math.round(ratio * 100);
      return {
        label: pct > 5 ? `Likely above usual (+${pct}%)` : pct < -5 ? `Likely below usual (${pct}%)` : 'Steady near usual',
        tone: pct > 5 ? 'success' : pct < -5 ? 'warning' : 'neutral',
        explanation: 'Estimated from recent posting history compared to this creator’s typical likes.',
      };
    }
    return {
      label: 'Limited history',
      tone: 'neutral',
      explanation: 'Not enough past post history to estimate upcoming post performance.',
    };
  }
  const pct = Math.round((Math.exp(Number(relLog)) - 1) * 100);
  if (pct >= 8) {
    return {
      label: `Above usual (+${pct}%)`,
      tone: 'success',
      explanation: 'Recent momentum suggests the next post may beat this creator’s typical likes.',
    };
  }
  if (pct <= -8) {
    return {
      label: `Below usual (${pct}%)`,
      tone: 'warning',
      explanation: 'Recent momentum suggests the next post may land below this creator’s typical likes.',
    };
  }
  return {
    label: `Steady (${pct >= 0 ? '+' : ''}${pct}%)`,
    tone: 'neutral',
    explanation: 'Expected to perform close to this creator’s usual engagement.',
  };
}

export function relevanceInfo(score) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return {
      label: 'Not scored yet',
      tone: 'neutral',
      explanation: 'Content match hasn’t been scored against your campaign brief yet.',
    };
  }
  const s = Number(score);
  if (s >= 0.35) {
    return {
      label: 'Strong content match',
      tone: 'success',
      explanation: 'Recent captions align closely with your campaign topic. This is a ranking signal, not a guarantee of results.',
    };
  }
  if (s >= 0.2) {
    return {
      label: 'Good content match',
      tone: 'info',
      explanation: 'Recent captions share clear themes with your campaign brief. Review sample posts before finalizing.',
    };
  }
  return {
    label: 'Broader match',
    tone: 'neutral',
    explanation: 'Fewer direct wording matches with your brief, though the creator may still fit your audience.',
  };
}

export function engagementCheckInfo(anomalyRate, anomalyScore) {
  if (anomalyRate === null || anomalyRate === undefined) {
    return {
      label: 'Not checked',
      tone: 'neutral',
      explanation: 'No engagement consistency check is available for this creator yet.',
    };
  }
  const rate = Number(anomalyRate);
  if (rate === 0) {
    return {
      label: 'Looks consistent',
      tone: 'success',
      explanation: 'No unusual engagement spikes were flagged in the reviewed posts.',
    };
  }
  if (rate <= 0.15) {
    return {
      label: 'Minor check advised',
      tone: 'warning',
      explanation: `${Math.round(rate * 100)}% of reviewed posts looked unusual compared to typical patterns. Unusual activity does not confirm fraud — consider a quick manual look.`,
    };
  }
  return {
    label: 'Review closely',
    tone: 'danger',
    explanation: `${Math.round(rate * 100)}% of reviewed posts looked unusual compared to typical patterns. This is an automated flag, not proof of fraud — review posts manually before booking.`,
  };
}

export function friendlyCategory(category, priceBand) {
  const val = priceBand || category;
  if (!val || val === 'Unspecified') return 'Creator';
  return String(val);
}

export function explainCreatorRecommendation(creator) {
  const parts = [];
  const rel = relevanceInfo(creator.relevance_score);
  const perf = relativePerformanceInfo(
    creator.predicted_relative_performance,
    creator.predicted_likes,
    creator.historical_median_likes
  );
  const chk = engagementCheckInfo(creator.anomaly_rate, creator.anomaly_score);

  if (creator.relevance_score !== null && creator.relevance_score !== undefined) {
    parts.push(rel.label.toLowerCase());
  }
  if (creator.predicted_likes !== null && creator.predicted_likes !== undefined) {
    parts.push(`estimated ~${Math.round(creator.predicted_likes).toLocaleString('en-IN')} likes/post`);
  }
  if (chk.tone === 'success') {
    parts.push('consistent engagement history');
  } else if (chk.tone === 'warning' || chk.tone === 'danger') {
    parts.push('some unusual engagement flagged for review');
  }
  if (!parts.length) {
    return 'Included in your creator catalog. Review their profile and costs before adding to your plan.';
  }
  const sentence = parts.join(', ');
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + '.';
}

export function friendlyTopicName(raw) {
  if (!raw) return 'Topic';
  return String(raw)
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function friendlyToolName(name) {
  const map = {
    get_trend_forecast: 'Checked Content Trends and Opportunities',
    predict_influencer_performance: 'Checked Creator Performance',
    audit_creator: 'Ran Creator and Content Checks',
    analyze_campaign: 'Reviewed campaign opportunities and matching creators',
    generate_campaign_plan: 'Built an optimized plan in Campaign Budget Planner',
    modify_campaign_plan: 'Updated Campaign Budget Planner',
    validate_campaign_constraints: 'Checked campaign budget and diversity rules',
    get_campaign_summary: 'Reviewed current campaign summary',
    approve_campaign: 'Processed campaign approval',
  };
  return map[name] || String(name || 'Action').replaceAll('_', ' ');
}

export function constraintAdvice(check) {
  if (check.passed) return null;
  const n = String(check.name || '').toLowerCase();
  if (n.includes('minimum')) return 'Add more creators so your campaign reaches diverse audiences and isn’t overly dependent on too few voices.';
  if (n.includes('posts per creator')) return 'Keep each creator between 1 and 3 posts to maintain natural, authentic promotion.';
  if (n.includes('per-creator budget')) return 'Lower this creator’s post count or spread the spend across additional creators so no single creator takes over 35% of your budget.';
  if (n.includes('mega-creator') || n.includes('1m')) return 'Swap out one large creator (1M+ followers) for two or more mid-size creators to stay within the 2 mega-creator limit.';
  if (n.includes('total budget')) return 'Remove a creator, reduce a post count, or increase your campaign budget.';
  return 'Adjust your creator selections or click "Suggest best mix" to resolve this automatically.';
}

export function friendlyConstraintName(raw) {
  const n = String(raw || '').toLowerCase();
  if (n.includes('minimum')) return 'Diverse creator mix';
  if (n.includes('posts per creator')) return 'Balanced posts per creator';
  if (n.includes('per-creator budget')) return 'No single creator dominates spend';
  if (n.includes('mega')) return 'Mega-creator cap (1M+ followers)';
  if (n.includes('total budget')) return 'Within total budget';
  return raw;
}
