import { NextResponse } from 'next/server';
import { getLatestSchoolSummaryInsight } from '@/lib/admin/helpers';
import { getAIProvider } from '@/lib/ai/provider';
import { SchoolSummarySchema } from '@/lib/ai/schemas';
import { computeSchoolAggregateMetrics } from '@/lib/analytics/studentMetrics';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const SCHOOL_SUMMARY_SYSTEM_PROMPT = [
  'You are an academic operations analyst summarizing school-wide performance for a school administrator.',
  'Base every observation strictly on the aggregated term, department, and course metrics provided in JSON.',
  'Do not invent student identities or quote coursework.',
  'Return valid JSON matching this exact structure: {"executiveSummary": string, "highlights": string[], "risksAndPriorities": string[], "departmentNotes": [{"department": string, "observation": string}]}.',
].join(' ');

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const activeTerm = await prisma.term.findFirst({
      where: { isActive: true },
      select: { id: true, name: true },
    });

    if (!activeTerm) {
      return NextResponse.json({ insight: null, activeTerm: null });
    }

    const insight = await getLatestSchoolSummaryInsight(activeTerm.id);
    return NextResponse.json({ insight, activeTerm });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const metrics = await computeSchoolAggregateMetrics();

    if (!metrics.termId) {
      throw new DomainError(
        400,
        'NO_ACTIVE_TERM',
        'An active term is required to generate a school summary'
      );
    }

    const provider = getAIProvider();
    const userPrompt = `Analyze the following aggregated school metrics for ${metrics.termName ?? 'the active term'} and produce a concise executive summary:\n${JSON.stringify(metrics, null, 2)}`;

    const payload = await provider.generateStructuredJSON({
      systemPrompt: SCHOOL_SUMMARY_SYSTEM_PROMPT,
      userPrompt,
      schema: SchoolSummarySchema,
    });

    const created = await prisma.aIInsight.create({
      data: {
        scope: 'SCHOOL',
        targetId: metrics.termId,
        type: 'SCHOOL_SUMMARY',
        payloadJson: JSON.stringify(payload),
        provider: provider.providerName,
        model: provider.modelName,
        createdById: admin.id,
      },
      select: {
        id: true,
        scope: true,
        targetId: true,
        type: true,
        provider: true,
        model: true,
        generatedAt: true,
        createdBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'AI_INSIGHT_GENERATED',
      entityType: 'AIInsight',
      entityId: created.id,
      metadata: {
        scope: created.scope,
        targetId: created.targetId,
        type: created.type,
        provider: created.provider,
        model: created.model,
      },
    });

    return NextResponse.json({
      insight: {
        ...created,
        payload,
      },
      metrics,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
