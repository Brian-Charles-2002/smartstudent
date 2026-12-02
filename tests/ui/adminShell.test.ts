import { describe, it, expect } from 'vitest';
import { ADMIN_NAV_ITEMS } from '@/app/admin/nav';

describe('Admin portal boundaries', () => {
  it('exposes only administrative navigation and zero coursework/grading routes', () => {
    const hrefs = ADMIN_NAV_ITEMS.map((i) => i.href);
    expect(hrefs).toEqual([
      '/admin',
      '/admin/users',
      '/admin/courses',
      '/admin/schedule',
      '/admin/announcements',
      '/admin/approvals',
      '/admin/records',
      '/admin/fees',
      '/admin/audit-logs',
    ]);
    for (const item of ADMIN_NAV_ITEMS) {
      expect(item.href).not.toMatch(/assignment|grade|submission/i);
    }
  });
});
