import { useEffect, useState } from 'react';
import RunObservability from './run-observability/RunObservability.jsx';
import GatewayTrace from './gateway-trace/GatewayTrace.jsx';
import { request } from './api.js';

export function useRunEvidence(run, source) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ id: null, data: null, error: '' });
  useEffect(() => {
    let live = true;
    setState({ id: run?.id || null, data: null, error: '' });
    if (!run?.id) return () => { live = false; };
    request(`/api/run/${encodeURIComponent(run.id)}/evidence`)
      .then((body) => {
        if (!live) return;
        if (body.source !== source || body.source !== body.record?.source) throw new Error('The run evidence belongs to another mode. Run the chapter again in the current mode.');
        setState({ id: run.id, data: body, error: '' });
      })
      .catch((error) => { if (live) setState({ id: run.id, data: null, error: error.message }); });
    return () => { live = false; };
  }, [run?.id, run?.endedAt, run?.hops?.length, run?.hold?.status, run?.runWarning, source, attempt]);
  const current = state.id === run?.id ? state : { id: run?.id || null, data: null, error: '' };
  return { ...current, retry: () => setAttempt((value) => value + 1) };
}

export default function RunEvidence({ run, evidence, source, enabled, runRecordOn = false }) {
  const owned = useRunEvidence(evidence ? null : enabled ? run : null, source);
  const { id, data, error, retry } = evidence || owned;
  if (!id) return null;
  return <section className="aic-run-evidence" aria-label="Expanded run evidence" data-run-record={runRecordOn ? 'on' : 'off'}>
    {!enabled && <p>Optional gateway exchanges and layer observability load with the canonical Run record toggle above.</p>}
    {enabled && error && <p role="alert" className="notice">The run evidence could not be loaded: {error} <button type="button" onClick={retry}>Try again</button></p>}
    {enabled && !error && !data && <p role="status">Loading this run’s trace and layer record…</p>}
    {enabled && data && <div id="run-evidence-detail" data-testid="run-evidence">
      <p className="ev-muted">Direct response timestamps show when the lab received each upstream response. They are not product-log timestamps; unread product logs are marked not logged.</p>
      <GatewayTrace exchanges={data.trace || []} source={source} basisNote={source === 'real' ? 'Direct gateway exchanges captured by this lab, with credential fields removed. Timestamps are local receipt times, not gateway log times. Decisions are inferred from the observed outcome.' : undefined} />
      <RunObservability record={data.record} source={source} streams={[]} />
    </div>}
  </section>;
}
