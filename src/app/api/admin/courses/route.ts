import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody, validateActiveTeacher } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { DomainError, handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const createCourseSchema = z.object({
  code: z.string().trim().min(1, 'Course code is required').max(32),
  title: z.string().trim().min(1, 'Course title is required').max(160),
  department: z.string().trim().min(1, 'Department is required').max(100),
  description: z.string().trim().max(2000).optional().default(''),
  termId: z.string().trim().min(1, 'termId is required'),
  teacherId: z.string().trim().min(1, 'teacherId is required'),
});

export async function GET(req: Request): Promise<NextResponse> {
  try {
    await requireRole(['ADMIN'], req);

    const url = new URL(req.url);
    const termId = url.searchParams.get('termId')?.trim() || undefined;

    const coursesRaw = await prisma.course.findMany({
      where: termId ? { termId } : undefined,
      include: {
        term: {
          select: {
            id: true,
            name: true,
            isActive: true,
            startDate: true,
            endDate: true,
          },
        },
        teacher: {
          select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
          },
        },
        enrollments: {
          where: { status: 'ACTIVE' },
          select: {
            id: true,
            studentId: true,
            status: true,
            enrolledAt: true,
            student: {
              select: {
                id: true,
                name: true,
                email: true,
                isActive: true,
              },
            },
          },
          orderBy: { student: { name: 'asc' } },
        },
      },
      orderBy: [{ term: { isActive: 'desc' } }, { code: 'asc' }],
    });

    const courses = coursesRaw.map((course) => ({
      ...course,
      activeEnrollmentCount: course.enrollments.length,
    }));

    return NextResponse.json({ courses });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = createCourseSchema.parse(rawBody);

    const [term] = await Promise.all([
      prisma.term.findUnique({
        where: { id: parsed.termId },
        select: { id: true, name: true },
      }),
      validateActiveTeacher(parsed.teacherId),
    ]);

    if (!term) {
      throw new DomainError(404, 'NOT_FOUND', 'Term not found');
    }

    const course = await prisma.course.create({
      data: {
        code: parsed.code,
        title: parsed.title,
        department: parsed.department,
        description: parsed.description,
        termId: parsed.termId,
        teacherId: parsed.teacherId,
      },
      include: {
        term: {
          select: { id: true, name: true, isActive: true },
        },
        teacher: {
          select: { id: true, name: true, email: true, isActive: true },
        },
      },
    });

    await writeAuditLog({
      actorId: admin.id,
      action: 'COURSE_CREATED',
      entityType: 'Course',
      entityId: course.id,
      metadata: {
        code: course.code,
        title: course.title,
        termId: course.termId,
        teacherId: course.teacherId,
      },
    });

    return NextResponse.json({ course }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
