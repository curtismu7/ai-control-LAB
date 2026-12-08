import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { DEFINITIONS } from '../server/src/chapters/definitions.js';
import { tokensOf } from '../web/src/agent-run/tokenChain.js';

const server = createApp({ env: { NODE_ENV: 'test' } }).listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
after(() => new Promise((resolve) => server.close(resolve)));
const url = `http://127.0.0.1:${server.address().port}`;
const get = async (path, workspace = 'console-preparation') => {
  const response = await fetch(`${url}${path}`, { headers: { Origin: url, 'X-Workspace-Id': workspace } });
  return { status: response.status, data: await response.json() };
};
const post = async (path, body, workspace = 'console-preparation') => {
  const response = await fetch(`${url}${path}`, { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json', 'X-Workspace-Id': workspace }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
};

const labels = ['Tool & policy', 'Identity & intent', 'Model protection', 'Agent deployment & approval'];

test('info exposes every canonical prompt once, in four named Console categories', async () => {
  const result = await get('/api/info');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.promptGroups.map((group) => group.label), labels);
  const prompts = result.data.promptGroups.flatMap((group) => group.items);
  assert.equal(prompts.length, 14);
  assert.equal(new Set(prompts.map((prompt) => prompt.id)).size, 14);
  for (const definition of DEFINITIONS) {
    const prompt = prompts.find((item) => item.id === definition.id);
    assert.equal(prompt.text, definition.prompt.text);
    assert.equal(prompt.title, definition.title);
    assert.ok(prompt.outcome, `${definition.id} needs its existing Story outcome`);
  }
});

for (let n = 1; n <= 14; n += 1) test(`C${n} evidence prepares its reported hops and trace with an explicit token list`, async () => {
  const id = `c${n}`;
  const prompt = DEFINITIONS.find((chapter) => chapter.id === id).prompt.text;
  const started = await post(`/api/run/${id}`, { prompt, settings: {} });
  assert.equal(started.status, 200, JSON.stringify(started.data));
  const result = await get(`/api/run/${started.data.id}/evidence`);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.deepEqual(result.data.hops, started.data.hops, 'only the run-reported hops reach Console data');
  assert.ok(Array.isArray(result.data.trace));
  assert.ok(Array.isArray(result.data.tokens));
  if (id === 'c4') {
    const expected = tokensOf(started.data.hops);
    assert.equal(result.data.tokens.length, expected.length);
    assert.equal(result.data.tokens.length > 0, true);
    for (const token of result.data.tokens) assert.equal(token.label, 'MOCK');
    assert.equal(result.data.tokens.some((token) => token.raw), true, 'synthetic educational raw JWTs stay visible');
  } else if (id !== 'c3') {
    assert.equal(result.data.tokens.length, 0, `${id} must not invent a token`);
  }
});

test('prepared Real hops and tokens retain safe metadata but never raw credentials, including an empty-signature JWT', async () => {
  for (const [serial, signature] of ['stub-signature', ''].entries()) {
  const raw = `${Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'stub-person', client_secret: `do-not-return-this-${signature || 'empty'}` })).toString('base64url')}.${signature}`;
  const real = createApp({ env: {
    NODE_ENV: 'test',
    HMLAB_REAL_URL: 'https://gateway.invalid/opensearch-hitl2/mcp', HMLAB_REAL_AGENT_KEY: 'agent-key-must-not-leak',
  }, fetchImpl: async (_url, init) => {
    const request = JSON.parse(init.body);
    if (request.method === 'notifications/initialized') return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result: request.method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '1' } } : { content: [{ type: 'text', text: raw }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
  } }).listen(0, '127.0.0.1');
  await new Promise((resolve) => real.once('listening', resolve));
  try {
    const origin = `http://127.0.0.1:${real.address().port}`;
    await fetch(`${origin}/api/mode`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': `real-redaction-${serial}` }, body: JSON.stringify({ source: 'real' }) });
    const response = await fetch(`${origin}/api/run/c14`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Workspace-Id': `real-redaction-${serial}` }, body: JSON.stringify({ prompt: DEFINITIONS.at(-1).prompt.text, settings: {} }) });
    const run = await response.json();
    const prepared = await (await fetch(`${origin}/api/run/${run.id}/evidence`, { headers: { Origin: origin, 'X-Workspace-Id': `real-redaction-${serial}` } })).json();
    const serialized = JSON.stringify(prepared);
    assert.equal(prepared.tokens.length, 1, 'discover the token before redacting its raw value');
    assert.equal(prepared.tokens[0].raw, null);
    assert.equal(prepared.tokens[0].label, 'REAL');
    assert.equal(prepared.tokens[0].header.alg, 'none', 'safe token metadata remains available');
    assert.equal(prepared.tokens[0].payload.sub, 'stub-person');
    assert.equal(prepared.tokens[0].payload.client_secret, '[redacted]');
    assert.ok(prepared.hops.length > 0, 'Console receives the redacted run hops');
    assert.equal(prepared.hops.at(-1).response.body.result.content[0].text, '[redacted token]', 'the actual upstream JWT is removed from Console hops');
    assert.ok(!serialized.includes(raw));
    assert.ok(!serialized.includes('agent-key-must-not-leak'));
    assert.ok(!serialized.includes(`do-not-return-this-${signature || 'empty'}`));
  } finally { await new Promise((resolve) => real.close(resolve)); }
  }
});
