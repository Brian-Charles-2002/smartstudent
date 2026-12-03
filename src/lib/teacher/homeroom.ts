import { z } from 'zod';

export const CONDUCT_NOTE_TYPES = ['MERIT', 'DEMERIT', 'PASTORAL'] as const;
export type ConductNoteType = (typeof CONDUCT_NOTE_TYPES)[number];

export const CONDUCT_CATEGORIES = [
  'ACADEMIC_EXCELLENCE',
  'LEADERSHIP_SERVICE',
  'PUNCTUALITY_UNIFORM',
  'DISCIPLINE',
  'WELFARE_PASTORAL',
  'CO_CURRICULAR',
] as const;

export const CONDUCT_CATEGORY_LABELS: Record<string, string> = {
  ACADEMIC_EXCELLENCE: 'Academic Excellence',
  LEADERSHIP_SERVICE: 'Leadership & Service',
  PUNCTUALITY_UNIFORM: 'Punctuality & Uniform',
  DISCIPLINE: 'Conduct & Discipline',
  WELFARE_PASTORAL: 'Welfare & Pastoral Support',
  CO_CURRICULAR: 'Sports & Co-Curricular',
};

export const HOMEROOM_ATTENDANCE_STATUSES = [
  'PRESENT',
  'ABSENT',
  'LATE',
  'EXCUSED',
] as const;

export const homeroomAttendancePutSchema = z.object({
  date: z.string().trim().min(1, 'date is required'),
  records: z
    .array(
      z.object({
        studentId: z.string().trim().min(1, 'studentId is required'),
        status: z.enum(HOMEROOM_ATTENDANCE_STATUSES),
        note: z
          .string()
          .trim()
          .max(500)
          .nullable()
          .optional()
          .transform((v) => (v && v.length > 0 ? v : null)),
      })
    )
    .min(1, 'At least one attendance record is required'),
});

export const createConductNoteSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required'),
  type: z.enum(CONDUCT_NOTE_TYPES),
  category: z.string().trim().min(1, 'category is required').max(64),
  points: z.number().int().min(-50).max(50).optional().default(0),
  note: z.string().trim().min(1, 'note is required').max(1000),
});

export const draftHomeroomRemarkSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required'),
});
