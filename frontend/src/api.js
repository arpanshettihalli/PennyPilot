const RAW_API = import.meta.env.VITE_API_BASE_URL;
// Default to empty string so local Vite dev proxy and Docker Nginx proxy both handle /api cleanly.
export const API_BASE = RAW_API !== undefined ? RAW_API.replace(/\/$/, '') : '';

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
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
  } catch (networkErr) {
    const target = API_BASE || window.location.origin;
    const err = new Error(
      `Cannot reach PennyPilot API (${target}${path}). Ensure the FastAPI backend is running on port 8000.`
    );
    err.cause = networkErr;
    throw err;
  }
  const body = await response.json().catch(() => ({}));
  if (response.ok && !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The API returned a web page. Check the /api proxy configuration.');
  }
  if (!response.ok) {
    const detail = body?.detail;
    const message =
      Array.isArray(detail) ? detail.map(e => e.loc.slice(1).join('.') + ' ' + e.msg).join(', ')
        : !detail && response.status >= 500 ? 'The PennyPilot server is starting or unavailable.'
        : typeof detail === 'string'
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
