# EduPulse AI-Powered Smart Student Management System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build EduPulse, a local-first, production-grade AI-powered Smart Student Management System with strict 3-role RBAC (Admin, Teacher, Student), relational persistence, grounded AI insights/coaching, and realistic pre-seeded demo data.

**Architecture:** Unified Next.js (App Router, TypeScript, Tailwind CSS) monolith backed by Prisma ORM + SQLite (`prisma/dev.db`), HTTP-only signed JWT session cookies (`jose`) verified against the database on every request, deterministic server-side academic analytics (`studentMetrics.ts`), and a multi-provider AI service (`@google/genai` default, `openai` optional) with Zod-validated structured outputs cached in `AIInsight`.

**Tech Stack:** Next.js (App Router, TypeScript), Tailwind CSS, Prisma + SQLite, Zod, `bcryptjs`, `jose`, `@google/genai`, `openai`, Recharts, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-smart-student-management-design.md`

## Global Constraints

- Runs locally on Windows (Node.js v24, npm 12, Git) and starts with a single `npm run dev` after install, migrate, and seed.
- Zero external infrastructure dependencies locally: SQLite file DB at `prisma/dev.db` via Prisma with PostgreSQL-compatible schema types.
- Strict server-side 3-role RBAC (`ADMIN`, `TEACHER`, `STUDENT`): unauthorized requests return `401`, wrong role or non-owned resources return `403`.
- Admin explicitly cannot create, assign, view raw coursework submissions for, or grade assignments via UI or API.
- Real AI API calls only via `.env.local` (`GEMINI_API_KEY` and/or `OPENAI_API_KEY`, `AI_PROVIDER`); missing key returns `503` (`AI_NOT_CONFIGURED`) with an actionable UI banner—never fake/hardcoded AI responses.
- Consistent 0–100% grading scale (assignment-weighted within each course, equal-weighted across active-term courses); no 4.0 GPA or credits table.
- One active `Term` at a time; active dashboards/KPIs/AI scope to the active term; past/inactive terms are read-only for coursework and attendance.
- All state-changing admin, grading, and AI generation actions record an `AuditLog` entry.

## Review Focus

1. **Deactivated user with an unexpired JWT cookie:** A user logged in before `User.isActive` is set to `false` must still be rejected (`401`) by `requireSession()` (DB-backed check, not stateless JWT trust). *(Pinned in Task 2)*
2. **Zero-graded, zero-weight, or zero-attendance courses:** Must yield `null` averages/rates (never `NaN`/`Infinity`) and must not trigger false-positive Early Warning flags. *(Pinned in Task 3)*
3. **Markdown-fenced or schema-invalid AI JSON & missing keys:** AI layer must return `503` (`AI_NOT_CONFIGURED`) when no key is set, strip ```` ```json ```` fences before `JSON.parse`, and return `502` on Zod validation failure without overwriting cached `AIInsight` rows. *(Pinned in Task 4)*
4. **Inactive-term writes & active-teacher deactivation:** Writing assignments, grades, submissions, or attendance on an inactive term must return `409` (`TERM_INACTIVE`); deactivating a teacher who owns active-term courses must return `409` (`TEACHER_HAS_ACTIVE_COURSES`) until reassigned. *(Pinned in Tasks 5, 6, 7)*
5. **Re-enrolling a `DROPPED` student & attendance date normalization:** Re-enrolling a previously soft-dropped student must reactivate the existing row (`ACTIVE`, `droppedAt: null`) without violating `[courseId, studentId]`; attendance dates with timestamps must normalize to `YYYY-MM-DD` and upsert cleanly. *(Pinned in Tasks 5, 6)*

---

## File Structure Map

- **Database & Seed:** `prisma/schema.prisma`, `prisma/seed.ts`, `src/lib/db.ts`
- **Auth & Audit:** `src/lib/auth/session.ts`, `src/lib/auth/guards.ts`, `src/lib/audit.ts`, `src/middleware.ts`, `src/app/api/auth/{login,logout,me}/route.ts`
- **Analytics:** `src/lib/analytics/studentMetrics.ts`
- **AI Layer:** `src/lib/ai/errors.ts`, `src/lib/ai/schemas.ts`, `src/lib/ai/provider.ts`
- **Admin API:** `src/app/api/admin/{overview,users,terms,courses,enrollments,audit-logs}/route.ts`, `src/app/api/admin/users/[userId]/route.ts`, `src/app/api/admin/terms/[termId]/activate/route.ts`, `src/app/api/admin/courses/[courseId]/route.ts`, `src/app/api/admin/enrollments/[enrollmentId]/route.ts`, `src/app/api/admin/insights/school-summary/route.ts`
- **Teacher API:** `src/lib/teacher/guards.ts`, `src/app/api/teacher/courses/route.ts`, `src/app/api/teacher/courses/[courseId]/route.ts`, `src/app/api/teacher/courses/[courseId]/{assignments,attendance}/route.ts`, `src/app/api/teacher/courses/[courseId]/submissions/[assignmentId]/[studentId]/grade/route.ts`, `src/app/api/teacher/courses/[courseId]/ai/{early-warning,weak-spots,draft-feedback}/route.ts`
- **Student API:** `src/app/api/student/dashboard/route.ts`, `src/app/api/student/courses/[courseId]/route.ts`, `src/app/api/student/assignments/[assignmentId]/submit/route.ts`, `src/app/api/student/coach/{study-plan,chat}/route.ts`
- **UI Portals:** `src/components/{AppShell,AIErrorBanner}.tsx`, `src/app/login/page.tsx`, `src/app/admin/{layout,page,nav}.ts[x]`, `src/app/admin/{users,courses,audit-logs}/page.tsx`, `src/app/teacher/{layout,page}.tsx`, `src/app/teacher/courses/[courseId]/page.tsx`, `src/components/teacher/{AssignmentsTab,AttendanceTab,CourseInsightsTab,attendanceHelpers}.ts[x]`, `src/app/student/{layout,page}.tsx`, `src/app/student/courses/[courseId]/page.tsx`, `src/app/student/coach/page.tsx`
- **Tests:** `tests/db/seed.test.ts`, `tests/auth/auth.test.ts`, `tests/analytics/studentMetrics.test.ts`, `tests/ai/provider.test.ts`, `tests/api/{admin,teacher,student}.test.ts`, `tests/ui/{adminShell,teacherPortal}.test.ts`

---

### Task 1: Project Scaffolding, Prisma Schema & Idempotent Seed

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`, `.gitignore`
- Create: `prisma/schema.prisma`, `prisma/seed.ts`, `src/lib/db.ts`
- Test: `tests/db/seed.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `prisma: PrismaClient` (`src/lib/db.ts`)
  - `seedDatabase(db: PrismaClient): Promise<SeedSummary>` & `DEMO_PASSWORD: string` (`prisma/seed.ts`)
  - Prisma models & types: `User`, `Term`, `Course`, `Enrollment`, `Assignment`, `Submission`, `AttendanceRecord`, `AIInsight`, `StudyCoachMessage`, `AuditLog`

- [ ] **Step 1: Initialize Git repository and Next.js + Prisma + Vitest project**
  Initialize git (`git init`), create Next.js App Router TypeScript + Tailwind config, install runtime deps (`next`, `react`, `react-dom`, `@prisma/client`, `zod`, `bcryptjs`, `jose`, `@google/genai`, `openai`, `recharts`, `lucide-react`) and dev deps (`prisma`, `typescript`, `@types/node`, `@types/react`, `@types/bcryptjs`, `vitest`, `tsx`, `tailwindcss`, `@tailwindcss/postcss`). Create `.gitignore` (ignoring `node_modules`, `.next`, `.env.local`, `prisma/*.db*`) and `.env.example` with `DATABASE_URL="file:./dev.db"`, `JWT_SECRET`, `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL="gemini-2.5-flash"`, `OPENAI_API_KEY`, `OPENAI_MODEL="gpt-4o-mini"`, `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS="true"`.

- [ ] **Step 2: Author `prisma/schema.prisma` and `src/lib/db.ts` and run initial migration**
  Define all 10 models matching Spec §5.3 with SQLite datasource:
  - `User` (`role`: `"ADMIN" | "TEACHER" | "STUDENT"`, `isActive` default `true`, unique `email`)
  - `Term` (`isActive` default `false`)
  - `Course` (`@@unique([termId, code])`)
  - `Enrollment` (`status` default `"ACTIVE"`, `droppedAt`, `@@unique([courseId, studentId])`)
  - `Assignment` (`topic`, `maxScore`, `weight`, `dueDate`, `createdById`)
  - `Submission` (`status` default `"MISSING"`, `isLate` default `false`, `score`, `feedback`, `submittedAt`, `gradedAt`, `gradedById`, `@@unique([assignmentId, studentId])`)
  - `AttendanceRecord` (`date` as `String` `YYYY-MM-DD`, `status`, `note`, `recordedById`, `@@unique([courseId, studentId, date])`)
  - `AIInsight` (`scope`, `targetId`, `type`, `payloadJson`, `provider`, `model`, `generatedAt`, `createdById`)
  - `StudyCoachMessage` (`studentId`, `role`, `content`, `createdAt`)
  - `AuditLog` (`actorId`, `action`, `entityType`, `entityId`, `metadataJson`, `createdAt`)
  Run: `npx prisma migrate dev --name init`
  Expected: Migration applies cleanly and `prisma/dev.db` + Prisma Client are generated.

- [ ] **Step 3: Write the failing test `tests/db/seed.test.ts`**
```ts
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
```

- [ ] **Step 4: Run test to verify it fails**
  Run: `npx vitest run tests/db/seed.test.ts`
  Expected: FAIL because `prisma/seed.ts` does not export `seedDatabase` yet.

- [ ] **Step 5: Implement `seedDatabase(db: PrismaClient)` in `prisma/seed.ts`**
  Export `DEMO_PASSWORD = 'DemoPass123!'` and `seedDatabase(db: PrismaClient): Promise<SeedSummary>`. Seed idempotently (via `upsert` / deterministic keys):
  - Term `Fall 2026` (`isActive: true`)
  - 1 Admin (`admin@edupulse.local`), 2 Teachers (`prof.clarke@edupulse.local`, `prof.patel@edupulse.local`), 12 Students (`student1@edupulse.local` .. `student12@edupulse.local`)
  - 4 Courses across 2 departments (`CS-101`, `CS-204`, `MATH-110`, `DATA-105`), 3–4 assignments per course with varied topics/weights/past & upcoming due dates, and 3 weeks (15 weekday dates) of attendance records.
  - Deliberate personas: `student1` high achiever (92%+), `student2` slipping mid-term (>=15% drop + 2 missing past-due assignments), `student3` low attendance (<75% attendance + <68% average), `student4` borderline watch, plus varied realistic profiles for `student5`–`student12`.
  - Wire `package.json` `"prisma": { "seed": "tsx prisma/seed.ts" }` and execute `npx prisma db seed`.

- [ ] **Step 6: Run test to verify it passes**
  Run: `npx vitest run tests/db/seed.test.ts`
  Expected: PASS (2 tests passed).

- [ ] **Step 7: Commit**
```bash
git add .
git commit -m "chore: scaffold Next.js, Prisma SQLite schema, and idempotent demo seed"
```

---

### Task 2: Authentication, Session Cookies, RBAC Guards & Audit Helper

**Files:**
- Create: `src/lib/auth/session.ts`, `src/lib/auth/guards.ts`, `src/lib/audit.ts`, `src/middleware.ts`
- Create: `src/app/api/auth/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/auth/me/route.ts`
- Test: `tests/auth/auth.test.ts`

**Interfaces:**
- Consumes: `prisma` (`src/lib/db.ts`)
- Produces:
  - `SESSION_COOKIE_NAME = 'edupulse_session'`, `signSessionToken(payload: SessionPayload): Promise<string>`, `verifySessionToken(token: string): Promise<SessionPayload | null>`, `setSessionCookie(res: NextResponse, token: string): void`, `clearSessionCookie(res: NextResponse): void` (`src/lib/auth/session.ts`)
  - `Role = 'ADMIN' | 'TEACHER' | 'STUDENT'`, `AuthUser`, `AuthError` (`status: 401 | 403`, `code: string`), `requireSession(req?: Request): Promise<AuthUser>`, `requireRole(allowed: Role[], req?: Request): Promise<AuthUser>`, `handleApiError(err: unknown): NextResponse` (`src/lib/auth/guards.ts`)
  - `writeAuditLog(input: { actorId: string; action: string; entityType: string; entityId: string; metadata?: Record<string, unknown> }): Promise<void>` (`src/lib/audit.ts`)

- [ ] **Step 1: Write the failing test `tests/auth/auth.test.ts`**
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase, DEMO_PASSWORD } from '../../prisma/seed';
import { POST as loginPOST } from '@/app/api/auth/login/route';
import { GET as meGET } from '@/app/api/auth/me/route';
import { requireSession, requireRole } from '@/lib/auth/guards';
import { SESSION_COOKIE_NAME, signSessionToken } from '@/lib/auth/session';

describe('Auth & RBAC guards', () => {
  beforeAll(async () => { await seedDatabase(prisma); });

  it('logs in with valid credentials, sets HttpOnly SameSite=Lax cookie, and writes audit log', async () => {
    const req = new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@edupulse.local', password: DEMO_PASSWORD }),
    });
    const res = await loginPOST(req);
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('httponly');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');

    const log = await prisma.auditLog.findFirst({ where: { action: 'USER_LOGIN' }, orderBy: { createdAt: 'desc' } });
    expect(log).not.toBeNull();
  });

  it('rejects wrong password with 401 and returns sanitized profile on /api/auth/me', async () => {
    const badReq = new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@edupulse.local', password: 'wrong' }),
    });
    expect((await loginPOST(badReq)).status).toBe(401);

    const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@edupulse.local' } });
    const token = await signSessionToken({ userId: admin.id, role: 'ADMIN' });
    const meReq = new Request('http://localhost/api/auth/me', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    const meRes = await meGET(meReq);
    expect(meRes.status).toBe(200);
    const body = await meRes.json();
    expect(body.user.email).toBe('admin@edupulse.local');
    expect(body.user.passwordHash).toBeUndefined();
  });

  it('[Review Focus #1] rejects a valid JWT cookie if the user was subsequently deactivated', async () => {
    const student = await prisma.user.findUniqueOrThrow({ where: { email: 'student12@edupulse.local' } });
    const token = await signSessionToken({ userId: student.id, role: 'STUDENT' });
    await prisma.user.update({ where: { id: student.id }, data: { isActive: false } });
    try {
      const req = new Request('http://localhost/api/auth/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      });
      await expect(requireSession(req)).rejects.toMatchObject({ status: 401 });
    } finally {
      await prisma.user.update({ where: { id: student.id }, data: { isActive: true } });
    }
  });

  it('returns 403 when role does not match requireRole', async () => {
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'prof.clarke@edupulse.local' } });
    const token = await signSessionToken({ userId: teacher.id, role: 'TEACHER' });
    const req = new Request('http://localhost/api/admin/overview', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    await expect(requireRole(['ADMIN'], req)).rejects.toMatchObject({ status: 403 });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/auth/auth.test.ts`
  Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement session, guards, audit helper, auth routes, and middleware**
  - `src/lib/auth/session.ts`: HS256 JWT via `jose` (`JWT_SECRET` env var with local dev fallback warning), cookie helper (`HttpOnly`, `SameSite=Lax`, `Path=/`, 7-day expiry).
  - `src/lib/auth/guards.ts`: `requireSession(req?)` extracts token from `req` Cookie header (or Next `cookies()`), verifies JWT, fetches `User` from Prisma, and throws `AuthError(401)` if missing or `!user.isActive`. `requireRole(allowed, req?)` throws `AuthError(403)` if `!allowed.includes(user.role)`. `handleApiError(err)` maps `AuthError`, `ZodError` (`400`), `AIConfigError` (`503`), `AIProviderError` (`502`), and custom domain conflict errors (`409`) to JSON responses.
  - `src/lib/audit.ts`: `writeAuditLog` persists `AuditLog` with `JSON.stringify(metadata ?? {})`.
  - `src/app/api/auth/{login,logout,me}/route.ts`: Zod-validated login checking `isActive` & `bcryptjs.compare`, logout clearing cookie, `/me` returning `{ user }`.
  - `src/middleware.ts`: Redirects unauthenticated browser requests on `/admin/*`, `/teacher/*`, `/student/*` to `/login`, and redirects mismatched roles to their home portal (`/admin`, `/teacher`, `/student`).

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/auth/auth.test.ts`
  Expected: PASS (4 tests passed).

- [ ] **Step 5: Commit**
```bash
git add src/lib/auth src/lib/audit.ts src/middleware.ts src/app/api/auth tests/auth/auth.test.ts
git commit -m "feat: add JWT cookie auth, DB-verified RBAC guards, middleware, and audit logging"
```

---

### Task 3: Deterministic Academic Analytics & Target-Grade Math

**Files:**
- Create: `src/lib/analytics/studentMetrics.ts`
- Test: `tests/analytics/studentMetrics.test.ts`

**Interfaces:**
- Consumes: `prisma` (`src/lib/db.ts`)
- Produces (`src/lib/analytics/studentMetrics.ts`):
  - `RISK_THRESHOLDS = { minAveragePct: 70, minAttendancePct: 80, minMissingPastDue: 2, maxDropPct: 12 }`
  - `computeCourseMetrics(courseId: string, now?: Date): Promise<CourseStudentMetric[]>`
  - `computeCourseWeakSpots(courseId: string, now?: Date): Promise<CourseWeakSpotMetrics>`
  - `computeStudentProgressSnapshot(studentId: string, now?: Date): Promise<StudentProgressSnapshot>`
  - `computeSchoolAggregateMetrics(now?: Date): Promise<SchoolAggregateMetrics>`
  - `calculateTargetGradeFeasibility(state: { earnedWeightedPoints: number; completedWeight: number; remainingWeight: number }, targets?: number[]): TargetFeasibility[]`

- [ ] **Step 1: Write the failing test `tests/analytics/studentMetrics.test.ts`**
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../../prisma/seed';
import {
  computeCourseMetrics,
  computeSchoolAggregateMetrics,
  calculateTargetGradeFeasibility,
} from '@/lib/analytics/studentMetrics';

describe('studentMetrics analytics', () => {
  beforeAll(async () => { await seedDatabase(prisma); });

  it('flags seeded at-risk students with accurate deterministic metrics and excludes dropped/inactive students', async () => {
    const cs101 = await prisma.course.findFirstOrThrow({ where: { code: 'CS-101' } });
    const metrics = await computeCourseMetrics(cs101.id);
    const flagged = metrics.filter((m) => m.riskFlags.length > 0);
    expect(flagged.length).toBeGreaterThanOrEqual(2);
    for (const row of flagged) {
      expect(['HIGH', 'MEDIUM', 'WATCH']).toContain(row.riskLevel);
    }
  });

  it('[Review Focus #2] returns null averages and zero risk flags when a course has no graded work or attendance', async () => {
    const term = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const teacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER' } });
    const student = await prisma.user.findFirstOrThrow({ where: { role: 'STUDENT' } });
    const emptyCourse = await prisma.course.create({
      data: { code: 'EMPTY-101', title: 'Empty', department: 'Test', description: 'None', termId: term.id, teacherId: teacher.id },
    });
    await prisma.enrollment.create({ data: { courseId: emptyCourse.id, studentId: student.id, status: 'ACTIVE' } });
    try {
      const [row] = await computeCourseMetrics(emptyCourse.id);
      expect(row.effectiveAverage).toBeNull();
      expect(row.attendanceRate).toBeNull();
      expect(row.recentDelta).toBeNull();
      expect(row.riskFlags).toEqual([]);
      expect(row.riskLevel).toBe('NONE');
    } finally {
      await prisma.enrollment.deleteMany({ where: { courseId: emptyCourse.id } });
      await prisma.course.delete({ where: { id: emptyCourse.id } });
    }
  });

  it('computes exact target-grade feasibility math for Study Coach grounding', () => {
    const targets = calculateTargetGradeFeasibility({ earnedWeightedPoints: 42, completedWeight: 60, remainingWeight: 40 }, [80, 90]);
    expect(targets[0]).toMatchObject({ targetPct: 80, requiredAvgOnRemainingPct: 95, isAchievable: true });
    expect(targets[1]).toMatchObject({ targetPct: 90, requiredAvgOnRemainingPct: 120, isAchievable: false });
  });

  it('aggregates school metrics strictly for active term with zero individual submission content', async () => {
    const agg = await computeSchoolAggregateMetrics();
    expect(agg.termName).toBe('Fall 2026');
    expect(agg.activeCourseCount).toBe(4);
    expect(agg.departments.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(agg)).not.toContain('passwordHash');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/analytics/studentMetrics.test.ts`
  Expected: FAIL with missing module `@/lib/analytics/studentMetrics`.

- [ ] **Step 3: Implement `src/lib/analytics/studentMetrics.ts`**
  - Filter to `Enrollment.status === 'ACTIVE'` and `student.isActive === true`; for student/school summaries filter to `Course.term.isActive === true`.
  - **Weighted Effective Average:** For each assignment with `weight > 0 && maxScore > 0`:
    - If `Submission.status === 'GRADED'` and `score !== null`: include `(score / maxScore) * 100 * weight` in numerator and `weight` in denominator.
    - Else if `dueDate < now` and (`!submission` or `submission.status === 'MISSING'`): include `0` in numerator and `weight` in denominator, and increment `missingPastDueCount`.
    - Ungraded `SUBMITTED` items are excluded from completed weight until graded.
    - If completed weight `=== 0`, return `null`.
  - **Recent Delta:** Sort graded submissions by `dueDate` asc; if `>= 2`, compare latest percentage vs average of prior graded percentages (up to prior 2 items); `recentDelta = round1(latest - priorAvg)`.
  - **Attendance Rate:** `(PRESENT + 0.5 * LATE + EXCUSED) / totalRecorded * 100`; `null` if `totalRecorded === 0`.
  - **Risk Flags & Level:** Flag `LOW_AVERAGE` (`< 70`), `LOW_ATTENDANCE` (`< 80`), `MISSING_WORK` (`>= 2`), `SCORE_DROP` (`<= -12`). Level: `HIGH` if `flags.length >= 2` or `(effectiveAverage !== null && effectiveAverage < 60)`; `MEDIUM` if `flags` includes `LOW_AVERAGE`/`LOW_ATTENDANCE`/`MISSING_WORK`; `WATCH` if only `SCORE_DROP`; `NONE` otherwise.
  - Export `calculateTargetGradeFeasibility`, `computeCourseWeakSpots` (grouped by `Assignment.topic` sorted by lowest average), `computeStudentProgressSnapshot`, and `computeSchoolAggregateMetrics`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/analytics/studentMetrics.test.ts`
  Expected: PASS (4 tests passed).

- [ ] **Step 5: Commit**
```bash
git add src/lib/analytics/studentMetrics.ts tests/analytics/studentMetrics.test.ts
git commit -m "feat: add deterministic academic analytics, risk detection, and target-grade math"
```

---

### Task 4: Multi-Provider AI Layer (`@google/genai` + `openai`) & Zod Schemas

**Files:**
- Create: `src/lib/ai/errors.ts`, `src/lib/ai/schemas.ts`, `src/lib/ai/provider.ts`
- Test: `tests/ai/provider.test.ts`

**Interfaces:**
- Consumes: `@google/genai`, `openai`, `zod`
- Produces:
  - `AIConfigError` (`status: 503`, `code: 'AI_NOT_CONFIGURED'`), `AIProviderError` (`status: 502`, `code: 'AI_PROVIDER_ERROR'`) (`src/lib/ai/errors.ts`)
  - `EarlyWarningReportSchema`, `ClassWeakSpotsSchema`, `StudyPlanSchema`, `SchoolSummarySchema`, `FeedbackDraftSchema` (`src/lib/ai/schemas.ts`)
  - `AIProvider`, `createAIProvider(env?: NodeJS.ProcessEnv, clients?: MockClients): AIProvider`, `getAIProvider(): AIProvider`, `stripJsonFences(raw: string): string` (`src/lib/ai/provider.ts`)

- [ ] **Step 1: Write the failing test `tests/ai/provider.test.ts`**
```ts
import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { createAIProvider } from '@/lib/ai/provider';
import { AIConfigError, AIProviderError } from '@/lib/ai/errors';

const SampleSchema = z.object({ summary: z.string(), items: z.array(z.string()) });

describe('AIProvider layer', () => {
  it('[Review Focus #3] throws AIConfigError (503) when no API key is configured', () => {
    expect(() => createAIProvider({})).toThrowError(AIConfigError);
    try { createAIProvider({}); } catch (e: unknown) {
      expect((e as AIConfigError).status).toBe(503);
      expect((e as AIConfigError).code).toBe('AI_NOT_CONFIGURED');
    }
  });

  it('[Review Focus #3] strips markdown JSON fences and validates structured output with Zod', async () => {
    const fakeGemini = {
      models: {
        generateContent: vi.fn().mockResolvedValue({
          text: '```json\n{"summary":"All good","items":["Recursion"]}\n```',
        }),
      },
    };
    const provider = createAIProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'test-key' }, { gemini: fakeGemini as never });
    const parsed = await provider.generateStructuredJSON({
      systemPrompt: 'Return JSON',
      userPrompt: 'Analyze',
      schema: SampleSchema,
    });
    expect(parsed).toEqual({ summary: 'All good', items: ['Recursion'] });
    expect(provider.providerName).toBe('gemini');
  });

  it('[Review Focus #3] throws AIProviderError (502) on malformed JSON or schema mismatch', async () => {
    const fakeOpenAI = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: '{"summary": 123}' } }],
          }),
        },
      },
    };
    const provider = createAIProvider({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test-key' }, { openai: fakeOpenAI as never });
    await expect(
      provider.generateStructuredJSON({ systemPrompt: 'Return JSON', userPrompt: 'Analyze', schema: SampleSchema })
    ).rejects.toBeInstanceOf(AIProviderError);
  });

  it('auto-detects openai when only OPENAI_API_KEY is present and supports chat responses', async () => {
    const fakeOpenAI = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue({
            choices: [{ message: { content: 'Focus on Recursion this week.' } }],
          }),
        },
      },
    };
    const provider = createAIProvider({ OPENAI_API_KEY: 'test-key' }, { openai: fakeOpenAI as never });
    expect(provider.providerName).toBe('openai');
    const reply = await provider.generateChatResponse({
      systemPrompt: 'Coach',
      history: [{ role: 'USER', content: 'Hi' }],
      userMessage: 'What next?',
    });
    expect(reply).toBe('Focus on Recursion this week.');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ai/provider.test.ts`
  Expected: FAIL with missing module errors.

- [ ] **Step 3: Implement `src/lib/ai/errors.ts`, `src/lib/ai/schemas.ts`, and `src/lib/ai/provider.ts`**
  - Gemini adapter uses `new GoogleGenAI({ apiKey })` and `ai.models.generateContent({ model, contents, config: { systemInstruction, responseMimeType: 'application/json' } })` for structured JSON (default `gemini-2.5-flash`) and `contents` array (`role: 'user' | 'model'`) for chat.
  - OpenAI adapter uses `new OpenAI({ apiKey })` and `chat.completions.create({ model, response_format: { type: 'json_object' }, messages })` (default `gpt-4o-mini`).
  - `stripJsonFences` trims whitespace and strips optional ```` ```json ```` / ```` ``` ```` wrappers before `JSON.parse` + `schema.safeParse`.
  - Define concrete Zod schemas in `src/lib/ai/schemas.ts` for `EarlyWarningReportSchema`, `ClassWeakSpotsSchema`, `StudyPlanSchema`, `SchoolSummarySchema`, and `FeedbackDraftSchema`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/ai/provider.test.ts`
  Expected: PASS (4 tests passed).

- [ ] **Step 5: Commit**
```bash
git add src/lib/ai tests/ai/provider.test.ts
git commit -m "feat: add multi-provider Gemini and OpenAI AI service with Zod validation"
```

---

### Task 5: Admin Operations & School-Wide AI Insights API

**Files:**
- Create: `src/app/api/admin/overview/route.ts`, `src/app/api/admin/users/route.ts`, `src/app/api/admin/users/[userId]/route.ts`, `src/app/api/admin/terms/route.ts`, `src/app/api/admin/terms/[termId]/activate/route.ts`, `src/app/api/admin/courses/route.ts`, `src/app/api/admin/courses/[courseId]/route.ts`, `src/app/api/admin/enrollments/route.ts`, `src/app/api/admin/enrollments/[enrollmentId]/route.ts`, `src/app/api/admin/audit-logs/route.ts`, `src/app/api/admin/insights/school-summary/route.ts`
- Test: `tests/api/admin.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `handleApiError`, `writeAuditLog`, `computeSchoolAggregateMetrics`, `getAIProvider`, `SchoolSummarySchema`
- Produces: REST API `/api/admin/*` endpoints enforcing `ADMIN`-only access and audit logging.

- [ ] **Step 1: Write the failing test `tests/api/admin.test.ts`**
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../../prisma/seed';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import { GET as overviewGET } from '@/app/api/admin/overview/route';
import { PATCH as userPATCH } from '@/app/api/admin/users/[userId]/route';
import { POST as enrollPOST } from '@/app/api/admin/enrollments/route';
import { DELETE as enrollDELETE } from '@/app/api/admin/enrollments/[enrollmentId]/route';
import { POST as activateTermPOST } from '@/app/api/admin/terms/[termId]/activate/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Admin API', () => {
  beforeAll(async () => { await seedDatabase(prisma); });

  it('rejects TEACHER and STUDENT with 403 and returns active-term KPIs for ADMIN', async () => {
    const tReq = new Request('http://localhost/api/admin/overview', { headers: { cookie: await authCookie('prof.clarke@edupulse.local') } });
    expect((await overviewGET(tReq)).status).toBe(403);

    const aReq = new Request('http://localhost/api/admin/overview', { headers: { cookie: await authCookie('admin@edupulse.local') } });
    const res = await overviewGET(aReq);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.kpis.activeCourseCount).toBe(4);
  });

  it('[Review Focus #4] blocks deactivating a teacher who owns active-term courses with 409', async () => {
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'prof.clarke@edupulse.local' } });
    const req = new Request(`http://localhost/api/admin/users/${teacher.id}`, {
      method: 'PATCH',
      headers: { cookie: await authCookie('admin@edupulse.local'), 'content-type': 'application/json' },
      body: JSON.stringify({ isActive: false }),
    });
    const res = await userPATCH(req, { params: Promise.resolve({ userId: teacher.id }) });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('TEACHER_HAS_ACTIVE_COURSES');
  });

  it('[Review Focus #5] soft-drops enrollment preserving submissions and reactivates on re-enroll', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const enrollment = await prisma.enrollment.findFirstOrThrow({ where: { status: 'ACTIVE' } });
    const delRes = await enrollDELETE(
      new Request(`http://localhost/api/admin/enrollments/${enrollment.id}`, { method: 'DELETE', headers: { cookie: adminCookie } }),
      { params: Promise.resolve({ enrollmentId: enrollment.id }) }
    );
    expect(delRes.status).toBe(200);
    const dropped = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(dropped.status).toBe('DROPPED');

    const reEnrollRes = await enrollPOST(
      new Request('http://localhost/api/admin/enrollments', {
        method: 'POST',
        headers: { cookie: adminCookie, 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: enrollment.courseId, studentId: enrollment.studentId }),
      })
    );
    expect(reEnrollRes.status).toBe(200);
    const active = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(active.status).toBe('ACTIVE');
    expect(active.droppedAt).toBeNull();
  });

  it('activates a term transactionally keeping exactly one active term', async () => {
    const adminCookie = await authCookie('admin@edupulse.local');
    const orig = await prisma.term.findFirstOrThrow({ where: { isActive: true } });
    const next = await prisma.term.create({
      data: { name: 'Winter 2027', startDate: new Date('2027-01-10'), endDate: new Date('2027-05-10'), isActive: false },
    });
    try {
      const res = await activateTermPOST(
        new Request(`http://localhost/api/admin/terms/${next.id}/activate`, { method: 'POST', headers: { cookie: adminCookie } }),
        { params: Promise.resolve({ termId: next.id }) }
      );
      expect(res.status).toBe(200);
      expect(await prisma.term.count({ where: { isActive: true } })).toBe(1);
    } finally {
      await activateTermPOST(
        new Request(`http://localhost/api/admin/terms/${orig.id}/activate`, { method: 'POST', headers: { cookie: adminCookie } }),
        { params: Promise.resolve({ termId: orig.id }) }
      );
      await prisma.term.delete({ where: { id: next.id } });
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/admin.test.ts`
  Expected: FAIL with missing route files.

- [ ] **Step 3: Implement all `/api/admin/*` routes**
  - Enforce `await requireRole(['ADMIN'], req)` on every route and validate request bodies with Zod.
  - `PATCH /api/admin/users/[userId]`: when `isActive === false` and target user is a `TEACHER` with any course in an active term, return `409` `{ code: 'TEACHER_HAS_ACTIVE_COURSES' }`. Block Admin from deactivating themselves (`400`).
  - `POST /api/admin/terms/[termId]/activate`: `prisma.$transaction` setting all other terms `isActive: false` and target term `isActive: true`.
  - `POST /api/admin/enrollments`: verify target user has role `STUDENT`; `upsert` by `[courseId, studentId]` setting `status: 'ACTIVE', droppedAt: null`. `DELETE /api/admin/enrollments/[enrollmentId]` updates `status: 'DROPPED', droppedAt: new Date()`.
  - `POST /api/admin/insights/school-summary`: calls `computeSchoolAggregateMetrics()` (never queries `Submission.content`), calls `getAIProvider().generateStructuredJSON(..., SchoolSummarySchema)`, saves `AIInsight` (`scope: 'SCHOOL', targetId: activeTerm.id, type: 'SCHOOL_SUMMARY'`), writes `AuditLog`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/admin.test.ts`
  Expected: PASS (4 tests passed).

- [ ] **Step 5: Commit**
```bash
git add src/app/api/admin tests/api/admin.test.ts
git commit -m "feat: implement Admin operations, enrollment lifecycle, and school AI insights API"
```

---

### Task 6: Teacher Classroom API (Assignments, Grading, Attendance & Teacher AI)

**Files:**
- Create: `src/lib/teacher/guards.ts`
- Create: `src/app/api/teacher/courses/route.ts`, `src/app/api/teacher/courses/[courseId]/route.ts`, `src/app/api/teacher/courses/[courseId]/assignments/route.ts`, `src/app/api/teacher/courses/[courseId]/submissions/[assignmentId]/[studentId]/grade/route.ts`, `src/app/api/teacher/courses/[courseId]/attendance/route.ts`, `src/app/api/teacher/courses/[courseId]/ai/early-warning/route.ts`, `src/app/api/teacher/courses/[courseId]/ai/weak-spots/route.ts`, `src/app/api/teacher/courses/[courseId]/ai/draft-feedback/route.ts`
- Test: `tests/api/teacher.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `handleApiError`, `writeAuditLog`, `computeCourseMetrics`, `computeCourseWeakSpots`, `getAIProvider`, `EarlyWarningReportSchema`, `ClassWeakSpotsSchema`, `FeedbackDraftSchema`
- Produces:
  - `requireOwnedCourse(courseId: string, teacherId: string, opts?: { requireActiveTerm?: boolean })` (`src/lib/teacher/guards.ts`)
  - REST API `/api/teacher/*` enforcing `TEACHER` role, course ownership, and active-term write locks.

- [ ] **Step 1: Write the failing test `tests/api/teacher.test.ts`**
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../../prisma/seed';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import { POST as createAssignmentPOST } from '@/app/api/teacher/courses/[courseId]/assignments/route';
import { PUT as gradePUT } from '@/app/api/teacher/courses/[courseId]/submissions/[assignmentId]/[studentId]/grade/route';
import { PUT as attendancePUT } from '@/app/api/teacher/courses/[courseId]/attendance/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Teacher API', () => {
  beforeAll(async () => { await seedDatabase(prisma); });

  it('blocks ADMIN and non-owner TEACHER with 403 on assignment creation', async () => {
    const cs101 = await prisma.course.findFirstOrThrow({ where: { code: 'CS-101' }, include: { teacher: true } });
    const otherTeacher = await prisma.user.findFirstOrThrow({ where: { role: 'TEACHER', id: { not: cs101.teacherId } } });

    const payload = JSON.stringify({ title: 'Quiz X', description: 'Desc', topic: 'Graphs', maxScore: 100, weight: 10, dueDate: '2026-12-10T23:59:00Z' });
    const adminRes = await createAssignmentPOST(
      new Request(`http://localhost/api/teacher/courses/${cs101.id}/assignments`, { method: 'POST', headers: { cookie: await authCookie('admin@edupulse.local'), 'content-type': 'application/json' }, body: payload }),
      { params: Promise.resolve({ courseId: cs101.id }) }
    );
    expect(adminRes.status).toBe(403);

    const otherRes = await createAssignmentPOST(
      new Request(`http://localhost/api/teacher/courses/${cs101.id}/assignments`, { method: 'POST', headers: { cookie: await authCookie(otherTeacher.email), 'content-type': 'application/json' }, body: payload }),
      { params: Promise.resolve({ courseId: cs101.id }) }
    );
    expect(otherRes.status).toBe(403);
  });

  it('grades an unsubmitted MISSING assignment directly and supports re-grading', async () => {
    const cs101 = await prisma.course.findFirstOrThrow({ where: { code: 'CS-101' }, include: { teacher: true } });
    const assignment = await prisma.assignment.findFirstOrThrow({ where: { courseId: cs101.id } });
    const enrollment = await prisma.enrollment.findFirstOrThrow({ where: { courseId: cs101.id, status: 'ACTIVE' } });
    const cookie = await authCookie(cs101.teacher.email);

    const first = await gradePUT(
      new Request('http://localhost/grade', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ score: 0, feedback: 'Past due missing.' }) }),
      { params: Promise.resolve({ courseId: cs101.id, assignmentId: assignment.id, studentId: enrollment.studentId }) }
    );
    expect(first.status).toBe(200);
    const regrade = await gradePUT(
      new Request('http://localhost/grade', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ score: 85, feedback: 'Late credit applied.' }) }),
      { params: Promise.resolve({ courseId: cs101.id, assignmentId: assignment.id, studentId: enrollment.studentId }) }
    );
    expect(regrade.status).toBe(200);
    expect((await regrade.json()).submission.score).toBe(85);
  });

  it('[Review Focus #5] normalizes attendance timestamps to YYYY-MM-DD and upserts cleanly', async () => {
    const cs101 = await prisma.course.findFirstOrThrow({ where: { code: 'CS-101' }, include: { teacher: true } });
    const enrollment = await prisma.enrollment.findFirstOrThrow({ where: { courseId: cs101.id, status: 'ACTIVE' } });
    const cookie = await authCookie(cs101.teacher.email);

    const r1 = await attendancePUT(
      new Request('http://localhost/att', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ date: '2026-11-26T09:15:00Z', records: [{ studentId: enrollment.studentId, status: 'LATE' }] }) }),
      { params: Promise.resolve({ courseId: cs101.id }) }
    );
    const r2 = await attendancePUT(
      new Request('http://localhost/att', { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ date: '2026-11-26', records: [{ studentId: enrollment.studentId, status: 'PRESENT' }] }) }),
      { params: Promise.resolve({ courseId: cs101.id }) }
    );
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const count = await prisma.attendanceRecord.count({ where: { courseId: cs101.id, studentId: enrollment.studentId, date: '2026-11-26' } });
    expect(count).toBe(1);
  });

  it('[Review Focus #4] blocks writes on inactive-term courses with 409 TERM_INACTIVE', async () => {
    const teacher = await prisma.user.findUniqueOrThrow({ where: { email: 'prof.clarke@edupulse.local' } });
    const pastTerm = await prisma.term.create({ data: { name: 'Archive 2025', startDate: new Date('2025-01-01'), endDate: new Date('2025-05-01'), isActive: false } });
    const oldCourse = await prisma.course.create({ data: { code: 'OLD-1', title: 'Old', department: 'CS', description: 'Old', termId: pastTerm.id, teacherId: teacher.id } });
    try {
      const res = await createAssignmentPOST(
        new Request(`http://localhost/api/teacher/courses/${oldCourse.id}/assignments`, {
          method: 'POST',
          headers: { cookie: await authCookie(teacher.email), 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'Blocked', description: 'Desc', topic: 'T', maxScore: 100, weight: 10, dueDate: '2025-02-01T00:00:00Z' }),
        }),
        { params: Promise.resolve({ courseId: oldCourse.id }) }
      );
      expect(res.status).toBe(409);
      expect((await res.json()).code).toBe('TERM_INACTIVE');
    } finally {
      await prisma.course.delete({ where: { id: oldCourse.id } });
      await prisma.term.delete({ where: { id: pastTerm.id } });
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/teacher.test.ts`
  Expected: FAIL with missing route files.

- [ ] **Step 3: Implement `src/lib/teacher/guards.ts` and all `/api/teacher/*` routes**
  - `requireOwnedCourse(courseId, teacherId, { requireActiveTerm })` verifies course exists (`404`), `course.teacherId === teacherId` (`403`), and if `requireActiveTerm` is true verifies `course.term.isActive` (`409 TERM_INACTIVE`).
  - `PUT .../grade`: validates `0 <= score <= assignment.maxScore`, verifies student has an `ACTIVE` enrollment in `courseId`, upserts `Submission` (`status: 'GRADED', score, feedback, gradedAt: now, gradedById: teacher.id`), writes `SUBMISSION_GRADED` audit log.
  - `PUT .../attendance`: normalizes `date` via `date.slice(0, 10)` validated against `/^\d{4}-\d{2}-\d{2}$/`, runs transactional upsert for all records, writes `ATTENDANCE_RECORDED` audit log.
  - Teacher AI routes:
    - `early-warning`: feeds `computeCourseMetrics(courseId)` into `getAIProvider().generateStructuredJSON(..., EarlyWarningReportSchema)`, stores in `AIInsight` (`scope: 'COURSE', type: 'EARLY_WARNING'`), writes `AuditLog`.
    - `weak-spots`: feeds `computeCourseWeakSpots(courseId)` into `ClassWeakSpotsSchema`, stores in `AIInsight` (`type: 'CLASS_WEAK_SPOTS'`).
    - `draft-feedback`: feeds assignment prompt/topic/maxScore + submission content + optional score/notes into `FeedbackDraftSchema` and returns draft without persisting grade.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/teacher.test.ts`
  Expected: PASS (4 tests passed).

- [ ] **Step 5: Commit**
```bash
git add src/lib/teacher src/app/api/teacher tests/api/teacher.test.ts
git commit -m "feat: implement Teacher classroom, grading, attendance, and AI insight endpoints"
```

---

### Task 7: Student Progress, Submissions & AI Personal Study Coach API

**Files:**
- Create: `src/app/api/student/dashboard/route.ts`, `src/app/api/student/courses/[courseId]/route.ts`, `src/app/api/student/assignments/[assignmentId]/submit/route.ts`, `src/app/api/student/coach/study-plan/route.ts`, `src/app/api/student/coach/chat/route.ts`
- Test: `tests/api/student.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `handleApiError`, `writeAuditLog`, `computeStudentProgressSnapshot`, `getAIProvider`, `StudyPlanSchema`
- Produces: REST API `/api/student/*` enforcing `STUDENT` role, `ACTIVE` enrollment scoping, and grounded Study Coach math.

- [ ] **Step 1: Write the failing test `tests/api/student.test.ts`**
```ts
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/db';
import { seedDatabase } from '../../prisma/seed';
import { signSessionToken, SESSION_COOKIE_NAME, Role } from '@/lib/auth/session';
import { GET as dashboardGET } from '@/app/api/student/dashboard/route';
import { POST as submitPOST } from '@/app/api/student/assignments/[assignmentId]/submit/route';

async function authCookie(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const token = await signSessionToken({ userId: u.id, role: u.role as Role });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe('Student API', () => {
  beforeAll(async () => { await seedDatabase(prisma); });

  it('rejects ADMIN and TEACHER with 403 and returns student progress snapshot for STUDENT', async () => {
    const aRes = await dashboardGET(new Request('http://localhost/api/student/dashboard', { headers: { cookie: await authCookie('admin@edupulse.local') } }));
    expect(aRes.status).toBe(403);

    const sRes = await dashboardGET(new Request('http://localhost/api/student/dashboard', { headers: { cookie: await authCookie('student1@edupulse.local') } }));
    expect(sRes.status).toBe(200);
    const body = await sRes.json();
    expect(body.snapshot.courses.length).toBeGreaterThanOrEqual(1);
  });

  it('marks past-due submissions as isLate=true and rejects edits to ALREADY_GRADED submissions with 409', async () => {
    const student = await prisma.user.findUniqueOrThrow({ where: { email: 'student2@edupulse.local' } });
    const enrollment = await prisma.enrollment.findFirstOrThrow({ where: { studentId: student.id, status: 'ACTIVE' } });
    const course = await prisma.course.findUniqueOrThrow({ where: { id: enrollment.courseId } });
    const pastAssignment = await prisma.assignment.create({
      data: {
        courseId: enrollment.courseId,
        title: 'Past Lab Test',
        description: 'Submit text',
        topic: 'Testing',
        maxScore: 100,
        weight: 5,
        dueDate: new Date('2026-10-01T00:00:00Z'),
        createdById: course.teacherId,
      },
    });
    const cookie = await authCookie(student.email);
    try {
      const subRes = await submitPOST(
        new Request('http://localhost/submit', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ content: 'My late solution' }) }),
        { params: Promise.resolve({ assignmentId: pastAssignment.id }) }
      );
      expect(subRes.status).toBe(200);
      const { submission } = await subRes.json();
      expect(submission.isLate).toBe(true);
      expect(submission.status).toBe('SUBMITTED');

      await prisma.submission.update({ where: { id: submission.id }, data: { status: 'GRADED', score: 90, gradedAt: new Date() } });
      const blocked = await submitPOST(
        new Request('http://localhost/submit', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ content: 'Edited after grade' }) }),
        { params: Promise.resolve({ assignmentId: pastAssignment.id }) }
      );
      expect(blocked.status).toBe(409);
      expect((await blocked.json()).code).toBe('ALREADY_GRADED');
    } finally {
      await prisma.submission.deleteMany({ where: { assignmentId: pastAssignment.id } });
      await prisma.assignment.delete({ where: { id: pastAssignment.id } });
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/student.test.ts`
  Expected: FAIL with missing route files.

- [ ] **Step 3: Implement all `/api/student/*` routes**
  - `GET /api/student/dashboard`: returns `computeStudentProgressSnapshot(user.id)` + upcoming due assignments + chronological grade trend points.
  - `GET /api/student/courses/[courseId]`: verifies `ACTIVE` enrollment (`403` otherwise); returns course details, assignments with student's submission/score/feedback, and attendance history.
  - `POST /api/student/assignments/[assignmentId]/submit`: verifies `ACTIVE` enrollment (`403`), active term (`409 TERM_INACTIVE`), existing submission not `GRADED` (`409 ALREADY_GRADED`); upserts `Submission` with `status: 'SUBMITTED'`, `submittedAt: now`, `isLate: now > assignment.dueDate`.
  - `GET/POST /api/student/coach/study-plan`: returns latest cached `AIInsight` (`scope: 'STUDENT', type: 'STUDY_PLAN'`), or generates a fresh plan from `computeStudentProgressSnapshot(user.id)` validated with `StudyPlanSchema`.
  - `GET/POST /api/student/coach/chat`: returns last 30 `StudyCoachMessage` entries; on `POST`, builds live `StudentProgressSnapshot` JSON (including exact target-grade feasibility numbers), calls `getAIProvider().generateChatResponse(...)`, persists both `USER` and `ASSISTANT` messages, and returns the assistant reply.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/student.test.ts`
  Expected: PASS (2 tests passed).

- [ ] **Step 5: Commit**
```bash
git add src/app/api/student tests/api/student.test.ts
git commit -m "feat: implement Student progress, late submissions, and AI Study Coach API"
```

---

### Task 8: Shared App Shell, Login Page & Admin Portal UI

**Files:**
- Create: `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`
- Create: `src/components/AppShell.tsx`, `src/components/AIErrorBanner.tsx`
- Create: `src/app/login/page.tsx`
- Create: `src/app/admin/nav.ts`, `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/app/admin/users/page.tsx`, `src/app/admin/courses/page.tsx`, `src/app/admin/audit-logs/page.tsx`
- Test: `tests/ui/adminShell.test.ts`

**Interfaces:**
- Consumes: `/api/auth/*`, `/api/admin/*`, `requireSession`
- Produces:
  - `AppShell({ user, navItems, children })` (`src/components/AppShell.tsx`)
  - `AIErrorBanner({ errorCode, message })` (`src/components/AIErrorBanner.tsx`)
  - `ADMIN_NAV_ITEMS` (`src/app/admin/nav.ts`) and `/login`, `/admin/*` pages (strictly zero assignment/grading controls)

- [ ] **Step 1: Write the failing test `tests/ui/adminShell.test.ts`**
```ts
import { describe, it, expect } from 'vitest';
import { ADMIN_NAV_ITEMS } from '@/app/admin/nav';

describe('Admin portal boundaries', () => {
  it('exposes only administrative navigation and zero coursework/grading routes', () => {
    const hrefs = ADMIN_NAV_ITEMS.map((i) => i.href);
    expect(hrefs).toEqual(['/admin', '/admin/users', '/admin/courses', '/admin/audit-logs']);
    for (const item of ADMIN_NAV_ITEMS) {
      expect(item.href).not.toMatch(/assignment|grade|submission/i);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/adminShell.test.ts`
  Expected: FAIL because `src/app/admin/nav.ts` does not exist.

- [ ] **Step 3: Implement shared shell, `/login`, and `/admin/*` pages**
  - `src/app/page.tsx`: checks session server-side and redirects to `/admin`, `/teacher`, `/student`, or `/login`.
  - `src/app/login/page.tsx`: real email/password form calling `POST /api/auth/login`; collapsible "Demo Accounts" panel rendered only when `process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === 'true'` with one-click fill buttons for Admin, Teacher, and Student demo accounts (still submits through real `/api/auth/login`).
  - `src/components/AppShell.tsx` & `src/components/AIErrorBanner.tsx`: clean, responsive dashboard layout with sidebar nav, role badge, logout action, and clear `503 AI_NOT_CONFIGURED` banner explaining `.env.local` setup.
  - `src/app/admin/nav.ts` & `/admin` pages: Overview KPIs + Recharts department bar chart + AI School-Wide Insights card (cached + Regenerate button); Users CRUD + password reset + active toggle (surfaces `409` if teacher owns active courses); Terms & Courses management + student enrollment/drop controls; filterable Audit Log table.

- [ ] **Step 4: Run test and build check**
  Run: `npx vitest run tests/ui/adminShell.test.ts && npx tsc --noEmit`
  Expected: PASS with zero TypeScript errors.

- [ ] **Step 5: Commit**
```bash
git add src/app/layout.tsx src/app/globals.css src/app/page.tsx src/app/login src/app/admin src/components/AppShell.tsx src/components/AIErrorBanner.tsx tests/ui/adminShell.test.ts
git commit -m "feat: build shared shell, login page, and Admin portal UI"
```

---

### Task 9: Teacher Classroom Portal UI

**Files:**
- Create: `src/app/teacher/layout.tsx`, `src/app/teacher/page.tsx`, `src/app/teacher/courses/[courseId]/page.tsx`
- Create: `src/components/teacher/attendanceHelpers.ts`, `src/components/teacher/AssignmentsTab.tsx`, `src/components/teacher/AttendanceTab.tsx`, `src/components/teacher/CourseInsightsTab.tsx`
- Test: `tests/ui/teacherPortal.test.ts`

**Interfaces:**
- Consumes: `AppShell`, `AIErrorBanner`, `/api/teacher/*`
- Produces:
  - `buildAttendanceBatchPayload(dateInput: string, entries: Record<string, { status: AttendanceStatus; note: string }>)` (`src/components/teacher/attendanceHelpers.ts`)
  - Complete Teacher dashboard and tabbed classroom workspace (Assignments & Grading with AI Feedback Draft, Attendance batch grid, AI Early Warning & Class Weak Spots).

- [ ] **Step 1: Write the failing test `tests/ui/teacherPortal.test.ts`**
```ts
import { describe, it, expect } from 'vitest';
import { buildAttendanceBatchPayload } from '@/components/teacher/attendanceHelpers';

describe('Teacher attendance payload helper', () => {
  it('builds a normalized YYYY-MM-DD batch payload for all active roster students', () => {
    const payload = buildAttendanceBatchPayload('2026-11-27T14:30:00Z', {
      stu1: { status: 'PRESENT', note: '' },
      stu2: { status: 'LATE', note: 'Bus delay' },
    });
    expect(payload.date).toBe('2026-11-27');
    expect(payload.records).toEqual([
      { studentId: 'stu1', status: 'PRESENT', note: undefined },
      { studentId: 'stu2', status: 'LATE', note: 'Bus delay' },
    ]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/teacherPortal.test.ts`
  Expected: FAIL because `attendanceHelpers.ts` does not exist.

- [ ] **Step 3: Implement Teacher Portal pages and components**
  - `/teacher`: active-term assigned courses with enrollment count, course average, attendance %, ungraded count, and flagged at-risk count.
  - `/teacher/courses/[courseId]`: tabbed workspace:
    - `AssignmentsTab`: create assignment form (title, topic, maxScore, weight, dueDate, description); submission grading panel supporting both submitted and past-due `MISSING` entries; **"Draft AI Feedback"** button calling `/ai/draft-feedback` and populating the editable feedback textarea before clicking Save Grade.
    - `AttendanceTab` + `attendanceHelpers.ts`: date selector, quick "Mark All Present" helper, per-student `PRESENT|ABSENT|LATE|EXCUSED` selector + optional note, batch Save button, and live attendance % column.
    - `CourseInsightsTab`: Early Warning student cards showing exact deterministic metrics + severity badge (`HIGH|MEDIUM|WATCH`) + AI plain-English rationale & interventions; Class Weak-Spot topic chart (Recharts) + AI reteach plan; explicit Generate/Regenerate buttons + `AIErrorBanner`.

- [ ] **Step 4: Run test and typecheck**
  Run: `npx vitest run tests/ui/teacherPortal.test.ts && npx tsc --noEmit`
  Expected: PASS with zero TypeScript errors.

- [ ] **Step 5: Commit**
```bash
git add src/app/teacher src/components/teacher tests/ui/teacherPortal.test.ts
git commit -m "feat: build Teacher classroom, AI feedback drafting, attendance, and insights UI"
```

---

### Task 10: Student Progress Portal UI, AI Study Coach UI, Docs & Full Verification

**Files:**
- Create: `src/app/student/layout.tsx`, `src/app/student/page.tsx`, `src/app/student/courses/[courseId]/page.tsx`, `src/app/student/coach/page.tsx`
- Create: `README.md`

**Interfaces:**
- Consumes: `AppShell`, `AIErrorBanner`, `/api/student/*`
- Produces: Complete Student Progress portal, AI Study Coach (Weekly Plan + Grounded Q&A), and setup documentation.

- [ ] **Step 1: Implement Student Progress & Course Workspace pages**
  - `/student`: overall weighted average (0–100%), attendance rate, upcoming deadlines list, Recharts grade trend line chart, and enrolled course cards with current course average.
  - `/student/courses/[courseId]`: course assignments list showing weight, due date, `MISSING | SUBMITTED | GRADED` status, `Late` badge when `isLate === true`, score & teacher feedback, inline text/markdown submission editor (locked when `GRADED`), and personal attendance history table.

- [ ] **Step 2: Implement AI Personal Study Coach page (`/student/coach`)**
  - Left/top panel: Weekly Study Plan card hydrated from cached `GET /api/student/coach/study-plan`, prioritized by weak topics and upcoming due dates, with "Generate / Regenerate Plan" button and `AIErrorBanner`.
  - Right/main panel: Persistent Progress Q&A chat hydrated from `GET /api/student/coach/chat`, quick starter chips (*"What should I focus on this week?"*, *"What do I need on remaining work to reach 85%?"*, *"Which topic is hurting my average most?"*), and live message send via `POST /api/student/coach/chat`.

- [ ] **Step 3: Write `README.md`**
  Document prerequisites, `.env.local` setup (`GEMINI_API_KEY` / `OPENAI_API_KEY`, `AI_PROVIDER`), `npm install`, `npx prisma migrate dev`, `npx prisma db seed`, `npm run dev`, demo credentials, and `npm test`.

- [ ] **Step 4: Run full test suite, production build, and live server RBAC smoke check**
  Run: `npx vitest run && npm run build`
  Expected: All unit & API integration tests PASS and Next.js production build succeeds with zero errors.
  Then run a single-command live smoke check starting the server, verifying `/login` loads `200`, logging in as Admin and verifying `GET /api/admin/overview` returns `200` while `GET /api/teacher/courses` returns `403`, then stopping the server cleanly.

- [ ] **Step 5: Commit**
```bash
git add src/app/student README.md
git commit -m "feat: build Student progress portal, AI Study Coach UI, and project README"
```
