export default function C14Refusals({ refusals = [] }) {
  if (!refusals.length) return null;
  return <details className="aic-hitl__refusals">
    <summary>Recorded decision refusals ({refusals.length})</summary>
    <ul>{refusals.map((item, index) => <li key={`${item.at}-${index}`}><strong>{item.code}</strong>: {item.reason}</li>)}</ul>
  </details>;
}
