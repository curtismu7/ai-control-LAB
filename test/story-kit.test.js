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
const meta = process.env.AI_CONTROL_SOURCE_REPO || path.resolve(root, '../../AI-DEMO-Standalone');
const source = 'd493125022b827673e9996a5c4218599873d6319';
const agentSource = '5a046ed450c986247ca92b6fcd071186769270fd';
const pins = { 'shared/agent-run': agentSource };
const sourceOf = (p) => Object.entries(pins).find(([dir]) => p.startsWith(`${dir}/`))?.[1] || source;
const gitMeta = (args, options = {}) => {
  if (!meta) throw new Error('Set AI_CONTROL_SOURCE_REPO to a readable AI-DEMO-Standalone clone for canonical source verification.');
  return execFileSync('git', ['-C', meta, ...args], options);
};
const sourceMain = process.env.AI_CONTROL_SOURCE_MAIN || source;
const removedConsumer = new Set([
  'shared/agent-run/ConsumerViews.jsx',
  'shared/agent-run/ConsumerStarter.jsx',
  'shared/agent-run/SiteHome.jsx',
  'shared/agent-run/consumer.css',
  'shared/agent-run/consumer.test.jsx',
  'shared/agent-run/consumerStory.test.jsx',
  'shared/agent-run/useStartView.js',
]);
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
];
for (const [shared, dir] of [
  ['shared/agent-run', 'web/src/agent-run'],
  ['shared/evidence', 'web/src/evidence'],
  ['shared/diagram-kit', 'web/src/diagram-kit'],
  ['shared/top-menu', 'web/src/top-menu'],
  ['shared/floating-dialog', 'web/src/floating-dialog'],
  ['shared/error-boundary', 'web/src/error-boundary'],
]) {
  for (const from of gitMeta(['ls-tree', '-r', '--name-only', sourceOf(`${shared}/pin`), shared], { encoding: 'utf8' }).trim().split('\n')) {
    if (from.endsWith('.md') || from.endsWith('checkPin.mjs') || removedConsumer.has(from)) continue;
    pairs.push([from, `${dir}/${from.slice(shared.length + 1)}`]);
  }
}
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const canonical = (p) => gitMeta(['show', `${sourceOf(p)}:${p}`], { maxBuffer: 16 * 1024 * 1024 });

describe('Auto Story vendor integrity', () => {
  it('uses an approved main commit after Auto Story and with its merged follow-ups', () => {
    gitMeta(['merge-base', '--is-ancestor', '14737dfe', source]);
    gitMeta(['merge-base', '--is-ancestor', '506a91ae7bac84e7044eba7cae47f9fb80d92699', source]);
    gitMeta(['merge-base', '--is-ancestor', source, sourceMain]);
    assert.equal(source, gitMeta(['rev-parse', source], { encoding: 'utf8' }).trim());
  });

  it('keeps every vendored byte canonical and every source hash pin valid', () => {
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
          if (removedConsumer.has(`${path.posix.dirname(from)}/${line.trim().split(/\s+/).at(-1)}`)) continue;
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

  it('omits the retired consumer shell without changing any retained vendored byte', () => {
    for (const from of removedConsumer) {
      const to = from.replace('shared/agent-run/', 'web/src/agent-run/');
      assert.equal(fs.existsSync(path.join(root, to)), false, `${to} must stay retired`);
    }
    assert.equal(fs.existsSync(path.join(root, 'web/src/site.js')), false);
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
    } finally { fs.rmSync(backup, { recursive: true, force: true }); }
    assert.deepEqual(checkPin(root), [], 'source worktree stays canonical');
  });

  it('records the source commit as provenance without changing canonical pin bytes', () => {
    assert.ok(fs.readFileSync(path.join(root, 'docs/VENDORED-SOURCES.md'), 'utf8').includes(source));
    assert.ok(fs.readFileSync(path.join(root, 'docs/specs/2026-12-07-auto-story-kit.md'), 'utf8').includes(source));
    assert.equal(fs.readFileSync(path.join(root, 'web/src/story/story.sha256'), 'utf8'), canonical('shared/story/story.sha256').toString());
    assert.equal(fs.readFileSync(path.join(root, 'web/src/agent-run/agent-run.sha256'), 'utf8'), canonical('shared/agent-run/agent-run.sha256').toString());
    assert.notEqual(fs.readFileSync(path.join(root, 'web/src/agent-run/agent-run.css'), 'utf8'), gitMeta(['show', `${source}:shared/agent-run/agent-run.css`], { encoding: 'utf8' }), 'Agent Run must track the dock-fix commit, not the older kit pin');
    assert.deepEqual(fs.existsSync(path.join(root, 'web/src/recordings')), false);
    for (const [from] of pairs) assert.ok(!from.startsWith('shared/recordings/'));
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
