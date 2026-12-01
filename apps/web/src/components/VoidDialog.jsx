import { useEffect, useState } from 'react';
import { labels } from '../strings.km.js';
import { formatDate, formatPositive, transactionVisuals } from '../utils/money.js';
import { Field, Modal } from './Ui.jsx';

const typeLabel = {
  LEND: labels.lend,
  PRODUCT: labels.product,
  SETTLE_IN: labels.settleIn,
  SETTLE_OUT: labels.settleOut,
};

/** Soft-delete with an optional reason recorded in the audit trail. */
export default function VoidDialog({ open, entry, onClose, onConfirm, busy }) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open, entry?.id]);

  const visuals = entry ? transactionVisuals(entry.type) : null;

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={labels.delete} footer={
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={onClose} disabled={busy}>{labels.cancel}</button>
        <button type="button" className="btn-danger flex-1" onClick={() => onConfirm(reason)} disabled={busy}>
          {busy ? labels.loading : labels.delete}
        </button>
      </div>
    }>
      <div className="space-y-3">
        {entry && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="min-w-0">
              <span className={`chip border ${visuals.badgeClass}`}>{typeLabel[entry.type] || entry.type}</span>
              <span className="ml-2 text-xs text-slate-500">{formatDate(entry.date)}</span>
            </div>
            <span className={`amount shrink-0 text-sm font-extrabold ${visuals.amountColor}`}>
              {visuals.sign}{formatPositive(entry.amount)}
            </span>
          </div>
        )}
        <p className="text-sm font-semibold text-slate-800">{labels.deleteConfirm}</p>
        <p className="text-xs text-slate-500">{labels.voidExplain}</p>
        <Field label={labels.reason}>
          <textarea className="input min-h-[70px] py-2" value={reason} maxLength={300} disabled={busy} onChange={(event) => setReason(event.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
