import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createFeeTemplateSchema,
  CURRENCIES,
  FEE_TEMPLATE_INCLUDE,
} from '@/lib/admin/fees';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const currencyQuerySchema = z.enum(CURRENCIES).optional();

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const termId = url.searchParams.get('termId')?.trim() || undefined;
    const rawCurrency = url.searchParams.get('currency')?.trim() || undefined;
    const currency = currencyQuerySchema.parse(rawCurrency);

    const templates = await prisma.feeTemplate.findMany({
      where: {
        ...(termId ? { termId } : {}),
        ...(currency ? { currency } : {}),
      },
      include: FEE_TEMPLATE_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { title: 'asc' }],
    });

    return NextResponse.json({ templates });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createFeeTemplateSchema.parse(rawBody);

    const term = await prisma.term.findUnique({
      where: { id: parsed.termId },
      select: { id: true, name: true },
    });
    if (!term) {
      throw new DomainError(404, 'NOT_FOUND', 'Target term was not found');
    }

    const existing = await prisma.feeTemplate.findUnique({
      where: {
        termId_title_currency: {
          termId: parsed.termId,
          title: parsed.title,
          currency: parsed.currency,
        },
      },
      select: { id: true },
    });
    if (existing) {
      throw new DomainError(
        409,
        'FEE_TEMPLATE_EXISTS',
        `A ${parsed.currency} fee template titled "${parsed.title}" already exists for this term`
      );
    }

    const template = await prisma.feeTemplate.create({
      data: {
        termId: parsed.termId,
        title: parsed.title,
        feeCategory: parsed.feeCategory,
        currency: parsed.currency,
        amountCents: parsed.amountCents,
        dueDate: parsed.dueDate,
        division: parsed.division ?? null,
        gradeLevel: parsed.gradeLevel ?? null,
        scholarType: parsed.scholarType,
      },
      include: FEE_TEMPLATE_INCLUDE,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'FEE_TEMPLATE_CREATED',
      entityType: 'FeeTemplate',
      entityId: template.id,
      metadata: {
        termId: template.termId,
        title: template.title,
        feeCategory: template.feeCategory,
        currency: template.currency,
        amountCents: template.amountCents,
        division: template.division,
        gradeLevel: template.gradeLevel,
        scholarType: template.scholarType,
      },
    });

    return NextResponse.json({ template }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
