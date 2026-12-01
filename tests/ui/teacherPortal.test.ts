import { describe, it, expect } from 'vitest';
import {
  buildAttendanceBatchPayload,
  toAttendancePutBody,
} from '@/components/teacher/attendanceHelpers';

describe('Teacher attendance payload helper', () => {
  it('builds a normalized YYYY-MM-DD batch payload for all active roster students', () => {
    const payload = buildAttendanceBatchPayload('2026-11-27T14:30:00Z', {
      stu1: { status: 'PRESENT', note: '' },
      stu2: { status: 'LATE', note: 'Bus delay' },
    });
    expect(payload.date).toBe('2026-11-27');
    expect(payload.records).toEqual([
      { studentId: 'stu1', status: 'PRESENT', note: undefined },
      { studentId: 'stu2', status: 'LATE', note: 'Bus delay' },
    ]);
  });

  it('trims notes and normalizes whitespace-only notes to undefined', () => {
    const payload = buildAttendanceBatchPayload('2026-11-28', {
      stu1: { status: 'EXCUSED', note: '   Doctor appointment  ' },
      stu2: { status: 'ABSENT', note: '   ' },
    });
    expect(payload.date).toBe('2026-11-28');
    expect(payload.records).toEqual([
      { studentId: 'stu1', status: 'EXCUSED', note: 'Doctor appointment' },
      { studentId: 'stu2', status: 'ABSENT', note: undefined },
    ]);
  });

  it('serializes undefined notes as explicit null in the PUT request body so cleared notes persist', () => {
    const payload = buildAttendanceBatchPayload('2026-11-29', {
      stu1: { status: 'PRESENT', note: '' },
      stu2: { status: 'LATE', note: 'Traffic' },
    });
    const body = toAttendancePutBody(payload);
    expect(JSON.parse(JSON.stringify(body))).toEqual({
      date: '2026-11-29',
      records: [
        { studentId: 'stu1', status: 'PRESENT', note: null },
        { studentId: 'stu2', status: 'LATE', note: 'Traffic' },
      ],
    });
  });
});
