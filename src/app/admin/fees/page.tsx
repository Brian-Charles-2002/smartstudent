'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  CreditCard,
  Layers,
  Plus,
  Receipt,
  X,
} from 'lucide-react';
import type {
  Currency,
  CurrencyCollectionSummary,
  FeeCategory,
  FeeScholarType,
  InvoiceStatus,
  PaymentMethod,
} from '@/lib/admin/fees';
import {
  FEE_CATEGORIES,
  FEE_SCHOLAR_TYPES,
  formatCodeLabel,
  formatCurrencyCents,
  formatShortDate,
  INVOICE_STATUSES,
  parseAmountToCents,
  PAYMENT_METHODS,
} from '@/lib/admin/formatters';
import {
  formatGradeLevelLabel,
  getDivisionForLevel,
  GRADE_LEVELS,
  type GradeLevel,
} from '@/lib/analytics/zimsecGrading';

interface TermOption {
  id: string;
  name: string;
  isActive: boolean;
}

interface StudentOption {
  id: string;
  name: string;
  email: string;
  studentProfile: {
    studentNumber: string;
    gradeLevel: string;
    scholarType: string;
  } | null;
}

interface FeeTemplateRow {
  id: string;
  termId: string;
  title: string;
  feeCategory: FeeCategory;
  currency: Currency;
  amountCents: number;
  dueDate: string;
  division: 'PRIMARY' | 'SECONDARY' | null;
  gradeLevel: string | null;
  scholarType: FeeScholarType;
  term: { id: string; name: string; isActive: boolean };
  _count: { invoices: number };
}

interface InvoicePaymentRow {
  id: string;
  currency: Currency;
  amountCents: number;
  method: PaymentMethod;
  reference: string | null;
  paidAt: string;
  note: string | null;
  recordedBy: { id: string; name: string };
}

interface StudentInvoiceRow {
  id: string;
  invoiceNumber: string;
  studentId: string;
  termId: string;
  title: string;
  feeCategory: FeeCategory;
  currency: Currency;
  amountCents: number;
  paidCents: number;
  remainingCents: number;
  dueDate: string;
  status: InvoiceStatus;
  student: {
    id: string;
    name: string;
    email: string;
    studentProfile: {
      studentNumber: string;
      gradeLevel: string;
      scholarType: string;
    } | null;
  };
  term: { id: string; name: string; isActive: boolean };
  payments: InvoicePaymentRow[];
}

const STATUS_BADGE: Record<InvoiceStatus, string> = {
  PAID: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  PARTIAL: 'bg-sky-50 text-sky-700 ring-sky-200',
  UNPAID: 'bg-slate-100 text-slate-700 ring-slate-200',
  OVERDUE: 'bg-rose-50 text-rose-700 ring-rose-200',
};

export default function AdminFeesPage() {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [templates, setTemplates] = useState<FeeTemplateRow[]>([]);
  const [invoices, setInvoices] = useState<StudentInvoiceRow[]>([]);
  const [usdSummary, setUsdSummary] = useState<CurrencyCollectionSummary | null>(null);
  const [zwgSummary, setZwgSummary] = useState<CurrencyCollectionSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const [filterTermId, setFilterTermId] = useState('');
  const [filterCurrency, setFilterCurrency] = useState<'ALL' | Currency>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | InvoiceStatus>('ALL');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    code?: string;
    message: string;
  } | null>(null);

  // Create Fee Template modal
  const [tplOpen, setTplOpen] = useState(false);
  const [tplTermId, setTplTermId] = useState('');
  const [tplTitle, setTplTitle] = useState('');
  const [tplCategory, setTplCategory] = useState<FeeCategory>('TUITION');
  const [tplCurrency, setTplCurrency] = useState<Currency>('USD');
  const [tplAmount, setTplAmount] = useState('');
  const [tplDueDate, setTplDueDate] = useState('');
  const [tplDivision, setTplDivision] = useState<'' | 'PRIMARY' | 'SECONDARY'>('');
  const [tplGradeLevel, setTplGradeLevel] = useState('');
  const [tplScholarType, setTplScholarType] = useState<FeeScholarType>('ALL');
  const [tplSubmitting, setTplSubmitting] = useState(false);
  const [tplError, setTplError] = useState<string | null>(null);
  const [generatingTemplateId, setGeneratingTemplateId] = useState<string | null>(null);

  // Create Single Ad-hoc Invoice modal
  const [invOpen, setInvOpen] = useState(false);
  const [invStudentId, setInvStudentId] = useState('');
  const [invTermId, setInvTermId] = useState('');
  const [invTitle, setInvTitle] = useState('');
  const [invCategory, setInvCategory] = useState<FeeCategory>('OTHER');
  const [invCurrency, setInvCurrency] = useState<Currency>('USD');
  const [invAmount, setInvAmount] = useState('');
  const [invDueDate, setInvDueDate] = useState('');
  const [invSubmitting, setInvSubmitting] = useState(false);
  const [invError, setInvError] = useState<{ code?: string; message: string } | null>(null);

  // Record Payment modal
  const [payingInvoice, setPayingInvoice] = useState<StudentInvoiceRow | null>(null);
  const [payCurrency, setPayCurrency] = useState<Currency>('USD');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('ECOCASH');
  const [payReference, setPayReference] = useState('');
  const [payNote, setPayNote] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [payError, setPayError] = useState<{ code?: string; message: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const tplParams = new URLSearchParams();
      if (filterTermId) tplParams.set('termId', filterTermId);
      if (filterCurrency !== 'ALL') tplParams.set('currency', filterCurrency);

      const invParams = new URLSearchParams();
      if (filterTermId) invParams.set('termId', filterTermId);
      if (filterCurrency !== 'ALL') invParams.set('currency', filterCurrency);
      if (filterStatus !== 'ALL') invParams.set('status', filterStatus);

      const tplQs = tplParams.toString();
      const invQs = invParams.toString();

      const [termsRes, studentsRes, tplRes, invRes] = await Promise.all([
        fetch('/api/admin/terms', { cache: 'no-store' }),
        fetch('/api/admin/users?role=STUDENT&isActive=true', { cache: 'no-store' }),
        fetch(`/api/admin/fees/templates${tplQs ? `?${tplQs}` : ''}`, { cache: 'no-store' }),
        fetch(`/api/admin/fees/invoices${invQs ? `?${invQs}` : ''}`, { cache: 'no-store' }),
      ]);

      const [termsJson, studentsJson, tplJson, invJson] = (await Promise.all([
        termsRes.json().catch(() => ({})),
        studentsRes.json().catch(() => ({})),
        tplRes.json().catch(() => ({})),
        invRes.json().catch(() => ({})),
      ])) as [
        { terms?: TermOption[]; error?: string },
        { users?: StudentOption[] },
        { templates?: FeeTemplateRow[]; error?: string },
        {
          invoices?: StudentInvoiceRow[];
          summary?: { usd: CurrencyCollectionSummary; zwg: CurrencyCollectionSummary };
          error?: string;
        },
      ];

      if (!tplRes.ok || !invRes.ok) {
        setBanner({
          type: 'error',
          message: tplJson.error ?? invJson.error ?? 'Failed to load fees and invoices.',
        });
        return;
      }

      const loadedTerms = termsJson.terms ?? [];
      const loadedStudents = studentsJson.users ?? [];
      setTerms(loadedTerms);
      setStudents(loadedStudents);
      setTemplates(tplJson.templates ?? []);
      setInvoices(invJson.invoices ?? []);
      setUsdSummary(invJson.summary?.usd ?? null);
      setZwgSummary(invJson.summary?.zwg ?? null);

      if (loadedTerms.length > 0) {
        const active = loadedTerms.find((t) => t.isActive) ?? loadedTerms[0];
        setTplTermId((prev) => prev || active.id);
        setInvTermId((prev) => prev || active.id);
      }
      if (loadedStudents.length > 0) {
        setInvStudentId((prev) => prev || loadedStudents[0].id);
      }
    } catch {
      setBanner({ type: 'error', message: 'Network error while loading fees and invoices.' });
    } finally {
      setLoading(false);
    }
  }, [filterTermId, filterCurrency, filterStatus]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTplError(null);
    const amountCents = parseAmountToCents(tplAmount);
    if (amountCents === null) {
      setTplError('Enter a valid positive amount (e.g. 450.00).');
      return;
    }

    setTplSubmitting(true);
    try {
      const response = await fetch('/api/admin/fees/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          termId: tplTermId,
          title: tplTitle.trim(),
          feeCategory: tplCategory,
          currency: tplCurrency,
          amountCents,
          dueDate: tplDueDate,
          division: tplDivision || null,
          gradeLevel: tplGradeLevel || null,
          scholarType: tplScholarType,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        template?: FeeTemplateRow;
        error?: string;
      };
      if (!response.ok) {
        setTplError(json.error ?? 'Failed to create fee template.');
        return;
      }

      setTplOpen(false);
      setTplTitle('');
      setTplAmount('');
      setTplDueDate('');
      setTplDivision('');
      setTplGradeLevel('');
      setTplScholarType('ALL');
      setBanner({
        type: 'success',
        message: `Created ${tplCurrency} fee template "${json.template?.title ?? tplTitle}".`,
      });
      await loadAll();
    } catch {
      setTplError('Network error while creating fee template.');
    } finally {
      setTplSubmitting(false);
    }
  }

  async function handleBulkGenerate(template: FeeTemplateRow) {
    setGeneratingTemplateId(template.id);
    setBanner(null);
    try {
      const response = await fetch('/api/admin/fees/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feeTemplateId: template.id }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        createdCount?: number;
        skippedCount?: number;
        error?: string;
      };
      if (!response.ok) {
        setBanner({ type: 'error', message: json.error ?? 'Bulk invoice generation failed.' });
        return;
      }

      setBanner({
        type: 'success',
        message: `Generated ${json.createdCount ?? 0} ${template.currency} invoice(s) for "${template.title}" (${json.skippedCount ?? 0} already invoiced).`,
      });
      await loadAll();
    } catch {
      setBanner({ type: 'error', message: 'Network error while generating bulk invoices.' });
    } finally {
      setGeneratingTemplateId(null);
    }
  }

  async function handleCreateAdhocInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInvError(null);
    const amountCents = parseAmountToCents(invAmount);
    if (amountCents === null) {
      setInvError({ message: 'Enter a valid positive amount (e.g. 85.00).' });
      return;
    }

    setInvSubmitting(true);
    try {
      const response = await fetch('/api/admin/fees/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentId: invStudentId,
          termId: invTermId,
          title: invTitle.trim(),
          feeCategory: invCategory,
          currency: invCurrency,
          amountCents,
          dueDate: invDueDate,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        invoice?: StudentInvoiceRow;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setInvError({ code: json.code, message: json.error ?? 'Failed to create invoice.' });
        return;
      }

      setInvOpen(false);
      setInvTitle('');
      setInvAmount('');
      setInvDueDate('');
      setBanner({
        type: 'success',
        message: `Issued ${json.invoice?.invoiceNumber ?? 'invoice'} (${invCurrency}).`,
      });
      await loadAll();
    } catch {
      setInvError({ message: 'Network error while issuing invoice.' });
    } finally {
      setInvSubmitting(false);
    }
  }

  function openPaymentModal(invoice: StudentInvoiceRow) {
    setPayingInvoice(invoice);
    setPayCurrency(invoice.currency);
    setPayAmount((invoice.remainingCents / 100).toFixed(2));
    setPayMethod('ECOCASH');
    setPayReference('');
    setPayNote('');
    setPayError(null);
  }

  async function handleRecordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!payingInvoice) return;
    setPayError(null);

    const amountCents = parseAmountToCents(payAmount);
    if (amountCents === null) {
      setPayError({ message: 'Enter a valid positive payment amount (e.g. 120.00).' });
      return;
    }

    setPaySubmitting(true);
    try {
      const response = await fetch(`/api/admin/fees/invoices/${payingInvoice.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currency: payCurrency,
          amountCents,
          method: payMethod,
          reference: payReference.trim() || null,
          note: payNote.trim() || null,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        invoice?: StudentInvoiceRow;
        error?: string;
        code?: string;
      };
      if (!response.ok) {
        setPayError({
          code: json.code,
          message: json.error ?? 'Failed to record payment.',
        });
        return;
      }

      setPayingInvoice(null);
      setBanner({
        type: 'success',
        message: `Recorded ${formatCurrencyCents(payCurrency, amountCents)} via ${formatCodeLabel(payMethod)} on ${payingInvoice.invoiceNumber}.`,
      });
      await loadAll();
    } catch {
      setPayError({ message: 'Network error while recording payment.' });
    } finally {
      setPaySubmitting(false);
    }
  }

  const filteredGradeLevelsForTemplate = tplDivision
    ? GRADE_LEVELS.filter((lvl) => getDivisionForLevel(lvl as GradeLevel) === tplDivision)
    : GRADE_LEVELS;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Dual-Currency Fees &amp; Invoices (USD &amp; ZWG)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Configure USD and ZWG fee templates, bulk-generate term invoices, and record EcoCash,
            ZIPIT, Bank Transfer, Cash, and Bursary receipts separately.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={terms.length === 0}
            onClick={() => {
              setTplError(null);
              setTplOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Layers className="h-4 w-4 text-slate-500" />
            New Fee Template
          </button>
          <button
            type="button"
            disabled={terms.length === 0 || students.length === 0}
            onClick={() => {
              setInvError(null);
              setInvOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            New Single Invoice
          </button>
        </div>
      </div>

      {/* Banner */}
      {banner ? (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            banner.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'error' ? (
              <AlertTriangle className="h-4 w-4 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
            <span className="font-medium">{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss message"
            className="rounded-md p-1 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {/* Strictly Separated USD & ZWG Summary Cards */}
      <div
        className={`grid gap-4 ${
          filterCurrency === 'ALL' ? 'md:grid-cols-2' : 'md:grid-cols-1'
        }`}
      >
        {[
          {
            title: 'USD Fee Ledger',
            badge: 'USD Only',
            badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
            summary: usdSummary,
            currency: 'USD' as Currency,
          },
          {
            title: 'ZWG Fee Ledger',
            badge: 'ZWG Only',
            badgeClass: 'bg-sky-50 text-sky-700 ring-sky-200',
            summary: zwgSummary,
            currency: 'ZWG' as Currency,
          },
        ]
          .filter(({ currency }) => filterCurrency === 'ALL' || filterCurrency === currency)
          .map(({ title, badge, badgeClass, summary, currency }) => (
          <section
            key={currency}
            className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Banknote className="h-4 w-4 text-slate-600" />
                <h2 className="text-base font-semibold text-slate-900">{title}</h2>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${badgeClass}`}
              >
                {badge}
              </span>
            </div>

            {summary ? (
              <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                <div>
                  <p className="text-[11px] font-medium text-slate-500 uppercase">Collected</p>
                  <p className="mt-0.5 text-base font-bold text-emerald-700">
                    {formatCurrencyCents(currency, summary.collectedCents)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {summary.collectionRatePct.toFixed(1)}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500 uppercase">Billed</p>
                  <p className="mt-0.5 text-base font-bold text-slate-900">
                    {formatCurrencyCents(currency, summary.billedCents)}
                  </p>
                  <p className="text-[11px] text-slate-500">{summary.invoiceCount} invoices</p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500 uppercase">Outstanding</p>
                  <p className="mt-0.5 text-base font-bold text-amber-700">
                    {formatCurrencyCents(currency, summary.outstandingCents)}
                  </p>
                  <p className="text-[11px] text-rose-700">{summary.overdueCount} overdue</p>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">No {currency} ledger data.</p>
            )}
          </section>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <select
          value={filterTermId}
          onChange={(e) => setFilterTermId(e.target.value)}
          aria-label="Filter fees by term"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Terms</option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} {t.isActive ? '(Active)' : ''}
            </option>
          ))}
        </select>

        <select
          value={filterCurrency}
          onChange={(e) => setFilterCurrency(e.target.value as 'ALL' | Currency)}
          aria-label="Filter fees by currency"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="ALL">All Currencies (USD &amp; ZWG)</option>
          <option value="USD">USD Only</option>
          <option value="ZWG">ZWG Only</option>
        </select>

        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as 'ALL' | InvoiceStatus)}
          aria-label="Filter invoices by status"
          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          {INVOICE_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      {/* Fee Templates Section */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">Fee Templates</h2>
          </div>
          <span className="text-xs text-slate-500">{templates.length} template(s)</span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : templates.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No fee templates match the selected filters.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Fee templates table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Template</th>
                  <th className="px-5 py-3">Term</th>
                  <th className="px-5 py-3">Target Scope</th>
                  <th className="px-5 py-3 text-right">Amount</th>
                  <th className="px-5 py-3">Due Date</th>
                  <th className="px-5 py-3 text-right">Issued</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {templates.map((tpl) => (
                  <tr key={tpl.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{tpl.title}</p>
                      <p className="text-xs text-slate-500">
                        {formatCodeLabel(tpl.feeCategory)} · {tpl.currency}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-700">{tpl.term.name}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {tpl.gradeLevel
                        ? formatGradeLevelLabel(tpl.gradeLevel)
                        : tpl.division ?? 'All Levels'}{' '}
                      · {tpl.scholarType === 'ALL' ? 'Day & Boarding' : `${tpl.scholarType} Only`}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs font-bold text-slate-900">
                      {formatCurrencyCents(tpl.currency, tpl.amountCents)}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">
                      {formatShortDate(tpl.dueDate)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-slate-700">
                      {tpl._count.invoices}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        disabled={generatingTemplateId === tpl.id}
                        onClick={() => void handleBulkGenerate(tpl)}
                        className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        {generatingTemplateId === tpl.id ? 'Generating...' : 'Generate Invoices'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* All-Terms Invoice Ledger */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-semibold text-slate-900">Scholar Invoice Ledger</h2>
          </div>
          <span className="text-xs text-slate-500">{invoices.length} invoice(s)</span>
        </div>

        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No invoices match the current filters.
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Scholar invoice ledger table" className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                <tr>
                  <th className="px-5 py-3">Invoice</th>
                  <th className="px-5 py-3">Scholar</th>
                  <th className="px-5 py-3">Term</th>
                  <th className="px-5 py-3 text-right">Billed</th>
                  <th className="px-5 py-3 text-right">Paid</th>
                  <th className="px-5 py-3 text-right">Balance</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-bold text-slate-900">
                        {inv.invoiceNumber}
                      </p>
                      <p className="text-xs text-slate-600">{inv.title}</p>
                      <p className="text-[11px] text-slate-500">
                        Due {formatShortDate(inv.dueDate)} · {inv.currency}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="text-xs font-semibold text-slate-900">{inv.student.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {inv.student.studentProfile?.studentNumber ?? inv.student.email}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{inv.term.name}</td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-slate-900">
                      {formatCurrencyCents(inv.currency, inv.amountCents)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs font-semibold text-emerald-700">
                      {formatCurrencyCents(inv.currency, inv.paidCents)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono text-xs font-bold text-slate-900">
                      {formatCurrencyCents(inv.currency, inv.remainingCents)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${STATUS_BADGE[inv.status]}`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {inv.remainingCents > 0 ? (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(inv)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          <CreditCard className="h-3.5 w-3.5" />
                          Record Payment
                        </button>
                      ) : (
                        <span className="text-xs font-medium text-emerald-700">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* New Fee Template Modal */}
      {tplOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Create Fee Template</h2>
              <button
                type="button"
                onClick={() => setTplOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTemplate} className="mt-4 space-y-4">
              {tplError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {tplError}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Term</label>
                  <select
                    required
                    value={tplTermId}
                    onChange={(e) => setTplTermId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} {t.isActive ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Category</label>
                  <select
                    value={tplCategory}
                    onChange={(e) => setTplCategory(e.target.value as FeeCategory)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {FEE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {formatCodeLabel(cat)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Template Title
                </label>
                <input
                  type="text"
                  required
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  placeholder="Term 3 Secondary Tuition Fee"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Currency</label>
                  <select
                    value={tplCurrency}
                    onChange={(e) => setTplCurrency(e.target.value as Currency)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="ZWG">ZWG</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Amount ({tplCurrency})
                  </label>
                  <input
                    type="text"
                    required
                    value={tplAmount}
                    onChange={(e) => setTplAmount(e.target.value)}
                    placeholder="450.00"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Due Date</label>
                  <input
                    type="date"
                    required
                    value={tplDueDate}
                    onChange={(e) => setTplDueDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Division</label>
                  <select
                    value={tplDivision}
                    onChange={(e) => {
                      const nextDiv = e.target.value as '' | 'PRIMARY' | 'SECONDARY';
                      setTplDivision(nextDiv);
                      setTplGradeLevel('');
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">All Divisions</option>
                    <option value="PRIMARY">Primary</option>
                    <option value="SECONDARY">Secondary</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Level</label>
                  <select
                    value={tplGradeLevel}
                    onChange={(e) => setTplGradeLevel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">All Levels</option>
                    {filteredGradeLevelsForTemplate.map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {formatGradeLevelLabel(lvl)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Scholar Type
                  </label>
                  <select
                    value={tplScholarType}
                    onChange={(e) => setTplScholarType(e.target.value as FeeScholarType)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {FEE_SCHOLAR_TYPES.map((st) => (
                      <option key={st} value={st}>
                        {st === 'ALL' ? 'Day & Boarding' : st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTplOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={tplSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {tplSubmitting ? 'Creating...' : 'Create Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* New Single Ad-hoc Invoice Modal */}
      {invOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Issue Single Scholar Invoice</h2>
              <button
                type="button"
                onClick={() => setInvOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAdhocInvoice} className="mt-4 space-y-4">
              {invError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {invError.code ? `[${invError.code}] ` : ''}
                  {invError.message}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Scholar</label>
                  <select
                    required
                    value={invStudentId}
                    onChange={(e) => setInvStudentId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.studentProfile?.studentNumber ?? s.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Term</label>
                  <select
                    required
                    value={invTermId}
                    onChange={(e) => setInvTermId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Invoice Title
                </label>
                <input
                  type="text"
                  required
                  value={invTitle}
                  onChange={(e) => setInvTitle(e.target.value)}
                  placeholder="ZIMSEC O-Level Exam Registration Fee"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Category</label>
                  <select
                    value={invCategory}
                    onChange={(e) => setInvCategory(e.target.value as FeeCategory)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {FEE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {formatCodeLabel(cat)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Due Date</label>
                  <input
                    type="date"
                    required
                    value={invDueDate}
                    onChange={(e) => setInvDueDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Currency</label>
                  <select
                    value={invCurrency}
                    onChange={(e) => setInvCurrency(e.target.value as Currency)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="ZWG">ZWG</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Amount ({invCurrency})
                  </label>
                  <input
                    type="text"
                    required
                    value={invAmount}
                    onChange={(e) => setInvAmount(e.target.value)}
                    placeholder="85.00"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInvOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={invSubmitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {invSubmitting ? 'Issuing...' : 'Issue Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Record Payment Modal */}
      {payingInvoice ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Record Fee Payment</h2>
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              {payingInvoice.invoiceNumber} · {payingInvoice.student.name} · Remaining Balance:{' '}
              <span className="font-semibold text-slate-900">
                {formatCurrencyCents(payingInvoice.currency, payingInvoice.remainingCents)}
              </span>
            </p>

            <form onSubmit={handleRecordPayment} className="mt-4 space-y-4">
              {payError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {payError.code ? `[${payError.code}] ` : ''}
                  {payError.message}
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Currency</label>
                  <select
                    value={payCurrency}
                    onChange={(e) => setPayCurrency(e.target.value as Currency)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="ZWG">ZWG</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Amount ({payCurrency})
                  </label>
                  <input
                    type="text"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Payment Method
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m === 'ECOCASH'
                          ? 'EcoCash'
                          : m === 'ZIPIT'
                            ? 'ZIPIT'
                            : formatCodeLabel(m)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Receipt / Ref #
                  </label>
                  <input
                    type="text"
                    value={payReference}
                    onChange={(e) => setPayReference(e.target.value)}
                    placeholder="ECO-981234"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Paid by guardian at bursar office"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingInvoice(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paySubmitting}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {paySubmitting ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
