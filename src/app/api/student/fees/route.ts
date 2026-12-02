import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  CURRENCIES,
  formatStudentInvoice,
  INVOICE_STATUSES,
  STUDENT_INVOICE_INCLUDE,
  summarizeInvoicesByCurrency,
} from '@/lib/admin/fees';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const currencyQuerySchema = z.enum(CURRENCIES).optional();
const statusQuerySchema = z.enum(INVOICE_STATUSES).optional();

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const url = new URL(req.url);
    const termId = url.searchParams.get('termId')?.trim() || undefined;
    const rawCurrency = url.searchParams.get('currency')?.trim() || undefined;
    const rawStatus = url.searchParams.get('status')?.trim() || undefined;

    const currency = currencyQuerySchema.parse(rawCurrency);
    const statusFilter = statusQuerySchema.parse(rawStatus);
    const now = new Date();

    const records = await prisma.studentInvoice.findMany({
      where: {
        studentId: student.id,
        ...(termId ? { termId } : {}),
      },
      include: STUDENT_INVOICE_INCLUDE,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    });

    const formatted = records.map((inv) => formatStudentInvoice(inv, now));

    // Strict USD & ZWG separation across the student's ledger before status/currency filtering
    const summary = summarizeInvoicesByCurrency(formatted, now);
    const filtered = formatted.filter(
      (inv) =>
        (!currency || inv.currency === currency) &&
        (!statusFilter || inv.status === statusFilter)
    );

    return NextResponse.json({
      invoices: filtered,
      summary,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
