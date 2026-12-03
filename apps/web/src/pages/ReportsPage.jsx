import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { labels, errorMessage } from '../strings.km.js';
import { useToast } from '../components/Toast.jsx';
import { usePartner } from '../partners.jsx';
import { InlineError, PageHeader } from '../components/Ui.jsx';
import EntryList from '../components/EntryList.jsx';
import VoidDialog from '../components/VoidDialog.jsx';
import { BanknoteIcon, ChevronLeftIcon, ChevronRightIcon, PackageIcon, PrinterIcon } from '../components/Icons.jsx';
import { ScaleIcon } from '../components/NavIcons.jsx';
import { getCached, invalidatePartnerPrefix, setCached } from '../cache.js';
import { balanceTone, formatMoney, formatMonth, formatPositive, shiftMonthISO, todayISO } from '../utils/money.js';

function applyVoidToReport(prev, deleted) {
  if (!prev || !deleted) return prev;
  const amount = BigInt(deleted.amount || '0');
  const nextEntries = prev.entries.filter((e) => e.id !== deleted.id);
  let totalLent = BigInt(prev.totalLent || '0');
  let totalProductValue = BigInt(prev.totalProductValue || '0');
  let receivedPayments = BigInt(prev.receivedPayments || '0');
  let outgoingPayments = BigInt(prev.outgoingPayments || '0');
  let closingBalance = BigInt(prev.closingBalance || '0');

  if (deleted.type === 'LEND') {
    totalLent -= amount;
    closingBalance -= amount;
  } else if (deleted.type === 'PRODUCT') {
    totalProductValue -= amount;
    closingBalance += amount;
  } else if (deleted.type === 'SETTLE_IN') {
    receivedPayments -= amount;
    closingBalance += amount;
  } else if (deleted.type === 'SETTLE_OUT') {
    outgoingPayments -= amount;
    closingBalance -= amount;
  }

  return {
    ...prev,
    totalLent: totalLent.toString(),
    totalProductValue: totalProductValue.toString(),
    receivedPayments: receivedPayments.toString(),
    outgoingPayments: outgoingPayments.toString(),
    totalSettled: (receivedPayments + outgoingPayments).toString(),
    closingBalance: closingBalance.toString(),
    closingDirection: closingBalance > 0n ? 'PARTNER_OWES_US' : closingBalance < 0n ? 'WE_OWE_PARTNER' : 'SETTLED',
    transactionCount: Math.max(0, (prev.transactionCount || 0) - 1),
    entries: nextEntries,
  };
}

export default function ReportsPage() {
  const { partner, syncPartnerBalance } = usePartner();
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));
  const cacheKey = `reports:${month}`;
  const [report, setReport] = useState(() => getCached(cacheKey, partner?.id));
  const [loading, setLoading] = useState(() => !getCached(cacheKey, partner?.id));
  const [toDelete, setToDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { show } = useToast();

  const load = useCallback(async () => {
    const cached = getCached(cacheKey, partner?.id);
    if (cached) {
      setReport(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const res = await api(`/reports/monthly?month=${month}`);
      setReport(res.data);
      setCached(cacheKey, res.data, partner?.id);
      setError('');
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      show(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [month, partner?.id, cacheKey, show]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmDelete = async (reason) => {
    setBusy(true);
    try {
      const res = await api(`/entries/${toDelete.id}/void`, { method: 'POST', body: { reason: reason || null } });
      const next = applyVoidToReport(report, toDelete);
      setReport(next);
      setCached(cacheKey, next, partner?.id);
      invalidatePartnerPrefix('history', partner?.id);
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

  const partnerName = report?.partner?.name || partner?.name || labels.partner;
  const closingTone = balanceTone(report?.closingDirection);
  const closingLabel = report?.closingDirection === 'PARTNER_OWES_US'
    ? labels.partnerOwesDad.replace('{name}', partnerName)
    : report?.closingDirection === 'WE_OWE_PARTNER'
      ? labels.dadOwesPartner.replace('{name}', partnerName)
      : labels.cleared;

  const hasOpeningBalance = Boolean(
    report?.openingBalance &&
    report.openingBalance !== '0' &&
    report.openingBalance !== '-0' &&
    report.openingBalance !== '៛0'
  );

  const totalSettled = report?.totalSettled ?? (
    BigInt(report?.receivedPayments || '0') + BigInt(report?.outgoingPayments || '0')
  ).toString();

  return (
    <div className="space-y-4">
      {/* Page Header with Print Button */}
      <PageHeader
        title={labels.reports}
        subtitle={`${labels.monthlyReports} — ${partnerName}`}
        action={
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print btn-secondary flex items-center gap-2"
          >
            <PrinterIcon className="h-4 w-4 text-slate-600" />
            <span>{labels.printReport}</span>
          </button>
        }
      />

      <InlineError message={error} />

      {/* Month & Year Navigation Selector */}
      <div className="card flex items-center justify-between p-2.5 sm:p-3">
        <button
          type="button"
          onClick={() => setMonth((m) => shiftMonthISO(m, -1))}
          className="no-print flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-700 transition-colors"
          aria-label={labels.prevMonth}
          title={labels.prevMonth}
        >
          <ChevronLeftIcon className="h-5 w-5" />
        </button>
        <div className="flex flex-col items-center">
          <span className="text-base sm:text-lg font-extrabold text-brand-900">{formatMonth(month)}</span>
          <span className="text-[11px] font-semibold text-slate-500">{partnerName}</span>
        </div>
        <button
          type="button"
          onClick={() => setMonth((m) => shiftMonthISO(m, 1))}
          className="no-print flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-700 transition-colors"
          aria-label={labels.nextMonth}
          title={labels.nextMonth}
        >
          <ChevronRightIcon className="h-5 w-5" />
        </button>
      </div>

      {loading && !report ? (
        <div className="card p-8 text-center text-sm font-semibold text-slate-500">{labels.loading}</div>
      ) : report ? (
        <>
          {/* Monthly Summary Section */}
          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <p className="text-xs font-bold text-slate-500">{labels.monthlySummary}</p>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">{formatMonth(month)}</h3>
              </div>
              <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800">
                {report.transactionCount} {labels.transactionCount}
              </span>
            </div>

            {/* Ending Net Balance Card (with subtle openingBalance subtitle only if non-zero) */}
            <div className={`mt-3.5 rounded-2xl border-2 bg-gradient-to-br ${closingTone.bg} ${closingTone.border} p-4 sm:p-5`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-600 sm:text-sm">{labels.closingMonthBalance}</span>
                <span className={`inline-flex items-center gap-1.5 text-xs font-bold sm:text-sm ${closingTone.text}`}>
                  <span className={`h-2.5 w-2.5 rounded-full ${closingTone.dot}`} />
                  {closingLabel}
                </span>
              </div>
              <p className={`amount mt-1 text-2xl font-extrabold sm:text-4xl ${closingTone.text}`}>
                {formatPositive(report.closingBalance)}
              </p>
              {hasOpeningBalance && (
                <p className="mt-2 text-xs font-medium text-slate-500">
                  {labels.openingMonthBalance}៖ <span className="amount font-bold text-slate-700">{formatMoney(report.openingBalance)}</span>
                </p>
              )}
            </div>

            {/* 3 Streamlined Sub-Cards matching Dad's 3-concept mental model */}
            <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 sm:p-4">
                <div className="flex items-center gap-2">
                  <BanknoteIcon className="h-4 w-4 shrink-0 text-amber-700" />
                  <p className="truncate text-xs font-bold text-amber-800">{labels.totalLent}</p>
                </div>
                <p className="amount mt-2 text-lg font-extrabold text-amber-900 sm:text-2xl">
                  {formatMoney(report.totalLent)}
                </p>
              </div>

              <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-3.5 sm:p-4">
                <div className="flex items-center gap-2">
                  <PackageIcon className="h-4 w-4 shrink-0 text-sky-700" />
                  <p className="truncate text-xs font-bold text-sky-800">{labels.totalProductValue}</p>
                </div>
                <p className="amount mt-2 text-lg font-extrabold text-sky-900 sm:text-2xl">
                  {formatMoney(report.totalProductValue)}
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 sm:p-4">
                <div className="flex items-center gap-2">
                  <ScaleIcon className="h-4 w-4 shrink-0 text-emerald-700" />
                  <p className="truncate text-xs font-bold text-emerald-800">{labels.totalSettlements}</p>
                </div>
                <p className="amount mt-2 text-lg font-extrabold text-emerald-900 sm:text-2xl">
                  {formatMoney(totalSettled)}
                </p>
              </div>
            </div>
          </section>

          {/* Complete Monthly Entry Log */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">{labels.monthlyEntries}</h3>
              <span className="text-xs font-bold text-slate-500">
                {report.transactionCount} {labels.transactionCount}
              </span>
            </div>

            <EntryList
              entries={report.entries}
              onDelete={setToDelete}
              emptyMessage={labels.noMonthlyEntries}
            />
          </section>
        </>
      ) : null}

      <VoidDialog
        open={Boolean(toDelete)}
        entry={toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={confirmDelete}
        busy={busy}
      />
    </div>
  );
}
