import { NextResponse } from 'next/server';
import { getAIProvider } from '@/lib/ai/provider';
import { ClassWeakSpotsSchema } from '@/lib/ai/schemas';
import { computeCourseWeakSpots } from '@/lib/analytics/studentMetrics';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { requireOwnedCourse } from '@/lib/teacher/guards';
import {
  createAndAuditCourseInsight,
  getLatestCourseInsight,
} from '@/lib/teacher/helpers';

const CLASS_WEAK_SPOTS_SYSTEM_PROMPT = [
  'You are an instructional curriculum coach analyzing topic-level class performance for a course instructor.',
  'Base every observation strictly on the aggregated topic metrics provided in JSON.',
  'Return valid JSON matching this exact structure:',
  '{"summary": string, "weakTopics": [{"topic": string, "averagePct": number, "concern": string, "reteachStrategy": string}], "nextClassFocus": string}.',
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
      'CLASS_WEAK_SPOTS',
      ClassWeakSpotsSchema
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
    await requireOwnedCourse(courseId, teacher.id);

    const weakSpots = await computeCourseWeakSpots(courseId);
    const provider = getAIProvider();

    const userPrompt = [
      `Identify class-wide topic weak spots and concrete reteaching strategies for ${weakSpots.courseCode} (${weakSpots.courseTitle}).`,
      `Topic weak-spot metrics:\n${JSON.stringify(weakSpots, null, 2)}`,
    ].join('\n\n');

    const payload = await provider.generateStructuredJSON({
      systemPrompt: CLASS_WEAK_SPOTS_SYSTEM_PROMPT,
      userPrompt,
      schema: ClassWeakSpotsSchema,
    });

    const insight = await createAndAuditCourseInsight({
      courseId,
      teacherId: teacher.id,
      type: 'CLASS_WEAK_SPOTS',
      payload,
      provider: provider.providerName,
      model: provider.modelName,
    });

    return NextResponse.json({ insight, weakSpots });
  } catch (err) {
    return handleApiError(err);
  }
}
