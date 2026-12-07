import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C2 Cedar forbids only the named health tool and includes its policy text', () => {
  const run = mockChapter('c2');
  assert.match(JSON.stringify(run), /ClusterHealthTool/);
  assert.match(JSON.stringify(run), /forbid|block gate/);
  assert.equal(run.hops.find((h) => h.kind === 'intent-refusal').response.body.decision, 'DENY');
  assert.equal(run.hops.find((h) => h.kind === 'tool-read').verdict, 'ok');
});
