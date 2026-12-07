import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mockChapter, realChapter } from '../server/src/chapters/index.js';
import { scrubEvidence } from '../server/src/chapters/real.js';
import { runRecord, gatewayTrace } from '../server/src/runEvidence.js';
import { assertRunObservability, classify } from '../server/src/runObservability.js';
import { assertTrace } from '../server/src/gatewayTrace.js';
import { checkPin } from '../scripts/run-observability-checkPin.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
test('vendored run observability and gateway trace match their immutable pins', () => {
  assert.deepEqual(checkPin(root), []);
  const pin = Object.fromEntries(readFileSync(`${root}/web/src/gateway-trace/gateway-trace.sha256`, 'utf8').trim().split('\n').map((line) => line.split(/\s+/)));
  for (const [hash, file] of Object.entries(pin)) {
    const path = file === 'gatewayTrace.js' ? 'server/src/gatewayTrace.js' : `web/src/gateway-trace/${file}`;
    assert.equal(createHash('sha256').update(readFileSync(`${root}/${path}`)).digest('hex'), hash, path);
  }
});

test('the same completed Mock run supplies a valid simulated layer record and checked gateway trace', async () => {
  const run = { ...mockChapter('c1', { door: 'limited' }), id: 'mock-one', createdAt: '2026-12-07T10:00:00.000Z' };
  const record = await runRecord(run, run.createdAt, '2026-12-07T10:00:01.000Z');
  assert.equal(record.source, 'mock');
  assert.equal(record.runId, run.id);
  assert.ok(record.rows.every((row) => ['simulated', 'not-logged'].includes(row.origin)));
  assert.ok(record.rows.some((row) => row.layer === 'resource' && row.outcome === 'refused'));
  assert.deepEqual(assertRunObservability(record), []);
  gatewayTrace(run).forEach((exchange) => assert.deepEqual(assertTrace(exchange.trace), []));
  assert.equal(classify('2026-12-07T10:00:00Z ai-control decision step=guard-check actor=agent result=stopped run=mock-one'), null);
});

test('C6 does not relabel a direct model request as a gateway exchange', async () => {
  const run = { ...mockChapter('c6'), id: 'mock-model', createdAt: '2026-12-07T10:00:00.000Z' };
  const record = await runRecord(run, run.createdAt, '2026-12-07T10:00:01.000Z');
  assert.ok(record.rows.some((row) => row.layer === 'privilege' && row.outcome === 'allowed'));
  assert.ok(record.rows.some((row) => row.layer === 'resource' && row.outcome === 'refused'));
  assert.deepEqual(assertRunObservability(record), []);
  assert.deepEqual(gatewayTrace(run), []);
});

test('Real supplies response rows, not log claims or simulated results', async () => {
  const env = { MA_LLM_URL: 'https://guard.invalid', MA_LLM_MODEL: 'example', MA_LLM_KEY: 'stub-key', MA_LLM_KEY_GUARDED: 'stub-key', PRIV_LOG_CONSOLE_URL: 'https://console.invalid', PRIV_LOG_CONSOLE_TENANT: 'stub-tenant', PRIV_EXPLORER_API_KEY: 'stub-api-key', PRIV_EXPLORER_API_SECRET: 'stub-api-secret' };
  const result = await realChapter('c6', '', { ai_guard: 'on' }, { env, fetchImpl: async () => ({ ok: false, status: 400, statusText: 'Bad Request', headers: new Headers(), text: async () => JSON.stringify({ error: { code: 'content_blocked', message: 'stub refusal' } }) }) });
  const run = { ...result, id: 'real-one', createdAt: '2026-12-07T10:00:00.000Z' };
  const record = await runRecord(run, run.createdAt, '2026-12-07T10:00:01.000Z');
  assert.equal(record.source, 'real');
  assert.ok(record.rows.every((row) => ['response', 'not-logged'].includes(row.origin)));
  assert.ok(!JSON.stringify(record).includes('stub-key'));
  assert.ok(record.rows.some((row) => row.layer === 'resource' && row.outcome === 'refused'));
  assert.deepEqual(assertRunObservability(record), []);
  assert.deepEqual(gatewayTrace(run), []);
});

test('a Real C1 exchange preserves its gateway response without claiming checked decisions', async () => {
  const env = { PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'stub-key', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'unused-stub', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'unused-stub' };
  const result = await realChapter('c1', '', { door: 'full' }, { env, fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    const reply = body.method === 'notifications/initialized' ? null : body.method === 'tools/list'
      ? { jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'book-trip' }] } }
      : { jsonrpc: '2.0', id: body.id, result: body.method === 'initialize' ? { protocolVersion: '2025-06-18' } : { booked: true } };
    return { ok: true, status: reply ? 200 : 204, statusText: 'OK', headers: new Headers({ 'content-type': 'application/json' }), text: async () => reply ? JSON.stringify(reply) : '' };
  } });
  const run = { ...result, id: 'real-gateway' };
  const trace = gatewayTrace(run);
  assert.equal(trace.length, 3);
  assert.deepEqual(trace.map((exchange) => exchange.trace.request.body.id), [1, 2, 3]);
  assert.ok(trace.every((exchange) => /^\d{4}-\d\d-\d\dT/.test(exchange.trace.at)), 'each response keeps its own receipt time');
  assert.ok(trace.every((exchange) => exchange.trace.at >= run.startedAt && exchange.trace.at <= run.endedAt));
  const record = await runRecord(run);
  assert.deepEqual(assertRunObservability(record), []);
  assert.ok(trace.every((exchange) => exchange.trace.decisions.every((decision) => decision.basis !== 'checked')));
  assert.ok(!JSON.stringify(trace).includes('stub-key'));
  trace.forEach((exchange) => assert.deepEqual(assertTrace(exchange.trace), []));
});

test('Mock observability has valid product labels and never exposes an object as text', async () => {
  const run = { ...mockChapter('c1'), id: 'product-labels', createdAt: '2026-12-07T10:00:00.000Z' };
  const record = await runRecord(run, run.createdAt, '2026-12-07T10:00:01.000Z');
  const products = record.rows.map((row) => row.product);
  assert.ok(products.every((product) => typeof product === 'string' && product && product !== '[object Object]'), JSON.stringify(products));
  assert.ok(products.includes('privilege-gateway'));
  assert.ok(!record.rows.some((row) => row.layer !== 'agent' && row.product === 'lab-agent'), 'only the lab agent lane uses the lab-agent label');
});

test('an unreadable Real response is informational, never an allowed decision', async () => {
  const env = { MA_LLM_URL: 'https://guard.invalid', MA_LLM_MODEL: 'example', MA_LLM_KEY: 'stub-key', MA_LLM_KEY_GUARDED: 'stub-key', PRIV_LOG_CONSOLE_URL: 'https://console.invalid', PRIV_LOG_CONSOLE_TENANT: 'stub-tenant', PRIV_EXPLORER_API_KEY: 'stub-api-key', PRIV_EXPLORER_API_SECRET: 'stub-api-secret' };
  const result = await realChapter('c6', '', { ai_guard: 'on' }, { env, fetchImpl: async () => ({ ok: false, status: 500, headers: new Headers(), text: async () => JSON.stringify({ error: { message: 'unreadable upstream' } }) }) });
  assert.equal(result.decision.outcome, 'UNREADABLE');
  assert.notEqual(result.hops[0].verdict, 'ok');
  const record = await runRecord({ ...result, id: 'unreadable', createdAt: result.startedAt });
  const responseRows = record.rows.filter((row) => row.origin === 'response');
  assert.ok(responseRows.length > 0);
  assert.ok(responseRows.every((row) => row.outcome === 'info' && row.product !== '[object Object]'));
  assert.equal(record.summary.allowed, 0);
  assert.deepEqual(assertRunObservability(record), []);
});

for (const failedMethod of ['notifications/initialized', 'tools/list', 'tools/call']) test(`a C1 ${failedMethod} transport failure retains the complete attempted request and earlier refused exchange`, async () => {
  const env = { PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'stub-key', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'unused-stub', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'unused-stub' };
  const error = await realChapter('c1', '', { door: 'full' }, { env, fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.method === failedMethod) throw Object.assign(new Error('stub final transport failure'), { code: 'ECONNRESET' });
    const response = body.method === 'notifications/initialized' ? null : body.method === 'tools/list'
      ? { result: { tools: [{ name: 'book-trip', arguments: { accessKey: 'credential-field' } }] } }
      : { result: { protocolVersion: '2025-06-18' } };
    return { ok: true, status: response ? 200 : 204, headers: new Headers(), text: async () => response ? JSON.stringify({ jsonrpc: '2.0', id: body.id, ...response }) : '' };
  } }).then(() => assert.fail('expected the transport failure'), (caught) => caught);
  assert.ok(error.partial?.hops.every((hop) => hop.response?.status != null));
  assert.ok(error.erroredHop.request?.url.endsWith('/lab-aicontrol-full/mcp'));
  assert.equal(error.erroredHop.request?.body?.method, failedMethod);
  assert.ok(!JSON.stringify(error).includes('stub-key'));
  assert.ok(!JSON.stringify(error).includes('credential-field'));
  const failed = { ...error.erroredHop, verdict: 'info', at: new Date().toISOString(), response: { status: null, headers: {}, body: { error: error.code } }, narrative: error.message, fact: 'The attempted upstream exchange failed; no HTTP response was captured.' };
  const run = { ...error.partial, hops: [...error.partial.hops, failed], id: `partial-${failedMethod}`, createdAt: failed.at, endedAt: failed.at };
  const trace = gatewayTrace(run);
  assert.equal(trace.length, error.partial.hops.filter((hop) => hop.kind !== 'upstream-failure').length + 1);
  trace.forEach((exchange) => {
    assert.deepEqual(assertTrace(exchange.trace), []);
    assert.ok(exchange.trace.request.url.endsWith('/lab-aicontrol-full/mcp'));
  });
  assert.equal(trace.at(-1).trace.response, null);
  assert.equal(trace.at(-1).trace.request.body.method, failedMethod);
  const record = await runRecord(run);
  assert.ok(record.rows.some((row) => row.outcome === 'info' && row.message === failed.title && /response null/.test(row.detail)), 'the failed attempt remains visible beside an earlier allowed response');
  assert.ok(record.rows.some((row) => row.outcome === 'allowed'), 'the earlier successful exchange is preserved');
  assert.ok(!record.reasons.gateway?.includes('Attempted exchange failed'), 'a recorded failed attempt is not a not-logged explanation');
  assert.deepEqual(assertRunObservability(record), []);
});

test('a later C1 transport failure retains the earlier refused gateway exchange as incomplete evidence', async () => {
  const env = { PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'one', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'two', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'three' };
  const error = await realChapter('c1', '', { door: 'all' }, { env, fetchImpl: async (_url, options) => {
    const door = _url.split('/').at(-2); const body = JSON.parse(options.body);
    if (door === 'lab-aicontrol-blocked' && body.method === 'tools/list') throw Object.assign(new Error('stub transport failed'), { code: 'ECONNRESET' });
    const refusal = door === 'lab-aicontrol-limited' && body.method === 'tools/list' ? { error: { code: 'unauthorized', message: 'stub refusal' } } : { result: { protocolVersion: '2025-06-18' } };
    return { ok: !refusal.error, status: refusal.error ? 403 : 200, statusText: '', headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, ...refusal }) };
  } }).then(() => assert.fail('expected the later transport failure'), (caught) => caught);
  assert.ok(error.partial?.hops.some((hop) => hop.title.includes('limited') && hop.verdict === 'deny'));
  assert.equal(error.erroredHop.n, 7);
});

test('credential-shaped upstream fields are redacted by name in every evidence view', () => {
  const scrubbed = scrubEvidence({ accessKey: 'hostile-one', 'X-Agent-Access-Key': 'hostile-two', clientSecretValue: 'hostile-three', 'x-private-key': 'hostile-four', client_assertion: 'hostile-five', nested: [{ api_key_suffix: 'hostile-six', Virtual_Key_Value: 'hostile-seven' }], access_token: 'hostile-eight', harmless: 'keep-token-example' });
  assert.ok(!JSON.stringify(scrubbed).includes('hostile-'));
  assert.equal(scrubbed.harmless, 'keep-token-example');
  assert.ok(!JSON.stringify(scrubbed).includes('hostile-'));
  const result = { ...mockChapter('c1', { door: 'full' }), id: 'all-exchanges' };
  assert.equal(gatewayTrace(result).length, 2);
});
