import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import EntryList from './EntryList.jsx';
import { ConfirmDialog } from './Ui.jsx';
import { labels } from '../strings.km.js';

const entry = (id, type, date, amount, extra = {}) => ({
  id, type, date, amount, note: null, voidedAt: null, partnerId: 'p1',
  effect: type === 'LEND' || type === 'SETTLE_OUT' ? 'INCREASE' : 'DECREASE',
  ...extra,
});

const monthlyTotals = [
  { month: '2026-11', totalLent: '5000000', totalProductValue: '2000000', transactionCount: 2 },
  { month: '2026-10', totalLent: '1000000', totalProductValue: '0', transactionCount: 2 },
];

const entries = [
  entry('a', 'LEND', '2026-11-27', '5000000'),
  entry('b', 'PRODUCT', '2026-11-27', '2000000'),
  entry('c', 'LEND', '2026-10-01', '1000000'),
  entry('d', 'SETTLE_IN', '2026-10-05', '1000000'),
];

describe('EntryList', () => {
  it('groups entries by month, newest first, with a lend/product subtotal', () => {
    render(<EntryList entries={entries} monthlyTotals={monthlyTotals} />);
    const headings = screen.getAllByRole('heading').map((node) => node.textContent);
    expect(headings).toEqual(['វិច្ឆិកា ២០២៦', 'តុលា ២០២៦']);
    expect(screen.getByText('ឱ្យខ្ចី ៛5,000,000 · ទំនិញ ៛2,000,000')).toBeInTheDocument();
    expect(screen.getByText('ឱ្យខ្ចី ៛1,000,000 · ទំនិញ ៛0')).toBeInTheDocument();
  });

  it('labels every type in Khmer and displays semantic signs and colors for Dad\'s cash flow', () => {
    render(<EntryList entries={entries} monthlyTotals={monthlyTotals} />);
    expect(screen.getAllByText(labels.lend).length).toBeGreaterThan(0);
    expect(screen.getAllByText(labels.product).length).toBeGreaterThan(0);
    expect(screen.getByText(labels.settleIn)).toBeInTheDocument();
    expect(screen.getByText('+៛5,000,000')).toHaveClass('text-amber-600');
    expect(screen.getByText('-៛2,000,000')).toHaveClass('text-sky-700');
    expect(screen.getAllByText('+៛1,000,000')[1]).toHaveClass('text-emerald-600');
  });

  it('hands the row to the delete flow instead of deleting directly', () => {
    const onDelete = vi.fn();
    render(<EntryList entries={entries} onDelete={onDelete} />);
    const firstCard = screen.getAllByRole('article')[0];
    fireEvent.click(within(firstCard).getByRole('button', { name: labels.delete }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete.mock.calls[0][0].id).toBe('a');
  });

  it('marks voided rows and hides their delete button', () => {
    const voided = { ...entry('v', 'LEND', '2026-11-27', '700'), voidedAt: '2026-11-28' };
    render(<EntryList entries={[voided]} onDelete={() => {}} />);
    expect(screen.getByText(labels.voided)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: labels.delete })).toBeNull();
  });

  it('shows an empty state when there are no entries', () => {
    render(<EntryList entries={[]} />);
    expect(screen.getByText(labels.noData)).toBeInTheDocument();
  });

  it('formats delivery item quantities as whole integers with comma grouping (no .000)', () => {
    const deliveryWithDecimals = entry('p1', 'PRODUCT', '2026-11-27', '2718000', {
      deliveryItems: [
        { id: 'i1', productName: 'ស្បោង', quantity: '755.000', unitPrice: '3600', lineTotal: '2718000' },
        { id: 'i2', productName: 'ទំនិញ', quantity: '1250.000', unitPrice: '0', lineTotal: '45000' },
      ],
    });
    render(<EntryList entries={[deliveryWithDecimals]} />);
    expect(screen.getByText('(755 × ៛3,600)')).toBeInTheDocument();
    expect(screen.getByText('(1,250 · ៛45,000)')).toBeInTheDocument();
    expect(screen.queryByText(/\.000/)).toBeNull();
  });
});

describe('ConfirmDialog', () => {
  it('shows the Khmer delete question and only deletes after confirmation', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(
      <ConfirmDialog open onClose={onClose} onConfirm={onConfirm} title={labels.delete}
        message={labels.deleteConfirm} confirmLabel={labels.delete} danger />,
    );
    expect(screen.getByText(labels.deleteConfirm)).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: labels.delete }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
