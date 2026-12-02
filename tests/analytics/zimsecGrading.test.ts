import { describe, expect, it } from 'vitest';
import {
  GRADE_LEVELS,
  computeZimsecGrade,
  formatGradeLevelLabel,
  getDivisionForLevel,
  getNextGradeLevel,
} from '@/lib/analytics/zimsecGrading';

describe('zimsecGrading', () => {
  it('defines all 13 Zimbabwean grade levels in exact progression order', () => {
    expect(GRADE_LEVELS).toEqual([
      'GRADE_1',
      'GRADE_2',
      'GRADE_3',
      'GRADE_4',
      'GRADE_5',
      'GRADE_6',
      'GRADE_7',
      'FORM_1',
      'FORM_2',
      'FORM_3',
      'FORM_4',
      'FORM_5',
      'FORM_6',
    ]);
  });

  it('maps grade levels to PRIMARY or SECONDARY divisions', () => {
    expect(getDivisionForLevel('GRADE_1')).toBe('PRIMARY');
    expect(getDivisionForLevel('GRADE_6')).toBe('PRIMARY');
    expect(getDivisionForLevel('GRADE_7')).toBe('PRIMARY');
    expect(getDivisionForLevel('FORM_1')).toBe('SECONDARY');
    expect(getDivisionForLevel('FORM_4')).toBe('SECONDARY');
    expect(getDivisionForLevel('FORM_6')).toBe('SECONDARY');
  });

  it('computes next grade level across Primary, Secondary, and Graduation', () => {
    expect(getNextGradeLevel('GRADE_1')).toBe('GRADE_2');
    expect(getNextGradeLevel('GRADE_6')).toBe('GRADE_7');
    expect(getNextGradeLevel('GRADE_7')).toBe('FORM_1');
    expect(getNextGradeLevel('FORM_1')).toBe('FORM_2');
    expect(getNextGradeLevel('FORM_4')).toBe('FORM_5');
    expect(getNextGradeLevel('FORM_5')).toBe('FORM_6');
    expect(getNextGradeLevel('FORM_6')).toBe('GRADUATED');
  });

  it('formats Zimbabwean grade level labels including Lower 6, Upper 6, and Graduated', () => {
    expect(formatGradeLevelLabel('GRADE_6')).toBe('Grade 6');
    expect(formatGradeLevelLabel('FORM_2')).toBe('Form 2');
    expect(formatGradeLevelLabel('FORM_4')).toBe('Form 4');
    expect(formatGradeLevelLabel('FORM_5')).toBe('Form 5 (Lower 6)');
    expect(formatGradeLevelLabel('FORM_6')).toBe('Form 6 (Upper 6)');
    expect(formatGradeLevelLabel('GRADUATED')).toBe('Graduated');
  });

  it('returns No Mark placeholder when percentage is null across all scales', () => {
    expect(computeZimsecGrade('GRADE_6', null)).toEqual({
      symbol: '—',
      label: 'No Mark',
      points: null,
      passed: null,
      scale: 'PRIMARY_UNITS',
    });
    expect(computeZimsecGrade('FORM_2', null)).toEqual({
      symbol: '—',
      label: 'No Mark',
      points: null,
      passed: null,
      scale: 'ZJC_OLEVEL',
    });
    expect(computeZimsecGrade('FORM_6', null)).toEqual({
      symbol: '—',
      label: 'No Mark',
      points: null,
      passed: null,
      scale: 'ALEVEL',
    });
  });

  it('maps Primary (GRADE_1..GRADE_7) percentages to ZIMSEC Units 1..9 with 1..6 passing', () => {
    expect(computeZimsecGrade('GRADE_6', 92)).toEqual({
      symbol: '1',
      label: 'Unit 1',
      points: null,
      passed: true,
      scale: 'PRIMARY_UNITS',
    });
    expect(computeZimsecGrade('GRADE_1', 90).symbol).toBe('1');
    expect(computeZimsecGrade('GRADE_6', 80).symbol).toBe('2');
    expect(computeZimsecGrade('GRADE_6', 70).symbol).toBe('3');
    expect(computeZimsecGrade('GRADE_6', 60).symbol).toBe('4');
    expect(computeZimsecGrade('GRADE_6', 50).symbol).toBe('5');
    expect(computeZimsecGrade('GRADE_6', 47)).toEqual({
      symbol: '6',
      label: 'Unit 6',
      points: null,
      passed: true,
      scale: 'PRIMARY_UNITS',
    });
    expect(computeZimsecGrade('GRADE_7', 40)).toEqual({
      symbol: '7',
      label: 'Unit 7',
      points: null,
      passed: false,
      scale: 'PRIMARY_UNITS',
    });
    expect(computeZimsecGrade('GRADE_6', 35)).toEqual({
      symbol: '8',
      label: 'Unit 8',
      points: null,
      passed: false,
      scale: 'PRIMARY_UNITS',
    });
    expect(computeZimsecGrade('GRADE_6', 29.9)).toEqual({
      symbol: '9',
      label: 'Unit 9',
      points: null,
      passed: false,
      scale: 'PRIMARY_UNITS',
    });
  });

  it('maps ZJC & O-Level (FORM_1..FORM_4) percentages to Grades A..U with >=50% passing', () => {
    expect(computeZimsecGrade('FORM_4', 78)).toEqual({
      symbol: 'A',
      label: 'Grade A',
      points: null,
      passed: true,
      scale: 'ZJC_OLEVEL',
    });
    expect(computeZimsecGrade('FORM_2', 65).symbol).toBe('B');
    expect(computeZimsecGrade('FORM_4', 52)).toEqual({
      symbol: 'C',
      label: 'Grade C',
      points: null,
      passed: true,
      scale: 'ZJC_OLEVEL',
    });
    expect(computeZimsecGrade('FORM_4', 44)).toEqual({
      symbol: 'D',
      label: 'Grade D',
      points: null,
      passed: false,
      scale: 'ZJC_OLEVEL',
    });
    expect(computeZimsecGrade('FORM_3', 30)).toEqual({
      symbol: 'E',
      label: 'Grade E',
      points: null,
      passed: false,
      scale: 'ZJC_OLEVEL',
    });
    expect(computeZimsecGrade('FORM_1', 22)).toEqual({
      symbol: 'U',
      label: 'Grade U',
      points: null,
      passed: false,
      scale: 'ZJC_OLEVEL',
    });
  });

  it('maps A-Level (FORM_5..FORM_6) percentages to Grades A..F with 5..0 points and Principal Pass >=40%', () => {
    expect(computeZimsecGrade('FORM_6', 80)).toEqual({
      symbol: 'A',
      label: 'Grade A (5 pts)',
      points: 5,
      passed: true,
      scale: 'ALEVEL',
    });
    expect(computeZimsecGrade('FORM_5', 65)).toEqual({
      symbol: 'B',
      label: 'Grade B (4 pts)',
      points: 4,
      passed: true,
      scale: 'ALEVEL',
    });
    expect(computeZimsecGrade('FORM_6', 55)).toEqual({
      symbol: 'C',
      label: 'Grade C (3 pts)',
      points: 3,
      passed: true,
      scale: 'ALEVEL',
    });
    expect(computeZimsecGrade('FORM_6', 45)).toEqual({
      symbol: 'D',
      label: 'Grade D (2 pts)',
      points: 2,
      passed: true,
      scale: 'ALEVEL',
    });
    expect(computeZimsecGrade('FORM_6', 42)).toEqual({
      symbol: 'E',
      label: 'Grade E (1 pts)',
      points: 1,
      passed: true,
      scale: 'ALEVEL',
    });
    expect(computeZimsecGrade('FORM_6', 37)).toEqual({
      symbol: 'O',
      label: 'Grade O (0 pts)',
      points: 0,
      passed: false,
      scale: 'ALEVEL',
    });
    expect(computeZimsecGrade('FORM_6', 30)).toEqual({
      symbol: 'F',
      label: 'Grade F (0 pts)',
      points: 0,
      passed: false,
      scale: 'ALEVEL',
    });
  });
});
