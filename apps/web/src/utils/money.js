import { RIER, khmerDigits, months as khmerMonths, numerals as khmerNumerals } from '../strings.km.js';

/** Convert Khmer digits and common separators into a plain numeric string. */
export function normalizeAmountInput(value) {
  return String(value ?? '')
    .replace(/[០-៩]/g, (digit) => khmerDigits[digit])
    .replace(new RegExp(`[\\s,${RIER}]`, 'g'), '')
    .replace(/[^\d]/g, '');
}

/** Khmer-aware integer quantity input: strips decimal points and non-digits. */
export function normalizeQuantityInput(value) {
  return normalizeAmountInput(value);
}

/** Format a quantity as a whole integer with comma grouping (never shows decimals). */
export function formatQuantity(value) {
  const normalized = String(value ?? '')
    .replace(/[០-៩]/g, (digit) => khmerDigits[digit])
    .replace(/,/g, '')
    .trim();
  if (!normalized) return '0';
  if (/^-?\d+$/.test(normalized)) return formatNumber(normalized);
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric)) return '0';
  return formatNumber(String(Math.round(numeric)));
}

/** Live comma formatting for integer KHR amount inputs (keeps empty string empty). */
export function formatAmountInput(value) {
  const digits = normalizeAmountInput(value);
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Live comma formatting for integer quantity inputs (keeps empty string empty). */
export function formatQuantityInput(value) {
  const digits = normalizeQuantityInput(value);
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Exact grouped digits; never goes through Number, so huge BigInt amounts stay correct. */
export function formatNumber(value) {
  let digits = String(value ?? '').trim();
  if (!/^-?\d+$/.test(digits)) {
    const numeric = Number(digits);
    if (!Number.isFinite(numeric)) return '0';
    digits = String(Math.trunc(numeric));
  }
  const negative = digits.startsWith('-');
  const body = negative ? digits.slice(1) : digits;
  return `${negative ? '-' : ''}${body.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

export function formatMoney(value) {
  return `${RIER}${formatNumber(value)}`;
}

/** Amount without the riel sign, always positive (the type carries the direction). */
export function formatPositive(value) {
  const digits = String(value ?? '').trim();
  const positive = /^-\d+$/.test(digits) ? digits.slice(1) : digits;
  return formatMoney(positive);
}

function toKhmerDigits(value) {
  return String(value).replace(/\d/g, (digit) => khmerNumerals[Number(digit)]);
}

/**
 * Plain yyyy-mm-dd strings are used as-is; they are never converted with
 * toISOString or a timestamp, so the Cambodia date never shifts by a day.
 */
function dateParts(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  if (!match) return null;
  return { year: match[1], month: Number(match[2]), day: match[3] };
}

/** Natural Khmer date, e.g. «២៧ វិច្ឆិកា ២០២៦». */
export function formatDate(value) {
  const parts = dateParts(value);
  if (!parts) return String(value ?? '');
  const month = khmerMonths[parts.month - 1] || '';
  return `${toKhmerDigits(Number(parts.day))} ${month} ${toKhmerDigits(parts.year)}`;
}

/** Month heading for a yyyy-mm-dd date or a yyyy-mm key, e.g. «វិច្ឆិកា ២០២៦». */
export function formatMonth(value) {
  const match = /^(\d{4})-(\d{2})/.exec(String(value ?? ''));
  if (!match) return String(value ?? '');
  const month = khmerMonths[Number(match[2]) - 1] || '';
  return `${month} ${toKhmerDigits(match[1])}`;
}

/** Month bucket key for a plain yyyy-mm-dd date. */
export function monthKey(value) {
  return String(value ?? '').slice(0, 7);
}

/** Today in Cambodia, built from the calendar parts only (no UTC shift). */
export function todayISO() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Phnom_Penh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Shift a yyyy-mm month string by offset months. */
export function shiftMonthISO(monthStr, offset = 0) {
  const [year, month] = String(monthStr).slice(0, 7).split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + offset, 1));
  const y = target.getUTCFullYear();
  const m = target.getUTCMonth() + 1;
  return `${y}-${String(m).padStart(2, '0')}`;
}

/** Plain yyyy-mm month boundaries without converting through timestamps. */
export function monthRangeISO(value = todayISO(), offset = 0) {
  const [year, month] = String(value).slice(0, 7).split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + offset, 1));
  const y = first.getUTCFullYear();
  const m = first.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const pad = (number) => String(number).padStart(2, '0');
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay)}` };
}

/** Default dashboard report period: the 1st of this month through today. */
export function defaultPeriodISO() {
  const today = todayISO();
  return { from: monthRangeISO(today).from, to: today };
}

export function balanceTone(direction) {
  if (direction === 'PARTNER_OWES_US') return { text: 'text-amber-900', bg: 'from-amber-50 to-orange-50', border: 'border-amber-300', dot: 'bg-amber-500' };
  if (direction === 'WE_OWE_PARTNER') return { text: 'text-sky-900', bg: 'from-sky-50 to-blue-50', border: 'border-sky-300', dot: 'bg-sky-500' };
  return { text: 'text-emerald-900', bg: 'from-emerald-50 to-teal-50', border: 'border-emerald-300', dot: 'bg-emerald-500' };
}

/**
 * Semantic signs and colors for Dad's real-world cash flow perspective.
 * - SETTLE_IN (Partner pays Dad / Cash In): +៛... in emerald-600, soft green badge
 * - SETTLE_OUT (Dad pays Partner / Cash Out): -៛... in red-600, soft red badge
 * - LEND (Dad lends money to Partner): +៛... in amber-600, soft amber badge
 * - PRODUCT (Partner delivers products to Dad): -៛... in sky-700, soft blue badge
 */
export function transactionVisuals(type) {
  switch (type) {
    case 'SETTLE_IN':
      return {
        sign: '+',
        amountColor: 'text-emerald-600',
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'SETTLE_OUT':
      return {
        sign: '-',
        amountColor: 'text-red-600',
        badgeClass: 'bg-red-50 text-red-700 border-red-200',
      };
    case 'LEND':
      return {
        sign: '+',
        amountColor: 'text-amber-600',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      };
    case 'PRODUCT':
      return {
        sign: '-',
        amountColor: 'text-sky-700',
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
      };
    default:
      return {
        sign: '',
        amountColor: 'text-slate-700',
        badgeClass: 'bg-slate-50 text-slate-700 border-slate-200',
      };
  }
}
