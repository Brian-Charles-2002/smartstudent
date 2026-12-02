import { NextResponse } from 'next/server';
import {
  computeTermFeeSummary,
  createEmptyCurrencySummary,
} from '@/lib/admin/fees';
import { getLatestSchoolSummaryInsight } from '@/lib/admin/helpers';
import { computeSchoolAggregateMetrics } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const [kpis, activeTerm, groupedUsers, pendingApprovalsCount] = await Promise.all([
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
      prisma.approvalRequest.count({
        where: { status: 'PENDING' },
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

    const [latestInsight, feeSummary] = activeTerm
      ? await Promise.all([
          getLatestSchoolSummaryInsight(activeTerm.id),
          computeTermFeeSummary(prisma, activeTerm.id),
        ])
      : [
          null,
          {
            usd: createEmptyCurrencySummary('USD'),
            zwg: createEmptyCurrencySummary('ZWG'),
          },
        ];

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
      pendingApprovalsCount,
      usdCollection: feeSummary.usd,
      zwgCollection: feeSummary.zwg,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
