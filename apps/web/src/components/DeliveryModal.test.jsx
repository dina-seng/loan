import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DeliveryModal from './DeliveryModal.jsx';
import { RIER, labels } from '../strings.km.js';

vi.mock('../api.js', () => ({
  api: vi.fn(),
  newEntryId: () => '11111111-1111-4111-8111-111111111111',
}));

import { api } from '../api.js';

describe('DeliveryModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.mockResolvedValue({ data: { id: 'e1' } });
  });

  it('renders only date, quantity, ប្រាក់នៃទំនិញ with ៛ prefix, and note (no product dropdown)', () => {
    render(<DeliveryModal open onClose={vi.fn()} />);

    expect(screen.getByRole('dialog', { name: labels.addDelivery })).toBeInTheDocument();
    expect(screen.getByLabelText(labels.date)).toBeInTheDocument();
    const quantityInput = screen.getByLabelText(labels.quantity);
    expect(quantityInput).toBeInTheDocument();
    expect(quantityInput).toHaveAttribute('inputMode', 'numeric');
    expect(quantityInput).toHaveAttribute('step', '1');
    expect(screen.getByLabelText(new RegExp(labels.productValue))).toBeInTheDocument();
    expect(screen.getByLabelText(labels.note)).toBeInTheDocument();
    expect(screen.getByText(RIER)).toBeInTheDocument();

    expect(screen.queryByText(labels.selectProduct)).toBeNull();
    expect(screen.queryByText(labels.addProduct)).toBeNull();
    expect(screen.queryByText(labels.unitPrice)).toBeNull();
    expect(screen.queryByText(labels.addLine)).toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it('submits direct KHR lineTotal without productId/productName or quantity multiplication', async () => {
    const onClose = vi.fn();
    const onSaved = vi.fn().mockResolvedValue(undefined);
    render(<DeliveryModal open onClose={onClose} onSaved={onSaved} firstOpenDate="2026-12-01" />);

    fireEvent.change(screen.getByLabelText(labels.quantity), { target: { value: '39' } });
    fireEvent.change(screen.getByLabelText(new RegExp(labels.productValue)), { target: { value: '45000' } });
    fireEvent.change(screen.getByLabelText(labels.note), { target: { value: 'ជ័រកៅស៊ូ' } });

    fireEvent.click(screen.getByRole('button', { name: labels.save }));

    await waitFor(() => {
      expect(api).toHaveBeenCalledTimes(1);
    });

    expect(api).toHaveBeenCalledWith('/deliveries', {
      method: 'POST',
      body: {
        id: '11111111-1111-4111-8111-111111111111',
        deliveryDate: '2026-12-01',
        note: 'ជ័រកៅស៊ូ',
        items: [{ quantity: '39', lineTotal: '45000' }],
      },
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('validates quantity and ប្រាក់នៃទំនិញ before calling API', async () => {
    render(<DeliveryModal open onClose={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: labels.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(labels.quantityRequired);
    expect(api).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(labels.quantity), { target: { value: '39' } });
    fireEvent.click(screen.getByRole('button', { name: labels.save }));
    expect(await screen.findByRole('alert')).toHaveTextContent(labels.productValueRequired);
    expect(api).not.toHaveBeenCalled();
  });

  it('strips decimal points from quantity input so only whole integers are accepted', () => {
    render(<DeliveryModal open onClose={vi.fn()} />);
    const quantityInput = screen.getByLabelText(labels.quantity);

    fireEvent.change(quantityInput, { target: { value: '755.' } });
    expect(quantityInput).toHaveValue('755');

    fireEvent.change(quantityInput, { target: { value: '12.5' } });
    expect(quantityInput).toHaveValue('125');

    fireEvent.change(quantityInput, { target: { value: '១,២៥០' } });
    expect(quantityInput).toHaveValue('1250');
  });
});
