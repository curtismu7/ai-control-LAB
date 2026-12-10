import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFINITIONS } from '../server/src/chapters/definitions.js';
import { realChapter } from '../server/src/chapters/real.js';

// App's guide is a plain, side-effect-free literal. Parse its four string entries
// without executing JSX, then compare those strings with observed adapter traffic.
const app = readFileSync(new URL('../web/src/App.jsx', import.meta.url), 'utf8');
const literal = app.match(/  apis: \[(?<source>[\s\S]*?)\n  \],/)?.groups.source;
assert.ok(literal, 'CONSOLE_INTRO.apis remains a directly inspectable string literal');
const entries = Function(`"use strict"; return [${literal}];`)();
const response = (body, status = 200, headers = {}) => new Response([204, 205, 304].includes(status) ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers: [204, 205, 304].includes(status) ? headers : { 'content-type': 'application/json', ...headers } });
function recorder(handler) {
  const calls = [];
  return { calls, fetchImpl: async (url, init = {}) => {
    const target = new URL(url);
    const request = { url, host: target.hostname, path: target.pathname, method: init.method || 'GET', headers: init.headers || {}, body: typeof init.body === 'string' ? init.body : null };
    calls.push(request);
    return handler(request);
  } };
}
const env = {
  PGC_GW_URL: 'https://gateway.example',
  PGC_GW_KEY_LAB_AICONTROL_FULL: 'agent-key-from-stub',
  PGC_GW_KEY_LAB_AICONTROL_LIMITED: 'unused',
  PGC_GW_KEY_LAB_AICONTROL_BLOCKED: 'unused',
  WI_REAL_GATEWAY_URL: 'https://gateway.example',
  WI_REAL_PF_URL: 'https://pf.example',
  WI_REAL_CLIENT_ID: 'client-id-from-stub',
  WI_REAL_CLIENT_SECRET: 'client-secret-from-stub',
  WI_REAL_AGENT_APP: 'lab-pftoken-full',
  HMLAB_REAL_URL: 'https://gateway.example/opensearch-hitl2/mcp', HMLAB_REAL_AGENT_KEY: 'agent-key-from-stub',
};
const mcp = (req) => {
  const body = JSON.parse(req.body);
  if (body.method === 'initialize') return response({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '1.0.0' } } }, 200, { 'mcp-session-id': 'mcp-session-from-stub' });
  if (body.method === 'notifications/initialized') return response(null, 204);
  if (body.method === 'tools/list') return response({ jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'book-trip', inputSchema: { type: 'object', properties: {} } }] } });
  if (body.method === 'tools/call' && body.params.name === 'book-trip') return response({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'booked' }] } });
  if (req.headers['x-procyon-approval-id']) return response({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: 'indexed' }] } });
  return response({ jsonrpc: '2.0', id: body.id, error: { code: -32600, message: 'Human approval required.', data: { status: 'pending_approval', instruction_id: 'approval-from-stub', expires_at: '2026-12-10T12:00:00Z' } } }, 403);
};

const c1Recorder = recorder(mcp);
await realChapter('c1', DEFINITIONS.find((chapter) => chapter.id === 'c1').prompt.text, { door: 'full' }, { env, fetchImpl: c1Recorder.fetchImpl });
const c4Recorder = recorder((req) => req.path === '/as/token.oauth2' ? response({ access_token: 'jwt-from-stub' }) : mcp(req));
await realChapter('c4', DEFINITIONS.find((chapter) => chapter.id === 'c4').prompt.text, {}, { env, fetchImpl: c4Recorder.fetchImpl });
const heldRecorder = recorder(mcp);
await realChapter('c14', DEFINITIONS.find((chapter) => chapter.id === 'c14').prompt.text, {}, { env, fetchImpl: heldRecorder.fetchImpl });
const held = heldRecorder.calls.at(-1);
const retryRecorder = recorder(mcp);
await realChapter('c14', DEFINITIONS.find((chapter) => chapter.id === 'c14').prompt.text, { approvalId: 'approval-from-stub' }, { env, fetchImpl: retryRecorder.fetchImpl });
const retried = retryRecorder.calls.at(-1);

const form = (body) => new URLSearchParams(body).toString().replaceAll('%3C', '<').replaceAll('%3E', '>');
const jsonRpc = (request, { omit = [], authLabel = '<agent key>' } = {}) => {
  const { body } = request;
  const headers = new Headers(request.headers);
  const payload = JSON.parse(body);
  for (const key of omit) delete payload[key];
  const auth = headers.get('authorization') ? `Authorization: Bearer ${authLabel}\n` : '';
  const session = headers.get('mcp-session-id') ? `Mcp-Session-Id: <session id>\nMcp-Protocol-Version: ${headers.get('mcp-protocol-version')}\n` : '';
  return `POST https://gateway.example${request.path}\n${auth}${session}Content-Type: application/json\n${JSON.stringify(payload)}`;
};
const c1 = c1Recorder.calls;
const tokenRequest = c4Recorder.calls[0];
const tokenTarget = new URL(tokenRequest.url);
assert.equal(tokenRequest.headers.authorization, `Basic ${Buffer.from('client-id-from-stub:client-secret-from-stub').toString('base64')}`);
const tokenHost = tokenTarget.host === 'pf.example' ? tokenTarget.host : assert.fail(`Unexpected token host: ${tokenTarget.host}`);
const tokenPath = tokenTarget.pathname;
const basic = tokenRequest.headers.authorization.replace(/^Basic (.+)$/, (_match, credential) => {
  assert.equal(Buffer.from(credential, 'base64').toString(), 'client-id-from-stub:client-secret-from-stub');
  return 'Authorization: Basic <base64(client id:client secret)>';
});

test('the four guide examples exactly match the Real adapters and protect secrets', () => {
  assert.deepEqual(entries, [
    { term: 'C1 — MCP JSON-RPC',
      description: 'Authenticate with the agent key; initialize, notify, and discover tools before calling the discovered write tool.',
      example: `${jsonRpc(c1[0])}\n${jsonRpc(c1[1])}\n${jsonRpc(c1[2])}\n${jsonRpc(c1[3])}` },
    { term: 'C4 — workload identity token and MCP discovery',
      description: 'Authenticate with Basic <client id>:<client secret>; the audience parameter defaults to audience and can be configured, or omitted with WI_REAL_AUDIENCE_PARAM=none. Discover the mapped door with the returned JWT.',
      example: `POST https://${tokenHost}${tokenPath}\n${basic}\nContent-Type: application/x-www-form-urlencoded\n${form(tokenRequest.body)}\n${jsonRpc(c4Recorder.calls[1], { authLabel: '<workload JWT>' })}` },
    { term: 'C14 — held MCP tool call',
      description: 'The exact SearchIndexTool call returns a pending_approval error and an instruction_id; the tool stays held while a person decides separately.',
      example: `${jsonRpc(held, { omit: ['id'] })} → HTTP 403 { error: { code: -32600, data: { status: "pending_approval", instruction_id: "<approval id>" } } }` },
    { term: 'C14 — explicit single-use retry',
      description: 'Retry the same tools/call with the person’s approval id in the header; consume that approval once, never replay it.',
      example: jsonRpc(retried, { omit: ['id'] }).replace('Content-Type: application/json', 'x-procyon-approval-id: <approval id>\nContent-Type: application/json') },
  ]);
  const guide = entries.map((entry) => Object.values(entry).join('\n')).join('\n');
  assert.doesNotMatch(guide, /(?:gateway|pf)\.(?:com|net|io)|ping(?:one|identity)\.(?:com|net)|agents\.a2a\./);
  assert.doesNotMatch(guide, /(?:from-stub|cedar-client|wi-client|client-secret)/);
});

test('C1 and C14 document observed tool arguments and their actual approval header', () => {
  assert.deepEqual(JSON.parse(c1.at(-1).body), { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'book-trip', arguments: {} } });
  assert.deepEqual(JSON.parse(held.body).params, { name: 'SearchIndexTool', arguments: { index: 'itineraries', id: 'ZRH-204' } });
  assert.equal(retried.headers.authorization, 'Bearer agent-key-from-stub');
  assert.equal(retried.headers['x-procyon-approval-id'], 'approval-from-stub');
});
