import { useEffect, useRef, useState } from 'react';
import { api, newEntryId } from '../api.js';
import { closedPeriodMessage, labels, errorMessage } from '../strings.km.js';
import { normalizeAmountInput, normalizeQuantityInput, todayISO } from '../utils/money.js';
import { AmountField, Field, InlineError, Modal } from './Ui.jsx';

/** Add a product delivery with date, quantity, total KHR value, and optional note. */
export default function DeliveryModal({ open, onClose, firstOpenDate, onSaved }) {
  const [date, setDate] = useState(todayISO());
  const [quantity, setQuantity] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const idRef = useRef(newEntryId());

  useEffect(() => {
    if (!open) return;
    setDate(firstOpenDate || todayISO());
    setQuantity('');
    setAmount('');
    setNote('');
    setError('');
    setWarning(firstOpenDate ? labels.closedPeriodDefault : '');
    idRef.current = newEntryId();
  }, [open, firstOpenDate]);

  async function submit(event) {
    event.preventDefault();
    setError('');
    const normalizedQuantity = normalizeQuantityInput(quantity);
    const normalizedAmount = normalizeAmountInput(amount);
    if (!date) return setError(labels.dateRequired);
    if (!normalizedQuantity || !/^\d+$/.test(normalizedQuantity) || Number(normalizedQuantity) <= 0) {
      return setError(labels.quantityRequired);
    }
    if (!normalizedAmount || BigInt(normalizedAmount) <= 0n) {
      return setError(labels.productValueRequired);
    }

    setBusy(true);
    try {
      const result = await api('/deliveries', {
        method: 'POST',
        body: {
          id: idRef.current,
          deliveryDate: date,
          note: note || null,
          items: [
            {
              quantity: normalizedQuantity,
              lineTotal: normalizedAmount,
            },
          ],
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
    <Modal open={open} onClose={busy ? () => {} : onClose} title={labels.addDelivery} footer={
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={onClose} disabled={busy}>{labels.cancel}</button>
        <button form="delivery-form" type="submit" className="btn-primary flex-[2]" disabled={busy}>{busy ? labels.loading : labels.save}</button>
      </div>
    }>
      <form id="delivery-form" onSubmit={submit} className="space-y-4">
        <Field label={labels.date}>
          <input className="input" type="date" value={date} max={todayISO()} disabled={busy} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label={labels.quantity}>
          <input
            className="input"
            step="1"
            inputMode="numeric"
            value={quantity}
            placeholder="0"
            disabled={busy}
            onChange={(event) => setQuantity(normalizeQuantityInput(event.target.value))}
          />
        </Field>
        <AmountField label={labels.productValue} value={amount} onChange={setAmount} disabled={busy} />
        <Field label={labels.note}>
          <textarea className="input min-h-[70px] py-2" value={note} maxLength={500} disabled={busy} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {warning && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">{warning}</p>}
        <InlineError message={error} />
      </form>
    </Modal>
  );
}
