import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { strictDateSchema } from '@/lib/admin/dateSchema';
import {
  getDivisionForLevel,
  GRADE_LEVELS,
  type GradeLevel,
} from '@/lib/analytics/zimsecGrading';
import { DomainError } from '@/lib/auth/guards';

export type FeesDbClient = PrismaClient | Prisma.TransactionClient;

export const CURRENCIES = ['USD', 'ZWG'] as const;
export type Currency = (typeof CURRENCIES)[number];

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
export type FeeCategory = (typeof FEE_CATEGORIES)[number];

export const PAYMENT_METHODS = [
  'CASH',
  'ECOCASH',
  'BANK_TRANSFER',
  'ZIPIT',
  'CARD',
  'BURSARY',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const INVOICE_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const FEE_SCHOLAR_TYPES = ['ALL', 'DAY', 'BOARDING'] as const;
export type FeeScholarType = (typeof FEE_SCHOLAR_TYPES)[number];

export const DIVISIONS = ['PRIMARY', 'SECONDARY'] as const;
export type FeeDivision = (typeof DIVISIONS)[number];

export interface CurrencyCollectionSummary {
  currency: Currency;
  invoiceCount: number;
  billedCents: number;
  collectedCents: number;
  outstandingCents: number;
  overdueCents: number;
  paidCount: number;
  partialCount: number;
  unpaidCount: number;
  overdueCount: number;
  collectionRatePct: number;
}

export const createFeeTemplateSchema = z
  .object({
    termId: z.string().trim().min(1, 'termId is required'),
    title: z.string().trim().min(1, 'title is required').max(120),
    feeCategory: z.enum(FEE_CATEGORIES),
    currency: z.enum(CURRENCIES),
    amountCents: z.number().int().positive('amountCents must be greater than 0'),
    dueDate: strictDateSchema('dueDate'),
    division: z.enum(DIVISIONS).nullable().optional().default(null),
    gradeLevel: z.enum(GRADE_LEVELS).nullable().optional().default(null),
    scholarType: z.enum(FEE_SCHOLAR_TYPES).optional().default('ALL'),
  })
  .superRefine((data, ctx) => {
    if (data.division && data.gradeLevel) {
      const expected = getDivisionForLevel(data.gradeLevel);
      if (expected !== data.division) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['gradeLevel'],
          message: `gradeLevel ${data.gradeLevel} belongs to ${expected}, not ${data.division}`,
        });
      }
    }
  });

export const bulkGenerateInvoicesSchema = z.object({
  feeTemplateId: z.string().trim().min(1, 'feeTemplateId is required'),
});

export const createAdhocInvoiceSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required'),
  termId: z.string().trim().min(1, 'termId is required'),
  title: z.string().trim().min(1, 'title is required').max(160),
  feeCategory: z.enum(FEE_CATEGORIES),
  currency: z.enum(CURRENCIES),
  amountCents: z.number().int().positive('amountCents must be greater than 0'),
  dueDate: strictDateSchema('dueDate'),
});

export const recordPaymentSchema = z.object({
  currency: z.enum(CURRENCIES),
  amountCents: z.number().int().positive('amountCents must be greater than 0'),
  method: z.enum(PAYMENT_METHODS),
  reference: z
    .string()
    .trim()
    .max(120)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  note: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  paidAt: strictDateSchema('paidAt date').optional(),
});

export const FEE_TEMPLATE_INCLUDE = {
  term: {
    select: {
      id: true,
      name: true,
      academicYear: true,
      termNumber: true,
      isActive: true,
    },
  },
  _count: {
    select: {
      invoices: true,
    },
  },
} satisfies Prisma.FeeTemplateInclude;

export const STUDENT_INVOICE_INCLUDE = {
  student: {
    select: {
      id: true,
      name: true,
      email: true,
      isActive: true,
      studentProfile: {
        select: {
          studentNumber: true,
          gradeLevel: true,
          scholarType: true,
          academicStatus: true,
        },
      },
    },
  },
  term: {
    select: {
      id: true,
      name: true,
      academicYear: true,
      termNumber: true,
      isActive: true,
    },
  },
  feeTemplate: {
    select: {
      id: true,
      title: true,
      feeCategory: true,
      currency: true,
    },
  },
  payments: {
    select: {
      id: true,
      invoiceId: true,
      currency: true,
      amountCents: true,
      method: true,
      reference: true,
      paidAt: true,
      note: true,
      recordedBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: [{ paidAt: 'desc' }, { id: 'desc' }],
  },
} satisfies Prisma.StudentInvoiceInclude;

export type StudentInvoiceRecord = Prisma.StudentInvoiceGetPayload<{
  include: typeof STUDENT_INVOICE_INCLUDE;
}>;

/**
 * Computes invoice status dynamically from total amount, paid amount, and due date.
 */
export function computeInvoiceStatus(
  amountCents: number,
  paidCents: number,
  dueDate: Date,
  now: Date = new Date()
): InvoiceStatus {
  if (paidCents >= amountCents) {
    return 'PAID';
  }
  if (dueDate.getTime() < now.getTime()) {
    return 'OVERDUE';
  }
  if (paidCents > 0) {
    return 'PARTIAL';
  }
  return 'UNPAID';
}

/**
 * Formats a StudentInvoice record with dynamically computed paidCents, remainingCents, and status.
 */
export function formatStudentInvoice(
  invoice: StudentInvoiceRecord,
  now: Date = new Date()
) {
  const paidCents = invoice.payments.reduce((sum, p) => sum + p.amountCents, 0);
  const remainingCents = Math.max(0, invoice.amountCents - paidCents);
  const status = computeInvoiceStatus(
    invoice.amountCents,
    paidCents,
    invoice.dueDate,
    now
  );

  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    studentId: invoice.studentId,
    termId: invoice.termId,
    feeTemplateId: invoice.feeTemplateId,
    title: invoice.title,
    feeCategory: invoice.feeCategory,
    currency: invoice.currency as Currency,
    amountCents: invoice.amountCents,
    paidCents,
    remainingCents,
    dueDate: invoice.dueDate,
    status,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    student: invoice.student,
    term: invoice.term,
    feeTemplate: invoice.feeTemplate,
    payments: invoice.payments,
  };
}

export function createEmptyCurrencySummary(
  currency: Currency
): CurrencyCollectionSummary {
  return {
    currency,
    invoiceCount: 0,
    billedCents: 0,
    collectedCents: 0,
    outstandingCents: 0,
    overdueCents: 0,
    paidCount: 0,
    partialCount: 0,
    unpaidCount: 0,
    overdueCount: 0,
    collectionRatePct: 0,
  };
}

interface SummarizableInvoice {
  currency: string;
  amountCents: number;
  dueDate: Date;
  payments: ReadonlyArray<{ amountCents: number }>;
}

/**
 * Aggregates invoices strictly separated into USD and ZWG summaries.
 */
export function summarizeInvoicesByCurrency(
  invoices: ReadonlyArray<SummarizableInvoice>,
  now: Date = new Date()
): { usd: CurrencyCollectionSummary; zwg: CurrencyCollectionSummary } {
  const usd = createEmptyCurrencySummary('USD');
  const zwg = createEmptyCurrencySummary('ZWG');

  for (const inv of invoices) {
    const target =
      inv.currency === 'USD' ? usd : inv.currency === 'ZWG' ? zwg : null;
    if (!target) continue;

    const paidCents = inv.payments.reduce((sum, p) => sum + p.amountCents, 0);
    const remainingCents = Math.max(0, inv.amountCents - paidCents);
    const status = computeInvoiceStatus(
      inv.amountCents,
      paidCents,
      inv.dueDate,
      now
    );

    target.invoiceCount += 1;
    target.billedCents += inv.amountCents;
    target.collectedCents += paidCents;
    target.outstandingCents += remainingCents;

    if (status === 'PAID') {
      target.paidCount += 1;
    } else if (status === 'OVERDUE') {
      target.overdueCount += 1;
      target.overdueCents += remainingCents;
    } else if (status === 'PARTIAL') {
      target.partialCount += 1;
    } else {
      target.unpaidCount += 1;
    }
  }

  for (const summary of [usd, zwg]) {
    summary.collectionRatePct =
      summary.billedCents > 0
        ? Math.round((summary.collectedCents / summary.billedCents) * 1000) / 10
        : 0;
  }

  return { usd, zwg };
}

/**
 * Computes strictly separated USD and ZWG fee collection summaries for a single term.
 */
export async function computeTermFeeSummary(
  db: FeesDbClient,
  termId: string,
  now: Date = new Date()
): Promise<{ usd: CurrencyCollectionSummary; zwg: CurrencyCollectionSummary }> {
  const invoices = await db.studentInvoice.findMany({
    where: { termId },
    select: {
      currency: true,
      amountCents: true,
      dueDate: true,
      payments: {
        select: { amountCents: true },
      },
    },
  });

  return summarizeInvoicesByCurrency(invoices, now);
}

/**
 * Allocates `count` sequential unique invoice numbers `INV-<year>-<seq>` atomically
 * using the `InvoiceSequence` counter table (initialized from any existing invoices).
 */
export async function allocateInvoiceNumbers(
  db: FeesDbClient,
  year: number,
  count: number
): Promise<string[]> {
  if (count <= 0) {
    return [];
  }
  const prefix = `INV-${year}-`;

  let nextEndSeq: number | null = null;
  const existingSeq = await db.invoiceSequence.findUnique({
    where: { year },
    select: { lastSeq: true },
  });

  if (!existingSeq) {
    const existing = await db.studentInvoice.findMany({
      where: { invoiceNumber: { startsWith: prefix } },
      select: { invoiceNumber: true },
    });

    let maxSeq = 0;
    for (const row of existing) {
      const suffix = row.invoiceNumber.slice(prefix.length);
      if (/^\d+$/.test(suffix)) {
        const seq = Number.parseInt(suffix, 10);
        if (seq > maxSeq) {
          maxSeq = seq;
        }
      }
    }

    try {
      const created = await db.invoiceSequence.create({
        data: { year, lastSeq: maxSeq + count },
        select: { lastSeq: true },
      });
      nextEndSeq = created.lastSeq;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null
          ? (err as Record<string, unknown>).code
          : null;
      if (code !== 'P2002') {
        throw err;
      }
    }
  }

  if (nextEndSeq === null) {
    const updated = await db.invoiceSequence.update({
      where: { year },
      data: { lastSeq: { increment: count } },
      select: { lastSeq: true },
    });
    nextEndSeq = updated.lastSeq;
  }

  const startSeq = nextEndSeq - count + 1;
  const numbers: string[] = [];
  for (let seq = startSeq; seq <= nextEndSeq; seq += 1) {
    numbers.push(`${prefix}${String(seq).padStart(4, '0')}`);
  }
  return numbers;
}

/**
 * Generates a unique invoice number `INV-<year>-<seq>` without colliding with seeded or existing rows.
 */
export async function generateUniqueInvoiceNumber(
  db: FeesDbClient,
  year: number
): Promise<string> {
  const [number] = await allocateInvoiceNumbers(db, year, 1);
  return number;
}

function isGradeLevel(value: string): value is GradeLevel {
  return (GRADE_LEVELS as readonly string[]).includes(value);
}

/**
 * Checks whether an active student matches a FeeTemplate's targeting rules.
 * Profile-less students match only when division === null && gradeLevel === null && scholarType === 'ALL'.
 */
export function doesStudentMatchFeeTemplate(
  student: {
    role: string;
    isActive: boolean;
    studentProfile: {
      gradeLevel: string;
      scholarType: string;
      academicStatus: string;
    } | null;
  },
  template: {
    division: string | null;
    gradeLevel: string | null;
    scholarType: string;
  }
): boolean {
  if (student.role !== 'STUDENT' || !student.isActive) {
    return false;
  }

  if (!student.studentProfile) {
    return (
      template.division === null &&
      template.gradeLevel === null &&
      template.scholarType === 'ALL'
    );
  }

  const profile = student.studentProfile;
  if (profile.academicStatus !== 'ACTIVE') {
    return false;
  }

  if (template.gradeLevel && profile.gradeLevel !== template.gradeLevel) {
    return false;
  }

  if (template.division) {
    if (!isGradeLevel(profile.gradeLevel)) {
      return false;
    }
    if (getDivisionForLevel(profile.gradeLevel) !== template.division) {
      return false;
    }
  }

  if (template.scholarType !== 'ALL' && profile.scholarType !== template.scholarType) {
    return false;
  }

  return true;
}

/**
 * Validates that a student exists, has role STUDENT, is active, and has academicStatus === 'ACTIVE'.
 */
export async function assertActiveStudentForInvoice(
  db: FeesDbClient,
  studentId: string
) {
  const student = await db.user.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      studentProfile: {
        select: {
          academicStatus: true,
        },
      },
    },
  });

  if (!student) {
    throw new DomainError(404, 'NOT_FOUND', 'Student user was not found');
  }
  if (student.role !== 'STUDENT') {
    throw new DomainError(400, 'INVALID_STUDENT', 'Target user must have the STUDENT role');
  }
  if (!student.isActive) {
    throw new DomainError(409, 'STUDENT_NOT_ACTIVE', 'Student account is inactive');
  }
  if (student.studentProfile && student.studentProfile.academicStatus !== 'ACTIVE') {
    throw new DomainError(
      409,
      'STUDENT_NOT_ACTIVE',
      `Cannot invoice student with academicStatus ${student.studentProfile.academicStatus}`
    );
  }

  return student;
}
