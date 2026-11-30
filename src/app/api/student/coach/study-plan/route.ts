import { NextResponse } from 'next/server';
import { getAIProvider } from '@/lib/ai/provider';
import { StudyPlanSchema } from '@/lib/ai/schemas';
import { computeStudentProgressSnapshot } from '@/lib/analytics/studentMetrics';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import {
  buildTargetFeasibilitySummary,
  getLatestStudentStudyPlan,
} from '@/lib/student/helpers';

const STUDY_PLAN_SYSTEM_PROMPT = [
  'You are an encouraging, data-driven academic study coach creating a personalized weekly study plan for a student.',
  'Base every recommendation strictly on the deterministic StudentProgressSnapshot JSON and target-grade feasibility numbers provided.',
  'Prioritize missing past-due work, lowest-scoring weak topics, upcoming assignment deadlines, and realistic target-grade feasibility.',
  'Do not invent courses, assignments, grades, or due dates.',
  'Return valid JSON matching this exact structure:',
  '{"overview": string, "priorities": [{"courseCode": string, "topic": string, "reason": string, "actionItems": string[]}], "weeklySchedule": [{"day": string, "focus": string, "tasks": string[]}]}.',
].join(' ');

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const insight = await getLatestStudentStudyPlan(student.id);
    return NextResponse.json({ insight });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const snapshot = await computeStudentProgressSnapshot(student.id);
    const provider = getAIProvider();

    const feasibilitySummary = buildTargetFeasibilitySummary(snapshot);
    const userPrompt = [
      `Create a personalized weekly study plan for ${snapshot.studentName} (${snapshot.termName ?? 'no active term'}).`,
      `Target-grade feasibility summary:\n${feasibilitySummary}`,
      `Deterministic StudentProgressSnapshot:\n${JSON.stringify(snapshot, null, 2)}`,
    ].join('\n\n');

    const payload = await provider.generateStructuredJSON({
      systemPrompt: STUDY_PLAN_SYSTEM_PROMPT,
      userPrompt,
      schema: StudyPlanSchema,
    });

    const created = await prisma.aIInsight.create({
      data: {
        scope: 'STUDENT',
        targetId: student.id,
        type: 'STUDY_PLAN',
        payloadJson: JSON.stringify(payload),
        provider: provider.providerName,
        model: provider.modelName,
        createdById: student.id,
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
      actorId: student.id,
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
      snapshot,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
