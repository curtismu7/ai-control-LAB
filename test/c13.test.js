import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C13 discovery starts audit-only; enforcement needs an explicit opt-in', () => {
  const run = mockChapter('c13');
  assert.equal(run.hops.find((h) => h.kind === 'audit-policy').response.body.blocked, 0);
  assert.equal(run.hops.find((h) => h.kind === 'audit-opt-in').response.body.interfaceChangeRequired, true);
  assert.equal(run.hops.some((h) => h.verdict === 'deny'), false);
});
