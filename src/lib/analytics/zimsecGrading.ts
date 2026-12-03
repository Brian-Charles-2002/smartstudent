/**
 * Official Zimbabwean Grade 1 to Form 6 (Upper 6) academic levels in progression order.
 */
export const GRADE_LEVELS = [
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
] as const;

export type GradeLevel = (typeof GRADE_LEVELS)[number];
export type GradeLevelOrGraduated = GradeLevel | 'GRADUATED';
export type Division = 'PRIMARY' | 'SECONDARY';
export type ScholarType = 'DAY' | 'BOARDING';
export type ZimsecScale = 'PRIMARY_UNITS' | 'ZJC_OLEVEL' | 'ALEVEL';

export interface ZimsecGradeResult {
  symbol: string;
  label: string;
  points: number | null;
  passed: boolean | null;
  scale: ZimsecScale;
}

const GRADE_LEVEL_LABELS: Record<string, string> = {
  GRADE_1: 'Grade 1',
  GRADE_2: 'Grade 2',
  GRADE_3: 'Grade 3',
  GRADE_4: 'Grade 4',
  GRADE_5: 'Grade 5',
  GRADE_6: 'Grade 6',
  GRADE_7: 'Grade 7',
  FORM_1: 'Form 1',
  FORM_2: 'Form 2',
  FORM_3: 'Form 3',
  FORM_4: 'Form 4',
  FORM_5: 'Form 5 (Lower 6)',
  FORM_6: 'Form 6 (Upper 6)',
  GRADUATED: 'Graduated',
};

const PRIMARY_UNIT_BANDS: ReadonlyArray<{ minPct: number; unit: number }> = [
  { minPct: 90, unit: 1 },
  { minPct: 80, unit: 2 },
  { minPct: 70, unit: 3 },
  { minPct: 60, unit: 4 },
  { minPct: 50, unit: 5 },
  { minPct: 45, unit: 6 },
  { minPct: 40, unit: 7 },
  { minPct: 30, unit: 8 },
];

const OLEVEL_GRADE_BANDS: ReadonlyArray<{ minPct: number; symbol: string }> = [
  { minPct: 75, symbol: 'A' },
  { minPct: 65, symbol: 'B' },
  { minPct: 50, symbol: 'C' },
  { minPct: 40, symbol: 'D' },
  { minPct: 30, symbol: 'E' },
];

const ALEVEL_GRADE_BANDS: ReadonlyArray<{
  minPct: number;
  symbol: string;
  points: number;
}> = [
  { minPct: 75, symbol: 'A', points: 5 },
  { minPct: 65, symbol: 'B', points: 4 },
  { minPct: 55, symbol: 'C', points: 3 },
  { minPct: 45, symbol: 'D', points: 2 },
  { minPct: 40, symbol: 'E', points: 1 },
  { minPct: 35, symbol: 'O', points: 0 },
];

/**
 * Returns the Zimbabwean school division (`PRIMARY` for Grade 1-7, `SECONDARY` for Form 1-6).
 */
export function getDivisionForLevel(level: GradeLevel): Division {
  return level.startsWith('GRADE_') ? 'PRIMARY' : 'SECONDARY';
}

/**
 * Returns the next academic grade level during year-end promotion, or `'GRADUATED'` after Form 6.
 */
export function getNextGradeLevel(level: GradeLevel): GradeLevelOrGraduated {
  const index = GRADE_LEVELS.indexOf(level);
  if (index === -1 || index === GRADE_LEVELS.length - 1) {
    return 'GRADUATED';
  }
  return GRADE_LEVELS[index + 1];
}

/**
 * Formats an internal grade level code into a human-readable Zimbabwean label.
 */
export function formatGradeLevelLabel(level: string): string {
  return GRADE_LEVEL_LABELS[level] ?? level;
}

const GRADE_LEVEL_SET: ReadonlySet<string> = new Set(GRADE_LEVELS);

/**
 * Resolves a valid Zimbabwean GradeLevel from primary/fallback inputs, defaulting to `'FORM_1'`.
 */
export function resolveZimsecLevel(
  primaryLevel?: string | null,
  fallbackLevel?: string | null
): GradeLevel {
  if (primaryLevel && GRADE_LEVEL_SET.has(primaryLevel)) {
    return primaryLevel as GradeLevel;
  }
  if (fallbackLevel && GRADE_LEVEL_SET.has(fallbackLevel)) {
    return fallbackLevel as GradeLevel;
  }
  return 'FORM_1';
}

function getScaleForLevel(level: GradeLevel): ZimsecScale {
  if (level.startsWith('GRADE_')) return 'PRIMARY_UNITS';
  if (level === 'FORM_5' || level === 'FORM_6') return 'ALEVEL';
  return 'ZJC_OLEVEL';
}

/**
 * Maps a 0-100% subject mark deterministically to the ZIMSEC grading scale for the given grade level.
 */
export function computeZimsecGrade(
  level: GradeLevel,
  percentage: number | null
): ZimsecGradeResult {
  const scale = getScaleForLevel(level);

  if (percentage === null || Number.isNaN(percentage)) {
    return {
      symbol: '—',
      label: 'No Mark',
      points: null,
      passed: null,
      scale,
    };
  }

  if (scale === 'PRIMARY_UNITS') {
    const band = PRIMARY_UNIT_BANDS.find((b) => percentage >= b.minPct);
    const unit = band ? band.unit : 9;
    return {
      symbol: String(unit),
      label: `Unit ${unit}`,
      points: null,
      passed: unit <= 6,
      scale,
    };
  }

  if (scale === 'ZJC_OLEVEL') {
    const band = OLEVEL_GRADE_BANDS.find((b) => percentage >= b.minPct);
    const symbol = band ? band.symbol : 'U';
    return {
      symbol,
      label: `Grade ${symbol}`,
      points: null,
      passed: percentage >= 50,
      scale,
    };
  }

  const band = ALEVEL_GRADE_BANDS.find((b) => percentage >= b.minPct);
  const symbol = band ? band.symbol : 'F';
  const points = band ? band.points : 0;
  return {
    symbol,
    label: `Grade ${symbol} (${points} pts)`,
    points,
    passed: percentage >= 40,
    scale,
  };
}
