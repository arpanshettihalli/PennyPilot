import React from 'react';

export function StatusBadge({ status, label }) {
  const norm = String(status || '').toLowerCase();
  let cls = 'warning';
  if (['available', 'ok', 'optimal', 'valid', 'approved', 'passed', 'ready'].includes(norm)) {
    cls = 'success';
  } else if (['unavailable', 'error', 'infeasible', 'failed'].includes(norm)) {
    cls = 'danger';
  } else if (['degraded', 'feasible', 'manual_review', 'planned', 'analyzed'].includes(norm)) {
    cls = 'warning';
  } else if (['draft'].includes(norm)) {
    cls = 'neutral';
  }
  return (
    <span className={`pill pill-${cls}`}>
      <i />
      {label || status || 'unknown'}
    </span>
  );
}
