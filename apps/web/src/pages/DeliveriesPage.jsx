import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { labels } from '../strings.km.js';
import { useToast } from '../components/Toast.jsx';
import { usePartner } from '../partners.jsx';
import { EmptyState, InlineError, PageHeader } from '../components/Ui.jsx';
import DeliveryModal from '../components/DeliveryModal.jsx';
import { formatDate, formatMoney, formatQuantity, transactionVisuals } from '../utils/money.js';
import { setCached, invalidatePartnerPrefix } from '../cache.js';
import { useSwrResource } from '../useSwrResource.js';

export default function DeliveriesPage() {
  const { partner, syncPartnerBalance } = usePartner();
  const { show } = useToast();
  const partnerId = partner?.id;
  const [open, setOpen] = useState(false);

  const fetcher = useCallback(async () => {
    const [list, dashboard] = await Promise.all([api('/deliveries'), api('/dashboard')]);
    return { rows: list.data, firstOpenDate: dashboard.data.firstOpenDate, dashboard: dashboard.data };
  }, []);

  const onError = useCallback((message, hadData) => {
    if (hadData) show(message, 'error');
  }, [show]);

  const { data, loading, error, setError, apply, reload } = useSwrResource(
    'deliveries', partnerId, fetcher, { onError },
  );
  const rows = data?.rows || [];

  // Keep the shared dashboard cache warm whenever this page loads.
  useEffect(() => {
    if (data?.dashboard) {
      setCached('dashboard', data.dashboard, partnerId);
      syncPartnerBalance?.(partnerId, data.dashboard);
    }
  }, [data?.dashboard, partnerId, syncPartnerBalance]);

  const saved = async (result) => {
    const entry = result?.data;
    if (entry) {
      apply({ ...data, rows: [entry, ...rows.filter((row) => row.id !== entry.id)] });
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

  const visuals = transactionVisuals('PRODUCT');

  return (
    <>
      <PageHeader title={labels.deliveries} subtitle={partner?.name} action={
        <button type="button" className="btn-primary" disabled={loading} onClick={() => setOpen(true)}>
          {loading ? labels.loading : labels.addDelivery}
        </button>
      } />
      <InlineError message={error} />
      {!rows.length ? (
        <EmptyState message={loading ? labels.loading : labels.noData} />
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <article key={row.id} className="card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={`chip border ${visuals.badgeClass}`}>{labels.product}</span>
                <time className="text-xs text-slate-500">{formatDate(row.date)}</time>
                <span className={`amount min-w-0 break-words text-sm font-extrabold ${visuals.amountColor}`}>
                  {visuals.sign}{formatMoney(row.amount)}
                </span>
              </div>
              <ul className="mt-2 space-y-1">
                {(row.deliveryItems || []).map((item) => (
                  <li key={item.id} className="flex justify-between gap-2 text-xs text-slate-700">
                    <span className="truncate">{item.productName} × {formatQuantity(item.quantity)}</span>
                    <span className="shrink-0 amount">{formatMoney(item.lineTotal)}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
      <DeliveryModal open={open} firstOpenDate={data?.firstOpenDate} onClose={() => setOpen(false)} onSaved={saved} />
    </>
  );
}
