import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertNoPrivateEnvFiles, withDisposableLabCopy } from '../scripts/prove-real-branches.mjs';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'aic-copy-source-'));
  await mkdir(join(root, 'nested'));
  for (const name of ['.env', '.env.local', '.env.example']) await writeFile(join(root, name), 'SYNTHETIC TEST VALUE\n');
  for (const name of ['.env', '.env.production', '.env.example.local']) await writeFile(join(root, 'nested', name), 'SYNTHETIC TEST VALUE\n');
  await writeFile(join(root, 'nested', 'source.js'), 'export const synthetic = true;\n');
  return root;
}

async function missing(path) { await assert.rejects(access(path), { code: 'ENOENT' }); }

test('a copied lab excludes private env files recursively, retains only the example, and is removed', async () => {
  const root = await fixture();
  let copy;
  try {
    await withDisposableLabCopy(root, 'unit-safe', async (dir) => {
      copy = dir;
      await assertNoPrivateEnvFiles(dir);
      await access(join(dir, '.env.example'));
      await access(join(dir, 'nested', 'source.js'));
      for (const name of ['.env', '.env.local']) await missing(join(dir, name));
      for (const name of ['.env', '.env.production', '.env.example.local']) await missing(join(dir, 'nested', name));
    });
    await missing(copy);
  } finally { await rm(root, { recursive: true, force: true }); }
});

for (const kind of ['file', 'directory']) test(`a copied lab cannot retain a ${kind} symlink`, async () => {
  const root = await fixture();
  const external = await mkdtemp(join(tmpdir(), 'aic-outside-target-'));
  try {
    const target = join(external, kind === 'file' ? 'nested.js' : 'nested');
    if (kind === 'file') await writeFile(target, 'outside must not be changed\n'); else await mkdir(target);
    await symlink(target, join(root, 'source-link'), kind === 'directory' ? 'dir' : kind);
    let copy;
    await withDisposableLabCopy(root, `unit-${kind}-link`, async (dir) => {
      copy = dir;
      await missing(join(dir, 'source-link'));
      if (kind === 'file') await writeFile(join(dir, 'source-link'), 'copy only\n');
    });
    if (kind === 'file') assert.equal(await readFile(target, 'utf8'), 'outside must not be changed\n');
    await missing(copy);
  } finally { await rm(root, { recursive: true, force: true }); await rm(external, { recursive: true, force: true }); }
});

test('the post-copy assertion fails when an unsafe tree contains .env', async () => {
  const copy = await mkdtemp(join(tmpdir(), 'aic-unsafe-copy-'));
  try {
    await mkdir(join(copy, 'nested'));
    await writeFile(join(copy, 'nested', '.env'), 'SYNTHETIC TEST VALUE\n');
    await assert.rejects(assertNoPrivateEnvFiles(copy), { code: 'private_env_copied' });
  } finally { await rm(copy, { recursive: true, force: true }); }
});

test('the post-copy assertion rejects a benignly named symbolic link', async () => {
  const copy = await mkdtemp(join(tmpdir(), 'aic-unsafe-copy-'));
  try {
    await symlink('/outside/private/directory', join(copy, 'source'), 'dir');
    await assert.rejects(assertNoPrivateEnvFiles(copy), { code: 'unsafe_symlink_copied' });
  } finally { await rm(copy, { recursive: true, force: true }); }
});

test('a failed proof operation still deletes its disposable lab copy', async () => {
  const root = await fixture();
  let copy;
  try {
    await assert.rejects(withDisposableLabCopy(root, 'unit-failure', async (dir) => {
      copy = dir;
      throw new Error('synthetic proof failure');
    }), /synthetic proof failure/);
    await missing(copy);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a cleanup failure retains the original operation failure', async () => {
  const root = await fixture();
  const original = new Error('synthetic operation failure');
  const cleanupError = new Error('synthetic cleanup failure');
  let copy;
  try {
    const failCleanup = async () => { throw cleanupError; };
    await assert.rejects(withDisposableLabCopy(root, 'unit-cleanup', async (dir) => { copy = dir; throw original; }, failCleanup), (error) => {
      assert.equal(error, original);
      assert.equal(error.cleanupError, cleanupError);
      assert.equal(error.cause, cleanupError);
      return true;
    });
    // This deliberately failed removal is the only disposable-copy cleanup this test handles itself.
    await rm(copy, { recursive: true, force: true });
  } finally { if (copy) await rm(copy, { recursive: true, force: true }); await rm(root, { recursive: true, force: true }); }
});
