import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C12 synthetic internal call has no cross-environment inference', () => {
  const run = mockChapter('c12');
  assert.equal(run.hops.find((h) => h.kind === 'tool-dispatched').response.body.leftEnvironment, false);
  assert.equal(run.hops.find((h) => h.kind === 'gateway-inventory').request.body.operation, 'read-only-inventory');
});
