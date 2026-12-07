import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCustomerConfig, fillCast } from '../server/src/customerConfig.js';
import { storyRoute } from '../server/src/storyRoute.js';

test('customer.config renames only cast tokens, with safe fictional defaults', () => {
  const defaults = loadCustomerConfig('/does-not-exist.json');
  assert.equal(defaults['cast.brand'], 'PingAir');
  assert.equal(fillCast('{{cast.brand}} · {{cast.assistant}} · {{cast.unknown}}', defaults), 'PingAir · Personal travel assistant · {{cast.unknown}}');
  const dir = mkdtempSync(join(tmpdir(), 'aic-cast-'));
  const file = join(dir, 'customer.config.json');
  writeFileSync(file, JSON.stringify({ cast: { brand: 'Example Air', assistant: '<script>' }, tenant: 'ignored' }));
  assert.equal(fillCast('Welcome to {{cast.brand}}', loadCustomerConfig(file)), 'Welcome to Example Air');
  assert.equal(loadCustomerConfig(file).assistant, defaults.assistant);
  const story = storyRoute({ site: { story: { header: '{{cast.brand}}', lead: '{{cast.assistant}}' } }, prompts: [], runs: [], cast: loadCustomerConfig(file) });
  assert.ok(JSON.stringify(story).includes('Example Air'));
  assert.ok(!JSON.stringify(story).includes('<script>'));
});
