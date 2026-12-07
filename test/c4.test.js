import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C4 trusted external JWT succeeds without a gateway secret; wrong issuer is refused', () => {
  const good = mockChapter('c4');
  assert.equal(good.hops.find((h) => h.kind === 'agent-key-check').response.body.sharedSecret, undefined);
  assert.equal(good.hops.find((h) => h.kind === 'agent-key-check').request.body.sharedSecret, false);
  const bad = mockChapter('c4', { issuer: 'wrong' });
  assert.equal(bad.decision.outcome, 'DENY');
  assert.equal(bad.hops.some((h) => h.kind === 'tool-dispatched'), false);
});
