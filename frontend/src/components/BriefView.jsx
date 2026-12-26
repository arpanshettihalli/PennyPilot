import React, { useEffect, useState } from 'react';
import { ClipboardCheck, LoaderCircle, Plus, Sparkles } from 'lucide-react';
import { inr } from '../api.js';

export function BriefView({ campaign, loading, onSaveCampaign, onCreateNew, onAnalyze }) {
  const [form, setForm] = useState({
    brand_name: '',
    brief:
      'We are launching an affordable, healthy food product for university students and young adults. Find relevant creators with strong expected engagement and trustworthy audience patterns.',
    objective: 'Awareness and engagement',
    target_audience: 'University students and young adults',
    target_demographics: 'Ages 18-26, urban India',
    target_topics: 'healthy food, fitness, student lifestyle',
    budget: 1000000,
    duration: '4 weeks',
    geography: 'India (metro & Tier-1 cities)',
    restrictions: 'Exclude creators with severe outlier flags; max 35% budget per creator.',
  });

  useEffect(() => {
    if (!campaign) return;
    setForm({
      brand_name: campaign.brand_name || '',
      brief: campaign.brief || '',
      objective: campaign.objective || '',
      target_audience: campaign.target_audience || '',
      target_demographics: campaign.target_demographics || '',
      target_topics: Array.isArray(campaign.target_topics) ? campaign.target_topics.join(', ') : '',
      budget: campaign.budget || 1000000,
      duration: campaign.duration || '',
      geography: campaign.geography || '',
      restrictions: campaign.restrictions || '',
    });
  }, [campaign?.id]);

  const set = (key) => (e) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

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
    budget: Number(form.budget) || 1000000,
    duration: form.duration.trim(),
    geography: form.geography.trim(),
    restrictions: form.restrictions.trim(),
  });

  return (
    <div className="view-stack">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow">CAMPAIGN BRIEF</div>
            <h2>Define campaign requirements</h2>
          </div>
          <div className="inline-actions">
            <button className="secondary-button" type="button" onClick={() => onCreateNew(buildPayload())}>
              <Plus size={15} /> Save as New Campaign
            </button>
            <span className="step-icon"><ClipboardCheck size={18} /></span>
          </div>
        </div>

        <div className="form-row">
          <label>
            Brand name
            <input value={form.brand_name} onChange={set('brand_name')} placeholder="e.g. NutriBite" />
          </label>
          <label>
            Primary objective
            <input value={form.objective} onChange={set('objective')} placeholder="e.g. Product launch awareness" />
          </label>
        </div>

        <label className="mt-14">
          Campaign description / brief
          <textarea value={form.brief} onChange={set('brief')} rows={4} />
        </label>

        <div className="form-row">
          <label>
            Target audience
            <input value={form.target_audience} onChange={set('target_audience')} />
          </label>
          <label>
            Target demographics
            <input value={form.target_demographics} onChange={set('target_demographics')} />
          </label>
        </div>

        <div className="form-row">
          <label>
            Target topics (comma-separated)
            <input value={form.target_topics} onChange={set('target_topics')} placeholder="fitness, nutrition, cooking" />
          </label>
          <label>
            Campaign duration
            <input value={form.duration} onChange={set('duration')} placeholder="e.g. 4 weeks" />
          </label>
        </div>

        <div className="form-row">
          <label>
            Geographic constraints
            <input value={form.geography} onChange={set('geography')} placeholder="e.g. India" />
          </label>
          <label>
            Restrictions & notes
            <input value={form.restrictions} onChange={set('restrictions')} />
          </label>
        </div>

        <div className="budget-block">
          <div className="budget-label">
            <span>Campaign budget</span>
            <strong>{inr(form.budget)}</strong>
          </div>
          <div className="budget-controls">
            <input
              className="budget-range"
              type="range"
              min="50000"
              max="3000000"
              step="25000"
              value={form.budget}
              onChange={(e) => setForm((p) => ({ ...p, budget: Number(e.target.value) }))}
            />
            <input
              type="number"
              min="5000"
              step="10000"
              value={form.budget}
              onChange={(e) => setForm((p) => ({ ...p, budget: Number(e.target.value) }))}
            />
          </div>
          <div className="range-labels">
            <span>₹50K</span>
            <span>Default: ₹10,00,000</span>
            <span>₹30 lakh</span>
          </div>
        </div>

        <div className="button-row">
          <button
            className="secondary-button"
            disabled={loading !== '' || !form.brief.trim()}
            onClick={() => onSaveCampaign(buildPayload())}
          >
            {loading === 'save' ? <LoaderCircle className="spin" size={16} /> : null}
            Save Brief
          </button>
          <button
            className="primary-button"
            disabled={loading !== '' || !form.brief.trim()}
            onClick={() => onAnalyze(buildPayload())}
          >
            {loading === 'analysis' ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
            Save & Run Campaign Agents
          </button>
        </div>
      </section>
    </div>
  );
}
