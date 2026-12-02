'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import type {
  Currency,
  CurrencyCollectionSummary,
  InvoiceStatus,
} from '@/lib/admin/fees';
import {
  formatCodeLabel,
  formatCurrencyCents,
  formatShortDate,
  INVOICE_STATUSES,
  readApiJson,
} from '@/lib/admin/formatters';

interface StudentPaymentRow {
  id: string;
  currency: Currency;
  amountCents: number;
  method: string;
  reference: string | null;
  paidAt: string;
  note: string | null;
  recordedBy: { id: string; name: string };
}

interface StudentFeeInvoiceRow {
  id: string;
  invoiceNumber: string;
  title: string;
  feeCategory: string;
  currency: Currency;
  amountCents: number;
  paidCents: number;
  remainingCents: number;
  dueDate: string;
  status: InvoiceStatus;
  term: { id: string; name: string; isActive: boolean };
  payments: StudentPaymentRow[];
}

interface StudentFeesResponse {
  invoices?: StudentFeeInvoiceRow[];
  summary?: {
    usd: CurrencyCollectionSummary;
    zwg: CurrencyCollectionSummary;
  };
  error?: string;
}

const STATUS_BADGE: Record<InvoiceStatus, string> = {
  PAID: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
  PARTIAL: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
  UNPAID: 'bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200',
  OVERDUE: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
};

function CurrencySummaryCard({
  summary,
  accent,
}: {
  summary: CurrencyCollectionSummary;
  accent: 'USD' | 'ZWG';
}) {
  const isUsd = accent === 'USD';
  return (
    <section
      className={`rounded-2xl border bg-white p-5 shadow-xs ${
        isUsd ? 'border-emerald-200/80' : 'border-indigo-200/80'
      }`}
    >
      <div className="flex items-center justify-between">
        <div>
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              isUsd
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200'
            }`}
          >
            {summary.currency} Account Ledger
          </span>
          <h2 className="mt-2 text-lg font-bold text-slate-900">
            {isUsd ? 'USD Fee Statement' : 'ZWG Fee Statement'}
          </h2>
        </div>
        <div
          className={`rounded-xl p-2.5 ${
            isUsd ? 'bg-emerald-50 text-emerald-600' : 'bg-indigo-50 text-indigo-600'
          }`}
        >
          <Banknote className="h-5 w-5" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
          <p className="text-[11px] font-medium text-slate-500">Billed</p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {formatCurrencyCents(summary.currency, summary.billedCents)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
          <p className="text-[11px] font-medium text-slate-500">Paid</p>
          <p className="mt-0.5 text-sm font-bold text-emerald-700">
            {formatCurrencyCents(summary.currency, summary.collectedCents)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
          <p className="text-[11px] font-medium text-slate-500">Outstanding</p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            {formatCurrencyCents(summary.currency, summary.outstandingCents)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
          <p className="text-[11px] font-medium text-slate-500">Overdue</p>
          <p
            className={`mt-0.5 text-sm font-bold ${
              summary.overdueCents > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {formatCurrencyCents(summary.currency, summary.overdueCents)}
          </p>
        </div>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        {summary.invoiceCount} invoice{summary.invoiceCount === 1 ? '' : 's'} ·{' '}
        {summary.paidCount} PAID · {summary.partialCount} PARTIAL · {summary.unpaidCount}{' '}
        UNPAID · {summary.overdueCount} OVERDUE ({summary.collectionRatePct.toFixed(1)}% settled)
      </p>
    </section>
  );
}

export default function StudentFeesPage() {
  const [invoices, setInvoices] = useState<StudentFeeInvoiceRow[]>([]);
  const [usdSummary, setUsdSummary] = useState<CurrencyCollectionSummary | null>(null);
  const [zwgSummary, setZwgSummary] = useState<CurrencyCollectionSummary | null>(null);
  const [filterCurrency, setFilterCurrency] = useState<'ALL' | Currency>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | InvoiceStatus>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadFees = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterCurrency !== 'ALL') params.set('currency', filterCurrency);
      if (filterStatus !== 'ALL') params.set('status', filterStatus);
      const qs = params.toString();

      const response = await fetch(`/api/student/fees${qs ? `?${qs}` : ''}`, {
        cache: 'no-store',
      });
      const json = await readApiJson<StudentFeesResponse>(response);

      if (!response.ok) {
        setError(json.error ?? 'Failed to load fee statement.');
        return;
      }

      setInvoices(Array.isArray(json.invoices) ? json.invoices : []);
      setUsdSummary(json.summary?.usd ?? null);
      setZwgSummary(json.summary?.zwg ?? null);
    } catch {
      setError('Unable to reach the server while loading your fee statement.');
    } finally {
      setLoading(false);
    }
  }, [filterCurrency, filterStatus]);

  useEffect(() => {
    void loadFees();
  }, [loadFees]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            USD &amp; ZWG Fee Statement
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Read-only scholar tuition, boarding, and levy statement. USD and ZWG balances are tracked independently and never combined across currencies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by currency"
            value={filterCurrency}
            onChange={(event) => setFilterCurrency(event.target.value as 'ALL' | Currency)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Currencies (USD &amp; ZWG)</option>
            <option value="USD">USD Only</option>
            <option value="ZWG">ZWG Only</option>
          </select>

          <select
            aria-label="Filter by invoice status"
            value={filterStatus}
            onChange={(event) =>
              setFilterStatus(event.target.value as 'ALL' | InvoiceStatus)
            }
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            {INVOICE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadFees()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Strictly Separated USD & ZWG Summary Cards */}
      {usdSummary && zwgSummary ? (
        <div
          className={`grid gap-5 ${
            filterCurrency === 'ALL' ? 'lg:grid-cols-2' : 'lg:grid-cols-1'
          }`}
        >
          {filterCurrency !== 'ZWG' ? (
            <CurrencySummaryCard summary={usdSummary} accent="USD" />
          ) : null}
          {filterCurrency !== 'USD' ? (
            <CurrencySummaryCard summary={zwgSummary} accent="ZWG" />
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 text-rose-600" />
            <span>{error}</span>
          </div>
        </div>
      ) : loading && invoices.length === 0 ? (
        <div className="space-y-3">
          {[0, 1].map((idx) => (
            <div key={idx} className="h-32 animate-pulse rounded-2xl bg-slate-200/70" />
          ))}
        </div>
      ) : invoices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Receipt className="mx-auto h-10 w-10 text-slate-300" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            No fee invoices match your filter
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            No invoices are recorded for the selected currency or status filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {invoices.map((invoice) => (
            <article
              key={invoice.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-3.5 sm:flex-row sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-700">
                      {invoice.invoiceNumber}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        STATUS_BADGE[invoice.status]
                      }`}
                    >
                      {invoice.status}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        invoice.currency === 'USD'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {invoice.currency}
                    </span>
                    <span className="rounded-md bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {formatCodeLabel(invoice.feeCategory)}
                    </span>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-slate-900">{invoice.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {invoice.term.name} · Due {formatShortDate(invoice.dueDate)}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3 text-right">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Billed</p>
                    <p className="text-sm font-bold text-slate-900">
                      {formatCurrencyCents(invoice.currency, invoice.amountCents)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Paid</p>
                    <p className="text-sm font-bold text-emerald-700">
                      {formatCurrencyCents(invoice.currency, invoice.paidCents)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Balance</p>
                    <p
                      className={`text-sm font-bold ${
                        invoice.remainingCents > 0 ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {formatCurrencyCents(invoice.currency, invoice.remainingCents)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Payment History */}
              <div className="mt-3.5">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">
                  Payment History ({invoice.payments.length})
                </p>
                {invoice.payments.length === 0 ? (
                  <p className="mt-1.5 text-xs text-slate-500">
                    No payments recorded against this invoice yet.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {invoice.payments.map((payment) => (
                      <div
                        key={payment.id}
                        className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="font-bold text-slate-900">
                            {formatCurrencyCents(payment.currency, payment.amountCents)}
                          </span>
                          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                            {formatCodeLabel(payment.method)}
                          </span>
                          {payment.reference ? (
                            <span className="font-mono text-[11px] text-slate-600">
                              Ref: {payment.reference}
                            </span>
                          ) : null}
                        </div>

                        <div className="text-[11px] text-slate-500">
                          {formatShortDate(payment.paidAt)} · Recorded by {payment.recordedBy.name}
                          {payment.note ? ` · ${payment.note}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
