import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C5 exact itinerary matches; payroll remains out of intent and uncalled', () => {
  const run = mockChapter('c5');
  assert.equal(run.hops.find((h) => h.kind === 'intent-check').response.body.intentMatched, true);
  assert.match(run.hops.find((h) => h.kind === 'intent-refusal').narrative, /not called/);
});
