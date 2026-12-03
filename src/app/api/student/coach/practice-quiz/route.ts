import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAIProvider } from '@/lib/ai/provider';
import { PracticeQuizSchema, type PracticeQuiz } from '@/lib/ai/schemas';
import { computeStudentProgressSnapshot } from '@/lib/analytics/studentMetrics';
import { formatGradeLevelLabel, resolveZimsecLevel } from '@/lib/analytics/zimsecGrading';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { parseJsonBody, requireActiveStudentCourse } from '@/lib/student/helpers';

const generateQuizSchema = z.object({
  courseId: z.string().trim().min(1, 'courseId is required'),
  topic: z.string().trim().max(120).optional(),
});

export interface StoredPracticeQuizPayload extends PracticeQuiz {
  courseId: string;
  attempt?: {
    answers: number[];
    score: number;
    total: number;
    percentage: number;
    completedAt: string;
  };
}

function parseQuizInsight(row: {
  id: string;
  provider: string;
  model: string;
  generatedAt: Date;
  payloadJson: string;
}) {
  try {
    const raw = JSON.parse(row.payloadJson) as StoredPracticeQuizPayload;
    const parsed = PracticeQuizSchema.safeParse(raw);
    if (!parsed.success) return null;
    return {
      id: row.id,
      provider: row.provider,
      model: row.model,
      generatedAt: row.generatedAt.toISOString(),
      courseId: typeof raw.courseId === 'string' ? raw.courseId : '',
      payload: parsed.data,
      attempt: raw.attempt ?? null,
    };
  } catch {
    return null;
  }
}

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);

    const rows = await prisma.aIInsight.findMany({
      where: {
        scope: 'STUDENT',
        targetId: student.id,
        type: 'PRACTICE_QUIZ',
      },
      orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      take: 10,
      select: {
        id: true,
        provider: true,
        model: true,
        generatedAt: true,
        payloadJson: true,
      },
    });

    const quizzes = rows
      .map(parseQuizInsight)
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return NextResponse.json({ quizzes });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const student = await requireRole(['STUDENT'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = generateQuizSchema.parse(rawBody);
    const provider = getAIProvider();

    const [{ course }, snapshot, profile] = await Promise.all([
      requireActiveStudentCourse(parsed.courseId, student.id),
      computeStudentProgressSnapshot(student.id),
      prisma.studentProfile.findUnique({
        where: { userId: student.id },
        select: { gradeLevel: true },
      }),
    ]);

    const courseSnapshot = snapshot.courses.find((c) => c.courseId === course.id);
    const chosenTopic =
      (parsed.topic && parsed.topic.trim().length > 0 ? parsed.topic.trim() : null) ??
      courseSnapshot?.weakTopics[0]?.topic ??
      course.title;

    if (!chosenTopic) {
      throw new DomainError(400, 'VALIDATION_ERROR', 'A topic is required to build a quiz');
    }

    const zimsecLevel = resolveZimsecLevel(profile?.gradeLevel ?? null, null);
    const gradeLabel = formatGradeLevelLabel(zimsecLevel);

    const systemPrompt = [
      'You are a Zimbabwean ZIMSEC subject tutor creating a focused 5-question multiple-choice revision quiz.',
      'Return valid JSON matching PracticeQuizSchema with exactly 5 multiple-choice questions.',
      'Each question must have a short unique id ("q1".."q5"), 4 plausible answer options (options array of 4 strings), a valid correctIndex (0-3), and a clear worked explanation.',
      'Align difficulty to the pupil grade level and Zimbabwean syllabus expectations.',
    ].join('\n');

    const userPrompt = [
      `Pupil: ${snapshot.studentName} (${gradeLabel})`,
      `Subject: ${course.code} — ${course.title} (${course.department})`,
      `Target Topic: ${chosenTopic}`,
      `Student Weak Topics in Subject: ${JSON.stringify(courseSnapshot?.weakTopics ?? [])}`,
      '',
      'Generate 5 ZIMSEC-style multiple-choice practice questions on the Target Topic with worked explanations.',
    ].join('\n');

    const quizPayload = await provider.generateStructuredJSON({
      systemPrompt,
      userPrompt,
      schema: PracticeQuizSchema,
    });

    const storedPayload: StoredPracticeQuizPayload = {
      ...quizPayload,
      courseCode: course.code,
      courseId: course.id,
    };

    const insight = await prisma.aIInsight.create({
      data: {
        scope: 'STUDENT',
        targetId: student.id,
        type: 'PRACTICE_QUIZ',
        payloadJson: JSON.stringify(storedPayload),
        provider: provider.providerName,
        model: provider.modelName,
        createdById: student.id,
      },
      select: {
        id: true,
        provider: true,
        model: true,
        generatedAt: true,
        payloadJson: true,
      },
    });

    await writeAuditLog({
      actorId: student.id,
      action: 'AI_PRACTICE_QUIZ',
      entityType: 'AIInsight',
      entityId: insight.id,
      metadata: {
        courseId: course.id,
        courseCode: course.code,
        topic: chosenTopic,
        provider: provider.providerName,
        model: provider.modelName,
      },
    });

    return NextResponse.json({
      quiz: parseQuizInsight(insight),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
