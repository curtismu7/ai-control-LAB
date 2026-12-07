import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import RunEvidence from './RunEvidence.jsx';
import { mockRecord } from './run-observability/fixtures.js';

const run = { id: 'run-one', chapter: 'c1', title: 'MCP doors', source: 'mock' };
const trace = { source: 'mock', request: { method: 'POST', url: 'https://gateway.invalid/mcp', headers: {}, body: {} }, response: { status: 200, headers: {}, body: {} }, decisions: [], record: null };

describe('RunEvidence adapter', () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  afterEach(() => { vi.restoreAllMocks(); });

  test.each([
    ['a wrong-source reply', { ok: true, json: async () => ({ source: 'real', trace: null, record: null }) }],
    ['an API error', { ok: false, json: async () => ({ error: 'run_not_found', message: 'No such run in this workspace and mode.' }) }],
  ])('%s is shown as an error, never an endless loading state', async (_label, response) => {
    globalThis.fetch = vi.fn(async () => response);
    render(<RunEvidence run={run} source="mock" enabled runRecordOn />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The run evidence could not be loaded');
    expect(screen.queryByTestId('run-evidence')).not.toBeInTheDocument();
  });

  test('an actual gateway exchange renders the pinned trace; an empty run fetches nothing', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ source: 'mock', trace, record: mockRecord }) }));
    const page = render(<RunEvidence run={run} source="mock" enabled runRecordOn />);
    expect(await screen.findByTestId('gateway-trace')).toBeInTheDocument();
    page.unmount();
    globalThis.fetch.mockClear();
    render(<RunEvidence run={run} source="mock" enabled={false} runRecordOn={false} />);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  test('observability follows the Run record toggle and an error allows an explicit retry without looping', async () => {
    let available = false;
    globalThis.fetch = vi.fn(async () => ({ ok: available, json: async () => available ? { source: 'mock', trace, record: mockRecord } : { message: 'initial failure' } }));
    const page = render(<RunEvidence run={run} source="mock" enabled runRecordOn />);
    expect(await screen.findByRole('alert')).toHaveTextContent('initial failure');
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    page.rerender(<RunEvidence run={run} source="mock" enabled={false} runRecordOn={false} />);
    expect(screen.queryByTestId('run-evidence')).not.toBeInTheDocument();
    page.rerender(<RunEvidence run={run} source="mock" enabled runRecordOn />);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    available = true;
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(3);
    page.rerender(<RunEvidence run={run} source="mock" enabled={false} runRecordOn={false} />);
    expect(screen.queryByTestId('run-evidence')).not.toBeInTheDocument();
    page.rerender(<RunEvidence run={run} source="mock" enabled runRecordOn />);
    expect(await screen.findByTestId('run-evidence')).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(4);
  });
});
