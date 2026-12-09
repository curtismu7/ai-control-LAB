import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/src/app.js';
import { installNetguard } from '../server/src/netguard.js';
import { CHAPTER_PROMPTS } from '../server/src/chapters/prompts.js';

let currentTime = new Date();
const app = createApp({ env: { NODE_ENV: 'test', AIC_HITL_TTL_MS: '120000' }, now: () => currentTime });
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
after(() => new Promise((resolve) => server.close(resolve)));
afterEach(() => { currentTime = new Date(); });
const origin = `http://127.0.0.1:${server.address().port}`;
async function call(path, { body, workspace = 'c14-default', method = body === undefined ? 'GET' : 'POST' } = {}) {
  const response = await fetch(`${origin}${path}`, { method, headers: { Origin: origin, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), 'X-Workspace-Id': workspace }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json() };
}
const begin = (workspace) => call('/api/run/c14', { body: { prompt: CHAPTER_PROMPTS.c14 }, workspace });
const decide = (id, body, workspace) => call(`/api/run/${id}/approval`, { body, workspace });
const retry = (id, workspace) => call('/api/run/c14', { body: { prompt: CHAPTER_PROMPTS.c14, approvalId: id }, workspace });
const permitted = { approver: 'jordan.lee', authLevel: 2 };

test('C14 appears fourteenth with an exact source link and prompt', async () => {
  const { status, data } = await call('/api/chapters');
  assert.equal(status, 200); assert.equal(data.chapters.length, 14);
  assert.equal(data.chapters.at(-1).id, 'c14');
  assert.match(data.chapters.at(-1).title, /Slack HITL/);
  assert.equal(data.chapters.at(-1).sourceLab, 'ai-policies');
  assert.ok(data.chapters.at(-1).goDeeper.includes('/ai-policies/'));
});

test('C14 opens one named pending hold with separate requester/approver and no outbound Slack delivery', async () => {
  const { status, data: run } = await begin('c14-hold');
  assert.equal(status, 200); assert.equal(run.decision.outcome, 'HOLD');
  assert.match(run.id, /^run-c14-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(run.hold.id); assert.ok(Date.parse(run.hold.expiresAt) > Date.now());
  assert.equal(run.hold.requester.id, 'alex.morgan');
  assert.equal(run.hold.approver.id, 'jordan.lee');
  assert.notEqual(run.hold.requester.id, run.hold.approver.id);
  assert.deepEqual(run.hold.approver.eligible, true);
  assert.match(run.hold.action, /SearchIndexTool/); assert.match(run.hold.action, /ZRH-204/);
  assert.equal(run.hold.status, 'pending'); assert.deepEqual(run.hold.refusals, []);
  assert.match(run.text, /held/i); assert.match(run.text, /expiry|expires/i);
  const slack = run.hops.find((hop) => hop.kind === 'slack-approval');
  assert.equal(slack.mock, true); assert.equal(slack.verdict, 'info');
  assert.equal(slack.response.body.deliveredExternally, false);
  assert.ok(slack.response.body.messageRef); assert.ok(slack.response.body.channelRef);
  assert.equal(run.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
  assert.equal(installNetguard().attempts().length, 0);
  const same = await call(`/api/run/${run.id}/file`, { workspace: 'c14-hold' });
  assert.equal(same.data.id, run.id); assert.equal(same.data.hold.id, run.hold.id);
  const other = await call(`/api/run/${run.id}/file`, { workspace: 'c14-other' });
  assert.equal(other.status, 404);
});

for (const [title, who, code] of [
  ['requester self-approval', { approver: 'alex.morgan', authLevel: 3 }, 'self_approval'],
  ['stranger', { approver: 'stranger@example.invalid', authLevel: 3 }, 'approver_unknown'],
  ['a known person without the approver role', { approver: 'taylor.pat', authLevel: 3 }, 'role_missing'],
]) test(`C14 refuses ${title} with its reason and leaves the hold pending`, async () => {
  const { data: run } = await begin(`c14-${code}`);
  const response = await decide(run.id, { ...who, decision: 'approve' }, `c14-${code}`);
  assert.equal(response.status, 403); assert.equal(response.data.error, code); assert.ok(response.data.reason);
  assert.equal(response.data.run.id, run.id);
  assert.equal(response.data.run.hold.refusals.at(-1).code, code);
  const after = await call(`/api/run/${run.id}/file`, { workspace: `c14-${code}` });
  assert.equal(after.data.hold.status, 'pending');
  assert.equal(after.data.hold.refusals.at(-1).code, code);
  assert.equal(after.data.hold.refusals.at(-1).approver, who.approver);
});

test('C14 weak sign-in is refused for both decisions without ending the hold', async () => {
  const { data: run } = await begin('c14-weak');
  for (const decision of ['approve', 'deny']) {
    const response = await decide(run.id, { ...permitted, authLevel: 1, decision }, 'c14-weak');
    assert.equal(response.status, 403); assert.equal(response.data.error, 'auth_too_weak');
  }
  const after = await call(`/api/run/${run.id}/file`, { workspace: 'c14-weak' });
  assert.equal(after.data.hold.status, 'pending'); assert.equal(after.data.hold.refusals.length, 2);
});

test('C14 expiry refuses decisions and never automatically performs the held action', async () => {
  const workspace = 'c14-expired'; const { data: run } = await begin(workspace);
  // A forged historical caller timestamp cannot make an expired decision legal.
  currentTime = new Date(Date.parse(run.hold.expiresAt) + 1);
  const response = await decide(run.id, { ...permitted, decision: 'approve', at: run.hold.createdAt }, workspace);
  assert.equal(response.status, 409); assert.equal(response.data.error, 'approval_expired');
  assert.equal(response.data.run.hold.status, 'expired');
  assert.equal(response.data.run.hold.refusals.at(-1).code, 'approval_expired');
  const after = await call(`/api/run/${run.id}/file`, { workspace });
  assert.equal(after.data.hold.status, 'expired'); assert.match(after.data.hold.refusals.at(-1).reason, /expired/);
  assert.equal(after.data.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
  const repeated = await decide(run.id, { ...permitted, decision: 'deny' }, workspace);
  assert.equal(repeated.data.error, 'approval_expired');
});

test('C14 Approve itself makes no second decision permit; explicit one-use retry runs and later calls refuse', async () => {
  const workspace = 'c14-approve'; const { data: opened } = await begin(workspace);
  const approval = await decide(opened.id, { ...permitted, decision: 'approve' }, workspace);
  assert.equal(approval.status, 200); assert.equal(approval.data.hold.status, 'approved');
  assert.equal(approval.data.id, opened.id); assert.equal(approval.data.decision.outcome, 'HOLD');
  assert.equal(approval.data.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
  assert.ok(approval.data.hops.some((hop) => hop.kind === 'hitl-receipt' && hop.verdict === 'ok'));
  const served = await retry(opened.hold.id, workspace);
  assert.equal(served.status, 200); assert.equal(served.data.id, opened.id);
  assert.equal(served.data.decision.outcome, 'PERMIT'); assert.equal(served.data.hold.status, 'consumed');
  assert.equal(served.data.hops.filter((hop) => hop.kind === 'tool-dispatched').length, 1);
  const again = await retry(opened.hold.id, workspace);
  assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_consumed');
  assert.equal(again.data.run.id, opened.id);
  const after = await call(`/api/run/${opened.id}/file`, { workspace });
  assert.equal(after.data.hops.filter((hop) => hop.kind === 'tool-dispatched').length, 1);
  const repeatDecision = await decide(opened.id, { ...permitted, decision: 'approve' }, workspace);
  assert.equal(repeatDecision.status, 409); assert.equal(repeatDecision.data.error, 'approval_not_pending');
  const reread = await call(`/api/run/${opened.id}/file`, { workspace });
  assert.equal(reread.data.hops.filter((hop) => hop.kind === 'tool-dispatched').length, 1);
});

test('C14 Deny is terminal, ends the turn and cannot later be approved or retried', async () => {
  const workspace = 'c14-deny'; const { data: opened } = await begin(workspace);
  const denied = await decide(opened.id, { ...permitted, decision: 'deny' }, workspace);
  assert.equal(denied.status, 200); assert.equal(denied.data.decision.outcome, 'DENY');
  assert.equal(denied.data.hold.status, 'denied'); assert.equal(denied.data.id, opened.id);
  assert.equal(denied.data.hops.some((hop) => hop.kind === 'tool-dispatched'), false);
  const again = await retry(opened.hold.id, workspace);
  assert.equal(again.status, 409); assert.equal(again.data.error, 'approval_denied');
  const decision = await decide(opened.id, { ...permitted, decision: 'approve' }, workspace);
  assert.equal(decision.status, 409); assert.equal(decision.data.error, 'approval_not_pending');
});

test('C14 refresh reads the original run instead of rebuilding its hold or decision', async () => {
  const workspace = 'c14-reload'; const { data: opened } = await begin(workspace);
  const read = await call(`/api/run/${opened.id}/file`, { workspace });
  assert.equal(read.data.id, opened.id); assert.equal(read.data.hold.id, opened.hold.id);
  assert.equal(read.data.hops.length, opened.hops.length);
  assert.equal(read.data.hold.createdAt, opened.hold.createdAt);
  assert.equal((await call('/api/run/nope/file', { workspace })).status, 404);
  assert.equal((await decide('missing', { ...permitted, decision: 'approve' }, workspace)).status, 404);
});

test('C14 validates decisions, approvers and retry ids without exposing secrets', async () => {
  const workspace = 'c14-input'; const { data: opened } = await begin(workspace);
  for (const body of [{}, { prompt: CHAPTER_PROMPTS.c14.slice(0, -1) }, { prompt: '', approvalId: opened.hold.id }]) {
    const refused = await call('/api/run/c14', { body, workspace });
    assert.equal(refused.status, 400); assert.equal(refused.data.error, 'bad_prompt');
  }
  const pending = await retry(opened.hold.id, workspace);
  assert.equal(pending.status, 409); assert.equal(pending.data.error, 'approval_pending');
  assert.equal((await decide(opened.id, { decision: 'perhaps', ...permitted }, workspace)).status, 400);
  assert.equal((await decide(opened.id, { decision: 'approve', approver: 4, authLevel: 2 }, workspace)).status, 400);
  assert.equal((await retry('not-the-approval-id', workspace)).status, 404);
  assert.equal((await retry(opened.hold.id, 'other-workspace')).status, 404);
  assert.doesNotMatch(JSON.stringify(opened), /client_secret|TenantRootKey|BEGIN PRIVATE KEY|Bearer [A-Za-z0-9]/);
});
