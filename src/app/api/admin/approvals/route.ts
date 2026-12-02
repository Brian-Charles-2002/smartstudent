import { NextResponse } from 'next/server';
import { z } from 'zod';
import { APPROVAL_REQUEST_INCLUDE } from '@/lib/approvals';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const statusFilterSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional();
const typeFilterSchema = z
  .enum(['STREAM_TRANSFER', 'SUBJECT_CHANGE', 'TEACHER_LEAVE'])
  .optional();

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const rawStatus = url.searchParams.get('status')?.trim() || undefined;
    const rawType = url.searchParams.get('type')?.trim() || undefined;

    const status = statusFilterSchema.parse(rawStatus);
    const type = typeFilterSchema.parse(rawType);

    const requests = await prisma.approvalRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(type ? { type } : {}),
      },
      include: APPROVAL_REQUEST_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    return NextResponse.json({ requests });
  } catch (err) {
    return handleApiError(err);
  }
}
