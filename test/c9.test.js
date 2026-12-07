import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C9 disallowed model has a prompt refusal, not a timeout', () => {
  const run = mockChapter('c9', { model: 'other-model' });
  assert.equal(run.decision.outcome, 'DENY');
  assert.equal(run.hops.find((h) => h.kind === 'model-refusal').response.body.error, 'model_not_allowed');
  assert.equal(run.hops.some((h) => h.kind === 'model-response'), false);
});
