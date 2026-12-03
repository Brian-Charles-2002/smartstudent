import { NextResponse } from 'next/server';
import { buildTermReportCard } from '@/lib/admin/transcripts';
import { getAIProvider } from '@/lib/ai/provider';
import { ClassTeacherRemarkDraftSchema } from '@/lib/ai/schemas';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { requireClassTeacher } from '@/lib/teacher/guards';
import { parseJsonBody } from '@/lib/teacher/helpers';
import { draftHomeroomRemarkSchema } from '@/lib/teacher/homeroom';

const REMARK_SYSTEM_PROMPT = [
  'You are an experienced Zimbabwean homeroom Class Teacher writing an official end-of-term report card comment.',
  'Ground every comment strictly in the pupil metrics, ZIMSEC grades, subject averages, attendance, and conduct notes provided in JSON.',
  'Keep the remark warm, constructive, concise (2-4 sentences), and appropriate for a Zimbabwean Primary or Secondary report card.',
  'Return valid JSON matching this exact shape: {"remark": string, "highlights": string[], "nextSteps": string[]}.',
].join(' ');

export async function POST(
  req: Request,
  context: { params: Promise<{ classId: string }> }
): Promise<NextResponse> {
  try {
    const teacher = await requireRole(['TEACHER'], req);
    const { classId } = await context.params;
    const schoolClass = await requireClassTeacher(classId, teacher.id);

    const rawBody = await parseJsonBody(req);
    const parsed = draftHomeroomRemarkSchema.parse(rawBody);

    const activePlacement = await prisma.classPlacement.findFirst({
      where: {
        schoolClassId: schoolClass.id,
        termId: schoolClass.termId,
        studentId: parsed.studentId,
        status: 'ACTIVE',
        student: { isActive: true, role: 'STUDENT' },
      },
      select: { id: true },
    });

    if (!activePlacement) {
      throw new DomainError(
        400,
        'STUDENT_NOT_IN_CLASS',
        'Student is not an active pupil placed in this homeroom class'
      );
    }

    const provider = getAIProvider();

    const [reportCard, homeroomAttendance] = await Promise.all([
      buildTermReportCard(parsed.studentId, schoolClass.termId),
      prisma.homeroomAttendanceRecord.groupBy({
        by: ['status'],
        where: {
          schoolClassId: schoolClass.id,
          studentId: parsed.studentId,
        },
        _count: { _all: true },
      }),
    ]);

    const promptPayload = {
      pupilName: reportCard.student.name,
      gradeLevel: reportCard.student.gradeLevelLabel,
      className: schoolClass.name,
      termName: reportCard.term.name,
      summary: reportCard.summary,
      subjects: reportCard.subjects.map((s) => ({
        subject: s.subjectName,
        code: s.courseCode,
        averagePct: s.effectiveAverage,
        zimsecGrade: s.zimsecGrade.label,
        attendanceRate: s.attendanceRate,
      })),
      homeroomAttendanceCounts: homeroomAttendance.map((r) => ({
        status: r.status,
        count: r._count._all,
      })),
      conductSummary: reportCard.conductSummary,
      recentConductNotes: reportCard.recentConductNotes,
    };

    const draft = await provider.generateStructuredJSON({
      systemPrompt: REMARK_SYSTEM_PROMPT,
      userPrompt: `Draft an end-of-term Class Teacher remark for:\n${JSON.stringify(promptPayload)}`,
      schema: ClassTeacherRemarkDraftSchema,
    });

    await writeAuditLog({
      actorId: teacher.id,
      action: 'AI_TEACHER_REMARK_DRAFTED',
      entityType: 'TermReportRemark',
      entityId: `${parsed.studentId}:${schoolClass.termId}`,
      metadata: {
        schoolClassId: schoolClass.id,
        studentId: parsed.studentId,
        termId: schoolClass.termId,
        provider: provider.providerName,
        model: provider.modelName,
      },
    });

    return NextResponse.json({
      draft,
      provider: provider.providerName,
      model: provider.modelName,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
