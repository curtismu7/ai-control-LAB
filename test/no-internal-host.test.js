import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';

// Check tracked bytes, not the developer's ignored local console manifest.
test('no committed file exposes the internal Privilege console host', () => {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const result = spawnSync('git', ['grep', '-Il', '-e', 'procyon' + '.ai', '--', ...files], { encoding: 'utf8' });
  assert.ok(result.status === 0 || result.status === 1, result.stderr);
  assert.equal(result.stdout.trim(), '', `Internal console host found in: ${result.stdout.trim()}`);
});
