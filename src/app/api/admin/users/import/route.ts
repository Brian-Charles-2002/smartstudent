import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { validateStudentImportCsv } from '@/lib/admin/csv';
import { parseJsonBody, USER_PUBLIC_SELECT } from '@/lib/admin/helpers';
import { writeAuditLog } from '@/lib/audit';
import { handleApiError, requireRole } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

const MAX_CSV_IMPORT_BYTES = 512_000;

const importUsersSchema = z.object({
  csvText: z
    .string()
    .min(1, 'csvText is required')
    .max(MAX_CSV_IMPORT_BYTES, 'CSV payload exceeds 512 KB maximum size'),
  dryRun: z.boolean().optional().default(true),
});

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const admin = await requireRole(['ADMIN'], req);
    const rawBody = await parseJsonBody(req);
    const parsed = importUsersSchema.parse(rawBody);

    const [existingUsers, existingProfiles] = await Promise.all([
      prisma.user.findMany({ select: { email: true } }),
      prisma.studentProfile.findMany({ select: { studentNumber: true } }),
    ]);

    const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));
    const existingNumbers = new Set(existingProfiles.map((p) => p.studentNumber));

    const validation = validateStudentImportCsv(
      parsed.csvText,
      existingEmails,
      existingNumbers
    );

    if (parsed.dryRun) {
      return NextResponse.json({
        dryRun: true,
        validCount: validation.validCount,
        errors: validation.errors,
        previewRows: validation.previewRows,
      });
    }

    if (validation.errors.length > 0 || validation.validRows.length === 0) {
      return NextResponse.json(
        {
          error: 'CSV import contains validation errors; no rows were created',
          code: 'VALIDATION_ERROR',
          dryRun: false,
          validCount: validation.validCount,
          errors: validation.errors,
          previewRows: validation.previewRows,
        },
        { status: 400 }
      );
    }

    const preparedRows = await Promise.all(
      validation.validRows.map(async (row) => {
        const plainPassword = row.password ?? randomBytes(12).toString('base64url');
        const passwordHash = await bcrypt.hash(plainPassword, 10);
        return { ...row, passwordHash };
      })
    );

    const createdUsers = await prisma.$transaction(
      async (tx) => {
        const users = [];
        for (const row of preparedRows) {
          const user = await tx.user.create({
            data: {
              email: row.email,
              name: row.name,
              role: 'STUDENT',
              isActive: true,
              passwordHash: row.passwordHash,
              studentProfile: {
                create: {
                  studentNumber: row.studentNumber,
                  gradeLevel: row.gradeLevel,
                  scholarType: row.scholarType,
                  boardingHouse: row.boardingHouse,
                  guardianName: row.guardianName,
                  guardianEmail: row.guardianEmail,
                  guardianPhone: row.guardianPhone,
                  emergencyContact: row.emergencyContact,
                  academicStatus: 'ACTIVE',
                },
              },
            },
            select: USER_PUBLIC_SELECT,
          });
          users.push(user);
        }
        return users;
      },
      { timeout: 30000 }
    );

    await writeAuditLog({
      actorId: admin.id,
      action: 'USERS_BULK_IMPORTED',
      entityType: 'User',
      entityId: admin.id,
      metadata: {
        importedCount: createdUsers.length,
        studentNumbers: createdUsers
          .map((u) => u.studentProfile?.studentNumber)
          .filter((n): n is string => Boolean(n)),
      },
    });

    return NextResponse.json(
      {
        dryRun: false,
        importedCount: createdUsers.length,
        validCount: validation.validCount,
        errors: [],
        previewRows: validation.previewRows,
        users: createdUsers,
      },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
