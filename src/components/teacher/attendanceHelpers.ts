export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';

export interface AttendanceDraftEntry {
  status: AttendanceStatus;
  note: string;
}

export interface AttendanceBatchRecord {
  studentId: string;
  status: AttendanceStatus;
  note: string | undefined;
}

export interface AttendanceBatchPayload {
  date: string;
  records: AttendanceBatchRecord[];
}

export const ATTENDANCE_STATUS_OPTIONS: ReadonlyArray<{
  value: AttendanceStatus;
  label: string;
}> = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'LATE', label: 'Late' },
  { value: 'ABSENT', label: 'Absent' },
  { value: 'EXCUSED', label: 'Excused' },
] as const;

/**
 * Normalizes a date or ISO timestamp string to YYYY-MM-DD and validates it
 * as a real calendar date.
 */
export function normalizeAttendanceDateInput(dateInput: string): string {
  const trimmed = dateInput.trim();
  const match = /^(\d{4}-\d{2}-\d{2})(?:([T ])(.+))?$/.exec(trimmed);
  if (!match) {
    throw new Error('Attendance date must be in YYYY-MM-DD format');
  }

  if (match[2] !== undefined && Number.isNaN(Date.parse(trimmed))) {
    throw new Error('Attendance date is not a valid timestamp');
  }

  const normalized = match[1];
  const [year, month, day] = normalized.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(utcDate.getTime()) ||
    utcDate.toISOString().slice(0, 10) !== normalized
  ) {
    throw new Error('Attendance date is not a valid calendar date');
  }

  return normalized;
}

/**
 * Builds a normalized PUT /api/teacher/courses/[courseId]/attendance payload
 * from per-student attendance draft entries.
 */
export function buildAttendanceBatchPayload(
  dateInput: string,
  entries: Record<string, AttendanceDraftEntry>
): AttendanceBatchPayload {
  const date = normalizeAttendanceDateInput(dateInput);
  const records: AttendanceBatchRecord[] = Object.entries(entries).map(
    ([studentId, entry]) => {
      const trimmedNote = entry.note.trim();
      return {
        studentId,
        status: entry.status,
        note: trimmedNote.length > 0 ? trimmedNote : undefined,
      };
    }
  );

  return { date, records };
}

export interface AttendancePutRecord {
  studentId: string;
  status: AttendanceStatus;
  note: string | null;
}

export interface AttendancePutBody {
  date: string;
  records: AttendancePutRecord[];
}

/**
 * Converts a batch attendance payload into the PUT request body, explicitly
 * sending `null` for cleared/empty notes so existing DB notes can be cleared.
 */
export function toAttendancePutBody(
  payload: AttendanceBatchPayload
): AttendancePutBody {
  return {
    date: payload.date,
    records: payload.records.map((record) => ({
      studentId: record.studentId,
      status: record.status,
      note: record.note ?? null,
    })),
  };
}

/**
 * Returns today's local calendar date in YYYY-MM-DD format.
 */
export function getTodayLocalDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
