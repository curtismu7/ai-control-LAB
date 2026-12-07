import { useEffect, useState } from 'react';
import RunObservability from './run-observability/RunObservability.jsx';
import GatewayTrace from './gateway-trace/GatewayTrace.jsx';

export default function RunEvidence({ run, source, enabled, runRecordOn = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    if (!enabled) return () => { live = false; };
    setData(null); setError('');
    if (!run?.id) return () => { live = false; };
    fetch(`/api/run/${encodeURIComponent(run.id)}/evidence`, { headers: { Accept: 'application/json' } })
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.message || 'The run evidence could not be loaded.'); return body; })
      .then((body) => {
        if (!live) return;
        if (body.source !== source || body.source !== body.record?.source) throw new Error('The run evidence belongs to another mode. Run the chapter again in the current mode.');
        setData(body);
      })
      .catch((err) => { if (live) { setData(null); setError(err.message); } });
    return () => { live = false; };
  }, [run?.id, source, enabled, attempt]);
  if (!run?.id) return null;
  return <section className="aic-run-evidence" aria-label="Expanded run evidence" data-run-record={runRecordOn ? 'on' : 'off'}>
    {!enabled && <p>Optional gateway exchanges and layer observability load with the canonical Run record toggle above.</p>}
    {enabled && error && <p role="alert" className="notice">The run evidence could not be loaded: {error} <button type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button></p>}
    {enabled && !error && !data && <p role="status">Loading this run’s trace and layer record…</p>}
    {enabled && data && <div id="run-evidence-detail" data-testid="run-evidence">
      <p className="ev-muted">Direct response timestamps show when the lab received each upstream response. They are not product-log timestamps; unread product logs are marked not logged.</p>
      <GatewayTrace exchanges={data.trace || []} source={source} basisNote={source === 'real' ? 'Direct gateway exchanges captured by this lab, with credential fields removed. Timestamps are local receipt times, not gateway log times. Decisions are inferred from the observed outcome.' : undefined} />
      <RunObservability record={data.record} source={source} streams={[]} />
    </div>}
  </section>;
}
