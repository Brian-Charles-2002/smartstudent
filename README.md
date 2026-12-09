# EduPulse — Zimbabwean School Administration & Learning Insights Platform

EduPulse is a local-first, full-stack school operations, ZIMSEC academic analytics, and learning insights platform built for Zimbabwean **Grade 1–Form 6** schools (Primary `Grade 1–7` & Secondary `Form 1–6 / Lower 6 & Upper 6`). Built with Next.js (App Router), TypeScript, Tailwind CSS v4, Prisma (SQLite), Recharts, and optional live AI integrations (Google Gemini / OpenAI).

## Key Features

- **Strict 3-Role Server-Side RBAC (`ADMIN`, `TEACHER`, `STUDENT`)**
  - Signed HTTP-only JWT session cookies (`jose`) verified on every protected route and API handler.
  - Unauthenticated/stale/inactive sessions return `401`; wrong-role or non-owned resource access returns `403`; lifecycle/schedule/capacity conflicts return `409`.
  - **Academic Boundary:** Administrators run school operations and read finalized report cards and exports—they never create, assign, edit, or grade coursework and never read raw `Submission.content` or `Submission.feedback`.
- **Admin Portal (`/admin`)**
  - **Overview (`/admin`):** School-wide academic KPIs, pending approvals queue count, dual-currency **USD & ZWG** fee collection summaries, department attainment chart, and AI Executive School Summary.
  - **Users & Onboarding (`/admin/users`):** Full lifecycle management (`ADMIN`, `TEACHER`, `STUDENT`) with Zimbabwean scholar profiles (`studentNumber`, `gradeLevel`, `DAY` / `BOARDING`, `boardingHouse`, `guardianName`, `guardianPhone`, `guardianEmail`, `emergencyContact`, `academicStatus`), plus RFC-4180 **Bulk CSV Student Import** with dry-run validation.
  - **Classes, Terms & Subjects (`/admin/courses`):** Term management (`Term 3 2026`), year-end **Grade 1 → Form 6 Promotion & Rollover** (`FORM_6` → `GRADUATED`), Homeroom `SchoolClass` streams (`Grade 6 East`, `Form 2A`, `Form 4 Science`, `Form 4 Arts`, `Upper 6 Commercials`) with Class Teacher assignment, pupil placement, Class Subjects (`isCompulsory` / elective), and subject enrollments.
  - **Schedule & Rooms (`/admin/schedule`):** Classroom/lab management and conflict-free Monday–Saturday timetable scheduling (checks room, teacher, and student double-booking and room capacity).
  - **Announcements (`/admin/announcements`):** Targeted notices (`ALL`, `TEACHERS`, `STUDENTS`, `DIVISION`, `CLASS`) with pinning, priority (`NORMAL`, `IMPORTANT`, `URGENT`), expiry dates, and optional AI notice drafting (`POST /api/admin/announcements/draft`).
  - **Approvals (`/admin/approvals`):** Review queue for **Stream Transfers** (`STREAM_TRANSFER`), Form 3–6 **Subject Combination Changes** (`SUBJECT_CHANGE`), and **Teacher Leave & Relief Coverage** (`TEACHER_LEAVE` with conflict-checked `substituteTeacherId`).
  - **Records & Reports (`/admin/records`, `/admin/records/report-card/[studentId]`):** Printable official Zimbabwean Termly Report Cards with ZIMSEC grading, class rankings, Head's remarks, and formula-safe CSV operational exports (`rosters`, `attendance`, `at-risk`, `fees`).
  - **Fees & Invoices (`/admin/fees`):** Dual-currency **USD & ZWG** fee templates, bulk/ad-hoc invoicing, and payment receipts (`CASH`, `ECOCASH`, `BANK_TRANSFER`, `ZIPIT`, `CARD`, `BURSARY`).
  - **Audit Logs (`/admin/audit-logs`):** Filterable audit trail recording every state-changing mutation and AI call.
- **Teacher Portal (`/teacher`)**
  - **Class Subjects & Notices (`/teacher`):** Assigned active-term Class Subjects, **Relief Coverage** badges for temporary substitute assignments, pinned/priority staff notices banner, and **Homeroom Class Teacher Report Cards** section to review pupil ZIMSEC attainment and enter `classTeacherRemark`.
  - **Classroom Workspace (`/teacher/courses/[courseId]`):** Assignment creation, submission grading with optional AI feedback drafting, session attendance register, deterministic at-risk detection, and AI Early-Warning & Class Weak-Spot insights.
  - **Timetable (`/teacher/schedule`):** Weekly Monday–Saturday timetable showing owned subjects and Relief Coverage periods.
  - **Leave Requests (`/teacher/requests`):** Submit and track `TEACHER_LEAVE` requests (full leave or subject-specific) and assigned relief teachers.
- **Student Portal (`/student`)**
  - **Dashboard & Report Card (`/student`):** School/class notices banner, overall 0–100% average with **ZIMSEC Unit/Grade badges**, attendance rate, upcoming deadlines, assessment score trend chart, Class Subject cards, and a read-only **Termly Report Card Summary**.
  - **Subject Workspace (`/student/courses/[courseId]`):** View assignments, submit text/markdown work (locked once graded or in inactive terms), and review attendance history.
  - **AI Study Coach (`/student/coach`):** Cached & regenerable Weekly Study Plan grounded in live student metrics and persistent Progress Q&A chat.
  - **Timetable (`/student/schedule`):** Weekly Monday–Saturday lesson timetable with rooms and teachers.
  - **Requests (`/student/requests`):** Submit and track **Stream Transfer** (`STREAM_TRANSFER`) and Form 3–6 **Subject Combination Change** (`SUBJECT_CHANGE`) requests.
  - **Fees & Statements (`/student/fees`):** Read-only dual-currency **USD & ZWG** fee statements, invoice statuses (`PAID`, `PARTIAL`, `UNPAID`, `OVERDUE`), and payment history.

---

## ZIMSEC Grading Scale (0–100% Deterministic Mapping)

All continuous assessment marks are recorded on a consistent **0–100%** scale and deterministically mapped in [`src/lib/analytics/zimsecGrading.ts`](src/lib/analytics/zimsecGrading.ts) based on the scholar's grade level:

| Division & Level | ZIMSEC Scale | Band Mapping | Pass Threshold |
| --- | --- | --- | --- |
| **Primary (`GRADE_1` – `GRADE_7`)** | **Primary Units (`1–9`)** | `1` (90–100%), `2` (80–89%), `3` (70–79%), `4` (60–69%), `5` (50–59%), `6` (45–49%), `7` (40–44%), `8` (30–39%), `9` (<30%) | **Unit `1–6`** (`>= 45%`) |
| **ZJC & O-Level (`FORM_1` – `FORM_4`)** | **Letter Grades (`A–U`)** | `A` (75–100%), `B` (65–74%), `C` (50–64%), `D` (40–49%), `E` (30–39%), `U` (<30%) | **Grade `C` or better** (`>= 50%`) |
| **A-Level (`FORM_5` / Lower 6, `FORM_6` / Upper 6)** | **Grades & Points (`A–F`, `5–0`)** | `A` = 5 pts (75%+), `B` = 4 pts (65–74%), `C` = 3 pts (55–64%), `D` = 2 pts (45–54%), `E` = 1 pt (40–44%), `O` = 0 pts (35–39%), `F` = 0 pts (<35%) | **Grade `E` or better** (`>= 40%`) |

---

## Dual-Currency USD & ZWG Fees

- All monetary amounts (`FeeTemplate.amountCents`, `StudentInvoice.amountCents`, `InvoicePayment.amountCents`) are stored in **integer cents (`amountCents > 0`)** alongside an explicit currency (`USD` or `ZWG`).
- **`USD` and `ZWG` ledgers are strictly separated** across APIs, CSV exports, Admin KPIs, and `/student/fees`—amounts are never mixed or summed across currencies.
- Payments strictly require matching the invoice's currency and cannot exceed the remaining balance; invoice statuses (`UNPAID`, `PARTIAL`, `PAID`, `OVERDUE`) are computed deterministically from paid cents and due date.
- Supported payment methods: `CASH`, `ECOCASH`, `BANK_TRANSFER`, `ZIPIT`, `CARD`, `BURSARY`.

---

## CSV Bulk Student Import Format

Administrators can bulk-import scholars on `/admin/users` (or via `POST /api/admin/users/import` with `{ csvText, dryRun }`, max **500 rows** per import).

- **Required header columns:**
  `name,email,studentNumber,gradeLevel,scholarType,boardingHouse,guardianName,guardianEmail,guardianPhone,emergencyContact`
- **Optional header column:**
  `password` (6–128 characters; when omitted, a secure random password is generated)
- **Column rules:**
  - `gradeLevel`: `GRADE_1`..`GRADE_7` or `FORM_1`..`FORM_6`
  - `scholarType`: `DAY` or `BOARDING` (defaults to `DAY` if blank)
  - `email` and `studentNumber`: unique across CSV and existing database records
  - All CSV exports apply RFC-4180 quoting and spreadsheet formula-injection neutralization (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## Prerequisites

- **OS:** Windows (verified on Windows with PowerShell; also compatible with macOS/Linux)
- **Node.js:** v24+
- **npm:** v12+
- **Git**

Zero external database or cache services are required—data is stored locally in `prisma/dev.db` via Prisma + SQLite.

## Local Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables (`.env.local`)**

   Copy `.env.example` to `.env.local` (or create `.env.local`) in the project root:

   ```env
   DATABASE_URL="file:./dev.db"
   # Required in production (NODE_ENV=production); dev/test uses a local fallback when omitted
   JWT_SECRET="replace-with-a-long-random-secret-for-local-dev"

   # Leave empty to auto-detect from configured API keys, or set explicitly to "gemini" or "openai"
   AI_PROVIDER=""
   GEMINI_API_KEY=""
   GEMINI_MODEL="gemini-2.5-flash"
   OPENAI_API_KEY=""
   OPENAI_MODEL="gpt-4o-mini"

   # Set to "true" to show quick-fill demo account buttons on /login
   NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS="true"
   ```

   > **Note:** Real AI calls are only triggered when `GEMINI_API_KEY` or `OPENAI_API_KEY` is configured. Without an API key, non-AI school operations work normally and AI endpoints return `503 AI_NOT_CONFIGURED`.

3. **Run database migrations and seed demo data (`Term 3 2026`)**

   ```bash
   npx prisma migrate dev
   npx prisma db seed
   ```

4. **Start the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Demo Accounts (`Term 3 2026`)

All seeded demo accounts use the password **`DemoPass123!`**:

| Role | Name | Email(s) | Scope / Homeroom | Portal |
| --- | --- | --- | --- | --- |
| **Admin** | Mrs. Rudo Chimonyo | `admin@edupulse.local` | School Head / Operations | `/admin` |
| **Teacher** | Mr. Tafadzwa Moyo | `mr.moyo@edupulse.local` | Grade 6 East (Primary) | `/teacher` |
| **Teacher** | Mrs. Sipho Ncube | `mrs.ncube@edupulse.local` | Form 2A & Form 4 Arts | `/teacher` |
| **Teacher** | Mr. Farai Chikwanda | `mr.chikwanda@edupulse.local` | Form 4 Science (O-Level) | `/teacher` |
| **Teacher** | Ms. Nomsa Dube | `ms.dube@edupulse.local` | Upper 6 Commercials (A-Level) | `/teacher` |
| **Students** | Grade 6 East | `student1@edupulse.local` – `student4@edupulse.local` | Primary (`GRADE_6`, Day & Boarding) | `/student` |
| **Students** | Form 2A | `student5@edupulse.local` – `student8@edupulse.local` | ZJC (`FORM_2`, Day & Boarding) | `/student` |
| **Students** | Form 4 Science | `student9@edupulse.local` – `student12@edupulse.local` | O-Level (`FORM_4`, Day & Boarding) | `/student` |
| **Students** | Upper 6 Commercials | `student13@edupulse.local` – `student16@edupulse.local` | A-Level (`FORM_6`, Day & Boarding) | `/student` |

---

## Testing & Verification

- **Run full Vitest unit & API integration suite:**

  ```bash
  npx vitest run
  ```

- **Type-check:**

  ```bash
  npx tsc --noEmit
  ```

- **Production build:**

  ```bash
  npm run build
  ```
#   s m a r t s t u d e n t  
 