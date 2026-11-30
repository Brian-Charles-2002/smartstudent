import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createTermSchema = z.object({
  name: z.string().trim().min(1, 'Term name is required').max(100),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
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

    const term = parsed.isActive
      ? await prisma.$transaction(async (tx) => {
          await tx.term.updateMany({
            where: { isActive: true },
            data: { isActive: false },
          });
          return tx.term.create({
            data: {
              name: parsed.name,
              startDate: parsed.startDate,
              endDate: parsed.endDate,
              isActive: true,
            },
          });
        })
      : await prisma.term.create({
          data: {
            name: parsed.name,
            startDate: parsed.startDate,
            endDate: parsed.endDate,
            isActive: false,
          },
        });

    await writeAuditLog({
      actorId: admin.id,
      action: 'TERM_CREATED',
      entityType: 'Term',
      entityId: term.id,
      metadata: {
        name: term.name,
        isActive: term.isActive,
      },
    });

    return NextResponse.json({ term }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
