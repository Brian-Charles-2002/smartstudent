import { describe, expect, it } from 'vitest';
import { STUDENT_NAV_ITEMS } from '@/app/student/nav';

describe('Student portal navigation', () => {
  it('exposes student dashboard and AI Study Coach navigation links', () => {
    const hrefs = STUDENT_NAV_ITEMS.map((item) => item.href);
    expect(hrefs).toEqual(['/student', '/student/coach']);
  });
});
