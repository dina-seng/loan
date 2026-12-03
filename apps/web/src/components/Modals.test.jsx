import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DeliveryModal from './DeliveryModal.jsx';
import EntryList from './EntryList.jsx';
import EntryModal from './EntryModal.jsx';
import SettlementModal from './SettlementModal.jsx';
import { labels } from '../strings.km.js';

const mockApi = vi.fn();

vi.mock('../api.js', () => ({
  api: (...args) => mockApi(...args),
  newEntryId: () => '11111111-1111-4111-8111-111111111111',
}));

vi.mock('../partners.jsx', () => ({
  usePartner: () => ({
    partner: { id: 'p1', name: 'ដៃគូសាកល្បង' },
  }),
}));

describe('Formatted numeric submission across modals', () => {
  beforeEach(() => {
    mockApi.mockReset();
  });

  it('submits EntryModal formatted 1,250,000 as clean integer 1250000 and renders in Recent Transactions', async () => {
    mockApi.mockResolvedValue({ data: { id: 'e1' } });

    render(<EntryModal open onClose={vi.fn()} onSaved={vi.fn()} />);

    const amountInput = screen.getByLabelText(labels.amount);
    fireEvent.change(amountInput, { target: { value: '1,250,000' } });
    expect(amountInput.value).toBe('1,250,000');

    const form = document.querySelector('#lend-form');
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mockApi).toHaveBeenCalledWith('/entries', expect.objectContaining({
      method: 'POST',
      body: expect.objectContaining({
        type: 'LEND',
        amount: '1250000',
      }),
    }));

    render(
      <EntryList
        entries={[{
          id: 'e1',
          type: 'LEND',
          effect: 'INCREASE',
          date: '2026-12-03',
          amount: '1250000',
          note: null,
          voidedAt: null,
        }]}
      />,
    );
    expect(screen.getByText('+៛1,250,000')).toBeInTheDocument();
  });

  it('submits SettlementModal payment 1,250,000 as clean integer 1250000', async () => {
    mockApi.mockImplementation((path) => {
      if (path === '/settlements/current') {
        return Promise.resolve({ data: { balance: '2500000', direction: 'PARTNER_OWES_US' } });
      }
      return Promise.resolve({ data: { id: 's1' } });
    });

    await act(async () => {
      render(<SettlementModal open onClose={vi.fn()} onSaved={vi.fn()} />);
    });

    const amountInput = screen.getByLabelText(labels.amount);
    expect(amountInput.className).toContain('text-left');
    expect(amountInput.className).not.toContain('text-right');
    fireEvent.change(amountInput, { target: { value: '1250000' } });
    expect(amountInput.value).toBe('1,250,000');

    const form = document.querySelector('#settlement-form');
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mockApi).toHaveBeenCalledWith('/settlements', expect.objectContaining({
      method: 'POST',
      body: expect.objectContaining({
        amount: '1250000',
      }),
    }));
  });

  it('submits DeliveryModal formatted quantity and ប្រាក់នៃទំនិញ without commas', async () => {
    mockApi.mockResolvedValue({ data: { id: 'd1' } });

    render(<DeliveryModal open onClose={vi.fn()} onSaved={vi.fn()} />);

    const quantityInput = screen.getByLabelText(labels.quantity);
    const valueInput = screen.getByLabelText(labels.productValue);
    expect(quantityInput.className).toContain('text-left');
    expect(valueInput.className).toContain('text-left');

    fireEvent.change(quantityInput, { target: { value: '1500' } });
    fireEvent.change(valueInput, { target: { value: '1250000' } });
    expect(quantityInput.value).toBe('1,500');
    expect(valueInput.value).toBe('1,250,000');

    const form = document.querySelector('#delivery-form');
    await act(async () => {
      fireEvent.submit(form);
    });

    expect(mockApi).toHaveBeenCalledWith('/deliveries', expect.objectContaining({
      method: 'POST',
      body: expect.objectContaining({
        items: [{
          quantity: '1500',
          lineTotal: '1250000',
        }],
      }),
    }));
  });
});
