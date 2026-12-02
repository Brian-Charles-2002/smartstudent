# EduPulse — Zimbabwean Grade 1–Form 6 School Operations & Admin Upgrade Design

**Date:** 2026-12-02  
**Status:** Draft for approval  
**Approach Selected:** Option 1 — Normalized Relational Zimbabwean School Schema + Dedicated Admin Pages + Cross-Role Demo Hooks  
**Realigns & Extends:** [2026-11-27-smart-student-management-design.md](file:///c:/Users/bmonz/OneDrive/Documents/School%20Project/docs/superpowers/specs/2026-11-27-smart-student-management-design.md)

---

## 1. Intent & The Why

EduPulse v1 functioned like a university portal (`Fall 2026`, `CS-101`, GPA-style terminology, university course Add/Drop). Real **Zimbabwean primary and secondary schools** operate from **Grade 1 to Form 6 (Lower 6 & Upper 6)** across **three terms per year (`Term 1`, `Term 2`, `Term 3`)**, organizing pupils into **Classes / Streams** (e.g., `Grade 6 East`, `Form 2A`, `Form 4 Science`, `Upper 6 Commercials`) with **Class Teachers** and **Subjects**, **ZIMSEC-aligned grading** (1–9 Units in Primary, A–U in ZJC/O-Level, A–F with points in A-Level), **Day & Boarding scholars**, **dual-currency USD & ZWG school fees & levies**, and **Termly Report Cards**.

This design realigns EduPulse around an authentic Zimbabwean Grade 1–Form 6 school model **and** delivers all six requested Admin Operations modules:

1. **Classes/Streams, Rooms & School Timetable:** Manage physical rooms, homeroom classes/streams, and weekly class-subject periods with automatic conflict detection.
2. **School-Wide Announcements:** Publish targeted notices (`ALL`, `TEACHERS`, `STUDENTS`, `DIVISION`, or `CLASS`) with pinning, expiry, and AI Notice Drafting.
3. **Student Profiles, Guardians, Day/Boarding & Bulk Onboarding:** Student ID numbers, `GRADE_1`–`FORM_6` levels, `DAY | BOARDING` & boarding house, guardian/emergency contacts, atomic CSV bulk student import (`dryRun` + commit), and one-click class placement / bulk enrollment.
4. **Official Termly Report Cards, CSV Exports & Term/Year-End Rollover:** Printable `@media print` Termly Report Cards with ZIMSEC grades/units, class rank/position, attendance, and Class Teacher + Head remarks (zero raw `Submission.content`); formula-safe CSV exports (`rosters`, `attendance`, `at-risk`, `fees`); and smart intra-year vs. year-end rollover/promotion.
5. **School Approvals Queue:** Student **Stream Transfer** (`STREAM_TRANSFER`) & **Subject Combination Change** (`SUBJECT_CHANGE` for Form 3–6 electives/A-Level combinations), plus **Teacher Leave & Relief Teacher** (`TEACHER_LEAVE`) approvals.
6. **Dual-Currency Fees & Levies (`USD` & `ZWG`):** Term fee templates (`TUITION | DEVELOPMENT_LEVY | BOARDING | EXAM_ZIMSEC | TRANSPORT | OTHER`), bulk/individual invoices, Zimbabwean payment methods (`CASH | ECOCASH | BANK_TRANSFER | ZIPIT | CARD | BURSARY`), dynamic `PAID | PARTIAL | UNPAID | OVERDUE` tracking, and strictly separated USD/ZWG KPIs.

Foundational boundary preserved across everything: **Admins run school operations and view finalized academic records—they never create, assign, edit, or grade coursework or read raw `Submission.content`.** Lightweight Teacher & Student hooks plus Zimbabwean demo seed data make every workflow live end-to-end.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Authentic Zimbabwean Grade 1–Form 6 Structure:** Replace university terminology (`Fall 2026`, `CS-101`, university Add/Drop, GPA) across active UI and seed data with 3-term Zimbabwean academic years (`Term 1–3`), Divisions (`PRIMARY` Grade 1–7, `SECONDARY` Form 1–6), Classes/Streams (`SchoolClass`), Class Teachers, and Class Subjects (`Course` linked to `SchoolClass`).
2. **ZIMSEC Grading Engine (`src/lib/analytics/zimsecGrading.ts`):** Compute division/level-appropriate grades from 0–100% weighted marks:
   - **Primary (`GRADE_1`–`GRADE_7`):** ZIMSEC Units `1`–`9` (`1` highest; `1–6` pass): `>=90 => 1`, `>=80 => 2`, `>=70 => 3`, `>=60 => 4`, `>=50 => 5`, `>=45 => 6`, `>=40 => 7`, `>=30 => 8`, `<30 => 9`.
   - **Secondary ZJC & O-Level (`FORM_1`–`FORM_4`):** `>=75 => A`, `>=65 => B`, `>=50 => C` (Pass), `>=40 => D`, `>=30 => E`, `<30 => U` (Ungraded).
   - **Secondary A-Level (`FORM_5` / Lower 6 – `FORM_6` / Upper 6):** `>=75 => A` (5 pts), `>=65 => B` (4 pts), `>=55 => C` (3 pts), `>=45 => D` (2 pts), `>=40 => E` (1 pt, Principal Pass), `>=35 => O` (0 pts, Subsidiary), `<35 => F` (0 pts, Fail).
3. **Zero-Regression Reuse of v1 Analytics & AI Engine:** Keep `Course` as the underlying table for **Class Subject** (`schoolClassId` + `subjectName` + `isCompulsory`), so v1 Teacher grading/attendance/Early Warning/Weak Spots and Student Progress/Study Coach continue working seamlessly while presenting authentic Class + Subject UX.
4. **Real Conflict Detection & Atomic Lifecycle Rules:** Enforce room, teacher, and enrolled-student timetable conflict checks + room capacity checks; atomic CSV import, class placement, stream transfers, relief-teacher coverage, term rollover, and invoice payments.
5. **Dual-Currency USD & ZWG Fees:** Track every fee template, invoice, payment, and dashboard collection total strictly in its own currency (`USD` or `ZWG`), never mixing currencies in one sum.
6. **Honest AI & Audit Trail:** AI Announcement Drafting uses existing `AIProvider` (`503 AI_NOT_CONFIGURED` / `502 AI_PROVIDER_ERROR`), and every state-changing action + AI draft writes an `AuditLog` row.

### Non-Goals (Out of Scope)
- Live payment gateway APIs (EcoCash/Paynow/Stripe), automated FX conversion between `USD` and `ZWG`, or automated late-fee interest.
- Email/SMS/WhatsApp notifications, binary PDF generation packages, or parent login accounts.
- Teacher payroll/HR or automated timetable constraint solvers.
- Deep Teacher/Student feature expansions beyond the lightweight demo hooks (to be brainstormed next).

### Anti-Goals (Must Never Happen)
- University terms/codes (`Fall 2026`, `CS-101`, `GPA`) remaining in active seed data or UI labels.
- Summing `USD` cents and `ZWG` cents together in any KPI, invoice, or export.
- Admin able to create/assign/grade assignments or read `Submission.content` on report cards, exports, or APIs.
- Double-booked rooms, teachers, or enrolled students in active-term schedules, or silent room capacity overflows.
- Partial CSV imports, invalid invoice overpayments, or broken v1 auth/RBAC/teacher/student workflows.

---

## 3. Constraints

- **Single-Command Local Setup:** Additive Prisma SQLite migration (`prisma/schema.prisma`, PostgreSQL-compatible types) and idempotent `prisma/seed.ts`. Starts with `npm run dev`.
- **Strict Server-Side RBAC:** All routes call `requireRole(...)` (`401`/`403`/`409`) and `writeAuditLog(...)`.
- **0–100% Core Scale + ZIMSEC Mapping:** Underlying assignment/subject averages remain 0–100%; ZIMSEC Units (1–9), O-Level Grades (A–U), and A-Level Grades/Points (A–F, 5–0) are deterministically derived for report cards, analytics, and exports.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **1. Normalized Zimbabwean School Schema (extending `Course` as Class Subject) + Dedicated Admin Pages + Cross-Role Demo Hooks** | Add `SchoolClass`, `ClassPlacement`, `StudentProfile`, `Room`, `ScheduleSlot`, `Announcement`, `ApprovalRequest`, `FeeTemplate`, `StudentInvoice`, `InvoicePayment`, `TermReportRemark`; extend `Term` & `Course`; add dedicated Admin routes + Teacher/Student hooks. | Largest single schema/UI release, requiring careful seed & v1 test fixture updates. | **Chosen by user** — delivers authentic Grade 1–Form 6 operations, strong FK integrity, and zero-regression reuse of v1 grading & AI analytics. |
| **2. Compact JSON-Column Schema + Tabbed Existing Admin Pages** | Store student details, streams, and requests in JSON columns inside existing 4 pages. | Weak relational constraints and cluttered UI. | Rejected. |
| **3. Two-Phase Split** | Ship academic/timetable/report-card modules first, then approvals & dual-currency fees in a second release. | Two separate design/plan/migration cycles. | Rejected in favor of unified release. |

---

## 5. Architecture & Design Details

*(Zimbabwean Grade 1–Form 6 scope, ZIMSEC grading, dual-currency USD/ZWG fees, Day/Boarding tracking, and all 6 Admin modules were chosen by the user; relational schema, domain rules, API contracts, and UI structure are our calls.)*

### 5.1 Additive & Extended Prisma Data Model (`prisma/schema.prisma` — *Our call*)

#### Updates to Existing Models
- **`Term`**: add `academicYear Int @default(2026)` and `termNumber Int @default(1)` (`1 | 2 | 3`, `@@unique([academicYear, termNumber])`).
- **`Course`** *(Class Subject)*: add optional `schoolClassId String?` (FK -> `SchoolClass`), `subjectName String @default("")`, `isCompulsory Boolean @default(true)`. Existing `code`, `title`, `department` (Learning Area: `Primary Core | Sciences | Commercials | Arts & Humanities | Practicals`), `termId`, `teacherId`, `enrollments`, `assignments`, `attendanceRecords` stay intact.

#### 10 New Models
1. **`SchoolClass`**: `id`, `name` (e.g., `"Grade 6 East"`, `"Form 4 Science"`), `level` (`GRADE_1`..`GRADE_7`, `FORM_1`..`FORM_6`), `division` (`PRIMARY | SECONDARY`), `stream` (e.g., `"East"`, `"A"`, `"Science"`), `termId` (FK -> `Term`), `classTeacherId` (FK -> `User`), `capacity` (Int, default `35`), `createdAt`. `@@unique([termId, name])`.
2. **`ClassPlacement`**: `id`, `schoolClassId` (FK -> `SchoolClass`), `studentId` (FK -> `User`), `termId` (FK -> `Term`), `status` (`ACTIVE | DROPPED`, default `ACTIVE`), `placedAt` (DateTime), `createdAt`. `@@unique([studentId, termId])` (one homeroom class per student per term; stream transfers update this row in-place to `targetClassId` while `ApprovalRequest` + `AuditLog` retain full transfer history).
3. **`StudentProfile`** *(optional 1:1 on `User` for `STUDENT`; `studentProfile: null` stays valid for v1 `POST /api/admin/users` callers)*:
   - `id`, `userId` (`@unique` FK -> `User`), `studentNumber` (`@unique`, e.g. `ZIM-2026-001`), `gradeLevel` (`GRADE_1`..`GRADE_7`, `FORM_1`..`FORM_6`, `GRADUATED`), `scholarType` (`DAY | BOARDING`, default `DAY`), `boardingHouse` (nullable String), `guardianName` (nullable), `guardianEmail` (nullable), `guardianPhone` (nullable), `emergencyContact` (nullable), `academicStatus` (`ACTIVE | GRADUATED | WITHDRAWN`, default `ACTIVE`), `createdAt`, `updatedAt`.
4. **`Room`**: `id`, `code` (`@unique`, e.g., `BLK-A1`), `name`, `building`, `capacity` (Int > 0), `isActive` (Boolean, default `true`), `createdAt`.
5. **`ScheduleSlot`**: `id`, `courseId` (FK -> `Course`), `roomId` (FK -> `Room`), `dayOfWeek` (Int `1..6`, Mon–Sat), `startTime` (`"HH:MM"`), `endTime` (`"HH:MM"` strictly `> startTime`), `createdAt`. Indexed on `[courseId, dayOfWeek]` and `[roomId, dayOfWeek]`.
6. **`Announcement`**: `id`, `title`, `body`, `audience` (`ALL | TEACHERS | STUDENTS | DIVISION | CLASS`), `targetDivision` (nullable `PRIMARY | SECONDARY`), `targetClassId` (nullable FK -> `SchoolClass`), `priority` (`NORMAL | IMPORTANT | URGENT`, default `NORMAL`), `isPinned` (Boolean, default `false`), `expiresAt` (nullable DateTime), `publishedById` (FK -> `User`), `createdAt`, `updatedAt`.
7. **`ApprovalRequest`**: `id`, `type` (`STREAM_TRANSFER | SUBJECT_CHANGE | TEACHER_LEAVE`), `status` (`PENDING | APPROVED | REJECTED`, default `PENDING`), `requesterId` (FK -> `User`), `courseId` (nullable FK -> `Course`, for `SUBJECT_CHANGE` or optional single-subject leave), `subjectAction` (nullable `"ADD" | "DROP"`), `targetClassId` (nullable FK -> `SchoolClass`, for `STREAM_TRANSFER`), `leaveStartDate` (nullable `YYYY-MM-DD`), `leaveEndDate` (nullable `YYYY-MM-DD`), `substituteTeacherId` (nullable FK -> `User`, Relief Teacher), `reason`, `decisionNote` (nullable), `reviewedById` (nullable FK -> `User`), `reviewedAt` (nullable DateTime), `createdAt`.
8. **`FeeTemplate`**: `id`, `termId` (FK -> `Term`), `title`, `feeCategory` (`TUITION | DEVELOPMENT_LEVY | BOARDING | EXAM_ZIMSEC | TRANSPORT | OTHER`), `currency` (`USD | ZWG`), `amountCents` (Int > 0), `dueDate` (DateTime), `division` (nullable `PRIMARY | SECONDARY`), `gradeLevel` (nullable String), `scholarType` (`ALL | DAY | BOARDING`, default `ALL`), `createdAt`. `@@unique([termId, title, currency])`.
9. **`StudentInvoice`**: `id`, `invoiceNumber` (`@unique`, e.g., `INV-2026-0001`), `studentId` (FK -> `User`), `termId` (FK -> `Term`), `feeTemplateId` (nullable FK -> `FeeTemplate`), `title`, `feeCategory`, `currency` (`USD | ZWG`), `amountCents` (Int > 0), `dueDate` (DateTime), `status` (`UNPAID | PARTIAL | PAID | OVERDUE`), `createdAt`, `updatedAt`. `@@unique([studentId, feeTemplateId])`.
10. **`InvoicePayment`**: `id`, `invoiceId` (FK -> `StudentInvoice`), `currency` (`USD | ZWG`, must match invoice), `amountCents` (Int > 0), `method` (`CASH | ECOCASH | BANK_TRANSFER | ZIPIT | CARD | BURSARY`), `reference` (nullable), `paidAt` (DateTime), `recordedById` (FK -> `User`), `note` (nullable).
11. **`TermReportRemark`**: `id`, `studentId` (FK -> `User`), `termId` (FK -> `Term`), `classTeacherRemark` (nullable String), `headRemark` (nullable String), `updatedById` (FK -> `User`), `updatedAt`. `@@unique([studentId, termId])`.

### 5.2 Domain Rules & Server Libraries *(Our calls)*

#### A. Scheduling & Conflict Detection (`src/lib/admin/scheduling.ts`)
- **Overlap Rule:** Two slots in the same `termId` and `dayOfWeek` overlap iff `startA < endB && startB < endA`.
- **Checks on Slot Creation (`POST /api/admin/schedule`):**
  - Target course must belong to an active term (`409 TERM_INACTIVE`) and target room must be `isActive === true` (`400 INACTIVE_ROOM`).
  - Rejects if active `Enrollment` count exceeds `room.capacity` (`409 ROOM_CAPACITY_EXCEEDED`).
  - Rejects on **Room Conflict**, **Teacher Conflict** (across all active-term subjects taught by `course.teacherId`), or **Enrolled Student Conflict** (across all active-term `ACTIVE` enrollments of students in `courseId`) (`409 SCHEDULE_CONFLICT`).
- **Cross-Cutting Guards:**
  - `PATCH /api/admin/courses/[courseId]`: Reassigning `teacherId` on an active-term subject checks teacher timetable overlap (`409 SCHEDULE_CONFLICT`).
  - `POST /api/admin/enrollments`, `POST /api/admin/classes/[classId]/place`, `STREAM_TRANSFER`, and `SUBJECT_CHANGE` (`ADD`): Check room capacity (`409 ROOM_CAPACITY_EXCEEDED`) and student timetable overlap (`409 SCHEDULE_CONFLICT`).
  - `PATCH /api/admin/rooms/[roomId]`: Deactivating a room used by active-term slots returns `409 ROOM_IN_USE`.

#### B. Announcements & AI Drafting
- **Admin Endpoints (`/api/admin/announcements`, `/api/admin/announcements/[id]`, `/api/admin/announcements/draft`):**
  - Create/edit/pin/expire/delete notices. `POST /api/admin/announcements/draft` uses `getAIProvider().generateStructuredJSON(..., AnnouncementDraftSchema)` returning `{ title, body, suggestedPriority }`, logs `AI_ANNOUNCEMENT_DRAFTED`, and never auto-publishes.
- **Role-Scoped Feeds (`GET /api/teacher/announcements`, `GET /api/student/announcements`):**
  - Hide expired (`expiresAt < now`), sort `isPinned DESC, createdAt DESC`.
  - Teachers see `ALL`, `TEACHERS`, `DIVISION` matching any division (`PRIMARY`/`SECONDARY`) of their active-term classes/subjects, or `CLASS` matching any `SchoolClass` they teach or serve as `classTeacherId`.
  - Students see `ALL`, `STUDENTS`, `DIVISION` matching their `StudentProfile.gradeLevel` division (or active `ClassPlacement` division), or `CLASS` matching their active `ClassPlacement.schoolClassId`.

#### C. Student Profiles, Class Placements & Bulk CSV Onboarding (`src/lib/admin/csv.ts`)
- **Extended User Management:** `POST`/`PATCH /api/admin/users` supports optional `StudentProfile` fields (`studentNumber`, `gradeLevel`, `scholarType`, `boardingHouse`, `guardianName`, `guardianEmail`, `guardianPhone`, `emergencyContact`, `academicStatus`). `POST` without profile fields leaves `studentProfile: null`. `User.isActive` remains the sole login switch; `academicStatus` (`GRADUATED | WITHDRAWN`) blocks new class placements, enrollments, fee invoicing, rollover, and approval requests (`409 STUDENT_NOT_ACTIVE`).
- **CSV Bulk Import (`POST /api/admin/users/import`):**
  - Accepts RFC-4180 CSV (`<= 500` rows) with headers `name,email,studentNumber,gradeLevel,scholarType,boardingHouse,guardianName,guardianEmail,guardianPhone,emergencyContact` (and optional `password`). Required per row: `name`, `email`, `studentNumber`, `gradeLevel`; optional: `scholarType` (defaults `DAY`), `boardingHouse`, guardian/emergency fields, `password` (defaults `DemoPass123!`).
  - Supports `dryRun: boolean` returning row-level validation/uniqueness errors (`400` on commit failure) and commits atomically inside `prisma.$transaction`, logging `USERS_BULK_IMPORTED`.
- **Class Placement & Compulsory Subject Enrollment (`POST /api/admin/classes/[classId]/place`):**
  - Accepts `studentIds[]` or `gradeLevel` filter; verifies active term (`409 TERM_INACTIVE`), `ACTIVE` student status (`409 STUDENT_NOT_ACTIVE`), and `SchoolClass.capacity` (`409 CLASS_CAPACITY_EXCEEDED`); upserts `ClassPlacement` for `(studentId, termId)` and auto-enrolls placed students into every `isCompulsory: true` Class Subject of that `SchoolClass` (skipping & reporting timetable/room conflicts without corrupting partial state), logging `CLASS_PLACEMENTS_UPDATED`.

#### D. Official Termly Report Cards, CSV Exports & Term/Year-End Rollover (`src/lib/admin/transcripts.ts`, `src/lib/analytics/zimsecGrading.ts`)
- **Termly Report Card (`GET /api/admin/records/report-card/[studentId]?termId=...`, `PATCH /api/admin/records/report-card/[studentId]/remark`):**
  - Admin read-only view (plus Student read-only view of own report card via `/student` and Class Teacher read-only view for homeroom pupils): aggregates finalized/effective subject percentages (0–100%), ZIMSEC Unit (`1–9`) or O/A-Level Grade (`A–U` / `A–F` + Points), graded/total assignment counts, class rank (`position / classSize` ordered by cumulative percentage average across active subjects within the same `SchoolClass`, standard competition ranking `1, 1, 3` on exact 1-decimal ties; pupils with `null` overall average are unranked and excluded from `classSize`), attendance %, and Class Teacher + Head Remarks. **Never** reads or exposes `Submission.content` or assignment-level teacher feedback.
  - `PATCH .../remark`: allows `ADMIN` to save `headRemark`, and adds a homeroom guard (`requireClassTeacher(classId, teacherId)`) allowing `SchoolClass.classTeacherId` to view read-only aggregated report-card summaries (without other teachers' raw assignment/submission text) and save `classTeacherRemark` via `GET/PATCH /api/teacher/classes/[classId]/report-cards`, writing `REPORT_REMARK_UPDATED` audit log.
- **CSV Operational Exports (`GET /api/admin/records/export?type=...`):**
  - Supports `type = rosters | attendance | at-risk | fees` (active term default, optional `termId`), formula-injection sanitized (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`), `fees` export strictly separated by `currency` (`USD` / `ZWG`), logging `DATA_EXPORTED`.
- **Smart Term & Year-End Rollover (`POST /api/admin/terms/rollover`):**
  - Accepts `mode: "INTRA_YEAR" | "YEAR_END"`, `sourceTermId`, destination term (`targetTermId` or `{ name, academicYear, termNumber, startDate, endDate }`), `activateTargetTerm: boolean`, `cloneClassesAndSubjects: boolean`, `carryPlacements: boolean`, and `promoteGradeLevels: GradeLevel[]`.
  - Runs atomically in `prisma.$transaction`:
    - `INTRA_YEAR` (`Term 1->2` / `Term 2->3`): clones `SchoolClass`es & their `Class Subject` shells (`Course`, unscheduled—never copies `ScheduleSlot`s, assignments, submissions, or attendance), and if `carryPlacements: true` copies active `ClassPlacement`s + subject enrollments at the same grade/stream.
    - `YEAR_END` (`Term 3 -> Term 1` next year): promotes selected active `StudentProfile`s (`GRADE_1 -> ... -> GRADE_7 -> FORM_1 -> ... -> FORM_6 -> GRADUATED`, setting `academicStatus = 'GRADUATED'`), and if `cloneClassesAndSubjects: true` creates empty unscheduled `SchoolClass` + `Class Subject` shells for the new term.
    - Logs `TERM_ROLLOVER`.

#### E. School Approvals Queue
- **Student Endpoints (`/api/student/requests`):**
  - `STREAM_TRANSFER`: target `targetClassId` must be in active term, same `level` as student's current active placement, `!== currentClassId`, with available `SchoolClass.capacity`.
  - `SUBJECT_CHANGE` (`ADD` | `DROP`): restricted to Secondary `FORM_3`–`FORM_6` students and non-compulsory subjects (`isCompulsory === false`, `400 COMPULSORY_SUBJECT` otherwise). For `ADD`, eligible subjects are active-term electives belonging to the student's own `SchoolClass`, another `SchoolClass` at the **same `level`**, or unattached electives (`schoolClassId === null`) (`400 INVALID_SUBJECT_LEVEL` otherwise), pre-checking room capacity & schedule conflict (`409`); `DROP` requires current `ACTIVE` enrollment.
  - Blocks duplicate `PENDING` requests (`409`) and `GRADUATED`/`WITHDRAWN` students (`409 STUDENT_NOT_ACTIVE`).
- **Teacher Endpoints (`/api/teacher/requests`):**
  - `TEACHER_LEAVE`: `leaveStartDate <= leaveEndDate` (`YYYY-MM-DD`), optional `courseId` (owned by teacher), `reason`.
- **Admin Endpoints (`/api/admin/approvals`, `/api/admin/approvals/[requestId]`):**
  - Atomic decision (`PENDING -> APPROVED | REJECTED`, `409 REQUEST_ALREADY_DECIDED`):
    - `STREAM_TRANSFER` approval: updates the single `(studentId, termId)` `ClassPlacement` row in-place to `schoolClassId = targetClassId, status = 'ACTIVE', placedAt = now`, soft-drops all active enrollments belonging to the old stream (`course.schoolClassId === oldClassId`, leaving shared `schoolClassId === null` enrollments active), and enrolls the student in `targetClassId`'s compulsory subjects (checking capacity & timetable conflicts).
    - `SUBJECT_CHANGE` approval: `ADD` checks capacity & timetable conflict and upserts `Enrollment` (`ACTIVE`); `DROP` sets `Enrollment` (`DROPPED`).
    - `TEACHER_LEAVE` approval: leaves `Course.teacherId` unchanged; if `substituteTeacherId` (Relief Teacher) is provided, validates active `TEACHER`, `!== requesterId`, and zero active-term `ScheduleSlot` conflict against covered subject(s) (`courseId` or all requester active-term subjects) (`409 SCHEDULE_CONFLICT`), granting temporary access (`requireOwnedCourse` + `/api/teacher/courses` + `/teacher/schedule`) during `[leaveStartDate, leaveEndDate]` (`UTC YYYY-MM-DD` inclusive).

#### F. Dual-Currency Fees & Levies (`src/lib/admin/fees.ts`)
- Integer cents (`amountCents > 0`) per currency (`USD` | `ZWG`); dynamic status rule (`PAID` when `paidCents >= amountCents`, else `OVERDUE` if `now > dueDate`, else `PARTIAL` if `paidCents > 0`, else `UNPAID`).
- `FeeTemplate` targeting filters active students (`isActive && academicStatus === 'ACTIVE'`) by optional `division`, optional `gradeLevel`, and `scholarType` (`ALL | DAY | BOARDING` — matching profile-less students only when `division === null && gradeLevel === null && scholarType === 'ALL'`).
- `POST .../payments`: transactional, enforces `payment.currency === invoice.currency` (`400 CURRENCY_MISMATCH`) and `0 < amountCents <= remainingCents` (`409 PAYMENT_EXCEEDS_BALANCE`).
- **Admin Overview KPIs (`/api/admin/overview`):** Includes `pendingApprovalsCount`, `usdCollection` (`billedCents`, `collectedCents`, `outstandingCents`, `overdueCount`), and `zwgCollection` (`billedCents`, `collectedCents`, `outstandingCents`, `overdueCount`) strictly separated and scoped to the **active term** (matching academic KPIs), while `/admin/fees` displays all terms by default (with term & status filters) so unpaid/overdue arrears from prior terms stay visible and collectable after rollover.

### 5.3 UI Navigation & Cross-Role Hooks *(Our call)*
- **Admin Sidebar (`src/app/admin/nav.ts` — zero assignment/grading routes):**
  1. `Overview` (`/admin`) — active term (`Term 3 2026`), pending approvals KPI, separate USD & ZWG fee collection KPIs, AI School Summary.
  2. `Users & Profiles` (`/admin/users`) — Student Profiles (`studentNumber`, `GRADE_1`–`FORM_6`, `DAY | BOARDING`, boarding house, guardians) + CSV Bulk Import modal (`dryRun` preview + commit).
  3. `Classes, Terms & Subjects` (`/admin/courses`) — Terms + Rollover/Promotion wizard, Homeroom Classes/Streams (`SchoolClass`) + Class Placement, and Class Subjects (`Course`) + bulk subject enrollment.
  4. `Timetable & Rooms` (`/admin/schedule`) — Rooms directory + Mon–Sat weekly timetable grid + conflict-checked slot builder.
  5. `Announcements` (`/admin/announcements`) — Targeted notices (`ALL | TEACHERS | STUDENTS | DIVISION | CLASS`) + AI Draft assistant (`AIErrorBanner`).
  6. `Approvals` (`/admin/approvals`) — Queue for Stream Transfers, Subject Changes, and Teacher Leave / Relief Teacher assignment.
  7. `Report Cards & Exports` (`/admin/records` + `/admin/records/report-card/[studentId]`) — Search pupils, open printable ZIMSEC Termly Report Cards, enter Head's Remark, download CSV exports.
  8. `Fees & Levies` (`/admin/fees`) — Dual-currency USD & ZWG Fee Templates, bulk/single invoice generation, status filters, Record Payment modal.
  9. `Audit Logs` (`/admin/audit-logs`) — All existing + new operational audit actions.
- **Teacher Portal Hooks:** Announcements banner on `/teacher`, Class Teacher remark modal for homeroom classes, `/teacher/schedule` (weekly timetable including relief coverage badge), `/teacher/requests` (submit/track leave requests).
- **Student Portal Hooks:** Announcements banner on `/student`, `/student/schedule` (weekly timetable), `/student/requests` (Stream Transfer & Subject Combination Change requests), `/student/fees` (read-only dual-currency USD & ZWG fee statement & payment history).

### 5.4 Seed Realignment (`prisma/seed.ts` — *Our call*)
Replaces university demo fixtures with an authentic Zimbabwean school (`Term 3 2026`, `academicYear: 2026, termNumber: 3`) while keeping `admin@edupulse.local` and `DemoPass123!`:
- **4 Classes / Streams:**
  - `Grade 6 East` (`PRIMARY`, `GRADE_6`, Class Teacher: `mr.moyo@edupulse.local`) — Primary Core subjects (`Mathematics`, `English Language`, `ChiShona`).
  - `Form 2A` (`SECONDARY`, `FORM_2`, Class Teacher: `mrs.ncube@edupulse.local`) — ZJC subjects (`Mathematics`, `Combined Science`, `English Language`).
  - `Form 4 Science` (`SECONDARY`, `FORM_4`, Class Teacher: `prof.clarke@edupulse.local` -> renamed/kept cleanly as `mr.chikwanda@edupulse.local` or documented demo accounts in `README.md` & `/login`) — O-Level subjects (`Physics`, `Mathematics`, `Computer Science` [elective]).
  - `Upper 6 Commercials` (`SECONDARY`, `FORM_6`, Class Teacher: `ms.dube@edupulse.local`) — A-Level subjects (`Accounting`, `Economics`, `Business Studies` [elective]).
- **16 Students** (`student1@edupulse.local`–`student16@edupulse.local`) distributed 4 per class across Primary (`Grade 6`), ZJC (`Form 2`), O-Level (`Form 4`), and A-Level (`Upper 6`), with realistic Zimbabwean names, `DAY`/`BOARDING` mix (with boarding houses like `"Nyanga House"`, `"Matopos House"`), guardian contacts, and the v1 academic personas preserved (high achiever, declining mid-term with missing work, low attendance, borderline watch) so Teacher Early Warning & Student Study Coach continue to shine.
- **4 Rooms + Conflict-Free Weekly Timetable**, **3 Announcements**, **3 Pending Approval Requests** (`STREAM_TRANSFER`, `SUBJECT_CHANGE`, `TEACHER_LEAVE`), **Term Report Remarks**, and **USD + ZWG Fee Templates, Invoices & Payments** covering `PAID`, `PARTIAL`, `UNPAID`, and `OVERDUE` statuses.
- Existing v1 tests (`tests/db/seed.test.ts`, `tests/auth/auth.test.ts`, `tests/analytics/studentMetrics.test.ts`, `tests/api/*.test.ts`) will be updated cleanly to reference the Zimbabwean seed fixtures.

---

## 6. What's Left to the Builder

- Visual styling, Tailwind spacing/badges, responsive grids, and `@media print` report-card typography.
- Exact Next.js route breakdown, Prisma migration SQL, AI prompt wording for `AnnouncementDraftSchema`, and unit/integration test organization.
