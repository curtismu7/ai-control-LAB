import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { createApp } from '../server/src/app.js';
import { installNetguard } from '../server/src/netguard.js';
import { realChapter } from '../server/src/chapters/real.js';
let server;
afterEach(() => new Promise((resolve) => server ? server.close(resolve) : resolve()));
async function running(options = {}) {
  const app = createApp({ env: { NODE_ENV: 'test' }, ...options });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, get: (path, init) => fetch(`${url}${path}`, { ...init, headers: { Origin: url, ...init?.headers } }).then(async (res) => ({ status: res.status, data: await res.json() })) };
}

test('health and the no-env default are Mock and offline', async () => {
  const app = await running();
  assert.equal((await app.get('/api/health')).data.schema, 'demo-health/1');
  const r = await app.get('/api/info');
  assert.equal(r.data.source, 'mock');
  assert.equal(r.data.realAvailable, false);
  assert.ok(r.data.realMissing.includes('PGC_GW_KEY_LAB_AICONTROL_FULL'));
  assert.equal(installNetguard().selfTest().ok, true);
  assert.equal(installNetguard().attempts().length, 0);
});

test('Real unlocks when at least one chapter is configured, as /api/mode already does', async () => {
  const app = createApp({ env: { PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'f', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'l', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'b' } });
  const own = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => own.once('listening', resolve));
  try {
    const { port } = own.address();
    const data = await (await fetch(`http://127.0.0.1:${port}/api/info`, { headers: { Origin: `http://127.0.0.1:${port}` } })).json();
    assert.equal(data.realAvailable, true);
    assert.ok(data.realMissing.includes('PRL_LLM_VIRTUAL_KEY'));
  } finally { own.close(); }
});

test('Host, JSON content type, same-origin writes and bounded workspaces are guarded', async () => {
  const app = await running();
  const badHost = await new Promise((resolve) => {
    const request = http.get(new URL('/api/info', app.url), { headers: { Host: 'other.invalid' } }, (res) => resolve(res.statusCode));
    request.end();
  });
  assert.equal(badHost, 421);
  assert.equal((await app.get('/api/reset', { method: 'POST' })).status, 415);
  assert.equal((await app.get('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Workspace-Id': 'bad workspace' }, body: '{}' })).status, 400);
  const ok = await app.get('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: new URL(app.url).origin }, body: JSON.stringify({ source: 'mock' }) });
  assert.equal(ok.status, 200);
  const cross = await app.get('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://other.invalid' }, body: JSON.stringify({ source: 'mock' }) });
  assert.equal(cross.status, 403);
});

test('exact mode body: unavailable Real never silently becomes Mock', async () => {
  const app = await running();
  const response = await app.get('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'real' }) });
  assert.equal(response.status, 409);
  assert.equal(response.data.error, 'real_unavailable');
  assert.ok(response.data.missing.length > 4);
  assert.equal((await app.get('/api/info')).data.source, 'mock');
  const bad = await app.get('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: 'mock', extra: true }) });
  assert.equal(bad.status, 400);
});

test('a later Real failure retains the earlier refusal as an incomplete run, not a discarded lab error', async () => {
  const env = { NODE_ENV: 'test', PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'one', PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'two', PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'three' };
  const app = await running({ env, fetchImpl: async (_url, options) => {
    const door = _url.split('/').at(-2); const body = JSON.parse(options.body);
    if (door === 'lab-aicontrol-blocked' && body.method === 'tools/list') throw Object.assign(new Error('stub failure'), { code: 'ECONNRESET' });
    const refused = door === 'lab-aicontrol-limited' && body.method === 'tools/list';
    return { ok: !refused, status: refused ? 403 : 200, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, ...(refused ? { error: { message: 'stub refusal' } } : { result: { protocolVersion: '2025-06-18' } }) }) };
  } });
  const mode = await app.get('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': 'later-failure' }, body: JSON.stringify({ source: 'real' }) });
  assert.equal(mode.status, 200);
  const run = await app.get('/api/run/c1', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': 'later-failure' }, body: JSON.stringify({ settings: { door: 'all' } }) });
  assert.equal(run.status, 200, JSON.stringify(run.data));
  assert.equal(typeof run.data.runWarning, 'string', JSON.stringify({ code: run.data.error, message: run.data.message }));
  assert.ok(run.data.hops.some((hop) => hop.title.includes('limited') && hop.verdict === 'deny'));
  const evidence = await app.get(`/api/run/${run.data.id}/evidence`, { headers: { 'x-workspace-id': 'later-failure' } });
  assert.equal(evidence.status, 200, JSON.stringify(evidence.data));
  assert.ok(evidence.data.trace.some((exchange) => exchange.status === 403));
  assert.equal(evidence.data.record.source, 'real');
  assert.equal(run.data.hops.at(-1).kind, 'upstream-failure');
  assert.equal(run.data.hops.at(-1).verdict, 'info', 'transport failure is not a policy refusal');
  assert.ok(evidence.data.record.rows.some((row) => row.origin === 'response' && row.outcome === 'info' && row.message === run.data.hops.at(-1).title && /response null/.test(row.detail)));
  assert.ok(evidence.data.record.rows.some((row) => row.outcome === 'refused'), 'the earlier policy refusal remains distinct');
});

test('C1 selected full door does not require unused door credentials', async () => {
  const env = { NODE_ENV: 'test', PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'agent-key-stub' };
  const app = await running({ env, fetchImpl: async (_url, options) => ({ ok: false, status: 403, headers: new Headers(), text: async () => JSON.stringify({ jsonrpc: '2.0', id: JSON.parse(options.body).id, error: { message: 'stub refusal' } }) }) });
  await app.get('/api/mode?door=full', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': 'one-door' }, body: JSON.stringify({ source: 'real' }) });
  const run = await app.get('/api/run/c1', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': 'one-door' }, body: JSON.stringify({ settings: { door: 'full' } }) });
  assert.equal(run.status, 200, JSON.stringify(run.data));
  assert.equal(run.data.hops[0].response.status, 403, JSON.stringify(run.data));
  assert.equal(run.data.hops[0].response.body.error.message, 'stub refusal');
});

test('C1 run and evidence redact newly issued MCP sessions and cookie headers', async () => {
  const env = { NODE_ENV: 'test', PGC_GW_URL: 'https://gateway.invalid', PGC_GW_KEY_LAB_AICONTROL_FULL: 'agent-key-stub' };
  const app = await running({ env, fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    const result = body.method === 'tools/list' ? { tools: [] } : { protocolVersion: '2025-06-18' };
    return { ok: true, status: body.method === 'notifications/initialized' ? 204 : 200, headers: new Headers({ 'mcp-session-id': 'new-mcp-session-secret', 'set-cookie': 'session=cookie-secret; HttpOnly', 'x-request-id': 'safe-request-id' }), text: async () => body.method === 'notifications/initialized' ? '' : JSON.stringify({ jsonrpc: '2.0', id: body.id, result }) };
  } });
  await app.get('/api/mode', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': 'redacted-session' }, body: JSON.stringify({ source: 'real' }) });
  const run = await app.get('/api/run/c1', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-workspace-id': 'redacted-session' }, body: JSON.stringify({ settings: { door: 'full' } }) });
  assert.equal(run.status, 200, JSON.stringify(run.data));
  const evidence = await app.get(`/api/run/${run.data.id}/evidence`, { headers: { 'x-workspace-id': 'redacted-session' } });
  const serialized = JSON.stringify({ run: run.data, evidence: evidence.data });
  for (const value of ['new-mcp-session-secret', 'cookie-secret', 'agent-key-stub']) assert.ok(!serialized.includes(value), `credential leaked: ${value}`);
  assert.ok(run.data.hops.length >= 2, JSON.stringify(run.data));
  assert.ok(evidence.data.trace.length >= 2, JSON.stringify(evidence.data));
  const initialize = evidence.data.trace[0];
  assert.equal(initialize.trace.response.headers['set-cookie'], undefined);
  assert.equal(initialize.trace.response.headers['mcp-session-id'], undefined);
  assert.ok(initialize.trace.response.status === 200 || initialize.trace.response === null);
});

test('Console uses the published scrolling kit without lab-owned dock overrides', () => {
  assert.equal(existsSync(new URL('../web/src/console-preview.css', import.meta.url)), false);
  assert.equal(existsSync(new URL('../web/src/ConsoleViews.jsx', import.meta.url)), false);
  const css = readFileSync(new URL('../web/src/agent-run/console.css', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../web/src/app.css', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /^\s*\.(?:agentcol|evcol|turn|composer)(?:[\s.{:#[])/m, 'the lab does not override pinned agent, evidence or transcript CSS');
  assert.match(css, /\.console-view \[data-flow="console"\] \.agentcol__scroll \{[^}]*overflow-y:\s*auto;/, 'the transcript owns its scrolling');
  const dock = css.match(/\.console-view \[data-flow="console"\] \.agentcol__dock \{([^}]*)\}/)?.[1];
  assert.ok(dock, 'the pinned Console styles its dock');
  const agentCss = readFileSync(new URL('../web/src/agent-run/agent-run.css', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /\.agentcol__dock\b/, 'no lab-owned dock rule may cap or clip Jump to latest (#1143)');
  const kitCss = `${css}\n${agentCss}`.replace(/\/\*[\s\S]*?\*\//g, '');
  const dockRules = [...kitCss.matchAll(/(?:^|\})\s*([^{}]*\.agentcol__dock(?:\s*|\s*:\w+(?:\([^)]*\))?))\s*\{([^}]*)\}/g)]
    .filter(([, selector]) => !selector.includes('>'));
  assert.ok(dockRules.length > 0, 'the kit dock rules are present');
  for (const [, , declaration] of dockRules) assert.doesNotMatch(declaration, /\boverflow(?:-y)?\s*:\s*(auto|scroll|hidden|clip|overlay)\b/, 'dock clipping or scrolling hides the absolutely positioned Jump to latest pill; only its approval card may scroll (#1143)');
});

test('the browser Story adapter stays browser-owned, so the Docker build needs no server source', () => {
  const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
  const adapter = readFileSync(new URL('../web/src/storySite.js', import.meta.url), 'utf8');
  const prompts = readFileSync(new URL('../server/src/chapters/prompts.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /from ['"].*server\//, 'a Web build cannot depend on server-only source files');
  assert.match(prompts, /export \{ STORY_SITE \} from ['"]\.\.\/\.\.\/\.\.\/web\/src\/storySite\.js['"];/, 'the server and browser share one safe Story copy source');
  assert.match(app, /import \{ ConsoleStoryApi, STORY_SITE \} from ['"]\.\/storySite\.js['"];/);
  assert.match(adapter, /export const STORY_SITE =/);
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.doesNotMatch(dockerfile, /^COPY server .*RUN npm run build/ms, 'server source must not be copied into the browser build');
});

test('Docker runtime includes the pinned token discovery used by the evidence adapter', () => {
  const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');
  assert.match(dockerfile, /^ENV BIND_ALL=1$/m, 'published Docker container reaches the guarded server; the host default stays loopback-only');
  assert.match(dockerfile, /^COPY web\/src\/agent-run\/tokenChain\.js \.\/web\/src\/agent-run\/tokenChain\.js$/m);
  assert.match(dockerfile, /^COPY web\/src\/storySite\.js \.\/web\/src\/storySite\.js$/m, 'the /api/story runtime imports this browser-safe module');
  assert.doesNotMatch(dockerfile, /COPY web\/src\/site\.js/);
});

test('local and hosted CI both enforce the content-pack schema', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(pkg.scripts['ci:local'], /npm run content-pack/);
  assert.match(ci, /- run: npm run content-pack/);
});

test('Reset and starting a new chat preserve the confirmed mode', async () => {
  const app = await running();
  const r = await app.get('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.deepEqual(r.data.diagramPositions, {});
  assert.equal(r.data.source, 'mock');
  assert.equal((await app.get('/api/chat/new', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).data.cleared, true);
});
