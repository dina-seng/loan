import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReportsPage from './ReportsPage.jsx';
import { clearAllCache } from '../cache.js';
import { labels } from '../strings.km.js';

vi.mock('../api.js', () => ({
  api: vi.fn(),
  downloadCsv: vi.fn(),
}));

vi.mock('../partners.jsx', () => ({
  usePartner: () => ({ partner: { id: 'p1', name: 'សុខា' } }),
}));

vi.mock('../components/Toast.jsx', () => ({
  useToast: () => ({ show: vi.fn() }),
}));

import { api } from '../api.js';

const mockReportData = {
  partner: { id: 'p1', name: 'សុខា', openingBalance: '0' },
  month: '2026-11',
  period: { from: '2026-11-01', to: '2026-11-30' },
  openingBalance: '1000000',
  totalLent: '500000',
  totalProductValue: '300000',
  totalSettled: '200000',
  receivedPayments: '200000',
  outgoingPayments: '0',
  closingBalance: '1000000',
  closingDirection: 'PARTNER_OWES_US',
  transactionCount: 2,
  entries: [
    {
      id: 'e1',
      partnerId: 'p1',
      type: 'LEND',
      kind: 'LENDING',
      date: '2026-11-15',
      amount: '500000',
      signedAmount: '500000',
      note: 'ខ្ចីទិញសម្ភារៈ',
      reference: null,
      voidedAt: null,
      deliveryItems: [],
      settlement: null,
    },
    {
      id: 'e2',
      partnerId: 'p1',
      type: 'PRODUCT',
      kind: 'DELIVERY',
      date: '2026-11-10',
      amount: '300000',
      signedAmount: '-300000',
      note: null,
      reference: null,
      voidedAt: null,
      deliveryItems: [
        { id: 'i1', productName: 'ស្បោង', quantity: '1250.000', unitPrice: '30000', lineTotal: '300000' },
      ],
      settlement: null,
    },
  ],
};

describe('ReportsPage', () => {
  beforeEach(() => {
    clearAllCache();
    vi.clearAllMocks();
    api.mockResolvedValue({ data: mockReportData });
  });

  it('renders monthly report with 3 streamlined cards and subtle opening balance when non-zero', async () => {
    render(<ReportsPage />);

    expect(screen.getByText(labels.loading)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('សុខា ជំពាក់ប្រាក់ប៉ា')).toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { name: labels.reports })).toBeInTheDocument();
    expect(screen.getByText(labels.printReport)).toBeInTheDocument();

    // Check opening balance subtle subtitle is shown when openingBalance > 0
    expect(screen.getByText(new RegExp(labels.openingMonthBalance))).toBeInTheDocument();

    // Check the 3 streamlined concept cards (Lent, Product, Settlements)
    expect(screen.getByText(labels.totalLent)).toBeInTheDocument();
    expect(screen.getByText('៛500,000')).toBeInTheDocument();

    expect(screen.getByText(labels.totalProductValue)).toBeInTheDocument();
    expect(screen.getByText('៛300,000')).toBeInTheDocument();

    expect(screen.getByText(labels.totalSettlements)).toBeInTheDocument();
    expect(screen.getByText('៛200,000')).toBeInTheDocument();

    // Verify fragmented sub-cards are removed
    expect(screen.queryByText(labels.totalReceived)).toBeNull();
    expect(screen.queryByText(labels.totalPaidOut)).toBeNull();

    // Check entries
    expect(screen.getByText('ខ្ចីទិញសម្ភារៈ')).toBeInTheDocument();
    expect(screen.getByText('ស្បោង')).toBeInTheDocument();
    expect(screen.getByText('(1,250 × ៛30,000)')).toBeInTheDocument();
    expect(screen.queryByText(/\.000/)).toBeNull();
  });

  it('hides opening balance subtitle when openingBalance is 0', async () => {
    api.mockResolvedValue({
      data: {
        ...mockReportData,
        openingBalance: '0',
      },
    });

    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText('សុខា ជំពាក់ប្រាក់ប៉ា')).toBeInTheDocument();
    });

    expect(screen.queryByText(new RegExp(labels.openingMonthBalance))).toBeNull();
  });

  it('navigates to previous and next month when clicking arrow buttons', async () => {
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText('សុខា ជំពាក់ប្រាក់ប៉ា')).toBeInTheDocument();
    });

    const prevButton = screen.getByRole('button', { name: labels.prevMonth });
    fireEvent.click(prevButton);

    await waitFor(() => {
      expect(api).toHaveBeenCalledWith(expect.stringContaining('month='));
    });
  });

  it('triggers window.print when clicking print button', async () => {
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText(labels.printReport)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(labels.printReport));
    expect(printSpy).toHaveBeenCalledTimes(1);
    printSpy.mockRestore();
  });
});
