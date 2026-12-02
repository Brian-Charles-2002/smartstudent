import { NextResponse } from 'next/server';
import { z } from 'zod';
import { strictDateSchema } from '@/lib/admin/dateSchema';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createTermSchema = z.object({
  name: z.string().trim().min(1, 'Term name is required').max(100),
  academicYear: z.number().int().min(2000).max(2100).optional(),
  termNumber: z.number().int().min(1).max(3).optional(),
  startDate: strictDateSchema('startDate'),
  endDate: strictDateSchema('endDate'),
  isActive: z.boolean().optional().default(false),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const terms = await prisma.term.findMany({
      orderBy: [{ isActive: 'desc' }, { startDate: 'desc' }],
      include: {
        _count: {
          select: { courses: true },
        },
      },
    });

    return NextResponse.json({ terms });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createTermSchema.parse(rawBody);

    if (parsed.endDate.getTime() <= parsed.startDate.getTime()) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'endDate must be after startDate');
    }

    const academicYear = parsed.academicYear ?? parsed.startDate.getUTCFullYear();
    if (academicYear < 2000 || academicYear > 2100) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'academicYear must be between 2000 and 2100'
      );
    }

    const term = await prisma.$transaction(async (tx) => {
      let resolvedTermNumber = parsed.termNumber;
      if (resolvedTermNumber === undefined) {
        const existingInYear = await tx.term.findMany({
          where: { academicYear },
          select: { termNumber: true },
        });
        const usedNumbers = new Set(existingInYear.map((t) => t.termNumber));
        resolvedTermNumber = [1, 2, 3].find((n) => !usedNumbers.has(n)) ?? 1;
      }

      const duplicate = await tx.term.findUnique({
        where: {
          academicYear_termNumber: {
            academicYear,
            termNumber: resolvedTermNumber,
          },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new DomainError(
          409,
          'DUPLICATE_TERM',
          `A term for academic year ${academicYear} Term ${resolvedTermNumber} already exists`
        );
      }

      if (parsed.isActive) {
        await tx.term.updateMany({
          where: { isActive: true },
          data: { isActive: false },
        });
      }

      return tx.term.create({
        data: {
          name: parsed.name,
          academicYear,
          termNumber: resolvedTermNumber,
          startDate: parsed.startDate,
          endDate: parsed.endDate,
          isActive: parsed.isActive,
        },
      });
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'TERM_CREATED',
      entityType: 'Term',
      entityId: term.id,
      metadata: {
        name: term.name,
        academicYear: term.academicYear,
        termNumber: term.termNumber,
        isActive: term.isActive,
      },
    });

    return NextResponse.json({ term }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
