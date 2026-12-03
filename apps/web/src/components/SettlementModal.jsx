import { useEffect, useRef, useState } from 'react';
import { api, newEntryId } from '../api.js';
import { closedPeriodMessage, labels, errorMessage } from '../strings.km.js';
import { usePartner } from '../partners.jsx';
import { formatPositive, normalizeAmountInput, todayISO } from '../utils/money.js';
import { AmountField, Field, InlineError, Modal } from './Ui.jsx';

/**
 * One payment: date, direction (defaulted from the balance), amount, method
 * and an optional note. The full-balance chip simply fills the amount field.
 */
export default function SettlementModal({ open, onClose, firstOpenDate, balance, balanceDirection, onSaved }) {
  const { partner } = usePartner();
  const [date, setDate] = useState(todayISO());
  const [direction, setDirection] = useState('PARTNER_TO_DAD');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [current, setCurrent] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const idRef = useRef(newEntryId());

  const partnerName = partner?.name || labels.partner;
  const partnerPaysLabel = labels.partnerPaysDad.replace('{name}', partnerName);
  const dadPaysLabel = labels.dadPaysPartner.replace('{name}', partnerName);

  useEffect(() => {
    if (!open) return;
    setDate(firstOpenDate || todayISO());
    setAmount('');
    setMethod('cash');
    setNote('');
    setError('');
    setWarning(firstOpenDate ? labels.closedPeriodDefault : '');
    idRef.current = newEntryId();

    if (balance !== undefined && balanceDirection) {
      const mapped = balanceDirection === 'WE_OWE_PARTNER' ? 'DAD_TO_PARTNER' : 'PARTNER_TO_DAD';
      setCurrent({ balance, direction: mapped });
      setDirection(mapped);
    } else {
      setCurrent(null);
      api('/settlements/current').then(({ data }) => {
        setCurrent(data);
        if (data.direction !== 'SETTLED') setDirection(data.direction);
      }).catch(() => setCurrent(null));
    }
  }, [open, firstOpenDate, balance, balanceDirection]);

  const fillFullBalance = () => {
    if (!current?.balance) return;
    const digits = String(current.balance).replace('-', '');
    setAmount(normalizeAmountInput(digits));
  };

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!date) return setError(labels.dateRequired);
    const digits = normalizeAmountInput(amount);
    if (!digits || BigInt(digits) <= 0n) return setError(labels.amountRequired);

    setBusy(true);
    try {
      const result = await api('/settlements', {
        method: 'POST',
        body: {
          id: idRef.current,
          paymentDate: date,
          direction,
          amount: digits,
          method,
          note: note || null,
        },
      });
      idRef.current = newEntryId();
      await onSaved?.(result);
      onClose();
    } catch (err) {
      if (err.code === 'PERIOD_CLOSED' && err.details?.earliestAllowedDate) {
        setDate(err.details.earliestAllowedDate);
        setWarning(closedPeriodMessage(err.details));
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={busy ? () => {} : onClose} title={labels.addSettlement} footer={
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={onClose} disabled={busy}>{labels.cancel}</button>
        <button form="settlement-form" type="submit" className="btn-primary flex-[2]" disabled={busy}>{busy ? labels.loading : labels.save}</button>
      </div>
    }>
      <form id="settlement-form" onSubmit={submit} className="space-y-4">
        {current && (
          <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold text-slate-700" data-testid="settlement-current">
            {labels.balanceHeadline}: <span className="amount">{formatPositive(current.balance)}</span>
            {current.direction === 'PARTNER_TO_DAD' ? ` (${labels.theyOweUs})`
              : current.direction === 'DAD_TO_PARTNER' ? ` (${labels.weOweThem})`
                : ` (${labels.cleared})`}
          </p>
        )}
        <Field label={labels.date}>
          <input className="input" type="date" value={date} max={todayISO()} disabled={busy} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label={labels.direction}>
          <select className="input" value={direction} disabled={busy} onChange={(event) => setDirection(event.target.value)}>
            <option value="PARTNER_TO_DAD">{partnerPaysLabel}</option>
            <option value="DAD_TO_PARTNER">{dadPaysLabel}</option>
          </select>
        </Field>
        <div>
          <AmountField label={labels.amount} value={amount} onChange={setAmount} disabled={busy} />
          {current?.balance && Number(current.balance) !== 0 && (
            <button type="button" onClick={fillFullBalance} disabled={busy}
              className="mt-2 min-h-[40px] rounded-xl bg-slate-100 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50">
              {labels.useFullBalance}
            </button>
          )}
        </div>
        <Field label={labels.method}>
          <select className="input" value={method} disabled={busy} onChange={(event) => setMethod(event.target.value)}>
            <option value="cash">{labels.cash}</option>
            <option value="bank">{labels.bank}</option>
            <option value="other">{labels.other}</option>
          </select>
        </Field>
        <Field label={labels.note}>
          <textarea className="input min-h-[70px] py-2" value={note} maxLength={500} disabled={busy} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {warning && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">{warning}</p>}
        <InlineError message={error} />
      </form>
    </Modal>
  );
}
