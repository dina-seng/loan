import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AmountField, BalanceCard, QuantityField } from './Ui.jsx';
import { labels } from '../strings.km.js';

describe('BalanceCard', () => {
  it('shows a positive balance as a sentence, not a bare number', () => {
    render(<BalanceCard balance="150000" direction="PARTNER_OWES_US" />);
    expect(screen.getByTestId('balance-amount')).toHaveTextContent('៛150,000');
    expect(screen.getByTestId('balance-message')).toHaveTextContent(labels.theyOweUs);
    expect(screen.getByText(labels.balanceHeadline)).toBeInTheDocument();
  });

  it('never shows a negative number when we owe the partner', () => {
    render(<BalanceCard balance="-4504500" direction="WE_OWE_PARTNER" />);
    expect(screen.getByTestId('balance-amount')).toHaveTextContent('៛4,504,500');
    expect(screen.getByTestId('balance-amount')).not.toHaveTextContent('-');
    expect(screen.getByTestId('balance-message')).toHaveTextContent(labels.weOweThem);
  });

  it('shows the cleared state at zero', () => {
    render(<BalanceCard balance="0" direction="SETTLED" />);
    expect(screen.getByTestId('balance-message')).toHaveTextContent(labels.cleared);
  });
});

function ControlledAmount({ onRaw }) {
  const [value, setValue] = useState('');
  return (
    <AmountField
      label={labels.amount}
      value={value}
      onChange={(next) => {
        setValue(next);
        onRaw(next);
      }}
    />
  );
}

function ControlledQuantity({ onRaw }) {
  const [value, setValue] = useState('');
  return (
    <QuantityField
      label={labels.quantity}
      value={value}
      onChange={(next) => {
        setValue(next);
        onRaw(next);
      }}
    />
  );
}

describe('AmountField & QuantityField', () => {
  it('left-aligns currency inputs, formats live with commas, and emits clean digits', () => {
    const onRaw = vi.fn();
    render(<ControlledAmount onRaw={onRaw} />);

    const input = screen.getByLabelText(labels.amount);
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input.className).toContain('text-left');
    expect(input.className).not.toContain('text-right');
    expect(input.className).toContain('text-2xl');
    expect(input.className).toContain('py-3.5');

    fireEvent.change(input, { target: { value: '2500000' } });
    expect(input.value).toBe('2,500,000');
    expect(onRaw).toHaveBeenLastCalledWith('2500000');
  });

  it('left-aligns quantity inputs and formats thousand separators live', () => {
    const onRaw = vi.fn();
    render(<ControlledQuantity onRaw={onRaw} />);

    const input = screen.getByLabelText(labels.quantity);
    expect(input).toHaveAttribute('type', 'text');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input.className).toContain('text-left');
    expect(input.className).not.toContain('text-right');
    expect(input.className).toContain('text-2xl');
    expect(input.className).toContain('py-3.5');

    fireEvent.change(input, { target: { value: '1500' } });
    expect(input.value).toBe('1,500');
    expect(onRaw).toHaveBeenLastCalledWith('1500');
  });
});
