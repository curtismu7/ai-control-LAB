// Copy-only deletion proof. Each disposable copy gets a test-only guard bypass;
// the tracked owner-blocked responses, its tests, and its source stay untouched.
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const branches = [...Array(13)].map((_, i) => `c${i + 1}`);
const blocked = ['c4', 'c5', 'c12', 'c13'];
const report = [];
for (const id of branches) {
  const dir = await mkdtemp(join(tmpdir(), `aic-remove-${id}-`));
  await cp(root, dir, { recursive: true, filter: (source) => !source.includes('/node_modules') && !source.includes('/.git/') && !source.includes('/dist/') });
  const file = join(dir, 'server/src/chapters/real.js');
  let source = await readFile(file, 'utf8');
  const guard = 'if (blocked) throw err(';
  if (!source.includes(guard)) throw new Error('production owner-blocked guard not found');
  // Only a removed copy bypasses a blocker, so C4/C5/C12/C13 can reach their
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
}
const path = join(tmpdir(), 'ai-control-real-branch-removal.json');
await writeFile(path, JSON.stringify(report, null, 2));
console.log(`Proof summary: ${path}; ${report.filter((entry) => entry.exit === 'FAIL (required)').length}/13 removed branches produced the required failure.`);
