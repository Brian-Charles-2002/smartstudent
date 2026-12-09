import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import {
  computeInvoiceStatus,
  formatStudentInvoice,
  recordPaymentSchema,
  STUDENT_INVOICE_INCLUDE,
} from '@/lib/admin/fees';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function POST(
  req: Request,
  context: { params: Promise<{ invoiceId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { invoiceId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = recordPaymentSchema.parse(rawBody);
    const now = new Date();

    const executePaymentTx = () =>
      prisma.$transaction(
        async (tx) => {
          const invoice = await tx.studentInvoice.findUnique({
            where: { id: invoiceId },
            select: {
              id: true,
              invoiceNumber: true,
              studentId: true,
              termId: true,
              currency: true,
              amountCents: true,
              dueDate: true,
              status: true,
              payments: {
                select: { amountCents: true },
              },
            },
          });

          if (!invoice) {
            throw new DomainError(404, 'NOT_FOUND', 'Student invoice was not found');
          }

          if (parsed.currency !== invoice.currency) {
            throw new DomainError(
              400,
              'CURRENCY_MISMATCH',
              `Payment currency ${parsed.currency} does not match invoice currency ${invoice.currency}`
            );
          }

          const paidBefore = invoice.payments.reduce((sum, p) => sum + p.amountCents, 0);
          const remainingCents = Math.max(0, invoice.amountCents - paidBefore);

          if (parsed.amountCents > remainingCents) {
            throw new DomainError(
              409,
              'PAYMENT_EXCEEDS_BALANCE',
              `Payment of ${parsed.amountCents} ${invoice.currency} cents exceeds remaining balance of ${remainingCents} cents`
            );
          }

          const payment = await tx.invoicePayment.create({
            data: {
              invoiceId: invoice.id,
              currency: parsed.currency,
              amountCents: parsed.amountCents,
              method: parsed.method,
              reference: parsed.reference ?? null,
              note: parsed.note ?? null,
              paidAt: parsed.paidAt ?? now,
              recordedById: admin.id,
            },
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
          });

          const newPaidCents = paidBefore + parsed.amountCents;
          const newStatus = computeInvoiceStatus(
            invoice.amountCents,
            newPaidCents,
            invoice.dueDate,
            now
          );

          const updatedInvoice = await tx.studentInvoice.update({
            where: { id: invoice.id },
            data: { status: newStatus },
            include: STUDENT_INVOICE_INCLUDE,
          });

          return {
            payment,
            updatedInvoice,
            previousStatus: invoice.status,
            newStatus,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );

    let result;
    try {
      result = await executePaymentTx();
    } catch (err) {
      const prismaCode =
        typeof err === 'object' && err !== null
          ? (err as Record<string, unknown>).code
          : null;
      if (prismaCode === 'P2034') {
        result = await executePaymentTx();
      } else {
        throw err;
      }
    }

    await writeAuditLog({
      actorId: admin.id,
      action: 'INVOICE_PAYMENT_RECORDED',
      entityType: 'InvoicePayment',
      entityId: result.payment.id,
      metadata: {
        invoiceId: result.updatedInvoice.id,
        invoiceNumber: result.updatedInvoice.invoiceNumber,
        studentId: result.updatedInvoice.studentId,
        currency: result.payment.currency,
        amountCents: result.payment.amountCents,
        method: result.payment.method,
        reference: result.payment.reference,
        previousStatus: result.previousStatus,
        newStatus: result.newStatus,
      },
    });

    return NextResponse.json(
      {
        payment: result.payment,
        invoice: formatStudentInvoice(result.updatedInvoice, now),
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
