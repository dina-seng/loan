import { labels } from '../strings.km.js';
import { formatDate, formatMoney, formatMonth, formatPositive, formatQuantity, monthKey, transactionVisuals } from '../utils/money.js';
import { EmptyState } from './Ui.jsx';

const typeLabel = {
  LEND: labels.lend,
  PRODUCT: labels.product,
  SETTLE_IN: labels.settleIn,
  SETTLE_OUT: labels.settleOut,
};

function groupByMonth(entries) {
  const groups = [];
  let current = null;
  for (const entry of entries) {
    const key = monthKey(entry.date);
    if (!current || current.key !== key) {
      current = { key, entries: [] };
      groups.push(current);
    }
    current.entries.push(entry);
  }
  return groups;
}

function Row({ entry, onDelete }) {
  const visuals = transactionVisuals(entry.type);
  const items = entry.deliveryItems || [];
  return (
    <article className={`card flex items-start justify-between gap-2 p-3 ${entry.voidedAt ? 'opacity-60' : ''}`}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`chip border ${visuals.badgeClass}`}>{typeLabel[entry.type] || entry.type}</span>
          <time className="text-xs text-slate-500">{formatDate(entry.date)}</time>
          {entry.reference && <span className="text-[10px] text-slate-400">{entry.reference}</span>}
          {entry.voidedAt && <span className="text-[10px] font-bold text-slate-400">{labels.voided}</span>}
        </div>
        {items.length > 0 && (
          <div className="mt-1 space-y-0.5">
            {items.map((item, idx) => (
              <p key={item.id || idx} className="truncate text-xs text-slate-600" title={item.productName}>
                <span className="font-medium text-slate-700">{item.productName}</span>
                {item.quantity && item.unitPrice && item.unitPrice !== '0' ? (
                  <span className="text-slate-500 font-normal"> ({formatQuantity(item.quantity)} × {formatMoney(item.unitPrice)})</span>
                ) : item.quantity ? (
                  <span className="text-slate-500 font-normal"> ({formatQuantity(item.quantity)}{item.lineTotal ? ` · ${formatMoney(item.lineTotal)}` : ''})</span>
                ) : null}
              </p>
            ))}
          </div>
        )}
        {entry.settlement && (
          <p className="mt-1 text-xs text-slate-600">
            {entry.settlement.status === 'FULL' ? labels.full : labels.partial} · {entry.settlement.method}
          </p>
        )}
        {entry.note && <p className="mt-1 truncate text-sm font-semibold text-slate-800" title={entry.note}>{entry.note}</p>}
        {entry.voidReason && <p className="mt-1 text-[11px] text-slate-500">{entry.voidReason}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={`amount max-w-full break-words text-right text-xs font-extrabold sm:text-sm ${visuals.amountColor}`}>
          {visuals.sign}{formatPositive(entry.amount)}
        </span>
        {onDelete && !entry.voidedAt && (
          <button type="button" onClick={() => onDelete(entry)} className="text-xs font-bold text-red-600 underline">{labels.delete}</button>
        )}
      </div>
    </article>
  );
}

/** One chronological list. Monthly subtotals come from the API, never from JS math. */
export default function EntryList({ entries = [], monthlyTotals = [], onDelete, emptyMessage }) {
  if (!entries.length) return <EmptyState message={emptyMessage} />;
  const groups = groupByMonth(entries);
  const totals = new Map(monthlyTotals.map((item) => [item.month, item]));

  return (
    <div className="space-y-5">
      {groups.map((group) => {
        const subtotal = totals.get(group.key);
        return (
          <section key={group.key}>
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
              <h3 className="text-sm font-extrabold text-slate-800">{formatMonth(group.key)}</h3>
              {subtotal && (
                <p className="text-[11px] font-bold text-slate-500">
                  {labels.lend} {formatMoney(subtotal.totalLent)} · {labels.product} {formatMoney(subtotal.totalProductValue)}
                </p>
              )}
            </div>
            <div className="space-y-2">
              {group.entries.map((entry) => <Row key={entry.id} entry={entry} onDelete={onDelete} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}
