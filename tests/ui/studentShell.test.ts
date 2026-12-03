import { describe, expect, it } from 'vitest';
import { STUDENT_NAV_ITEMS } from '@/app/student/nav';
import { TEACHER_NAV_ITEMS } from '@/app/teacher/nav';

const FORBIDDEN_UNIVERSITY_TERMS = /\b(Fall 2026|CS-101|GPA|Add\/Drop)\b/i;

describe('Student and Teacher portal navigation', () => {
  it('exposes the full Zimbabwean student portal navigation routes with serializable items', () => {
    const hrefs = STUDENT_NAV_ITEMS.map((item) => item.href);
    expect(hrefs).toEqual([
      '/student',
      '/student/assignments',
      '/student/report-card',
      '/student/coach',
      '/student/schedule',
      '/student/requests',
      '/student/fees',
    ]);

    for (const item of STUDENT_NAV_ITEMS) {
      expect(typeof item.label).toBe('string');
      expect(item.label.trim().length).toBeGreaterThan(0);
      expect(typeof item.icon).toBe('string');
      expect(item.label).not.toMatch(FORBIDDEN_UNIVERSITY_TERMS);
      expect(item.href).not.toMatch(FORBIDDEN_UNIVERSITY_TERMS);
    }

    expect(JSON.parse(JSON.stringify(STUDENT_NAV_ITEMS))).toEqual(STUDENT_NAV_ITEMS);
  });

  it('exposes the full Zimbabwean teacher portal navigation routes with serializable items', () => {
    const hrefs = TEACHER_NAV_ITEMS.map((item) => item.href);
    expect(hrefs).toEqual([
      '/teacher',
      '/teacher/homeroom',
      '/teacher/schedule',
      '/teacher/requests',
    ]);

    for (const item of TEACHER_NAV_ITEMS) {
      expect(typeof item.label).toBe('string');
      expect(item.label.trim().length).toBeGreaterThan(0);
      expect(typeof item.icon).toBe('string');
      expect(item.label).not.toMatch(FORBIDDEN_UNIVERSITY_TERMS);
      expect(item.href).not.toMatch(FORBIDDEN_UNIVERSITY_TERMS);
    }

    expect(JSON.parse(JSON.stringify(TEACHER_NAV_ITEMS))).toEqual(TEACHER_NAV_ITEMS);
  });
});
