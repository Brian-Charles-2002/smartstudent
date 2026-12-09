import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  allocateInvoiceNumbers,
  assertActiveStudentForInvoice,
  bulkGenerateInvoicesSchema,
  computeInvoiceStatus,
  createAdhocInvoiceSchema,
  CURRENCIES,
  doesStudentMatchFeeTemplate,
  formatStudentInvoice,
  generateUniqueInvoiceNumber,
  INVOICE_STATUSES,
  STUDENT_INVOICE_INCLUDE,
  summarizeInvoicesByCurrency,
} from '@/lib/admin/fees';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const currencyQuerySchema = z.enum(CURRENCIES).optional();
const statusQuerySchema = z.enum(INVOICE_STATUSES).optional();
const invoicePaginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const termId = url.searchParams.get('termId')?.trim() || undefined;
    const studentId = url.searchParams.get('studentId')?.trim() || undefined;
    const rawCurrency = url.searchParams.get('currency')?.trim() || undefined;
    const rawStatus = url.searchParams.get('status')?.trim() || undefined;

    const currency = currencyQuerySchema.parse(rawCurrency);
    const statusFilter = statusQuerySchema.parse(rawStatus);
    const pagination = invoicePaginationSchema.parse({
      limit: url.searchParams.get('limit') ?? undefined,
      offset: url.searchParams.get('offset') ?? undefined,
    });
    const now = new Date();

    const records = await prisma.studentInvoice.findMany({
      where: {
        ...(termId ? { termId } : {}),
        ...(studentId ? { studentId } : {}),
      },
      include: STUDENT_INVOICE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { invoiceNumber: 'desc' }],
    });

    const formatted = records.map((inv) => formatStudentInvoice(inv, now));
    const summary = summarizeInvoicesByCurrency(formatted, now);
    const filtered = formatted.filter(
      (inv) =>
        (!currency || inv.currency === currency) &&
        (!statusFilter || inv.status === statusFilter)
    );
    const total = filtered.length;
    const paged =
      pagination.limit !== undefined
        ? filtered.slice(pagination.offset, pagination.offset + pagination.limit)
        : filtered;

    return NextResponse.json({
      invoices: paged,
      total,
      summary,
      ...(pagination.limit !== undefined
        ? { limit: pagination.limit, offset: pagination.offset }
        : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const now = new Date();

    const isBulkMode =
      typeof rawBody === 'object' &&
      rawBody !== null &&
      'feeTemplateId' in rawBody &&
      (rawBody as Record<string, unknown>).feeTemplateId !== undefined;

    if (isBulkMode) {
      const parsed = bulkGenerateInvoicesSchema.parse(rawBody);

      const template = await prisma.feeTemplate.findUnique({
        where: { id: parsed.feeTemplateId },
        include: {
          term: {
            select: {
              id: true,
              name: true,
              academicYear: true,
              termNumber: true,
              isActive: true,
            },
          },
        },
      });
      if (!template) {
        throw new DomainError(404, 'NOT_FOUND', 'FeeTemplate was not found');
      }

      const candidateStudents = await prisma.user.findMany({
        where: { role: 'STUDENT', isActive: true },
        select: {
          id: true,
          role: true,
          isActive: true,
          name: true,
          studentProfile: {
            select: {
              gradeLevel: true,
              scholarType: true,
              academicStatus: true,
            },
          },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });

      const eligibleStudents = candidateStudents.filter((student) =>
        doesStudentMatchFeeTemplate(student, template)
      );

      const { createdRecords, skippedCount } = await prisma.$transaction(
        async (tx) => {
          const existingInvoices = await tx.studentInvoice.findMany({
            where: { feeTemplateId: template.id },
            select: { studentId: true },
          });
          const existingStudentIds = new Set(existingInvoices.map((inv) => inv.studentId));

          const studentsToInvoice = eligibleStudents.filter(
            (student) => !existingStudentIds.has(student.id)
          );
          const skipped = eligibleStudents.length - studentsToInvoice.length;

          const invoiceNumbers = await allocateInvoiceNumbers(
            tx,
            template.term.academicYear,
            studentsToInvoice.length
          );
          const initialStatus = computeInvoiceStatus(
            template.amountCents,
            0,
            template.dueDate,
            now
          );

          const created = [];
          for (let i = 0; i < studentsToInvoice.length; i += 1) {
            const student = studentsToInvoice[i];
            const inv = await tx.studentInvoice.create({
              data: {
                invoiceNumber: invoiceNumbers[i],
                studentId: student.id,
                termId: template.termId,
                feeTemplateId: template.id,
                title: template.title,
                feeCategory: template.feeCategory,
                currency: template.currency,
                amountCents: template.amountCents,
                dueDate: template.dueDate,
                status: initialStatus,
              },
              include: STUDENT_INVOICE_INCLUDE,
            });
            created.push(inv);
          }
          return { createdRecords: created, skippedCount: skipped };
        },
        { timeout: 30000 }
      );

      await writeAuditLog({
        actorId: admin.id,
        action: 'INVOICES_GENERATED',
        entityType: 'FeeTemplate',
        entityId: template.id,
        metadata: {
          feeTemplateId: template.id,
          termId: template.termId,
          currency: template.currency,
          amountCents: template.amountCents,
          createdCount: createdRecords.length,
          skippedCount,
          invoiceIds: createdRecords.map((inv) => inv.id),
        },
      });

      return NextResponse.json(
        {
          createdCount: createdRecords.length,
          skippedCount,
          invoices: createdRecords.map((inv) => formatStudentInvoice(inv, now)),
        },
        { status: 201 }
      );
    }

    const parsed = createAdhocInvoiceSchema.parse(rawBody);
    await assertActiveStudentForInvoice(prisma, parsed.studentId);

    const term = await prisma.term.findUnique({
      where: { id: parsed.termId },
      select: { id: true, academicYear: true },
    });
    if (!term) {
      throw new DomainError(404, 'NOT_FOUND', 'Target term was not found');
    }

    const created = await prisma.$transaction(async (tx) => {
      const invoiceNumber = await generateUniqueInvoiceNumber(tx, term.academicYear);
      const initialStatus = computeInvoiceStatus(
        parsed.amountCents,
        0,
        parsed.dueDate,
        now
      );
      return tx.studentInvoice.create({
        data: {
          invoiceNumber,
          studentId: parsed.studentId,
          termId: parsed.termId,
          feeTemplateId: null,
          title: parsed.title,
          feeCategory: parsed.feeCategory,
          currency: parsed.currency,
          amountCents: parsed.amountCents,
          dueDate: parsed.dueDate,
          status: initialStatus,
        },
        include: STUDENT_INVOICE_INCLUDE,
      });
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'INVOICE_CREATED',
      entityType: 'StudentInvoice',
      entityId: created.id,
      metadata: {
        invoiceNumber: created.invoiceNumber,
        studentId: created.studentId,
        termId: created.termId,
        feeCategory: created.feeCategory,
        currency: created.currency,
        amountCents: created.amountCents,
      },
    });

    return NextResponse.json(
      { invoice: formatStudentInvoice(created, now) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
