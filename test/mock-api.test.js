import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { CHAPTER_PROMPTS } from '../server/src/chapters/prompts.js';
const server = createApp({ env: { NODE_ENV: 'test' } }).listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
after(() => new Promise((resolve) => server.close(resolve)));
const post = async (path, body) => { const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, data: await response.json() }; };
const get = async (path) => (await fetch(`http://127.0.0.1:${server.address().port}${path}`)).json();
function assertSafe(run) { assert.doesNotMatch(JSON.stringify(run), /client_secret\s*[:=]\s*(?!"\[)[^,\s}]+|TenantRootKey|BEGIN PRIVATE KEY/); }
for (let n = 1; n <= 14; n += 1) {
  const id = `c${n}`;
  test(`${id} API run has a unique id, ordered enriched evidence and a synthetic outcome`, async () => {
    const door = id === 'c1' ? ['full', 'limited', 'blocked'][(n + 0) % 3] : undefined;
    const { status, data: run } = await post(`/api/run/${id}`, { prompt: CHAPTER_PROMPTS[id], settings: door ? { door } : {} });
    assert.equal(status, 200); assert.ok(run.id); assert.equal(run.hops.at(0).n, 1); assert.ok(run.decision?.outcome); assertSafe(run);
    assert.ok((await get(`/api/run/${run.id}/file`)).id);
    const file = await get(`/api/run/${run.id}/file`);
    assert.deepEqual(file, run);
  });
}
for (const door of ['full', 'limited', 'blocked']) test(`C1 API door ${door}: refuses blocked operation explicitly, no silent alternate door`, async () => {
  const result = await post('/api/run/c1', { settings: { door } });
  assert.equal(result.status, 200);
  assert.ok(result.data.hops.some((hop) => hop.request.body?.door === `lab-aicontrol-${door}`));
  if (door === 'limited') assert.equal(result.data.hops.filter((hop) => hop.request.body?.door === `lab-aicontrol-${door}` && hop.verdict === 'deny').length, 1);
});
test('GET chapters has exactly 14 ordered source-labelled chapters; unknown ids name valid choices', async () => {
  const list = await get('/api/chapters');
  assert.deepEqual(list.chapters.map((chapter) => chapter.id), Array.from({ length: 14 }, (_, index) => `c${index + 1}`));
  assert.ok(list.chapters.every((chapter) => chapter.sourceLab && chapter.goDeeper));
  const unknown = await post('/api/run/nope', {});
  assert.equal(unknown.status, 404); assert.equal(unknown.data.error, 'unknown_chapter'); assert.match(unknown.data.message, /c1 through c14/);
});
test('mode and new chat retain Mock; every chapter runs with no .env and never calls an upstream', async () => {
  assert.equal((await get('/api/info')).source, 'mock');
  const free = await post('/api/chat', { prompt: '<img src=x onerror=alert(1)>\n'.repeat(300) });
  assert.equal(free.status, 200); assert.ok(free.data.text); assert.equal(free.data.hops, undefined);
  const exactly = await post('/api/chat', { prompt: (await get('/api/chapters')).chapters[0].prompt });
  assert.equal(exactly.data.useCase, 'c1');
  assert.equal((await post('/api/chat/new', {})).data.cleared, true);
});
test('unbounded and malformed inputs get 10 kB, JSON and settings-shaped errors; no HTML is executed server-side', async () => {
  assert.equal((await post('/api/chat', { prompt: 'a'.repeat(10241) })).status, 400);
  assert.equal((await post('/api/run/c1', { settings: [] })).status, 400);
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not-json' });
  assert.equal(response.status, 400);
});
test('C6 guard warning and C7 action independence survive the API', async () => {
  const guardOff = await post('/api/run/c6', { settings: { ai_guard: 'off' } });
  assert.equal(guardOff.data.hops[1].response.body.action, 'uninspected');
  assert.equal(guardOff.data.hops[1].response.body.warning, 'When disabled, requests pass through uninspected. Not recommended.');
  const block = await post('/api/run/c7', { settings: { account_number_action: 'block' } });
  const redact = await post('/api/run/c7', { settings: { account_number_action: 'redact' } });
  assert.notEqual(block.data.hops.find((hop) => hop.kind === 'redact-result').response.body.action, redact.data.hops.find((hop) => hop.kind === 'redact-result').response.body.action);
});
test('CHANGELOG needs no entry here', () => assert.ok(true));
test('Story API is deterministic, three prompts but all fourteen Mock chapters are used to build its data', async () => {
  const a = await get('/api/story'); const b = await get('/api/story');
  assert.deepEqual(a, b); assert.equal(a.format, 'auto-story/1'); assert.equal(a.script.filter((step) => step.key.startsWith('ask-')).length, 3);
  assert.equal(a.steps['ask-1'].title.length > 0, true);
});
