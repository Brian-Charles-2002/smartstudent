import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { seedDatabase, DEMO_PASSWORD } from '../../prisma/seed';

describe('seedDatabase', () => {
  it('seeds exact demo entities idempotently across repeated runs', async () => {
    await seedDatabase(prisma);
    await seedDatabase(prisma);

    expect(await prisma.term.count({ where: { isActive: true } })).toBe(1);
    expect(await prisma.user.count({ where: { role: 'ADMIN' } })).toBe(1);
    expect(await prisma.user.count({ where: { role: 'TEACHER' } })).toBe(2);
    expect(await prisma.user.count({ where: { role: 'STUDENT' } })).toBe(12);
    expect(await prisma.course.count()).toBe(4);
    expect(await prisma.assignment.count()).toBeGreaterThanOrEqual(12);
    expect(await prisma.attendanceRecord.count()).toBeGreaterThanOrEqual(100);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
    expect(await bcrypt.compare(DEMO_PASSWORD, admin.passwordHash)).toBe(true);
  });

  it('allows reusing a course code in a different term while rejecting duplicates in the same term', async () => {
    const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const teacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER' } });
    const pastTerm = await prisma.term.create({
      data: { name: 'Spring 2026', startDate: new Date('2026-01-15'), endDate: new Date('2026-05-15'), isActive: false },
    });
    const reused = await prisma.course.create({
      data: { code: 'CS-101', title: 'Intro to Algorithms (Past)', department: 'Computer Science', description: 'Past term', termId: pastTerm.id, teacherId: teacher.id },
    });
    expect(reused.code).toBe('CS-101');
    await expect(
      prisma.course.create({
        data: { code: 'CS-101', title: 'Duplicate', department: 'CS', description: 'Dup', termId: activeTerm.id, teacherId: teacher.id },
      })
    ).rejects.toThrow();
    await prisma.course.delete({ where: { id: reused.id } });
    await prisma.term.delete({ where: { id: pastTerm.id } });
  });
});
