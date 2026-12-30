import assert from 'node:assert/strict';
import test from 'node:test';
import { apiRequest } from '../src/api.js';
import { requestMessage, serviceMessage } from '../src/errors.js';

const diagnostic = 'Cannot reach Ollama at http://localhost:11434 [WinError 10061]';

test('health notices hide technical details and distinguish loading from offline', () => {
  const service = { available: false, detail: diagnostic };
  assert.match(serviceMessage('conversational_agent', service), /^Chat is offline/);
  assert.doesNotMatch(serviceMessage('conversational_agent', service), /WinError|localhost|Ollama/);
  assert.match(serviceMessage('influencer_intel', { status: 'loading' }), /Getting ready/);
  assert.equal(serviceMessage('database', { available: true }), '');
});

test('only confirmed chat failures say that the message was saved', async t => {
  const detail = { ollama_available: false, reason: diagnostic };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ detail }, { status: 503 }));
  await assert.rejects(apiRequest('/api/chat', { method: 'POST' }), error => {
    assert.equal(error.status, 503);
    assert.deepEqual(error.payload.detail, detail);
    assert.match(error.message, /message was saved/);
    assert.doesNotMatch(error.message, /WinError|localhost|Ollama/);
    return true;
  });
  assert.doesNotMatch(requestMessage('/api/chat', 503, diagnostic), /was saved|WinError/);
});

test('network failures, proxy pages and broken responses have readable errors', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError(diagnostic); });
  await assert.rejects(apiRequest('/api/health'), /Check your connection/);
  fetch.mock.mockImplementation(async () => new Response('<html>Bad Gateway</html>', { status: 502 }));
  await assert.rejects(apiRequest('/api/health'), /Try again in a moment/);
  fetch.mock.mockImplementation(async () => new Response('{', { headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(apiRequest('/api/health'), /couldn’t load/);
});

test('validation keeps CSV line numbers, campaign conflicts and budget guidance', () => {
  const line = 'Invalid caption CSV on line 17.';
  assert.equal(requestMessage('/api/campaigns/1/analyze', 422, line), line);
  const conflict = 'The campaign changed. Reopen it and review the latest plan.';
  assert.equal(requestMessage('/api/campaigns/1/approve', 409, conflict), conflict);
  const issue = { loc: ['body', 'budget'], msg: 'Input should be an integer' };
  assert.match(requestMessage('/api/campaigns', 422, [issue]), /whole-rupee budget/);
  assert.match(requestMessage('/api/agents/audit', 503, { error: diagnostic }), /Try again/);
});
