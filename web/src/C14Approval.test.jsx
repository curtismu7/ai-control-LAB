import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import C14Approval from './C14Approval.jsx';

const hold = { id: 'apr-c14', action: 'SearchIndexTool for ZRH-204', status: 'pending', expiresAt: '2026-12-07T14:05:00.000Z', requester: null, approver: null, refusals: [] };

describe('C14 approval actions', () => {
  test('a pending hold has one primary decision and Deny stays neutral', () => {
    render(<C14Approval run={{ chapter: 'c14', source: 'mock', hold }} onDecision={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByTestId('c14-approve')).toHaveClass('primary');
    expect(screen.getByTestId('c14-deny')).not.toHaveClass('primary');
    expect(document.querySelectorAll('.primary')).toHaveLength(1);
  });

  test('a pending Real retry goes only to the explicit retry callback', () => {
    const onDecision = vi.fn(); const onRetry = vi.fn();
    render(<C14Approval run={{ chapter: 'c14', source: 'real', hold: { ...hold, retryable: true } }} onDecision={onDecision} onRetry={onRetry} />);
    fireEvent.click(screen.getByTestId('c14-retry'));
    expect(onRetry).toHaveBeenCalledWith('apr-c14');
    expect(onDecision).not.toHaveBeenCalled();
  });

  test('a real pending hold with no id is visible but offers no decision or retry', () => {
    render(<C14Approval run={{ chapter: 'c14', source: 'real', hold: { ...hold, id: null, retryable: false } }} onDecision={vi.fn()} onRetry={vi.fn()} />);
    expect(screen.getByTestId('c14-approval')).toHaveTextContent('SearchIndexTool for ZRH-204');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
