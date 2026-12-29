import React from 'react';
import { ClipboardCheck, LoaderCircle, Plus, Sparkles } from 'lucide-react';
import { inr } from '../api.js';

const empty = {
  brand_name: '', brief: '', objective: '', target_audience: '', target_demographics: '',
  target_topics: '', budget: '', duration: '', geography: '', restrictions: '',
};

export function BriefView({ campaign, loading, onSaveCampaign, onCreateNew, onAnalyze, draft, setDraft }) {
  const form = draft || (campaign ? {
    ...Object.fromEntries(Object.keys(empty).map(key => [key, campaign[key] ?? empty[key]])),
    target_topics: campaign.target_topics?.join(', ') || '',
  } : empty);
  const captionFile = draft?.captionFile;
  const set = key => e => setDraft({ ...form, [key]: e.target.value });
  const valid = form.brief.trim() && form.brief.trim().length <= 5000 &&
    Number.isInteger(Number(form.budget)) && form.budget > 0 && form.budget <= 100000000;
  const buildPayload = () => ({
    brand_name: form.brand_name.trim(),
    brief: form.brief.trim(),
    objective: form.objective.trim(),
    target_audience: form.target_audience.trim(),
    target_demographics: form.target_demographics.trim(),
    target_topics: form.target_topics
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    budget: Number(form.budget),
    duration: form.duration.trim(),
    geography: form.geography.trim(),
    restrictions: form.restrictions.trim(),
  });

  return (
    <div className="page-stack">
      <section className="card">
        <div className="card-head">
          <div>
            <div className="eyebrow">CAMPAIGN BRIEF</div>
            <h2>{campaign ? "Edit campaign brief" : "Create a campaign"}</h2>
          </div>
          <div className="toolbar-inline">
            {campaign && <button className="btn btn-secondary" type="button" disabled={!!loading || !valid || !!captionFile} onClick={() => onCreateNew(buildPayload())}>
              <Plus size={15} /> Save as New Campaign
            </button>}
            <span className="step-icon"><ClipboardCheck size={18} /></span>
          </div>
        </div>

        <p className="field-hint">Start with a description and a budget. The other details are optional.</p>
        {campaign?.plan && <p className="callout callout-warn">Changing the brief, budget or analysis clears the current plan and any approval. Save as new to keep this version.</p>}
        <div className="form-row grid-2">
          <label>
            Brand name
            <input value={form.brand_name} onChange={set('brand_name')} placeholder="Your brand" />
          </label>
          <label>
            Primary objective
            <input value={form.objective} onChange={set('objective')} placeholder="What should the campaign achieve?" />
          </label>
        </div>

        <label className="mt-16">
          Campaign description / brief
          <textarea data-guide="description" maxLength={5000} placeholder="Describe the product, who it is for and what you want to achieve." value={form.brief} onChange={set('brief')} rows={4} />
        </label>

        <div className="form-row grid-2">
          <label>
            Target audience
            <input value={form.target_audience} onChange={set('target_audience')} />
          </label>
          <label>
            Target topics (comma-separated)
            <input value={form.target_topics} onChange={set('target_topics')} placeholder="Separate topics with commas" />
          </label>
        </div>

        <details className="mt-16" open={!!(form.target_demographics || form.duration || form.geography || form.restrictions)}>
          <summary>Audience details, duration and requirements</summary>
        <div className="form-row grid-2">
          <label>
            Target demographics
            <input value={form.target_demographics} onChange={set('target_demographics')} />
          </label>
          <label>
            Campaign duration
            <input value={form.duration} onChange={set('duration')} placeholder="How long will it run?" />
          </label>
        </div>

        <div className="form-row grid-2">
          <label>
            Geographic constraints
            <input value={form.geography} onChange={set('geography')} placeholder="Target locations" />
          </label>
          <label>
            Requirements to review manually
            <input value={form.restrictions} onChange={set('restrictions')} />
          </label>
        </div>

        </details>
        <details className="mt-16" open={!!captionFile}>
          <summary>Match creators to this brief with a caption CSV (optional)</summary>
        <label className="mt-16">
          {captionFile ? "Attached — " + captionFile.name : "Creator captions"}
          <input hidden={!!captionFile} type="file" accept=".csv,text/csv" onChange={e => {
            const file = e.target.files[0];
            if (file) setDraft({ ...form, captionFile: file });
            e.target.value = '';
          }} />
          <small>Use username and caption columns, one post per row, newest first. Analysis scores up to 10 captions per creator. Only scores are saved. Attach the file again for a new analysis.</small>
        </label>
        {captionFile && <button className="btn btn-secondary btn-sm" type="button" onClick={() => setDraft({ ...form, captionFile: null })}>Remove attachment</button>}
        </details>
        {campaign?.analysis?.brief_scored_count > 0 && !captionFile &&
          <p className="callout callout-warn">Reattach captions before running a new analysis to keep brief-specific matching.</p>}
        <div className="budget-block">
          <div className="budget-label">
            <span>Campaign budget</span>
            <strong>{form.budget ? inr(form.budget) : 'Enter your budget'}</strong>
          </div>
          <div className="budget-controls">
            <input
              data-guide="budget" aria-label="Budget in rupees" type="number" placeholder="Budget in ₹"
              min="1" max="100000000"
              step="1"
              value={form.budget}
              onChange={set('budget')}
            />
            {Number(form.budget) >= 50000 && Number(form.budget) <= 3000000 && (
              <input className="range-slider" aria-label="Adjust budget" type="range"
                min="50000" max="3000000" step="1" value={form.budget} onChange={set('budget')} />
            )}
          </div>
          <p className="field-hint">Enter the maximum you want to allocate in whole rupees. You can adjust this before approval.</p>
        </div>

        {!valid && <p className="field-hint">Enter a brief and a whole-rupee budget between ₹1 and ₹10,00,00,000.</p>}
        <div className="toolbar-inline mt-16">
          <button
            className="btn btn-secondary"
            disabled={!!loading || !valid || !!captionFile}
            onClick={() => onSaveCampaign(buildPayload())}
          >
            {loading === 'save' ? <LoaderCircle className="spin" size={16} /> : null}
            Save brief
          </button>
          <button
            className="btn btn-primary"
            disabled={!!loading || !valid}
            data-guide="analyze" onClick={() => onAnalyze(buildPayload(), captionFile)}
          >
            {loading === 'analysis' ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
            Save and view insights
          </button>
        </div>
      </section>
    </div>
  );
}
