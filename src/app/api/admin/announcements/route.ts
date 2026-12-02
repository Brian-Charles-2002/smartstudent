import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/admin/helpers';
import {
  ANNOUNCEMENT_INCLUDE,
  createAnnouncementSchema,
  formatAnnouncement,
  resolveAnnouncementTargeting,
} from '@/lib/announcements';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const now = new Date();
    const records = await prisma.announcement.findMany({
      include: ANNOUNCEMENT_INCLUDE,
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    });

    const announcements = records.map((record) => formatAnnouncement(record, now));
    return NextResponse.json({ announcements });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createAnnouncementSchema.parse(rawBody);

    const targeting = await resolveAnnouncementTargeting({
      audience: parsed.audience,
      targetDivision: parsed.targetDivision,
      targetClassId: parsed.targetClassId,
    });

    const created = await prisma.announcement.create({
      data: {
        title: parsed.title,
        body: parsed.body,
        audience: parsed.audience,
        targetDivision: targeting.targetDivision,
        targetClassId: targeting.targetClassId,
        priority: parsed.priority,
        isPinned: parsed.isPinned,
        expiresAt: parsed.expiresAt ?? null,
        publishedById: admin.id,
      },
      include: ANNOUNCEMENT_INCLUDE,
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'ANNOUNCEMENT_CREATED',
      entityType: 'Announcement',
      entityId: created.id,
      metadata: {
        title: created.title,
        audience: created.audience,
        targetDivision: created.targetDivision,
        targetClassId: created.targetClassId,
        priority: created.priority,
        isPinned: created.isPinned,
        expiresAt: created.expiresAt ? created.expiresAt.toISOString() : null,
      },
    });

    return NextResponse.json(
      { announcement: formatAnnouncement(created, new Date()) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
