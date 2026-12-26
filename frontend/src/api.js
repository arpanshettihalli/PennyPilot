const RAW_API = import.meta.env.VITE_API_BASE_URL;
// Empty string in Docker Compose lets Nginx reverse-proxy /api to the backend on the same origin.
export const API_BASE = RAW_API !== undefined ? RAW_API.replace(/\/$/, '') : 'http://localhost:8000';

export const inr = (n) =>
  n === null || n === undefined || Number.isNaN(Number(n))
    ? '—'
    : new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      }).format(Number(n));

export const fmtNum = (n, decimals = 0) =>
  n === null || n === undefined || Number.isNaN(Number(n))
    ? '—'
    : new Intl.NumberFormat('en-IN', { maximumFractionDigits: decimals }).format(Number(n));

export const fmtPct = (n) =>
  n === null || n === undefined || Number.isNaN(Number(n))
    ? '—'
    : `${(Number(n) * 100).toFixed(1)}%`;

export const rateForFollowers = (followers) => {
  const f = Number(followers || 0);
  if (f < 10000) return 5000;
  if (f < 50000) return 12000;
  if (f < 250000) return 40000;
  if (f < 1000000) return 120000;
  return 300000;
};

export async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body?.detail;
    const message =
      typeof detail === 'string'
        ? detail
        : detail?.error
        ? `${detail.error}${detail.reason ? ` (${detail.reason})` : ''}`
        : `Request failed (${response.status})`;
    const err = new Error(message);
    err.status = response.status;
    err.payload = body;
    throw err;
  }
  return body;
}
