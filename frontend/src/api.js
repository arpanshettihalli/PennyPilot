import { requestMessage } from './errors.js';

const RAW_API = import.meta.env?.VITE_API_BASE_URL;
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
    throw new Error('Can’t reach PennyPilot. Check your connection and try again.', { cause: networkErr });
  }
  const body = await response.json().catch(() => undefined);
  if (response.ok && (body === undefined || !response.headers.get('content-type')?.includes('application/json'))) {
    throw new Error('PennyPilot couldn’t load the requested data. Try again in a moment.');
  }
  if (!response.ok) {
    const err = new Error(requestMessage(path, response.status, body?.detail));
    err.status = response.status;
    err.payload = body;
    throw err;
  }
  return body;
}
