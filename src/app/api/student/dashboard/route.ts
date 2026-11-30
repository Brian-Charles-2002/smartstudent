import { NextResponse } from 'next/server';
import { computeStudentProgressSnapshot } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const snapshot = await computeStudentProgressSnapshot(student.id);

    return NextResponse.json({
      snapshot,
      upcomingAssignments: snapshot.upcomingDeadlines,
      gradeTrend: snapshot.gradeTrend,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
