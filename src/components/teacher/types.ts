import type { ClassWeakSpots, EarlyWarningReport } from '@/lib/ai/schemas';
import type {
  CourseStudentMetric,
  CourseWeakSpotMetrics,
  RiskLevel,
} from '@/lib/analytics/studentMetrics';
import type { AttendanceStatus } from './attendanceHelpers';

export interface TermSummary {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

export interface CourseMetricRollup {
  enrolledCount: number;
  courseAverage: number | null;
  attendanceRate: number | null;
  ungradedSubmissionCount: number;
  flaggedAtRiskCount: number;
}

export interface TeacherCourseListItem extends CourseMetricRollup {
  id: string;
  code: string;
  title: string;
  subjectName?: string;
  department: string;
  description: string;
  termId: string;
  teacherId: string;
  schoolClassId?: string | null;
  isReliefCoverage?: boolean;
  createdAt: string;
  term: TermSummary;
}

export interface TeacherSubmissionItem {
  id: string;
  assignmentId: string;
  studentId: string;
  content: string;
  status: string;
  isLate: boolean;
  score: number | null;
  feedback: string | null;
  submittedAt: string | null;
  gradedAt: string | null;
  gradedById: string | null;
}

export interface TeacherAssignmentItem {
  id: string;
  courseId: string;
  title: string;
  description: string;
  topic: string;
  category?: string;
  maxScore: number;
  weight: number;
  dueDate: string;
  createdById: string;
  createdAt: string;
  submissions: TeacherSubmissionItem[];
}

export interface TeacherAttendanceRecord {
  id: string;
  courseId: string;
  studentId: string;
  date: string;
  status: AttendanceStatus;
  note: string | null;
  recordedById: string;
}

export interface CourseInsightRecord<T> {
  id: string;
  scope: string;
  targetId: string;
  type: string;
  provider: string;
  model: string;
  generatedAt: string;
  createdBy: {
    id: string;
    name: string;
    email: string;
  };
  payload: T;
}

export interface TeacherCourseDetailResponse {
  course: {
    id: string;
    code: string;
    title: string;
    department: string;
    description: string;
    termId: string;
    teacherId: string;
    schoolClassId?: string | null;
    schoolClass?: {
      id: string;
      name: string;
      level: string;
      division: string;
      stream: string;
    } | null;
    createdAt: string;
    term: TermSummary;
    teacher: {
      id: string;
      name: string;
      email: string;
    };
  };
  summary: CourseMetricRollup;
  roster: CourseStudentMetric[];
  assignments: TeacherAssignmentItem[];
  attendance: {
    dates: string[];
    records: TeacherAttendanceRecord[];
  };
  weakSpots: CourseWeakSpotMetrics;
  insights: {
    earlyWarning: CourseInsightRecord<EarlyWarningReport> | null;
    weakSpots: CourseInsightRecord<ClassWeakSpots> | null;
  };
}

export function formatPct(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)}%`;
}

export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const RISK_LEVEL_BADGE_CLASS: Record<RiskLevel, string> = {
  HIGH: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200',
  MEDIUM: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200',
  WATCH: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200',
  NONE: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
};
