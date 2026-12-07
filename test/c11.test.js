import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C11 synthetic OpenAI sidecar includes explicit bridge evidence', () => {
  const run = mockChapter('c11');
  assert.equal(run.hops.find((h) => h.kind === 'sidecar-bridge').request.body.targetFormat, 'Polaris');
  assert.equal(run.hops.find((h) => h.kind === 'model-request').request.body.messages[0].role, 'user');
});
