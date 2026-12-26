import React from 'react';

export function StatusBadge({ status, label }) {
  const norm = String(status || '').toLowerCase();
  let cls = 'warn';
  if (['available', 'ok', 'optimal', 'valid', 'approved', 'passed', 'ready'].includes(norm)) {
    cls = 'ok';
  } else if (['unavailable', 'error', 'infeasible', 'failed'].includes(norm)) {
    cls = 'err';
  } else if (['degraded', 'feasible', 'manual_review', 'planned', 'analyzed'].includes(norm)) {
    cls = 'warn';
  } else if (['draft'].includes(norm)) {
    cls = 'neutral';
  }
  return (
    <span className={`status ${cls}`}>
      <i />
      {label || status || 'unknown'}
    </span>
  );
}
