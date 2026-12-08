// Copy-only deletion proof. Each disposable copy gets a test-only guard bypass;
// the tracked owner-blocked responses, its tests, and its source stay untouched.
import { cp, lstat, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const privateEnvFile = (name) => (name === '.env' || name.startsWith('.env.')) && name !== '.env.example';

export async function assertNoPrivateEnvFiles(root) {
  const pending = [root];
  while (pending.length) {
    const directory = pending.pop();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw Object.assign(new Error(`A disposable lab copy contains a symbolic link; external targets are forbidden.`), { code: 'unsafe_symlink_copied' });
      if (privateEnvFile(entry.name)) throw Object.assign(new Error(`A disposable lab copy contains ${entry.name}; private env files are forbidden.`), { code: 'private_env_copied' });
      if (entry.isDirectory()) pending.push(join(directory, entry.name));
    }
  }
  await lstat(root);
}

export async function withDisposableLabCopy(root, id, operation, remove = (dir) => rm(dir, { recursive: true, force: true })) {
  const dir = await mkdtemp(join(tmpdir(), `aic-remove-${id}-`));
  let primaryError;
  try {
    await cp(root, dir, {
      recursive: true,
      filter: async (source) => !privateEnvFile(basename(source)) && !['node_modules', '.git', 'dist'].includes(basename(source)) && !(await lstat(source)).isSymbolicLink(),
    });
    await assertNoPrivateEnvFiles(dir);
    return await operation(dir);
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    try { await remove(dir); }
    catch (cleanupError) {
      if (primaryError) {
        primaryError.cleanupError = cleanupError;
        primaryError.cause = cleanupError;
      } else throw cleanupError;
    }
  }
}

async function proveRealBranches() {
  const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
  const branches = [...Array(14)].map((_, i) => `c${i + 1}`);
  const blocked = ['c5', 'c12', 'c13'];
  const report = [];
  for (const id of branches) {
    await withDisposableLabCopy(root, id, async (dir) => {
      const file = join(dir, 'server/src/chapters/real.js');
      let source = await readFile(file, 'utf8');
      const guard = 'if (blocked) throw err(';
      if (!source.includes(guard)) throw new Error('production owner-blocked guard not found');
      // Only a removed copy bypasses a blocker, so C5/C12/C13 can reach their
      // dispatch sentinel. No such guard bypass exists in the application itself.
      if (blocked.includes(id)) source = source.replace(guard, "if (blocked && process.env.AIC_MUTATION_PROOF !== '1') throw err(");
      const pattern = new RegExp(`case '${id}':[^\\n]*`);
      if (!source.match(pattern)) throw new Error(`${id}: direct switch branch not present`);
      await writeFile(file, source.replace(pattern, `case '${id}': throw Object.assign(new Error('REMOVED REAL BRANCH ${id}.'), { code: 'branch_removed_${id}', status: 501 });`));
      let output = '';
      let ok = false;
      try {
        output = execFileSync(process.execPath, ['test/real-branch-probe.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, NODE_ENV: 'test', AIC_BRANCH_PROBE: id, AIC_MUTATION_PROOF: '1' } });
        ok = true;
      } catch (error) { output = `${error.stdout || ''}${error.stderr || ''}`; }
      const log = join(tmpdir(), `ai-control-real-${id}-removal.log`);
      await writeFile(log, output || `Verified ${id}: deleted branch produced branch_removed_${id}.\n`);
      report.push({ chapter: id, exit: ok ? 'FAIL (required)' : 'unexpected PASS', proof: ok ? 'chapter stopped at removed branch sentinel' : 'MISSING SENTINEL', log });
      console.log(`${id}: ${ok ? 'PROVED FAIL' : 'NOT PROVED'}; ${log}`);
      if (!ok) { console.error(`${id}: inspect ${log}; the expected branch-removal failure was not observed.`); process.exitCode = 1; }
    });
  }
  const path = join(tmpdir(), 'ai-control-real-branch-removal.json');
  await writeFile(path, JSON.stringify(report, null, 2));
  console.log(`Proof summary: ${path}; ${report.filter((entry) => entry.exit === 'FAIL (required)').length}/14 removed branches produced the required failure.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await proveRealBranches();
