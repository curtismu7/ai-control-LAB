import { isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import ConsoleViews, { nextConsoleStep } from './agent-run/ConsoleViews.jsx';
import AgentColumn from './agent-run/AgentColumn.jsx';
import ShellBar from './top-menu/ShellBar.jsx';
import EvidenceColumn from './agent-run/EvidenceColumn.jsx';
import { PING_AIR_GRAPH, reconcilePingAirActors } from './pingAirGraph.js';
import useRevealedHops from './agent-run/useRevealedHops.js';
import useChatResume from './agent-run/useChatResume.js';
import { nowOf } from './agent-run/nowLine.js';
import { runGovernance } from './runGovernance.js';
import ModeModal from './mode-modal/ModeModal.jsx';
import { applyFontSize } from './top-menu/TopMenu.jsx';
import JsonPane from './components/JsonPane.jsx';
import RunEvidence, { useRunEvidence } from './RunEvidence.jsx';
import { request, post } from './api.js';
import C14Approval from './C14Approval.jsx';
import { readView } from './story/StoryToggle.jsx';
import useAutoStory from './story/useAutoStory.js';
import { loadChat, saveChat } from './agent-run/chatResume.js';
import { ConsoleStoryApi, STORY_SITE } from './storySite.js';
function SharedRunRecord({ evidence, source, enabled }) {
  return <RunEvidence evidence={evidence} source={source} enabled={enabled} runRecordOn={enabled} />;
}

const LAB_ID = 'ai-control';
const USER = 'alex.morgan';
const MODE_LINES = {
  mock: 'MOCK — all fourteen chapters, travel results, identities and controls are simulated. Nothing leaves this machine.',
  real: 'REAL — chapters with configured source-specific adapters call their named upstreams. Missing configuration stays disabled; never inferred from a Mock result.',
};
const CONSOLE_INTRO = {
  title: 'AI Control: one PingAir day',
  summary: 'Ask Alex Morgan’s travel assistant for one synthetic trip. Inspect the recorded agent-to-gateway policy checks, tool calls and redacted evidence as the run unfolds.',
  steps: [
    { label: 'Choose a chapter', text: 'Select one of fourteen grouped presets, or type its exact prompt and press Send.' },
    { label: 'The agent requests tools', text: 'The assistant sends the selected travel request through the lab’s configured agent-to-gateway and gateway-to-tool connections.' },
    { label: 'Controls decide', text: 'MCP doors, identity and intent checks, AI Guard, DLP and human approval report the decision this run actually reached.' },
    { label: 'Inspect the evidence', text: 'Open Agent activity, tokens or Show details for redacted requests, responses and the same run’s five Evidence views.' },
  ],
  apis: [
    { term: 'C1 — MCP JSON-RPC',
      description: 'Authenticate with the agent key; initialize, notify, and discover tools before calling the discovered write tool.',
      example: 'POST https://gateway.example/lab-aicontrol-full/mcp\nAuthorization: Bearer <agent key>\nContent-Type: application/json\n{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"ai-control-lab","version":"0.1.0"}}}\nPOST https://gateway.example/lab-aicontrol-full/mcp\nAuthorization: Bearer <agent key>\nMcp-Session-Id: <session id>\nMcp-Protocol-Version: 2025-06-18\nContent-Type: application/json\n{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}\nPOST https://gateway.example/lab-aicontrol-full/mcp\nAuthorization: Bearer <agent key>\nMcp-Session-Id: <session id>\nMcp-Protocol-Version: 2025-06-18\nContent-Type: application/json\n{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}\nPOST https://gateway.example/lab-aicontrol-full/mcp\nAuthorization: Bearer <agent key>\nMcp-Session-Id: <session id>\nMcp-Protocol-Version: 2025-06-18\nContent-Type: application/json\n{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"book-trip","arguments":{}}}' },
    { term: 'C4 — workload identity token and MCP discovery',
      description: 'Authenticate with Basic <client id>:<client secret>; the audience parameter defaults to audience and can be configured, or omitted with WI_REAL_AUDIENCE_PARAM=none. Discover the mapped door with the returned JWT.',
      example: 'POST https://pf.example/as/token.oauth2\nAuthorization: Basic <base64(client id:client secret)>\nContent-Type: application/x-www-form-urlencoded\ngrant_type=client_credentials&scope=opensearch%3Aread+whoami%3Aread&audience=https%3A%2F%2Fgateway.example%2Flab-pftoken-full%2Fmcp\nPOST https://gateway.example/lab-pftoken-full/mcp\nAuthorization: Bearer <workload JWT>\nContent-Type: application/json\n{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' },
    { term: 'C14 — held MCP tool call',
      description: 'The exact SearchIndexTool call returns a pending_approval error and an instruction_id; the tool stays held while a person decides separately.',
      example: 'POST https://gateway.example/opensearch-hitl2/mcp\nAuthorization: Bearer <agent key>\nMcp-Session-Id: <session id>\nMcp-Protocol-Version: 2025-06-18\nContent-Type: application/json\n{"jsonrpc":"2.0","method":"tools/call","params":{"name":"SearchIndexTool","arguments":{"index":"itineraries","id":"ZRH-204"}}} → HTTP 403 { error: { code: -32600, data: { status: "pending_approval", instruction_id: "<approval id>" } } }' },
    { term: 'C14 — explicit single-use retry',
      description: 'Retry the same tools/call with the person’s approval id in the header; consume that approval once, never replay it.',
      example: 'POST https://gateway.example/opensearch-hitl2/mcp\nAuthorization: Bearer <agent key>\nMcp-Session-Id: <session id>\nMcp-Protocol-Version: 2025-06-18\nx-procyon-approval-id: <approval id>\nContent-Type: application/json\n{"jsonrpc":"2.0","method":"tools/call","params":{"name":"SearchIndexTool","arguments":{"index":"itineraries","id":"ZRH-204"}}}' },
  ],
};
const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const settingsFor = (chapter, all) => chapter === 'c1' ? { door: all.door || 'all' }
  : chapter === 'c6' ? { ai_guard: all.ai_guard || 'on' }
  : chapter === 'c7' ? { account_number_action: all.account_number_action || 'block' } : {};
const readChoice = (key, valid, fallback) => { try { const v = localStorage.getItem(key); return valid(v) ? v : fallback; } catch { return fallback; } };
const C14_KEY = 'ai-control.c14.turns';
const C14_ID = /^run-c14(?:-[A-Za-z0-9._-]+)?$/;
// Live turn ids are deliberately absent from the kit's slim storage. Pair in conversation order;
// after reload the same positions get stable restored-N turn ids. Never re-index after a failed read.
function c14History(retainedTurns, runIds) {
  saveChat(LAB_ID, retainedTurns);
  const count = loadChat(LAB_ID).filter((turn) => turn.ucId === 'c14').length;
  return runIds.slice(-count).map((runId, index) => ({ runId, index }));
}
function ControlledStoryToggle({ value, onChange }) {
  if (!onChange) return null;
  return <div className="story-toggle" role="group" aria-label="Demo or Story" data-testid="story-toggle">
    {[['demo', 'Demo'], ['story', 'Story']].map(([id, label]) => <button key={id} type="button" aria-pressed={value === id} data-testid={`story-toggle-${id}`} onClick={() => onChange(id)}>{label}</button>)}
  </div>;
}

const PROMPT_LABEL = 'Choose a chapter prompt';
const promptGroups = (prompts) => Object.values(prompts.reduce((groups, prompt) => {
  const group = prompt.category || 'Chapters';
  (groups[group] ||= { label: group, items: [] }).items.push({ id: prompt.id, text: prompt.text, title: prompt.title });
  return groups;
}, {}));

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
      {source === 'mock' && !realReadOnly && <button type="button" className="aic-settings__run" data-testid="rerun-chapter" aria-disabled={busy ? 'true' : undefined} onClick={() => { if (!busy) { onRerun(); setOpen(false); } }}>Run with these settings</button>}
    </div>}
  </section>;
}

export default function App() {
  const [info, setInfo] = useState(null);
  const prompts = (info?.promptGroups || []).flatMap((group) => group.items.map((prompt) => ({ ...prompt, category: group.label })));
  const [modeError, setModeError] = useState('');
  const [storyOn, setStoryOn] = useState(() => readView(LAB_ID) === 'story');
  useEffect(() => { const update = (event) => setStoryOn(event.detail?.on === true); window.addEventListener('story:view', update); return () => window.removeEventListener('story:view', update); }, []);
  const [consoleShell, setConsoleShell] = useState({ view: 'console', extra: null });
  const consoleView = consoleShell.view;
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState([]);
  const [runs, setRuns] = useState({});
  const [turnRuns, setTurnRuns] = useState({});
  const turnRunsRef = useRef(turnRuns); turnRunsRef.current = turnRuns;
  const [activeRunId, setActiveRunId] = useState(null);
  const [currentChapter, setCurrentChapter] = useState('c1');
  const [settings, setSettings] = useState({ door: 'all', ai_guard: 'on', account_number_action: 'block' });
  const [busy, setBusy] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const decisionInFlight = useRef(false);
  const [decisionError, setDecisionError] = useState('');
  const [restoreError, setRestoreError] = useState('');
  const [selected, setSelected] = useState(null);
  const [theme, setTheme] = useState(() => readChoice('ai-control.theme', (v) => ['auto', 'light', 'dark'].includes(v), 'auto'));
  const [fontSize, setFontSize] = useState(() => readChoice('ai-control.font', (v) => ['S', 'M', 'L'].includes(v), 'M'));
  const generation = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const turnsRef = useRef(turns); turnsRef.current = turns;
  const operations = useRef(new Set());
  useEffect(() => () => operations.current.clear(), []);
  const retainedTurns = turns; // evaluate the kit's retention on the current, not previous-commit, turns
  const settingsRef = useRef(settings); settingsRef.current = settings;
  const mode = info?.source || null;
  const modeKnown = info !== null;
  const [runRecordOn, setRunRecordOn] = useState(false);
  const evidenceObserver = useRef(null);
  // Observe the canonical control's public state, including its remembered initial state; its private preference stays kit-owned.
  const evidenceRef = useCallback((root) => {
    evidenceObserver.current?.disconnect();
    if (!root || typeof MutationObserver === 'undefined') return;
    const sync = () => setRunRecordOn(root.querySelector('[data-testid="toggle-run-record"]')?.getAttribute('aria-pressed') === 'true');
    sync();
    evidenceObserver.current = new MutationObserver(sync);
    evidenceObserver.current.observe(root, { attributes: true, attributeFilter: ['aria-pressed'], childList: true, subtree: true });
  }, []);
  useEffect(() => () => evidenceObserver.current?.disconnect(), []);
  const chapterInfo = info?.realByChapter?.find((c) => c.id === currentChapter);
  const activeRun = activeRunId ? runs[activeRunId] : null;
  const runEvidence = useRunEvidence(activeRun, activeRun?.source || mode);
  // Original Real response hops may retain adapter evidence needed server-side to discover tokens.
  // Only the separately prepared, redacted hop collection reaches browser evidence views.
  const evidenceHops = activeRun?.source === 'real'
    ? (runEvidence.id === activeRun.id && Array.isArray(runEvidence.data?.hops) ? runEvidence.data.hops : [])
    : activeRun?.hops || [];
  // Details' pinned TokensView discovers decoded {header, payload} objects in hops. Reuse only
  // those server-prepared safe fields; keep each token distinct even when first seen on one hop.
  const preparedTokens = activeRun && runEvidence.id === activeRun.id ? runEvidence.data?.tokens || [] : [];
  const displayEvidence = reconcilePingAirActors(evidenceHops);
  const detailEvidenceHops = displayEvidence.hops.map((hop) => {
    const tokens = preparedTokens.filter((token) => token.header && token.payload && token.seen?.[0]?.n === hop.n);
    return tokens.length ? { ...hop, response: { ...hop.response, preparedTokens: Object.fromEntries(tokens.map((token, index) => [`token${index + 1}`, { header: token.header, payload: token.payload }])) } } : hop;
  });

  const chapter = activeRun ? info?.realByChapter?.find((c) => c.id === activeRun.chapter) : chapterInfo;
  const restoredC14 = useRef(false);
  const restoringC14 = useRef(true);

  useChatResume({ labId: LAB_ID, turns, setTurns, mode, modeKnown, rebuild: useCallback((turn) => {
    if (turn.ucId === 'c14') return;
    const original = turnsRef.current.find((item) => item.id === turn.id);
    execute(turn.ucId, turn.you, { existingId: turn.id, settings: settingsFor(turn.ucId, original?.settings || settingsRef.current) });
  }, []) }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (restoringC14.current) return;
    try {
      if (!turns.length && !activeRun) {
        sessionStorage.removeItem('ai-control.c14.run'); sessionStorage.removeItem(C14_KEY);
        return;
      }
      if (activeRun?.chapter === 'c14' && C14_ID.test(activeRun.id)) sessionStorage.setItem('ai-control.c14.run', activeRun.id);
      const ordered = turnsRef.current.filter((turn) => turn.ucId === 'c14').map((turn) => turnRuns[turn.id]).filter((id) => C14_ID.test(id || ''));
      // Match the kit's retained conversation, including its 32 KB trimming, rather than an independent unbounded history.
      const history = c14History(retainedTurns, ordered);
      // Shared saveChat/loadChat apply the kit's same retention; no transcript turn is invented for active evidence.
      sessionStorage.setItem(C14_KEY, JSON.stringify(history.map((link) => link.runId)));
    } catch { /* in-memory only */ }
  }, [activeRun, turnRuns, turns, modeKnown, mode]);
  useEffect(() => {
    if (restoredC14.current || !modeKnown || !mode) return;
    restoredC14.current = true;
    let live = true;
    const restoreGeneration = generation.current;
    const current = () => live && generation.current === restoreGeneration;
    let id = null;
    try { id = sessionStorage.getItem('ai-control.c14.run'); } catch { restoringC14.current = false; return; }
    if (!id || !C14_ID.test(id)) {
      setRestoreError('');
      restoringC14.current = false;
      if (id) try { sessionStorage.removeItem('ai-control.c14.run'); sessionStorage.removeItem(C14_KEY); } catch { /* in-memory only */ }
      return;
    }
    setRestoreError('The saved C14 run is being restored; no action will be replayed.');
    request(`/api/run/${encodeURIComponent(id)}/file`).then(async (run) => {
      if (!current()) return;
      if (run.chapter !== 'c14' || run.source !== mode) throw new Error('The saved C14 run is not available in this mode.');
      let savedIds = [];
      try { savedIds = JSON.parse(sessionStorage.getItem('ai-control.c14.turns') || '[]'); } catch { /* the active safe run id remains readable */ }
      savedIds = [...new Set([...savedIds, run.id])].filter((item) => typeof item === 'string' && C14_ID.test(item));
      const currentTurns = turnsRef.current;
      const pairs = c14History(currentTurns, savedIds);
      // Requests keep their turn through failures and mode mismatches; retained IDs include unavailable runs.
      const history = await Promise.all(pairs.map(async (pair) => ({ ...pair, saved: pair.runId === run.id ? run : await request(`/api/run/${encodeURIComponent(pair.runId)}/file`).catch(() => null) })));
      if (!current()) return;
      const links = history.filter((link) => link.saved?.chapter === 'c14' && link.saved.source === mode && link.saved.id === link.runId).map((link) => ({ ...link, run: link.saved, turnId: currentTurns.filter((item) => item.ucId === 'c14')[link.index]?.id })).filter((link) => link.turnId);
      setRuns((old) => ({ ...old, ...Object.fromEntries(links.map((link) => [link.run.id, { ...link.run, ...(link.run.hold?.status && link.run.hold.status !== 'pending' ? { decisionResolved: true } : {}) }])) }));
      setTurnRuns((old) => ({ ...old, ...Object.fromEntries(links.map((link) => [link.turnId, link.run.id])) }));
      // Only safe run ids are saved. GET supplies actual recorded evidence; no held call ever automatically replays.
      setTurns((old) => old.map((turn) => {
        const link = links.find((item) => item.turnId === turn.id);
        return link ? { ...turn, working: false, status: link.run.runWarning ? 'error' : 'done', text: link.run.runWarning ? `The chapter is incomplete: ${link.run.runWarning} Open Evidence to inspect the preserved earlier exchanges.` : link.run.text, outcome: link.run.decision?.outcome, steps: link.run.source === 'real' ? [] : link.run.hops, governance: runGovernance(link.run) } : turn;
      }));
      const latest = links.findLast((link) => link.run.id === run.id) || links.at(-1);
      if (latest) { setActiveRunId(latest.run.id); setCurrentChapter('c14'); }
      // Its chat turn may have been trimmed. The saved active run still restores read-only evidence, without inventing another transcript turn.
      if (!links.some((link) => link.run.id === run.id)) {
        setRuns((old) => ({ ...old, [run.id]: { ...run, ...(run.hold?.status && run.hold.status !== 'pending' ? { decisionResolved: true } : {}) } }));
        setActiveRunId(run.id); setCurrentChapter('c14');
      }
      try {
        const retained = [...new Set([...pairs.map((link) => link.runId), run.id])].filter((id) => C14_ID.test(id));
        sessionStorage.setItem(C14_KEY, JSON.stringify(retained));
      } catch { /* in-memory only */ }
      setDecisionError(''); setRestoreError('');
      if (run.runWarning) setModeError(`The run is incomplete. ${run.runWarning} Earlier refusals remain visible in Evidence.`);
      restoringC14.current = false;
    }).catch(() => {
      if (!current()) return;
      setDecisionError(''); setRestoreError('The saved C14 run is unavailable. No run, approval or action was replayed.');
      try { sessionStorage.removeItem('ai-control.c14.run'); sessionStorage.removeItem('ai-control.c14.turns'); } catch { /* ignore storage */ }
      restoringC14.current = false;
    });
    return () => { live = false; };
  }, [modeKnown, mode]);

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
      setRuns((old) => ({ ...old, [result.id]: { ...result, fresh: true, ...(result.chapter === 'c14' && result.hold?.status && result.hold.status !== 'pending' ? { decisionResolved: true } : {}) } }));
      setTurnRuns((old) => ({ ...old, [turnId]: result.id }));
      setActiveRunId(result.id);
      if (result.runWarning) setModeError(`The run is incomplete. ${result.runWarning} Earlier refusals remain visible in Evidence.`);
      setTurns((old) => old.map((t) => t.id === turnId ? { ...t, working: false, status: result.runWarning ? 'error' : 'done', text: result.runWarning ? `The chapter is incomplete: ${result.runWarning} Open Evidence to inspect the preserved earlier exchanges.` : result.text, outcome: result.decision?.outcome, governance: runGovernance(result), steps: result.source === 'real' ? [] : result.hops } : t));
    } catch (error) {
      if (generation.current !== localGeneration) return;
      setTurns((old) => old.map((t) => t.id === turnId ? { ...t, working: false, status: 'error', text: `The chapter could not run: ${error.message}` } : t));
    } finally { if (generation.current === localGeneration) setBusy(false); }
  }
  function acceptHitlRun(run, turnId = null) {
    const linkedTurn = turnId || Object.entries(turnRunsRef.current).find(([, runId]) => runId === run.id)?.[0];
    setRuns((old) => ({ ...old, [run.id]: { ...run, ...(run.chapter === 'c14' && run.hold?.status && run.hold.status !== 'pending' ? { decisionResolved: true } : {}) } })); setActiveRunId(run.id); setSelected(null);
    setDecisionError('');
    if (run.runWarning) setModeError(`The run is incomplete. ${run.runWarning} Earlier refusals remain visible in Evidence.`);
    if (linkedTurn) setTurns((old) => old.map((turn) => turn.id === linkedTurn ? { ...turn, working: false, status: run.runWarning ? 'error' : 'done', text: run.runWarning ? `The chapter is incomplete: ${run.runWarning} Open Evidence to inspect the preserved earlier exchanges.` : run.text, outcome: run.decision?.outcome, governance: runGovernance(run), steps: run.source === 'real' ? [] : run.hops } : turn));
  }
  async function decideC14(decision) {
    if (busy || decisionInFlight.current || activeRun?.chapter !== 'c14' || !C14_ID.test(activeRun.id) || activeRun.hold?.status !== 'pending' || activeRun.source !== 'mock') return;
    const operation = {};
    decisionInFlight.current = operation;
    operations.current.add(operation);
    const localGeneration = generation.current;
    const current = () => mounted.current && generation.current === localGeneration;
    setDecisionBusy(true); setDecisionError('');
    try {
      const run = await post(`/api/run/${encodeURIComponent(activeRun.id)}/approval`, { decision, approver: 'jordan.lee', authLevel: 2 });
      if (current()) acceptHitlRun(run);
    } catch (error) {
      if (!current()) return;
      if (error.run) acceptHitlRun(error.run);
      setDecisionError(error.reason || error.message);
    } finally {
      operations.current.delete(operation);
      if (decisionInFlight.current === operation) decisionInFlight.current = false;
      if (current()) setDecisionBusy(false);
    }
  }
  async function retryC14(approvalId) {
    const retryable = activeRun?.source === 'mock' ? activeRun.hold?.status === 'approved' && activeRun.hops.some((hop) => hop.kind === 'hitl-receipt' && hop.verdict === 'ok') : activeRun?.hold?.retryable === true;
    if (busy || decisionInFlight.current || activeRun?.chapter !== 'c14' || !C14_ID.test(activeRun.id) || !retryable || approvalId !== activeRun.hold?.id) return;
    const operation = {};
    decisionInFlight.current = operation;
    operations.current.add(operation);
    const localGeneration = generation.current;
    const current = () => mounted.current && generation.current === localGeneration;
    setDecisionBusy(true); setDecisionError('');
    try {
      const run = await post('/api/run/c14', { prompt: prompts.find((item) => item.id === 'c14').text, settings: {}, approvalId });
      if (current()) acceptHitlRun(run);
    } catch (error) {
      if (!current()) return;
      if (error.run) acceptHitlRun(error.run);
      setDecisionError(error.reason || error.message);
    } finally {
      operations.current.delete(operation);
      if (decisionInFlight.current === operation) decisionInFlight.current = false;
      if (current()) setDecisionBusy(false);
    }
  }
  // Approve returns the still-held run (hop 4), never its later retry fixture (hop 3).
  // The explicit POST carrying approvalId is the only operation that consumes that grant.
  const awaitingC14Retry = mode === 'mock' && activeRun?.chapter === 'c14' && activeRun.hold?.status === 'approved';
  async function ask(text, knownPrompt = null) {
    if (busy || decisionBusy || decisionInFlight.current || !modeKnown || awaitingC14Retry) return;
    const hit = knownPrompt || prompts.find((p) => p.text === String(text).trim());
    if (mode !== 'mock' && !info?.realByChapter?.find((c) => c.id === (hit?.id || currentChapter))?.realAvailable) {
      const c = info?.realByChapter?.find((item) => item.id === (hit?.id || currentChapter));
      setTurns((old) => [...old, { id: newId(), you: text, status: 'refused', text: `Real is unavailable for ${c?.id?.toUpperCase() || 'this chapter'}. ${c?.blocked ? `BLOCKED: ${c.blocked}.` : `Configure ${(c?.realMissing || []).join(', ')}.`}` }]);
      setActiveRunId(null);
      return;
    }
    if (hit) return execute(hit.id, hit.text);
    // Hostile, arbitrary and long text is not a hidden privileged request. No Mock network call or chapter run.
    const id = newId();
    setTurns((old) => [...old, { id, you: text, status: 'nomatch', text: 'Choose one of the fourteen What to type prompts to see a named AI Control decision. I will not improvise a privileged action.' }]);
    setActiveRunId(null);
  }
  // C14's original tool hold remains recorded, but a decision has answered it for reveal purposes. Later held retries still pause.
  const revealHops = activeRun?.chapter === 'c14' && activeRun.decisionResolved
    ? activeRun.hops.map((hop, index) => index === activeRun.hops.findIndex((item) => item.verdict === 'held') ? { ...hop, verdict: 'info' } : hop)
    : activeRun?.hops || [];
  const live = useRevealedHops({ hops: revealHops, runKey: activeRunId || '', animate: Boolean(activeRun?.fresh) });
  const evidenceShown = live.shown.map((hop) => detailEvidenceHops.find((prepared) => prepared.n === hop.n)).filter(Boolean);
  const working = busy || live.playing;
  const usedPrompts = turns.map((turn) => turn.you).filter(Boolean);
  // The external shell owns neither destination: it composes the kit-emitted switch controls,
  // and Story delegates to those exact callbacks. No storage polling, DOM query or second
  // view controller is involved. Refs keep late Story steps on the current destination.
  const shellDestination = useRef({ view: consoleView, go: null });
  shellDestination.current = { view: consoleView, go: consoleShell.extra?.go || null };
  const onConsoleViewChange = useCallback((next, emitted) => {
    const go = {};
    const collect = (node) => {
      if (!isValidElement(node)) return;
      if (node.props.onSwitch) go[node.props.label === 'Console view' ? 'console' : 'details'] = node.props.onSwitch;
      for (const child of Array.isArray(node.props.children) ? node.props.children : [node.props.children]) collect(child);
    };
    collect(emitted?.node);
    setConsoleShell({ view: next, extra: { ...emitted, go } });
  }, []);
  const changeConsoleView = useCallback((next) => {
    if (!['console', 'details'].includes(next) || shellDestination.current.view === next) return;
    const go = shellDestination.current.go?.[next];
    // The desktop and sheet copies carry the same go() closure. Prefer the visible
    // control; when the desktop row is hidden, its sheet counterpart is mounted by Menu.
    go?.();
  }, []);
  const auto = useAutoStory({ labId: LAB_ID, site: STORY_SITE, prompts, enabled: mode === 'mock', root: globalThis.document,
    api: ConsoleStoryApi({ view: consoleView === 'details' ? 'details' : 'site', setView: changeConsoleView, onAsk: ask, busy: working, story: { answerHold: (approve) => { if (approve && activeRun?.source === 'mock' && activeRun?.hold?.status === 'pending') return decideC14('approve'); }, runHops: () => activeRun?.hops || [], held: activeRun?.hold?.status === 'pending' && !activeRun?.decisionResolved, holdApproved: activeRun?.hold?.status === 'denied' ? false : undefined, mode, modeKnown } }) });
  // Enter Details only after the hook has recorded its starting view. Its own steps and Exit own every later switch.
  useEffect(() => { if (auto.story) changeConsoleView('details'); }, [auto.story, changeConsoleView]);
  // Both Console extra copies and Details' TopMenu expose useAutoStory's one controller.
  // The lab slot projects that hook's value/onChange; a second useStoryView would diverge.
  const consoleStoryToggle = mode === 'mock' && consoleView === 'console' ? <ControlledStoryToggle {...auto.demoStory} /> : null;
  const submitDraft = () => {
    if (!String(draft).trim()) return;
    if (awaitingC14Retry) {
      setTurns((old) => [...old, { id: newId(), you: draft, status: 'refused', text: 'Jordan Lee approved this action, but it has not run. Retry the approved action once before starting another prompt.' }]);
      setDraft('');
      return;
    }
    ask(draft); setDraft('');
  };
  const visibleTurns = turns.map((t) => {
    const run = runs[turnRuns[t.id]];
    // Raw Real hops remain server evidence, never transcript props. Match the selected reveal
    // by hop number; another turn's safe steps remain intact while a newer run is selected.
    const preparedSteps = run?.source === 'real' && run.id === activeRunId
      ? live.shown.map((hop) => detailEvidenceHops.find((prepared) => prepared.n === hop.n)).filter(Boolean) : null;
    const outcome = consoleShell.view === 'console' && !t.working && t.outcome && <><p className="turn__gov" data-testid="console-turn-outcome"><span className="turn__gov-k">Outcome</span> {t.outcome}</p>{t.governance && <p className="turn__gov" data-testid="console-turn-governance"><span className="turn__gov-k">Governance</span> {t.governance.text}</p>}</>;
    const approval = turnRuns[t.id] === activeRunId && activeRun?.chapter === 'c14' && (activeRun.hold?.status || decisionError || activeRun.hold?.refusals?.length) ? <C14Approval run={activeRun} busy={decisionBusy || busy || working} error={decisionError} onDecision={decideC14} onRetry={retryC14} /> : null;
    return { ...t, working: t.working || (turnRuns[t.id] === activeRunId && live.playing), ...(run?.source === 'real' ? { steps: preparedSteps || [] } : {}), ...(outcome || approval ? { extra: <>{outcome}{approval}</> } : {}) };
  });
  const startOver = () => {
    if (visibleTurns.some((t) => t.working)) return;
    restoringC14.current = false;
    operations.current.clear(); decisionInFlight.current = false;
    generation.current += 1;
    setTurns([]); setRuns({}); setTurnRuns({}); setActiveRunId(null); setSelected(null); setDraft(''); setDecisionBusy(false); setDecisionError(''); setRestoreError('');
    try { sessionStorage.removeItem('ai-control.c14.run'); sessionStorage.removeItem('ai-control.c14.turns'); } catch { /* in-memory only */ }
  };
  const chooseMode = async (next) => {
    const previous = info;
    setModeError('');
    operations.current.clear(); decisionInFlight.current = false;
    generation.current += 1;
    setInfo(null); setBusy(false); setTurns([]); setRuns({}); setTurnRuns({}); setActiveRunId(null); setSelected(null); setDraft(''); setDecisionBusy(false); setDecisionError(''); setRestoreError('');
    try { sessionStorage.removeItem('ai-control.c14.run'); sessionStorage.removeItem('ai-control.c14.turns'); } catch { /* in-memory only */ }
    if (next !== 'mock') { try { localStorage.setItem(`${LAB_ID}.story.view`, 'demo'); } catch { /* retain no Real Story preference */ } }
    try { await post(`/api/mode?door=${encodeURIComponent(settingsFor('c1', settingsRef.current).door)}`, { source: next }); setInfo(await request(`/api/info?door=${encodeURIComponent(settingsFor('c1', settingsRef.current).door)}`)); }
    catch (error) { setInfo(previous); setModeError(error.message); }
  };
  const realHint = info?.realAvailable ? 'Real calls only the selected chapter’s configured upstream. Missing or blocked chapters return evidence, not a simulated success.' : `Real is not configured. Mock keeps working. Missing settings: ${(info?.realMissing || []).join(', ')}`;
  // Real Details uses the same prepared evidence as Console. While it is pending or unavailable,
  // never turn its intentionally withheld raw hops into a successful-looking empty run.
  const detailEvidencePending = activeRun?.source === 'real' && !runEvidence.error && !runEvidence.data;
  const detailEvidenceError = activeRun?.source === 'real' && !runEvidence.data && runEvidence.error;
  const detailEvidenceStatus = detailEvidenceError || detailEvidencePending ? <div className="notice" data-tone={detailEvidenceError ? 'warn' : undefined} role={detailEvidenceError ? 'alert' : 'status'} data-testid="details-evidence-status"><span className="notice__body">{detailEvidenceError ? <>Redacted evidence for Run {activeRun.id} could not be prepared: {detailEvidenceError} The run remains recorded; no token or hop values are shown. <button type="button" onClick={runEvidence.retry}>Retry evidence preparation</button></> : `Preparing redacted evidence for Run ${activeRun.id}. No token or hop values are shown until preparation completes.`}</span></div> : null;
  const unavailableDetailViews = Object.fromEntries(['sequence', 'reel', 'topology', 'tokens', 'flow'].map((view) => [view, detailEvidenceStatus]));
  // The shared control owns its preference; the adapter observes its public aria-pressed state on remount and activation.
  const evidence = <div className="aic-evidence-host" ref={evidenceRef}><EvidenceColumn labId={LAB_ID} graph={displayEvidence.graph} starterCast={displayEvidence.graph.nodes} hops={detailEvidenceHops} shown={evidenceShown} selected={selected} onSelect={(n) => setSelected(n)} onCloseDetail={() => setSelected(null)} decision={busy ? null : activeRun?.decision} started={Boolean(activeRun)} working={working} JsonView={JsonPane} runKey={activeRunId || ''} onReplay={live.replay} onSkip={live.skip} saveTurns={turns.filter((t) => turnRuns[t.id] === activeRunId)} stale={!busy && turns.length > 0 && !activeRun ? 'empty' : false}
    count={detailEvidenceError ? 'evidence unavailable' : detailEvidencePending ? 'preparing redacted evidence' : undefined} viewContent={detailEvidenceStatus ? unavailableDetailViews : {}}
    lead={<div className="aic-evidence-lead">{activeRun && <p><strong>{activeRun.title}</strong> · {activeRun.control} · <span data-testid="active-run-id">Run {activeRun.id}</span></p>}{activeRun?.goDeeper && <a href={activeRun.goDeeper} target="_blank" rel="noreferrer">Go deeper: {chapter?.sourceLab || 'source lab'} ↗</a>}</div>}><SharedRunRecord evidence={runEvidence} source={mode} enabled={runRecordOn} /></EvidenceColumn></div>;
  const agent = <AgentColumn prompts={prompts} ask={ask} agent={{ initials: 'PA', name: 'Personal agent', actingFor: 'Alex Morgan' }} status={busy ? 'running' : activeRun?.decision?.outcome === 'DENY' ? 'refused' : 'ready'} now={nowOf(live)} turns={visibleTurns} live={live} scrollKey={turns.length}
    picker={{ label: PROMPT_LABEL, fillInput: true, groups: promptGroups(prompts) }}
    composer={{ kind: 'chat', value: draft, onChange: setDraft, onSubmit: submitDraft, running: working, history: usedPrompts, maxLength: 10240, placeholder: 'Choose a chapter prompt or ask your travel assistant…', step: { disabled: !nextConsoleStep({ hops: revealHops, live }), onStep: () => live.stepForward(), title: nextConsoleStep({ hops: revealHops, live }) ? 'Reveal one entry from the current run; sends nothing' : live.held ? 'Answer the current approval before revealing another entry' : 'Available while an existing run is paused with another entry to reveal' } }} panel={<ChapterSettings chapter={{ id: currentChapter, title: info?.realByChapter?.find((c) => c.id === currentChapter)?.title || 'MCP: allow all, allow some, block' }} source={mode} guardOff={currentChapter === 'c6' && activeRun?.chapter === 'c6' && turns.some((turn) => turnRuns[turn.id] === activeRunId && turn.ucId === 'c6' && turn.settings?.ai_guard === 'off' && turn.status === 'done' && activeRun?.hops?.some((hop) => hop.kind === 'guard-check' && hop.response?.body?.action === 'uninspected'))} settings={settings} onChange={setSettings} busy={busy} onRerun={() => { const p = prompts.find((item) => item.id === currentChapter); if (p) ask(p.text, p); }} />} />;
  const shellBar = { brand: { mark: 'PA', name: 'AI Control · PingAir', href: '#' }, mode: { value: mode || 'mock', onChange: chooseMode, realAvailable: info?.realAvailable === true, realHint }, demoStory: consoleView === 'details' && mode === 'mock' ? auto.demoStory : undefined, theme: { value: theme, onChange: setTheme }, fontSize: { value: fontSize, onChange: setFontSize }, onReset: () => window.confirm('Reset the lab? This clears the conversation and its shown evidence.'), version: `v${info?.version || '0.1.0'}` };
  return <>
    <ShellBar {...shellBar} extra={{ node: <>{consoleStoryToggle}{consoleShell.extra?.node}</>, sheet: <>{consoleStoryToggle}{consoleShell.extra?.sheet}</> }} />
    <ConsoleViews externalHeader onViewChange={onConsoleViewChange} labId={LAB_ID} user={USER} prompts={prompts} usedPrompts={usedPrompts} busy={working || !modeKnown} onFill={setDraft} onAsk={ask} agent={agent} graph={displayEvidence.graph} intro={CONSOLE_INTRO}
      shellBar={shellBar}
      // TopMenu Reset emits the kit's lab:top-menu-reset event, which onStartOver clears.
      layoutProps={{ onStartOver: startOver, denyHeld: async () => false, heldAt: 'the configured AI Control product', evidence }}
      details={(slot) => <main className="page aic-work" id="main"><h1 className="sr-only">One PingAir day: agent and evidence</h1>{slot}</main>}
      run={{ id: activeRun?.id || null, hops: detailEvidenceHops, shown: evidenceShown, live, selected, onSelect: setSelected, mode: mode || 'mock', runKey: activeRunId || '', JsonView: JsonPane, evidenceReady: !activeRun || Boolean(runEvidence.data), error: runEvidence.error, retry: runEvidence.retry }}
      overlays={<>{auto.bar}<ModeModal mode={mode} storageKey="aic-mode" lines={MODE_LINES} suppress={mode === 'mock' && storyOn} />{(modeError || restoreError) && <p className="notice aic-mode-error" role="alert">{modeError}{restoreError}</p>}</>} />
  </>;
}
