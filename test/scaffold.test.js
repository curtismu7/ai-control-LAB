import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/src/app.js';
import { installNetguard } from '../server/src/netguard.js';
let server;
afterEach(() => new Promise((resolve) => server ? server.close(resolve) : resolve()));
async function running() {
  const app = createApp({ env: { NODE_ENV: 'test' } });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, get: (path, init) => fetch(`${url}${path}`, init).then(async (res) => ({ status: res.status, data: await res.json() })) };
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

test('Reset and starting a new chat preserve the confirmed mode', async () => {
  const app = await running();
  const r = await app.get('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.deepEqual(r.data.diagramPositions, {});
  assert.equal(r.data.source, 'mock');
  assert.equal((await app.get('/api/chat/new', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).data.cleared, true);
});
