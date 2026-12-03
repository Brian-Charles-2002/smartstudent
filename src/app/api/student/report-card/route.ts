import { NextResponse } from 'next/server';
import { buildTermReportCard } from '@/lib/admin/transcripts';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const url = new URL(req.url);
    const termId = url.searchParams.get('termId')?.trim() || undefined;

    const [reportCard, availableTerms] = await Promise.all([
      buildTermReportCard(student.id, termId),
      prisma.term.findMany({
        where: {
          OR: [
            { isActive: true },
            {
              courses: {
                some: {
                  enrollments: {
                    some: { studentId: student.id, status: 'ACTIVE' },
                  },
                },
              },
            },
            {
              classPlacements: {
                some: { studentId: student.id },
              },
            },
          ],
        },
        orderBy: [{ academicYear: 'desc' }, { termNumber: 'desc' }, { startDate: 'desc' }],
        select: {
          id: true,
          name: true,
          academicYear: true,
          termNumber: true,
          startDate: true,
          endDate: true,
          isActive: true,
        },
      }),
    ]);

    return NextResponse.json({
      reportCard,
      availableTerms,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
