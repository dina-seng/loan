import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, newEntryId } from "../api.js";
import { closedPeriodMessage, labels, errorMessage } from "../strings.km.js";
import { useToast } from "../components/Toast.jsx";
import { usePartner } from "../partners.jsx";
import {
  BalanceCard,
  ConfirmDialog,
  EmptyState,
  InlineError,
  PageHeader,
  SummaryCard,
} from "../components/Ui.jsx";
import EntryModal from "../components/EntryModal.jsx";
import DeliveryModal from "../components/DeliveryModal.jsx";
import SettlementModal from "../components/SettlementModal.jsx";
import EntryList from "../components/EntryList.jsx";
import { BanknoteIcon, PackageIcon } from "../components/Icons.jsx";
import { getCached, invalidatePartnerPrefix, setCached } from "../cache.js";
import { todayISO } from "../utils/money.js";

export default function DashboardPage() {
  const { partner, refresh, syncPartnerBalance } = usePartner();
  const [data, setData] = useState(() => getCached("dashboard", partner?.id));
  const [modal, setModal] = useState(null);
  const [confirmSettle, setConfirmSettle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const settleIdRef = useRef(newEntryId());
  const { show } = useToast();

  const applyDashboard = useCallback(
    (next) => {
      setData(next);
      setCached("dashboard", next, partner?.id);
      syncPartnerBalance?.(partner?.id, next);
    },
    [partner?.id, syncPartnerBalance],
  );

  const load = useCallback(async () => {
    const cached = getCached("dashboard", partner?.id);
    setData(cached);
    try {
      const { data: result } = await api("/dashboard");
      applyDashboard(result);
      setError("");
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      show(msg, "error");
    }
  }, [partner?.id, applyDashboard, show]);

  useEffect(() => {
    load();
  }, [load]);

  const isCleared = data?.direction === "SETTLED";

  const settle = async () => {
    if (!partner) return;
    setBusy(true);
    try {
      const result = await api(`/partners/${partner.id}/settle`, {
        method: "POST",
        body: {
          id: settleIdRef.current,
          date: data?.firstOpenDate || todayISO(),
        },
      });
      settleIdRef.current = newEntryId();
      if (result?.meta?.dashboard) {
        applyDashboard(result.meta.dashboard);
        invalidatePartnerPrefix("history", partner.id);
        invalidatePartnerPrefix("reports", partner.id);
      } else {
        await Promise.all([load(), refresh()]);
      }
      show(labels.saved);
      setConfirmSettle(false);
    } catch (err) {
      const msg =
        err.code === "PERIOD_CLOSED" && err.details?.earliestAllowedDate
          ? closedPeriodMessage(err.details)
          : errorMessage(err);
      setError(msg);
      show(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const saved = async (result) => {
    if (result?.meta?.dashboard) {
      applyDashboard(result.meta.dashboard);
      invalidatePartnerPrefix("history", partner?.id);
      invalidatePartnerPrefix("reports", partner?.id);
    } else {
      await Promise.all([load(), refresh()]);
    }
    show(labels.saved);
  };

  const quickActions = [
    {
      id: "LEND",
      label: labels.lend,
      Icon: BanknoteIcon,
      style: "bg-amber-50 text-amber-800 border-amber-200",
    },
    {
      id: "DELIVERY",
      label: labels.product,
      Icon: PackageIcon,
      style: "bg-emerald-50 text-emerald-800 border-emerald-200",
    },
    // { id: 'SETTLEMENT', label: labels.settlements, Icon: ScaleIcon, style: 'bg-sky-50 text-sky-800 border-sky-200' },
  ];

  return (
    <>
      <PageHeader title={labels.dashboard} subtitle={partner?.name} />

      <InlineError message={error} />
      {!data ? (
        <div className="py-16 text-center text-slate-500">{labels.loading}</div>
      ) : (
        <div className="space-y-5">
          <BalanceCard balance={data.balance} direction={data.direction} />

          {data.closedPeriod && (
            <p
              role="status"
              className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800"
            >
              {closedPeriodMessage({
                lastClosedDate: data.closedPeriod.endDate,
                earliestAllowedDate: data.firstOpenDate,
              })}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <SummaryCard
              label={labels.totalLent}
              amount={data.totals.totalLent}
              icon={BanknoteIcon}
              accent="text-amber-800"
              testId="total-lent"
            />
            <SummaryCard
              label={labels.totalProductValue}
              amount={data.totals.totalProductValue}
              icon={PackageIcon}
              accent="text-emerald-700"
              testId="total-products"
            />
          </div>

          <button
            type="button"
            className="btn-settle w-full"
            disabled={isCleared || busy}
            onClick={() => setConfirmSettle(true)}
          >
            {labels.settle}
          </button>

          <section>
            <h3 className="mb-2 text-sm font-extrabold text-slate-800">
              {labels.add}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {quickActions.map(({ id, label, Icon, style }) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  onClick={() => setModal(id)}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl border px-2 text-center text-xs font-extrabold transition-transform active:scale-[0.98] disabled:opacity-50 ${style}`}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">
                {labels.recent}
              </h3>
              <Link
                to="/history"
                className="text-xs font-bold text-brand-700 hover:underline"
              >
                {labels.viewAll} →
              </Link>
            </div>
            {data.recentEntries?.length ? (
              <EntryList entries={data.recentEntries} />
            ) : (
              <EmptyState />
            )}
          </section>
        </div>
      )}

      <EntryModal
        open={modal === "LEND"}
        firstOpenDate={data?.firstOpenDate}
        onClose={() => setModal(null)}
        onSaved={saved}
      />
      <DeliveryModal
        open={modal === "DELIVERY"}
        firstOpenDate={data?.firstOpenDate}
        onClose={() => setModal(null)}
        onSaved={saved}
      />

      <SettlementModal
        open={modal === "SETTLEMENT"}
        firstOpenDate={data?.firstOpenDate}
        balance={data?.balance}
        balanceDirection={data?.direction}
        onClose={() => setModal(null)}
        onSaved={saved}
      />

      <ConfirmDialog
        open={confirmSettle}
        onClose={() => setConfirmSettle(false)}
        onConfirm={settle}
        busy={busy}
        title={labels.settle}
        message={labels.settleConfirm}
        confirmLabel={labels.settle}
      />
    </>
  );
}
