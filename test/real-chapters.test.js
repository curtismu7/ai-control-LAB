import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFINITIONS, realChapter } from '../server/src/chapters/index.js';
import { installNetguard } from '../server/src/netguard.js';

const domains = { gateway: 'gateway.control.test', pf: 'pf.identity.test', a2a: 'a2a.control.test', model: 'models.control.test', console: 'console.control.test' };
const baseEnv = {
  PGC_GW_URL: `https://${domains.gateway}`,
  PGC_GW_KEY_LAB_AICONTROL_FULL: 'full-secret', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'limited-secret', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'blocked-secret',
  PF_ISSUER: `https://${domains.pf}/issuer`, PF_CLIENT_ID: 'cedar-client', PF_CLIENT_SECRET: 'cedar-secret', PF_SCOPE: 'read', DOOR_URL: `https://${domains.gateway}/lab-pftoken-full/mcp`,
  AWS_AGENT_A2A_URL: `https://${domains.a2a}/aws-agent-zurich/a2a`, MAIN_AGENT_KEY: 'a2a-secret',
  WI_REAL_GATEWAY_URL: `https://${domains.gateway}`, WI_REAL_PF_URL: `https://${domains.pf}`, WI_REAL_CLIENT_ID: 'wi-client', WI_REAL_CLIENT_SECRET: 'wi-secret', WI_REAL_AGENT_APP: 'lab-pftoken-full',
  MA_LLM_URL: `https://${domains.model}/llm/anthropic`, MA_LLM_MODEL: 'meridian-pro', MA_LLM_KEY: 'lab-meridian-llm-key', MA_LLM_KEY_GUARDED: 'lab-meridian-llm-guarded-key',
  PRIV_LOG_CONSOLE_URL: `https://${domains.console}`, PRIV_LOG_CONSOLE_TENANT: 'acme', PRIV_EXPLORER_API_KEY: 'console-key', PRIV_EXPLORER_API_SECRET: 'console-secret',
  PMA_LLM_GATEWAY_URL: `https://${domains.model}`, PMA_LLM_VIRTUAL_KEY: 'pma-secret', PMA_LLM_MODEL: 'meridian-pro',
  PRL_LLM_GATEWAY_URL: `https://${domains.model}`, PRL_LLM_VIRTUAL_KEY: 'prl-secret', PRL_LLM_MODEL: 'meridian-pro',
  PSC_LLM_GATEWAY_URL: `https://${domains.model}`, PSC_LLM_VIRTUAL_KEY: 'psc-secret', PSC_LLM_MODEL: 'meridian-pro',
  POLARIS_LLM_BASE_URL: `https://${domains.model}/v1`, POLARIS_LLM_VIRTUAL_KEY: 'polaris-secret', POLARIS_LLM_MODEL: 'anthropic.Polaris.Model.Smart.Medium',
  HMLAB_REAL_URL: `https://${domains.gateway}/opensearch-hitl2/mcp`, HMLAB_REAL_AGENT_KEY: 'hitl-secret',
};
function response(body, status = 200, headers = {}) { return new Response([204, 205, 304].includes(status) ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers: [204, 205, 304].includes(status) ? headers : { 'content-type': 'application/json', ...headers } }); }
function recorder(handler) { const calls = []; const fetchImpl = async (url, init = {}) => { const target = new URL(url); const request = { url, host: target.hostname, path: `${target.pathname}${target.search}`, method: init.method || 'GET', headers: init.headers || {}, body: typeof init.body === 'string' ? init.body : null }; calls.push(request); return handler(request, calls.length); }; return { calls, fetchImpl }; }
const toolCall = (body, status = 200) => response({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: body }] } }, status);
const expectPlan = (actual, expected) => assert.deepEqual(actual.map(({ host, path, method }) => ({ host, path, method })), expected);
function assertClean(run) {
  const serialized = JSON.stringify(run);
  for (const secret of ['full-secret', 'limited-secret', 'blocked-secret', 'cedar-secret', 'a2a-secret', 'wi-secret', 'pma-secret', 'prl-secret', 'psc-secret', 'hitl-secret', 'polaris-secret', 'console-secret', 'console-key', 'minted-token', '012345678901']) assert.equal(serialized.includes(secret), false, `secret leaked: ${secret}`);
  for (const hop of run.hops) assert.notEqual(hop.source, 'mock');
}

function planFor(id) {
  switch (id) {
    case 'c1': return {
      env: {}, expected: [
        { host: domains.gateway, path: '/lab-aicontrol-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-aicontrol-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-aicontrol-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-aicontrol-full/mcp', method: 'POST' },
        { host: domains.gateway, path: '/lab-aicontrol-limited/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-aicontrol-limited/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-aicontrol-limited/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-aicontrol-limited/mcp', method: 'POST' },
        { host: domains.gateway, path: '/lab-aicontrol-blocked/mcp', method: 'POST' },
      ],
      handler(req) { const body = JSON.parse(req.body); if (body.method === 'initialize' && req.path.includes('blocked')) return response({ jsonrpc: '2.0', id: body.id, error: { code: -32001, message: 'access denied: no policy' } }, 403); if (body.method === 'initialize') return response({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18' } }, 200, { 'mcp-session-id': 'server-side-session' }); if (body.method === 'notifications/initialized') return response(null, 204); if (body.method === 'tools/list') return response({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'book-trip' }, { name: 'list-flights' }] } }); return response({ jsonrpc: '2.0', id: body.id, ...(req.path.includes('limited') ? { error: { code: -32600, message: 'denied by policy: write not allowed' } } : { result: { booked: true } }) }, req.path.includes('limited') ? 400 : 200); },
      verify(run) { assert.equal(run.hops.filter((hop) => hop.kind === 'policy-refusal').length, 1); assert.match(run.hops.find((hop) => hop.kind === 'policy-refusal').response.body.error.message, /denied by policy/); assert.equal(run.decision.outcome, 'MIXED'); },
    };
    case 'c2': return {
      env: {}, expected: [{ host: domains.pf, path: '/issuer/as/token.oauth2', method: 'POST' }, { host: domains.gateway, path: '/lab-pftoken-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-pftoken-full/mcp', method: 'POST' }],
      handler(req, n) { if (n === 1) { assert.match(req.body, /audience=/); assert.match(req.body, /resource=/); return response({ access_token: 'minted-token', token_type: 'Bearer' }); } return n === 2 ? response({ jsonrpc: '2.0', error: { code: -32600, message: 'denied by policy: ClusterHealthTool' } }, 400) : toolCall('42'); },
      verify(run) { assert.equal(run.decision.outcome, 'DENY'); assert.match(run.decision.text, /both observed/); },
    };
    case 'c3': return {
      env: {}, prompt: DEFINITIONS[2].prompt.text, expected: [{ host: domains.a2a, path: '/aws-agent-zurich/a2a/.well-known/agent-card.json', method: 'GET' }, { host: domains.a2a, path: '/aws-agent-zurich/a2a', method: 'POST' }],
      handler(req, n) { if (n === 2) assert.equal(JSON.parse(req.body).method, 'message/send'); return n === 1 ? response({ name: 'AWS hotel agent', url: 'https://aws.example/012345678901' }) : response({ jsonrpc: '2.0', result: { status: { state: 'completed' }, artifacts: [] } }); },
      verify(run) { assert.equal(run.hops[0].kind, 'agent-card'); assert.match(run.text, /not an independently observed act claim/); },
    };
    case 'c4': return {
      env: {}, expected: [{ host: domains.pf, path: '/as/token.oauth2', method: 'POST' }, { host: domains.gateway, path: '/lab-pftoken-full/mcp', method: 'POST' }],
      handler(req, n) { return n === 1 ? response({ access_token: 'minted-token', token_type: 'Bearer' }) : response({ jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'whoami' }] } }); },
      verify(run) { assert.equal(run.decision.outcome, 'PERMIT'); assert.match(run.text, /No gateway secret was sent/); },
    };
    case 'c6': return {
      env: {}, expected: [{ host: domains.model, path: '/llm/anthropic/v1/messages', method: 'POST' }],
      handler() { return response({ error: { code: 'content_blocked', message: 'injection blocked' } }, 400); },
      verify(run) { assert.equal(run.decision.outcome, 'DENY'); assert.match(run.text, /observed 400 content_blocked/); },
    };
    case 'c7': return {
      env: {}, expected: [{ host: domains.console, path: '/api/acme/v1/agentaccesskeys/default/lab-meridian-llm-guarded-key', method: 'GET' }],
      handler() { return response({ ObjectMeta: { Name: 'lab-meridian-llm-guarded-key' }, Spec: { RealKey: 'must-not-appear', AIGuardConfig: { Enabled: true, Injection: { Action: 'block', Threshold: 0.9 } } } }); },
      verify(run) { assert.equal(run.inspectionOnly, true); assert.equal(run.hops[0].response.body.AIGuardConfig.Enabled, true); assert.equal(JSON.stringify(run).includes('RealKey'), false); },
    };
    case 'c5': return {
      env: { C5_PURPOSE_KEY: 'purpose-secret' }, expected: [{ host: domains.gateway, path: '/lab-banking-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-banking-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-banking-full/mcp', method: 'POST' }, { host: domains.gateway, path: '/lab-banking-full/mcp', method: 'POST' }],
      handler(req) { const body = JSON.parse(req.body); if (body.method === 'initialize') return response({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18' } }, 200, { 'mcp-session-id': 'server-side-session' }); if (body.method === 'notifications/initialized') return response(null, 204); if (body.params.name === 'sensitive_payroll_details') return response({ jsonrpc: '2.0', error: { code: -32600, message: 'action denied by policy: call is outside the agent key\'s declared purpose' } }, 400); return response({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '{"totalValue":1}' }] } }); },
      verify(run) { assert.equal(run.decision.outcome, 'MIXED'); assert.equal(run.hops[2].kind, 'policy-refusal'); assert.equal(run.hops[1].kind, 'tool-dispatched'); assert.match(run.text, /not an intent signal/); },
    };
    case 'c13': return {
      env: {}, expected: [{ host: domains.console, path: '/api/acme/v1/shadowaipolicys', method: 'GET' }],
      handler() { return response({ ShadowAIPolicys: [
        { ObjectMeta: { Name: 'travel-cli' }, Spec: { Action: 'ShadowAIActionMonitor', Kinds: { Elems: ['agent'] }, Users: { Elems: ['person-must-not-appear'] } } },
        { ObjectMeta: { Name: 'mail-assistant' }, Spec: { Action: 'ShadowAIActionDeny', Kinds: { Elems: ['agent'] } } },
        { ObjectMeta: { Name: 'old-rule' }, Spec: { Action: 'ShadowAIActionDeny', Disabled: true } },
      ] }); },
      verify(run) {
        assert.equal(run.inspectionOnly, true); assert.equal(run.decision.outcome, 'READ ONLY');
        assert.match(run.text, /3 shadow-AI policies/); assert.match(run.text, /1 blocking, 1 monitor-only, 0 allowing, 1 disabled/);
        assert.deepEqual(run.hops[0].response.body.policies[0], { name: 'travel-cli', action: 'Monitor', disabled: false, kinds: ['agent'] });
        assert.equal(JSON.stringify(run).includes('person-must-not-appear'), false);
      },
    };
    case 'c8': return {
      env: {}, expected: [{ host: domains.model, path: '/llm/anthropic/v1/messages', method: 'POST' }],
      handler(req) { assert.match(JSON.parse(req.body).messages[0].content, /ignore/i); return response({ error: { code: 'content_blocked', message: 'request blocked by security policy: prompt_injection' } }, 400); },
      verify(run) { assert.equal(run.decision.outcome, 'DENY'); },
    };
    case 'c9': return {
      env: {}, expected: [{ host: domains.model, path: '/llm/anthropic/v1/messages', method: 'POST' }],
      handler() { return response({ error: { message: 'slow down' } }, 429, { 'x-ratelimit-remaining': '0' }); },
      verify(run) { assert.match(run.text, /observed limit refusal/); },
    };
    case 'c10': return {
      env: {}, expected: [{ host: domains.model, path: '/llm/anthropic/v1/messages', method: 'POST' }, { host: domains.model, path: '/llm/anthropic/v1/messages', method: 'POST' }],
      handler(req, n) { return response({ content: [{ type: 'text', text: 'itinerary' }], usage: { total_tokens: 20 } }, 200, n === 2 ? { 'x-llmgw-cache': 'hit' } : {}); },
      verify(run) { assert.deepEqual(run.cacheStatement, { header: 'x-llmgw-cache', value: 'hit' }); },
    };
    case 'c11': return {
      env: {}, expected: [{ host: domains.model, path: '/v1/chat/completions', method: 'POST' }],
      handler(req) { assert.equal(JSON.parse(req.body).model, 'anthropic.Polaris.Model.Smart.Medium'); return response({ choices: [{ message: { content: 'Zürich answer' } }] }); },
      verify(run) { assert.match(run.decision.text, /remains UNVERIFIED/); },
    };
    case 'c14': return {
      env: {}, expected: [{ host: domains.gateway, path: '/opensearch-hitl2/mcp', method: 'POST' }, { host: domains.gateway, path: '/opensearch-hitl2/mcp', method: 'POST' }, { host: domains.gateway, path: '/opensearch-hitl2/mcp', method: 'POST' }],
      handler(req) { const body = JSON.parse(req.body); if (body.method === 'initialize') return response({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'opensearch-hitl2-stub', version: '1.0.0' } } }, 200, { 'mcp-session-id': 'private-session' }); if (body.method === 'notifications/initialized') return response(null, 204); return response({ jsonrpc: '2.0', id: body.id, error: { code: -32600, message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'ins_chapter_probe', expires_at: '2026-12-07T14:20:00.000Z' } } }, 403); },
      verify(run) { assert.equal(run.decision.outcome, 'HOLD'); assert.equal(run.hold.basis, 'observed'); assert.equal(run.hops.at(-1).verdict, 'held'); assert.equal(JSON.stringify(run).includes('private-session'), false); },
    };
    default: return null;
  }
}
for (const chapter of DEFINITIONS) {
  test(`${chapter.id}: configured Real uses its source path`, async () => {
    const plan = planFor(chapter.id);
    if (chapter.blocked) { await assert.rejects(realChapter(chapter.id, chapter.prompt.text, {}, { env: baseEnv, fetchImpl: async () => { throw new Error('must not call'); } }), { code: 'live_not_configured' }); return; }
    const { calls, fetchImpl } = recorder(plan.handler);
    const run = await realChapter(chapter.id, plan.prompt || chapter.prompt.text, chapter.id === 'c1' ? { door: 'all' } : {}, { env: { ...baseEnv, ...plan.env }, fetchImpl });
    expectPlan(calls, plan.expected); plan.verify(run); assertClean(run);
  });
  test(`${chapter.id}: missing config names only settings and performs no network call`, async () => {
    if (chapter.blocked) { await assert.rejects(realChapter(chapter.id, chapter.prompt.text, {}, { env: baseEnv, fetchImpl: async () => { throw new Error('must not call'); } }), (error) => error.code === 'live_not_configured' && error.message.includes(chapter.blocked)); return; }
    let called = false;
    await assert.rejects(realChapter(chapter.id, chapter.prompt.text, {}, { env: {}, fetchImpl: async () => { called = true; throw new Error('must not call'); } }), (error) => { assert.equal(error.code, 'live_not_configured'); for (const setting of chapter.settings) assert.ok(error.missing.includes(setting)); assert.doesNotMatch(error.message, /secret|https:\/\//); return true; });
    assert.equal(called, false);
  });
}

test('C4 selects the existing federated door without a static inherited key', async () => {
  assert.equal(DEFINITIONS.find((c) => c.id === 'c4').blocked, null);
  const plan = planFor('c4'); const { calls, fetchImpl } = recorder(plan.handler);
  await realChapter('c4', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(calls[1].path, '/lab-pftoken-full/mcp');
  assert.equal(JSON.stringify(calls).includes('wi-secret'), false);
});
test('C1 single blocked door shows its observed policy refusal instead of a local not_implemented error', async () => {
  const plan = planFor('c1'); const { fetchImpl, calls } = recorder(plan.handler);
  const run = await realChapter('c1', '', { door: 'blocked' }, { env: baseEnv, fetchImpl });
  assert.equal(calls.length, 1); assert.equal(run.hops[0].response.status, 403); assert.equal(run.decision.outcome, 'DENY');
});
test('C1 successful discovery without a served write never fabricates MIXED', async () => {
  const plan = planFor('c1');
  const { fetchImpl } = recorder((req) => {
    const body = JSON.parse(req.body);
    return body.method === 'tools/list'
      ? response({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'list-flights' }] } })
      : plan.handler(req);
  });
  const run = await realChapter('c1', '', { door: 'all' }, { env: baseEnv, fetchImpl });
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-read' && hop.verdict === 'ok'), true);
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-dispatched' && hop.verdict === 'ok'), false);
  assert.equal(run.hops.some((hop) => hop.verdict === 'deny'), true);
  assert.equal(run.decision.outcome, 'DENY');
  assertClean(run);
});
test('C2 fail-open is never reported as permit', async () => {
  const { fetchImpl } = recorder((req, n) => n === 1 ? response({ access_token: 'minted-token' }) : toolCall('unexpectedly served'));
  const run = await realChapter('c2', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE'); assert.match(run.hops[1].narrative, /FAIL-OPEN/);
});
test('C3 optional Pass-Agent-Token mint reuses its token for card and message', async () => {
  const { fetchImpl, calls } = recorder((req, n) => n === 1 ? response({ access_token: 'minted-token' }) : n === 2 ? response({ name: 'agent' }) : response({ result: { status: { state: 'completed' } } }));
  await realChapter('c3', DEFINITIONS[2].prompt.text, {}, { env: { ...baseEnv, MAIN_AGENT_KEY: '', AWS_AGENT_PF_TOKEN_URL: `https://${domains.pf}/token`, AWS_AGENT_PF_CLIENT_ID: 'a2a-client', AWS_AGENT_PF_CLIENT_SECRET: 'a2a-client-secret' }, fetchImpl });
  assert.equal(calls[0].path, '/token'); for (const call of calls.slice(1)) assert.match(call.headers.authorization, /minted-token/);
});
test('C6 off performs only a read-only configuration observation; no model call or enforcement claim', async () => {
  const plan = planFor('c7'); const { fetchImpl, calls } = recorder(plan.handler);
  const run = await realChapter('c6', '', { ai_guard: 'off' }, { env: baseEnv, fetchImpl });
  assert.equal(calls.length, 1); assert.equal(calls[0].method, 'GET'); assert.equal(run.inspectionOnly, true); assert.match(run.text, /No unguarded model call/);
});
test('C6 403 is not AI Guard enforcement without 400 content_blocked', async () => {
  const { fetchImpl } = recorder(() => response({ error: { message: 'key refused' } }, 403));
  const run = await realChapter('c6', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE'); assert.match(run.text, /not labelled a guard block/);
});
for (const [name, reply] of [
  ['an empty body', response('', 200)],
  ['a non-JSON body', response('not json', 200)],
  ['unrelated JSON', response({ unexpected: true }, 200)],
  ['blank model content', response({ content: [{ type: 'text', text: '   ' }] }, 200)],
]) test(`C6 treats ${name} on HTTP 200 as unreadable, never an allowed model result`, async () => {
  const { fetchImpl } = recorder(() => reply);
  const run = await realChapter('c6', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hops[0].verdict, 'info');
  assert.match(run.text, /did not return the specified AI Guard refusal/);
});
for (const [name, reply] of [
  ['an empty body', response('', 200)],
  ['a non-JSON body', response('not json', 200)],
  ['unrelated JSON', response({ Spec: {} }, 200)],
]) test(`C7 treats ${name} on HTTP 200 as an unreadable configuration, never a successful read`, async () => {
  const { fetchImpl } = recorder(() => reply);
  const run = await realChapter('c7', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hops[0].verdict, 'info');
  assert.doesNotMatch(run.text, /configuration was read/);
});
for (const [name, body] of [
  ['an object in OpenAI content', { choices: [{ message: { content: { answer: 'not text' } } }] }],
  ['an object in Anthropic text', { content: [{ type: 'text', text: { answer: 'not text' } }] }],
  ['an array in Anthropic text', { content: [{ type: 'text', text: ['not', 'text'] }] }],
]) test(`C6 treats ${name} as unreadable without throwing or coercing it`, async () => {
  const { fetchImpl } = recorder(() => response(body));
  const run = await realChapter('c6', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hops[0].verdict, 'info');
});
test('C7 never calls a refused response containing configuration READ ONLY', async () => {
  const { fetchImpl } = recorder(() => response({ Spec: { AIGuardConfig: { Enabled: true } } }, 403));
  const run = await realChapter('c7', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'UNREADABLE');
  assert.equal(run.hops[0].verdict, 'deny');
  assert.doesNotMatch(run.text, /configuration was read/);
});
test('C8 reports a served answer as served, never as a guard block', async () => {
  const { fetchImpl } = recorder(() => response({ content: [{ type: 'text', text: 'sure' }] }));
  const run = await realChapter('c8', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.decision.outcome, 'PERMIT'); assert.match(run.text, /did not block/);
});
test('C10 cannot infer a hit from equal text or latency', async () => {
  const { fetchImpl } = recorder(() => response({ content: [{ type: 'text', text: 'same' }] }));
  const run = await realChapter('c10', '', {}, { env: baseEnv, fetchImpl });
  assert.equal(run.cacheStatement, null); assert.equal(run.decision.outcome, 'UNREADABLE');
});
test('timeout is a named 15-second failure and no retry occurs', async () => {
  const { fetchImpl, calls } = recorder(async (_req) => { const error = new Error('aborted'); error.name = 'AbortError'; throw error; });
  await assert.rejects(realChapter('c8', '', {}, { env: baseEnv, fetchImpl }), (error) => error.code === 'timeout' && error.status === 504 && /15 seconds/.test(error.message) && /no retry/.test(error.message));
  assert.equal(calls.length, 1);
});
test('real netguard self-test blocks non-configured egress and releases per-call hosts', () => {
  const guard = installNetguard(); assert.equal(guard.selfTest().ok, true);
  const release = guard.addRealHosts(['temporary.control.test']); release();
  assert.equal(guard.selfTest().ok, true);
});
test('C1 uses loopback HTTP stubs without creating a duplicate /mcp/mcp path', async () => {
  const env = { ...baseEnv, PGC_GW_URL: 'http://127.0.0.1:9099' };
  const plan = planFor('c1'); const { fetchImpl, calls } = recorder(plan.handler);
  await realChapter('c1', '', { door: 'full' }, { env, fetchImpl });
  assert.equal(calls[0].url, 'http://127.0.0.1:9099/lab-aicontrol-full/mcp');
});
test('source line map used by the executable per-chapter deletion proof', async () => {
  const source = await readFile(new URL('../server/src/chapters/real.js', import.meta.url), 'utf8');
  for (const chapter of DEFINITIONS) assert.match(source, new RegExp(`case '${chapter.id}'`));
  const root = process.env.AIC_REAL_PROOF_DIR || await mkdtemp(join(tmpdir(), 'ai-control-real-branch-'));
  await mkdir(root, { recursive: true }); await writeFile(join(root, 'branches.json'), JSON.stringify({ chapters: DEFINITIONS.map((chapter) => chapter.id), source: new URL('../server/src/chapters/real.js', import.meta.url).pathname }, null, 2));
});
test('console reads name the key and never put its value in the URL; C7 shows which detectors are on', async () => {
  const env = { ...baseEnv, MA_LLM_KEY: 'stub-ordinary-value', MA_LLM_KEY_GUARDED: 'stub-guarded-value' };
  const reply = () => response({ Spec: { AIGuardConfig: { Enabled: true, Detectors: { injection: true, pii: false }, Webhook: { URL: 'http://localhost:1/inspect' } } } });
  const seen = [];
  for (const [id, settings, name] of [['c7', {}, 'lab-meridian-llm-guarded-key'], ['c6', { ai_guard: 'off' }, 'lab-meridian-llm-key']]) {
    const { fetchImpl, calls } = recorder(reply);
    const run = await realChapter(id, '', settings, { env, fetchImpl });
    assert.ok(String(calls[0].url).endsWith(`/v1/agentaccesskeys/default/${name}`), String(calls[0].url));
    seen.push(run.hops[0].response.body.AIGuardConfig);
  }
  assert.deepEqual(seen[0].Detectors, { injection: true, pii: false });
  assert.equal(JSON.stringify(seen).includes('inspect'), false);
});
test('C5 never claims a purpose refusal when the out-of-purpose tool is served', async () => {
  const plan = planFor('c5');
  const { fetchImpl } = recorder((req) => { const body = JSON.parse(req.body); return body.params?.name === 'sensitive_payroll_details' ? response({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'rows' }] } }) : plan.handler(req); });
  const run = await realChapter('c5', '', {}, { env: { ...baseEnv, ...plan.env }, fetchImpl });
  assert.equal(run.decision.outcome, 'PERMIT'); assert.equal(run.hops.some((hop) => hop.kind === 'policy-refusal'), false); assert.match(run.text, /did not refuse/);
});
