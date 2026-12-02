# EduPulse Zimbabwean Grade 1–Form 6 & Admin Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Realign EduPulse from university concepts to an authentic Zimbabwean Primary (`Grade 1`–`Grade 7`) to Secondary (`Form 1`–`Form 6` / Lower 6 & Upper 6) school model and deliver all 6 Admin Operations modules (Classes & Timetables, Announcements + AI Draft, Student Profiles/Guardians + CSV Bulk Onboarding, ZIMSEC Termly Report Cards/Exports/Rollover, Stream/Subject/Leave Approvals, and Dual-Currency USD & ZWG Fees) with lightweight Teacher & Student demo hooks.

**Architecture:** Extends the existing Next.js App Router + TypeScript + Prisma SQLite monolith additively. Reuses `Course` as Class Subject (linked to new `SchoolClass`) so v1 Teacher grading/attendance/AI Early Warning/Weak Spots and Student Progress/Study Coach continue working seamlessly, while adding normalized tables (`SchoolClass`, `ClassPlacement`, `StudentProfile`, `Room`, `ScheduleSlot`, `Announcement`, `ApprovalRequest`, `FeeTemplate`, `StudentInvoice`, `InvoicePayment`, `TermReportRemark`), pure server domain engines (`zimsecGrading.ts`, `scheduling.ts`, `csv.ts`, `transcripts.ts`, `fees.ts`), dedicated Admin routes, and cross-role Teacher/Student UI hooks.

**Tech Stack:** Next.js (App Router, TypeScript), Tailwind CSS, Prisma 6 + SQLite, Zod 3, `bcryptjs`, `jose`, `@google/genai`, `openai`, Recharts, Lucide React, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-admin-operations-upgrade-design.md`

## Global Constraints

- Single-command local Windows setup (`npm run dev`), SQLite file DB (`prisma/dev.db`) with PostgreSQL-compatible column types.
- Strict server-side 3-role RBAC (`ADMIN`, `TEACHER`, `STUDENT`): unauthenticated/stale/inactive sessions return `401`, wrong role or non-owned resources return `403`, lifecycle conflicts return `409`.
- Admin strictly runs school operations and reads finalized outcomes — never creates, assigns, edits, or grades coursework and never reads raw `Submission.content` on report cards, exports, or APIs.
- Dual-currency `USD` & `ZWG` amounts stored in integer cents (`amountCents > 0`) and NEVER mixed or summed across currencies.
- Consistent 0–100% core grading scale mapped deterministically to ZIMSEC Primary Units (`1–9`), ZJC/O-Level Grades (`A–U`), and A-Level Grades/Points (`A–F`, `5–0`).
- Real AI calls only for `POST /api/admin/announcements/draft` via existing `AIProvider` (`503 AI_NOT_CONFIGURED`, `502 AI_PROVIDER_ERROR`).
- Every state-changing mutation and AI call records an `AuditLog` entry.
- Active UI and seed data use authentic Zimbabwean Grade 1–Form 6 terminology (`Term 3 2026`, `Grade 6 East`, `Form 2A`, `Form 4 Science`, `Upper 6 Commercials`) with zero university terms (`Fall 2026`, `CS-101`, `GPA`, university `Add/Drop`).

## Review Focus

1. **`ClassPlacement` in-place transfer safety:** `STREAM_TRANSFER` must update the single `(studentId, termId)` row in-place rather than inserting a second row that would trigger SQLite `P2002`, and must soft-drop old-stream enrollments while enrolling compulsory new-stream subjects atomically. *(Pinned in Task 6)*
2. **Dual-currency `USD` vs `ZWG` isolation:** Payment recording must reject currency mismatches (`400 CURRENCY_MISMATCH`) and overpayments (`409 PAYMENT_EXCEEDS_BALANCE`), and overview/export summaries must keep USD and ZWG totals strictly separate. *(Pinned in Task 7)*
3. **CSV bulk import atomicity & formula-safe exports:** An invalid row at row N of a CSV student import must roll back all earlier rows (`0` partial users created), and CSV exports must prefix `=`, `+`, `-`, `@`, `\t`, `\r` cells with `'`. *(Pinned in Tasks 3 & 5)*
4. **Cross-entity timetable & capacity invariants:** Slot creation, teacher reassignment, manual/bulk placement, and `COURSE_ADD` approvals must enforce active-term locks (`409`), room capacity (`409`), and room/teacher/student overlap conflicts (`409`), while allowing back-to-back periods (`09:00–10:00` + `10:00–11:00`). *(Pinned in Task 2)*
5. **Relief Teacher temporary authorization boundary:** Approved `TEACHER_LEAVE` grants the Relief Teacher access to covered subject(s) ONLY inside `[leaveStartDate, leaveEndDate]` (`UTC YYYY-MM-DD` inclusive) without mutating `Course.teacherId`, and rejects access outside that date window (`403`). *(Pinned in Task 6)*

---

## File Structure Map

- **Schema, Grading & Seed:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed.ts`, `src/lib/analytics/zimsecGrading.ts`, `tests/analytics/zimsecGrading.test.ts`, updated v1 tests
- **Scheduling:** `src/lib/admin/scheduling.ts`, `src/app/api/admin/{rooms,schedule}/**`, `src/app/api/{teacher,student}/schedule/route.ts`, `tests/api/scheduling.test.ts`
- **Profiles, Classes & CSV Onboarding:** `src/lib/admin/csv.ts`, `src/app/api/admin/users/{route,import/route,[userId]/route}.ts`, `src/app/api/admin/classes/**`, `src/app/api/admin/courses/route.ts`, `tests/api/onboardingAndClasses.test.ts`
- **Announcements:** `src/lib/ai/schemas.ts`, `src/app/api/admin/announcements/**`, `src/app/api/{teacher,student}/announcements/route.ts`, `tests/api/announcements.test.ts`
- **Report Cards, Exports & Rollover:** `src/lib/admin/transcripts.ts`, `src/lib/teacher/guards.ts`, `src/app/api/admin/records/**`, `src/app/api/admin/terms/rollover/route.ts`, `src/app/api/student/report-card/route.ts`, `src/app/api/teacher/classes/[classId]/report-cards/route.ts`, `tests/api/recordsAndRollover.test.ts`
- **Approvals & Relief Coverage:** `src/lib/teacher/guards.ts`, `src/app/api/teacher/courses/route.ts`, `src/app/api/{student,teacher}/requests/route.ts`, `src/app/api/admin/approvals/**`, `tests/api/approvals.test.ts`
- **Fees & Financial KPIs:** `src/lib/admin/fees.ts`, `src/app/api/admin/fees/**`, `src/app/api/student/fees/route.ts`, `src/app/api/admin/overview/route.ts`, `tests/api/fees.test.ts`
- **Admin UI:** `src/components/AppShell.tsx`, `src/app/login/page.tsx`, `src/app/admin/nav.ts`, `src/app/admin/{page,users/page,courses/page,schedule/page,announcements/page,approvals/page,records/page,records/report-card/[studentId]/page,fees/page,audit-logs/page}.tsx`, `tests/ui/adminShell.test.ts`
- **Teacher & Student UI Hooks + Docs:** `src/app/teacher/{nav.ts,layout.tsx,page.tsx,schedule/page.tsx,requests/page.tsx}`, `src/app/student/{nav.ts,layout.tsx,page.tsx,schedule/page.tsx,requests/page.tsx,fees/page.tsx}`, `tests/ui/studentShell.test.ts`, `README.md`

---

### Task 1: Zimbabwean Schema Migration, ZIMSEC Grading Engine & Zimbabwean Demo Seed

**Files:**
- Modify: `prisma/schema.prisma`, `prisma/seed.ts`
- Create: `src/lib/analytics/zimsecGrading.ts`, `tests/analytics/zimsecGrading.test.ts`
- Modify (align fixtures): `tests/db/seed.test.ts`, `tests/auth/auth.test.ts`, `tests/analytics/studentMetrics.test.ts`, `tests/api/admin.test.ts`, `tests/api/teacher.test.ts`, `tests/api/student.test.ts`

**Interfaces:**
- Produces (`src/lib/analytics/zimsecGrading.ts`):
  - `GRADE_LEVELS`, `GradeLevel`, `Division = 'PRIMARY' | 'SECONDARY'`, `ScholarType = 'DAY' | 'BOARDING'`
  - `getDivisionForLevel(level: GradeLevel): Division`
  - `getNextGradeLevel(level: GradeLevel): GradeLevel | 'GRADUATED'`
  - `formatGradeLevelLabel(level: string): string`
  - `computeZimsecGrade(level: GradeLevel, percentage: number | null): ZimsecGradeResult` (`{ symbol: string; label: string; points: number | null; passed: boolean | null; scale: 'PRIMARY_UNITS' | 'ZJC_OLEVEL' | 'ALEVEL' }`)
  - Produces (`prisma/seed.ts`): `seedDatabase(db)`, `DEMO_PASSWORD`

- [ ] **Step 1: Write failing test `tests/analytics/zimsecGrading.test.ts`**
  Assert Primary Units 1–9 (`92 -> '1'`, `47 -> '6'`, `35 -> '8'`, `null -> '—'`), O-Level/ZJC (`78 -> 'A'`, `52 -> 'C' pass`, `44 -> 'D' not pass`, `22 -> 'U'`), A-Level (`80 -> 'A' 5 pts`, `42 -> 'E' 1 pt principal pass`, `37 -> 'O' 0 pts subsidiary`, `30 -> 'F'`), and `getNextGradeLevel` (`GRADE_7 -> FORM_1`, `FORM_6 -> GRADUATED`).
- [ ] **Step 2: Run `npx vitest run tests/analytics/zimsecGrading.test.ts` (verify RED)**
- [ ] **Step 3: Implement `src/lib/analytics/zimsecGrading.ts`**
- [ ] **Step 4: Update `prisma/schema.prisma` with `Term` (`academicYear`, `termNumber`), `Course` (`schoolClassId`, `subjectName`, `isCompulsory`), and all 10 new models (`SchoolClass`, `ClassPlacement`, `StudentProfile`, `Room`, `ScheduleSlot`, `Announcement`, `ApprovalRequest`, `FeeTemplate`, `StudentInvoice`, `InvoicePayment`, `TermReportRemark`), then reset & run migration `npx prisma migrate dev --name zim_school_admin_ops`**
- [ ] **Step 5: Update `prisma/seed.ts` to authentic Zimbabwean school (`Term 3 2026`, 4 Classes `Grade 6 East`, `Form 2A`, `Form 4 Science`, `Upper 6 Commercials`, 4 Teachers, 16 Students with Day/Boarding & guardian contacts, 12 Class Subjects, 4 Rooms + conflict-free slots, 3 Announcements, 3 Pending Approvals, USD + ZWG Fee Templates/Invoices/Payments) and run `npx prisma db seed`**
- [ ] **Step 6: Update existing v1 test fixtures (`tests/db/seed.test.ts`, `tests/auth/auth.test.ts`, `tests/analytics/studentMetrics.test.ts`, `tests/api/*.test.ts`) to match Zimbabwean emails/codes/counts**
- [ ] **Step 7: Run `npx vitest run && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 2: Scheduling Engine, Rooms & Weekly Timetable API + Cross-Cutting Guards

**Files:**
- Create: `src/lib/admin/scheduling.ts`
- Create: `src/app/api/admin/rooms/route.ts`, `src/app/api/admin/rooms/[roomId]/route.ts`, `src/app/api/admin/schedule/route.ts`, `src/app/api/admin/schedule/[slotId]/route.ts`, `src/app/api/teacher/schedule/route.ts`, `src/app/api/student/schedule/route.ts`
- Modify: `src/app/api/admin/courses/[courseId]/route.ts`, `src/app/api/admin/enrollments/route.ts`
- Test: `tests/api/scheduling.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `handleApiError`, `DomainError`, `writeAuditLog`
- Produces (`src/lib/admin/scheduling.ts`):
  - `normalizeTimeSlot(startTime: string, endTime: string): { startTime: string; endTime: string }`
  - `assertNoScheduleConflictForSlot(db, input: { courseId: string; roomId: string; dayOfWeek: number; startTime: string; endTime: string; excludeSlotId?: string }): Promise<void>`
  - `assertStudentCanEnrollInCourse(db, studentId: string, courseId: string): Promise<void>`
  - `assertTeacherReassignmentHasNoConflict(db, courseId: string, newTeacherId: string): Promise<void>`
  - `assertReliefTeacherHasNoConflict(db, substituteTeacherId: string, requesterId: string, termId: string, courseId: string | null): Promise<void>`

- [ ] **Step 1: Write failing test `tests/api/scheduling.test.ts`** (room/teacher/student overlap `409`, back-to-back allowed `201`, room capacity `409`, `ROOM_IN_USE` `409`, `TERM_INACTIVE` `409`, teacher reassignment conflict, enrollment conflict & `STUDENT_NOT_ACTIVE`).
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement `src/lib/admin/scheduling.ts` and `/api/admin/{rooms,schedule}/**`, `/api/{teacher,student}/schedule` + wire guards into `PATCH /api/admin/courses/[courseId]` and `POST /api/admin/enrollments`**
- [ ] **Step 4: Run `npx vitest run tests/api/scheduling.test.ts && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 3: Student Profiles, Classes/Streams, CSV Bulk Import & Placement API

**Files:**
- Create: `src/lib/admin/csv.ts`
- Create: `src/app/api/admin/users/import/route.ts`, `src/app/api/admin/classes/route.ts`, `src/app/api/admin/classes/[classId]/route.ts`, `src/app/api/admin/classes/[classId]/place/route.ts`
- Modify: `src/app/api/admin/users/route.ts`, `src/app/api/admin/users/[userId]/route.ts`, `src/app/api/admin/courses/route.ts`
- Test: `tests/api/onboardingAndClasses.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `DomainError`, `writeAuditLog`, `assertStudentCanEnrollInCourse`, `GRADE_LEVELS`, `getDivisionForLevel`
- Produces (`src/lib/admin/csv.ts`): `parseCsvText(raw: string): string[][]`, `escapeCsvCell(value: unknown): string`, `serializeCsvRows(headers: string[], rows: unknown[][]): string`, `validateStudentImportCsv(csvText: string, existingEmails: Set<string>, existingNumbers: Set<string>)`

- [ ] **Step 1: Write failing test `tests/api/onboardingAndClasses.test.ts`** (profile CRUD keeping `studentProfile: null` compatible, CSV `dryRun` preview, atomic rollback on bad row in CSV commit, class creation, class placement + compulsory subject auto-enroll, `STUDENT_NOT_ACTIVE` blocking).
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement `src/lib/admin/csv.ts`, user/course profile extensions, CSV import route, and `/api/admin/classes/**` routes**
- [ ] **Step 4: Run `npx vitest run tests/api/onboardingAndClasses.test.ts && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 4: Announcements API + AI Notice Drafting

**Files:**
- Modify: `src/lib/ai/schemas.ts` (add `AnnouncementDraftSchema`)
- Create: `src/app/api/admin/announcements/route.ts`, `src/app/api/admin/announcements/[announcementId]/route.ts`, `src/app/api/admin/announcements/draft/route.ts`, `src/app/api/teacher/announcements/route.ts`, `src/app/api/student/announcements/route.ts`
- Test: `tests/api/announcements.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `writeAuditLog`, `getAIProvider`
- Produces: `AnnouncementDraftSchema` (`{ title, body, suggestedPriority }`), `/api/{admin,teacher,student}/announcements` endpoints.

- [ ] **Step 1: Write failing test `tests/api/announcements.test.ts`** (CRUD, pinned ordering, expiry hiding, division & class audience scoping for Teachers/Students, AI `503` unconfigured + mocked draft without DB auto-publish + `AI_ANNOUNCEMENT_DRAFTED` audit log).
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement `AnnouncementDraftSchema` and all announcement routes**
- [ ] **Step 4: Run `npx vitest run tests/api/announcements.test.ts && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 5: Official ZIMSEC Termly Report Cards, CSV Exports & Smart Term Rollover API

**Files:**
- Create: `src/lib/admin/transcripts.ts`
- Modify: `src/lib/teacher/guards.ts` (add `requireClassTeacher`)
- Create: `src/app/api/admin/records/report-card/[studentId]/route.ts`, `src/app/api/admin/records/report-card/[studentId]/remark/route.ts`, `src/app/api/admin/records/export/route.ts`, `src/app/api/admin/terms/rollover/route.ts`, `src/app/api/student/report-card/route.ts`, `src/app/api/teacher/classes/[classId]/report-cards/route.ts`
- Test: `tests/api/recordsAndRollover.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `computeZimsecGrade`, `getNextGradeLevel`, `serializeCsvRows`, `computeCourseMetrics`
- Produces: `buildTermReportCard(studentId: string, termId?: string)`, `buildOperationalCsvExport(type: 'rosters' | 'attendance' | 'at-risk' | 'fees', termId?: string)`, `requireClassTeacher(classId, teacherId)`

- [ ] **Step 1: Write failing test `tests/api/recordsAndRollover.test.ts`** (Primary Units/O-Level/A-Level points, tie ranking `1,1,3` excluding ungraded pupils, zero `Submission.content` exposure, formula-injection CSV sanitization, `INTRA_YEAR` vs `YEAR_END` rollover + `GRADUATED`, Class Teacher homeroom RBAC).
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement `transcripts.ts`, `requireClassTeacher`, report-card/remark/export/rollover routes**
- [ ] **Step 4: Run `npx vitest run tests/api/recordsAndRollover.test.ts && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 6: School Approvals Queue & Relief Teacher Access

**Files:**
- Modify: `src/lib/teacher/guards.ts`, `src/app/api/teacher/courses/route.ts`
- Create: `src/app/api/student/requests/route.ts`, `src/app/api/teacher/requests/route.ts`, `src/app/api/admin/approvals/route.ts`, `src/app/api/admin/approvals/[requestId]/route.ts`
- Test: `tests/api/approvals.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `assertStudentCanEnrollInCourse`, `assertReliefTeacherHasNoConflict`, `writeAuditLog`
- Produces: Relief coverage support in `requireOwnedCourse` & `/api/teacher/courses`; `/api/{student,teacher}/requests` and `/api/admin/approvals/**`.

- [ ] **Step 1: Write failing test `tests/api/approvals.test.ts`** (`STREAM_TRANSFER` in-place `ClassPlacement` update without `P2002` + drops old stream subjects + enrolls new compulsory subjects, Form 3–6 `SUBJECT_CHANGE` compulsory subject rejection, `TEACHER_LEAVE` Relief Teacher conflict `409` & temporary access inside vs `403` outside `[leaveStartDate, leaveEndDate]`, `409 REQUEST_ALREADY_DECIDED`).
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement relief coverage in `guards.ts`/`teacher/courses` and all approval routes**
- [ ] **Step 4: Run `npx vitest run tests/api/approvals.test.ts && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 7: Dual-Currency Fees & Levies API (`USD` & `ZWG`) + Overview Financial KPIs

**Files:**
- Create: `src/lib/admin/fees.ts`
- Create: `src/app/api/admin/fees/templates/route.ts`, `src/app/api/admin/fees/invoices/route.ts`, `src/app/api/admin/fees/invoices/[invoiceId]/payments/route.ts`, `src/app/api/student/fees/route.ts`
- Modify: `src/app/api/admin/overview/route.ts`
- Test: `tests/api/fees.test.ts`

**Interfaces:**
- Consumes: `prisma`, `requireRole`, `writeAuditLog`
- Produces: `computeInvoiceStatus`, `computeTermFeeSummary`, `/api/admin/fees/**`, `/api/student/fees`, updated `/api/admin/overview` (`pendingApprovalsCount`, `usdCollection`, `zwgCollection`).

- [ ] **Step 1: Write failing test `tests/api/fees.test.ts`** (template targeting by division/grade/scholarType, `GRADUATED`/`WITHDRAWN` exclusion, `400 CURRENCY_MISMATCH`, `409 PAYMENT_EXCEEDS_BALANCE`, dynamic `OVERDUE` status, strict USD/ZWG separation on overview, student-only `/api/student/fees`).
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement `src/lib/admin/fees.ts`, fee APIs, and `/api/admin/overview` financial KPIs**
- [ ] **Step 4: Run `npx vitest run tests/api/fees.test.ts && npx tsc --noEmit` (verify GREEN) and commit**

---

### Task 8: Admin Portal UI Realignment & All 6 New Operational Pages

**Files:**
- Modify: `src/components/AppShell.tsx`, `src/app/admin/nav.ts`, `src/app/login/page.tsx`, `src/app/admin/page.tsx`, `src/app/admin/users/page.tsx`, `src/app/admin/courses/page.tsx`, `src/app/admin/audit-logs/page.tsx`, `tests/ui/adminShell.test.ts`
- Create: `src/app/admin/schedule/page.tsx`, `src/app/admin/announcements/page.tsx`, `src/app/admin/approvals/page.tsx`, `src/app/admin/records/page.tsx`, `src/app/admin/records/report-card/[studentId]/page.tsx`, `src/app/admin/fees/page.tsx`

- [ ] **Step 1: Update `tests/ui/adminShell.test.ts`** to assert all 9 operational Admin routes (`/admin`, `/admin/users`, `/admin/courses`, `/admin/schedule`, `/admin/announcements`, `/admin/approvals`, `/admin/records`, `/admin/fees`, `/admin/audit-logs`) and zero coursework/grading routes.
- [ ] **Step 2: Run `npx vitest run tests/ui/adminShell.test.ts` (verify RED)**
- [ ] **Step 3: Inspect all updated API response shapes and implement `AppShell` icons, `ADMIN_NAV_ITEMS`, Zimbabwean `/login` demo accounts, realigned `/admin`, `/admin/users`, `/admin/courses`, `/admin/audit-logs`, and all 6 new Admin pages (`/admin/schedule`, `/admin/announcements`, `/admin/approvals`, `/admin/records` + printable `/admin/records/report-card/[studentId]`, `/admin/fees`)**
- [ ] **Step 4: Run `npx vitest run tests/ui/adminShell.test.ts && npx tsc --noEmit && npm run build` (verify GREEN) and commit**

---

### Task 9: Cross-Role Zimbabwean Teacher & Student UI Hooks, README & Full Verification

**Files:**
- Modify: `src/app/teacher/{nav.ts,layout.tsx,page.tsx}`, `src/app/student/{nav.ts,layout.tsx,page.tsx}`, `tests/ui/studentShell.test.ts`, `README.md`
- Create: `src/app/teacher/{schedule/page.tsx,requests/page.tsx}`, `src/app/student/{schedule/page.tsx,requests/page.tsx,fees/page.tsx}`

- [ ] **Step 1: Update `tests/ui/studentShell.test.ts` (and teacher nav check) for new Teacher/Student routes (`/teacher/schedule`, `/teacher/requests`, `/student/schedule`, `/student/requests`, `/student/fees`)**
- [ ] **Step 2: Run test to verify RED**
- [ ] **Step 3: Implement Teacher & Student announcements banners, weekly timetable pages, request pages, homeroom Class Teacher remarks on `/teacher`, student ZIMSEC report-card view, student `/student/fees` statement, and update `README.md`**
- [ ] **Step 4: Run full `npx vitest run`, `npx tsc --noEmit`, `npm run build`, and single-command live RBAC smoke check (`next start -p 3099` -> `/login` 200, Admin login 200, `/api/admin/overview` 200 with `usdCollection`/`zwgCollection`, `/api/admin/fees/invoices` 200, `/api/teacher/courses` 403, clean shutdown) and commit**
