import C14Refusals from './C14Refusals.jsx';

function RetryButton({ hold, external, busy, onRetry }) {
  return <button type="button" className="aic-hitl__retry" data-testid="c14-retry" disabled={busy} aria-busy={busy || undefined} onClick={() => onRetry(hold.id)}>{external ? 'Retry after external approval' : 'Retry approved action once'}</button>;
}

function DecisionButtons({ busy, onDecision }) {
  return [
    { key: 'deny', label: 'Deny as Jordan Lee' },
    { key: 'approve', label: 'Approve as Jordan Lee' },
  ].map((action) => <button key={action.key} type="button" className={action.key === 'approve' ? 'primary' : ''} data-testid={`c14-${action.key}`} disabled={busy} aria-busy={busy || undefined} onClick={() => onDecision(action.key)}>{action.label}</button>);
}

export default function C14Approval({ run, busy = false, error = '', onDecision, onRetry }) {
  const hold = run?.hold;
  if (run?.chapter !== 'c14' || !hold || (!['pending', 'approved', 'consumed', 'denied'].includes(hold.status) && !hold.refusals?.length && !error)) return null;
  const external = run.source === 'real';
  const actionable = ['pending', 'approved'].includes(hold.status);
  const terminal = ['consumed', 'denied'].includes(hold.status) && !error && !hold.refusals?.length;
  return <section className="approval aic-hitl" data-testid="c14-approval" aria-label="Human approval" tabIndex={-1}>
    <p className="kicker">{hold.status === 'consumed' ? 'Single-use approval consumed' : hold.status === 'denied' ? 'Approval denied' : external ? 'External human decision' : hold.status === 'approved' ? 'Approved separately · not executed' : 'Human approval required'}</p>
    <h3>{hold.action}</h3>
    {(hold.requester || hold.approver) && <dl className="aic-hitl__people">
      {hold.requester && <div><dt>Requester</dt><dd>{hold.requester.label}</dd></div>}
      {hold.approver && <div><dt>Approver</dt><dd>{hold.approver.label}</dd></div>}
    </dl>}
    {external && !hold.requester && !terminal && <p className="ev-muted">The gateway did not supply the requester or approver; decide through its recorded external channel.</p>}
    {hold.status === 'consumed' && <p role="status">The approval was consumed before dispatch. No further retry is available.</p>}
    {hold.status === 'denied' && <p role="status">Jordan Lee denied this action. No dispatch or retry is available.</p>}
    <p><strong>Expiry:</strong> {hold.expiresAt ? <time dateTime={hold.expiresAt}>{hold.expiresAt}</time> : 'No expiry was supplied by the gateway.'}</p>
    {!terminal && (external ? <p className="ev-muted">This lab cannot approve. After the external approval, one explicit retry presents the observed approval id. Privilege Slack delivery is <strong>UNVERIFIED (retest outcome C)</strong>; no Slack message was sent here.</p>
      : <p className="ev-muted">Mock acts as Jordan Lee with push sign-in (level 2). The server separately checks identity, approver role, authentication strength and expiry. Approval alone never dispatches the action.</p>)}
    <C14Refusals refusals={hold.refusals} />
    {error && <p className="notice" data-tone="warn" role="alert">{error}</p>}
    {actionable && <div className="aic-hitl__actions">
      {hold.status === 'pending' && !external && <DecisionButtons busy={busy} onDecision={onDecision} />}
      {(hold.status === 'approved' || (external && hold.retryable)) && <RetryButton hold={hold} external={external} busy={busy} onRetry={onRetry} />}
    </div>}
  </section>;
}
