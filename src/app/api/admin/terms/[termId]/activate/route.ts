import { NextResponse } from 'next/server';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function POST(
  req: Request,
  context: { params: Promise<{ termId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { termId } = await context.params;

    const existing = await prisma.term.findUnique({
      where: { id: termId },
      select: { id: true, name: true },
    });
    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Term not found');
    }

    const term = await prisma.$transaction(async (tx) => {
      await tx.term.updateMany({
        where: { id: { not: termId }, isActive: true },
        data: { isActive: false },
      });
      return tx.term.update({
        where: { id: termId },
        data: { isActive: true },
      });
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'TERM_ACTIVATED',
      entityType: 'Term',
      entityId: term.id,
      metadata: { name: term.name },
    });

    return NextResponse.json({ term });
  } catch (err) {
    return handleApiError(err);
  }
}
