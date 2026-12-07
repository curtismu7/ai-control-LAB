import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C6 guard on blocks while off is explicitly uninspected with console warning', () => {
  const on = mockChapter('c6', { ai_guard: 'on' });
  assert.equal(on.hops.find((h) => h.kind === 'guard-refusal').response.body.blocked, true);
  assert.equal(on.hops.some((h) => h.verdict === 'skip'), true);
  const off = mockChapter('c6', { ai_guard: 'off' });
  assert.equal(off.hops.find((h) => h.kind === 'guard-check').response.body.action, 'uninspected');
  assert.equal(off.hops.find((h) => h.kind === 'guard-check').response.body.warning, 'When disabled, requests pass through uninspected. Not recommended.');
});
