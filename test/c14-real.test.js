import test from 'node:test';
import assert from 'node:assert/strict';
import { realChapter } from '../server/src/chapters/index.js';
import { createApp } from '../server/src/app.js';
import { CHAPTER_PROMPTS } from '../server/src/chapters/prompts.js';

const env = { HMLAB_REAL_URL: 'https://gateway.control.test/opensearch-hitl2/mcp', HMLAB_REAL_AGENT_KEY: 'lab-opensearch-hitl-key' };
function recorder(handler) {
  const calls = [];
  return { calls, fetchImpl: async (url, init = {}) => {
    const request = { url, method: init.method, headers: init.headers || {}, body: JSON.parse(init.body) };
    calls.push(request); return handler(request, calls.length);
  } };
}
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const init = (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'opensearch-hitl2-stub', version: '1.0.0' } } }, 200, { 'mcp-session-id': 'private-session' });
const held = (body) => json({ jsonrpc: '2.0', id: body.id, error: { code: -32600, message: 'A human must approve this action.', data: { status: 'pending_approval', instruction_id: 'ins_real_held', expires_at: '2026-12-07T14:10:00.000Z', reason: 'Human approval is needed for this indexed operation.', policy_ids: ['lab-opensearch-hitl-hold:1'] } } }, 403);
const served = (body) => json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'Indexed ZRH-204; synthetic stub answer.' }] } });

test('Real C14 accepts an initialize reply whose serverInfo.version is an empty string (the live opensearch-hitl2 server sends one)', async () => {
  const initEmptyVersion = (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'opensearch-mcp-server', version: '' } } }, 200, { 'mcp-session-id': 'private-session' });
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? initEmptyVersion(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : held(req.body));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.deepEqual(calls.map((call) => call.body.method), ['initialize', 'notifications/initialized', 'tools/call']);
  assert.equal(run.decision.outcome, 'HOLD');
});

test('Real C14 uses the existing OpenSearch door/tool/key and turns an observed pending_approval into a truthful hold', async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : held(req.body));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.deepEqual(calls.map((call) => call.body.method), ['initialize', 'notifications/initialized', 'tools/call']);
  assert.equal(calls[0].url, env.HMLAB_REAL_URL);
  assert.equal(calls[2].body.params.name, 'SearchIndexTool');
  assert.match(calls[2].headers.authorization, /lab-opensearch-hitl-key/);
  assert.equal(calls[2].headers['x-procyon-approval-id'], undefined);
  assert.equal(run.decision.outcome, 'HOLD'); assert.equal(run.source, 'real');
  assert.equal(run.hold.id, 'ins_real_held'); assert.equal(run.hold.status, 'pending');
  assert.equal(run.hold.action, 'SearchIndexTool on opensearch-hitl2 for itinerary ZRH-204');
  assert.equal(run.hold.expiresAt, '2026-12-07T14:10:00.000Z');
  assert.equal(run.hold.policyIds[0], 'lab-opensearch-hitl-hold:1');
  assert.match(run.hold.reason, /Human approval/);
  assert.equal(run.hops.at(-1).verdict, 'held');
  assert.equal(run.hops.at(-1).response.status, 403);
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
  const slack = run.hops.find((hop) => hop.kind === 'slack-approval');
  assert.equal(slack.source, 'real'); assert.equal(slack.response.status, null);
  assert.match(slack.title, /UNVERIFIED \(retest outcome C\)/);
  assert.equal(slack.response.body.delivery, 'UNVERIFIED (retest outcome C)');
  assert.equal(slack.response.body.outboundSentByLab, false);
  assert.match(slack.narrative, /stored.*reference|reference.*stored/i);
  assert.doesNotMatch(JSON.stringify(run), /lab-opensearch-hitl-key|private-session/);
});

test('Real C14 only presents the approval id on its explicit retry and does not send Slack', async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : served(req.body));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, { approvalId: 'ins_real_held' }, { env, fetchImpl });
  assert.equal(calls.length, 3); // no fourth request to Slack or any tenant management API
  assert.equal(calls[2].headers['x-procyon-approval-id'], 'ins_real_held');
  assert.equal(calls[2].headers['X-Procyon-Approval-Id'], undefined);
  assert.equal(run.decision.outcome, 'PERMIT'); assert.equal(run.hold.status, 'consumed');
  assert.equal(run.hops.at(-1).kind, 'tool-dispatched'); assert.equal(run.hops.at(-1).response.status, 200);
  assert.equal(run.hops.some((hop) => hop.kind === 'slack-approval'), false, 'a retry does not observe another Slack approval record');
  assert.doesNotMatch(run.text, /Slack.*delivered/i);
});

test('Real C14 200 pending text is labelled inferred and still never self-approves', async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, result: { isError: true, content: [{ type: 'text', text: 'pending_approval: ins_from_text' }] } }));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(calls.length, 3); assert.equal(run.decision.outcome, 'HOLD');
  assert.equal(run.hold.basis, 'inferred'); assert.equal(run.hold.id, 'ins_from_text');
  assert.equal(run.hold.expiresAt, null); assert.match(run.text, /no expiry|does not provide an expiry/i);
});

test('Real C14 does not truncate an overlong text-derived approval id into a retryable hold', async () => {
  const oversized = `ins_${'a'.repeat(70)}`;
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, result: { isError: true, content: [{ type: 'text', text: `pending_approval: ${oversized}` }] } }));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hold.status, 'unreadable');
  assert.equal(run.hold.id, null);
  assert.equal(run.hold.retryable, false);
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-held'), false);
  assert.equal(calls.length, 3);
});

for (const [name, candidate, valid] of [
  ['colon', 'ins_held:1', true],
  ['dot', 'ins_held.1', true],
  ['colon-suffixed overlong', `ins_held:${'a'.repeat(70)}`, false],
  ['dot-suffixed overlong', `ins_held.${'a'.repeat(70)}`, false],
]) test(`Real C14 validates the complete ${name} text-derived approval id`, async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, result: { isError: true, content: [{ type: 'text', text: `pending_approval: ${candidate}` }] } }));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, valid ? 'HOLD' : 'UNREADABLE');
  assert.equal(run.hold.status, valid ? 'pending' : 'unreadable');
  assert.equal(run.hold.id, valid ? candidate : null);
  assert.equal(run.hold.retryable, valid);
  assert.equal(run.hops.at(-1).kind, valid ? 'tool-held' : 'tool-result');
  assert.equal(calls.length, 3);
});

test('Real C14 keeps a structured pending hold with no approval id observable and non-retryable', async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, error: { code: -32600, message: 'External approval required.', data: { status: 'pending_approval', expires_at: '2099-12-07T14:10:00.000Z', reason: 'Use the separately recorded human approval channel.', policy_ids: ['lab-opensearch-hitl-hold:1'] } } }, 403));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, 'HOLD');
  assert.equal(run.hold.status, 'pending');
  assert.equal(run.hold.id, null);
  assert.equal(run.hold.retryable, false);
  assert.equal(run.hold.basis, 'observed');
  assert.equal(run.hold.expiresAt, '2099-12-07T14:10:00.000Z');
  assert.equal(run.hold.reason, 'Use the separately recorded human approval channel.');
  assert.deepEqual(run.hold.policyIds, ['lab-opensearch-hitl-hold:1']);
  assert.equal(run.hops.at(-1).kind, 'tool-held');
  assert.equal(run.hops.at(-1).verdict, 'held');
  assert.equal(calls.length, 3);
});

test('Real C14 keeps an inferred text hold with no approval id observable and non-retryable', async () => {
  const { fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, result: { isError: true, content: [{ type: 'text', text: 'pending_approval: awaiting the recorded external approval channel' }] } }));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, 'HOLD');
  assert.equal(run.hold.status, 'pending');
  assert.equal(run.hold.id, null);
  assert.equal(run.hold.retryable, false);
  assert.equal(run.hold.basis, 'inferred');
  assert.match(run.hold.reason, /awaiting the recorded external approval channel/);
  assert.equal(run.hops.at(-1).kind, 'tool-held');
});

for (const [name, instructionId] of [['empty', ''], ['false', false], ['zero', 0]]) test(`Real C14 treats a present ${name} structured approval id as malformed, not absent`, async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, error: { code: -32600, message: 'External approval required.', data: { status: 'pending_approval', instruction_id: instructionId, expires_at: '2099-12-07T14:10:00.000Z' } } }, 403));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hold.status, 'unreadable');
  assert.equal(run.hold.id, null);
  assert.equal(run.hold.retryable, false);
  assert.equal(run.hops.at(-1).kind, 'tool-result');
  assert.equal(calls.length, 3);
});

test('Real C14 accepts an empty 202 initialized-notification acknowledgement', async () => {
  const { fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 202 }) : held(req.body));
  assert.equal((await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl })).decision.outcome, 'HOLD');
});

test('Real C14 preserves a well-formed non-hold tool execution error as UNREADABLE', async () => {
  const { fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, result: { isError: true, content: [{ type: 'text', text: 'The index is temporarily unavailable.' }] } }));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE'); assert.equal(run.hold.status, 'unreadable');
  assert.equal(run.hops.at(-1).kind, 'tool-result'); assert.equal(run.hops.at(-1).verdict, 'info');
});

for (const [name, holdReply] of [
  ['an unrelated JSON-RPC version', (body) => json({ jsonrpc: '1.0', id: body.id, error: { code: -32600, message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'ins_bad_envelope' } } }, 403)],
  ['a mismatched response id', (body) => json({ jsonrpc: '2.0', id: 99, error: { code: -32600, message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'ins_bad_id' } } }, 403)],
  ['result and error siblings', (body) => json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'Unexpected result.' }] }, error: { code: -32600, message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'ins_bad_siblings' } } }, 403)],
  ['a malformed error object', (body) => json({ jsonrpc: '2.0', id: body.id, error: { message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'ins_bad_error' } } }, 403)],
  ['an unexpected HTTP status', (body) => json({ jsonrpc: '2.0', id: body.id, error: { code: -32600, message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'ins_bad_status' } } }, 500)],
]) test(`Real C14 does not authorize retry from a structured hold with ${name}`, async () => {
  const { fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : holdReply(req.body));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE'); assert.equal(run.hold.retryable, false); assert.equal(run.hold.status, 'unreadable');
  assert.equal(run.hops.at(-1).kind, 'tool-result'); assert.equal(run.hops.at(-1).verdict, 'info');
});

test('Real C14 keeps a second pending reply held rather than treating it as permission', async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : held(req.body));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, { approvalId: 'ins_real_held' }, { env, fetchImpl });
  assert.equal(calls[2].headers['x-procyon-approval-id'], 'ins_real_held');
  assert.equal(run.decision.outcome, 'HOLD'); assert.equal(run.hold.status, 'pending');
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
});

for (const [name, initializeReply] of [
  ['a non-2.0 envelope', (body) => json({ jsonrpc: '1.0', id: body.id, result: { protocolVersion: '2025-06-18' } })],
  ['a mismatched response id', (body) => json({ jsonrpc: '2.0', id: 99, result: { protocolVersion: '2025-06-18' } })],
  ['a scalar result', (body) => json({ jsonrpc: '2.0', id: body.id, result: 'unexpected' })],
  ['an unsupported protocol version', (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05' } })],
  ['result and error siblings', (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '1' } }, error: { code: -32000, message: 'Unexpected sibling.' } })],
  ['missing tools capability', (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'stub', version: '1' } } })],
  ['missing server information', (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } } })],
]) test(`Real C14 rejects malformed initialize with ${name} before any tool call`, async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? initializeReply(req.body) : served(req.body));
  await assert.rejects(realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl }), (error) => {
    assert.equal(error.code, 'live_protocol_error');
    assert.equal(error.erroredHop.request.body.method, 'initialize');
    assert.equal(error.erroredHop.response.status, 200);
    return true;
  });
  assert.deepEqual(calls.map((call) => call.body.method), ['initialize']);
});

for (const [name, notificationReply] of [
  ['a successful HTTP JSON-RPC error', () => json({ jsonrpc: '2.0', error: { code: -32001, message: 'Initialization refused.' } })],
  ['a successful HTTP JSON result', () => json({ jsonrpc: '2.0', result: {} })],
  ['successful plain text', () => new Response('initialized', { status: 200 })],
]) test(`Real C14 rejects ${name} on the initialized notification before any tool call`, async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? notificationReply() : served(req.body));
  await assert.rejects(realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl }), (error) => error.code === 'live_protocol_error' && error.erroredHop.request.body.method === 'notifications/initialized');
  assert.deepEqual(calls.map((call) => call.body.method), ['initialize', 'notifications/initialized']);
});

for (const [name, toolReply] of [
  ['a scalar result', (body) => json({ jsonrpc: '2.0', id: body.id, result: 'unexpected' })],
  ['a mismatched response id', (body) => json({ jsonrpc: '2.0', id: 99, result: { content: [] } })],
  ['a non-2.0 envelope', (body) => json({ jsonrpc: '1.0', id: body.id, result: { content: [] } })],
  ['unrelated result data', (body) => json({ jsonrpc: '2.0', id: body.id, result: { unexpected: true } })],
  ['malformed content', (body) => json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: { not: 'text' } }] } })],
]) test(`Real C14 preserves ${name} on tools/call as UNREADABLE, never a dispatch or permit`, async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : toolReply(req.body));
  const run = await realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env, fetchImpl });
  assert.equal(calls.length, 3);
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hold.status, 'unreadable');
  assert.equal(run.hops.at(-1).kind, 'tool-result');
  assert.equal(run.hops.at(-1).verdict, 'info');
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
  assert.doesNotMatch(run.text, /returned a result without pending_approval/);
});

test('Real C14 transport failure retains the observed initialization and never dispatches or retries', async () => {
  await assert.rejects(realChapter('c14', CHAPTER_PROMPTS.c14, { approvalId: 'ins_real_held' }, { env, fetchImpl: recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : (() => { throw new Error('stub network unavailable'); })()).fetchImpl }), (error) => {
    assert.equal(error.code, 'live_unreachable');
    assert.equal(error.partial.hops[0].kind, 'agent-key-check');
    assert.equal(error.partial.hops.length, 1);
    assert.equal(error.partial.hops.some((hop) => hop.kind === 'slack-approval'), false);
    assert.equal(error.erroredHop.kind, 'upstream-failure');
    assert.equal(error.erroredHop.response, undefined); // app records response: null with an informational verdict.
    assert.equal(error.erroredHop.request.headers.authorization, undefined);
    assert.equal(error.erroredHop.request.headers['x-procyon-approval-id'], 'ins_real_held');
    return true;
  });
});

test('Real C14 refuses malformed approval ids before calling an upstream', async () => {
  let called = false;
  await assert.rejects(realChapter('c14', CHAPTER_PROMPTS.c14, { approvalId: 'bad id with spaces' }, { env, fetchImpl: async () => { called = true; throw new Error('not called'); } }), (error) => error.code === 'invalid_setting' && error.status === 400);
  assert.equal(called, false);
});

test('Real C14 missing settings name only configuration and perform no Slack or gateway calls', async () => {
  let called = false;
  await assert.rejects(realChapter('c14', CHAPTER_PROMPTS.c14, {}, { env: {}, fetchImpl: async () => { called = true; } }), (error) => error.code === 'live_not_configured' && error.missing.includes('HMLAB_REAL_AGENT_KEY') && !/lab-opensearch-hitl-key/.test(error.message));
  assert.equal(called, false);
});

// Route tests exercise workspace ownership and durable single-use consumption, not just the adapter.
async function withRealRoute({ expiresAt = '2099-12-07T14:10:00.000Z', failInitialize = false, failRetry = false, pendingRetry = false, unreadableRetry = false } = {}, verify) {
  let time = new Date('2026-12-07T14:00:00.000Z'); let toolCalls = 0;
  const gateway = recorder((req) => {
    if (req.body.method === 'initialize') { if (failInitialize) throw new Error('The initial synthetic MCP exchange failed.'); return init(req.body); }
    if (req.body.method === 'notifications/initialized') return new Response(null, { status: 204 });
    toolCalls += 1;
    if (toolCalls === 1) return json({ jsonrpc: '2.0', id: req.body.id, error: { code: -32600, message: 'External approval required.', data: { status: 'pending_approval', instruction_id: 'ins_route_held', expires_at: expiresAt, reason: 'Awaiting an external human decision.', policy_ids: ['lab-opensearch-hitl-hold:1'] } } }, 403);
    if (failRetry) throw new Error('The retry gateway is unreachable.');
    if (unreadableRetry) return json({ jsonrpc: '2.0', id: req.body.id, result: { unexpected: true } });
    return pendingRetry ? json({ jsonrpc: '2.0', id: req.body.id, error: { code: -32600, message: 'Still awaiting external approval.', data: { status: 'pending_approval', instruction_id: 'ins_route_held', expires_at: expiresAt, reason: 'Still held.' } } }, 403) : served(req.body);
  });
  const app = createApp({ env: { NODE_ENV: 'test', ...env }, fetchImpl: gateway.fetchImpl, now: () => time });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, body, workspace = 'real-hitl-owner') => {
    const response = await fetch(`${origin}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': workspace }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() };
  };
  const chapterCall = (path, body, workspace) => call(path, path === '/api/run/c14' ? { prompt: CHAPTER_PROMPTS.c14, ...body } : body, workspace);
  await call('/api/mode', { source: 'real' });
  for (const prompt of [undefined, '', CHAPTER_PROMPTS.c14.slice(0, -1)]) {
    const refused = await call('/api/run/c14', { ...(prompt === undefined ? {} : { prompt }) });
    assert.equal(refused.status, 400); assert.equal(refused.data.error, 'bad_prompt'); assert.equal(toolCalls, 0);
  }
  try { await verify({ call: chapterCall, gateway, tools: () => toolCalls, expire: () => { time = new Date('2100-01-01T00:00:00.000Z'); } }); }
  finally { await new Promise((resolve) => server.close(resolve)); }
}

test('Real C14 keeps an incomplete first run restorable inside the safe run-c14 namespace', async () => withRealRoute({ failInitialize: true }, async ({ call }) => {
  const opened = await call('/api/run/c14', {});
  assert.equal(opened.status, 200); assert.match(opened.data.runWarning, /configured upstream could not be reached/);
  assert.match(opened.data.id, /^run-c14-[A-Za-z0-9._-]+$/);
  const read = await call(`/api/run/${opened.data.id}/file`, undefined);
  assert.equal(read.status, 200); assert.equal(read.data.id, opened.data.id);
}));

test('Real C14 route binds the approval to its workspace hold, preserves that run and consumes before dispatch', async () => withRealRoute({}, async ({ call, gateway, tools }) => {
  assert.equal((await call('/api/mode', { source: 'real' })).status, 200);
  const opened = await call('/api/run/c14', {});
  assert.equal(opened.data.hold.requester, null); assert.equal(opened.data.hold.approver, null);
  assert.doesNotMatch(opened.data.text, /Jordan Lee/);
  const unknown = await call('/api/run/c14', { approvalId: 'ins_unobserved' });
  assert.equal(unknown.status, 404); assert.equal(tools(), 1);
  const other = await call('/api/run/c14', { approvalId: opened.data.hold.id }, 'real-hitl-other');
  assert.equal(other.status, 404); assert.equal(tools(), 1);
  const nested = await call('/api/run/c14', { settings: { approvalId: opened.data.hold.id } });
  assert.equal(nested.status, 400); assert.equal(nested.data.error, 'invalid_setting'); assert.equal(tools(), 1);
  const retried = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(retried.status, 200); assert.equal(retried.data.id, opened.data.id); assert.equal(tools(), 2);
  assert.equal(retried.data.hold.status, 'consumed'); assert.equal(retried.data.hold.retryable, false);
  assert.equal(retried.data.hops.length, 5); assert.deepEqual(retried.data.hops.map((hop) => hop.n), [1, 2, 3, 4, 5]);
  assert.equal(retried.data.hops.filter((hop) => hop.kind === 'slack-approval').length, 1);
  assert.equal(retried.data.hops.filter((hop) => hop.kind === 'agent-key-check').length, 2);
  assert.equal(retried.data.hops.filter((hop) => hop.kind === 'tool-dispatched').length, 1);
  assert.equal(gateway.calls.at(-1).headers['x-procyon-approval-id'], opened.data.hold.id);
  const again = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_consumed'); assert.equal(tools(), 2);
  const read = await call(`/api/run/${opened.data.id}/file`, undefined);
  assert.equal(read.data.id, opened.data.id); assert.equal(read.data.hops.length, 5);
}));

test('Real C14 route never consumes a hold with a malformed approval id', async () => {
  const { calls, fetchImpl } = recorder((req) => req.body.method === 'initialize' ? init(req.body) : req.body.method === 'notifications/initialized' ? new Response(null, { status: 204 }) : json({ jsonrpc: '2.0', id: req.body.id, error: { code: -32600, message: 'External approval required.', data: { status: 'pending_approval', instruction_id: 'bad id with spaces', expires_at: '2099-12-07T14:10:00.000Z' } } }, 403));
  const app = createApp({ env: { NODE_ENV: 'test', ...env }, fetchImpl, now: () => new Date('2026-12-07T14:00:00.000Z') });
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (body) => { const response = await fetch(`${origin}/api/run/c14`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': 'real-malformed-hold' }, body: JSON.stringify({ prompt: CHAPTER_PROMPTS.c14, ...body }) }); return { status: response.status, data: await response.json() }; };
  try {
    await fetch(`${origin}/api/mode`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': 'real-malformed-hold' }, body: JSON.stringify({ source: 'real' }) });
    const opened = await call({});
    assert.equal(opened.data.decision.outcome, 'UNREADABLE');
    assert.equal(opened.data.hold.retryable, false);
    const id = opened.data.hold.id;
    const retried = await call({ approvalId: id });
    assert.notEqual(retried.status, 200, 'a malformed id must not reach the consumption path');
    const preserved = await fetch(`${origin}/api/run/${opened.data.id}/file`, { headers: { 'X-Workspace-Id': 'real-malformed-hold' } }).then((response) => response.json());
    assert.equal(preserved.hold.status, opened.data.hold.status);
    assert.equal(preserved.hold.retryable, false);
    assert.equal(preserved.hold.consumedAt, undefined);
    assert.equal(calls.length, 3, 'no MCP initialization or tool retry was made');
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('Real C14 route does not retain or retry an invalid expiry', async () => withRealRoute({ expiresAt: 'not-a-finite-date' }, async ({ call, tools }) => {
  await call('/api/mode', { source: 'real' });
  const opened = await call('/api/run/c14', {});
  assert.equal(opened.data.decision.outcome, 'UNREADABLE');
  assert.equal(opened.data.hold.retryable, false);
  assert.equal(opened.data.hold.status, 'unreadable');
  const retried = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.notEqual(retried.status, 200);
  assert.equal((await call(`/api/run/${opened.data.id}/file`, undefined)).data.hold.consumedAt, undefined);
  assert.equal(tools(), 1);
}));

test('Real C14 route refuses expired approval before any upstream call', async () => withRealRoute({ expiresAt: '2026-12-07T14:01:00.000Z' }, async ({ call, tools, expire }) => {
  await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
  expire(); const expired = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(expired.status, 409); assert.equal(expired.data.error, 'approval_expired'); assert.equal(tools(), 1);
  assert.equal((await call(`/api/run/${opened.data.id}/file`, undefined)).data.hold.status, 'expired');
}));

test('Real C14 route consumes before a failed retry, retains the original run and records response null', async () => withRealRoute({ failRetry: true }, async ({ call, tools }) => {
  await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
  const failed = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(failed.status, 200); assert.match(failed.data.runWarning, /could not be reached/);
  assert.equal(failed.data.id, opened.data.id); assert.equal(failed.data.hold.status, 'consumed');
  assert.equal(failed.data.decision.outcome, 'ERROR');
  assert.equal(failed.data.hops.length, 5); assert.deepEqual(failed.data.hops.map((hop) => hop.n), [1, 2, 3, 4, 5]);
  assert.deepEqual(failed.data.hops.map((hop) => hop.kind), ['agent-key-check', 'slack-approval', 'tool-held', 'agent-key-check', 'upstream-failure']);
  assert.equal(failed.data.hops.at(-1).response, null); assert.equal(failed.data.hops.at(-1).verdict, 'info');
  const again = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_consumed');
  assert.equal(tools(), 2, `Unexpected second refusal payload: ${JSON.stringify(again.data)}`);
  const read = await call(`/api/run/${opened.data.id}/file`, undefined);
  assert.equal(read.data.id, opened.data.id); assert.equal(read.data.hops.length, 5);
  assert.equal(read.data.runWarning, failed.data.runWarning);
  assert.deepEqual(read.data.hops.map((hop) => hop.kind), ['agent-key-check', 'slack-approval', 'tool-held', 'agent-key-check', 'upstream-failure']);
  assert.deepEqual(read.data.hops.map((hop) => hop.n), [1, 2, 3, 4, 5]);
}));

for (const failedMethod of ['initialize', 'notifications/initialized']) {
  test(`Real C14 preserves a consumed retry's failed ${failedMethod} attempt and warning`, async () => {
    let time = new Date('2026-12-07T14:00:00.000Z'); let toolCalls = 0; let sessionCalls = 0;
    const gateway = recorder((req) => {
      if (req.body.method === 'tools/call') { toolCalls += 1; return held(req.body); }
      sessionCalls += 1;
      if (sessionCalls > 2 && req.body.method === failedMethod) { const error = new Error('retry setup unavailable'); error.code = 'ECONNREFUSED'; throw error; }
      return req.body.method === 'initialize' ? init(req.body) : new Response(null, { status: 204 });
    });
    const app = createApp({ env: { NODE_ENV: 'test', ...env }, fetchImpl: gateway.fetchImpl, now: () => time });
    const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, body) => { const supplied = path === '/api/run/c14' ? { prompt: CHAPTER_PROMPTS.c14, ...body } : body; const response = await fetch(`${origin}${path}`, { method: supplied === undefined ? 'GET' : 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': 'real-setup-failure' }, ...(supplied === undefined ? {} : { body: JSON.stringify(supplied) }) }); return { status: response.status, data: await response.json() }; };
    try {
      await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
      const failed = await call('/api/run/c14', { approvalId: opened.data.hold.id });
      assert.equal(failed.status, 200); assert.match(failed.data.runWarning, /could not be reached/);
      assert.equal(failed.data.id, opened.data.id); assert.equal(failed.data.decision.outcome, 'ERROR');
      assert.equal(failed.data.hold.status, 'consumed'); assert.equal(failed.data.hold.retryable, false);
      const retryHops = failed.data.hops.slice(3); assert.equal(retryHops.at(-1).kind, 'upstream-failure'); assert.equal(retryHops.at(-1).response, null); assert.equal(retryHops.at(-1).verdict, 'info');
      assert.equal(retryHops.at(-1).request.body.method, failedMethod); assert.deepEqual(failed.data.hops.map((hop) => hop.n), failed.data.hops.map((_, index) => index + 1));
      const restored = await call(`/api/run/${opened.data.id}/file`); assert.equal(restored.data.runWarning, failed.data.runWarning); assert.deepEqual(restored.data.hops, failed.data.hops);
      const again = await call('/api/run/c14', { approvalId: opened.data.hold.id }); assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_consumed');
      assert.equal(toolCalls, 1); assert.equal(gateway.calls.length, failedMethod === 'initialize' ? 4 : 5);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
}

for (const failedMethod of ['initialize', 'notifications/initialized']) {
  test(`Real C14 preserves a protocol-refused consumed retry at ${failedMethod}, including its response`, async () => {
    let setupCalls = 0; let toolCalls = 0;
    const gateway = recorder((req) => {
      if (req.body.method === 'tools/call') { toolCalls += 1; return held(req.body); }
      setupCalls += 1;
      if (setupCalls > 2 && req.body.method === failedMethod) return json({ jsonrpc: '2.0', error: { code: -32001, message: 'Synthetic setup refusal.' } }, 403);
      return req.body.method === 'initialize' ? init(req.body) : new Response(null, { status: 204 });
    });
    const app = createApp({ env: { NODE_ENV: 'test', ...env }, fetchImpl: gateway.fetchImpl, now: () => new Date('2026-12-07T14:00:00.000Z') });
    const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const call = async (path, body) => { const supplied = path === '/api/run/c14' ? { prompt: CHAPTER_PROMPTS.c14, ...body } : body; const response = await fetch(`${origin}${path}`, { method: supplied === undefined ? 'GET' : 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': 'real-protocol-failure' }, ...(supplied === undefined ? {} : { body: JSON.stringify(supplied) }) }); return { status: response.status, data: await response.json() }; };
    try {
      await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
      const failed = await call('/api/run/c14', { approvalId: opened.data.hold.id });
      assert.equal(failed.status, 200); assert.match(failed.data.runWarning, /refused or unreadable/);
      assert.equal(failed.data.id, opened.data.id); assert.equal(failed.data.decision.outcome, 'ERROR');
      assert.equal(failed.data.hold.status, 'consumed'); assert.equal(failed.data.hold.retryable, false);
      assert.equal(failed.data.hold.expiresAt, opened.data.hold.expiresAt); assert.equal(failed.data.hold.reason, opened.data.hold.reason); assert.deepEqual(failed.data.hold.policyIds, opened.data.hold.policyIds);
      assert.equal(failed.data.hops.at(-1).request.headers['x-procyon-approval-id'], undefined);
      assert.equal(failed.data.hops.at(-1).request.body.method, failedMethod); assert.equal(failed.data.hops.at(-1).response.status, 403); assert.equal(failed.data.hops.at(-1).response.body.error.message, 'Synthetic setup refusal.');
      assert.deepEqual(failed.data.hops.slice(0, 3), opened.data.hops);
      assert.equal(toolCalls, 1); assert.equal(gateway.calls.length, failedMethod === 'initialize' ? 4 : 5);
      const restored = await call(`/api/run/${opened.data.id}/file`); assert.deepEqual(restored.data.hops, failed.data.hops); assert.equal(restored.data.runWarning, failed.data.runWarning);
      const again = await call('/api/run/c14', { approvalId: opened.data.hold.id }); assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_consumed');
      assert.equal(toolCalls, 1); assert.equal(gateway.calls.length, failedMethod === 'initialize' ? 4 : 5);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
}

for (const [failedMethod, label, reply] of [
  ['initialize', 'scalar result', (body) => json({ jsonrpc: '2.0', id: body.id, result: 'unexpected' })],
  ['initialize', 'mismatched id', (body) => json({ jsonrpc: '2.0', id: 99, result: { protocolVersion: '2025-06-18' } })],
  ['initialize', 'unsupported protocol', (body) => json({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2024-11-05' } })],
  ['notifications/initialized', 'JSON-RPC error', () => json({ jsonrpc: '2.0', error: { code: -32001, message: 'Initialization refused.' } })],
  ['notifications/initialized', 'unexpected JSON result', () => json({ jsonrpc: '2.0', result: {} })],
]) test(`Real C14 consumed retry records malformed ${failedMethod} (${label}) and does not reach SearchIndexTool`, async () => {
  let setupCalls = 0; let toolCalls = 0;
  const gateway = recorder((req) => {
    if (req.body.method === 'tools/call') { toolCalls += 1; return held(req.body); }
    setupCalls += 1;
    if (setupCalls > 2 && req.body.method === failedMethod) return reply(req.body);
    return req.body.method === 'initialize' ? init(req.body) : new Response(null, { status: 204 });
  });
  const app = createApp({ env: { NODE_ENV: 'test', ...env }, fetchImpl: gateway.fetchImpl, now: () => new Date('2026-12-07T14:00:00.000Z') });
  const server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, body) => { const supplied = path === '/api/run/c14' ? { prompt: CHAPTER_PROMPTS.c14, ...body } : body; const response = await fetch(`${origin}${path}`, { method: supplied === undefined ? 'GET' : 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': 'real-invalid-setup' }, ...(supplied === undefined ? {} : { body: JSON.stringify(supplied) }) }); return { status: response.status, data: await response.json() }; };
  try {
    await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
    const failed = await call('/api/run/c14', { approvalId: opened.data.hold.id });
    assert.equal(failed.status, 200); assert.match(failed.data.runWarning, /refused or unreadable/);
    assert.equal(failed.data.id, opened.data.id); assert.equal(failed.data.hold.status, 'consumed'); assert.equal(failed.data.hold.retryable, false);
    assert.equal(failed.data.hops.at(-1).request.headers['x-procyon-approval-id'], undefined);
    assert.equal(failed.data.hops.at(-1).request.body.method, failedMethod);
    assert.equal(failed.data.hops.at(-1).kind, 'upstream-failure'); assert.equal(failed.data.hops.at(-1).response.status, 200);
    assert.deepEqual(failed.data.hops.slice(0, 3), opened.data.hops);
    assert.equal(toolCalls, 1); assert.equal(gateway.calls.length, failedMethod === 'initialize' ? 4 : 5);
    assert.deepEqual((await call(`/api/run/${opened.data.id}/file`)).data.hops, failed.data.hops);
    assert.equal((await call('/api/run/c14', { approvalId: opened.data.hold.id })).data.error, 'approval_consumed');
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

for (const outcome of ['served', 'unreadable', 'pending']) {
  test(`Real C14 ${outcome} retry retains the original hold metadata`, async () => withRealRoute({ pendingRetry: outcome === 'pending', unreadableRetry: outcome === 'unreadable' }, async ({ call }) => {
    await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
    const retried = await call('/api/run/c14', { approvalId: opened.data.hold.id });
    assert.equal(retried.status, 200);
    for (const run of [retried.data, (await call(`/api/run/${opened.data.id}/file`)).data]) {
      assert.equal(run.hold.id, opened.data.hold.id); assert.equal(run.hold.status, 'consumed');
      assert.equal(run.hold.expiresAt, opened.data.hold.expiresAt); assert.equal(run.hold.reason, opened.data.hold.reason); assert.deepEqual(run.hold.policyIds, opened.data.hold.policyIds);
    }
  }));
}

test('Real C14 route never turns a repeated pending reply into a fresh grant', async () => withRealRoute({ pendingRetry: true }, async ({ call, tools }) => {
  await call('/api/mode', { source: 'real' }); const opened = await call('/api/run/c14', {});
  const againHeld = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(againHeld.data.id, opened.data.id); assert.equal(againHeld.data.hold.status, 'consumed');
  assert.equal(againHeld.data.decision.outcome, 'HOLD'); assert.equal(againHeld.data.hops.at(-1).verdict, 'held');
  const again = await call('/api/run/c14', { approvalId: opened.data.hold.id });
  assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_consumed'); assert.equal(tools(), 2);
}));
