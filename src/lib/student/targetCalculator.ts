import {
  computeZimsecGrade,
  getDivisionForLevel,
  type GradeLevel,
  type ZimsecGradeResult,
} from '@/lib/analytics/zimsecGrading';

export interface ZimsecTargetPreset {
  id: string;
  label: string;
  targetPct: number;
  description: string;
}

export interface TargetRequirementResult {
  targetPct: number;
  targetGrade: ZimsecGradeResult;
  currentAvgPct: number | null;
  gradedWeight: number;
  remainingWeight: number;
  requiredAvgPct: number | null;
  achievable: boolean;
  alreadyMet: boolean;
  statusMessage: string;
}

/**
 * Returns ZIMSEC division-appropriate target presets for a student's grade level.
 */
export function getZimsecTargetPresets(level: GradeLevel): ZimsecTargetPreset[] {
  const division = getDivisionForLevel(level);
  if (division === 'PRIMARY') {
    return [
      { id: 'unit-1', label: 'Unit 1 (90%+)', targetPct: 90, description: 'Top Distinction' },
      { id: 'unit-2', label: 'Unit 2 (80%+)', targetPct: 80, description: 'Distinction' },
      { id: 'unit-3', label: 'Unit 3 (70%+)', targetPct: 70, description: 'Strong Merit' },
      { id: 'unit-4', label: 'Unit 4 (60%+)', targetPct: 60, description: 'Credit' },
      { id: 'unit-6', label: 'Unit 6 Pass (45%+)', targetPct: 45, description: 'Minimum Pass' },
    ];
  }

  if (level === 'FORM_5' || level === 'FORM_6') {
    return [
      { id: 'alevel-a', label: 'Grade A · 5 pts (75%+)', targetPct: 75, description: 'Distinction' },
      { id: 'alevel-b', label: 'Grade B · 4 pts (65%+)', targetPct: 65, description: 'Very Good' },
      { id: 'alevel-c', label: 'Grade C · 3 pts (55%+)', targetPct: 55, description: 'Strong Principal Pass' },
      { id: 'alevel-e', label: 'Grade E · 1 pt (40%+)', targetPct: 40, description: 'Principal Pass' },
    ];
  }

  return [
    { id: 'olevel-a', label: 'Grade A (75%+)', targetPct: 75, description: 'Distinction' },
    { id: 'olevel-b', label: 'Grade B (65%+)', targetPct: 65, description: 'Merit' },
    { id: 'olevel-c', label: 'Grade C Pass (50%+)', targetPct: 50, description: 'O-Level / ZJC Pass' },
  ];
}

/**
 * Computes the average score needed across remaining course weight to hit `targetPct`.
 */
export function computeTargetGradeRequirement(params: {
  currentAvgPct: number | null;
  gradedWeight: number;
  remainingWeight: number;
  targetPct: number;
  zimsecLevel: GradeLevel;
}): TargetRequirementResult {
  const { currentAvgPct, gradedWeight, remainingWeight, targetPct, zimsecLevel } = params;
  const safeTargetPct = Math.max(0, Math.min(100, targetPct));
  const targetGrade = computeZimsecGrade(zimsecLevel, safeTargetPct);

  const safeGradedWeight = Math.max(0, gradedWeight);
  const safeRemainingWeight = Math.max(0, remainingWeight);
  const totalWeight = safeGradedWeight + safeRemainingWeight;

  if (currentAvgPct === null || safeGradedWeight <= 0) {
    if (safeRemainingWeight <= 0 && totalWeight <= 0) {
      return {
        targetPct: safeTargetPct,
        targetGrade,
        currentAvgPct: null,
        gradedWeight: 0,
        remainingWeight: 0,
        requiredAvgPct: safeTargetPct,
        achievable: true,
        alreadyMet: false,
        statusMessage: `Aim for ${safeTargetPct.toFixed(0)}% across term assessments to earn ${targetGrade.label}.`,
      };
    }
    return {
      targetPct: safeTargetPct,
      targetGrade,
      currentAvgPct: null,
      gradedWeight: safeGradedWeight,
      remainingWeight: safeRemainingWeight,
      requiredAvgPct: Number(safeTargetPct.toFixed(1)),
      achievable: true,
      alreadyMet: false,
      statusMessage: `No graded marks yet — average at least ${safeTargetPct.toFixed(1)}% on upcoming work (${targetGrade.label}).`,
    };
  }

  if (safeRemainingWeight <= 0) {
    const alreadyMet = currentAvgPct >= safeTargetPct;
    return {
      targetPct: safeTargetPct,
      targetGrade,
      currentAvgPct,
      gradedWeight: safeGradedWeight,
      remainingWeight: 0,
      requiredAvgPct: null,
      achievable: alreadyMet,
      alreadyMet,
      statusMessage: alreadyMet
        ? `Target already achieved (${currentAvgPct.toFixed(1)}% meets ${targetGrade.label}).`
        : `All term weight is graded (${currentAvgPct.toFixed(1)}% vs ${safeTargetPct.toFixed(1)}% target).`,
    };
  }

  const rawRequired =
    (safeTargetPct * totalWeight - currentAvgPct * safeGradedWeight) /
    safeRemainingWeight;
  const roundedRequired = Number(Math.max(0, rawRequired).toFixed(1));
  const alreadyMet = rawRequired <= 0;
  const achievable = rawRequired <= 100;

  let statusMessage: string;
  if (alreadyMet) {
    statusMessage = `Target already secured even with 0% on the remaining ${safeRemainingWeight.toFixed(0)}% weight.`;
  } else if (achievable) {
    statusMessage = `You need ${roundedRequired.toFixed(1)}% average across the remaining ${safeRemainingWeight.toFixed(0)}% weight to earn ${targetGrade.label}.`;
  } else {
    statusMessage = `Requires ${rawRequired.toFixed(1)}% on the remaining ${safeRemainingWeight.toFixed(0)}% weight (over 100%), so ${targetGrade.label} cannot be reached mathematically this term.`;
  }

  return {
    targetPct: safeTargetPct,
    targetGrade,
    currentAvgPct,
    gradedWeight: safeGradedWeight,
    remainingWeight: safeRemainingWeight,
    requiredAvgPct: roundedRequired,
    achievable,
    alreadyMet,
    statusMessage,
  };
}
