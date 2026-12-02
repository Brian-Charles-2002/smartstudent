import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { seedDatabase, DEMO_PASSWORD } from '../../prisma/seed';

describe('seedDatabase', () => {
  it('seeds exact Zimbabwean demo entities idempotently across repeated runs', async () => {
    await seedDatabase(prisma);
    await seedDatabase(prisma);

    const activeTerms = await prisma.term.findMany({ where: { isActive: true } });
    expect(activeTerms).toHaveLength(1);
    expect(activeTerms[0]).toMatchObject({
      name: 'Term 3 2026',
      academicYear: 2026,
      termNumber: 3,
    });

    expect(await prisma.user.count({ where: { role: 'ADMIN' } })).toBe(1);
    expect(await prisma.user.count({ where: { role: 'TEACHER' } })).toBe(4);
    expect(await prisma.user.count({ where: { role: 'STUDENT' } })).toBe(16);
    expect(await prisma.schoolClass.count()).toBe(5);
    expect(await prisma.studentProfile.count()).toBe(16);
    expect(await prisma.classPlacement.count()).toBe(16);
    expect(await prisma.course.count()).toBe(12);
    expect(await prisma.assignment.count()).toBeGreaterThanOrEqual(48);
    expect(await prisma.attendanceRecord.count()).toBeGreaterThanOrEqual(600);
    expect(await prisma.room.count()).toBe(4);
    expect(await prisma.scheduleSlot.count()).toBe(24);
    expect(await prisma.announcement.count()).toBe(3);
    expect(await prisma.approvalRequest.count({ where: { status: 'PENDING' } })).toBe(3);
    expect(await prisma.feeTemplate.count()).toBe(4);
    expect(await prisma.studentInvoice.count()).toBe(40);

    const invoiceStatuses = await prisma.studentInvoice.groupBy({
      by: ['status'],
      _count: { _all: true },
    });
    const statusSet = new Set(invoiceStatuses.map((s) => s.status));
    expect(statusSet).toEqual(new Set(['PAID', 'PARTIAL', 'UNPAID', 'OVERDUE']));

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
    expect(await bcrypt.compare(DEMO_PASSWORD, admin.passwordHash)).toBe(true);
  }, 15000);

  it('allows reusing a course code in a different term while rejecting duplicates in the same term', async () => {
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const teacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER' } });
    const pastTerm = await prisma.term.create({
      data: {
        name: 'Term 1 2025',
        academicYear: 2025,
        termNumber: 1,
        startDate: new Date('2025-01-14'),
        endDate: new Date('2025-04-10'),
        isActive: false,
      },
    });
    const reused = await prisma.course.create({
      data: {
        code: 'G6E-MATH',
        title: 'Grade 6 Mathematics (Past)',
        subjectName: 'Mathematics',
        department: 'Primary Core',
        description: 'Past term',
        termId: pastTerm.id,
        teacherId: teacher.id,
      },
    });
    expect(reused.code).toBe('G6E-MATH');
    await expect(
      prisma.course.create({
        data: {
          code: 'G6E-MATH',
          title: 'Duplicate',
          subjectName: 'Mathematics',
          department: 'Primary Core',
          description: 'Dup',
          termId: activeTerm.id,
          teacherId: teacher.id,
        },
      })
    ).rejects.toThrow();
    await prisma.course.delete({ where: { id: reused.id } });
    await prisma.term.delete({ where: { id: pastTerm.id } });
  });
});
