import { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv } from '../api.js';
import { labels, errorMessage } from '../strings.km.js';
import { useToast } from '../components/Toast.jsx';
import { usePartner } from '../partners.jsx';
import { InlineError, PageHeader, SummaryCard } from '../components/Ui.jsx';
import EntryList from '../components/EntryList.jsx';
import VoidDialog from '../components/VoidDialog.jsx';
import { BanknoteIcon, DownloadIcon, PackageIcon } from '../components/Icons.jsx';
import { getCached, invalidatePartnerPrefix, setCached } from '../cache.js';
import { defaultPeriodISO, formatMoney, monthKey, monthRangeISO, todayISO } from '../utils/money.js';

const filters = [
  { id: '', label: labels.all },
  { id: 'LENDING', label: labels.lend },
  { id: 'DELIVERY', label: labels.product },
  { id: 'PAYMENT', label: labels.settlements },
];

function applyVoidToHistory(prev, deleted) {
  if (!prev || !deleted) return prev;
  const amount = BigInt(deleted.amount || '0');
  const nextEntries = prev.entries.filter((e) => e.id !== deleted.id);
  const s = prev.summary ? { ...prev.summary } : null;
  if (s) {
    if (deleted.type === 'LEND') {
      s.totalLent = (BigInt(s.totalLent) - amount).toString();
      s.netFlow = (BigInt(s.netFlow) - amount).toString();
    } else if (deleted.type === 'PRODUCT') {
      s.totalProductValue = (BigInt(s.totalProductValue) - amount).toString();
      s.netFlow = (BigInt(s.netFlow) + amount).toString();
    } else if (deleted.type === 'SETTLE_IN') {
      s.receivedPayments = (BigInt(s.receivedPayments) - amount).toString();
      s.netFlow = (BigInt(s.netFlow) + amount).toString();
    } else if (deleted.type === 'SETTLE_OUT') {
      s.outgoingPayments = (BigInt(s.outgoingPayments) - amount).toString();
      s.netFlow = (BigInt(s.netFlow) - amount).toString();
    }
    s.transactionCount = Math.max(0, (s.transactionCount || 0) - 1);
  }
  const key = monthKey(deleted.date);
  const nextMonthlyTotals = (prev.monthlyTotals || []).map((bucket) => {
    if (bucket.month !== key) return bucket;
    return {
      ...bucket,
      totalLent: deleted.type === 'LEND' ? (BigInt(bucket.totalLent) - amount).toString() : bucket.totalLent,
      totalProductValue: deleted.type === 'PRODUCT' ? (BigInt(bucket.totalProductValue) - amount).toString() : bucket.totalProductValue,
      transactionCount: Math.max(0, (bucket.transactionCount || 0) - 1),
    };
  });
  return { summary: s, entries: nextEntries, monthlyTotals: nextMonthlyTotals };
}

export default function HistoryPage() {
  const { partner, syncPartnerBalance } = usePartner();
  const [kind, setKind] = useState('');
  const [range, setRange] = useState(defaultPeriodISO);
  const cacheKey = `history:${kind}:${range.from}:${range.to}`;
  const [state, setState] = useState(() => getCached(cacheKey, partner?.id) || { summary: null, entries: [], monthlyTotals: [] });
  const [loading, setLoading] = useState(() => !getCached(cacheKey, partner?.id));
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const { show } = useToast();

  const load = useCallback(async () => {
    const cached = getCached(cacheKey, partner?.id);
    if (cached) {
      setState(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const summaryParams = new URLSearchParams();
    if (range.from) summaryParams.set('from', range.from);
    if (range.to) summaryParams.set('to', range.to);

    const transactionParams = new URLSearchParams({ pageSize: '200' });
    if (kind) transactionParams.set('kind', kind);
    if (range.from) transactionParams.set('from', range.from);
    if (range.to) transactionParams.set('to', range.to);

    try {
      const [sumRes, txRes] = await Promise.all([
        api(`/reports/summary${summaryParams.size ? `?${summaryParams}` : ''}`),
        api(`/transactions?${transactionParams}`),
      ]);
      const fresh = {
        summary: sumRes.data,
        entries: txRes.data,
        monthlyTotals: txRes.meta?.monthlyTotals || [],
      };
      setState(fresh);
      setCached(cacheKey, fresh, partner?.id);
      setError('');
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      show(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [kind, range.from, range.to, partner?.id, cacheKey, show]);

  useEffect(() => { load(); }, [load]);

  const confirmDelete = async (reason) => {
    setBusy(true);
    try {
      const res = await api(`/entries/${toDelete.id}/void`, { method: 'POST', body: { reason: reason || null } });
      const next = applyVoidToHistory(state, toDelete);
      setState(next);
      setCached(cacheKey, next, partner?.id);
      invalidatePartnerPrefix('reports', partner?.id);
      if (res?.meta?.dashboard) {
        setCached('dashboard', res.meta.dashboard, partner?.id);
        syncPartnerBalance?.(partner?.id, res.meta.dashboard);
      }
      show(labels.saved);
      setToDelete(null);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      show(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadCsv('/reports/transactions.csv', 'ledger.csv');
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      show(msg, 'error');
    } finally {
      setExporting(false);
    }
  };

  const today = todayISO();
  const periodPresets = [
    { id: 'thisMonth', label: labels.thisMonth, range: defaultPeriodISO() },
    { id: 'lastMonth', label: labels.lastMonth, range: monthRangeISO(today, -1) },
    { id: 'allTime', label: labels.allTime, range: { from: '', to: '' } },
  ];
  const { summary, entries, monthlyTotals } = state;
  const isFiltered = Boolean(kind || range.from || range.to);

  return (
    <>
      <PageHeader title={labels.history} subtitle={partner?.name} action={
        <button type="button" className="btn-secondary" onClick={exportCsv} disabled={exporting}>
          <DownloadIcon className="h-5 w-5" />{exporting ? labels.loading : labels.exportCsv}
        </button>
      } />
      <InlineError message={error} />

      <section className="mb-4">
        <h3 className="mb-2 text-sm font-extrabold text-slate-800">{labels.periodReport}</h3>
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {periodPresets.map((preset) => {
            const active = preset.range.from === range.from && preset.range.to === range.to;
            return (
              <button key={preset.id} type="button" onClick={() => setRange(preset.range)}
                className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-bold ${active ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600'}`}>
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="mb-2 grid grid-cols-2 gap-2">
          <label className="block min-w-0">
            <span className="label">{labels.from}</span>
            <input className="input" type="date" value={range.from} max={today} onChange={(event) => setRange({ ...range, from: event.target.value })} />
          </label>
          <label className="block min-w-0">
            <span className="label">{labels.to}</span>
            <input className="input" type="date" value={range.to} max={today} onChange={(event) => setRange({ ...range, to: event.target.value })} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <SummaryCard label={labels.totalLent} amount={summary?.totalLent ?? '0'} icon={BanknoteIcon} accent="text-amber-800" testId="total-lent" />
          <SummaryCard label={labels.totalProductValue} amount={summary?.totalProductValue ?? '0'} icon={PackageIcon} accent="text-emerald-700" testId="total-products" />
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {labels.transactionCount}: {summary?.transactionCount ?? 0} · {labels.netFlow}: <span className="amount font-bold">{formatMoney(summary?.netFlow ?? '0')}</span>
        </p>
      </section>

      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
        {filters.map((item) => (
          <button
            key={item.id || 'all'} type="button" onClick={() => setKind(item.id)}
            className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold ${kind === item.id ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && !entries.length ? (
        <div className="py-12 text-center text-sm font-semibold text-slate-500">{labels.loading}</div>
      ) : (
        <EntryList
          entries={entries}
          monthlyTotals={monthlyTotals}
          onDelete={setToDelete}
          emptyMessage={isFiltered ? labels.noFilterEntries : labels.noData}
        />
      )}

      <VoidDialog open={Boolean(toDelete)} entry={toDelete} onClose={() => setToDelete(null)} onConfirm={confirmDelete} busy={busy} />
    </>
  );
}
