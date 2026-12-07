import test from 'node:test';
import assert from 'node:assert/strict';
import { mockChapter } from '../server/src/chapters/index.js';
test('C7 redact versus block changes only account detector outcome and safe content', () => {
  const redacted = mockChapter('c7', { account_number_action: 'redact' });
  const blocked = mockChapter('c7', { account_number_action: 'block' });
  assert.notEqual(redacted.hops.find((h) => h.kind === 'redact-result').response.body.action, blocked.hops.find((h) => h.kind === 'redact-result').response.body.action);
  for (const run of [redacted, blocked]) assert.deepEqual(run.hops.find((h) => h.kind === 'redact-result').request.body.otherDetectors, { unsafe_url: 'block', secret_key: 'block' });
});
