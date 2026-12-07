import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C8 same Model Armor finding enforces or only monitors without confusion', () => {
  const run = mockChapter('c8');
  assert.equal(run.hops.find((h) => h.kind === 'armor-enforce').response.body.status, 471);
  assert.equal(run.hops.find((h) => h.kind === 'monitor-log').response.body.blocked, false);
});
