import { useEffect, useRef, useState } from 'react';
import { api, newEntryId } from '../api.js';
import { closedPeriodMessage, labels, errorMessage } from '../strings.km.js';
import { normalizeAmountInput, normalizeQuantityInput, todayISO } from '../utils/money.js';
import { AmountField, Field, InlineError, Modal, QuantityField } from './Ui.jsx';

const emptyLine = () => ({ productId: '', productName: '', unit: '', quantity: '', unitPrice: '', note: '' });

/** Multi-line delivery. Totals are computed by the server, never here. */
export default function DeliveryModal({ open, onClose, firstOpenDate, onSaved }) {
  const [products, setProducts] = useState([]);
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([emptyLine()]);
  const [productFormIndex, setProductFormIndex] = useState(null);
  const [newProduct, setNewProduct] = useState({ name: '' });
  const [productBusy, setProductBusy] = useState(false);
  const [productError, setProductError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const idRef = useRef(newEntryId());

  useEffect(() => {
    if (!open) return;
    setDate(firstOpenDate || todayISO());
    setNote('');
    setLines([emptyLine()]);
    setProductFormIndex(null);
    setNewProduct({ name: '' });
    setProductError('');
    setError('');
    setWarning(firstOpenDate ? labels.closedPeriodDefault : '');
    idRef.current = newEntryId();
    api('/products?pageSize=100').then(({ data }) => setProducts(data)).catch(() => setProducts([]));
  }, [open, firstOpenDate]);

  function updateLine(index, patch) {
    setLines((previous) => previous.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function chooseProduct(index, id) {
    const product = products.find((item) => item.id === id);
    updateLine(index, product ? {
      productId: product.id,
      productName: product.name,
      unit: product.unit || '',
      unitPrice: product.defaultUnitPrice || '',
    } : { productId: '', productName: '', unit: '', unitPrice: '' });
  }

  async function saveProduct(index) {
    setProductError('');
    if (!newProduct.name.trim()) return setProductError(labels.productRequired);
    setProductBusy(true);
    try {
      const { data } = await api('/products', {
        method: 'POST',
        body: {
          id: newEntryId(),
          name: newProduct.name.trim(),
        },
      });
      setProducts((previous) => [...previous, data]);
      updateLine(index, {
        productId: data.id,
        productName: data.name,
        unit: '',
        unitPrice: '',
      });
      setProductFormIndex(null);
      setNewProduct({ name: '' });
    } catch (err) {
      setProductError(errorMessage(err));
    } finally {
      setProductBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    if (!date) return setError(labels.dateRequired);
    if (!lines.length) return setError(labels.linesRequired);
    if (lines.some((line) => !line.productId)) return setError(labels.productRequired);
    const normalizedLines = lines.map((line) => ({
      ...line,
      cleanQuantity: normalizeQuantityInput(line.quantity).replace(/\.$/, ''),
      cleanUnitPrice: line.unitPrice ? normalizeAmountInput(line.unitPrice) : null,
    }));
    if (normalizedLines.some((line) => !line.cleanQuantity)) return setError(labels.quantityRequired);

    setBusy(true);
    try {
      await api('/deliveries', {
        method: 'POST',
        body: {
          id: idRef.current,
          deliveryDate: date,
          note: note || null,
          items: normalizedLines.map((line) => ({
            productId: line.productId,
            unit: line.unit || null,
            quantity: line.cleanQuantity,
            unitPrice: line.cleanUnitPrice,
            note: line.note || null,
          })),
        },
      });
      idRef.current = newEntryId();
      await onSaved?.();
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
    <Modal open={open} onClose={onClose} title={labels.addDelivery} wide footer={
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1" onClick={onClose}>{labels.cancel}</button>
        <button form="delivery-form" type="submit" className="btn-primary flex-[2]" disabled={busy}>{busy ? labels.loading : labels.save}</button>
      </div>
    }>
      <form id="delivery-form" onSubmit={submit} className="space-y-4">
        <Field label={labels.date}>
          <input className="input" type="date" value={date} max={todayISO()} onChange={(event) => setDate(event.target.value)} />
        </Field>

        <div className="space-y-3">
          {lines.map((line, index) => (
            <div key={index} className="rounded-2xl border border-slate-200 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label={labels.selectProduct}>
                    <select className="input" value={line.productId} onChange={(event) => chooseProduct(index, event.target.value)}>
                      <option value="">{labels.selectProduct}</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>{product.name}</option>
                      ))}
                    </select>
                  </Field>
                  <button type="button" className="mt-1.5 text-sm font-semibold text-brand-700 underline"
                    onClick={() => { setProductFormIndex(index); setNewProduct({ name: '' }); setProductError(''); }}>
                    {labels.addProduct}
                  </button>
                </div>
                <QuantityField
                  label={labels.quantity}
                  value={line.quantity}
                  onChange={(quantity) => updateLine(index, { quantity })}
                />
                <AmountField
                  label={labels.unitPrice}
                  value={line.unitPrice}
                  onChange={(unitPrice) => updateLine(index, { unitPrice })}
                />
              </div>

              {productFormIndex === index && (
                <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-2">
                  <Field label={labels.productName}>
                    <input className="input" value={newProduct.name} maxLength={120} onChange={(event) => setNewProduct({ ...newProduct, name: event.target.value })} />
                  </Field>
                  <InlineError message={productError} />
                  <div className="flex gap-2">
                    <button type="button" className="btn-secondary flex-1" onClick={() => setProductFormIndex(null)}>{labels.cancel}</button>
                    <button type="button" className="btn-primary flex-1" disabled={productBusy} onClick={() => saveProduct(index)}>
                      {productBusy ? labels.loading : labels.save}
                    </button>
                  </div>
                </div>
              )}

              {lines.length > 1 && (
                <button type="button" className="mt-2 text-sm font-semibold text-red-600 underline" onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}>
                  {labels.removeLine}
                </button>
              )}
            </div>
          ))}
          <button type="button" className="btn-secondary w-full" onClick={() => setLines((prev) => [...prev, emptyLine()])}>{labels.addLine}</button>
        </div>

        <Field label={labels.note}>
          <textarea className="input min-h-[70px] py-2" value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
        </Field>
        {warning && <p role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">{warning}</p>}
        <InlineError message={error} />
      </form>
    </Modal>
  );
}
