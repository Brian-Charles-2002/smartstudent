import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../fixtures/seedTestDatabase';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import {
  parseCsvText,
  escapeCsvCell,
  serializeCsvRows,
  validateStudentImportCsv,
} from '@/lib/admin/csv';
import { GET as usersGET, POST as usersPOST } from '@/app/api/admin/users/route';
import { PATCH as userPATCH } from '@/app/api/admin/users/[userId]/route';
import { POST as importUsersPOST } from '@/app/api/admin/users/import/route';
import { GET as coursesGET, POST as coursesPOST } from '@/app/api/admin/courses/route';
import { GET as classesGET, POST as classesPOST } from '@/app/api/admin/classes/route';
import { PATCH as classPATCH } from '@/app/api/admin/classes/[classId]/route';
import { POST as classPlacePOST } from '@/app/api/admin/classes/[classId]/place/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Student Profiles, Classes/Streams, CSV Bulk Import & Placement API', () => {
  let testStartTime: Date;
  const createdUserIds: string[] = [];
  const createdClassIds: string[] = [];
  const createdCourseIds: string[] = [];
  const createdTermIds: string[] = [];
  const createdRoomIds: string[] = [];
  const createdSlotIds: string[] = [];
  const createdEnrollmentIds: string[] = [];

  beforeAll(async () => {
    await seedDatabase(prisma);
    testStartTime = new Date();
  });

  afterAll(async () => {
    if (createdSlotIds.length > 0) {
      await prisma.scheduleSlot.deleteMany({
        where: { id: { in: createdSlotIds } },
      });
    }
    if (createdEnrollmentIds.length > 0) {
      await prisma.enrollment.deleteMany({
        where: { id: { in: createdEnrollmentIds } },
      });
    }
    if (createdCourseIds.length > 0) {
      await prisma.scheduleSlot.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.enrollment.deleteMany({
        where: { courseId: { in: createdCourseIds } },
      });
      await prisma.course.deleteMany({
        where: { id: { in: createdCourseIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.enrollment.deleteMany({
        where: { studentId: { in: createdUserIds } },
      });
      await prisma.classPlacement.deleteMany({
        where: { studentId: { in: createdUserIds } },
      });
      await prisma.studentProfile.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
    }
    if (createdClassIds.length > 0) {
      await prisma.classPlacement.deleteMany({
        where: { schoolClassId: { in: createdClassIds } },
      });
      await prisma.schoolClass.deleteMany({
        where: { id: { in: createdClassIds } },
      });
    }
    if (createdRoomIds.length > 0) {
      await prisma.room.deleteMany({
        where: { id: { in: createdRoomIds } },
      });
    }
    if (createdTermIds.length > 0) {
      await prisma.term.deleteMany({
        where: { id: { in: createdTermIds } },
      });
    }
    await prisma.auditLog.deleteMany({
      where: { createdAt: { gte: testStartTime } },
    });
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  });

  describe('CSV helpers (src/lib/admin/csv.ts)', () => {
    it('parseCsvText handles BOM, CRLF/LF, quoted commas/newlines, and escaped quotes', () => {
      const raw =
        '\uFEFFname,note,quote\r\n"Mupfumi, Tendai","Line 1\nLine 2","He said ""Hello"""\n"Sibanda, Rumbi",Simple,OK\r\n';
      const rows = parseCsvText(raw);
      expect(rows).toEqual([
        ['name', 'note', 'quote'],
        ['Mupfumi, Tendai', 'Line 1\nLine 2', 'He said "Hello"'],
        ['Sibanda, Rumbi', 'Simple', 'OK'],
      ]);
      expect(parseCsvText('')).toEqual([]);
    });

    it('escapeCsvCell neutralizes formula injection prefixes at index 0 and after leading whitespace, and quotes RFC-4180 chars', () => {
      expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
      expect(escapeCsvCell('+1+2')).toBe("'+1+2");
      expect(escapeCsvCell('-100')).toBe("'-100");
      expect(escapeCsvCell('@CMD')).toBe("'@CMD");
      expect(escapeCsvCell('\t=1+1')).toBe("'\t=1+1");
      expect(escapeCsvCell('\r=1+1')).toBe('"\'\r=1+1"');
      expect(escapeCsvCell('  =HYPERLINK("x")')).toBe('"\'  =HYPERLINK(""x"")"');
      expect(escapeCsvCell('Harare, Zimbabwe')).toBe('"Harare, Zimbabwe"');
      expect(escapeCsvCell(null)).toBe('');
      expect(escapeCsvCell(undefined)).toBe('');
    });

    it('serializeCsvRows round-trips cleanly through parseCsvText', () => {
      const csv = serializeCsvRows(
        ['Name', 'Formula', 'Notes'],
        [
          ['Kudzai, Ndlovu', '=1+1', 'Line1\nLine2'],
          ['Plain Name', 'Safe', 'He said "Hi"'],
        ]
      );
      const parsed = parseCsvText(csv);
      expect(parsed).toEqual([
        ['Name', 'Formula', 'Notes'],
        ['Kudzai, Ndlovu', "'=1+1", 'Line1\nLine2'],
        ['Plain Name', 'Safe', 'He said "Hi"'],
      ]);
    });

    it('validateStudentImportCsv validates headers, 500-row cap, duplicates, grade levels, and returns all errors', () => {
      const existingEmails = new Set(['existing@edupulse.local']);
      const existingNumbers = new Set(['ZIM-2026-900']);

      const badHeaderResult = validateStudentImportCsv(
        'name,email\nTest,test@edupulse.local',
        existingEmails,
        existingNumbers
      );
      expect(badHeaderResult.validCount).toBe(0);
      expect(badHeaderResult.errors.length).toBeGreaterThan(0);

      const header =
        'name,email,studentNumber,gradeLevel,scholarType,boardingHouse,guardianName,guardianEmail,guardianPhone,emergencyContact,password';
      const csvWithErrors = [
        header,
        'Valid Student,valid.one@edupulse.local,ZIM-2026-901,FORM_2,DAY,,Grace One,g1@zimmail.local,+263771111111,Grace (+263711111111),Secret123!',
        'Dup Email,existing@edupulse.local,ZIM-2026-902,FORM_2,BOARDING,Nyanga House,Grace Two,g2@zimmail.local,+263772222222,Grace,Secret123!',
        'Bad Grade,bad.grade@edupulse.local,ZIM-2026-900,GRADE_99,WEEKLY,,Grace Three,not-an-email,+263773333333,Grace,123',
        'Dup In Csv,valid.one@edupulse.local,ZIM-2026-901,FORM_3,DAY,,,,,,Secret123!',
      ].join('\n');

      const res = validateStudentImportCsv(csvWithErrors, existingEmails, existingNumbers);
      expect(res.validCount).toBe(1);
      expect(res.previewRows).toHaveLength(1);
      expect(res.errors.length).toBeGreaterThanOrEqual(5);

      // >500 rows cap check
      const tooManyRows = [header];
      for (let i = 0; i < 501; i++) {
        tooManyRows.push(
          `Student ${i},s${i}@example.com,ZIM-CAP-${i},FORM_1,DAY,,,,,,`
        );
      }
      const capRes = validateStudentImportCsv(
        tooManyRows.join('\n'),
        existingEmails,
        existingNumbers
      );
      expect(capRes.errors.some((e) => /500/.test(e.message))).toBe(true);
    });
  });

  describe('User StudentProfile extensions & filters', () => {
    it('preserves POST /api/admin/users backward compatibility when studentProfile is omitted and supports studentProfile create/update/filter', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const ts = Date.now();

      // 1. Omitted studentProfile -> studentProfile: null
      const plainEmail = `plain.student.${ts}@edupulse.local`;
      const plainRes = await usersPOST(
        new Request('http://localhost/api/admin/users', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            email: plainEmail,
            name: 'Plain Student',
            role: 'STUDENT',
            password: 'Password123!',
          }),
        })
      );
      expect(plainRes.status).toBe(201);
      const plainJson = await plainRes.json();
      createdUserIds.push(plainJson.user.id);
      expect(plainJson.user.studentProfile).toBeNull();

      // 2. Reject studentProfile on non-STUDENT user (400)
      const badRoleRes = await usersPOST(
        new Request('http://localhost/api/admin/users', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            email: `bad.teacher.${ts}@edupulse.local`,
            name: 'Bad Teacher',
            role: 'TEACHER',
            password: 'Password123!',
            studentProfile: {
              studentNumber: `ZIM-T-${ts}`,
              gradeLevel: 'FORM_1',
              scholarType: 'DAY',
            },
          }),
        })
      );
      expect(badRoleRes.status).toBe(400);

      // 3. Create STUDENT with studentProfile
      const studNumber = `ZIM-TEST-${ts}`;
      const profiledEmail = `profiled.student.${ts}@edupulse.local`;
      const profiledRes = await usersPOST(
        new Request('http://localhost/api/admin/users', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            email: profiledEmail,
            name: 'Farai Moyo',
            role: 'STUDENT',
            password: 'Password123!',
            studentProfile: {
              studentNumber: studNumber,
              gradeLevel: 'FORM_3',
              scholarType: 'BOARDING',
              boardingHouse: 'Nyanga House',
              guardianName: 'Tariro Moyo',
              guardianEmail: 'tariro.moyo@zimmail.local',
              guardianPhone: '+263771234567',
              emergencyContact: 'Tariro Moyo (+263771234567)',
            },
          }),
        })
      );
      expect(profiledRes.status).toBe(201);
      const profiledJson = await profiledRes.json();
      createdUserIds.push(profiledJson.user.id);
      expect(profiledJson.user.studentProfile).toMatchObject({
        studentNumber: studNumber,
        gradeLevel: 'FORM_3',
        scholarType: 'BOARDING',
        boardingHouse: 'Nyanga House',
        academicStatus: 'ACTIVE',
      });

      // 4. Duplicate studentNumber -> 409
      const dupNumRes = await usersPOST(
        new Request('http://localhost/api/admin/users', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            email: `dup.num.${ts}@edupulse.local`,
            name: 'Dup Number',
            role: 'STUDENT',
            password: 'Password123!',
            studentProfile: {
              studentNumber: studNumber,
              gradeLevel: 'FORM_3',
              scholarType: 'DAY',
            },
          }),
        })
      );
      expect(dupNumRes.status).toBe(409);

      // 5. Filter GET /api/admin/users by gradeLevel, scholarType, and studentNumber search
      const filteredRes = await usersGET(
        new Request(
          `http://localhost/api/admin/users?gradeLevel=FORM_3&scholarType=BOARDING&search=${encodeURIComponent(studNumber)}`,
          { headers: { cookie: adminCookie } }
        )
      );
      expect(filteredRes.status).toBe(200);
      const filteredJson = await filteredRes.json();
      expect(filteredJson.users.map((u: { id: string }) => u.id)).toEqual([
        profiledJson.user.id,
      ]);

      // 6. PATCH studentProfile on STUDENT
      const patchRes = await userPATCH(
        new Request(`http://localhost/api/admin/users/${profiledJson.user.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            studentProfile: {
              gradeLevel: 'FORM_4',
              boardingHouse: 'Matopos House',
            },
          }),
        }),
        { params: Promise.resolve({ userId: profiledJson.user.id }) }
      );
      expect(patchRes.status).toBe(200);
      const patchJson = await patchRes.json();
      expect(patchJson.user.studentProfile).toMatchObject({
        gradeLevel: 'FORM_4',
        boardingHouse: 'Matopos House',
        studentNumber: studNumber,
      });

      // 7. Reject PATCH studentProfile on non-STUDENT user (400)
      const teacher = await prisma.user.findUniqueOrThrow({
        where: { email: 'mr.moyo@edupulse.local' },
      });
      const badPatchRes = await userPATCH(
        new Request(`http://localhost/api/admin/users/${teacher.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            studentProfile: { gradeLevel: 'FORM_1' },
          }),
        }),
        { params: Promise.resolve({ userId: teacher.id }) }
      );
      expect(badPatchRes.status).toBe(400);
    });
  });

  describe('POST /api/admin/users/import', () => {
    it('supports dryRun preview, rejects atomic commit on any error (400), and commits valid batch with audit log', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const teacherCookie = await authCookie('mr.moyo@edupulse.local');
      const ts = Date.now();

      // RBAC check
      const unauth = await importUsersPOST(
        new Request('http://localhost/api/admin/users/import', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ csvText: 'a,b\n1,2', dryRun: true }),
        })
      );
      expect(unauth.status).toBe(401);

      const forbidden = await importUsersPOST(
        new Request('http://localhost/api/admin/users/import', {
          method: 'POST',
          headers: { cookie: teacherCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ csvText: 'a,b\n1,2', dryRun: true }),
        })
      );
      expect(forbidden.status).toBe(403);

      const header =
        'name,email,studentNumber,gradeLevel,scholarType,boardingHouse,guardianName,guardianEmail,guardianPhone,emergencyContact,password';
      const email1 = `import.one.${ts}@edupulse.local`;
      const email2 = `import.two.${ts}@edupulse.local`;
      const num1 = `ZIM-IMP1-${ts}`;
      const num2 = `ZIM-IMP2-${ts}`;

      // Partial invalid CSV
      const invalidCsv = [
        header,
        `Kudzai Test,${email1},${num1},FORM_1,DAY,,Grace Test,grace@zimmail.local,+263771000001,Grace (+263711000001),ImportPass123!`,
        `Bad Row,bad-email,${num2},INVALID_LEVEL,DAY,,,,,,`,
      ].join('\n');

      // dryRun: true returns preview + errors without writing
      const dryRes = await importUsersPOST(
        new Request('http://localhost/api/admin/users/import', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ csvText: invalidCsv, dryRun: true }),
        })
      );
      expect(dryRes.status).toBe(200);
      const dryJson = await dryRes.json();
      expect(dryJson.validCount).toBe(1);
      expect(dryJson.errors.length).toBeGreaterThan(0);
      expect(dryJson.previewRows).toHaveLength(1);
      expect(await prisma.user.findUnique({ where: { email: email1 } })).toBeNull();

      // dryRun: false with errors -> 400 and 0 rows created
      const failCommitRes = await importUsersPOST(
        new Request('http://localhost/api/admin/users/import', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ csvText: invalidCsv, dryRun: false }),
        })
      );
      expect(failCommitRes.status).toBe(400);
      expect(await prisma.user.findUnique({ where: { email: email1 } })).toBeNull();

      // Valid CSV commit
      const validCsv = [
        header,
        `Kudzai Test,${email1},${num1},FORM_1,DAY,,Grace Test,grace@zimmail.local,+263771000001,Grace (+263711000001),ImportPass123!`,
        `Rumbi Test,${email2},${num2},GRADE_5,BOARDING,Nyanga House,Peter Test,peter@zimmail.local,+263771000002,Peter (+263711000002),`,
      ].join('\n');

      const commitRes = await importUsersPOST(
        new Request('http://localhost/api/admin/users/import', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ csvText: validCsv, dryRun: false }),
        })
      );
      expect(commitRes.status).toBe(201);
      const commitJson = await commitRes.json();
      expect(commitJson.importedCount).toBe(2);
      expect(commitJson.users).toHaveLength(2);
      for (const u of commitJson.users) {
        createdUserIds.push(u.id);
      }

      const log = await prisma.auditLog.findFirst({
        where: { action: 'USERS_BULK_IMPORTED', createdAt: { gte: testStartTime } },
      });
      expect(log).not.toBeNull();
    });
  });

  describe('Classes, Courses Class Subjects & Placement API', () => {
    it('creates & updates SchoolClasses, links Class Subjects on /api/admin/courses, enforces placement rules & auto-enrolls compulsory subjects skipping conflicts', async () => {
      const adminCookie = await authCookie('admin@edupulse.local');
      const ts = Date.now();

      const activeTerm = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
      const mrMoyo = await prisma.user.findUniqueOrThrow({ where: { email: 'mr.moyo@edupulse.local' } });
      const mrsNcube = await prisma.user.findUniqueOrThrow({ where: { email: 'mrs.ncube@edupulse.local' } });

      // Create an inactive term for term-mismatch and TERM_INACTIVE tests
      const inactiveTerm = await prisma.term.create({
        data: {
          name: `Term 1 2027 Test ${ts}`,
          academicYear: 2027,
          termNumber: 9,
          startDate: new Date('2027-01-12T00:00:00.000Z'),
          endDate: new Date('2027-04-02T00:00:00.000Z'),
          isActive: false,
        },
      });
      createdTermIds.push(inactiveTerm.id);

      // 1. Create Primary & Secondary classes
      const primaryClassRes = await classesPOST(
        new Request('http://localhost/api/admin/classes', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            name: `Grade 5 West ${ts}`,
            level: 'GRADE_5',
            stream: 'West',
            termId: activeTerm.id,
            classTeacherId: mrMoyo.id,
            capacity: 2,
          }),
        })
      );
      expect(primaryClassRes.status).toBe(201);
      const { schoolClass: primaryClass } = await primaryClassRes.json();
      createdClassIds.push(primaryClass.id);
      expect(primaryClass.division).toBe('PRIMARY');

      const secondaryClassRes = await classesPOST(
        new Request('http://localhost/api/admin/classes', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            name: `Form 3B ${ts}`,
            level: 'FORM_3',
            stream: 'B',
            termId: activeTerm.id,
            classTeacherId: mrsNcube.id,
            capacity: 10,
          }),
        })
      );
      expect(secondaryClassRes.status).toBe(201);
      const { schoolClass: secondaryClass } = await secondaryClassRes.json();
      createdClassIds.push(secondaryClass.id);
      expect(secondaryClass.division).toBe('SECONDARY');

      const inactiveClassRes = await classesPOST(
        new Request('http://localhost/api/admin/classes', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            name: `Form 1 Future ${ts}`,
            level: 'FORM_1',
            stream: 'Future',
            termId: inactiveTerm.id,
            classTeacherId: mrsNcube.id,
            capacity: 30,
          }),
        })
      );
      expect(inactiveClassRes.status).toBe(201);
      const { schoolClass: inactiveClass } = await inactiveClassRes.json();
      createdClassIds.push(inactiveClass.id);

      // Verify CLASS_CREATED audit log
      const classCreatedLog = await prisma.auditLog.findFirst({
        where: { action: 'CLASS_CREATED', entityId: primaryClass.id },
      });
      expect(classCreatedLog).not.toBeNull();

      // 2. PATCH class: updating level re-derives division; shrinking below active count is blocked later
      const patchClassRes = await classPATCH(
        new Request(`http://localhost/api/admin/classes/${secondaryClass.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            level: 'GRADE_7',
            stream: 'North',
          }),
        }),
        { params: Promise.resolve({ classId: secondaryClass.id }) }
      );
      expect(patchClassRes.status).toBe(200);
      const patchedClassJson = await patchClassRes.json();
      expect(patchedClassJson.schoolClass.division).toBe('PRIMARY');
      expect(patchedClassJson.schoolClass.stream).toBe('North');

      // Switch back to FORM_3
      await classPATCH(
        new Request(`http://localhost/api/admin/classes/${secondaryClass.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ level: 'FORM_3', stream: 'B' }),
        }),
        { params: Promise.resolve({ classId: secondaryClass.id }) }
      );

      const classUpdatedLog = await prisma.auditLog.findFirst({
        where: { action: 'CLASS_UPDATED', entityId: secondaryClass.id },
      });
      expect(classUpdatedLog).not.toBeNull();

      // 3. Create Class Subjects via POST /api/admin/courses + verify term mismatch check
      const mismatchCourseRes = await coursesPOST(
        new Request('http://localhost/api/admin/courses', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            code: `MISMATCH-${ts}`,
            title: 'Mismatched Term Subject',
            department: 'Sciences',
            termId: activeTerm.id,
            teacherId: mrMoyo.id,
            schoolClassId: inactiveClass.id,
            subjectName: 'Physics',
            isCompulsory: true,
          }),
        })
      );
      expect(mismatchCourseRes.status).toBe(400);

      const compCourse1Res = await coursesPOST(
        new Request('http://localhost/api/admin/courses', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            code: `G5W-MATH-${ts}`,
            title: 'Grade 5 West Maths',
            department: 'Primary Core',
            termId: activeTerm.id,
            teacherId: mrMoyo.id,
            schoolClassId: primaryClass.id,
            subjectName: 'Mathematics',
            isCompulsory: true,
          }),
        })
      );
      expect(compCourse1Res.status).toBe(201);
      const { course: compCourse1 } = await compCourse1Res.json();
      createdCourseIds.push(compCourse1.id);
      expect(compCourse1.schoolClass).toMatchObject({ id: primaryClass.id, name: primaryClass.name });

      const compCourse2Res = await coursesPOST(
        new Request('http://localhost/api/admin/courses', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            code: `G5W-ENG-${ts}`,
            title: 'Grade 5 West English',
            department: 'Primary Core',
            termId: activeTerm.id,
            teacherId: mrsNcube.id,
            schoolClassId: primaryClass.id,
            subjectName: 'English',
            isCompulsory: true,
          }),
        })
      );
      expect(compCourse2Res.status).toBe(201);
      const { course: compCourse2 } = await compCourse2Res.json();
      createdCourseIds.push(compCourse2.id);

      const electiveCourseRes = await coursesPOST(
        new Request('http://localhost/api/admin/courses', {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({
            code: `G5W-ART-${ts}`,
            title: 'Grade 5 West Art',
            department: 'Arts',
            termId: activeTerm.id,
            teacherId: mrMoyo.id,
            schoolClassId: primaryClass.id,
            subjectName: 'Art',
            isCompulsory: false,
          }),
        })
      );
      expect(electiveCourseRes.status).toBe(201);
      const { course: electiveCourse } = await electiveCourseRes.json();
      createdCourseIds.push(electiveCourse.id);

      // Verify GET /api/admin/courses includes schoolClass summary
      const coursesListRes = await coursesGET(
        new Request(`http://localhost/api/admin/courses?termId=${activeTerm.id}`, {
          headers: { cookie: adminCookie },
        })
      );
      expect(coursesListRes.status).toBe(200);
      const coursesListJson = await coursesListRes.json();
      const fetchedComp1 = coursesListJson.courses.find(
        (c: { id: string }) => c.id === compCourse1.id
      );
      expect(fetchedComp1.schoolClass).toMatchObject({
        id: primaryClass.id,
        name: primaryClass.name,
        division: 'PRIMARY',
      });

      // 4. Create 3 test students (2 active, 1 suspended) + 1 existing external course for conflict test
      const [s1Res, s2Res, s3Res, suspendedRes] = await Promise.all([
        usersPOST(
          new Request('http://localhost/api/admin/users', {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({
              email: `place.s1.${ts}@edupulse.local`,
              name: 'Place Student 1',
              role: 'STUDENT',
              password: 'Password123!',
              studentProfile: {
                studentNumber: `ZIM-PL1-${ts}`,
                gradeLevel: 'GRADE_5',
                scholarType: 'DAY',
              },
            }),
          })
        ),
        usersPOST(
          new Request('http://localhost/api/admin/users', {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({
              email: `place.s2.${ts}@edupulse.local`,
              name: 'Place Student 2',
              role: 'STUDENT',
              password: 'Password123!',
              studentProfile: {
                studentNumber: `ZIM-PL2-${ts}`,
                gradeLevel: 'GRADE_5',
                scholarType: 'DAY',
              },
            }),
          })
        ),
        usersPOST(
          new Request('http://localhost/api/admin/users', {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({
              email: `place.s3.${ts}@edupulse.local`,
              name: 'Place Student 3',
              role: 'STUDENT',
              password: 'Password123!',
              studentProfile: {
                studentNumber: `ZIM-PL3-${ts}`,
                gradeLevel: 'GRADE_5',
                scholarType: 'DAY',
              },
            }),
          })
        ),
        usersPOST(
          new Request('http://localhost/api/admin/users', {
            method: 'POST',
            headers: { cookie: adminCookie, 'content-type': 'application/json' },
            body: JSON.stringify({
              email: `place.susp.${ts}@edupulse.local`,
              name: 'Suspended Student',
              role: 'STUDENT',
              password: 'Password123!',
              studentProfile: {
                studentNumber: `ZIM-PLS-${ts}`,
                gradeLevel: 'GRADE_5',
                scholarType: 'DAY',
                academicStatus: 'SUSPENDED',
              },
            }),
          })
        ),
      ]);
      const s1 = (await s1Res.json()).user;
      const s2 = (await s2Res.json()).user;
      const s3 = (await s3Res.json()).user;
      const sSuspended = (await suspendedRes.json()).user;
      createdUserIds.push(s1.id, s2.id, s3.id, sSuspended.id);

      // Schedule compCourse2 on Monday 08:00-09:00 in a room, and enroll s2 in another course at Monday 08:30-09:30 to trigger a partial timetable conflict!
      const room = await prisma.room.create({
        data: {
          code: `RM-PL-${ts}`,
          name: 'Placement Test Room',
          building: 'Block A',
          capacity: 30,
          isActive: true,
        },
      });
      createdRoomIds.push(room.id);

      const otherCourse = await prisma.course.create({
        data: {
          code: `CONFLICT-${ts}`,
          title: 'Conflicting Club',
          department: 'Clubs',
          description: '',
          termId: activeTerm.id,
          teacherId: mrMoyo.id,
          isCompulsory: false,
        },
      });
      createdCourseIds.push(otherCourse.id);

      const room2 = await prisma.room.create({
        data: {
          code: `RM-PL2-${ts}`,
          name: 'Placement Test Room 2',
          building: 'Block B',
          capacity: 30,
          isActive: true,
        },
      });
      createdRoomIds.push(room2.id);

      const slotComp2 = await prisma.scheduleSlot.create({
        data: {
          courseId: compCourse2.id,
          roomId: room.id,
          dayOfWeek: 1,
          startTime: '08:00',
          endTime: '09:00',
        },
      });
      const slotOther = await prisma.scheduleSlot.create({
        data: {
          courseId: otherCourse.id,
          roomId: room2.id,
          dayOfWeek: 1,
          startTime: '08:30',
          endTime: '09:30',
        },
      });
      createdSlotIds.push(slotComp2.id, slotOther.id);

      const conflictEnrollment = await prisma.enrollment.create({
        data: {
          courseId: otherCourse.id,
          studentId: s2.id,
          status: 'ACTIVE',
        },
      });
      createdEnrollmentIds.push(conflictEnrollment.id);

      // 5. Reject TERM_INACTIVE (409)
      const inactiveTermPlace = await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${inactiveClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [s1.id] }),
        }),
        { params: Promise.resolve({ classId: inactiveClass.id }) }
      );
      expect(inactiveTermPlace.status).toBe(409);
      expect((await inactiveTermPlace.json()).code).toBe('TERM_INACTIVE');

      // 6. Reject STUDENT_NOT_ACTIVE (409)
      const suspendedPlace = await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [sSuspended.id] }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      expect(suspendedPlace.status).toBe(409);
      expect((await suspendedPlace.json()).code).toBe('STUDENT_NOT_ACTIVE');

      // 7. Reject CLASS_CAPACITY_EXCEEDED (409) â€” capacity is 2, trying 3 students
      const capPlace = await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [s1.id, s2.id, s3.id] }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      expect(capPlace.status).toBe(409);
      expect((await capPlace.json()).code).toBe('CLASS_CAPACITY_EXCEEDED');

      // 8. Place s1 and s2 into primaryClass: s2 conflicts on compCourse2, s1 gets both compulsory courses, neither gets elective
      const placeRes = await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [s1.id, s2.id] }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      expect(placeRes.status).toBe(200);
      const placeJson = await placeRes.json();
      expect(placeJson.placedCount).toBe(2);
      expect(placeJson.skippedStudents).toHaveLength(1);
      expect(placeJson.skippedStudents[0]).toMatchObject({
        studentId: s2.id,
        courseId: compCourse2.id,
        code: 'SCHEDULE_CONFLICT',
      });
      expect(placeJson.enrollmentSummary.enrolledCount).toBe(3); // s1 in 2, s2 in 1
      expect(placeJson.enrollmentSummary.skippedCount).toBe(1);

      // Verify elective course was NOT auto-enrolled
      const electiveEnrollCount = await prisma.enrollment.count({
        where: { courseId: electiveCourse.id, status: 'ACTIVE' },
      });
      expect(electiveEnrollCount).toBe(0);

      // Verify CLASS_PLACEMENTS_UPDATED audit log
      const placeLog = await prisma.auditLog.findFirst({
        where: { action: 'CLASS_PLACEMENTS_UPDATED', entityId: primaryClass.id },
      });
      expect(placeLog).not.toBeNull();

      // 9. Transfer s1 in-place to secondaryClass (updates (studentId, termId) in-place)
      const transferRes = await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${secondaryClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [s1.id] }),
        }),
        { params: Promise.resolve({ classId: secondaryClass.id }) }
      );
      expect(transferRes.status).toBe(200);

      const s1Placements = await prisma.classPlacement.findMany({
        where: { studentId: s1.id, termId: activeTerm.id },
      });
      expect(s1Placements).toHaveLength(1);
      expect(s1Placements[0].schoolClassId).toBe(secondaryClass.id);

      // 10. Shrinking class capacity below active placements is rejected (409)
      const shrinkRes = await classPATCH(
        new Request(`http://localhost/api/admin/classes/${secondaryClass.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ capacity: 1 }),
        }),
        { params: Promise.resolve({ classId: secondaryClass.id }) }
      );
      expect(shrinkRes.status).toBe(200); // currently 1 active placement (s1)

      const overShrinkRes = await classPATCH(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ capacity: 1 }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      expect(overShrinkRes.status).toBe(200); // s2 is 1 active placement

      // Place s3 into primaryClass (capacity 1 -> 2 would exceed 1) -> 409
      const exceedShrunkCap = await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [s3.id] }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      expect(exceedShrunkCap.status).toBe(409);

      // Restore capacity to 2, place s3, then verify shrinking capacity to 1 returns 409
      await classPATCH(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ capacity: 2 }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      await classPlacePOST(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}/place`, {
          method: 'POST',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ studentIds: [s3.id] }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      const shrinkBelowRes = await classPATCH(
        new Request(`http://localhost/api/admin/classes/${primaryClass.id}`, {
          method: 'PATCH',
          headers: { cookie: adminCookie, 'content-type': 'application/json' },
          body: JSON.stringify({ capacity: 1 }),
        }),
        { params: Promise.resolve({ classId: primaryClass.id }) }
      );
      expect(shrinkBelowRes.status).toBe(409);
      expect((await shrinkBelowRes.json()).code).toBe('CLASS_CAPACITY_EXCEEDED');

      // 11. RBAC on classes & GET /api/admin/classes returns classes with placements & subjects
      const unauthClasses = await classesGET(new Request('http://localhost/api/admin/classes'));
      expect(unauthClasses.status).toBe(401);
      const teacherClasses = await classesGET(
        new Request('http://localhost/api/admin/classes', {
          headers: { cookie: await authCookie('mr.moyo@edupulse.local') },
        })
      );
      expect(teacherClasses.status).toBe(403);

      const classesListRes = await classesGET(
        new Request(`http://localhost/api/admin/classes?termId=${activeTerm.id}`, {
          headers: { cookie: adminCookie },
        })
      );
      expect(classesListRes.status).toBe(200);
      const classesListJson = await classesListRes.json();
      const fetchedPrimary = classesListJson.classes.find(
        (c: { id: string }) => c.id === primaryClass.id
      );
      expect(fetchedPrimary.placements).toHaveLength(2); // s2 and s3 in primaryClass
      expect(fetchedPrimary.subjects).toHaveLength(3);
    });
  });
});
