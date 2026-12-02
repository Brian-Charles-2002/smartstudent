export type CurrencyCode = 'USD' | 'ZWG';

export const FEE_CATEGORIES = [
  'TUITION',
  'BOARDING',
  'DEVELOPMENT_LEVY',
  'EXAM',
  'SPORTS',
  'TRANSPORT',
  'UNIFORM',
  'OTHER',
] as const;

export const PAYMENT_METHODS = [
  'CASH',
  'ECOCASH',
  'BANK_TRANSFER',
  'ZIPIT',
  'CARD',
  'BURSARY',
] as const;

export const INVOICE_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE'] as const;

export const FEE_SCHOLAR_TYPES = ['ALL', 'DAY', 'BOARDING'] as const;

/**
 * Formats integer cents strictly for a single currency (`$123.45` for USD, `ZWG 123.45` for ZWG).
 * Never mix or sum amounts across USD and ZWG.
 */
export function formatCurrencyCents(currency: CurrencyCode | string, cents: number): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const amount = (safeCents / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'ZWG' ? `ZWG ${amount}` : `$${amount}`;
}

/**
 * Parses a decimal currency input string (e.g. "250.00") into positive integer cents, or null if invalid.
 */
export function parseAmountToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const value = Number.parseFloat(trimmed);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  const cents = Math.round(value * 100);
  return cents > 0 ? cents : null;
}

export function formatShortDate(iso: string | Date): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | Date): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatPct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

export function formatCodeLabel(value: string): string {
  return value
    .split('_')
    .map((part) => (part.length > 0 ? part[0] + part.slice(1).toLowerCase() : part))
    .join(' ');
}

export interface ApiErrorInfo {
  error?: string;
  code?: string;
}

export async function readApiJson<T extends ApiErrorInfo>(
  response: Response
): Promise<T> {
  return (await response.json().catch(() => ({}))) as T;
}
