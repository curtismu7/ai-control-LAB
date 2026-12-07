import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import App from './App.jsx';
import SITE, { PROMPTS } from './site.js';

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
  realByChapter: PROMPTS.map(({ id }) => ({ id, title: id.toUpperCase(), realAvailable: !['c4', 'c5', 'c12', 'c13'].includes(id), realMissing: ['C4_SETTING'], realObject: `lab-${id}`, goDeeper: `https://local.ping-devops.com:8443/${id}-lab/` })) });

function installFetch({ real = false } = {}) {
  const calls = [];
  globalThis.fetch = vi.fn(async (url, init = {}) => {
    const path = String(url); const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path, method: init.method || 'GET', body });
    let data; let status = 200;
    if (path === '/api/info') data = info(real);
    else if (path === '/api/mode') data = { source: body.source };
    else if (path.startsWith('/api/run/')) data = { ...RUN, source: real ? 'real' : 'mock', chapter: path.split('/').at(-1), settings: body.settings, goDeeper: info(real).realByChapter.find((c) => c.id === path.split('/').at(-1)).goDeeper };
    else if (path === '/api/story') data = {};
    else data = { chapters: [], cleared: true, reset: true };
    return { ok: status === 200, status, json: async () => data };
  });
  return calls;
}
async function ready() {
  await screen.findByRole('heading', { name: SITE.hero.title });
  return waitFor(() => expect(screen.getByTestId('mode-mock')).toHaveAttribute('aria-pressed', 'true'));
}
async function realReady() {
  await screen.findByRole('heading', { name: SITE.hero.title });
  await waitFor(() => expect(screen.getByTestId('mode-real')).toHaveAttribute('aria-pressed', 'true'));
}
async function submit(prompt) {
  const input = screen.getByTestId('composer-input');
  fireEvent.change(input, { target: { value: '' } });
  fireEvent.change(input, { target: { value: prompt } });
  fireEvent.click(screen.getByTestId('composer-send'));
}
async function run(prompt = PROMPTS[0].text) {
  await submit(prompt);
  await waitFor(() => expect(screen.getAllByText(RUN.text).length).toBeGreaterThan(0));
}

describe('AI Control consumer application', () => {
  beforeEach(() => { window.sessionStorage.clear(); window.localStorage.clear(); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  test('site, corner agent, full agent and details keep ONE run and the same server hops in all five views', async () => {
    const calls = installFetch();
    render(<App />);
    await ready();
    expect(screen.queryByTestId('wtt')).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^ca-chip-/)).toHaveLength(3);
    await run();
    expect(screen.queryByTestId('wtt')).not.toBeInTheDocument();
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).map((c) => ({ path: c.path, body: c.body.prompt }))).toEqual([{ path: '/api/run/c1', body: PROMPTS[0].text }]);
    fireEvent.click(screen.getByTestId('site-expand'));
    expect(screen.queryByTestId('evidence-column')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('extra-view-switch'));
    expect(await screen.findByTestId('evidence-column')).toBeInTheDocument();
    expect(screen.getByTestId('wtt').querySelectorAll('button')).toHaveLength(13);
    expect(screen.getByText(RUN.text)).toBeInTheDocument();
    for (const id of ['sequence', 'reel', 'topology', 'tokens', 'flow']) {
      fireEvent.click(screen.getByTestId(`evtab-${id}`));
      expect(screen.getByTestId('evidence-tabs').querySelector(`[data-testid="evtab-${id}"]`)).toHaveAttribute('aria-pressed', 'true');
    }
    expect(screen.queryByTestId('toggle-run-record')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('link', { name: /Go deeper/ })).toHaveAttribute('href', 'https://local.ping-devops.com:8443/c1-lab/');
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(1);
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
    await run(PROMPTS[6].text);
    fireEvent.click(screen.getByTestId('chapter-settings'));
    const select = screen.getByLabelText('Account-number action');
    expect(select).toBeEnabled();
    fireEvent.change(select, { target: { value: 'redact' } });
    fireEvent.click(screen.getByTestId('rerun-chapter'));
    await waitFor(() => expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path)).at(-1).body.settings).toEqual({ account_number_action: 'redact' }));
    expect(screen.queryByRole('link', { name: /Go deeper/ })).not.toBeInTheDocument();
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

  test('arbitrary long or injection text stays client-side and escaped, with no run', async () => {
    const calls = installFetch();
    render(<App />); await ready();
    const text = '<img src=x onerror=alert(1)>'.padEnd(10240, 'x');
    await submit(text);
    expect(await screen.findByText(/Choose one of the thirteen/)).toBeInTheDocument();
    expect(document.querySelector('img[onerror]')).toBeNull();
    expect(calls.filter((c) => /^\/api\/run\/c\d+$/.test(c.path))).toHaveLength(0);
  });
});
