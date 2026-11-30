import { NextResponse } from 'next/server';
import { getAIProvider } from '@/lib/ai/provider';
import { EarlyWarningReportSchema } from '@/lib/ai/schemas';
import { computeCourseMetrics } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import {
  createAndAuditCourseInsight,
  getLatestCourseInsight,
} from '@/lib/teacher/helpers';

const EARLY_WARNING_SYSTEM_PROMPT = [
  'You are an instructional early-warning analyst assisting a course instructor.',
  'Base every finding strictly on the deterministic student metrics provided in JSON.',
  'Do not invent grades, attendance events, or student identities.',
  'Return valid JSON matching this exact structure:',
  '{"summary": string, "flaggedStudents": [{"studentId": string, "studentName": string, "severity": "HIGH" | "MEDIUM" | "WATCH", "rationale": string, "recommendedActions": string[]}]}.',
].join(' ');

export async function GET(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    await requireOwnedCourse(courseId, teacher.id);

    const insight = await getLatestCourseInsight(
      courseId,
      'EARLY_WARNING',
      EarlyWarningReportSchema
    );
    return NextResponse.json({ insight });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ courseId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { courseId } = await context.params;
    const course = await requireOwnedCourse(courseId, teacher.id);

    const metrics = await computeCourseMetrics(courseId);
    const provider = getAIProvider();

    const userPrompt = [
      `Analyze early-warning academic risks for course ${course.code} (${course.title}).`,
      'Focus on students with riskLevel HIGH, MEDIUM, or WATCH (or note if all students are on track).',
      `Deterministic student metrics:\n${JSON.stringify(metrics, null, 2)}`,
    ].join('\n\n');

    const payload = await provider.generateStructuredJSON({
      systemPrompt: EARLY_WARNING_SYSTEM_PROMPT,
      userPrompt,
      schema: EarlyWarningReportSchema,
    });

    const insight = await createAndAuditCourseInsight({
      courseId,
      teacherId: teacher.id,
      type: 'EARLY_WARNING',
      payload,
      provider: provider.providerName,
      model: provider.modelName,
    });

    return NextResponse.json({ insight, metrics });
  } catch (err) {
    return handleApiError(err);
  }
}
