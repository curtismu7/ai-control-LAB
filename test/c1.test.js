import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C1 full serves, limited lists seven and refuses write, blocked refuses discovery', () => {
  const full = mockChapter('c1', { door: 'full' });
  assert.equal(full.decision.outcome, 'PERMIT');
  assert.equal(full.hops.filter((h) => h.verdict === 'deny').length, 0);
  const limited = mockChapter('c1', { door: 'limited' });
  assert.equal(limited.hops.find((h) => h.kind === 'tool-read').response.body.tools.length, 7);
  assert.equal(limited.hops.find((h) => h.kind === 'tool-read').response.body.tools.includes('book-trip'), false);
  assert.equal(limited.hops.some((h) => h.verdict === 'deny'), true);
  const blocked = mockChapter('c1', { door: 'blocked' });
  assert.equal(blocked.hops.find((h) => h.kind === 'policy-refusal').verdict, 'deny');
  assert.equal(blocked.hops.some((h) => h.kind === 'tool-dispatched'), false);
});
