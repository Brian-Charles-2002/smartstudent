import { z } from 'zod';
import { strictDateSchema } from '@/lib/admin/dateSchema';

export const ASSIGNMENT_CATEGORIES = [
  'HOMEWORK',
  'CLASS_TEST',
  'MIDTERM',
  'END_OF_TERM',
  'PRACTICAL_CALA',
] as const;

export type AssignmentCategory = (typeof ASSIGNMENT_CATEGORIES)[number];

export const ASSIGNMENT_CATEGORY_LABELS: Record<AssignmentCategory, string> = {
  HOMEWORK: 'Homework',
  CLASS_TEST: 'Class Test',
  MIDTERM: 'Mid-Term',
  END_OF_TERM: 'End-of-Term Exam',
  PRACTICAL_CALA: 'Practical / CALA',
};

export const createAssignmentSchema = z.object({
  title: z.string().trim().min(1, 'Assignment title is required').max(160),
  description: z.string().trim().max(4000).optional().default(''),
  topic: z.string().trim().min(1, 'Topic is required').max(100),
  category: z.enum(ASSIGNMENT_CATEGORIES).optional().default('HOMEWORK'),
  maxScore: z
    .number()
    .finite('maxScore must be a finite number')
    .positive('maxScore must be greater than 0')
    .max(10000),
  weight: z
    .number()
    .finite('weight must be a finite number')
    .positive('weight must be greater than 0')
    .max(100),
  dueDate: strictDateSchema('dueDate'),
});

export const updateAssignmentSchema = z
  .object({
    title: z.string().trim().min(1, 'Assignment title is required').max(160).optional(),
    description: z.string().trim().max(4000).optional(),
    topic: z.string().trim().min(1, 'Topic is required').max(100).optional(),
    category: z.enum(ASSIGNMENT_CATEGORIES).optional(),
    maxScore: z
      .number()
      .finite('maxScore must be a finite number')
      .positive('maxScore must be greater than 0')
      .max(10000)
      .optional(),
    weight: z
      .number()
      .finite('weight must be a finite number')
      .positive('weight must be greater than 0')
      .max(100)
      .optional(),
    dueDate: strictDateSchema('dueDate').optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });

export const batchMarksheetSchema = z.object({
  entries: z
    .array(
      z.object({
        assignmentId: z.string().trim().min(1, 'assignmentId is required'),
        studentId: z.string().trim().min(1, 'studentId is required'),
        score: z.number().finite('score must be a finite number').min(0, 'score cannot be negative'),
      })
    )
    .min(1, 'At least one mark entry is required')
    .max(500, 'At most 500 mark entries may be saved in a single batch'),
});
