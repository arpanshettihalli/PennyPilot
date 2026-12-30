// Health details can include file paths and network diagnostics. Keep those
// available to operators in the API response, outside the workspace UI.
const unavailable = {
  conversational_agent: 'Chat is offline. You can still browse creators and plan campaigns.',
  database: 'Saved campaigns and conversations are unavailable. Check again before saving changes.',
  campaign_planner: 'Budget planning is unavailable. You can still work on your brief.',
  influencer_intel: 'New predictions are unavailable. You can still review saved estimates.',
  campaign_auditor_anomaly: 'Engagement checks are unavailable. Review creator metrics manually.',
  campaign_auditor_relevance: 'Caption matching is unavailable. Try again later.',
  trend_scout: 'The historical forecast is unavailable. Try loading it again later.',
};

export function serviceMessage(key, service) {
  if (service?.available) return '';
  if (service?.status === 'loading') return 'Getting ready. Check again in a moment.';
  if (service?.status === 'idle') return 'Loads when you first use it.';
  return unavailable[key] || 'This tool is unavailable. Try again later.';
}

function validationMessage(issue) {
  const fields = Array.isArray(issue?.loc) ? issue.loc : [];
  if (fields.includes('budget')) return 'Enter a whole-rupee budget between ₹1 and ₹10,00,00,000.';
  if (fields.includes('post_count')) return 'Choose 1, 2 or 3 posts per creator.';
  if (fields.includes('captions_csv')) return 'Choose a nonempty captions CSV up to 5 MB.';
  if (fields.includes('message')) return 'Enter a message of up to 4,000 characters.';
  if (fields.includes('history')) return 'Check the post history. Include at least 10 posts in chronological order.';
  const field = fields.slice(1).find(part => typeof part === 'string')?.replaceAll('_', ' ');
  if (!field) return 'Check the values you entered and try again.';
  if (issue.type === 'string_too_long' && issue.ctx?.max_length) {
    return `Shorten the ${field} to ${issue.ctx.max_length} characters or fewer.`;
  }
  return `Check the ${field} and try again.`;
}

// These application messages include useful context such as CSV line numbers,
// specific creator names and the reason a selection doesn't fit.
const validationPrefixes = [
  'CSV must contain', 'Check CSV quoting', 'Invalid caption CSV on line', 'No nonempty captions matched',
  'The campaign changed', 'This version changed', 'Recalculate the plan', 'Cannot approve a ',
  'Cannot keep ', 'Could not complete this selection', 'Too few verified topic matches',
  'Select ', "Creator '", "Unknown creator '", 'Post count must', 'Budget must', 'Automatic completion ',
  'Choose an existing campaign', 'Open the linked campaign', 'Post is missing ', 'Provide a nonnegative ',
];

export function requestMessage(path, status, detail) {
  if (status === 413) return 'This upload is too large. Choose a smaller file.';
  if (status === 429) return 'Too many requests at once. Wait a moment and try again.';
  if (status === 408 || status === 504) return 'This took too long. Check for saved changes before trying again.';
  if (status === 404 && path.startsWith('/api/chat/')) return 'Conversation not found. Choose another conversation or start a new one.';
  if (status === 404 && path.startsWith('/api/campaigns/')) return 'Campaign not found. Open My campaigns and choose another campaign.';
  if (path === '/api/chat' && detail?.ollama_available === false) {
    return 'Your message was saved, but the assistant couldn’t reply. Check your conversation before trying again.';
  }
  if (status === 503) {
    if (path.startsWith('/api/agents/influencer-intel')) return unavailable.influencer_intel;
    if (path.includes('/plan')) return unavailable.campaign_planner;
  }
  if (status >= 500) return 'PennyPilot couldn’t complete this request. Try again in a moment.';
  if (status === 422 && Array.isArray(detail) && detail.length) {
    return [...new Set(detail.map(validationMessage))].slice(0, 3).join(' ');
  }
  if (typeof detail === 'string' && [400, 409, 422].includes(status)) {
    if (detail.startsWith('Candidate pool could not be loaded')) return unavailable.campaign_planner;
    if (detail.startsWith('Explicit human confirmation')) return 'Confirm that you reviewed the plan before approving it.';
    if (/^Only \d+ eligible creator/.test(detail)) return 'Fewer than four creators fit. Increase the budget or adjust your filters.';
    if (validationPrefixes.some(prefix => detail.startsWith(prefix))) return detail;
    if (path.endsWith('/analyze')) return 'Caption matching failed. Check the CSV or try again without it.';
    if (path.endsWith('/influencer-intel')) return 'Check that each post has all eight features and uses numeric values.';
  }
  return 'PennyPilot couldn’t process this request. Check your entries and try again.';
}
