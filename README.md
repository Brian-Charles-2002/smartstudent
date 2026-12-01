# EduPulse — Smart School Management & Learning Insights Platform

EduPulse is a local-first, full-stack academic operations and learning insights web application built with Next.js (App Router), TypeScript, Tailwind CSS v4, Prisma (SQLite), Recharts, and real AI integrations (Google Gemini / OpenAI).

## Key Features

- **Strict 3-Role Server-Side RBAC (`ADMIN`, `TEACHER`, `STUDENT`)**
  - Signed HTTP-only JWT session cookies (`jose`) checked on every protected route and API handler.
  - Unauthorized requests return `401`; wrong-role or non-owned resources return `403`.
  - Admins oversee school-wide KPIs, users, terms, courses, enrollments, and audit logs, and explicitly cannot create, view raw submissions for, or grade assignments.
- **Admin Portal (`/admin`)**
  - Active-term school KPIs, department performance chart, user lifecycle management (`/admin/users`), term activation & course/enrollment management (`/admin/courses`), filterable audit log (`/admin/audit-logs`), and AI Executive School Summary.
- **Teacher Portal (`/teacher`)**
  - Assigned courses dashboard and classroom workspace (`/teacher/courses/[courseId]`) with assignment creation, submission grading with optional AI feedback drafting, session attendance batch tracking, deterministic at-risk detection, and AI Early-Warning & Class Weak-Spot insights.
- **Student Progress Portal (`/student`, `/student/courses/[courseId]`)**
  - Overall 0–100% weighted average, attendance rate, upcoming deadlines, chronological Recharts grade trend chart, course detail pages with inline text/markdown assignment submission (locked once graded or in inactive terms), and personal attendance history.
- **AI Personal Study Coach (`/student/coach`)**
  - Cached & regenerable Weekly Study Plan grounded in live deterministic student metrics and target-grade feasibility math, plus persistent Progress Q&A chat with starter prompts.
  - Real AI calls only—when no AI API key is configured, AI endpoints return `503 AI_NOT_CONFIGURED` and the UI surfaces an actionable configuration banner.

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

   > **Note:** Leave `GEMINI_API_KEY` / `OPENAI_API_KEY` blank if you want to run without external AI calls; non-AI portal features work normally and AI triggers show a clear `503 AI_NOT_CONFIGURED` banner. Add a real key and restart `npm run dev` to enable live AI generation.

3. **Run database migrations and seed demo data**

   ```bash
   npx prisma migrate dev
   npx prisma db seed
   ```

4. **Start the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Demo Accounts

All seeded demo accounts use the password **`DemoPass123!`**:

| Role | Email(s) | Portal |
| --- | --- | --- |
| Admin | `admin@edupulse.local` | `/admin` |
| Teachers | `prof.clarke@edupulse.local`, `prof.patel@edupulse.local` | `/teacher` |
| Students | `student1@edupulse.local` – `student12@edupulse.local` | `/student` |

## Testing & Verification

- **Run full Vitest unit & API integration suite:**

  ```bash
  npm test
  ```
  *(or `npx vitest run`)*

- **Type-check:**

  ```bash
  npx tsc --noEmit
  ```

- **Production build:**

  ```bash
  npm run build
  ```
