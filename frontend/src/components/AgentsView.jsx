import React, { useState } from 'react';
import {
  Activity,
  ChartNoAxesCombined,
  CircleAlert,
  LoaderCircle,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { apiRequest, fmtNum, fmtPct } from '../api.js';
import { StatusBadge } from './StatusBadge.jsx';

export function AgentsView({ health, campaign, analysis }) {
  const [subTab, setSubTab] = useState('trends');
  const [trendQuery, setTrendQuery] = useState('');
  const [trendData, setTrendData] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  // Influencer Intel live inference tester
  const [gruCreator, setGruCreator] = useState('');
  const [gruMedian, setGruMedian] = useState('510');
  const [gruHistoryText, setGruHistoryText] = useState(
    JSON.stringify(
      [
        { likes: 6.2, comments: 3.1, creator_followers: 9.9, sponsored: 0, caption_length: 310, hashtag_count: 8, post_hour: 18, post_day: 2 },
        { likes: 6.4, comments: 3.0, creator_followers: 9.9, sponsored: 0, caption_length: 280, hashtag_count: 10, post_hour: 19, post_day: 3 },
        { likes: 6.1, comments: 2.8, creator_followers: 9.9, sponsored: 0, caption_length: 240, hashtag_count: 6, post_hour: 12, post_day: 4 },
        { likes: 6.3, comments: 3.2, creator_followers: 9.9, sponsored: 1, caption_length: 420, hashtag_count: 12, post_hour: 17, post_day: 5 },
        { likes: 6.5, comments: 3.4, creator_followers: 9.9, sponsored: 0, caption_length: 360, hashtag_count: 9, post_hour: 11, post_day: 6 },
        { likes: 6.0, comments: 2.9, creator_followers: 9.9, sponsored: 0, caption_length: 295, hashtag_count: 7, post_hour: 20, post_day: 0 },
        { likes: 6.2, comments: 3.0, creator_followers: 9.9, sponsored: 0, caption_length: 330, hashtag_count: 8, post_hour: 18, post_day: 1 },
        { likes: 6.3, comments: 3.1, creator_followers: 9.9, sponsored: 0, caption_length: 300, hashtag_count: 9, post_hour: 19, post_day: 2 },
        { likes: 6.4, comments: 3.3, creator_followers: 9.9, sponsored: 0, caption_length: 350, hashtag_count: 11, post_hour: 16, post_day: 3 },
        { likes: 6.3, comments: 3.1, creator_followers: 9.9, sponsored: 0, caption_length: 315, hashtag_count: 10, post_hour: 18, post_day: 4 },
      ],
      null,
      2
    )
  );
  const [gruResult, setGruResult] = useState(null);

  // Campaign Auditor tester
  const [auditBrief, setAuditBrief] = useState(campaign?.brief || '');
  const [auditLikes, setAuditLikes] = useState('4500');
  const [auditComments, setAuditComments] = useState('120');
  const [auditMedianLikes, setAuditMedianLikes] = useState('1200');
  const [auditMedianComments, setAuditMedianComments] = useState('35');
  const [auditCaptions, setAuditCaptions] = useState(
    'Healthy protein smoothie recipe for college mornings!\nQuick 5-minute budget meal prep for students.'
  );
  const [auditResult, setAuditResult] = useState(null);

  const activeTrends = trendData || analysis?.trends;
  const creators = analysis?.creators || [];

  const runTrends = async () => {
    setBusy('trends');
    setErr('');
    try {
      const data = await apiRequest('/api/agents/trends', {
        method: 'POST',
        body: JSON.stringify({ query: trendQuery || null, limit: 50 }),
      });
      setTrendData(data);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };

  const runGru = async () => {
    setBusy('gru');
    setErr('');
    setGruResult(null);
    try {
      const history = JSON.parse(gruHistoryText);
      const res = await apiRequest('/api/agents/influencer-intel', {
        method: 'POST',
        body: JSON.stringify({
          creator_name: gruCreator || null,
          history,
          usual_median_likes: gruMedian === '' ? null : Number(gruMedian),
        }),
      });
      setGruResult(res);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };

  const runAudit = async () => {
    setBusy('audit');
    setErr('');
    setAuditResult(null);
    try {
      const res = await apiRequest('/api/agents/audit', {
        method: 'POST',
        body: JSON.stringify({
          campaign_brief: auditBrief || campaign?.brief || '',
          post: {
            likes: Number(auditLikes),
            comments: Number(auditComments),
            historical_median_likes: Number(auditMedianLikes),
            historical_median_comments: Number(auditMedianComments),
          },
          captions: auditCaptions
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setAuditResult(res);
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="view-stack">
      <div className="subtab-bar">
        <button className={subTab === 'trends' ? 'active' : ''} onClick={() => setSubTab('trends')}>
          <TrendingUp size={15} /> Trend Scout
        </button>
        <button className={subTab === 'gru' ? 'active' : ''} onClick={() => setSubTab('gru')}>
          <Activity size={15} /> Influencer Intel (GRU)
        </button>
        <button className={subTab === 'auditor' ? 'active' : ''} onClick={() => setSubTab('auditor')}>
          <ShieldCheck size={15} /> Campaign Auditor
        </button>
      </div>

      {err && (
        <div className="alert error">
          <CircleAlert size={16} />
          <span>{err}</span>
          <button onClick={() => setErr('')}>Dismiss</button>
        </div>
      )}

      {subTab === 'trends' && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">TREND SCOUT</div>
              <h2>Historical topic forecasts</h2>
            </div>
            <StatusBadge status={health?.agents?.trend_scout?.status} />
          </div>

          <div className="notice strong-warn">
            <CircleAlert size={16} />
            <div>
              <strong>Historical data limitation (NOT live 2026 trends):</strong> The dataset ends in
              May 2019 and forecasting was conservatively cut off around March 25, 2019 due to
              collection-quality deterioration. All forecasts describe <strong>April 2019</strong>.
            </div>
          </div>

          <div className="toolbar-row mt-14">
            <input
              placeholder="Filter topics by keyword (e.g. fitness, food, travel)..."
              value={trendQuery}
              onChange={(e) => setTrendQuery(e.target.value)}
            />
            <button className="primary-button compact" onClick={runTrends} disabled={busy !== ''}>
              {busy === 'trends' ? <LoaderCircle className="spin" size={15} /> : <ChartNoAxesCombined size={15} />}
              Load Forecast
            </button>
          </div>

          {!activeTrends?.available ? (
            <div className="empty-state">
              <ChartNoAxesCombined size={26} />
              <strong>{activeTrends ? 'Forecast artifact unavailable' : 'Click Load Forecast or Run Campaign Agents'}</strong>
              <span>{activeTrends?.detail || 'Loads the saved 4-week historical forecast from models/trend_scout/forecast/.'}</span>
            </div>
          ) : (
            <>
              <div className="meta-strip">
                <span><strong>Data period:</strong> {activeTrends.data_period}</span>
                <span><strong>Forecast period:</strong> {activeTrends.forecast_period}</span>
                <span><strong>Topics:</strong> {activeTrends.topics?.length || 0}</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      {Object.keys(activeTrends.topics[0] || {}).slice(0, 7).map((col) => (
                        <th key={col}>{col.replaceAll('_', ' ')}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeTrends.topics.map((row, idx) => (
                      <tr key={idx}>
                        <td>{idx + 1}</td>
                        {Object.keys(activeTrends.topics[0] || {})
                          .slice(0, 7)
                          .map((col) => (
                            <td key={col}>
                              {typeof row[col] === 'number' ? row[col].toFixed(4) : String(row[col] ?? '—')}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {subTab === 'gru' && (
        <div className="two-col">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">PYTORCH GRU INFERENCE</div>
                <h2>Influencer Intel live tester</h2>
              </div>
              <StatusBadge status={health?.agents?.influencer_intel?.status} />
            </div>
            <p className="helper">
              2-layer GRU (hidden=64, dropout=0.2, seq_len=10, 8 features, ~39,233 params). Predicts{' '}
              <code>log((likes+1)/(median+1))</code> and inverts to estimated likes when a valid median baseline is provided.
              No calibrated confidence intervals are claimed.
            </p>
            {!health?.agents?.influencer_intel?.available && (
              <div className="notice">
                <CircleAlert size={15} />
                <span>{health?.agents?.influencer_intel?.detail || 'GRU artifact not loaded.'}</span>
              </div>
            )}
            <div className="form-row mt-14">
              <label>
                Creator handle (optional)
                <input value={gruCreator} onChange={(e) => setGruCreator(e.target.value)} placeholder="@creator" />
              </label>
              <label>
                Historical median likes (blank = cold start)
                <input type="number" value={gruMedian} onChange={(e) => setGruMedian(e.target.value)} />
              </label>
            </div>
            <label className="mt-14">
              Last 10 chronological posts (JSON array)
              <textarea value={gruHistoryText} onChange={(e) => setGruHistoryText(e.target.value)} rows={7} className="mono" />
            </label>
            <button
              className="primary-button mt-14"
              disabled={busy !== '' || !health?.agents?.influencer_intel?.available}
              onClick={runGru}
            >
              {busy === 'gru' ? <LoaderCircle className="spin" size={15} /> : <Activity size={15} />}
              Run GRU Inference
            </button>
            {gruResult && (
              <div className="result-box mt-14">
                <div><strong>Scenario:</strong> {gruResult.scenario}</div>
                <div><strong>Relative performance:</strong> {gruResult.predicted_relative_performance ?? '—'}</div>
                <div><strong>Estimated likes:</strong> {fmtNum(gruResult.estimated_likes, 1)}</div>
                {gruResult.warnings?.map((w, i) => (
                  <small key={i} className="warn-text">{w}</small>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <div className="eyebrow">CANDIDATE PREDICTIONS</div>
                <h2>Saved pool performance</h2>
              </div>
            </div>
            {!creators.length ? (
              <p className="muted">Run Campaign Agents to inspect candidate-pool GRU predictions.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Creator</th>
                      <th>Median likes</th>
                      <th>Pred. likes</th>
                      <th>History</th>
                    </tr>
                  </thead>
                  <tbody>
                    {creators.slice(0, 30).map((c) => (
                      <tr key={c.creator}>
                        <td><strong>{c.creator}</strong></td>
                        <td>{fmtNum(c.historical_median_likes)}</td>
                        <td>{fmtNum(c.predicted_likes)}</td>
                        <td>
                          <StatusBadge
                            status={c.has_gru_prediction ? 'available' : 'unavailable'}
                            label={c.has_gru_prediction ? 'GRU ready' : 'Missing'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'auditor' && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">CAMPAIGN AUDITOR</div>
              <h2>Anomaly screening & semantic relevance</h2>
            </div>
            <div className="inline-actions">
              <StatusBadge status={health?.agents?.campaign_auditor_anomaly?.status} label="Anomaly" />
              <StatusBadge status={health?.agents?.campaign_auditor_relevance?.status} label="Relevance" />
            </div>
          </div>

          <div className="notice">
            <CircleAlert size={15} />
            <span>
              Anomaly flags indicate unusual engagement patterns — they are <strong>never confirmed fraud</strong>.
              Cosine similarity is a textual ranking signal — <strong>never a probability</strong>.
            </span>
          </div>

          <div className="form-row mt-14">
            <label>Likes <input type="number" value={auditLikes} onChange={(e) => setAuditLikes(e.target.value)} /></label>
            <label>Comments <input type="number" value={auditComments} onChange={(e) => setAuditComments(e.target.value)} /></label>
            <label>Historical median likes <input type="number" value={auditMedianLikes} onChange={(e) => setAuditMedianLikes(e.target.value)} /></label>
            <label>Historical median comments <input type="number" value={auditMedianComments} onChange={(e) => setAuditMedianComments(e.target.value)} /></label>
          </div>
          <label className="mt-14">
            Campaign brief
            <textarea rows={2} value={auditBrief} onChange={(e) => setAuditBrief(e.target.value)} />
          </label>
          <label className="mt-14">
            Creator captions (one per line)
            <textarea rows={3} value={auditCaptions} onChange={(e) => setAuditCaptions(e.target.value)} />
          </label>
          <button className="primary-button mt-14" onClick={runAudit} disabled={busy !== ''}>
            {busy === 'audit' ? <LoaderCircle className="spin" size={15} /> : <ShieldCheck size={15} />}
            Run Creator Audit
          </button>

          {auditResult && (
            <div className="two-col mt-14">
              <div className="result-box">
                <h3>Engagement Anomaly (Isolation Forest)</h3>
                <StatusBadge
                  status={
                    !auditResult.anomaly?.available
                      ? 'unavailable'
                      : auditResult.anomaly?.anomaly_flag
                      ? 'warn'
                      : 'ok'
                  }
                  label={
                    !auditResult.anomaly?.available
                      ? 'Unavailable'
                      : auditResult.anomaly?.anomaly_flag
                      ? 'Outlier Flagged'
                      : 'Normal Pattern'
                  }
                />
                <div className="mt-8"><strong>Score:</strong> {auditResult.anomaly?.anomaly_score ?? '—'}</div>
                <div><strong>Summary:</strong> {auditResult.anomaly?.risk_summary}</div>
                {auditResult.anomaly?.indicators?.map((ind, i) => (
                  <small key={i}>• {ind}</small>
                ))}
                <small className="warn-text">{auditResult.anomaly?.warning}</small>
              </div>
              <div className="result-box">
                <h3>Semantic Relevance (all-MiniLM-L6-v2)</h3>
                <div><strong>Mean cosine similarity:</strong> {auditResult.relevance?.creator_relevance ?? '—'}</div>
                <div><strong>Best caption similarity:</strong> {auditResult.relevance?.best_caption_similarity ?? '—'}</div>
                {auditResult.relevance?.relevant_examples?.map((ex, i) => (
                  <small key={i}>
                    • [{ex.cosine_similarity}] {ex.caption}
                  </small>
                ))}
                <small className="warn-text">{auditResult.relevance?.warning}</small>
              </div>
            </div>
          )}

          {creators.length > 0 && (
            <div className="table-wrap mt-14">
              <table>
                <thead>
                  <tr>
                    <th>Creator</th>
                    <th>Relevance (sim)</th>
                    <th>Outlier rate</th>
                    <th>Anomaly score</th>
                  </tr>
                </thead>
                <tbody>
                  {creators.slice(0, 25).map((c) => (
                    <tr key={c.creator}>
                      <td><strong>{c.creator}</strong></td>
                      <td>{c.relevance_score ?? '—'}</td>
                      <td>{c.anomaly_rate !== null ? fmtPct(c.anomaly_rate) : '—'}</td>
                      <td>{c.anomaly_score ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
