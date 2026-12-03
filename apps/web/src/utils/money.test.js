import { describe, expect, it } from 'vitest';
import {
  balanceTone, defaultPeriodISO, formatAmountInput, formatDate, formatMoney, formatMonth,
  formatNumber, formatPositive, formatQuantity, formatQuantityInput, monthKey, monthRangeISO,
  normalizeAmountInput, normalizeQuantityInput, shiftMonthISO, todayISO, transactionVisuals,
} from './money.js';

describe('Khmer money helpers', () => {
  it('formats amounts with the riel symbol and grouped digits', () => {
    expect(formatMoney('150000')).toBe('៛150,000');
    expect(formatNumber(9000000000)).toBe('9,000,000,000');
  });

  it('keeps very large amounts exact', () => {
    expect(formatMoney('9000000000000001')).toBe('៛9,000,000,000,000,001');
  });

  it('shows a negative balance as a positive amount', () => {
    expect(formatPositive('-4504500')).toBe('៛4,504,500');
    expect(formatPositive('4504500')).toBe('៛4,504,500');
  });

  it('accepts Khmer digits, commas and the riel symbol', () => {
    expect(normalizeAmountInput('៛១,២០០,០០០')).toBe('1200000');
    expect(normalizeAmountInput('12.5')).toBe('125');
  });

  it('formats live amount and quantity inputs with thousand commas', () => {
    expect(formatAmountInput('')).toBe('');
    expect(formatAmountInput('2500000')).toBe('2,500,000');
    expect(formatAmountInput('1,250,000')).toBe('1,250,000');
    expect(formatAmountInput('១២៥០០០០')).toBe('1,250,000');

    expect(formatQuantityInput('')).toBe('');
    expect(formatQuantityInput('1500')).toBe('1,500');
    expect(formatQuantityInput('១,២៥០')).toBe('1,250');
  });

  it('formats quantities as whole integers without trailing decimals and strips decimals on input', () => {
    expect(formatQuantity('755.000')).toBe('755');
    expect(formatQuantity('1250.000')).toBe('1,250');
    expect(formatQuantity('755.6')).toBe('756');
    expect(formatQuantity(1250)).toBe('1,250');
    expect(normalizeQuantityInput('755.')).toBe('755');
    expect(normalizeQuantityInput('១,២៥០.៥')).toBe('12505');
  });
});

describe('report periods', () => {
  it('builds plain-date month boundaries, including year rollover', () => {
    expect(monthRangeISO('2026-01-15', 0)).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(monthRangeISO('2026-01-15', -1)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(monthRangeISO('2026-02-10', -1)).toEqual({ from: '2026-01-01', to: '2026-01-31' });
  });

  it('defaults to this month through today', () => {
    const period = defaultPeriodISO();
    expect(period.from).toBe(`${todayISO().slice(0, 7)}-01`);
    expect(period.to).toBe(todayISO());
  });
  it('shifts month strings forward and backward across years', () => {
    expect(shiftMonthISO('2026-11', -1)).toBe('2026-10');
    expect(shiftMonthISO('2026-11', 1)).toBe('2026-12');
    expect(shiftMonthISO('2026-01', -1)).toBe('2025-12');
    expect(shiftMonthISO('2025-12', 1)).toBe('2026-01');
  });
});

describe('Khmer dates', () => {
  it('renders a plain date without shifting the day', () => {
    expect(formatDate('2026-11-27')).toBe('២៧ វិច្ឆិកា ២០២៦');
    expect(formatDate('2026-12-01')).toBe('១ ធ្នូ ២០២៦');
  });

  it('groups by month key and labels the month', () => {
    expect(monthKey('2026-11-27')).toBe('2026-11');
    expect(formatMonth('2026-11')).toBe('វិច្ឆិកា ២០២៦');
  });

  it('returns today as a plain Cambodia date', () => {
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('balance tones', () => {
  it('uses three distinct colors for the three states', () => {
    expect(balanceTone('PARTNER_OWES_US').dot).not.toBe(balanceTone('WE_OWE_PARTNER').dot);
    expect(balanceTone('SETTLED').dot).not.toBe(balanceTone('PARTNER_OWES_US').dot);
  });
});

describe('transaction visuals for Dad\'s cash flow', () => {
  it('maps SETTLE_IN to + and emerald green', () => {
    const v = transactionVisuals('SETTLE_IN');
    expect(v.sign).toBe('+');
    expect(v.amountColor).toBe('text-emerald-600');
    expect(v.badgeClass).toContain('bg-emerald-50');
    expect(v.badgeClass).toContain('text-emerald-700');
    expect(v.badgeClass).toContain('border-emerald-200');
  });

  it('maps SETTLE_OUT to - and red', () => {
    const v = transactionVisuals('SETTLE_OUT');
    expect(v.sign).toBe('-');
    expect(v.amountColor).toBe('text-red-600');
    expect(v.badgeClass).toContain('bg-red-50');
    expect(v.badgeClass).toContain('text-red-700');
    expect(v.badgeClass).toContain('border-red-200');
  });

  it('maps LEND to + and amber', () => {
    const v = transactionVisuals('LEND');
    expect(v.sign).toBe('+');
    expect(v.amountColor).toBe('text-amber-600');
    expect(v.badgeClass).toContain('bg-amber-50');
    expect(v.badgeClass).toContain('text-amber-700');
    expect(v.badgeClass).toContain('border-amber-200');
  });

  it('maps PRODUCT to - and sky/slate blue', () => {
    const v = transactionVisuals('PRODUCT');
    expect(v.sign).toBe('-');
    expect(v.amountColor).toBe('text-sky-700');
    expect(v.badgeClass).toContain('bg-sky-50');
    expect(v.badgeClass).toContain('text-sky-700');
    expect(v.badgeClass).toContain('border-sky-200');
  });
});
