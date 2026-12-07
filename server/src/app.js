import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { installNetguard } from './netguard.js';
const require = createRequire(import.meta.url);
const SITE_PROMPTS = require('../../web/src/site.js').PROMPTS;
const SITE = { story: { header: 'AI Control: one PingAir day', lead: 'One personal assistant. Thirteen clear boundaries across one travel day.' } };
import { defaultAllowedHosts, hostGuard, writeGuard } from './guards.js';
import { REAL_SETTING_NAMES, CHAPTERS, DEFINITIONS, chapterMetadata, matchPrompt, mockChapter, realChapter } from './chapters/index.js';
import { storyRoute } from './storyRoute.js';
import { runRecord, gatewayTrace } from './runEvidence.js';

export const PORT = 7854;
export const VERSION = '0.1.0';
const workspaces = new Map();
function workspace(req) {
  const id = req.headers['x-workspace-id'] || 'default';
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(id)) throw Object.assign(new Error('Workspace ids contain only letters, digits, dot, underscore and dash.'), { status: 400, code: 'bad_workspace' });
  if (!workspaces.has(id)) workspaces.set(id, { source: 'mock', runs: [], realRunning: false });
  return workspaces.get(id);
}
export function createApp({ env = process.env, fetchImpl = globalThis.fetch, realImpl } = {}) {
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
    if (!CHAPTERS.some((chapter) => chapter.id === req.params.id)) return next(Object.assign(new Error('Choose c1 through c13.'), { status: 404, code: 'unknown_chapter' }));
    if (req.body?.settings && (typeof req.body.settings !== 'object' || Array.isArray(req.body.settings))) return res.status(400).json({ error: 'bad_settings', message: 'Settings must be a JSON object.' });
    if (w.source === 'real') w.realRunning = true;
    try {
      const startedAt = new Date().toISOString();
      const result = w.source === 'real' ? await realChapter(req.params.id, req.body?.prompt || '', req.body?.settings || {}, { env, fetchImpl, realImpl }) : mockChapter(req.params.id, req.body?.settings || {});
      const endedAt = new Date().toISOString();
      const run = { ...result, ...(result.source === 'real' ? {} : { startedAt, endedAt }), id: randomUUID(), createdAt: endedAt };
      w.runs.push(run);
      res.json(run);
    } catch (error) {
      w.lastLiveError = { code: error.code || 'live_error', message: error.message };
      if (error.partial && error.erroredHop) {
        const failedHop = { ...error.erroredHop, verdict: 'info', at: new Date().toISOString(), response: { status: null, headers: {}, body: { error: error.code || 'live_error' } }, narrative: error.message, fact: 'The attempted upstream exchange failed; no HTTP response was captured.' };
        const partial = { ...error.partial, hops: [...error.partial.hops, failedHop], decision: { outcome: 'ERROR', text: `${error.message} Earlier exchanges are preserved; no later result is claimed.` } };
        const run = { ...partial, id: randomUUID(), createdAt: failedHop.at, startedAt: partial.startedAt, endedAt: failedHop.at };
        w.runs.push(run);
        return res.json({ ...run, runWarning: error.message });
      }
      next(error);
    }
    finally { w.realRunning = false; }
  });
  app.post('/api/chat', (req, res) => {
    const w = workspace(req); const { prompt, settings = {} } = req.body ?? {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 10240) return res.status(400).json({ error: 'bad_prompt', message: 'Type a prompt of 1 to 10,240 characters.' });
    const chapter = w.source === 'real' && ['c6', 'c7', 'c8'].includes(req.body?.chapter) ? DEFINITIONS.find((chapter) => chapter.id === req.body.chapter) : matchPrompt(prompt);
    return chapter ? res.json({ chapter: chapter.id, useCase: chapter.id, settings }) : res.json({ text: 'Choose one of the thirteen What to type prompts to see a named AI Control decision. I will not improvise a privileged action.' });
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
  app.use((error, _req, res, _next) => { const status = error.status || (error.type === 'entity.too.large' ? 413 : error instanceof SyntaxError ? 400 : 500); res.status(status).json({ error: error.code || 'bad_request', message: status < 500 ? error.message : 'The lab could not handle the request.' }); });
  return app;
}
