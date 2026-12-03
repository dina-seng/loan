import { useCallback, useState } from 'react';
import { api, downloadCsv } from '../api.js';
import { labels } from '../strings.km.js';
import { useToast } from '../components/Toast.jsx';
import { usePartner } from '../partners.jsx';
import { EmptyState, Field, InlineError, PageHeader, SummaryCard } from '../components/Ui.jsx';
import { BanknoteIcon, DownloadIcon, PackageIcon } from '../components/Icons.jsx';
import { ScaleIcon } from '../components/NavIcons.jsx';
import { formatDate, formatMoney, transactionVisuals } from '../utils/money.js';
import { useSwrResource } from '../useSwrResource.js';

const typeLabels = {
  LEND: labels.lend,
  PRODUCT: labels.product,
  SETTLE_IN: labels.settleIn,
  SETTLE_OUT: labels.settleOut,
};

export default function StatementsPage() {
  const { partner } = usePartner();
  const { show } = useToast();
  const [range, setRange] = useState({ from: '', to: '' });
  const [exporting, setExporting] = useState(false);
  const key = `statement:${range.from}:${range.to}`;

  const fetcher = useCallback(async () => {
    const params = new URLSearchParams();
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
    const query = params.size ? `?${params}` : '';
    const [report, totals] = await Promise.all([
      api(`/reports/statement${query}`),
      api(`/reports/summary${query}`),
    ]);
    return { statement: report.data, summary: totals.data };
  }, [range.from, range.to]);

  const onError = useCallback((message, hadData) => {
    if (hadData) show(message, 'error');
  }, [show]);

  const { data, loading, error } = useSwrResource(key, partner?.id, fetcher, { onError });
  const statement = data?.statement;
  const summary = data?.summary;

  const exportCsv = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (range.from) params.set('from', range.from);
      if (range.to) params.set('to', range.to);
      await downloadCsv(`/reports/transactions.csv${params.size ? `?${params}` : ''}`, 'statement.csv');
      show(labels.saved);
    } catch (err) {
      const message = err?.message || labels.error;
      show(message, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader title={labels.statements} subtitle={partner?.name} action={
        <button type="button" className="btn-secondary" onClick={exportCsv} disabled={exporting}>
          <DownloadIcon className="h-5 w-5" />{exporting ? labels.loading : labels.exportCsv}
        </button>
      } />
      <InlineError message={error} />

      <div className="mb-4 grid grid-cols-2 gap-2">
        <Field label={labels.from}>
          <input className="input" type="date" value={range.from} disabled={loading}
            onChange={(event) => setRange((prev) => ({ ...prev, from: event.target.value }))} />
        </Field>
        <Field label={labels.to}>
          <input className="input" type="date" value={range.to} disabled={loading}
            onChange={(event) => setRange((prev) => ({ ...prev, to: event.target.value }))} />
        </Field>
      </div>

      {summary && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <SummaryCard label={labels.openingBalance} amount={summary.openingBalance} icon={ScaleIcon} />
          <SummaryCard label={labels.totalLent} amount={summary.totalLent} icon={BanknoteIcon} accent="text-amber-800" />
          <SummaryCard label={labels.totalProductValue} amount={summary.totalProductValue} icon={PackageIcon} accent="text-emerald-700" />
          <SummaryCard label={labels.balanceHeadline} amount={statement?.closingBalance || '0'} icon={ScaleIcon} accent="text-slate-800" />
        </div>
      )}

      {!statement?.lines?.length ? (
        <EmptyState message={loading ? labels.loading : labels.noData} />
      ) : (
        <div className="space-y-2">
          {statement.lines.map((line) => {
            const visuals = transactionVisuals(line.type);
            return (
              <article key={line.id} className="card flex items-start justify-between gap-2 p-3">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">{formatDate(line.date)}</p>
                  <p className={`chip mt-1 border ${visuals.badgeClass}`}>{typeLabels[line.type] || line.type}</p>
                  {line.note && <p className="mt-1 truncate text-xs text-slate-600">{line.note}</p>}
                </div>
                <div className="shrink-0 text-right">
                  <p className={`amount min-w-0 break-words text-sm font-extrabold ${visuals.amountColor}`}>
                    {visuals.sign}{formatMoney(line.amount)}
                  </p>
                  <p className="amount text-xs text-slate-500">{labels.balanceAfter}: {formatMoney(line.balanceAfter)}</p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
