import { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv } from '../api.js';
import { labels, errorMessage } from '../strings.km.js';
import { useToast } from '../components/Toast.jsx';
import { usePartner } from '../partners.jsx';
import { InlineError, PageHeader, SummaryCard } from '../components/Ui.jsx';
import EntryList from '../components/EntryList.jsx';
import VoidDialog from '../components/VoidDialog.jsx';
import { BanknoteIcon, DownloadIcon, PackageIcon } from '../components/Icons.jsx';
import { defaultPeriodISO, monthRangeISO, todayISO } from '../utils/money.js';

const filters = [
  { id: '', label: labels.all },
  { id: 'LENDING', label: labels.lend },
  { id: 'DELIVERY', label: labels.product },
  { id: 'PAYMENT', label: labels.settlements },
];

export default function HistoryPage() {
  const [kind, setKind] = useState('');
  const [range, setRange] = useState(defaultPeriodISO);
  const [summary, setSummary] = useState(null);
  const [entries, setEntries] = useState([]);
  const [monthlyTotals, setMonthlyTotals] = useState([]);
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { show } = useToast();
  const { partner } = usePartner();

  const load = useCallback(async () => {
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
      setSummary(sumRes.data);
      setEntries(txRes.data);
      setMonthlyTotals(txRes.meta?.monthlyTotals || []);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [kind, range.from, range.to, partner?.id]);

  useEffect(() => { load(); }, [load]);

  const confirmDelete = async (reason) => {
    setBusy(true);
    try {
      await api(`/entries/${toDelete.id}/void`, { method: 'POST', body: { reason: reason || null } });
      show(labels.saved);
      setToDelete(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = async () => {
    try {
      await downloadCsv('/reports/transactions.csv', 'ledger.csv');
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const today = todayISO();
  const periodPresets = [
    { id: 'thisMonth', label: labels.thisMonth, range: defaultPeriodISO() },
    { id: 'lastMonth', label: labels.lastMonth, range: monthRangeISO(today, -1) },
    { id: 'allTime', label: labels.allTime, range: { from: '', to: '' } },
  ];

  return (
    <>
      <PageHeader title={labels.history} subtitle={partner?.name} action={
        <button type="button" className="btn-secondary" onClick={exportCsv}>
          <DownloadIcon className="h-5 w-5" />{labels.exportCsv}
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
          <label className="block">
            <span className="label">{labels.from}</span>
            <input className="input" type="date" value={range.from} max={today} onChange={(event) => setRange({ ...range, from: event.target.value })} />
          </label>
          <label className="block">
            <span className="label">{labels.to}</span>
            <input className="input" type="date" value={range.to} max={today} onChange={(event) => setRange({ ...range, to: event.target.value })} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <SummaryCard label={labels.totalLent} amount={summary?.totalLent ?? '៛0'} icon={BanknoteIcon} accent="text-amber-800" testId="total-lent" />
          <SummaryCard label={labels.totalProductValue} amount={summary?.totalProductValue ?? '៛0'} icon={PackageIcon} accent="text-emerald-700" testId="total-products" />
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          {labels.transactionCount}: {summary?.transactionCount ?? 0} · {labels.netFlow}: {summary?.netFlow ?? '៛0'}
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

      <EntryList entries={entries} monthlyTotals={monthlyTotals} onDelete={setToDelete} />

      <VoidDialog open={Boolean(toDelete)} entry={toDelete} onClose={() => setToDelete(null)} onConfirm={confirmDelete} busy={busy} />
    </>
  );
}
