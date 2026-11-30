import { NextResponse } from 'next/server';
import { getLatestSchoolSummaryInsight } from '@/lib/admin/helpers';
import { computeSchoolAggregateMetrics } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const [kpis, activeTerm, groupedUsers] = await Promise.all([
      computeSchoolAggregateMetrics(),
      prisma.term.findFirst({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          startDate: true,
          endDate: true,
          isActive: true,
          createdAt: true,
        },
      }),
      prisma.user.groupBy({
        by: ['role', 'isActive'],
        _count: { _all: true },
      }),
    ]);

    const byRole = { ADMIN: 0, TEACHER: 0, STUDENT: 0 };
    const activeByRole = { ADMIN: 0, TEACHER: 0, STUDENT: 0 };
    let total = 0;
    let active = 0;

    for (const row of groupedUsers) {
      const count = row._count._all;
      total += count;
      if (row.isActive) {
        active += count;
      }
      if (row.role === 'ADMIN' || row.role === 'TEACHER' || row.role === 'STUDENT') {
        byRole[row.role] += count;
        if (row.isActive) {
          activeByRole[row.role] += count;
        }
      }
    }

    const latestInsight = activeTerm
      ? await getLatestSchoolSummaryInsight(activeTerm.id)
      : null;

    return NextResponse.json({
      kpis,
      activeTerm,
      userCounts: {
        total,
        active,
        byRole,
        activeByRole,
      },
      latestInsight,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
