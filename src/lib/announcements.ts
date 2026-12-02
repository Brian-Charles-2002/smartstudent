import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { DomainError } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';

export const ANNOUNCEMENT_AUDIENCES = [
  'ALL',
  'TEACHERS',
  'STUDENTS',
  'DIVISION',
  'CLASS',
] as const;

export const ANNOUNCEMENT_DIVISIONS = ['PRIMARY', 'SECONDARY'] as const;

export const ANNOUNCEMENT_PRIORITIES = ['NORMAL', 'IMPORTANT', 'URGENT'] as const;

export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];
export type AnnouncementDivision = (typeof ANNOUNCEMENT_DIVISIONS)[number];
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];

export const ANNOUNCEMENT_INCLUDE = {
  targetClass: {
    select: {
      id: true,
      name: true,
      level: true,
      division: true,
      stream: true,
      termId: true,
    },
  },
  publishedBy: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  },
} satisfies Prisma.AnnouncementInclude;

export type AnnouncementRecord = Prisma.AnnouncementGetPayload<{
  include: typeof ANNOUNCEMENT_INCLUDE;
}>;

export interface FormattedAnnouncement extends AnnouncementRecord {
  isExpired: boolean;
}

function emptyStringToNull(val: unknown): unknown {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  }
  return val;
}

const optionalNullableDivisionSchema = z.preprocess(
  emptyStringToNull,
  z.enum(ANNOUNCEMENT_DIVISIONS).nullable().optional()
);

const optionalNullableClassIdSchema = z.preprocess(
  emptyStringToNull,
  z.string().trim().min(1).nullable().optional()
);

const optionalNullableExpiresAtSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (val === null) return null;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      return trimmed.length === 0 ? null : trimmed;
    }
    return val;
  },
  z
    .union([
      z.null(),
      z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), {
        message: 'expiresAt must be a valid ISO date or datetime',
      }),
    ])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      return new Date(val);
    })
);

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1, 'Announcement title is required').max(200),
  body: z.string().trim().min(1, 'Announcement body is required').max(5000),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES),
  targetDivision: optionalNullableDivisionSchema,
  targetClassId: optionalNullableClassIdSchema,
  priority: z.enum(ANNOUNCEMENT_PRIORITIES).optional().default('NORMAL'),
  isPinned: z.boolean().optional().default(false),
  expiresAt: optionalNullableExpiresAtSchema,
});

export const updateAnnouncementSchema = z
  .object({
    title: z.string().trim().min(1, 'Announcement title cannot be empty').max(200).optional(),
    body: z.string().trim().min(1, 'Announcement body cannot be empty').max(5000).optional(),
    audience: z.enum(ANNOUNCEMENT_AUDIENCES).optional(),
    targetDivision: optionalNullableDivisionSchema,
    targetClassId: optionalNullableClassIdSchema,
    priority: z.enum(ANNOUNCEMENT_PRIORITIES).optional(),
    isPinned: z.boolean().optional(),
    expiresAt: optionalNullableExpiresAtSchema,
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.body !== undefined ||
      data.audience !== undefined ||
      data.targetDivision !== undefined ||
      data.targetClassId !== undefined ||
      data.priority !== undefined ||
      data.isPinned !== undefined ||
      data.expiresAt !== undefined,
    { message: 'At least one announcement field must be provided for update' }
  );

export const draftAnnouncementSchema = z.object({
  topic: z.string().trim().min(1, 'Topic is required').max(500),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES),
  priority: z.enum(ANNOUNCEMENT_PRIORITIES).optional(),
  tone: z.string().trim().min(1).max(100).optional(),
});

/**
 * Formats an Announcement database record with an explicit `isExpired` flag.
 */
export function formatAnnouncement(
  record: AnnouncementRecord,
  now: Date = new Date()
): FormattedAnnouncement {
  return {
    ...record,
    isExpired: record.expiresAt !== null && record.expiresAt.getTime() < now.getTime(),
  };
}

/**
 * Validates and normalizes `targetDivision` and `targetClassId` against `audience`.
 * Verifies the referenced `SchoolClass` exists when `audience === 'CLASS'`.
 */
export async function resolveAnnouncementTargeting(params: {
  audience: AnnouncementAudience;
  targetDivision: string | null | undefined;
  targetClassId: string | null | undefined;
}): Promise<{ targetDivision: AnnouncementDivision | null; targetClassId: string | null }> {
  if (params.audience === 'DIVISION') {
    if (params.targetDivision !== 'PRIMARY' && params.targetDivision !== 'SECONDARY') {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'targetDivision (PRIMARY or SECONDARY) is required when audience is DIVISION'
      );
    }
    return { targetDivision: params.targetDivision, targetClassId: null };
  }

  if (params.audience === 'CLASS') {
    if (!params.targetClassId) {
      throw new DomainError(
        400,
        'VALIDATION_ERROR',
        'targetClassId is required when audience is CLASS'
      );
    }
    const targetClass = await prisma.schoolClass.findUnique({
      where: { id: params.targetClassId },
      select: { id: true },
    });
    if (!targetClass) {
      throw new DomainError(404, 'NOT_FOUND', 'Target school class was not found');
    }
    return { targetDivision: null, targetClassId: targetClass.id };
  }

  return { targetDivision: null, targetClassId: null };
}

/**
 * Queries non-expired announcements visible for a role's base audience (`TEACHERS` or `STUDENTS`),
 * matched divisions, and matched school classes, ordered `isPinned DESC, createdAt DESC`.
 */
export async function fetchVisibleAnnouncements(params: {
  roleAudience: 'TEACHERS' | 'STUDENTS';
  divisions: Iterable<string>;
  classIds: Iterable<string>;
  now?: Date;
}): Promise<FormattedAnnouncement[]> {
  const now = params.now ?? new Date();
  const divisionList = Array.from(new Set(params.divisions));
  const classIdList = Array.from(new Set(params.classIds));

  const audienceConditions: Prisma.AnnouncementWhereInput[] = [
    { audience: 'ALL' },
    { audience: params.roleAudience },
  ];

  if (divisionList.length > 0) {
    audienceConditions.push({
      audience: 'DIVISION',
      targetDivision: { in: divisionList },
    });
  }

  if (classIdList.length > 0) {
    audienceConditions.push({
      audience: 'CLASS',
      targetClassId: { in: classIdList },
    });
  }

  const records = await prisma.announcement.findMany({
    where: {
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gte: now } }] },
        { OR: audienceConditions },
      ],
    },
    include: ANNOUNCEMENT_INCLUDE,
    orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  });

  return records.map((record) => formatAnnouncement(record, now));
}
