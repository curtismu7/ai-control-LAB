import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const itBounded = (name, body) => it(name, { timeout: 10_000 }, body);
const { choosePrompts } = await import('../web/src/story/autoScript.js');
const { createAutoHost, RUN_TIMEOUT_REASON } = await import('../web/src/story/autoHost.js');
const { checkPin } = await import('../scripts/story-checkPin.mjs');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const meta = process.env.AI_CONTROL_SOURCE_REPO ? path.resolve(process.env.AI_CONTROL_SOURCE_REPO) : null;
const source = '70a1c89957edba5e11177d419b8c7a73273ee83e';
const pins = Object.fromEntries(['shared/story', 'shared/agent-run', 'shared/evidence', 'shared/top-menu', 'shared/diagram-kit'].map((kit) => [kit, source]));
// agent-run alone moved on for the narrow default Console Chat column (AI-DEMO-Standalone #1261, 2026-12-10).
pins['shared/agent-run'] = 'f089fcdf46d99f46c1663691489d056917037bfe';
const sourceOf = (p) => Object.entries(pins).find(([dir]) => p.startsWith(`${dir}/`))?.[1] || source;
const gitMeta = (args, options = {}) => {
  if (!meta) throw new Error('Set AI_CONTROL_SOURCE_REPO to a readable AI-DEMO-Standalone clone for canonical source verification.');
  return execFileSync('git', ['-C', meta, ...args], options);
};
const sourceMain = process.env.AI_CONTROL_SOURCE_MAIN || source;
const brandPair = ['shared/top-menu/ping-identity.svg', 'web/public/branding/ping-identity.svg'];
const pairs = [
  ['shared/story/story.sha256', 'web/src/story/story.sha256'],
  ['shared/story/checkPin.mjs', 'scripts/story-checkPin.mjs'],
  ...['hold', 'overlay', 'proof', 'engine', 'autoScript', 'storyPhrases', 'autoHost', 'useAutoStory'].map((n) => [`shared/story/${n}.js`, `web/src/story/${n}.js`]),
  ...['StoryToggle', 'StoryBar'].map((n) => [`shared/story/${n}.jsx`, `web/src/story/${n}.jsx`]),
  ['shared/story/story.css', 'web/src/story/story.css'],
  ['shared/story/story.test.jsx', 'web/src/story/story.test.jsx'],
  ['shared/story/autoStory.test.jsx', 'web/src/story/autoStory.test.jsx'],
  ...['hold', 'captions', 'autoScript', 'storyPhrases'].map((n) => [`shared/story/${n}.js`, `server/src/story/${n}.js`]),
  ['shared/standalone-ui.css', 'web/src/standalone-ui.css'],
  ['shared/json/JsonPane.jsx', 'web/src/components/JsonPane.jsx'],
  ['shared/json/JsonPane.css', 'web/src/components/JsonPane.css'],
  ['shared/json/Json.jsx', 'web/src/components/Json.jsx'],
  ['shared/json/jsonpane.test.jsx', 'web/src/components/jsonpane.test.jsx'],
  ['shared/json/JsonPane.sha256', 'web/src/components/JsonPane.sha256'],
  ['shared/json/JsonPane.css.sha256', 'web/src/components/JsonPane.css.sha256'],
  ['shared/evidence/safeText.js', 'web/src/safeText.js'],
  brandPair,
];
const canonicalPairs = () => {
  const result = [...pairs];
  const storyExclusions = new Set([
    'ADDING-TO-A-LAB.md', 'README.md', 'ROLLOUT.md', 'VIDEO-ROLLOUT.md', 'VIDEO.md', 'VIDEOS.md',
    'StoryPanel.jsx', 'autoStory.test.mjs', 'captions.test.mjs', 'checkPin.test.mjs', 'docs.test.mjs',
    'engine.test.mjs', 'fill.js', 'hold.test.mjs', 'proof.test.mjs',
    'tools/play.py', 'tools/story_api.py', 'tools/test_story_api.py', 'tools/walk.py',
  ].map((file) => `shared/story/${file}`));
  const storyFiles = gitMeta(['ls-tree', '-r', '--name-only', source, 'shared/story'], { encoding: 'utf8' }).trim().split('\n');
  for (const from of storyFiles) {
    if (result.some(([shared]) => shared === from)) continue;
    assert.ok(storyExclusions.has(from), `unclassified canonical Story file: ${from}; adopt its byte-exact destination or explicitly document its exclusion`);
    storyExclusions.delete(from);
  }
  assert.deepEqual([...storyExclusions], [], 'every intentional Story exclusion must still name an actual source file');
  for (const [shared, dir] of [
    ['shared/agent-run', 'web/src/agent-run'],
    ['shared/evidence', 'web/src/evidence'],
    ['shared/diagram-kit', 'web/src/diagram-kit'],
    ['shared/top-menu', 'web/src/top-menu'],
    ['shared/floating-dialog', 'web/src/floating-dialog'],
    ['shared/error-boundary', 'web/src/error-boundary'],
  ]) {
    const sourceFiles = gitMeta(['ls-tree', '-r', '--name-only', sourceOf(`${shared}/pin`), shared], { encoding: 'utf8' });
    for (const from of sourceFiles.trim().split('\n')) {
      if (from.endsWith('.md') || from.endsWith('checkPin.mjs')) continue;
      result.push([from, `${dir}/${from.slice(shared.length + 1)}`]);
    }
  }
  return result;
};
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const canonical = (p) => gitMeta(['show', `${sourceOf(p)}:${p}`], { maxBuffer: 16 * 1024 * 1024 });

// A standalone clone needs no sibling meta-repository. Local pin enforcement is
// unconditional; explicit AI_CONTROL_SOURCE_REPO enables canonical byte proof.
describe('Local vendor integrity', () => {
  it('validates every strict local Console, Evidence and Top Menu hash', () => {
    const kits = [
      ['web/src/agent-run/agent-run.sha256', 'web/src/agent-run', 63],
      ['web/src/evidence/evidence.sha256', 'web/src/evidence', 16],
      ['web/src/top-menu/top-menu.sha256', 'web/src/top-menu', 6],
    ];
    for (const [pinName, dirName, expected] of kits) {
      const dir = path.join(root, dirName);
      const lines = fs.readFileSync(path.join(root, pinName), 'utf8').split('\n').filter((line) => /^[0-9a-f]{64}\s+\S/.test(line));
      assert.equal(lines.length, expected, `${pinName} must list every pinned file`);
      for (const line of lines) {
        const [hash, ...parts] = line.split(/\s+/); const rel = parts.join(' ');
        assert.equal(path.dirname(path.join(dir, rel)).startsWith(dir), true, `${pinName}: path escapes its kit`);
        assert.equal(sha(path.join(dir, rel)), hash, `${pinName}: ${rel} drifted`);
      }
    }
    assert.deepEqual(checkPin(root), []);
    assert.deepEqual(execFileSync('node', [path.join(root, 'scripts/story-checkPin.mjs'), root], { encoding: 'utf8' }).trim(), 'story pin ok');
  });

  it('retains the complete Console kit pin without mounting the retired consumer shell', () => {
    for (const file of ['ConsumerViews.jsx', 'ConsumerStarter.jsx', 'SiteHome.jsx', 'consumer.css', 'ConsoleViews.jsx']) {
      assert.equal(fs.existsSync(path.join(root, 'web/src/agent-run', file)), true, `${file} is required by the complete pin`);
    }
    assert.equal(fs.existsSync(path.join(root, 'web/src/site.js')), false);
    assert.equal(fs.existsSync(path.join(root, 'web/src/ConsoleViews.jsx')), false);
    assert.equal(fs.existsSync(path.join(root, 'web/src/console-preview.css')), false);
    const app = fs.readFileSync(path.join(root, 'web/src/App.jsx'), 'utf8');
    assert.match(app, /from '\.\/agent-run\/ConsoleViews\.jsx'/);
    assert.doesNotMatch(app, /<ConsumerViews/);
  });

  it('rejects modified, missing, extra and path-escaping Story files', () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-control-story-pin-'));
    fs.cpSync(path.join(root, 'web/src/story'), path.join(copy, 'web/src/story'), { recursive: true });
    fs.cpSync(path.join(root, 'server/src/story'), path.join(copy, 'server/src/story'), { recursive: true });
    const backup = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-control-story-backup-'));
    const pin = path.join(copy, 'web/src/story/story.sha256');
    const hold = path.join(copy, 'web/src/story/hold.js');
    const good = fs.readFileSync(pin, 'utf8');
    const goodHold = fs.readFileSync(hold, 'utf8');
    try {
      fs.appendFileSync(hold, '\n// drift\n');
      assert.ok(checkPin(copy).some((x) => /hold\.js: modified/.test(x)));
      fs.writeFileSync(hold, goodHold); fs.rmSync(hold);
      assert.ok(checkPin(copy).some((x) => /hold\.js: missing/.test(x)));
      fs.writeFileSync(hold, goodHold); fs.writeFileSync(path.join(copy, 'web/src/story/extra.js'), 'export {};\n');
      assert.ok(checkPin(copy).some((x) => /extra\.js: is not in the pin file/.test(x)));
      fs.rmSync(path.join(copy, 'web/src/story/extra.js'));
      fs.appendFileSync(pin, `${'0'.repeat(64)}  web/src/story/../../escape.js\n`);
      assert.ok(checkPin(copy).some((x) => /cannot read the line/.test(x)));
      fs.writeFileSync(pin, good);
      fs.renameSync(path.join(copy, 'web/src/story'), path.join(backup, 'story'));
      fs.symlinkSync(path.join(backup, 'story'), path.join(copy, 'web/src/story'), 'dir');
      assert.ok(checkPin(copy).some((x) => /hold\.js: resolves outside the lab/.test(x)), 'an external Story folder is refused');
      fs.unlinkSync(path.join(copy, 'web/src/story'));
      fs.renameSync(path.join(backup, 'story'), path.join(copy, 'web/src/story'));
      fs.rmSync(path.join(copy, 'web/src/story/hold.js'));
      fs.symlinkSync(path.join(backup, 'hold.js'), path.join(copy, 'web/src/story/hold.js'));
      assert.ok(checkPin(copy).some((x) => /hold\.js: must be a regular file/.test(x)));
    } finally { fs.rmSync(backup, { recursive: true, force: true }); fs.rmSync(copy, { recursive: true, force: true }); }
    assert.deepEqual(checkPin(root), [], 'source worktree stays canonical');
  });
});

describe('Optional canonical-source verification', () => {
  const itCanonical = meta && fs.existsSync(meta) ? it : it.skip;
  itCanonical('uses the approved merged main commit for every kit', () => {
    for (const ancestor of ['14737dfe', '506a91ae7bac84e7044eba7cae47f9fb80d92699', 'c50a3e4cdf054321517ead9ab45bb485be22b20d', '70a1c89957edba5e11177d419b8c7a73273ee83e']) {
      gitMeta(['merge-base', '--is-ancestor', ancestor, source]);
    }
    gitMeta(['merge-base', '--is-ancestor', source, sourceMain]);
    assert.equal(source, gitMeta(['rev-parse', source], { encoding: 'utf8' }).trim());
  });

  itCanonical('keeps every vendored byte canonical and every source hash pin valid', () => {
    assert.equal(gitMeta(['cat-file', '-t', source], { encoding: 'utf8' }).trim(), 'commit');
    const pairs = canonicalPairs();
    assert.ok(pairs.length > 60);
    for (const [from, to] of pairs) {
      const local = path.join(root, to);
      assert.ok(fs.existsSync(local), `${to} missing`);
      const expected = canonical(from);
      assert.ok(fs.readFileSync(local).equals(expected), `${to} drifted from ${sourceOf(from)}:${from}`);
      if (from === 'shared/story/story.sha256' || from === 'shared/agent-run/agent-run.sha256') {
        assert.deepEqual(fs.readFileSync(local), expected, `${to}: canonical pin drifted`);
      } else if (from.endsWith('.sha256')) {
        for (const line of expected.toString().split('\n')) {
          if (!line.trim() || line.startsWith('#')) continue;
          const [hash, rel] = /\s+[0-9a-f]{64}$/.test(line.trim()) ? [line.trim().split(/\s+/)[0], 'JsonPane.css'] : line.split(/\s+/);
          assert.match(hash, /^[0-9a-f]{64}$/);
          const sourceFile = from === 'shared/json/JsonPane.css.sha256' ? 'shared/json/JsonPane.css'
            : from.endsWith('JsonPane.sha256') ? rel
              : path.posix.join(path.posix.dirname(from), rel.replace(/^web\/src\/story\//, '').replace(/^server\/src\/story\//, ''));
          assert.equal(createHash('sha256').update(canonical(sourceFile)).digest('hex'), hash, `${from}: bad canonical hash for ${rel}`);
          const localRel = from === 'shared/json/JsonPane.css.sha256' ? 'JsonPane.css'
            : (from.startsWith('shared/json/') || from.startsWith('shared/agent-run/')) ? rel.replace(/^shared\/(json|agent-run)\//, '') : path.basename(rel);
          assert.equal(sha(path.join(path.dirname(local), localRel)), hash, `${from}: local pin mismatch for ${rel}`);
        }
      }
    }
    assert.deepEqual(checkPin(root), []);
    assert.deepEqual(execFileSync('node', [path.join(root, 'scripts/story-checkPin.mjs'), root], { encoding: 'utf8' }).trim(), 'story pin ok');
  });

  itCanonical('records only the merged source commit as current kit provenance', () => {
    for (const doc of ['docs/VENDORED-SOURCES.md', 'docs/specs/2026-12-08-console-kit-migration.md']) {
      const text = fs.readFileSync(path.join(root, doc), 'utf8');
      assert.ok(text.includes(source));
      assert.doesNotMatch(text, /UNMERGED \/ PENDING RE-PIN|080620f6167084e6678133b2e09108aef9fc86ea|7b99b2950969775b0287d327a13641adc34d8ee9/);
    }
    assert.equal(fs.readFileSync(path.join(root, 'web/src/story/story.sha256'), 'utf8'), canonical('shared/story/story.sha256').toString());
    assert.equal(fs.readFileSync(path.join(root, 'web/src/agent-run/agent-run.sha256'), 'utf8'), canonical('shared/agent-run/agent-run.sha256').toString());
    assert.deepEqual(fs.existsSync(path.join(root, 'web/src/recordings')), false);
    for (const [from] of canonicalPairs()) assert.ok(!from.startsWith('shared/recordings/'));
  });
});

describe('Auto Story shared-data behavior (local fixtures only)', () => {
  it('chooses one allowed, one held/narrowed and one refused prompt, skipping hand-offs', () => {
    const prompts = [
      { id: 'one', text: 'allowed prompt', outcome: 'allowed' },
      { id: 'skip', text: 'hand off', outcome: 'handoff' },
      { id: 'two', text: 'held prompt', outcome: 'held' },
      { id: 'extra', text: 'extra narrowed prompt', outcome: 'narrowed' },
      { id: 'three', text: 'refused prompt', outcome: 'refused' },
    ];
    assert.deepEqual(choosePrompts(prompts).map((p) => p.id), ['one', 'two', 'three']);
  });

  itBounded('never approves a Real hold and resolves an approved-hold continuation without hanging', async () => {
    const state = { held: true, busy: true };
    let approvals = 0;
    const api = () => ({ view: 'site', mode: 'real', held: state.held, busy: state.busy, answerHold: () => { approvals += 1; } });
    const auto = createAutoHost({
      api, root: { querySelector: () => null }, isVisible: () => true,
      site: { story: { header: 'AI Control', lead: 'A local test.' } },
      prompts: [{ text: 'A held request', outcome: 'held' }],
    });
    const delivered = auto.host.send({ prompt: { hold: true } });
    const pending = auto.host.waitForRun(auto.host.mark(), 100);
    assert.deepEqual(await pending, { ok: false, reason: RUN_TIMEOUT_REASON }, 'the current hold cannot pass as a new continuation');
    assert.equal(approvals, 0, 'Real Story must never approve for the presenter');
    state.held = false;
    state.busy = false;
    auto.update();
    await delivered;
    assert.equal(approvals, 0);
    const continuation = auto.host.waitForRun({ starts: 0, ends: 0, held: false }, 500);
    assert.deepEqual(await continuation, { ok: true }, 'the released run must complete before Story continues');
    assert.equal(auto.state().ends, 1);
  });
});
