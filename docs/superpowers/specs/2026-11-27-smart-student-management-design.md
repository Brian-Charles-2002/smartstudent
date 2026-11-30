# EduPulse — AI-Powered Smart Student Management System Design

**Date:** 2026-11-27  
**Status:** Draft for approval  
**Approach Selected:** Option 1 — Unified Next.js (TypeScript) + Prisma + SQLite

---

## 1. Intent & The Why

EduPulse is a local-demo Smart Student Management System designed to behave like a production web application rather than a static prototype or mock chatbot. It serves three distinct day-to-day roles in a school:

- **Admin:** Runs overall school operations (users, academic terms, courses, teacher assignments, student enrollments, audit log, and school-wide AI insights) and **explicitly cannot** create, assign, or grade coursework.
- **Teacher:** Manages assigned classrooms (assignments, submission grading, daily attendance) and uses AI grounded in classroom records for early warning flags, class weak-spot summaries, and personalized feedback drafts.
- **Student:** Tracks their own academic progress (grades, attendance, upcoming deadlines, teacher feedback), submits coursework, and uses an AI Personal Study Coach (tailored weekly study plan and grounded progress Q&A).

The core idea is that every AI capability works directly off real relational database records (grades, weights, submission status, attendance) rather than inventing generic advice.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Strict 3-Role RBAC (`ADMIN`, `TEACHER`, `STUDENT`):** Enforced server-side on every API route and reflected in role-specific navigation and routes.
2. **Complete Admin Operations:** User creation/editing/deactivation, term lifecycle management, course creation and teacher assignment, student enrollment management, audit log inspection, and school-wide AI executive summaries—with zero access to coursework assignment or grading.
3. **Complete Teacher Classroom Workflow:** View assigned courses and rosters, create assignments (with topic tags, weights, max score, and due date), grade student submissions with optional AI-drafted feedback, record daily attendance, inspect AI Early Warning alerts, and generate AI Class Weak-Spot summaries.
4. **Complete Student Progress Workflow:** View personal overall weighted average (0–100% scale), attendance rate, grade trends, and upcoming deadlines; submit assignments and read graded feedback; use an AI Personal Study Coach for a tailored weekly study plan and grounded progress Q&A (including "what do I need on X to reach Y%?" calculations).
5. **Production-Grade Local Behavior:** Password hashing (`bcryptjs`), signed HTTP-only JWT session cookies (`jose`), Zod validation on API requests and structured AI outputs, Prisma + SQLite migrations, audit logging on state-changing mutations, cached AI insights with on-demand regeneration, and realistic pre-seeded demo data.
6. **Live Multi-Provider AI Integration:** Uses the user's real API key(s) configured in `.env.local`, supporting **Gemini** (`@google/genai`, default) and **OpenAI** (`openai`).

### Non-Goals (Out of Scope for v1)
- Parent/guardian portal or external messaging (email/SMS/push notifications).
- Tuition, billing, or financial aid workflows.
- Live video classrooms or real-time WebSocket chat rooms.
- Binary file/cloud blob storage for submissions (v1 uses rich text / markdown / URL link submissions).
- Multi-tenant school district isolation or cloud deployment/CI pipelines.

### Anti-Goals (Must Never Happen)
- An Admin able to create, edit, assign, or grade assignments via either the UI or any API endpoint.
- Hardcoded or fake AI responses masquerading as live AI output when no API key is present or an API call fails.
- Client-side-only permission hiding where direct API requests succeed across roles or across another user's courses/records (all unauthorized requests must return `401` or `403` server-side).
- An empty database on first launch that forces manual setup before the system can be demonstrated.

---

## 3. Constraints

- **Local Environment:** Windows workstation with Node.js v24, npm 12, and Git. After initial setup (`npm install`, Prisma migrate + seed), the entire app starts with a single `npm run dev` command.
- **Zero External Services Required Locally:** Uses SQLite (`prisma/dev.db`) via Prisma ORM while keeping schema types compatible with PostgreSQL for future production migration.
- **Real API Keys & Honest Failures:** Reads `GEMINI_API_KEY` and/or `OPENAI_API_KEY` from `.env.local`. If no valid key is configured for the active provider, AI endpoints return `503 Service Unavailable` with a clear configuration message, and the UI shows an actionable banner without breaking core CRUD/grading/attendance features.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **1. Unified Next.js (TypeScript) + Prisma + SQLite** | Single App Router codebase for UI + REST API routes, Prisma + SQLite, signed HTTP-only cookies, Zod + AI SDKs. | Frontend and backend share one process/repo rather than separate microservices. | **Chosen by user** — fastest path to production-grade local behavior with one startup command and end-to-end type safety. |
| **2. React (Vite) + Python FastAPI + SQLite** | Separate React SPA and Python FastAPI server with SQLAlchemy/Alembic and Swagger `/docs`. | Two servers to start/manage and duplicated TypeScript/Pydantic contracts. | Rejected in favor of unified single-command stack. |
| **3. Express + React + PostgreSQL (Docker)** | Decoupled Node API and React UI backed by containerized PostgreSQL. | Requires Docker Desktop running locally and adds reset overhead for demos. | Rejected for local demo ergonomics. |

---

## 5. Architecture & Design Details

*(Decisions explicitly made by the user vs. architectural calls proposed by us are noted below.)*

### 5.1 Tech Stack *(Our call, following user's Option 1 selection)*
- **Framework:** Next.js (App Router, TypeScript) with Tailwind CSS.
- **Database & ORM:** Prisma ORM over SQLite (`prisma/dev.db`).
- **Validation:** `zod` for all API request bodies, query parameters, and structured AI JSON outputs.
- **Authentication:** `bcryptjs` for password hashing; `jose` for HS256-signed JWTs stored in an HTTP-only, `SameSite=Lax` cookie (`edupulse_session`).
- **AI SDKs:** `@google/genai` (default model `gemini-2.5-flash`) and `openai` (optional model `gpt-4o-mini`), selected via `AI_PROVIDER` in `.env.local` (auto-detecting if only one key is present).
- **Charts:** `recharts` for grade trends, attendance summaries, and department comparisons.

### 5.2 Authentication & Role-Based Access Control *(Our call)*
- **Endpoints:**
  - `POST /api/auth/login` — verifies email, `isActive === true`, and bcrypt password hash; issues HTTP-only session cookie; writes `AuditLog` entry.
  - `POST /api/auth/logout` — clears session cookie.
  - `GET /api/auth/me` — returns sanitized current user profile (`id`, `name`, `email`, `role`).
- **Server Guards (`src/lib/auth/guards.ts`):**
  - `requireSession()` returns `401 Unauthorized` when missing/invalid/inactive.
  - `requireRole(allowedRoles)` returns `403 Forbidden` when the user's role is outside `allowedRoles`.
- **Ownership & Isolation Rules:**
  - **Admin (`/api/admin/*`):** `ADMIN` only. Has **no** routes or permissions for creating assignments, submitting work, or grading. Requests from an Admin to `/api/teacher/*` or `/api/student/*` return `403 Forbidden`.
  - **Teacher (`/api/teacher/*`):** `TEACHER` only. Every course, assignment, submission, attendance, and AI course-insight call verifies `course.teacherId === session.userId` (returns `403` otherwise).
  - **Student (`/api/student/*`):** `STUDENT` only. Every enrollment, grade, attendance, submission, and study coach call scopes strictly to `session.userId` and verifies an `ACTIVE` enrollment in the target course (`DROPPED` enrollments revoke write/view access to active coursework while preserving historical records).
- **Lifecycle, Grading & Grading-Scale Rules *(Our call)*:**
  - **Active-Term Scoping:** Only one `Term` is active at a time. Admin KPIs, `SCHOOL_SUMMARY` insights, Teacher active dashboards, and Student overall averages / Study Coach math scope strictly to courses in the active term. Courses in inactive/past terms are read-only for assignment creation, submissions, grading, and attendance.
  - **Unenrollment & User Deactivation:** Unenrolling a student sets `Enrollment.status = DROPPED` (preserving existing submissions, grades, and attendance for audit/history, while excluding dropped enrollments from active course averages, attendance rates, and Early Warning counts). Deactivating a `TEACHER` who currently teaches courses in the active term is blocked (`409 Conflict`) until their active-term courses are reassigned; deactivating a `STUDENT` excludes them from active course averages, attendance rates, and Early Warning counts.
  - **Late Submissions & Re-Grading:** Students may submit or update work after `dueDate` as long as `status !== GRADED` (the submission is recorded with `isLate = true`). Teachers may grade an unsubmitted past-due `MISSING` assignment directly (e.g., recording `0` and feedback, creating/updating the `Submission` row as `GRADED`) and may update `score` and `feedback` on already-`GRADED` submissions.
  - **Grading Scale:** All course grades, overall student averages, school averages, Early Warning thresholds, and Study Coach targets use a consistent **0–100% scale** (assignment-weighted within each course, equal-weighted across active-term courses). No separate credit-hour or 4.0 GPA table is required for v1.
- **Route Protection:** Next.js middleware redirects unauthenticated browser requests on `/admin/*`, `/teacher/*`, `/student/*` to `/login`, and redirects mismatched roles to their own dashboard (`/admin`, `/teacher`, or `/student`).

### 5.3 Core Data Model (Prisma Schema — *Our call*)
1. `User`: `id`, `email` (unique), `name`, `passwordHash`, `role` (`ADMIN | TEACHER | STUDENT`), `isActive` (boolean, default `true`), `createdAt`, `updatedAt`.
2. `Term`: `id`, `name`, `startDate`, `endDate`, `isActive` (boolean — only one term is active at a time; activating a term runs in a transaction that deactivates the others), `createdAt`.
3. `Course`: `id`, `code` (e.g. `CS-101`, unique per term via `@@unique([termId, code])`), `title`, `department`, `description`, `termId` (FK -> `Term`), `teacherId` (FK -> `User`, teacher), `createdAt`.
4. `Enrollment`: `id`, `courseId` (FK), `studentId` (FK -> `User`, student), `status` (`ACTIVE | DROPPED`, default `ACTIVE`), `enrolledAt`, `droppedAt` (nullable). Unique constraint `[courseId, studentId]`.
5. `Assignment`: `id`, `courseId` (FK), `title`, `description`, `topic` (e.g., `"Recursion"`, `"Linear Equations"`), `maxScore` (float), `weight` (float, relative weight within course), `dueDate`, `createdById` (FK -> `User`, teacher), `createdAt`.
6. `Submission`: `id`, `assignmentId` (FK), `studentId` (FK), `content` (text/markdown/link), `status` (`MISSING | SUBMITTED | GRADED`), `isLate` (boolean, default `false`), `score` (nullable float), `feedback` (nullable text), `submittedAt` (nullable), `gradedAt` (nullable), `gradedById` (nullable FK). Unique constraint `[assignmentId, studentId]`.
7. `AttendanceRecord`: `id`, `courseId` (FK), `studentId` (FK), `date` (normalized UTC date string `YYYY-MM-DD` or `DateTime` truncated to day), `status` (`PRESENT | ABSENT | LATE | EXCUSED`), `note` (nullable), `recordedById` (FK). Unique constraint `[courseId, studentId, date]`.
8. `AIInsight`: `id`, `scope` (`SCHOOL | COURSE | STUDENT`), `targetId` (termId / courseId / studentId), `type` (`EARLY_WARNING | CLASS_WEAK_SPOTS | STUDY_PLAN | SCHOOL_SUMMARY`), `payloadJson` (JSON string validated by Zod), `provider`, `model`, `generatedAt`, `createdById`.
9. `StudyCoachMessage`: `id`, `studentId` (FK), `role` (`USER | ASSISTANT`), `content`, `createdAt`.
10. `AuditLog`: `id`, `actorId` (FK -> `User`), `action` (e.g. `USER_CREATED`, `COURSE_ASSIGNED`, `SUBMISSION_GRADED`, `AI_INSIGHT_GENERATED`), `entityType`, `entityId`, `metadataJson`, `createdAt`.

### 5.4 Role Surfaces & Workflows *(User-defined roles; page structure is our call)*

#### Admin (`/admin`)
- **Overview Dashboard:** School-wide KPIs (active students, teachers, courses, overall attendance rate, school average grade, flagged at-risk count) + **AI School-Wide Insights** card (cached `SCHOOL_SUMMARY` with "Regenerate Insights" button).
- **Users Management:** List/filter users by role and active status; create new users (`ADMIN`, `TEACHER`, `STUDENT`); reset passwords; activate/deactivate accounts.
- **Terms & Courses Management:** Create/activate terms; create courses, edit course metadata, and assign/reassign teachers.
- **Enrollments Management:** Enroll or unenroll students in courses (with duplicate protection).
- **Audit Log:** Filterable chronological log of administrative, grading, and AI generation actions.
- *Explicit boundary:* No assignment creation, submission viewing, or grading UI anywhere in `/admin`.

#### Teacher (`/teacher`)
- **Classroom Overview:** Assigned courses with student counts, course average, attendance rate, and quick count of ungraded submissions & at-risk students.
- **Course Detail (`/teacher/courses/[courseId]`):** Tabs for:
  1. **Assignments & Grading:** Create assignments (title, topic, maxScore, weight, dueDate, description); inspect student submissions; enter score + write or **Draft AI Feedback** (populates editable textarea before teacher clicks Save Grade).
  2. **Attendance:** Pick a date and mark each enrolled student `PRESENT`, `ABSENT`, `LATE`, or `EXCUSED` in one batch save, plus view attendance percentages per student.
  3. **AI Insights (Early Warning & Class Weak Spots):**
     - *Early Warning Panel:* Lists students flagged by deterministic risk rules paired with AI-generated risk explanations, severity (`HIGH | MEDIUM | WATCH`), and suggested teacher interventions.
     - *Class Weak-Spot Summary:* Topic-by-topic performance breakdown plus AI-generated summary of concepts to reteach and recommended next classroom focus.

#### Student (`/student`)
- **Progress Dashboard:** Overall weighted average, attendance rate, upcoming due dates, grade trend chart across recent graded work, and course breakdown cards.
- **Course & Assignment Workspace (`/student/courses/[courseId]`):** View course assignments, due dates, weights, and attendance log; submit or update text/markdown coursework before grading; inspect graded score and teacher feedback.
- **AI Personal Study Coach (`/student/coach`):**
  - *Weekly Study Plan:* Structured 7-day / prioritized action plan generated from the student's lowest-scoring topics, missing/upcoming assignments, and attendance patterns; cached with a "Regenerate Plan" button.
  - *Grounded Progress Q&A Chat:* Persistent conversation history where the student can ask questions like *"What should I focus on this week?"* or *"What score do I need on the remaining assignments to reach an 85%?"*. Answers use real server-computed grade math injected into the system context.

### 5.5 AI Layer & Grounding Design *(User agreed to direction; architecture is our call)*
- **Provider Abstraction (`src/lib/ai/provider.ts`):**
  - Supports `generateStructuredJSON<T>(prompt, zodSchema)` and `generateChatResponse(systemPrompt, history, userMessage)`.
  - Reads `AI_PROVIDER` (`gemini` | `openai`), `GEMINI_API_KEY`, `OPENAI_API_KEY`, and optional model overrides (`GEMINI_MODEL`, `OPENAI_MODEL`) from environment variables.
- **Hybrid Deterministic + LLM Early Warning:**
  - Server computes exact facts per student per course (`src/lib/analytics/studentMetrics.ts`):
    - Weighted course average (over graded assignments, plus missing past-due assignments counted as 0 in "effective average").
    - Recent score trend (comparing latest graded work vs. prior average).
    - Missing past-due assignment count.
    - Attendance percentage (`(PRESENT + 0.5*LATE + EXCUSED) / totalRecorded` or explicit rule documented in code).
  - Risk candidate rules flag any student with effective average `< 70%`, attendance `< 80%`, `>= 2` missing past-due assignments, or a `>= 12` percentage-point drop.
  - AI receives **only** these verified metrics and produces a Zod-validated JSON report explaining *why* each student is flagged and suggesting concrete next steps—preventing hallucinated scores.
- **Grounded Study Coach Math:**
  - Before calling the LLM for Q&A or Study Plans, the server builds a deterministic `StudentProgressSnapshot` containing each course's current weighted average, graded assignments, remaining/ungraded weights, and exact target-grade feasibility math (so the AI never guesses arithmetic).
- **School-Wide Insights Privacy/Scope Boundary:**
  - Admin's `SCHOOL_SUMMARY` prompt receives **aggregated** department/course statistics (attendance rates, average scores, at-risk counts per course/department)—never raw individual assignment submission text—respecting the boundary that Admins manage overall operations rather than coursework.
- **Caching & Regeneration:**
  - `EARLY_WARNING`, `CLASS_WEAK_SPOTS`, `STUDY_PLAN`, and `SCHOOL_SUMMARY` are persisted in `AIInsight` so page loads are instant and predictable, with explicit "Generate / Regenerate" buttons that record a fresh `AIInsight` and `AuditLog` entry.

### 5.6 Demo Seeding & First-Run Experience *(Our call)*
- **`prisma/seed.ts` (idempotent):**
  - 1 active term (`Fall 2026`).
  - 1 Admin (`admin@edupulse.local`), 2 Teachers (`prof.clarke@edupulse.local`, `prof.patel@edupulse.local`), 12 Students (`student1@edupulse.local` … `student12@edupulse.local`) with shared demo password hashed via bcrypt (e.g. `DemoPass123!`).
  - 4 Courses across 2 departments (`CS-101 Intro to Algorithms`, `CS-204 Web Systems`, `MATH-110 Linear Algebra`, `DATA-105 Applied Statistics`).
  - 3 weeks of realistic attendance records and 3–4 assignments per course with varied topics, weights, submissions, and grades—explicitly crafting at least 2–3 clear at-risk/declining students, 1 attendance-drop student, and several steady/high-performing students so every AI feature works meaningfully out of the box.
- **Login Page UX:**
  - Standard email + password form backed by real `/api/auth/login`.
  - Includes a collapsible "Demo Accounts" quick-fill panel on `/login` (for local demo convenience only—still submits real credentials through the real login endpoint, and controlled by `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true`).

---

## 6. What's Left to the Builder

- Visual polish, Tailwind component styling, responsive layout details, and Recharts visual configuration.
- Exact Next.js directory layout, Prisma migration generation, and automated test suite structure (unit tests for analytics/RBAC/Zod schemas + integration tests for API role isolation).
- Exact LLM prompt wording inside the grounded schemas and system instructions.
