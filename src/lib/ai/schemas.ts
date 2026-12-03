import { z } from 'zod';

/**
 * Structured output schema for teacher/admin early-warning student risk reports.
 */
export const EarlyWarningReportSchema = z.object({
  summary: z.string(),
  flaggedStudents: z.array(
    z.object({
      studentId: z.string(),
      studentName: z.string(),
      severity: z.enum(['HIGH', 'MEDIUM', 'WATCH']),
      rationale: z.string(),
      recommendedActions: z.array(z.string()),
    })
  ),
});

export type EarlyWarningReport = z.infer<typeof EarlyWarningReportSchema>;

/**
 * Structured output schema for course-level weak topic analysis and reteaching strategy.
 */
export const ClassWeakSpotsSchema = z.object({
  summary: z.string(),
  weakTopics: z.array(
    z.object({
      topic: z.string(),
      averagePct: z.number(),
      concern: z.string(),
      reteachStrategy: z.string(),
    })
  ),
  nextClassFocus: z.string(),
});

export type ClassWeakSpots = z.infer<typeof ClassWeakSpotsSchema>;

/**
 * Structured output schema for a student's personalized weekly study plan.
 */
export const StudyPlanSchema = z.object({
  overview: z.string(),
  priorities: z.array(
    z.object({
      courseCode: z.string(),
      topic: z.string(),
      reason: z.string(),
      actionItems: z.array(z.string()),
    })
  ),
  weeklySchedule: z.array(
    z.object({
      day: z.string(),
      focus: z.string(),
      tasks: z.array(z.string()),
    })
  ),
});

export type StudyPlan = z.infer<typeof StudyPlanSchema>;

/**
 * Structured output schema for admin school-wide executive academic summaries.
 */
export const SchoolSummarySchema = z.object({
  executiveSummary: z.string(),
  highlights: z.array(z.string()),
  risksAndPriorities: z.array(z.string()),
  departmentNotes: z.array(
    z.object({
      department: z.string(),
      observation: z.string(),
    })
  ),
});

export type SchoolSummary = z.infer<typeof SchoolSummarySchema>;

/**
 * Structured output schema for teacher assignment grading feedback drafts.
 */
export const FeedbackDraftSchema = z.object({
  draftFeedback: z.string(),
  strengths: z.array(z.string()),
  improvements: z.array(z.string()),
});

export type FeedbackDraft = z.infer<typeof FeedbackDraftSchema>;

/**
 * Structured output schema for admin AI-assisted school announcement drafts.
 */
export const AnnouncementDraftSchema = z.object({
  title: z.string(),
  body: z.string(),
  suggestedPriority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']),
});

export type AnnouncementDraft = z.infer<typeof AnnouncementDraftSchema>;

/**
 * Structured output schema for AI-assisted homeroom Class Teacher termly remark drafts.
 */
export const ClassTeacherRemarkDraftSchema = z.object({
  remark: z.string().min(1),
  highlights: z.array(z.string()),
  nextSteps: z.array(z.string()),
});

export type ClassTeacherRemarkDraft = z.infer<typeof ClassTeacherRemarkDraftSchema>;

/**
 * Structured output schema for AI-generated ZIMSEC practice quizzes for students.
 */
export const PracticeQuizSchema = z.object({
  title: z.string().min(1),
  courseCode: z.string().min(1),
  topic: z.string().min(1),
  questions: z
    .array(
      z.object({
        id: z.string().min(1),
        question: z.string().min(1),
        options: z.array(z.string().min(1)).length(4),
        correctIndex: z.number().int().min(0).max(3),
        explanation: z.string().min(1),
      })
    )
    .min(3)
    .max(10),
});

export type PracticeQuiz = z.infer<typeof PracticeQuizSchema>;
