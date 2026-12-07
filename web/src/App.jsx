import { useCallback, useEffect, useRef, useState } from 'react';
import ConsumerViews from './agent-run/ConsumerViews.jsx';
import AgentColumn from './agent-run/AgentColumn.jsx';
import EvidenceColumn from './agent-run/EvidenceColumn.jsx';
import useRevealedHops from './agent-run/useRevealedHops.js';
import useChatResume from './agent-run/useChatResume.js';
import { nowOf } from './agent-run/nowLine.js';
import { governanceOf } from './agent-run/governance.js';
import ModeModal from './mode-modal/ModeModal.jsx';
import { applyFontSize } from './top-menu/TopMenu.jsx';
import JsonPane from './components/JsonPane.jsx';
import RunEvidence from './RunEvidence.jsx';
import { readView } from './story/StoryToggle.jsx';
import { labPrefKey, readPref } from './evidence/lanes.js';
import SITE, { PROMPTS } from './site.js';

const LAB_ID = 'ai-control';
const USER = 'alex.morgan';
const MODE_LINES = {
  mock: 'MOCK — all thirteen chapters, travel results, identities and controls are simulated. Nothing leaves this machine.',
  real: 'REAL — chapters with configured source-specific adapters call their named upstreams. Missing configuration stays disabled; never inferred from a Mock result.',
};
const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const settingsFor = (chapter, all) => chapter === 'c1' ? { door: all.door || 'all' }
  : chapter === 'c6' ? { ai_guard: all.ai_guard || 'on' }
  : chapter === 'c7' ? { account_number_action: all.account_number_action || 'block' } : {};
const request = async (path, options = {}) => {
  const response = await fetch(path, { headers: { Accept: 'application/json', ...(options.body ? { 'Content-Type': 'application/json' } : {}) }, ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || `The lab returned HTTP ${response.status}.`);
  return data;
};
const post = (path, body = {}) => request(path, { method: 'POST', body: JSON.stringify(body) });
const readChoice = (key, valid, fallback) => { try { const v = localStorage.getItem(key); return valid(v) ? v : fallback; } catch { return fallback; } };
import { useConsumerView } from './agent-run/consumerView.js';

function Agent({ prompts, ask, panel, ...props }) {
  const view = useConsumerView();
  return <AgentColumn {...props} panel={panel} chips={view?.consumer ? null : { label: 'What to type · one PingAir day', tryNext: false, items: prompts.map((p) => ({ id: p.id, text: p.verbatim, title: `${p.id.toUpperCase()} ${p.title}`, onPick: () => ask(p.verbatim, p) })) }} />;
}

function ChapterSettings({ chapter, source, settings, onChange, onRerun, busy = false, guardOff = false }) {
  const [open, setOpen] = useState(false);
  const close = useRef(null);
  useEffect(() => { if (open && window.matchMedia('(max-width: 600px)').matches) close.current?.focus(); }, [open]);
  if (!chapter) return null;
  const c6 = chapter.id === 'c6'; const c7 = chapter.id === 'c7'; const c1 = chapter.id === 'c1';
  if (!c6 && !c7 && !c1) return null;
  const realReadOnly = source === 'real' && (c6 || c7);
  return <section className="aic-settings" aria-label="Chapter controls">
    {c6 && guardOff && <p className="notice aic-guard-warning" data-tone="warn" role="status" data-testid="c6-guard-warning"><span className="notice__body"><strong>AI Guard prompt inspection · off.</strong> When disabled, requests pass through uninspected. Not recommended.</span></p>}
    <button type="button" className="aic-settings__toggle" aria-expanded={open} aria-controls="chapter-controls" data-testid="chapter-settings" onClick={() => setOpen((v) => !v)}>Chapter controls</button>
    {open && <div className="aic-settings__pop" id="chapter-controls">
      <button ref={close} type="button" className="aic-settings__close" aria-label="Close chapter controls" onClick={() => setOpen(false)}>×</button>
      <strong>{chapter.title}</strong>
      {c1 && <label>Door<select aria-label="MCP door" value={settings.door || 'all'} onChange={(e) => onChange({ ...settings, door: e.target.value })}><option value="all">Compare all three doors</option><option value="full">Full door</option><option value="limited">Limited door</option><option value="blocked">Blocked door</option></select></label>}
      {c6 && <><label className="aic-settings__check"><input type="checkbox" aria-label="Enable AI Guard" checked={settings.ai_guard !== 'off'} disabled={realReadOnly} onChange={(e) => onChange({ ...settings, ai_guard: e.target.checked ? 'on' : 'off' })} />Enable AI Guard</label><p>When disabled, requests pass through uninspected. Not recommended.</p></>}
      {c7 && <label>Account-number action<select aria-label="Account-number action" disabled={realReadOnly} value={settings.account_number_action || 'block'} onChange={(e) => onChange({ ...settings, account_number_action: e.target.value })}><option value="block">Block</option><option value="redact">Redact</option><option value="mask">Mask</option><option value="report">Report / log</option></select></label>}
      {realReadOnly && <p role="note">Real is a read-only configuration observation. This control is editable in Mock only. Run the chapter again to inspect its current configuration.</p>}
      {source === 'mock' && !realReadOnly && <button type="button" className="primary" data-testid="rerun-chapter" aria-disabled={busy ? 'true' : undefined} onClick={() => { if (!busy) { onRerun(); setOpen(false); } }}>Run with these settings</button>}
    </div>}
  </section>;
}

export default function App() {
  const [info, setInfo] = useState(null);
  const [modeError, setModeError] = useState('');
  const [storyOn, setStoryOn] = useState(() => readView(LAB_ID) === 'story');
  useEffect(() => { const update = (event) => setStoryOn(event.detail?.on === true); window.addEventListener('story:view', update); return () => window.removeEventListener('story:view', update); }, []);
  const [turns, setTurns] = useState([]);
  const [runs, setRuns] = useState({});
  const [turnRuns, setTurnRuns] = useState({});
  const [activeRunId, setActiveRunId] = useState(null);
  const [currentChapter, setCurrentChapter] = useState('c1');
  const [settings, setSettings] = useState({ door: 'all', ai_guard: 'on', account_number_action: 'block' });
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [theme, setTheme] = useState(() => readChoice('ai-control.theme', (v) => ['auto', 'light', 'dark'].includes(v), 'auto'));
  const [fontSize, setFontSize] = useState(() => readChoice('ai-control.font', (v) => ['S', 'M', 'L'].includes(v), 'M'));
  const generation = useRef(0);
  const turnsRef = useRef(turns); turnsRef.current = turns;
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const mode = info?.source || null;
  const modeKnown = info !== null;
  const [runRecordOn, setRunRecordOn] = useState(() => readPref(labPrefKey('cal.ev.record', LAB_ID), (value) => ['on', 'off'].includes(value), 'off') === 'on');
  const chapterInfo = info?.realByChapter?.find((c) => c.id === currentChapter);
  const activeRun = activeRunId ? runs[activeRunId] : null;
  const chapter = activeRun ? info?.realByChapter?.find((c) => c.id === activeRun.chapter) : chapterInfo;

  useEffect(() => {
    let live = true;
    request(`/api/info?door=${encodeURIComponent(settingsFor('c1', settingsRef.current).door)}`).then((data) => {
      if (!live) return;
      setInfo(data);
      if (data.source !== 'mock') {
        // A remembered Story is a UI preference only. Real stays Real and never replays its saved run.
        // Real gets no Story hook at all: a remembered preference cannot start or replay it.
        try { localStorage.setItem(`${LAB_ID}.story.view`, 'demo'); } catch { /* an unavailable store stays in memory */ }
      }
    }).catch((error) => { if (live) setModeError(`The lab mode is unavailable. ${error.message}`); });
    return () => { live = false; };
  }, [settings.door]);
  const refreshInfo = async () => request(`/api/info?door=${encodeURIComponent(settingsFor('c1', settingsRef.current).door)}`);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('ai-control.theme', theme); } catch { /* session-only */ }
  }, [theme]);
  useEffect(() => {
    applyFontSize(fontSize);
    try { localStorage.setItem('ai-control.font', fontSize); } catch { /* session-only */ }
  }, [fontSize]);

  useChatResume({ labId: LAB_ID, turns, setTurns, mode, modeKnown, rebuild: useCallback((turn) => {
    const original = turnsRef.current.find((item) => item.id === turn.id);
    execute(turn.ucId, turn.you, { existingId: turn.id, settings: settingsFor(turn.ucId, original?.settings || settingsRef.current) });
  }, []) }); // eslint-disable-line react-hooks/exhaustive-deps

  async function execute(id, text, { existingId = null, settings: chosenSettings = settings } = {}) {
    const localGeneration = generation.current;
    const turnId = existingId || newId();
    setCurrentChapter(id);
    if (!existingId) setTurns((old) => [...old, { id: turnId, ucId: id, you: text, settings: chosenSettings, working: true, status: 'working' }]);
    setBusy(true); setSelected(null);
    try {
      // This is the only route that starts a chapter. Neither a view switch nor a Real reload calls it.
      // A Mock reload rebuilds exactly once in the pinned hook; no extra replay or run fetch is needed.
      const result = await post(`/api/run/${id}`, { prompt: text, settings: settingsFor(id, chosenSettings) });
      if (generation.current !== localGeneration) return;
      setRuns((old) => ({ ...old, [result.id]: { ...result, fresh: true } }));
      setTurnRuns((old) => ({ ...old, [turnId]: result.id }));
      setActiveRunId(result.id);
      if (result.runWarning) setModeError(`The run is incomplete. ${result.runWarning} Earlier refusals remain visible in Evidence.`);
      setTurns((old) => old.map((t) => t.id === turnId ? { ...t, working: false, status: result.runWarning ? 'error' : 'done', text: result.runWarning ? `The chapter is incomplete: ${result.runWarning} Open Evidence to inspect the preserved earlier exchanges.` : result.text, outcome: result.decision?.outcome, governance: governanceOf(result.hops), steps: result.hops } : t));
    } catch (error) {
      if (generation.current !== localGeneration) return;
      setTurns((old) => old.map((t) => t.id === turnId ? { ...t, working: false, status: 'error', text: `The chapter could not run: ${error.message}` } : t));
    } finally { if (generation.current === localGeneration) setBusy(false); }
  }
  async function ask(text, knownPrompt = null) {
    if (busy || !modeKnown) return;
    const hit = knownPrompt || PROMPTS.find((p) => p.text === String(text).trim());
    if (mode !== 'mock' && !info?.realByChapter?.find((c) => c.id === (hit?.id || currentChapter))?.realAvailable) {
      const c = info?.realByChapter?.find((item) => item.id === (hit?.id || currentChapter));
      setTurns((old) => [...old, { id: newId(), you: text, status: 'refused', text: `Real is unavailable for ${c?.id?.toUpperCase() || 'this chapter'}. ${c?.blocked ? `BLOCKED: ${c.blocked}.` : `Configure ${(c?.realMissing || []).join(', ')}.`}` }]);
      setActiveRunId(null);
      return;
    }
    if (hit) return execute(hit.id, hit.text);
    // Hostile, arbitrary and long text is not a hidden privileged request. No Mock network call or chapter run.
    const id = newId();
    setTurns((old) => [...old, { id, you: text, status: 'nomatch', text: 'Choose one of the thirteen What to type prompts to see a named AI Control decision. I will not improvise a privileged action.' }]);
    setActiveRunId(null);
  }
  const live = useRevealedHops({ hops: activeRun?.hops || [], runKey: activeRunId || '', animate: Boolean(activeRun?.fresh) });
  const working = busy || live.playing;
  const visibleTurns = turns.map((t) => ({ ...t, working: t.working || (turnRuns[t.id] === activeRunId && live.playing) }));
  const startOver = () => {
    if (visibleTurns.some((t) => t.working)) return;
    generation.current += 1;
    setTurns([]); setRuns({}); setTurnRuns({}); setActiveRunId(null); setSelected(null);
  };
  const chooseMode = async (next) => {
    const previous = info;
    setModeError('');
    generation.current += 1;
    setInfo(null); setBusy(false); setTurns([]); setRuns({}); setTurnRuns({}); setActiveRunId(null); setSelected(null);
    if (next !== 'mock') { try { localStorage.setItem(`${LAB_ID}.story.view`, 'demo'); } catch { /* retain no Real Story preference */ } }
    try { await post(`/api/mode?door=${encodeURIComponent(settingsFor('c1', settingsRef.current).door)}`, { source: next }); setInfo(await request(`/api/info?door=${encodeURIComponent(settingsFor('c1', settingsRef.current).door)}`)); }
    catch (error) { setInfo(previous); setModeError(error.message); }
  };
  const realHint = info?.realAvailable ? 'Real calls only the selected chapter’s configured upstream. Missing or blocked chapters return evidence, not a simulated success.' : `Real is not configured. Mock keeps working. Missing settings: ${(info?.realMissing || []).join(', ')}`;
  // Run record preference and the pinned toggle stay in lock-step through native click and keyboard activation.
  const prompts = PROMPTS.map((p) => ({ ...p, verbatim: p.text }));
  const evidence = <div onClickCapture={(event) => { const button = event.target.closest('[data-testid="toggle-run-record"]'); if (button) setRunRecordOn(button.getAttribute('aria-pressed') !== 'true'); }}><EvidenceColumn labId={LAB_ID} hops={activeRun?.hops || []} shown={live.shown} selected={selected} onSelect={(n) => setSelected(n)} onCloseDetail={() => setSelected(null)} decision={busy ? null : activeRun?.decision} started={Boolean(activeRun)} working={working} JsonView={JsonPane} runKey={activeRunId || ''} onReplay={live.replay} onSkip={live.skip} saveTurns={turns.filter((t) => turnRuns[t.id] === activeRunId)} stale={!busy && turns.length > 0 && !activeRun ? 'empty' : false}
    lead={<div className="aic-evidence-lead">{activeRun && <p><strong>{activeRun.title}</strong> · {activeRun.control}</p>}{activeRun?.goDeeper && <a href={activeRun.goDeeper} target="_blank" rel="noreferrer">Go deeper: {chapter?.sourceLab || 'source lab'} ↗</a>}</div>}><RunEvidence run={activeRun} source={mode} enabled={runRecordOn} runRecordOn={runRecordOn} /></EvidenceColumn></div>;
  const agent = <Agent prompts={prompts} ask={ask} agent={{ initials: 'PA', name: 'Personal agent', actingFor: 'Alex Morgan' }} status={busy ? 'running' : activeRun?.decision?.outcome === 'DENY' ? 'refused' : 'ready'} now={nowOf(live)} turns={visibleTurns} live={live} scrollKey={turns.length}
    chips={{ label: 'What to type · one PingAir day', tryNext: false, items: prompts.map((p) => ({ id: p.id, text: p.verbatim, title: p.text, onPick: () => ask(p.verbatim, p) })) }}
    composer={{ kind: 'chat', onSubmit: ask, running: busy, maxLength: 10240, placeholder: 'Choose a chapter prompt or ask your travel assistant…' }} panel={<ChapterSettings chapter={{ id: currentChapter, title: info?.realByChapter?.find((c) => c.id === currentChapter)?.title || 'MCP: allow all, allow some, block' }} source={mode} guardOff={currentChapter === 'c6' && activeRun?.chapter === 'c6' && turns.some((turn) => turnRuns[turn.id] === activeRunId && turn.ucId === 'c6' && turn.settings?.ai_guard === 'off' && turn.status === 'done' && activeRun?.hops?.some((hop) => hop.kind === 'guard-check' && hop.response?.body?.action === 'uninspected'))} settings={settings} onChange={setSettings} busy={busy} onRerun={() => { const p = PROMPTS.find((item) => item.id === currentChapter); if (p) ask(p.text, p); }} />} />;
  return <>
    <ConsumerViews labId={LAB_ID} site={SITE} user={USER} prompts={prompts} busy={busy || !modeKnown} onAsk={ask} agent={agent}
      shellBar={{ brand: { mark: 'PA', name: 'AI Control · PingAir', href: '#' }, mode: { value: mode || 'mock', onChange: chooseMode, realAvailable: info?.realAvailable === true, realHint }, theme: { value: theme, onChange: setTheme }, fontSize: { value: fontSize, onChange: setFontSize }, onReset: () => { if (window.confirm('Reset the lab? This clears the conversation and its shown evidence.')) startOver(); }, version: `v${info?.version || '0.1.0'}` }}
      layoutProps={{ onStartOver: startOver, denyHeld: async () => false, heldAt: 'the configured AI Control product', evidence }}
      details={(slot) => <main className="work page aic-work" id="main"><h1 className="sr-only">One PingAir day: agent and evidence</h1>{slot}</main>}
      story={mode === 'mock' ? { runHops: () => activeRun?.hops || [], held: false, answerHold: () => false, mode, modeKnown } : null}
      overlays={<><ModeModal mode={mode} storageKey="aic-mode" lines={MODE_LINES} suppress={mode === 'mock' && storyOn} />{modeError && <p className="notice aic-mode-error" role="alert">{modeError}</p>}</>} />
  </>;
}
