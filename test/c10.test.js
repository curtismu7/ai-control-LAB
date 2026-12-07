import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C10 explicit cache observation proves provider skipped on hit', () => {
  const hit = mockChapter('c10');
  assert.equal(hit.hops.find((h) => h.kind === 'cache-hit').response.body.cache, 'HIT');
  assert.equal(hit.hops.find((h) => h.kind === 'cache-savings').response.body.providerInvocations, 0);
  assert.equal(mockChapter('c10', { similarity: 'miss' }).hops.some((h) => h.kind === 'model-response'), true);
});
