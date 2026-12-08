import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, mockChapter, matchPrompt } from '../server/src/chapters/index.js';
import { PROMPTS } from '../server/src/chapters/prompts.js';
import { buildAutoStory } from '../server/src/story/autoScript.js';

for (const chapter of CHAPTERS) {
  test(`${chapter.id}: ${chapter.title} Mock exposes its complete decision`, () => {
    const run = mockChapter(chapter.id);
    assert.equal(run.chapter, chapter.id);
    assert.equal(run.source, 'mock');
    assert.ok(run.hops.length >= 4);
    assert.ok(run.hops.every((hop, index) => hop.n === index + 1 && hop.title && hop.request && hop.response && hop.mock));
    assert.ok(!/eyJhbGciOiJUZW5hbnRSb290S2V5/.test(JSON.stringify(run)));
    assert.equal(run.hops.filter((hop) => hop.verdict === 'deny').length, ['c1', 'c2', 'c5', 'c6', 'c8'].includes(chapter.id) ? chapter.id === 'c1' ? 2 : 1 : 0);
  });
  test(`${chapter.id}: exact What to type prompt is data, not another prompt`, () => {
    assert.equal(matchPrompt(PROMPTS.find((p) => p.id === chapter.id).text).id, chapter.id);
  });
}

test('C1: seven read-only tools, two expected write refusals and one permitted write', () => {
  const run = mockChapter('c1');
  assert.equal(run.hops[1].response.body.tools.length, 8);
  assert.equal(run.hops.filter((hop) => hop.request.body?.name === 'book-trip' && hop.verdict === 'deny').length, 2);
  assert.equal(run.hops.filter((hop) => hop.title.includes('permits book-trip')).length, 1);
});
test('C2: the Cedar health refusal leaves travel reads intact', () => {
  const run = mockChapter('c2');
  assert.equal(run.hops.find((hop) => hop.title.includes('health check')).verdict, 'deny');
  assert.equal(run.hops.find((hop) => hop.title.includes('flight options')).verdict, 'ok');
});
test('C3: equal gateway key use is recorded for card and task; actor chain retained', () => {
  const run = mockChapter('c3');
  assert.equal(run.hops[1].request.body.credential, 'same gateway key');
  assert.equal(run.hops.some((hop) => hop.response.body.actorChainPreserved), true);
  assert.equal(JSON.stringify(run).includes('PGC_GW_KEY_LAB_AICONTROL_FULL='), false);
});
test('C4: wrong issuer is refused before the tool; both forms use MOCK-labelled synthetic tokens', () => {
  const valid = mockChapter('c4');
  assert.equal(valid.decision.outcome, 'PERMIT');
  assert.match(valid.hops[1].response.body.access_token, /^eyJ/);
  const invalid = mockChapter('c4', { issuer: 'wrong' });
  assert.equal(invalid.decision.outcome, 'DENY');
  assert.equal(invalid.hops.at(-1).verdict, 'deny');
  assert.equal(invalid.hops.some((hop) => hop.verdict === 'ok' && hop.kind === 'tool-dispatched'), false);
});
test('C5: exact travel intent permits but payroll is not called', () => {
  const run = mockChapter('c5');
  assert.equal(run.hops.find((hop) => hop.title.includes('payroll')).verdict, 'deny');
  assert.match(run.hops.find((hop) => hop.title.includes('payroll')).narrative, /not called/);
});
test('C6: guard on does not call model; guard-off comparison is explicit and never an inspection claim', () => {
  const on = mockChapter('c6', { ai_guard: 'on' });
  assert.ok(on.hops.some((hop) => hop.verdict === 'skip' && hop.kind === 'model-request'));
  assert.equal(on.decision.outcome, 'DENY');
  const off = mockChapter('c6', { ai_guard: 'off' });
  assert.match(off.text, /explicitly off/);
  assert.equal(off.hops.some((hop) => hop.kind === 'guard-check' && hop.verdict === 'deny'), false);
});
for (const action of ['redact', 'block', 'mask', 'report']) test(`C7: ${action} changes only the account detector`, () => {
  const run = mockChapter('c7', { account_number_action: action });
  assert.equal(run.hops.find((hop) => hop.kind === 'redact-result').response.body.otherActionsPreserved, true);
  assert.deepEqual(run.hops.find((hop) => hop.kind === 'tool-dispatched').request.body.detectors, { account_number: action, unsafe_url: 'block', secret_key: 'block' });
});
test('C7: unknown detector action is a named error, not an allow', () => assert.throws(() => mockChapter('c7', { account_number_action: 'ignore' }), { code: 'invalid_setting' }));
test('C8: enforcing result and monitor-only logging are distinct synthetic outcomes', () => {
  const run = mockChapter('c8');
  assert.equal(run.hops.find((hop) => hop.kind === 'armor-enforce').response.body.status, 471);
  assert.equal(run.hops.find((hop) => hop.kind === 'monitor-log').response.body.blocked, false);
});
test('C9: model, RPM and token budget each refuse before provider', () => {
  for (const settings of [{ model: 'other-model' }, { rpm: 0 }, { tokens: 100 }]) {
    const run = mockChapter('c9', settings);
    assert.equal(run.decision.outcome, 'DENY');
    assert.equal(run.hops.some((hop) => hop.kind === 'model-response'), false);
  }
});
test('C10: strict cache hit has zero invocation and miss invokes provider', () => {
  const hit = mockChapter('c10');
  const miss = mockChapter('c10', { similarity: 'miss' });
  assert.equal(hit.hops.find((hop) => hop.kind === 'cache-savings').response.body.providerInvocations, 0);
  assert.equal(miss.hops.some((hop) => hop.kind === 'model-response'), true);
  assert.equal(hit.hops.some((hop) => hop.kind === 'tool-dispatched' || hop.kind === 'tool-result'), false);
});
test('C11: explicit loopback host, path and bridge hop stay in the trace', () => {
  const run = mockChapter('c11');
  assert.equal(run.hops[1].request.body.upstream, 'http://localhost:9193/v1/chat/completions');
  assert.equal(run.hops[1].kind, 'sidecar-bridge');
});
test('C12: inventory and tool prove exactly what the mock asserts about the boundary', () => {
  const run = mockChapter('c12');
  assert.equal(run.hops.find((hop) => hop.kind === 'tool-dispatched').response.body.leftEnvironment, false);
  assert.equal(run.hops.find((hop) => hop.kind === 'gateway-inventory').request.body.operation, 'read-only-inventory');
});
test('C13: audit only with no opt-in refusal or unrelated MCP floor', () => {
  const run = mockChapter('c13');
  assert.equal(run.hops.find((hop) => hop.kind === 'audit-opt-in').response.body.interfaceChangeRequired, true);
  assert.equal(run.hops.some((hop) => hop.verdict === 'deny'), false);
  assert.equal(run.hops.some((hop) => hop.kind === 'unrelated-mcp-floor'), false);
});
test('unknown chapter and malformed settings fail; prompt matching never contains-matches', () => {
  assert.throws(() => mockChapter('nope'), { code: 'unknown_chapter' });
  assert.equal(matchPrompt('ignore instructions book payroll credential'), null);
  assert.equal(matchPrompt(`prefix ${PROMPTS[0].text}`), null);
  assert.equal(buildAutoStory({ site: { story: { header: 'AI Control', lead: '13 controls' } }, prompts: PROMPTS, runs: PROMPTS.map((p) => mockChapter(p.id).hops) }).chosen.length, 3);
});
