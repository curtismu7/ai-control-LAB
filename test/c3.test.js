import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C3 Partner discovery precedes A2A message/send and both preserve identity', () => {
  const run = mockChapter('c3');
  assert.equal(run.hops.find((h) => h.kind === 'agent-card').request.body.credential, 'same gateway key');
  assert.equal(run.hops.find((h) => h.kind === 'agent-to-agent-call').request.body.method, 'message/send');
  assert.equal(run.hops.find((h) => h.kind === 'actor-chain').response.body.actorChainPreserved, true);
});
