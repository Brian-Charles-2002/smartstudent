import { NextResponse } from 'next/server';
import { buildTermReportCard } from '@/lib/admin/transcripts';
import { handleApiError, requireRole } from '@/lib/auth/guards';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const url = new URL(req.url);
    const termId = url.searchParams.get('termId') ?? undefined;

    const reportCard = await buildTermReportCard(student.id, termId);
    return NextResponse.json({ reportCard });
  } catch (err) {
    return handleApiError(err);
  }
}
