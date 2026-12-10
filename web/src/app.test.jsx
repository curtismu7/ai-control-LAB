import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from './App.jsx';
import { ConsoleStoryApi } from './storySite.js';
import { PROMPTS } from '../../server/src/chapters/prompts.js';
import { mockChapter } from '../../server/src/chapters/mock.js';
import { runGovernance } from './runGovernance.js';

// jsdom cannot measure React Flow's SVG edges. Keep the real renderer, and expose
// its current route props as non-rendering data for this App-level contract only.
// Native-browser tests separately prove that each of these routes is painted.
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    ReactFlow: (props) => <div data-testid="test-react-flow" data-edges={JSON.stringify(props.edges.map(({ id, source, target, className }) => ({ id, source, target, future: className.includes('tp-edge--future') })))} data-nodes={JSON.stringify(props.nodes.map(({ id, data }) => ({ id, label: data.label })))}>
      <actual.ReactFlow {...props} />
    </div>,
  };
});

const observedEdges = () => JSON.parse(screen.getByTestId('test-react-flow').getAttribute('data-edges'));
// Use the real Mock chapter's corridors, including the approval-record channel.
// Only the run/hold identifiers are fixed so restore assertions stay deterministic.
const C14_RUN = {
  ...mockChapter('c14'),
  id: 'run-c14', chapter: 'c14', source: 'mock', decision: { outcome: 'HOLD', text: 'The transfer is held for Jordan Lee until 12:05.' },
  text: 'The transfer is held for Jordan Lee until 12:05.', control: 'Human approval for an indexed transfer', goDeeper: 'https://local.ping-devops.com:8443/ai-policies/',
  hold: { id: 'apr-c14', action: 'SearchIndexTool for ZRH-204', status: 'pending', expiresAt: '2026-12-07T14:05:00.000Z', requester: { id: 'alex.morgan', label: 'Alex Morgan' }, approver: { id: 'jordan.lee', label: 'Jordan Lee', eligible: true, minAuthLevel: 2 }, refusals: [] },
};
const C14_RUN_APPROVED = { ...C14_RUN, decision: { outcome: 'PERMIT', text: 'The retry completed once.' }, text: 'The retry completed once.', hold: { ...C14_RUN.hold, status: 'consumed' }, hops: [...C14_RUN.hops, { n: 3, kind: 'tool-dispatched', title: 'Serve the approved retry', from: 'gateway', to: 'mcp', verdict: 'ok', mock: true, request: {}, response: { status: 200, body: { indexed: true } } }] };
function c14Decision(decision, run = C14_RUN) {
  const approved = decision === 'approve';
  const text = approved ? 'Jordan approved; retry once to use this grant.' : run.id === 'run-c14-1' ? 'First conversation denied.' : 'Jordan denied this transfer.';
  return {
    ...run,
    decision: { outcome: approved ? 'HOLD' : 'DENY', text },
    text,
    hold: { ...run.hold, status: approved ? 'approved' : 'denied' },
    hops: [...run.hops, { n: 5, kind: 'hitl-receipt', title: `Jordan Lee ${approved ? 'approved' : 'denied'} the held action`, label: 'Separate human decision', from: 'privilege', to: 'gateway', verdict: approved ? 'ok' : 'deny', source: 'mock', mock: true, request: {}, response: { status: 200, body: { approvalRef: run.hold.id } } }],
  };
}
const RUN = {
  id: 'run-1', chapter: 'c1', source: 'mock',
  text: 'The full door permitted the synthetic booking.',
  decision: { outcome: 'PERMIT', text: 'Full allows the write.' },
  control: 'Three MCP doors compared independently',
  hops: [
    { n: 1, kind: 'policy-check', title: 'Compare the three doors', label: 'Compare policies', from: 'agent', to: 'gateway', verdict: 'ok', mock: true, request: { method: 'tools/list' }, response: { status: 200, body: { permitted: true } } },
    { n: 2, kind: 'tool-dispatched', title: 'Serve booking', label: 'Booking', from: 'gateway', to: 'mcp', verdict: 'ok', mock: true, request: { method: 'tools/call', body: { params: { name: 'book-trip' } } }, response: { status: 200, body: { booked: true } } },
  ],
};
const info = (real = false) => ({ source: real ? 'real' : 'mock', realAvailable: true, realMissing: [], version: '0.1.0',
  promptGroups: [{ label: 'Tool & policy', items: PROMPTS.slice(0, 2) }, { label: 'Identity & intent', items: PROMPTS.slice(2, 5) }, { label: 'Model protection', items: PROMPTS.slice(5, 11) }, { label: 'Agent deployment & approval', items: PROMPTS.slice(11) }],
  realByChapter: PROMPTS.map(({ id }) => ({ id, title: id.toUpperCase(), realAvailable: !['c4', 'c5', 'c12', 'c13'].includes(id), realMissing: ['C4_SETTING'], realObject: `lab-${id}`, goDeeper: `https://local.ping-devops.com:8443/${id}-lab/` })) });

function installFetch({ real = false, doorAvailability = false, multipleC14 = false } = {}) {
  const calls = [];
  let storedC14 = null; let c14Serial = 0; const c14Runs = new Map();
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    const path = String(url); const route = path.split('?')[0]; const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method || 'GET', body, workspace: new Headers(init.headers).get('x-workspace-id') });
    let data; let status = 200;
    if (route === '/api/info') {
      const door = new URL(path, 'http://lab.test').searchParams.get('door');
      data = { ...info(real), realByChapter: info(real).realByChapter.map((chapter) => doorAvailability && chapter.id === 'c1' ? { ...chapter, realAvailable: door !== 'limited', realMissing: door === 'limited' ? ['PGC_GW_KEY_LAB_AICONTROL_LIMITED'] : [] } : chapter) };
    }
    else if (route === '/api/mode') data = { source: body.source };
    else if (route.endsWith('/evidence')) {
      if (!new Headers(init.headers).has('x-workspace-id')) { data = { error: 'run_not_found', message: 'No such run in this workspace and mode.' }; status = 404; }
      else {
        const runId = decodeURIComponent(route.split('/').at(-2));
        const hops = real ? (runId.startsWith('run-c14') ? (c14Runs.get(runId) || storedC14 || C14_RUN).hops : RUN.hops) : [];
        data = { source: real ? 'real' : 'mock', hops, tokens: [], trace: [], record: { source: real ? 'real' : 'mock', runId, rows: [], coverage: {}, reasons: {}, partial: {}, summary: {}, window: { from: '2026-12-07T10:00:00Z', to: '2026-12-07T10:00:01Z' }, excerpt: true } };
      }
    }
    else if (route.endsWith('/file') && multipleC14) { data = c14Runs.get(route.split('/').at(-2)) || { error: 'not_found' }; if (data.error) status = 404; }
    else if (route === `/api/run/${C14_RUN.id}/file`) data = storedC14 || C14_RUN;
    else if (route === '/api/run/c14' && body.approvalId) data = storedC14 = C14_RUN_APPROVED;
    else if (route === '/api/run/c14' && multipleC14) {
      c14Serial += 1; data = { ...C14_RUN, id: `run-c14-${c14Serial}`, text: `Held reply ${c14Serial}.` }; c14Runs.set(data.id, data); storedC14 = data;
    }
    else if (route === '/api/run/c14') data = storedC14 = C14_RUN;
    else if (multipleC14 && /^\/api\/run\/run-c14-\d+\/approval$/.test(route)) {
      const id = route.split('/').at(-2); const original = c14Runs.get(id);
      data = c14Decision(body.decision, original);
      c14Runs.set(id, data); storedC14 = data;
    }
    else if (route === `/api/run/${C14_RUN.id}/approval`) data = storedC14 = c14Decision(body.decision);
    else if (route.startsWith('/api/run/')) data = { ...RUN, source: real ? 'real' : 'mock', chapter: route.split('/').at(-1), settings: body.settings, goDeeper: info(real).realByChapter.find((c) => c.id === route.split('/').at(-1)).goDeeper, ...(route === '/api/run/c6' && body.settings.ai_guard === 'off' ? { hops: [{ n: 1, kind: 'guard-check', title: 'AI Guard off', from: 'gateway', to: 'privilege', response: { status: 200, body: { action: 'uninspected' } } }] } : {}) };
    else if (path === '/api/story') data = {};
    else data = { chapters: [], cleared: true, reset: true };
    return { ok: status >= 200 && status < 300, status, json: async () => data };
  });
  return calls;
}
async function ready() {
  await screen.findByTestId('console-view');
  return waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
}
async function realReady() {
  await screen.findByTestId('console-view');
  await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
}
async function submit(prompt) {
  const input = screen.getByTestId('composer-input');
  const before = document.querySelectorAll('.turn').length;
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.change(input, { target: { value: prompt } });
  fireEvent.click(screen.getByTestId('composer-send'));
  await waitFor(() => expect(document.querySelectorAll('.turn').length).toBeGreaterThan(before));
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Working on it…' })).not.toBeInTheDocument());
  if (prompt === PROMPTS.at(-1).text) await screen.findByTestId('c14-approval');
}
async function category(label) {
  const select = screen.getByLabelText('Category');
  if (select.value !== label) fireEvent.change(select, { target: { value: label } });
}
async function preset(prompt) {
  const hit = PROMPTS.find((item) => item.text === prompt);
  const group = { c1: 'Tool & policy', c2: 'Tool & policy', c3: 'Identity & intent', c4: 'Identity & intent', c5: 'Identity & intent', c6: 'Model protection', c7: 'Model protection', c8: 'Model protection', c9: 'Model protection', c10: 'Model protection', c11: 'Model protection', c12: 'Agent deployment & approval', c13: 'Agent deployment & approval', c14: 'Agent deployment & approval' };
  await category(group[hit.id]);
  fireEvent.click(screen.getByTestId(`console-prompt-${hit.id}`));
}
async function run(prompt = PROMPTS[0].text) {
  await submit(prompt);
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Working on it…' })).not.toBeInTheDocument());
  await waitFor(() => expect(document.querySelectorAll('.turn__answer').length).toBeGreaterThan(0));
}

function installDelayedC14Mutation(kind, { failure = false } = {}) {
  const real = kind === 'retry';
  installFetch({ real });
  const upstream = globalThis.fetch.getMockImplementation();
  let release;
  let selectedReal = real;
  const result = kind === 'decision'
    ? { ...C14_RUN, text: 'Late decision response.', decision: { outcome: 'HOLD', text: 'Late decision response.' }, hold: { ...C14_RUN.hold, status: 'approved' } }
    : { ...C14_RUN_APPROVED, source: 'real', text: 'Late retry response.', decision: { outcome: 'PERMIT', text: 'Late retry response.' } };
  globalThis.fetch.mockImplementation(async (url, init = {}) => {
    const route = String(url).split('?')[0];
    const body = init.body ? JSON.parse(init.body) : null;
    const delayed = kind === 'decision' ? route === `/api/run/${C14_RUN.id}/approval` : route === '/api/run/c14' && body?.approvalId;
    if (delayed) return new Promise((resolve) => {
      release = () => resolve({ ok: !failure, status: failure ? 503 : 200, json: async () => failure ? { message: 'Late C14 mutation failed.', reason: 'Late C14 mutation failed.', run: result } : result });
    });
    const response = await upstream(url, init);
    if (route === '/api/mode') selectedReal = body.source === 'real';
    if (route === '/api/info') return { ...response, json: async () => ({ ...await response.json(), source: selectedReal ? 'real' : 'mock' }) };
    if (kind === 'retry' && route === '/api/run/c14') return { ...response, json: async () => ({ ...await response.json(), source: 'real', hold: { ...C14_RUN.hold, requester: null, approver: null, retryable: true } }) };
    return response;
  });
  return { requested: () => typeof release === 'function', release: () => release() };
}

describe('AI Control consumer application', () => {
  // The kit types a picked preset into the box over about a second unless the visitor asks for reduced motion;
  // these tests ask for it so a pick fills at once.
  const matchMedia = window.matchMedia;
  beforeEach(() => {
    window.sessionStorage.clear(); window.localStorage.clear();
    window.matchMedia = (query) => ({ ...matchMedia(query), matches: query === '(prefers-reduced-motion: reduce)' || matchMedia(query).matches });
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); window.matchMedia = matchMedia; });

  test('Console starts directly, groups all prompts and shares one run with Details and all five Evidence views', async () => {
    const calls = installFetch();
    render(<App />);
    await ready();
    expect(screen.getByTestId('console-view')).toBeInTheDocument();
    expect(document.querySelectorAll('.console-prompt')).toHaveLength(2);
    expect(screen.getByRole('list', { name: 'How the agent works' }).children).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'AI Control: one PingAir day', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Understand the APIs')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show details' })).toBeInTheDocument();
    expect(screen.getByTestId('console-empty-run')).toBeInTheDocument();
    expect(screen.getByTestId('tokens-empty')).toBeInTheDocument();
    expect(screen.getByLabelText('0 active tokens')).toHaveTextContent('0');
    expect(screen.queryByRole('status', { name: 'Loading prepared evidence' })).not.toBeInTheDocument();
    expect(screen.getByTestId('composer-step')).toHaveAttribute('aria-disabled', 'true');
    for (const label of ['Tool & policy', 'Identity & intent', 'Model protection', 'Agent deployment & approval']) expect(screen.getByRole('option', { name: label })).toBeInTheDocument();
    expect(screen.queryByTestId('evidence-column')).not.toBeInTheDocument();
    await preset(PROMPTS[0].text);
    // The merged kit deliberately shows the filled preset for 600 ms before Send.
    await waitFor(() => expect(calls.some((call) => call.path === '/api/run/c1')).toBe(true));
    await waitFor(() => expect(document.querySelectorAll('.turn__answer').length).toBeGreaterThan(0));
    expect(screen.getByTestId(`console-prompt-${PROMPTS[0].id}`)).toHaveAttribute('aria-pressed', 'true');
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).map((c) => ({ path: c.path, body: c.body.prompt }))).toEqual([{ path: '/api/run/c1', body: PROMPTS[0].text }]);
    await screen.findByTestId('tokens-empty'); // the single shared redacted evidence read settled
    expect(calls.filter((c) => c.path === '/api/run/run-1/evidence')).toHaveLength(1); // redacted Console data, not a run
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('evidence-column')).toBeInTheDocument();
    expect(document.querySelectorAll('.wtt__chip')).toHaveLength(0);
    expect(screen.getByTestId('what-to-type').querySelectorAll('option')).toHaveLength(15);
    expect(screen.getByTestId('what-to-type').querySelectorAll('optgroup')).toHaveLength(4);
    expect(document.querySelectorAll('.agentcol__dock')).toHaveLength(1);
    expect(screen.getByTestId('evidence-column').parentElement).toHaveClass('aic-evidence-host');
    expect(screen.getByTestId('evidence-column').parentElement.parentElement).toHaveAttribute('data-testid', 'agent-run');
    expect(screen.getByText(RUN.text)).toBeInTheDocument();
    for (const id of ['sequence', 'reel', 'topology', 'tokens', 'flow']) {
      fireEvent.click(screen.getByTestId(`evtab-${id}`));
      expect(screen.getByTestId('evidence-tabs').querySelector(`[data-testid="evtab-${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(screen.queryByTestId('toggle-run-record')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('link', { name: /Go deeper/ })).toHaveAttribute('href', 'https://local.ping-devops.com:8443/c1-lab/');
    expect(calls.filter((c) => c.path === '/api/run/run-1/evidence')).toHaveLength(1);
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(1);
    expect(screen.queryByTestId('run-evidence')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('toggle-run-record'));
    expect(await screen.findByTestId('run-record')).toBeInTheDocument();
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/api/run/run-1/evidence')).toHaveLength(1);
    expect(calls.filter((c) => c.path.endsWith('/evidence')).every((call) => call.workspace === window.sessionStorage.getItem('ai-control.workspace'))).toBe(true);
    fireEvent.click(screen.getByTestId('toggle-run-record'));
    expect(screen.queryByTestId('run-record')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('run-evidence')).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId('toggle-run-record'));
    expect(await screen.findByTestId('run-record')).toBeInTheDocument();
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/api/run/run-1/evidence')).toHaveLength(1); // cached data, same request owner
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('console-view')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('evidence-column')).toBeInTheDocument();
    expect(document.querySelectorAll('.agentcol__dock')).toHaveLength(1);
    expect(calls.filter((c) => c.path === '/api/run/run-1/evidence')).toHaveLength(1);
  });

  test('the neutral PingAir cast is present before a run, stays mounted through Details and returns after Reset', async () => {
    installFetch();
    render(<App />); await ready();
    const graph = () => [...document.querySelectorAll('.console-diagram .tp-node[data-console="true"]')];
    const labels = () => graph().map((node) => node.textContent);
    expect(graph()).toHaveLength(6);
    for (const label of ['PingAir passenger agent', 'AI Control identity', 'AI Control gateway', 'MCP travel tools', 'Travel model', 'Travel approver']) {
      expect(labels().some((text) => text.includes(label))).toBe(true);
    }
    expect(document.querySelector('.console-diagram').textContent).not.toMatch(/\b(?:PERMIT|DENY|HOLD)\b/);
    expect(document.querySelectorAll('.console-diagram .tp-edge--lit')).toHaveLength(0);
    expect(screen.getByTestId('tokens-empty')).toHaveTextContent('Nothing is fabricated');
    const mountedLabels = labels();
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(await screen.findByTestId('evidence-column')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Console view' }));
    expect(labels()).toEqual(mountedLabels);
    expect(graph()).toHaveLength(6);
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'An unsent draft must be cleared by Reset.' } });
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByTestId('reset'));
    await waitFor(() => expect(screen.getByTestId('console-empty-run')).toBeInTheDocument());
    expect(graph()).toHaveLength(6);
    expect(screen.getByTestId('composer-input')).toHaveValue('');
  });

  test('presets publish the controlled draft and immediately use the ordinary ask engine; typed text waits for Send', async () => {
    const calls = installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    const fillOrder = [];
    globalThis.fetch.mockImplementation((url, init = {}) => {
      if (String(url).split('?')[0] === '/api/run/c1') fillOrder.push(screen.getByTestId('composer-input').value);
      return upstream(url, init);
    });
    render(<App />); await ready();
    await preset(PROMPTS[0].text);
    await waitFor(() => expect(calls.filter((call) => call.path === '/api/run/c1')).toHaveLength(1));
    expect(fillOrder).toEqual([PROMPTS[0].text]);
    expect(screen.getByTestId('console-prompt-c1')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { name: 'Step', exact: true })).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId('composer-step')).toHaveAttribute('aria-disabled', 'true'));
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'typed but not sent' } });
    await act(async () => {});
    expect(calls.filter((call) => call.path === '/api/run/c1')).toHaveLength(1);
    expect(screen.getByTestId('composer-input')).toHaveValue('typed but not sent');
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(screen.getByTestId('composer-input')).toHaveValue('typed but not sent');
    expect(screen.getAllByRole('button', { name: 'Step', exact: true })).toHaveLength(1);
  });

  test('C1 comparison has one MIXED outcome in chat, governance, Details and Sequence', async () => {
    installFetch();
    const compared = { ...mockChapter('c1', { door: 'all' }), id: 'run-c1-comparison' };
    const upstream = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init = {}) => String(url).split('?')[0] === '/api/run/c1'
      ? Promise.resolve({ ok: true, status: 200, json: async () => compared }) : upstream(url, init));
    render(<App />); await ready();
    expect(screen.getByTestId('console-empty-run')).toBeInTheDocument();
    await run();
    expect(screen.getByTestId('console-turn-outcome')).toHaveTextContent('MIXED');
    expect(screen.getByTestId('console-turn-governance')).toHaveTextContent(': MIXED');
    expect(screen.getByTestId('console-turn-governance')).not.toHaveTextContent(/: (?:PERMIT|DENY)(?:\s|$|·)/);
    expect(await screen.findByTestId('console-refusal')).toHaveTextContent('Refused');
    expect(screen.getByTestId('console-view').querySelector('.console-diagram')).toHaveTextContent('Compare the three door policies');
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('verdict-banner')).toHaveTextContent('MIXED');
    expect(screen.getByTestId('verdict-banner')).toHaveAttribute('data-verdict', 'none');
    expect(screen.getByTestId('verdict-banner')).not.toHaveTextContent(/ALLOWED|REFUSED/);
    fireEvent.click(screen.getByTestId('evtab-sequence'));
    expect(await screen.findByTestId('sequence-view')).toHaveTextContent('Limited door refuses book-trip · denied');
    expect(screen.getByTestId('sequence-view')).toHaveTextContent('Blocked door has no permit policy · denied');
    expect(screen.getByTestId('sequence-view')).toHaveTextContent('Full door permits book-trip');
  });

  test('governance carries an explicit adapter ERROR after an earlier permitted hop', () => {
    const run = { ...mockChapter('c3'), decision: { outcome: 'ERROR', text: 'The adapter failed.' } };
    expect(runGovernance(run)).toMatchObject({ outcome: 'ERROR' });
    expect(runGovernance(run).text).toContain(': ERROR');
  });

  test('Details picker fills the visible prompt and sends it once, without chips', async () => {
    const calls = installFetch();
    render(<App />); await ready();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    const select = await screen.findByTestId('wtt-select');
    expect(select.querySelectorAll('option')).toHaveLength(15);
    expect(select.querySelectorAll('optgroup')).toHaveLength(4);
    expect(document.querySelectorAll('.wtt__chip')).toHaveLength(0);
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(0);
    fireEvent.change(select, { target: { value: 'c1' } });
    expect(screen.getByTestId('composer-input')).toHaveValue(PROMPTS[0].text);
    await waitFor(() => expect(calls.filter((call) => call.path === '/api/run/c1')).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent(RUN.text));
    expect(select).toHaveValue('');
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(1);
  });

  test('Details Reset is the kit Start over path and clears conversation, draft and evidence', async () => {
    const calls = installFetch();
    window.confirm = vi.fn(() => true);
    render(<App />); await ready();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('evidence-column')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('wtt-select'), { target: { value: 'c1' } });
    await screen.findByTestId('turn-answer');
    expect(screen.getByTestId('evidence-column')).toHaveTextContent('run-1');
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'An unsent draft.' } });
    fireEvent.click(screen.getByTestId('reset'));
    expect(await screen.findByTestId('evidence-starter')).toBeInTheDocument();
    expect(screen.queryByTestId('turn-answer')).not.toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).toHaveValue('');
    expect(calls.filter((call) => call.path === '/api/run/c1')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Phone-sheet draft.' } });
    fireEvent.click(screen.getByTestId('menu-button'));
    fireEvent.click(screen.getByTestId('sheet-reset'));
    expect(screen.getByTestId('composer-input')).toHaveValue('');
  });

  test('C1 door comparison, C6 guard and C7 detector settings send only their supported controls', async () => {
    const calls = installFetch();
    render(<App />); await ready();
    await run();
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).at(-1).body.settings).toEqual({ door: 'all' });
    fireEvent.click(screen.getByTestId('chapter-settings'));
    fireEvent.change(screen.getByLabelText('MCP door'), { target: { value: 'limited' } });
    fireEvent.click(screen.getByTestId('rerun-chapter'));
    await waitFor(() => expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(2));
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).at(-1).body.settings).toEqual({ door: 'limited' });
    fireEvent.click(screen.getByTestId('chapter-settings'));
    expect(screen.queryByLabelText('Account-number action')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('chapter-settings')); // close the small pop-out
    await run(PROMPTS[5].text);
    fireEvent.click(screen.getByTestId('chapter-settings'));
    const guard = screen.getByLabelText('Enable AI Guard');
    fireEvent.click(guard); fireEvent.click(screen.getByTestId('rerun-chapter'));
    await waitFor(() => expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).at(-1).body.settings).toEqual({ ai_guard: 'off' }));
    expect(screen.getByTestId('c6-guard-warning')).toHaveTextContent('AI Guard prompt inspection · off. When disabled, requests pass through uninspected. Not recommended.');
    await run(PROMPTS[5].text);
    fireEvent.click(screen.getByTestId('chapter-settings'));
    fireEvent.click(screen.getByLabelText('Enable AI Guard'));
    fireEvent.click(screen.getByTestId('rerun-chapter'));
    await waitFor(() => expect(screen.queryByTestId('c6-guard-warning')).not.toBeInTheDocument());
    await run(PROMPTS[6].text);
    fireEvent.click(screen.getByTestId('chapter-settings'));
    const select = screen.getByLabelText('Account-number action');
    expect(select).toBeEnabled();
    fireEvent.change(select, { target: { value: 'redact' } });
    fireEvent.click(screen.getByTestId('rerun-chapter'));
    await waitFor(() => expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).at(-1).body.settings).toEqual({ account_number_action: 'redact' }));
    expect(screen.queryByRole('link', { name: /Go deeper/ })).not.toBeInTheDocument();
  });

  test('C1 door changes refresh the selected door’s Real availability before prompting', async () => {
    const calls = installFetch({ real: true, doorAvailability: true });
    render(<App />); await realReady();
    await run();
    expect(calls.filter((c) => c.path === '/api/run/c1')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('chapter-settings'));
    fireEvent.change(screen.getByLabelText('MCP door'), { target: { value: 'limited' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/info?door=limited')).toBe(true));
    await submit(PROMPTS[0].text);
    expect(await screen.findByText(/Real is unavailable for C1/)).toHaveTextContent('PGC_GW_KEY_LAB_AICONTROL_LIMITED');
    expect(calls.filter((c) => c.path === '/api/run/c1')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('MCP door'), { target: { value: 'full' } });
    await waitFor(() => expect(calls.some((c) => c.path === '/api/info?door=full')).toBe(true));
    await run(PROMPTS[0].text);
    expect(calls.filter((c) => c.path === '/api/run/c1')).toHaveLength(2);
  });

  test('Story suppresses only the duplicate mode notice, and a remembered Story never opens in Real', async () => {
    installFetch();
    window.localStorage.setItem('ai-control.story.view', 'story');
    const page = render(<App />);
    await ready();
    await waitFor(() => expect(document.querySelector('.mode-modal')).toBeNull());
    act(() => { window.dispatchEvent(new CustomEvent('story:view', { detail: { on: false } })); });
    await screen.findByTestId('mode-modal');
    page.unmount();
    installFetch({ real: true });
    window.localStorage.setItem('ai-control.story.view', 'story');
    render(<App />); await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(window.localStorage.getItem('ai-control.story.view')).toBe('demo');
    expect(screen.queryByTestId('story-toggle-story')).not.toBeInTheDocument();
  });

  test('Console prepared tokens stay redacted, explicitly empty and shared with token details', async () => {
    const calls = installFetch({ real: true });
    const privateJwt = ['eyJhbGciOiJub25lIn0', 'eyJzdWIiOiJwcml2YXRlIn0', 'signature'].join('.');
    const upstream = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url, init) => {
      if (!String(url).endsWith('/evidence')) return upstream(url, init);
      calls.push({ path: String(url), method: init.method || 'GET', workspace: new Headers(init.headers).get('x-workspace-id') });
      return { ok: true, status: 200, json: async () => ({ source: 'real', hops: [{ ...RUN.hops[0], response: { status: 200, body: { access_token: '[redacted token]' } } }], tokens: [
        { id: 'one', idx: 1, role: 'Access token', raw: null, label: 'REAL', payload: { sub: 'redacted-person' }, header: { alg: 'none' }, seen: [{ n: 1, text: 'sent' }] },
        { id: 'two', idx: 2, role: 'Access token', raw: null, label: 'REAL', payload: { sub: 'second-redacted-person' }, header: { alg: 'none' }, seen: [{ n: 1, text: 'returned' }] },
      ], trace: [], record: { source: 'real', runId: 'run-1', rows: [], coverage: {}, reasons: {}, partial: {}, summary: {}, window: {}, excerpt: true } }) };
    });
    render(<App />); await realReady(); await run();
    const token = await screen.findByTestId('console-token-1');
    expect(token).not.toHaveTextContent('MOCK');
    expect(token).not.toHaveTextContent('Opens its own'); // the retired selector did not unlock raw tokens
    fireEvent.click(within(token).getByRole('button', { name: 'Expand token' }));
    expect(token).toHaveTextContent('redacted-person');
    expect(document.body).not.toHaveTextContent(privateJwt);
    fireEvent.click(within(token).getByRole('button', { name: 'Pop out token 1' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('redacted-person');
    expect(calls.filter((call) => call.path === '/api/run/run-1/evidence')).toHaveLength(1);
    expect(document.querySelectorAll('.agentcol__dock')).toHaveLength(1);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close', exact: true }));
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    const evidence = await screen.findByTestId('evidence-column');
    fireEvent.click(within(evidence).getByTestId('evtab-tokens'));
    expect(within(evidence).getByTestId('token-card-1')).toHaveTextContent('step 1');
    expect(within(evidence).getByTestId('token-card-2')).toHaveTextContent('step 1');
    expect(within(evidence).getByTestId('tokens-detail')).toHaveTextContent('redacted-person');
    fireEvent.click(within(evidence).getByTestId('token-card-2'));
    expect(within(evidence).getByTestId('tokens-detail')).toHaveTextContent('second-redacted-person');
    expect(within(evidence).queryByTestId('tokens-empty')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(privateJwt);
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(1, 'opening Details and Tokens must not start another run');
  });


  test('Real Console Trace and Details render only the corresponding redacted evidence hops', async () => {
    const secretMarker = 'raw-real-response-must-never-render';
    const rawHops = [{ ...RUN.hops[0], response: { status: 200, body: { echoed: secretMarker } } }];
    const redactedHops = [{ ...RUN.hops[0], response: { status: 200, body: { echoed: '[redacted]' } } }];
    installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      const path = String(url);
      if (path === '/api/run/c1') return { ok: true, status: 200, json: async () => ({ ...RUN, source: 'real', hops: rawHops }) };
      if (path === '/api/run/run-1/evidence') return { ok: true, status: 200, json: async () => ({ source: 'real', hops: redactedHops, tokens: [], trace: [], record: { source: 'real', runId: 'run-1', rows: [], coverage: {}, reasons: {}, partial: {}, summary: {}, window: {}, excerpt: true } }) };
      return upstream(url, init);
    });
    render(<App />); await realReady(); await run();
    expect(await screen.findByTestId('tokens-empty')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Expand step 1' }));
    const expandedTrace = within(screen.getByTestId('console-trace-1'));
    expect(expandedTrace.getByRole('button', { name: 'Request' })).toHaveAttribute('aria-expanded', 'false');
    expect(expandedTrace.getByRole('button', { name: 'Response' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('console-trace-1')).not.toHaveTextContent('credential');
    fireEvent.click(expandedTrace.getByRole('button', { name: 'Request' }));
    expect(expandedTrace.getByRole('button', { name: 'Request' })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(expandedTrace.getByRole('button', { name: 'Response' }));
    expect(screen.getByTestId('console-trace-1')).toHaveTextContent('[redacted]');
    expect(document.body).not.toHaveTextContent(secretMarker);
    fireEvent.click(screen.getByRole('button', { name: 'Pop out step 1' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('[redacted]');
    expect(document.body).not.toHaveTextContent(secretMarker);
    expect(screen.getByRole('dialog')).not.toHaveTextContent(secretMarker);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close', exact: true }));
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('1 of 1 hops'));
    expect(await screen.findByTestId('evidence-column')).toHaveTextContent('[redacted]');
    expect(document.body).not.toHaveTextContent(secretMarker);
  });

  test('Details reports pending and failed prepared evidence instead of an empty run, with an explicit retry', async () => {
    installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    let evidenceCalls = 0;
    let releaseEvidence;
    let prepared = new Promise((resolve) => { releaseEvidence = () => resolve({ ok: false, status: 503, json: async () => ({ message: 'Synthetic evidence preparation failed.' }) }); });
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      if (String(url) === '/api/run/run-1/evidence') {
        evidenceCalls += 1;
        if (evidenceCalls === 1) return prepared;
        return { ok: true, status: 200, json: async () => ({ source: 'real', hops: RUN.hops, tokens: [], trace: [], record: { source: 'real', runId: 'run-1', rows: [], coverage: {}, reasons: {}, partial: {}, summary: {}, window: {}, excerpt: true } }) };
      }
      return upstream(url, init);
    });
    render(<App />); await realReady(); await run();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('details-evidence-status')).toHaveTextContent('Preparing redacted evidence');
    for (const view of ['sequence', 'reel', 'topology', 'tokens', 'flow']) {
      fireEvent.click(screen.getByTestId(`evtab-${view}`));
      expect(screen.queryByTestId(`${view}-starter`)).not.toBeInTheDocument();
      expect(screen.getByTestId('evidence-count')).toHaveTextContent('preparing redacted evidence');
    }
    expect(screen.queryByTestId('toggle-run-record')).not.toBeInTheDocument();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent(RUN.text);
    await act(async () => { releaseEvidence(); await prepared; });
    expect(await screen.findByTestId('details-evidence-status')).toHaveTextContent('Synthetic evidence preparation failed.');
    expect(screen.getByTestId('details-evidence-status')).toHaveAttribute('role', 'alert');
    expect(screen.queryByTestId('tokens-starter')).not.toBeInTheDocument();
    expect(screen.getByTestId('evidence-count')).toHaveTextContent('evidence unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Retry evidence preparation' }));
    expect(await screen.findByTestId('details-evidence-status')).toHaveTextContent('Preparing redacted evidence');
    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('2 of 2 hops'));
    expect(screen.queryByTestId('details-evidence-status')).not.toBeInTheDocument();
    expect(screen.getByTestId('toggle-run-record')).toBeInTheDocument();
    expect(evidenceCalls).toBe(2);
  });

  test('Real transcript steps wait for matching prepared evidence instead of rendering raw run hops', async () => {
    const secretMarker = 'raw-real-query-must-never-render';
    const rawHops = [{ ...RUN.hops[0], request: { ...RUN.hops[0].request, url: `https://gateway.invalid/card?credential=${secretMarker}` } }];
    const redactedHops = [{ ...RUN.hops[0], request: { ...RUN.hops[0].request, url: 'https://gateway.invalid/card?credential=[redacted]' } }];
    installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    let releaseEvidence;
    let prepareEvidence;
    const prepared = new Promise((resolve) => { prepareEvidence = resolve; });
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      const path = String(url);
      if (path === '/api/run/c1') {
        return { ok: true, status: 200, json: async () => ({ ...RUN, source: 'real', hops: rawHops }) };
      }
      if (path === '/api/run/run-1/evidence') {
        releaseEvidence = () => prepareEvidence({ ok: true, status: 200, json: async () => ({ source: 'real', hops: redactedHops, tokens: [], trace: [], record: { source: 'real', runId: 'run-1', rows: [], coverage: {}, reasons: {}, partial: {}, summary: {}, window: {}, excerpt: true } }) });
        return prepared;
      }
      return upstream(url, init);
    });
    render(<App />); await realReady();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    fireEvent.click(screen.getByRole('switch', { name: 'Show each step' }));
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    await run();
    expect(screen.queryByTestId('turn-steps')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(secretMarker);
    await act(async () => { releaseEvidence(); await prepared; });
    expect(await screen.findByTestId('turn-steps')).toHaveTextContent('credential=[redacted]');
    expect(document.body).not.toHaveTextContent(secretMarker);
  });

  test('the external shell uses kit destination callbacks, not storage polling or DOM switches', async () => {
    const calls = installFetch();
    const query = vi.spyOn(document, 'querySelector');
    const add = vi.spyOn(window, 'addEventListener');
    render(<App />); await ready();
    expect(document.querySelectorAll('[data-testid="shell-bar"]')).toHaveLength(1);
    expect(add.mock.calls.some(([event, listener, options]) => event === 'click' && !options && String(listener).includes('JSON.parse(sessionStorage'))).toBe(false);
    query.mockClear();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByRole('heading', { name: 'One PingAir day: agent and evidence' })).toBeInTheDocument();
    // Details keeps the Console switch, not the retired Show details control, including in the phone sheet.
    expect(await screen.findByRole('button', { name: 'Console view', exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menu-button'));
    expect(screen.getByTestId('extra-view-switch-sheet')).toHaveAccessibleName('Console view');
    fireEvent.click(screen.getByTestId('menu-button'));
    expect(query.mock.calls.some(([selector]) => selector === '[data-testid="extra-view-switch"]')).toBe(false);
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(0);
  });

  test('Console opens no consumer landing or Classic view, including retired URL and storage choices', async () => {
    sessionStorage.setItem('agentRun.console:ai-control', JSON.stringify('classic'));
    history.replaceState({}, '', '/?classic=1&full=1');
    installFetch(); render(<App />); await ready();
    expect(screen.getByTestId('console-view')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Back to site/ })).not.toBeInTheDocument();
    expect(document.querySelector('.site-hero')).toBeNull();
    expect(screen.queryByText('Classic view')).not.toBeInTheDocument();
  });

  test('Console and phone Story slots share one controller without announcement recursion', async () => {
    const calls = installFetch(); render(<App />); await ready();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    fireEvent.click(screen.getByTestId('menu-button'));
    const sheet = within(screen.getByTestId('menu-sheet'));
    expect(sheet.getByTestId('story-toggle-story')).toHaveAttribute('aria-pressed', 'false');
    expect(sheet.queryByTestId('sheet-story-toggle')).toBeNull();
    fireEvent.click(sheet.getByTestId('story-toggle-story'));
    expect(await screen.findByTestId('story-bar')).toBeInTheDocument();
    for (const button of screen.getAllByTestId('story-toggle-story')) expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(errors).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('console-view')).not.toBeInTheDocument());
    // Details supplies its own embedded Demo | Story control after the kit switches destination.
    fireEvent.click(within(screen.getByTestId('menu-sheet')).getByRole('button', { name: 'Demo', exact: true }));
    expect(await screen.findByTestId('console-view')).toBeInTheDocument();
    expect(errors).not.toHaveBeenCalled();
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(0);
  });

  test('Story opens its supported Details target and restores Console without starting a run', async () => {
    const calls = installFetch(); render(<App />); await ready();
    fireEvent.click(screen.getByTestId('story-toggle-story'));
    await waitFor(() => expect(screen.getByTestId('story-toggle-story')).toHaveAttribute('aria-pressed', 'true'));
    expect(await screen.findByTestId('story-bar')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('console-view')).not.toBeInTheDocument());
    expect(screen.getByTestId('composer-input')).toBeInTheDocument();
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(0);
    fireEvent.click(screen.getByTestId('story-toggle-demo'));
    expect(await screen.findByTestId('console-view')).toBeInTheDocument();
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(0);
  });

  test('real mode disables Story and keeps the Real state, never replacing it with Mock', async () => {
    const calls = installFetch({ real: true });
    window.localStorage.setItem('ai-control.story.view', 'story');
    render(<App />);
    await realReady();
    expect(window.localStorage.getItem('ai-control.story.view')).toBe('demo');
    expect(screen.queryByTestId('story-toggle-story')).not.toBeInTheDocument();
    expect(screen.queryByTestId('story-bar')).not.toBeInTheDocument();
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(0);
  });

  test('reload, view navigation and replay never re-issue a Real call', async () => {
    const calls = installFetch();
    const page = render(<App />); await ready(); await run();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(1);
    page.unmount(); render(<App />);
    await waitFor(() => expect(screen.getAllByText(RUN.text).length).toBeGreaterThan(0));
    await waitFor(() => expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(2)); // Mock rebuild only
  });

  test('a Real reload restores shown text without any run request', async () => {
    const calls = installFetch({ real: true });
    const page = render(<App />); await realReady(); await run();
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(1);
    page.unmount(); render(<App />);
    await waitFor(() => expect(screen.getAllByText(RUN.text).length).toBeGreaterThan(0));
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(1);
  });

  test('browser keeps one workspace header across create, decision, retry and read-only restoration', async () => {
    const calls = installFetch();
    const page = render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    fireEvent.click(screen.getByTestId('c14-approve'));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry approved action once' }));
    await screen.findByText('The retry completed once.');
    page.unmount(); render(<App />); await ready();
    expect(calls.every((call) => call.workspace === window.sessionStorage.getItem('ai-control.workspace'))).toBe(true);
    expect(calls.find((call) => call.path.endsWith('/file'))?.workspace).toBe(calls[0].workspace);
  });

  test('a remembered-on Run record toggle and its evidence agree immediately after remount', async () => {
    const calls = installFetch();
    const page = render(<App />); await ready(); await run();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    fireEvent.click(await screen.findByTestId('toggle-run-record'));
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/api/run/run-1/evidence')).toHaveLength(1);
    page.unmount(); render(<App />);
    fireEvent.click(await screen.findByTestId('extra-view-switch'));
    await waitFor(() => expect(screen.getByTestId('toggle-run-record')).toHaveAttribute('aria-pressed', 'true'));
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(screen.getByTestId('toggle-run-record')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(calls.filter((call) => call.path === '/api/run/run-1/evidence')).toHaveLength(2));
    expect(calls.filter((call) => /^\/api\/run\/c\d+$/.test(call.path))).toHaveLength(2); // one original run and the ordinary Mock rebuild only
  });

  test('no-match and failed turns never fabricate an overall outcome or governance reply', async () => {
    installFetch();
    render(<App />); await ready();
    await submit('<img src=x onerror=alert(1)>');
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('I will not improvise a privileged action.');
    expect(screen.queryByTestId('console-turn-outcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('console-turn-governance')).not.toBeInTheDocument();
    const upstream = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init = {}) => String(url).split('?')[0] === '/api/run/c1'
      ? Promise.resolve({ ok: false, status: 503, json: async () => ({ message: 'Synthetic setup failure.' }) }) : upstream(url, init));
    await run();
    expect(screen.getAllByTestId('turn-answer-text').at(-1)).toHaveTextContent('Synthetic setup failure.');
    expect(screen.queryByTestId('console-turn-outcome')).not.toBeInTheDocument();
    expect(screen.queryByTestId('console-turn-governance')).not.toBeInTheDocument();
  });

  test('C14 restoration updates only its linked turn, not another C14 conversation', async () => {
    installFetch({ multipleC14: true });
    const page = render(<App />); await ready();
    await run(PROMPTS.at(-1).text);
    const firstCard = await screen.findByTestId('c14-approval');
    const firstDecision = within(firstCard).getByTestId('c14-deny'); fireEvent.click(firstDecision);
    await screen.findByText('First conversation denied.');
    await run(PROMPTS.at(-1).text);
    expect(screen.getByText('First conversation denied.')).toBeInTheDocument(); expect(screen.getByText('Held reply 2.')).toBeInTheDocument();
    page.unmount(); render(<App />); await ready();
    await waitFor(() => expect(screen.getAllByTestId('turn-answer-text').map((el) => el.textContent)).toEqual(['First conversation denied.', 'Held reply 2.']));
    expect(await screen.findByTestId('c14-approval')).toHaveTextContent('SearchIndexTool');
    expect(screen.getByText('First conversation denied.')).toBeInTheDocument();
    const writes = globalThis.fetch.mock.calls.filter(([url, init]) => /^\/api\/run\/(?:c14$|run-c14-\d+\/approval$)/.test(String(url)) && (init?.method || 'GET') !== 'GET');
    expect(writes).toHaveLength(3); // two initial explicit runs plus the initial denial, nothing on reload
  });

  test('C14 keeps one run and one hold through views, allows a separate approver and one explicit retry', async () => {
    const calls = installFetch();
    render(<App />); await ready();
    await run(PROMPTS.at(-1).text);
    expect(await screen.findByTestId('c14-approval')).toHaveTextContent('Jordan Lee');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Alex Morgan');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Requester');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Approver');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('SearchIndexTool for ZRH-204');
    expect(calls.filter((c) => c.path === '/api/run/c14')).toHaveLength(1);
    expect(screen.getByTestId('console-view')).toBeInTheDocument();
    expect(screen.getByTestId('c14-approval')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('c14-approval')).toBeInTheDocument();
    expect(screen.getByTestId('evidence-column')).toHaveTextContent('run-c14');
    // Details shares the kit prompt drop-down, not a second set of fourteen chips.
    expect(document.querySelectorAll('.wtt__chip')).toHaveLength(0);
    expect(screen.getByTestId('wtt-select').querySelectorAll('option')).toHaveLength(15);
    expect(document.querySelectorAll('.agentcol__dock')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('c14-approve'));
    expect(await screen.findByRole('button', { name: 'Retry approved action once' })).toBeInTheDocument();
    expect(calls.filter((c) => c.path.endsWith('/approval')).map((c) => c.body)).toEqual([{ decision: 'approve', approver: 'jordan.lee', authLevel: 2 }]);
    expect(calls.filter((c) => c.path === '/api/run/c14')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Retry approved action once' }));
    expect(await screen.findByTestId('c14-approval')).toHaveTextContent('Single-use approval consumed');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('No further retry is available');
    expect(screen.queryByTestId('c14-approve')).not.toBeInTheDocument();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The retry completed once.');
    expect(calls.filter((c) => c.path === '/api/run/c14')).toHaveLength(2);
    expect(calls.at(-1).body.approvalId).toBe('apr-c14');
    expect(calls.filter((c) => c.path.endsWith('/approval'))).toHaveLength(1);
  });

  test('C14 approval cannot start another chapter before its one explicit Retry', async () => {
    const calls = installFetch();
    render(<App />); await ready();
    await run(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-approve'));
    expect(await screen.findByRole('button', { name: 'Retry approved action once' })).toBeInTheDocument();
    await preset(PROMPTS[0].text);
    await submit(PROMPTS[0].text);
    expect(await screen.findByText('Jordan Lee approved this action, but it has not run. Retry the approved action once before starting another prompt.')).toBeInTheDocument();
    expect(calls.filter((call) => call.path === '/api/run/c14')).toHaveLength(1);
    expect(calls.filter((call) => call.path === '/api/run/c1')).toHaveLength(0);
    expect(calls.filter((call) => call.path.endsWith('/approval'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Retry approved action once' })).toBeEnabled();
  });

  test('C14 accepts only one Retry activation in the same React event turn', async () => {
    const calls = installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    let release;
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      if (url === '/api/run/c14' && init.body && JSON.parse(init.body).approvalId) {
        return new Promise((resolve) => { release = () => resolve({ ok: true, status: 200, json: async () => C14_RUN_APPROVED }); });
      }
      return upstream(url, init);
    });
    render(<App />); await ready();
    await run(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-approve'));
    const retries = () => globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/run/c14' && init?.body && JSON.parse(init.body).approvalId);
    await waitFor(() => expect(screen.getByTestId('c14-retry')).toBeEnabled());
    act(() => {
      screen.getByTestId('c14-retry').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      screen.getByTestId('c14-retry').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(screen.getByTestId('c14-retry')).toBeDisabled();
    await waitFor(() => expect(retries()).toHaveLength(1));
    await act(async () => { release(); });
    expect(await screen.findByText('The retry completed once.')).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/run/c14')).toHaveLength(2);
  });

  test('Console Story publishes explicit terminal denial only when the run supplies that state', () => {
    expect(ConsoleStoryApi({ story: { holdApproved: false } }).holdApproved).toBe(false);
    expect(ConsoleStoryApi({ story: { holdApproved: undefined } })).toHaveProperty('holdApproved', undefined);
    expect(ConsoleStoryApi({ story: {} })).not.toHaveProperty('holdApproved');
    expect(ConsoleStoryApi({})).not.toHaveProperty('holdApproved');
  });

  test('C14 failed Real retry stays visibly errored and loads the same workspace evidence', async () => {
    const calls = installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      if (String(url) === '/api/run/run-c14/approval') throw new Error('Real decisions belong to the external channel.');
      if (String(url) === '/api/run/c14') {
        if (!init.body || !JSON.parse(init.body).approvalId) return { ok: true, status: 200, json: async () => ({ ...C14_RUN, source: 'real', hold: { ...C14_RUN.hold, requester: null, approver: null, retryable: true } }) };
        return { ok: true, status: 200, json: async () => ({ ...C14_RUN, source: 'real', runWarning: 'The retry gateway could not be reached.', decision: { outcome: 'ERROR', text: 'Earlier exchanges are preserved.' }, text: 'Earlier exchanges are preserved.', hold: { ...C14_RUN.hold, requester: null, approver: null, status: 'consumed', retryable: false } }) };
      }
      return upstream(url, init);
    });
    render(<App />); await realReady(); await run(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-retry'));
    await screen.findByTestId('tokens-empty');
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The chapter is incomplete: The retry gateway could not be reached.'));
    expect(screen.getByRole('alert')).toHaveTextContent('The run is incomplete. The retry gateway could not be reached.');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Single-use approval consumed');
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/run/c14' && JSON.parse(init.body).approvalId)).toHaveLength(1);
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    fireEvent.click(await screen.findByTestId('toggle-run-record'));
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    const evidence = calls.filter((call) => call.path.endsWith('/evidence'));
    expect(evidence).toHaveLength(2); // initial hold and retry warning; Details shares the latest already-loaded evidence
    expect(evidence.every((call) => call.path === '/api/run/run-c14/evidence')).toBe(true);
    expect(evidence.every((call) => call.workspace === window.sessionStorage.getItem('ai-control.workspace'))).toBe(true);
  });

  test('C14 same-run Evidence reveals the stored Slack reference, decision and retry after the original hold', async () => {
    const calls = installFetch();
    render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('3 of 4 hops'));
    fireEvent.click(screen.getByTestId('c14-deny'));
    await waitFor(() => expect(screen.getByTestId('evidence-count')).toHaveTextContent('5 of 5 hops'));
    expect(screen.getByTestId('evtab-sequence')).toHaveAttribute('aria-pressed', 'true');
    expect(calls.filter((call) => call.path === '/api/run/c14')).toHaveLength(1);
  });

  test('C14 Run record refreshes for a same-run decision and failed retry warning survives reload', async () => {
    const calls = installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    let savedFailedRetry = null;
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      const route = String(url).split('?')[0];
      if (route === '/api/run/run-c14/approval') throw new Error('Real decisions belong to the external channel.');
      if (route === '/api/run/c14') {
        if (!init.body || !JSON.parse(init.body).approvalId) return { ok: true, status: 200, json: async () => ({ ...C14_RUN, source: 'real', hold: { ...C14_RUN.hold, requester: null, approver: null, retryable: true } }) };
        const data = { ...C14_RUN, source: 'real', runWarning: 'The retry gateway could not be reached.', decision: { outcome: 'ERROR', text: 'Earlier exchanges are preserved.' }, text: 'Earlier exchanges are preserved.', hold: { ...C14_RUN.hold, requester: null, approver: null, status: 'consumed', retryable: false } };
        savedFailedRetry = data;
        return { ok: true, status: 200, json: async () => savedFailedRetry };
      }
      if (route === `/api/run/${C14_RUN.id}/file`) return { ok: true, status: 200, json: async () => savedFailedRetry };
      return upstream(url, init);
    });
    render(<App />); await realReady(); await run(PROMPTS.at(-1).text);
    await screen.findByTestId('tokens-empty');
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    fireEvent.click(await screen.findByTestId('toggle-run-record')); expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).endsWith('/evidence'))).toHaveLength(1);
    fireEvent.click(screen.getByTestId('c14-retry'));
    await act(async () => {});
    await act(async () => {});
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/run/c14' && JSON.parse(init.body).approvalId).length).toBe(1));
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The chapter is incomplete: The retry gateway could not be reached.'));
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).endsWith('/evidence'))).toHaveLength(2));
    await act(async () => {});
    expect(window.sessionStorage.getItem('ai-control.c14.run')).toBe('run-c14');
    expect(window.sessionStorage.getItem('agent-run.chat:ai-control')).toMatch(/ucId.*c14/);
    cleanup(); vi.restoreAllMocks(); render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    expect(window.sessionStorage.getItem('ai-control.c14.run')).toBe('run-c14');
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url]) => url === '/api/run/run-c14/file')).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The chapter is incomplete: The retry gateway could not be reached.'));
    expect(screen.getByRole('alert')).toHaveTextContent('The run is incomplete. The retry gateway could not be reached.');
    expect(screen.queryByTestId('c14-retry')).not.toBeInTheDocument();
  });

  test('C14 transport refusal after consuming the retry keeps the original run and its error visible', async () => {
    installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      if (String(url) === '/api/run/c14' && init.body && JSON.parse(init.body).approvalId) {
        return { ok: false, status: 503, json: async () => ({ error: 'upstream_failure', message: 'The configured gateway could not be reached.', run: { ...C14_RUN, source: 'real', hold: { ...C14_RUN.hold, requester: null, approver: null, status: 'consumed', retryable: false } } }) };
      }
      if (String(url) === '/api/run/c14') return { ok: true, status: 200, json: async () => ({ ...C14_RUN, source: 'real', hold: { ...C14_RUN.hold, requester: null, approver: null, retryable: true } }) };
      return upstream(url, init);
    });
    render(<App />); await realReady(); await run(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-retry'));
    expect(await screen.findByTestId('c14-approval')).toHaveTextContent('The configured gateway could not be reached');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Single-use approval consumed');
    expect(screen.queryByTestId('c14-retry')).not.toBeInTheDocument();
  });

  test('C14 protocol-refused Real retry immediately keeps the consumed run and removes Retry across reload', async () => {
    installFetch({ real: true });
    const upstream = globalThis.fetch.getMockImplementation();
    let savedFailedRetry = null;
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      const route = String(url).split('?')[0];
      if (route === '/api/run/c14' && init.body && JSON.parse(init.body).approvalId) {
        savedFailedRetry = { ...C14_RUN, source: 'real', runWarning: 'The C14 MCP initialize response was refused or unreadable (HTTP 403). No SearchIndexTool call was made.', decision: { outcome: 'ERROR', text: 'Earlier exchanges are preserved.' }, text: 'Earlier exchanges are preserved.', hold: { ...C14_RUN.hold, requester: null, approver: null, status: 'consumed', retryable: false }, hops: [...C14_RUN.hops, { n: 4, kind: 'upstream-failure', title: 'initialize on opensearch-hitl2', from: 'agent', to: 'gateway', verdict: 'info', source: 'real', response: { status: 403, body: { error: { message: 'Synthetic setup refusal.' } } } }] };
        return { ok: true, status: 200, json: async () => savedFailedRetry };
      }
      if (route === '/api/run/c14') return { ok: true, status: 200, json: async () => ({ ...C14_RUN, source: 'real', hold: { ...C14_RUN.hold, requester: null, approver: null, retryable: true } }) };
      if (route === '/api/run/run-c14/file') return { ok: true, status: 200, json: async () => savedFailedRetry };
      return upstream(url, init);
    });
    const page = render(<App />); await realReady(); await run(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-retry'));
    await waitFor(() => expect(screen.getByTestId('c14-approval')).toHaveTextContent('Single-use approval consumed'));
    expect(screen.queryByTestId('c14-retry')).not.toBeInTheDocument();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The chapter is incomplete: The C14 MCP initialize response was refused or unreadable');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('2026-12-07T14:05:00.000Z');
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/run/c14' && JSON.parse(init.body).approvalId)).toHaveLength(1);
    page.unmount(); render(<App />); await realReady();
    await waitFor(() => expect(screen.getByTestId('c14-approval')).toHaveTextContent('Single-use approval consumed'));
    expect(screen.queryByTestId('c14-retry')).not.toBeInTheDocument();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('The chapter is incomplete: The C14 MCP initialize response was refused or unreadable');
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => url === '/api/run/c14' && JSON.parse(init.body).approvalId)).toHaveLength(1);
  });

  test('C14 Deny ends its turn with no retry and no approval call on held reload', async () => {
    const calls = installFetch();
    const page = render(<App />); await ready();
    await run(PROMPTS.at(-1).text);
    fireEvent.click(screen.getByTestId('c14-deny'));
    expect(await screen.findByText(/Jordan denied this transfer/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry approved action once' })).not.toBeInTheDocument();
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Approval denied');
    expect(calls.filter((c) => c.path.endsWith('/approval'))).toHaveLength(1);
    page.unmount(); render(<App />); await ready();
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('Jordan denied this transfer.'));
    expect(calls.filter((c) => c.path === `/api/run/${C14_RUN.id}/file`)).toHaveLength(1);
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Approval denied');
    expect(screen.queryByTestId('c14-approve')).not.toBeInTheDocument();
    expect(calls.filter((c) => c.path === '/api/run/c14')).toHaveLength(1);
    expect(calls.filter((c) => c.path.endsWith('/approval'))).toHaveLength(1);
  });

  test('C14 pending reload restores the same held run without a create, decision or retry', async () => {
    const calls = installFetch();
    const page = render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    const runId = window.sessionStorage.getItem('ai-control.c14.run');
    page.unmount(); render(<App />); await ready();
    expect(await screen.findByTestId('c14-approval')).toHaveTextContent('Jordan Lee');
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('active-run-id')).toHaveTextContent(runId);
    expect(calls.filter((c) => c.path === `/api/run/${C14_RUN.id}/file`)).toHaveLength(1);
    expect(calls.filter((c) => c.path === '/api/run/c14')).toHaveLength(1);
    expect(calls.filter((c) => c.path.endsWith('/approval'))).toHaveLength(0);
    expect(calls.filter((c) => c.body?.approvalId)).toHaveLength(0);
  });

  test('C14 shows an approver refusal without opening a second decision', async () => {
    const calls = installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    const refused = { ...C14_RUN, hold: { ...C14_RUN.hold, refusals: [{ code: 'self_approval', reason: 'Self-approval is forbidden.', at: '2026-12-07T14:00:00.000Z' }] } };
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      calls.push({ path: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith('/approval')) return { ok: false, status: 403, json: async () => ({ error: 'self_approval', message: 'The requester cannot approve their own call.', reason: 'Self-approval is forbidden.', run: refused }) };
      return upstream(url, init);
    });
    render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    fireEvent.click(screen.getByTestId('c14-approve'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Self-approval is forbidden.');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Recorded decision refusals (1)');
    fireEvent.click(screen.getByText('Recorded decision refusals (1)'));
    expect(within(screen.getByTestId('c14-approval')).getByRole('listitem')).toHaveTextContent('self_approval: Self-approval is forbidden.');
    expect(screen.getByTestId('c14-approve')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry approved action once' })).not.toBeInTheDocument();
  });

  test('C14 expired decision removes stale actions but preserves the recorded refusal', async () => {
    installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    const expired = { ...C14_RUN, hold: { ...C14_RUN.hold, status: 'expired', refusals: [{ code: 'approval_expired', reason: 'The approval request has expired.', at: '2026-12-07T14:06:00.000Z' }] } };
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      if (String(url).endsWith('/approval')) return { ok: false, status: 409, json: async () => ({ error: 'approval_expired', message: 'The approval request has expired.', reason: 'The approval request has expired.', run: expired }) };
      return upstream(url, init);
    });
    render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    fireEvent.click(screen.getByTestId('c14-approve'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The approval request has expired.');
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('approval_expired');
    expect(screen.queryByTestId('c14-approve')).not.toBeInTheDocument();
    expect(screen.queryByTestId('c14-deny')).not.toBeInTheDocument();
    expect(screen.queryByTestId('c14-retry')).not.toBeInTheDocument();
  });

  test('cancelling desktop or phone Reset preserves conversation, controlled draft, evidence and C14 storage', async () => {
    render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    await screen.findByTestId('c14-approval');
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Keep this draft' } });
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('active-run-id')).toHaveTextContent('run-c14');
    fireEvent.click(screen.getByTestId('view-menu'));
    const cancel = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const stored = sessionStorage.getItem('ai-control.c14.run');
    expect(stored).toBe('run-c14');
    expect(screen.getByTestId('reset')).toHaveTextContent('Reset');
    fireEvent.click(screen.getByTestId('reset'));
    fireEvent.click(screen.getByTestId('menu-button'));
    fireEvent.click(screen.getByTestId('sheet-reset'));
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('c14-approval')).toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).toHaveValue('Keep this draft');
    expect(screen.getByTestId('active-run-id')).toHaveTextContent('run-c14');
    expect(sessionStorage.getItem('ai-control.c14.run')).toBe(stored);
    expect(screen.getByTestId('evidence-column')).toBeInTheDocument();
  });

  for (const control of ['reset', 'sheet-reset']) test(`${control} preserves a live C14 hold first, then explicitly abandons local state without a decision or retry`, async () => {
    installFetch(); vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />); await ready(); await run(PROMPTS.at(-1).text);
    await screen.findByTestId('c14-approval');
    fireEvent.change(screen.getByTestId('composer-input'), { target: { value: 'Keep this until confirmed' } });
    if (control === 'sheet-reset') fireEvent.click(screen.getByTestId('menu-button'));
    const stored = sessionStorage.getItem('ai-control.c14.run');
    const initialCalls = globalThis.fetch.mock.calls.filter(([url, init]) => (init?.method || 'GET') !== 'GET' && String(url).split('?')[0].startsWith('/api/run/')).map(([url, init]) => ({ path: String(url), body: JSON.parse(init.body) }));
    expect(initialCalls).toEqual([{ path: '/api/run/c14', body: { prompt: PROMPTS.at(-1).text, settings: {} } }]);
    const mutatingCalls = () => globalThis.fetch.mock.calls.filter(([url, init]) => (init?.method || 'GET') !== 'GET' && String(url).split('?')[0].startsWith('/api/run/'));
    fireEvent.click(screen.getByTestId(control));
    expect(await screen.findByText(/The held call could not be denied at the configured AI Control product/)).toBeInTheDocument();
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('Approve');
    expect(screen.getByTestId('composer-input')).toHaveValue('Keep this until confirmed');
    expect(sessionStorage.getItem('ai-control.c14.run')).toBe(stored);
    expect(mutatingCalls()).toHaveLength(1);
    if (control === 'sheet-reset') fireEvent.click(screen.getByTestId('menu-button'));
    fireEvent.click(screen.getByTestId(control));
    await waitFor(() => expect(document.querySelectorAll('.turn')).toHaveLength(0));
    expect(window.confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('c14-approval')).not.toBeInTheDocument();
    expect(screen.getByTestId('composer-input')).toHaveValue(''); expect(screen.getByTestId('composer-input')).toBeEnabled();
    expect(sessionStorage.getItem('ai-control.c14.run')).toBeNull(); expect(sessionStorage.getItem('ai-control.c14.turns')).toBeNull();
    expect(mutatingCalls()).toHaveLength(1);
    expect(mutatingCalls().every(([, init]) => !/approvalId|decision|tools\/call/.test(init.body))).toBe(true);
  });

  test('Real Console reports evidence pending, named failure and retry without rendering raw hops or calling the run again', async () => {
    installFetch({ real: true });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const upstream = globalThis.fetch.getMockImplementation();
    let release; let evidencePhase = 'deferred';
    globalThis.fetch.mockImplementation((url, init = {}) => {
      const route = String(url).split('?')[0];
      if (route === '/api/run/run-1/evidence') {
        if (evidencePhase === 'failed') return Promise.reject(new Error('Evidence service unavailable.'));
        if (evidencePhase === 'recovered') return Promise.resolve({ ok: true, status: 200, json: async () => ({ source: 'real', hops: RUN.hops, tokens: [], trace: [], record: { source: 'real' } }) });
        return new Promise((resolve) => { release = () => resolve({ ok: false, status: 503, json: async () => ({ error: 'temporary', message: 'Evidence service unavailable.' }) }); });
      }
      return upstream(url, init);
    });
    render(<App />); await realReady();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    const evidenceFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      const route = String(url).split('?')[0];
      if (route === '/api/run/c1') return { ok: true, status: 200, json: async () => ({ ...RUN, source: 'real', hops: [{ ...RUN.hops[0], response: { status: 200, body: { raw: 'RAW_UPSTREAM_EVIDENCE_SECRET' } } }] }) };
      return evidenceFetch(url, init);
    });
    await act(async () => {});
    await screen.findByTestId('composer-input');
    await run(PROMPTS[0].text);
    expect(await screen.findByTestId('turn-answer-text')).toHaveTextContent(RUN.text);
    await screen.findByTestId('ca-agent-slot');
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([url]) => String(url).split('?')[0] === '/api/run/run-1/evidence')).toBe(true));
    expect(await screen.findAllByRole('status', { name: 'Loading prepared evidence' })).toHaveLength(3);
    expect(screen.queryByTestId('tokens-empty')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain('RAW_UPSTREAM_EVIDENCE_SECRET');
    expect(screen.queryByText('Serve booking')).not.toBeInTheDocument();
    await act(async () => release());
    expect(await screen.findAllByTestId('console-evidence-error')).toHaveLength(3);
    expect(screen.getAllByText(/Evidence service unavailable/)).toHaveLength(3);
    expect(screen.queryByText('This run carries no tokens.')).not.toBeInTheDocument();
    expect(screen.queryByText('Serve booking')).not.toBeInTheDocument();
    evidencePhase = 'failed';
    fireEvent.click(screen.getAllByRole('button', { name: 'Try evidence again' })[0]);
    expect(await screen.findAllByTestId('console-evidence-error')).toHaveLength(3);
    evidencePhase = 'recovered';
    fireEvent.click(screen.getAllByRole('button', { name: 'Try evidence again' })[0]);
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).split('?')[0] === '/api/run/run-1/evidence')).toHaveLength(3));
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).split('?')[0] === '/api/run/c1')).toHaveLength(1);
    expect(await screen.findByTestId('console-trace-1')).toBeInTheDocument();
    expect(screen.getByTestId('console-trace-1')).not.toHaveTextContent('RAW_UPSTREAM_EVIDENCE_SECRET');
  });

  test('C14 pending restoration never persists its transient status as the saved reply', async () => {
    const saved = { v: 1, turns: [{ said: 'Original C14 question', status: 'done', ucId: 'c14', interrupted: true }] };
    sessionStorage.setItem('agent-run.chat:ai-control', JSON.stringify(saved));
    sessionStorage.setItem('ai-control.c14.run', C14_RUN.id);
    sessionStorage.setItem('ai-control.c14.turns', JSON.stringify([C14_RUN.id]));
    let release;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    globalThis.fetch = vi.fn((url) => String(url).split('?')[0] === `/api/run/${C14_RUN.id}/file` ? new Promise((resolve) => { release = resolve; }) : Promise.resolve({ ok: true, status: 200, json: async () => info(false) }));
    render(<App />); await ready();
    await waitFor(() => expect(release).toBeTypeOf('function'));
    expect(window.sessionStorage.getItem('agent-run.chat:ai-control')).toBe(JSON.stringify(saved));
    expect(window.sessionStorage.getItem('agent-run.chat:ai-control')).not.toContain('The saved C14 run is being restored');
    expect(document.querySelector('[data-testid="turn-answer-text"]')).toHaveTextContent('');
    await act(async () => { release({ ok: true, status: 200, json: async () => C14_RUN }); });
    expect(await screen.findByTestId('c14-approval')).toBeInTheDocument();
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent(C14_RUN.text);
    expect(window.sessionStorage.getItem('ai-control.c14.turns')).toBe(JSON.stringify([C14_RUN.id]));
  });

  test('C14 rejects and clears a non-C14 saved run without restoring or posting an action', async () => {
    const calls = installFetch();
    sessionStorage.setItem('ai-control.c14.run', 'other-run');
    sessionStorage.setItem('ai-control.c14.turns', JSON.stringify(['other-run']));
    render(<App />); await ready();
    expect(calls.filter((call) => call.path === '/api/run/other-run/file')).toHaveLength(0);
    expect(screen.queryByTestId('c14-approval')).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem('ai-control.c14.run')).toBeNull();
    expect(window.sessionStorage.getItem('ai-control.c14.turns')).toBeNull();
    expect(calls.filter((call) => /approval|approvalId/.test(call.path + JSON.stringify(call.body)))).toHaveLength(0);
  });

  test('C14 delayed restoration cannot return evidence after Start over', async () => {
    sessionStorage.setItem('agent-run.chat:ai-control', JSON.stringify({ v: 1, turns: [{ said: 'Saved C14 question', status: 'done', ucId: 'c14', interrupted: true }] }));
    sessionStorage.setItem('ai-control.c14.run', C14_RUN.id);
    sessionStorage.setItem('ai-control.c14.turns', JSON.stringify([C14_RUN.id]));
    let release;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    globalThis.fetch = vi.fn((url) => String(url).split('?')[0] === `/api/run/${C14_RUN.id}/file` ? new Promise((resolve) => { release = resolve; }) : Promise.resolve({ ok: true, status: 200, json: async () => info(false) }));
    render(<App />); await ready();
    await waitFor(() => expect(release).toBeTypeOf('function'));
    fireEvent.click(screen.getByTestId('reset'));
    await act(async () => { release({ ok: true, status: 200, json: async () => C14_RUN }); });
    expect(document.querySelectorAll('.turn')).toHaveLength(0);
    expect(screen.queryByTestId('c14-approval')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(screen.queryByTestId('active-run-id')).not.toBeInTheDocument();
    expect(sessionStorage.getItem('ai-control.c14.run')).toBeNull();
  });

  test('C14 delayed Mock restoration cannot return evidence after a Real mode switch', async () => {
    installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    let release;
    let realSelected = false;
    globalThis.fetch.mockImplementation(async (url, init) => {
      if (String(url).split('?')[0] === `/api/run/${C14_RUN.id}/file`) return new Promise((resolve) => { release = resolve; });
      const response = await upstream(url, init);
      if (String(url).startsWith('/api/info')) return { ...response, json: async () => ({ ...await response.json(), source: realSelected ? 'real' : 'mock' }) };
      if (String(url).startsWith('/api/mode')) realSelected = true;
      return response;
    });
    sessionStorage.setItem('agent-run.chat:ai-control', JSON.stringify({ v: 1, turns: [{ said: 'Saved C14 question', status: 'done', ucId: 'c14', interrupted: true }] }));
    sessionStorage.setItem('ai-control.c14.run', C14_RUN.id);
    sessionStorage.setItem('ai-control.c14.turns', JSON.stringify([C14_RUN.id]));
    render(<App />); await ready();
    await waitFor(() => expect(release).toBeTypeOf('function'));
    fireEvent.click(screen.getByTestId('mode-real'));
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([url]) => String(url).startsWith('/api/mode'))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
    await act(async () => { release({ ok: true, status: 200, json: async () => C14_RUN }); });
    expect(document.querySelectorAll('.turn')).toHaveLength(0);
    expect(screen.queryByTestId('c14-approval')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(screen.queryByTestId('active-run-id')).not.toBeInTheDocument();
    expect(screen.queryByText(C14_RUN.text)).not.toBeInTheDocument();
  });

  for (const kind of ['decision', 'retry']) {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    for (const outcome of ['success', 'error']) test(`C14 delayed ${kind} ${outcome} cannot restore evidence after Start over`, async () => {
      const delayed = installDelayedC14Mutation(kind, { failure: outcome === 'error' });
      render(<App />); await (kind === 'retry' ? realReady() : ready()); await run(PROMPTS.at(-1).text);
      fireEvent.click(screen.getByTestId(kind === 'decision' ? 'c14-approve' : 'c14-retry'));
      await waitFor(() => expect(delayed.requested()).toBe(true));
      expect(screen.getByTestId('reset')).toBeEnabled();
      fireEvent.click(screen.getByTestId('reset'));
      await act(async () => {}); // the pinned denyFailed branch is intentionally asynchronous
      fireEvent.click(screen.getByTestId('reset'));
      expect(screen.queryByTestId('c14-approval')).not.toBeInTheDocument();
      expect(screen.getByTestId('composer-input')).toBeEnabled();
      await act(async () => { delayed.release(); });
      expect(document.querySelectorAll('.turn')).toHaveLength(0);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('extra-view-switch'));
      expect(screen.queryByTestId('active-run-id')).not.toBeInTheDocument();
      expect(screen.queryByText(/Late (decision|retry) response|Late C14 mutation failed/)).not.toBeInTheDocument();
    });

    for (const outcome of ['success', 'error']) test(`C14 delayed ${kind} ${outcome} cannot restore evidence after a mode switch`, async () => {
      const delayed = installDelayedC14Mutation(kind, { failure: outcome === 'error' });
      render(<App />); await (kind === 'retry' ? realReady() : ready()); await run(PROMPTS.at(-1).text);
      fireEvent.click(screen.getByTestId(kind === 'decision' ? 'c14-approve' : 'c14-retry'));
      await waitFor(() => expect(delayed.requested()).toBe(true));
      fireEvent.click(screen.getByTestId(kind === 'decision' ? 'mode-real' : 'mode-mock'));
      await waitFor(() => expect(screen.getByTestId(kind === 'decision' ? 'mode-real' : 'mode-mock')).toHaveAttribute('aria-pressed', 'true'));
      await act(async () => { delayed.release(); });
      expect(document.querySelectorAll('.turn')).toHaveLength(0);
      expect(screen.queryByTestId('c14-approval')).not.toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('extra-view-switch'));
      expect(screen.queryByTestId('active-run-id')).not.toBeInTheDocument();
      expect(screen.queryByText(/Late (decision|retry) response|Late C14 mutation failed/)).not.toBeInTheDocument();
    });

    for (const outcome of ['success', 'error']) test(`C14 delayed ${kind} ${outcome} cannot update an unmounted consumer`, async () => {
      const delayed = installDelayedC14Mutation(kind, { failure: outcome === 'error' });
      const page = render(<App />); await (kind === 'retry' ? realReady() : ready()); await run(PROMPTS.at(-1).text);
      fireEvent.click(screen.getByTestId(kind === 'decision' ? 'c14-approve' : 'c14-retry'));
      await waitFor(() => expect(delayed.requested()).toBe(true));
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      page.unmount();
      await act(async () => { delayed.release(); });
      expect(errors.mock.calls.some((call) => call.some((arg) => /unmounted component|not wrapped in act/.test(String(arg))))).toBe(false);
    });
  }

  test('C14 delayed retry cannot replace a new run created after Start over', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const delayed = installDelayedC14Mutation('retry');
    const upstream = globalThis.fetch.getMockImplementation();
    let current = C14_RUN;
    globalThis.fetch.mockImplementation(async (url, init = {}) => {
      const response = await upstream(url, init);
      if (String(url) === '/api/run/c14' && !(init.body && JSON.parse(init.body).approvalId)) {
        current = { ...C14_RUN, id: 'run-c14-next', source: 'real', text: 'New Real conversation.', hold: { ...C14_RUN.hold, requester: null, approver: null, retryable: true } };
        return { ...response, json: async () => current };
      }
      return response;
    });
    render(<App />); await realReady(); await run(PROMPTS.at(-1).text);
    fireEvent.click(screen.getByTestId('c14-retry')); await waitFor(() => expect(delayed.requested()).toBe(true));
    fireEvent.click(screen.getByTestId('reset'));
    await act(async () => {});
    fireEvent.click(screen.getByTestId('reset'));
    await run(PROMPTS.at(-1).text);
    expect(screen.getByTestId('c14-retry')).toBeEnabled();
    await act(async () => { delayed.release(); });
    expect(screen.getByText('New Real conversation.')).toBeInTheDocument();
    expect(screen.queryByText('Late retry response.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(screen.getByTestId('active-run-id')).toHaveTextContent('run-c14-next');
  });

  test('C14 failed earlier restoration cannot associate a later reply with the wrong turn or mixed history', async () => {
    installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    const first = { ...C14_RUN, id: 'run-c14-first', text: 'First reply unavailable.' };
    const second = { ...C14_RUN, id: 'run-c14-second', text: 'Second restored reply.' };
    globalThis.fetch.mockImplementation(async (url, init) => {
      const route = String(url).split('?')[0];
      if (route === '/api/run/run-c14-first/file') return { ok: false, status: 404, json: async () => ({ error: 'run_not_found' }) };
      if (route === '/api/run/run-c14-second/file') return { ok: true, status: 200, json: async () => second };
      return upstream(url, init);
    });
    sessionStorage.setItem('ai-control.c14.run', second.id);
    sessionStorage.setItem('ai-control.c14.turns', JSON.stringify([first.id, second.id]));
    sessionStorage.setItem('agent-run.chat:ai-control', JSON.stringify({ v: 1, turns: [
      { said: 'Older ordinary question', ucId: 'c1', status: 'done', text: 'Ordinary answer.' },
      { said: 'First C14 prompt', ucId: 'c14', status: 'done', interrupted: true },
      { said: 'Second C14 prompt', ucId: 'c14', status: 'done', interrupted: true },
    ] }));
    render(<App />); await ready();
    await screen.findByTestId('c14-approval');
    await waitFor(() => expect(screen.getAllByTestId('turn-answer-text').map((el) => el.textContent)).toEqual(['Ordinary answer.', '', second.text]));
  });

  test('C14 restoration matches the capped chat suffix and restores active evidence after its turn is trimmed', async () => {
    installFetch({ multipleC14: true });
    const page = render(<App />); await ready();
    await submit(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-deny'));
    await waitFor(() => expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('First conversation denied.'));
    await submit(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-deny'));
    await waitFor(() => expect(screen.getAllByTestId('turn-answer-text').at(-1)).toHaveTextContent('Jordan denied this transfer.'));
    for (const prompt of PROMPTS.slice(0, -1)) await run(prompt.text);
    for (let index = 0; index < 16; index += 1) await submit(`Ordinary travel question ${index}`);
    await waitFor(() => expect(document.querySelectorAll('.turn')).toHaveLength(31)); // the saved chat itself is capped at 30; live React state remains intact
    const saved = JSON.parse(sessionStorage.getItem('ai-control.c14.turns'));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toBe('run-c14-2');
    page.unmount(); render(<App />); await ready();
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem('ai-control.c14.turns'))).toEqual(['run-c14-2']));
    await screen.findByTestId('c14-approval');
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('active-run-id')).toHaveTextContent('run-c14-2');
    expect(screen.queryByText('Held reply 1.')).not.toBeInTheDocument();
  });

  test('C14 denial updates its linked Console reply immediately without another turn or reload', async () => {
    installFetch();
    render(<App />); await ready();
    await submit(PROMPTS.at(-1).text);
    fireEvent.click(await screen.findByTestId('c14-deny'));
    await screen.findByText('Jordan denied this transfer.');
    expect(document.querySelectorAll('.turn')).toHaveLength(1);
    expect(screen.getByTestId('turn-answer-text')).toHaveTextContent('Jordan denied this transfer.');
  });

  test('C14 denial retains all five real corridors on the six-actor neutral graph in Console and Details', async () => {
    installFetch();
    render(<App />); await ready();
    const edges = observedEdges;
    await submit(PROMPTS.at(-1).text);
    await waitFor(() => expect(edges().filter(({ future }) => !future)).toHaveLength(3));
    fireEvent.click(await screen.findByTestId('c14-deny'));
    await screen.findByText('Jordan denied this transfer.');
    await waitFor(() => expect(edges().filter(({ future }) => !future)).toHaveLength(5));
    expect(edges().filter(({ future }) => !future).map(({ source, target }) => [source, target])).toEqual(expect.arrayContaining([
      ['agent', 'privilege'], ['gateway', 'privilege'], ['gateway', 'mcp'],
      ['privilege', 'hitl'], ['privilege', 'gateway'],
    ]));

    const actors = () => JSON.parse(screen.getByTestId('test-react-flow').getAttribute('data-nodes'));
    expect(actors()).toHaveLength(6);
    expect(actors()).toContainEqual({ id: 'hitl', label: 'Travel approver' });
    expect(actors().some(({ id }) => id === 'slack')).toBe(false);

    fireEvent.click(screen.getByTestId('extra-view-switch'));
    const details = await screen.findByTestId('evidence-column');
    expect(within(details).getByTestId('evidence-count')).toHaveTextContent('5 of 5 hops');
    fireEvent.click(within(details).getByTestId('evtab-topology'));
    expect(within(details).getByText('Travel approver', { exact: false })).toBeInTheDocument();
    expect(within(details).getByTestId('frame-5')).toHaveAccessibleName('Step 5, Jordan Lee denied the held action, denied');
    fireEvent.click(screen.getByRole('button', { name: 'Console view' }));
    expect(edges().filter(({ future }) => !future)).toHaveLength(5);
    await waitFor(() => expect(actors()).toContainEqual({ id: 'hitl', label: 'Travel approver' }));
  });

  test('C14 restoration links each fetched run’s complete same-run hop history', async () => {
    installFetch();
    const upstream = globalThis.fetch.getMockImplementation();
    const first = { ...C14_RUN, id: 'run-c14-1', text: 'First restored reply.' };
    const second = { ...C14_RUN, id: 'run-c14-2', text: 'Second restored reply.', hold: { ...C14_RUN.hold, status: 'approved' }, hops: [...C14_RUN.hops, { n: 3, kind: 'hitl-receipt', title: 'Jordan approved', verdict: 'ok', response: { status: 200, body: {} } }, { n: 4, kind: 'tool-dispatched', title: 'The observed retry completed', verdict: 'ok', response: { status: 200, body: {} } }] };
    globalThis.fetch.mockImplementation(async (url, init) => {
      const route = String(url).split('?')[0];
      if (route === '/api/run/run-c14-1/file') return { ok: true, status: 200, json: async () => first };
      if (route === '/api/run/run-c14-2/file') return { ok: true, status: 200, json: async () => second };
      return upstream(url, init);
    });
    sessionStorage.setItem('ai-control.c14.run', second.id);
    sessionStorage.setItem('ai-control.c14.turns', JSON.stringify([first.id, second.id]));
    sessionStorage.setItem('agent-run.chat:ai-control', JSON.stringify({ v: 1, turns: [{ said: 'First prompt', ucId: 'c14', status: 'done', text: first.text }, { said: 'Second prompt', ucId: 'c14', status: 'done', interrupted: true }] }));
    render(<App />); await ready();
    expect(await screen.findByTestId('c14-approval')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    fireEvent.click(screen.getByRole('switch', { name: 'Show each step' }));
    expect(screen.getAllByTestId('turn-steps')).toHaveLength(2);
    expect(screen.getAllByTestId('turn-steps')[1]).toHaveTextContent('The observed retry completed');
    expect(screen.getByRole('button', { name: 'Retry approved action once' })).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls.filter(([url, init]) => String(url) === '/api/run/c14' && (init?.method || 'GET') !== 'GET')).toHaveLength(0);
  });

  test('arbitrary long or injection text stays client-side and escaped, with no run', async () => {
    const calls = installFetch();
    render(<App />); await ready();
    const text = '<img src=x onerror=alert(1)>'.padEnd(10240, 'x');
    await submit(text);
    expect(await screen.findByText(/Choose one of the fourteen/)).toBeInTheDocument();
    expect(document.querySelector('img[onerror]')).toBeNull();
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(0);
  });
});
