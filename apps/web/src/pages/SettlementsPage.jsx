import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { labels } from '../strings.km.js';
import { useToast } from '../components/Toast.jsx';
import { usePartner } from '../partners.jsx';
import { EmptyState, InlineError, PageHeader } from '../components/Ui.jsx';
import SettlementModal from '../components/SettlementModal.jsx';
import { formatDate, formatMoney, transactionVisuals } from '../utils/money.js';
import { setCached, invalidatePartnerPrefix } from '../cache.js';
import { useSwrResource } from '../useSwrResource.js';

export default function SettlementsPage() {
  const { partner, syncPartnerBalance } = usePartner();
  const { show } = useToast();
  const partnerId = partner?.id;
  const [open, setOpen] = useState(false);

  const fetcher = useCallback(async () => {
    const [list, dashboard] = await Promise.all([api('/settlements'), api('/dashboard')]);
    return { rows: list.data, firstOpenDate: dashboard.data.firstOpenDate, dashboard: dashboard.data };
  }, []);

  const onError = useCallback((message, hadData) => {
    if (hadData) show(message, 'error');
  }, [show]);

  const { data, loading, error, apply, reload } = useSwrResource(
    'settlements', partnerId, fetcher, { onError },
  );
  const rows = data?.rows || [];

  useEffect(() => {
    if (data?.dashboard) {
      setCached('dashboard', data.dashboard, partnerId);
      syncPartnerBalance?.(partnerId, data.dashboard);
    }
  }, [data?.dashboard, partnerId, syncPartnerBalance]);

  const saved = async (result) => {
    const payment = result?.data;
    if (payment) {
      apply({ ...data, rows: [payment, ...rows.filter((row) => row.id !== payment.id)] });
    } else {
      await reload();
    }
    if (result?.meta?.dashboard) {
      setCached('dashboard', result.meta.dashboard, partnerId);
      syncPartnerBalance?.(partnerId, result.meta.dashboard);
    }
    invalidatePartnerPrefix('history', partnerId);
    invalidatePartnerPrefix('reports', partnerId);
    show(labels.saved);
  };

  return (
    <>
      <PageHeader title={labels.settlements} subtitle={partner?.name} action={
        <button type="button" className="btn-primary" disabled={loading} onClick={() => setOpen(true)}>
          {loading ? labels.loading : labels.addSettlement}
        </button>
      } />
      <InlineError message={error} />
      {!rows.length ? (
        <EmptyState message={loading ? labels.loading : labels.noData} />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => {
            const visuals = transactionVisuals(row.direction === 'PARTNER_TO_DAD' ? 'SETTLE_IN' : 'SETTLE_OUT');
            return (
              <article key={row.id} className="card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-slate-900">
                    {row.direction === 'PARTNER_TO_DAD' ? labels.partnerPaysDad.replace('{name}', partner?.name || labels.partner)
                      : labels.dadPaysPartner.replace('{name}', partner?.name || labels.partner)}
                  </p>
                  <span className={`amount min-w-0 break-words text-sm font-extrabold ${visuals.amountColor}`}>
                    {visuals.sign}{formatMoney(row.amount)}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {formatDate(row.date)} · {row.method} · {row.status === 'FULL' ? labels.full : labels.partial}
                </p>
                <p className="mt-1 text-xs text-slate-600">{labels.balanceAfter}: <span className="amount font-bold">{formatMoney(row.balanceAfter)}</span></p>
              </article>
            );
          })}
        </div>
      )}
      <SettlementModal open={open} firstOpenDate={data?.firstOpenDate}
        balance={data?.dashboard?.balance} balanceDirection={data?.dashboard?.direction}
        onClose={() => setOpen(false)} onSaved={saved} />
    </>
  );
}
