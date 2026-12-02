import { NextResponse } from 'next/server';
import { buildTermReportCard } from '@/lib/admin/transcripts';
import { handleApiError, requireRole } from '@/lib/auth/guards';

export async function GET(
  req: Request,
  context: { params: Promise<{ studentId: string }> }
): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);
    const { studentId } = await context.params;
    const url = new URL(req.url);
    const termId = url.searchParams.get('termId') ?? undefined;

    const reportCard = await buildTermReportCard(studentId, termId);
    return NextResponse.json({ reportCard });
  } catch (err) {
    return handleApiError(err);
  }
}
