import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { installNetguard } from './netguard.js';
const require = createRequire(import.meta.url);
const SITE_PROMPTS = require('../../web/src/site.js').PROMPTS;
const SITE = { story: { header: 'AI Control: one PingAir day', lead: 'One personal assistant. Fourteen clear boundaries across one travel day.' } };
import { defaultAllowedHosts, hostGuard, writeGuard } from './guards.js';
import { REAL_SETTING_NAMES, CHAPTERS, DEFINITIONS, chapterMetadata, matchPrompt, mockChapter, realChapter } from './chapters/index.js';
import { storyRoute } from './storyRoute.js';
import { runRecord, gatewayTrace } from './runEvidence.js';

export const PORT = 7854;
export const VERSION = '0.1.0';
const workspaces = new Map();
const hitlError = (code, reason, status = 409, run) => Object.assign(new Error(reason), { code, reason, status, run });
function recordHitlRefusal(run, { code, reason, status = 403, approver, decision, at }) {
  run.hold.refusals.push({ code, reason, approver, decision, at: at || new Date().toISOString() });
  throw hitlError(code, reason, status, run);
}
function workspace(req) {
  const id = req.headers['x-workspace-id'] || 'default';
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(id)) throw Object.assign(new Error('Workspace ids contain only letters, digits, dot, underscore and dash.'), { status: 400, code: 'bad_workspace' });
  if (!workspaces.has(id)) workspaces.set(id, { source: 'mock', runs: [], realRunning: false });
  return workspaces.get(id);
}
export function createApp({ env = process.env, fetchImpl = globalThis.fetch, realImpl, now = () => new Date() } = {}) {
  const guard = installNetguard();
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '48kb' }));
  app.use(hostGuard(new Set([...defaultAllowedHosts(PORT), ...String(env.LAB_ALLOWED_HOSTS || '').split(',').filter(Boolean)]), env.PORT || PORT));
  app.use('/api', writeGuard);
  app.get('/api/health', (_req, res) => res.json({ schema: 'demo-health/1', id: 'ai-control-lab', name: 'AI Control features: one PingAir day', version: VERSION, state: 'ready', connectivity: 'offline', checkedAt: new Date().toISOString() }));
  app.get('/api/info', (req, res) => { const w = workspace(req); const realByChapter = chapterMetadata(env, { door: req.query.door }); const realMissing = [...new Set(realByChapter.filter((chapter) => !chapter.realAvailable).flatMap((chapter) => chapter.realMissing))]; res.json({ source: w.source, realAvailable: realByChapter.every((chapter) => chapter.realAvailable), realMissing, realHelp: 'Real is owner-only: configure every chapter in this lab’s own .env (names in .env.example).', realByChapter, version: VERSION }); });
  app.get('/api/chapters', (_req, res) => res.json({ chapters: CHAPTERS.map(({ id, title, prompt, sourceLab, goDeeper }) => ({ id, title, prompt: prompt.text, sourceLab, goDeeper })) }));
  app.get('/api/story', (_req, res) => res.json(storyRoute({ site: SITE, prompts: SITE_PROMPTS, runs: SITE_PROMPTS.map((prompt) => mockChapter(prompt.id).hops) })));
  app.post('/api/mode', (req, res) => {
    const w = workspace(req); const source = req.body?.source;
    if (!['mock', 'real'].includes(source) || Object.keys(req.body ?? {}).length !== 1) return res.status(400).json({ error: 'bad_mode', message: 'Send exactly { source: "mock" | "real" }.' });
    if (source === 'real' && !chapterMetadata(env, { door: req.query.door }).some((chapter) => chapter.realAvailable)) return res.status(409).json({ error: 'real_unavailable', message: 'Real is not configured. Configure at least one chapter and select that chapter in the app.', missing: REAL_SETTING_NAMES });
    w.source = source; w.runs = []; return res.json({ source });
  });
  app.post('/api/reset', (req, res) => { const w = workspace(req); w.runs = []; return res.json({ reset: true, source: w.source, diagramPositions: {} }); });
  app.post('/api/chat/new', (req, res) => { const w = workspace(req); w.runs = []; return res.json({ cleared: true }); });
  app.post('/api/run/:id', async (req, res, next) => {
    const w = workspace(req);
    if (w.realRunning) return res.status(409).json({ error: 'run_in_progress', message: 'A Real run is in progress. Wait for it rather than starting another.' });
    if (!CHAPTERS.some((chapter) => chapter.id === req.params.id)) return next(Object.assign(new Error('Choose c1 through c14.'), { status: 404, code: 'unknown_chapter' }));
    if (req.body?.settings && (typeof req.body.settings !== 'object' || Array.isArray(req.body.settings))) return res.status(400).json({ error: 'bad_settings', message: 'Settings must be a JSON object.' });
    if (req.params.id === 'c14' && req.body?.prompt !== SITE_PROMPTS.find((prompt) => prompt.id === 'c14')?.text) return res.status(400).json({ error: 'bad_prompt', message: 'C14 requires its exact configured SearchIndexTool prompt.' });
    if (w.source === 'real') w.realRunning = true;
    try {
      const startedAt = new Date().toISOString();
      const approvalId = req.body?.approvalId;
      if (approvalId !== undefined && req.params.id !== 'c14') return next(hitlError('approval_other_call', 'An approval id belongs only to C14.', 400));
      if (req.params.id === 'c14' && approvalId === undefined && req.body?.settings && 'approvalId' in req.body.settings) return next(hitlError('invalid_setting', 'Send approvalId only at the top level of an explicit retry.', 400));
      if (approvalId !== undefined) {
        const run = w.runs.find((item) => item.chapter === 'c14' && item.hold?.id === approvalId && item.source === w.source);
        if (!run) return next(hitlError('run_not_found', 'No such approval in this workspace and mode.', 404));
        const hold = run.hold;
        if (hold.status === 'consumed') return next(hitlError('approval_consumed', 'The single approved retry was already consumed.', 409, run));
        if (hold.status === 'denied') return next(hitlError('approval_denied', 'The separate approver denied this action; it cannot be retried.', 409, run));
        if (hold.status === 'expired' || (hold.expiresAt && now().getTime() >= Date.parse(hold.expiresAt))) {
          hold.status = 'expired';
          return next(hitlError('approval_expired', 'The approval has expired; no retry was performed.', 409, run));
        }
        if (w.source === 'mock' && hold.status === 'pending') return next(hitlError('approval_pending', 'Jordan Lee must approve before the explicit retry.', 409, run));
        if (w.source === 'real' && !(hold.status === 'pending' && hold.retryable)) return next(hitlError('approval_not_pending', 'This external approval cannot be retried.', 409, run));
        if (w.source === 'mock' && hold.status !== 'approved') return next(hitlError('approval_not_pending', 'This approval cannot be retried.', 409, run));
        // Bind both modes to the original run and consume before dispatch. Any later failure is terminal for this grant.
        hold.status = 'consumed'; hold.consumedAt = now().toISOString(); hold.retryable = false;
        run.hold = hold;
        if (w.source === 'real') {
          try {
            const result = await realChapter('c14', req.body?.prompt || '', { approvalId }, { env, fetchImpl, realImpl });
            Object.assign(run, result, { id: run.id, createdAt: run.createdAt, startedAt: run.startedAt, endedAt: now().toISOString(), hops: [...run.hops, ...result.hops.map((hop) => ({ ...hop, n: run.hops.length + hop.n }))], hold: { ...result.hold, ...hold, id: hold.id, status: 'consumed', consumedAt: hold.consumedAt, retryable: false } });
            return res.json(run);
          } catch (error) { error.retryRun = run; throw error; }
        }
        run.hops.push({ n: run.hops.length + 1, kind: 'tool-dispatched', title: 'Serve the explicitly approved SearchIndexTool retry', label: 'Serve the approved retry once', from: 'gateway', to: 'mcp', verdict: 'ok', source: 'mock', mock: true, request: { method: 'POST', url: 'https://mcp.mock.invalid/SearchIndexTool', headers: {}, body: { name: 'SearchIndexTool', index: 'itineraries', id: 'ZRH-204', approvalId: hold.id } }, response: { status: 200, headers: {}, body: { indexed: true, itinerary: 'ZRH-204', synthetic: true } }, narrative: 'The single-use grant was consumed before this one explicit synthetic dispatch.', fact: 'synthetic result recorded' });
        run.endedAt = hold.consumedAt;
        run.text = 'Jordan Lee’s separate approval was consumed by this explicit retry. SearchIndexTool indexed ZRH-204 exactly once; another retry is refused.';
        run.decision = { outcome: 'PERMIT', text: 'One approved retry completed; the approval is now consumed.' };
        return res.json(run);
      }
      const chosenSettings = req.params.id === 'c14' ? { ...(req.body?.settings || {}), holdTtlMs: Number(env.AIC_HITL_TTL_MS) || 120_000, now: now().toISOString() } : req.body?.settings || {};
      const result = w.source === 'real' ? await realChapter(req.params.id, req.body?.prompt || '', chosenSettings, { env, fetchImpl, realImpl }) : mockChapter(req.params.id, chosenSettings);
      const endedAt = new Date().toISOString();
      const run = { ...result, ...(result.source === 'real' ? {} : { startedAt, endedAt }), id: randomUUID(), createdAt: endedAt };
      w.runs.push(run);
      res.json(run);
    } catch (error) {
      w.lastLiveError = { code: error.code || 'live_error', message: error.message };
      if (error.partial && error.erroredHop) {
        const failedHop = { ...error.erroredHop, verdict: 'info', at: error.erroredHop.at || now().toISOString(), response: error.erroredHop.response ?? null, narrative: error.message, fact: error.erroredHop.response ? 'The upstream returned an HTTP response but no valid MCP initialization result; no execution is claimed.' : 'The attempted upstream exchange failed; no HTTP response was captured.' };
        const partial = { ...error.partial, hops: [...error.partial.hops, failedHop], decision: { outcome: 'ERROR', text: `${error.message} Earlier exchanges are preserved; no later result is claimed.` } };
        const original = error.retryRun;
        if (original) {
          failedHop.n = partial.hops.length;
          Object.assign(original, partial, { id: original.id, createdAt: original.createdAt, startedAt: original.startedAt, endedAt: failedHop.at, hold: original.hold, hops: [...original.hops, ...partial.hops.map((hop) => ({ ...hop, n: original.hops.length + hop.n }))], runWarning: error.message });
          return res.json(original);
        }
        const run = { ...partial, id: randomUUID(), createdAt: failedHop.at, startedAt: partial.startedAt, endedAt: failedHop.at };
        w.runs.push(run);
        return res.json({ ...run, runWarning: error.message });
      }
      next(error);
    }
    finally { w.realRunning = false; }
  });
  app.post('/api/run/:id/approval', (req, res, next) => {
    const w = workspace(req); const run = w.runs.find((item) => item.id === req.params.id && item.chapter === 'c14');
    if (!run) return next(hitlError('run_not_found', 'No such run in this workspace and mode.', 404));
    if (run.source !== 'mock') return next(hitlError('external_approval_only', 'Real decisions belong to the external approver in the Privilege console or recorded approval channel, never to this lab.', 409));
    const { decision, approver, authLevel } = req.body || {};
    // Server time, not a caller's evidence timestamp, authorizes a decision. Tests inject the app clock.
    const at = now().toISOString();
    if (!['approve', 'deny'].includes(decision)) return next(hitlError('bad_decision', 'Decision must be approve or deny.', 400));
    if (typeof approver !== 'string' || !approver || !Number.isInteger(authLevel) || authLevel < 1 || authLevel > 3) return next(hitlError('bad_approver', 'Approver and an integer sign-in level from 1 to 3 are required.', 400));
    const hold = run.hold;
    if (hold.status === 'expired' || (hold.status === 'pending' && Date.parse(at) >= Date.parse(hold.expiresAt))) {
      hold.status = 'expired';
      return recordHitlRefusal(run, { code: 'approval_expired', reason: 'The approval request has expired; no decision or retry can execute it.', status: 409, approver, decision, at });
    }
    if (hold.status !== 'pending') return recordHitlRefusal(run, { code: 'approval_not_pending', reason: `The approval is already ${hold.status}; decisions are terminal and single-use.`, status: 409, approver, decision, at });
    const people = {
      'alex.morgan': { role: false, maxAuthLevel: 3 },
      'jordan.lee': { role: true, maxAuthLevel: 3 },
      'taylor.pat': { role: false, maxAuthLevel: 3 },
    };
    const person = people[approver];
    if (!person) return recordHitlRefusal(run, { code: 'approver_unknown', reason: 'The approver is not a person in this lab’s roster.', approver, decision, at });
    if (approver === hold.requester.id) return recordHitlRefusal(run, { code: 'self_approval', reason: 'The requester cannot approve their own call; Jordan Lee must decide separately.', approver, decision, at });
    if (!person.role) return recordHitlRefusal(run, { code: 'role_missing', reason: 'This person does not hold the required travel-approver role.', approver, decision, at });
    if (authLevel > person.maxAuthLevel || authLevel < hold.approver.minAuthLevel) return recordHitlRefusal(run, { code: 'auth_too_weak', reason: 'Jordan Lee’s decision requires push sign-in (level 2) or stronger.', approver, decision, at });
    hold.decidedBy = approver; hold.decidedAt = at; hold.authLevel = authLevel;
    if (decision === 'deny') {
      hold.status = 'denied'; run.text = 'Jordan Lee denied SearchIndexTool for ZRH-204. The action was not executed and cannot be retried.';
      run.decision = { outcome: 'DENY', text: 'Jordan Lee denied the held action; no tool dispatch occurred.' };
    } else {
      hold.status = 'approved'; run.text = 'Jordan Lee approved SearchIndexTool for ZRH-204 separately. The action is still held until you explicitly retry it once.';
      run.decision = { outcome: 'HOLD', text: 'Approved, not dispatched: use the explicit single-use retry.' };
    }
    run.hops.push({ n: run.hops.length + 1, kind: 'hitl-receipt', title: `Jordan Lee ${decision === 'approve' ? 'approved' : 'denied'} the held action`, label: 'Separate human decision', from: 'privilege', to: 'gateway', verdict: decision === 'approve' ? 'ok' : 'deny', source: 'mock', mock: true, request: { method: 'POST', url: 'https://privilege.mock.invalid/approval', headers: {}, body: { approvalRef: hold.id, approver, authLevel, decision } }, response: { status: 200, headers: {}, body: { approvalRef: hold.id, status: hold.status, decidedAt: at } }, narrative: `The separate eligible approver’s ${decision} decision is terminal. No action was dispatched by this decision.`, fact: 'synthetic human decision recorded' });
    run.endedAt = at;
    return res.json(run);
  });
  app.post('/api/chat', (req, res) => {
    const w = workspace(req); const { prompt, settings = {} } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 10240) return res.status(400).json({ error: 'bad_prompt', message: 'Type a prompt of 1 to 10,240 characters.' });
    const chapter = w.source === 'real' && ['c6', 'c7', 'c8'].includes(req.body?.chapter) ? DEFINITIONS.find((chapter) => chapter.id === req.body.chapter) : matchPrompt(prompt);
    return chapter ? res.json({ chapter: chapter.id, useCase: chapter.id, settings }) : res.json({ text: 'Choose one of the fourteen What to type prompts to see a named AI Control decision. I will not improvise a privileged action.' });
  });
  app.get('/api/observability', (_req, res) => res.json({ schema: 'run-observability/1', source: 'mock', events: [], note: 'The lab has not run yet.' }));
  app.get('/api/run/:id/evidence', async (req, res, next) => {
    try {
      const w = workspace(req); const run = w.runs.find((item) => item.id === req.params.id);
      if (!run) return res.status(404).json({ error: 'run_not_found', message: 'No such run in this workspace and mode.' });
      res.json({ source: w.source, trace: gatewayTrace(run), record: await runRecord(run) });
    } catch (error) { next(error); }
  });
  app.get('/api/shelf', (_req, res) => res.json({ shelfUrl: env.SHELF_URL || 'https://local.ping-devops.com:8443/' }));
  app.get('/api/run/:id/file', (req, res) => { const w = workspace(req); const run = w.runs.find((r) => r.id === req.params.id); if (!run) return res.status(404).json({ error: 'run_not_found', message: 'No such run.' }); return res.json(run); });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found', message: 'No such lab API route.' }));
  const dist = fileURLToPath(new URL('../../dist', import.meta.url));
  if (existsSync(dist)) { app.use(express.static(dist)); app.get('/{*splat}', (_req, res) => res.sendFile(`${dist}/index.html`)); }
  app.use((req, res) => res.status(404).type('text/plain').send('The web app has not been built. Run npm run build or npm start and Vite separately.'));
  app.use((error, _req, res, _next) => { const status = error.status || (error.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 500); res.status(status).json({ error: error.code || 'bad_request', message: status < 500 ? error.message : 'The lab could not handle the request.', ...(error.reason ? { reason: error.reason } : {}), ...(error.run ? { run: error.run } : {}) }); });
  return app;
}
