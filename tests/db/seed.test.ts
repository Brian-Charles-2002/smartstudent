import { describe, it, expect, beforeEach } from 'vitest';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/db';
import { seedDatabase, validateInitialAdminPassword } from '../../prisma/seed';

describe('seedDatabase (initial admin only)', () => {
  beforeEach(async () => {
    await prisma.auditLog.deleteMany();
    await prisma.aIInsight.deleteMany();
    await prisma.invoicePayment.deleteMany();
    await prisma.studentInvoice.deleteMany();
    await prisma.feeTemplate.deleteMany();
    await prisma.termReportRemark.deleteMany();
    await prisma.approvalRequest.deleteMany();
    await prisma.announcement.deleteMany();
    await prisma.scheduleSlot.deleteMany();
    await prisma.room.deleteMany();
    await prisma.attendanceRecord.deleteMany();
    await prisma.homeroomAttendanceRecord.deleteMany();
    await prisma.studentConductNote.deleteMany();
    await prisma.submission.deleteMany();
    await prisma.assignment.deleteMany();
    await prisma.enrollment.deleteMany();
    await prisma.course.deleteMany();
    await prisma.classPlacement.deleteMany();
    await prisma.schoolClass.deleteMany();
    await prisma.term.deleteMany();
    await prisma.studentProfile.deleteMany();
    await prisma.user.deleteMany();
  });

  it('creates ONLY the initial ADMIN user and zero dummy records, idempotently preserving existing passwords', async () => {
    const firstRun = await seedDatabase(prisma, {
      email: 'head@school.zw',
      name: 'School Head',
      password: 'StrongInitialPassword!2026',
      nodeEnv: 'production',
    });

    expect(firstRun.created).toBe(true);
    expect(firstRun.email).toBe('head@school.zw');

    expect(await prisma.user.count({ where: { role: 'ADMIN' } })).toBe(1);
    expect(await prisma.user.count({ where: { role: 'TEACHER' } })).toBe(0);
    expect(await prisma.user.count({ where: { role: 'STUDENT' } })).toBe(0);
    expect(await prisma.term.count()).toBe(0);
    expect(await prisma.schoolClass.count()).toBe(0);
    expect(await prisma.course.count()).toBe(0);
    expect(await prisma.room.count()).toBe(0);
    expect(await prisma.scheduleSlot.count()).toBe(0);
    expect(await prisma.announcement.count()).toBe(0);
    expect(await prisma.approvalRequest.count()).toBe(0);
    expect(await prisma.feeTemplate.count()).toBe(0);
    expect(await prisma.studentInvoice.count()).toBe(0);

    // Re-running with another password must NOT overwrite the existing admin's password
    const secondRun = await seedDatabase(prisma, {
      email: 'head@school.zw',
      name: 'School Head',
      password: 'DifferentPassword!9999',
      nodeEnv: 'production',
    });
    expect(secondRun.created).toBe(false);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'head@school.zw' } });
    expect(await bcrypt.compare('StrongInitialPassword!2026', admin.passwordHash)).toBe(true);
    expect(await bcrypt.compare('DifferentPassword!9999', admin.passwordHash)).toBe(false);
  });

  it('rejects missing or weak INITIAL_ADMIN_PASSWORD in production', async () => {
    await expect(
      seedDatabase(prisma, {
        email: 'head@school.zw',
        nodeEnv: 'production',
      })
    ).rejects.toThrow(/INITIAL_ADMIN_PASSWORD/i);

    await expect(
      seedDatabase(prisma, {
        email: 'head@school.zw',
        password: 'short',
        nodeEnv: 'production',
      })
    ).rejects.toThrow(/at least 12 characters/i);

    expect(() => validateInitialAdminPassword('DemoPass123!', true)).toThrow(/weak or demo/i);
    expect(() => validateInitialAdminPassword('ValidStrongPass2026!', true)).not.toThrow();
  });
});
