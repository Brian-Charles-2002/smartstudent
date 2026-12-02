import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/admin/helpers';
import {
  ANNOUNCEMENT_INCLUDE,
  type AnnouncementAudience,
  formatAnnouncement,
  resolveAnnouncementTargeting,
  updateAnnouncementSchema,
} from '@/lib/announcements';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ announcementId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { announcementId } = await context.params;
    const rawBody = await parseJsonBody(req);
    const parsed = updateAnnouncementSchema.parse(rawBody);

    const existing = await prisma.announcement.findUnique({
      where: { id: announcementId },
      select: {
        id: true,
        audience: true,
        targetDivision: true,
        targetClassId: true,
      },
    });

    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Announcement not found');
    }

    const nextAudience = (parsed.audience ?? existing.audience) as AnnouncementAudience;
    const nextDivisionInput =
      parsed.targetDivision !== undefined ? parsed.targetDivision : existing.targetDivision;
    const nextClassIdInput =
      parsed.targetClassId !== undefined ? parsed.targetClassId : existing.targetClassId;

    const targeting = await resolveAnnouncementTargeting({
      audience: nextAudience,
      targetDivision: nextDivisionInput,
      targetClassId: nextClassIdInput,
    });

    const updated = await prisma.announcement.update({
      where: { id: announcementId },
      data: {
        ...(parsed.title !== undefined ? { title: parsed.title } : {}),
        ...(parsed.body !== undefined ? { body: parsed.body } : {}),
        ...(parsed.audience !== undefined ? { audience: parsed.audience } : {}),
        targetDivision: targeting.targetDivision,
        targetClassId: targeting.targetClassId,
        ...(parsed.priority !== undefined ? { priority: parsed.priority } : {}),
        ...(parsed.isPinned !== undefined ? { isPinned: parsed.isPinned } : {}),
        ...(parsed.expiresAt !== undefined ? { expiresAt: parsed.expiresAt } : {}),
      },
      include: ANNOUNCEMENT_INCLUDE,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ANNOUNCEMENT_UPDATED',
      entityType: 'Announcement',
      entityId: updated.id,
      metadata: {
        title: updated.title,
        audience: updated.audience,
        targetDivision: updated.targetDivision,
        targetClassId: updated.targetClassId,
        priority: updated.priority,
        isPinned: updated.isPinned,
        expiresAt: updated.expiresAt ? updated.expiresAt.toISOString() : null,
      },
    });

    return NextResponse.json({ announcement: formatAnnouncement(updated, new Date()) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ announcementId: string }> }
): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const { announcementId } = await context.params;

    const existing = await prisma.announcement.findUnique({
      where: { id: announcementId },
      select: {
        id: true,
        title: true,
        audience: true,
        targetDivision: true,
        targetClassId: true,
        priority: true,
      },
    });

    if (!existing) {
      throw new DomainError(404, 'NOT_FOUND', 'Announcement not found');
    }

    await prisma.announcement.delete({
      where: { id: announcementId },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ANNOUNCEMENT_DELETED',
      entityType: 'Announcement',
      entityId: announcementId,
      metadata: {
        title: existing.title,
        audience: existing.audience,
        targetDivision: existing.targetDivision,
        targetClassId: existing.targetClassId,
        priority: existing.priority,
      },
    });

    return NextResponse.json({ deleted: true, announcementId });
  } catch (err) {
    return handleApiError(err);
  }
}
