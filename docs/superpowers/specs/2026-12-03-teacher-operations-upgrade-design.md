# EduPulse Teacher Operations Upgrade Design (Zimbabwean Grade 1–Form 6)

**Date:** 2026-12-03  
**Branch:** `feat/zim-school-admin-ops`  
**Selected Approach:** Approach 1 — Dedicated Teacher Operations Models + Shared Streaming AI

---

## 1. Goals & Scope (Features #1, #2, #3, #6)

Upgrade the Teacher Portal from basic single-subject CRUD into a daily Zimbabwean Primary (`Grade 1`–`Grade 7`) and Secondary (`Form 1`–`Form 6` / Lower 6 & Upper 6) classroom & homeroom operations workspace:

1. **#1 Fast Marksheet Grid, Assessment Categories & Assessment Edit/Delete**
   - Add `Assignment.category` (`HOMEWORK | CLASS_TEST | MIDTERM | END_OF_TERM | PRACTICAL_CALA`).
   - Add `PATCH` and `DELETE` endpoints on `/api/teacher/courses/[courseId]/assignments/[assignmentId]` (guarding against shrinking `maxScore` below an existing score and blocking `DELETE` once any graded mark exists).
   - Add `/api/teacher/courses/[courseId]/marksheet` supporting batch mark upserts (`PUT`) and formula-safe ZIMSEC marksheet CSV export (`GET`).
   - Add a **Marksheet** tab inside `/teacher/courses/[courseId]` with inline spreadsheet-style numeric mark entry, batch save, live effective average %, ZIMSEC grade badges (`Unit 1–9`, `A–U`, `A–F` + points), CSV export, and `@media print` printing.

2. **#2 "My Teaching Day" Dashboard & Pending Marking Queue**
   - Add `GET /api/teacher/today` returning today's scheduled lessons (across owned & active Relief Teacher subjects, flagged with whether today's roll call has been recorded), cross-subject pending marking queue (`status: 'SUBMITTED'`), unmarked attendance count, at-risk scholars, and homeroom morning register status.
   - Surface **"My Teaching Day"** directly at the top of `/teacher`.

3. **#3 Dedicated Homeroom Class Teacher Hub (`/teacher/homeroom`)**
   - Add a dedicated **My Homeroom** sidebar tab (`/teacher/homeroom`) strictly for active-term homeroom Class Teachers (`requireClassTeacher`).
   - Add `HomeroomAttendanceRecord` (daily morning class register separated from per-subject attendance) and `StudentConductNote` (`MERIT | DEMERIT | PASTORAL` with points, visible to Class Teachers and Admins via termly report cards).
   - Provide quick guardian/emergency contact + boarding/day details in a Pupil Directory tab.
   - Add `POST /api/teacher/homeroom/[classId]/ai/draft-remark` using real `getAIProvider()` + `ClassTeacherRemarkDraftSchema` to draft data-grounded termly remarks (read-only AI draft before explicit save).

4. **#6 Floating Teacher AI Copilot Across All `/teacher/**` Pages**
   - Add `TeacherChatMessage` + `/api/teacher/assistant/chat` (`GET`, `POST` with `?stream=1` NDJSON streaming & `fastMode: true` + `503` resilience, `DELETE`).
   - Strictly isolate Teacher AI context (`src/lib/teacher/assistantContext.ts`) to that teacher's owned + active relief subjects, marks, attendance, weak spots, marking queue, and assigned homeroom pupils — never exposing school-wide fees, other teachers' courses, or `User.passwordHash`.
   - Mount `<TeacherChatWidget />` inside `src/app/teacher/layout.tsx` matching the Admin dark-pill launcher + floating white non-modal `<dialog>` + asterisk-free rich formatting (`chatFormatting.ts`) with clickable `/teacher/...` links.

---

## 2. Out of Scope (Deferred to Later Phases)
- Teachers posting standalone class announcements (#5) and termly schemes of work / lesson resources (#4) were explicitly deferred by user selection (`1, 2, 3 and 6 only for now`).
- Parent/guardian external login accounts and automated SMS/WhatsApp alerts remain out of scope.
