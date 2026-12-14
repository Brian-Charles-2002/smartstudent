import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

export interface InitialAdminSeedOptions {
  email?: string;
  name?: string;
  password?: string;
  nodeEnv?: string;
}

export interface InitialAdminSeedSummary {
  created: boolean;
  adminId: string;
  email: string;
  name: string;
  generatedPassword?: string;
}

const DEFAULT_ADMIN_EMAIL = 'admin@school.local';
const DEFAULT_ADMIN_NAME = 'School Administrator';
const BASIC_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FORBIDDEN_WEAK_PASSWORDS = new Set([
  'password',
  'password123',
  'admin123',
  '12345678',
  'changeme',
]);

// SHA-256 of legacy demo password so we reject it without keeping it in source
const FORBIDDEN_WEAK_PASSWORD_SHA256 = new Set([
  '07b7de0d141e94c719145464b57338b5910de4cb142b1937e448314351233485',
]);

/**
 * Validates the initial Admin password according to environment requirements.
 */
export function validateInitialAdminPassword(password: string, isProduction: boolean): void {
  const minLength = isProduction ? 12 : 8;
  if (password.length < minLength) {
    throw new Error(
      `Initial admin password must be at least ${minLength} characters${isProduction ? ' in production' : ''}.`
    );
  }
  const normalized = password.trim().toLowerCase();
  const normalizedSha256 = createHash('sha256').update(normalized).digest('hex');
  if (
    FORBIDDEN_WEAK_PASSWORDS.has(normalized) ||
    FORBIDDEN_WEAK_PASSWORD_SHA256.has(normalizedSha256)
  ) {
    throw new Error('Initial admin password cannot use a known weak or demo password.');
  }
}

/**
 * Seeds ONLY the single initial active ADMIN user when none exists yet.
 * Non-destructive and idempotent: never overwrites existing user passwords or creates demo data.
 */
export async function seedInitialAdmin(
  db: PrismaClient,
  options?: InitialAdminSeedOptions
): Promise<InitialAdminSeedSummary> {
  const explicitEmail = options?.email?.trim() || process.env.INITIAL_ADMIN_EMAIL?.trim() || '';
  const email = (explicitEmail || DEFAULT_ADMIN_EMAIL).toLowerCase();
  if (!BASIC_EMAIL_RE.test(email)) {
    throw new Error(`Invalid INITIAL_ADMIN_EMAIL: "${email}"`);
  }

  const name =
    (options?.name ?? process.env.INITIAL_ADMIN_NAME ?? DEFAULT_ADMIN_NAME).trim() ||
    DEFAULT_ADMIN_NAME;

  const existingByEmail = await db.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true },
  });
  if (existingByEmail) {
    return {
      created: false,
      adminId: existingByEmail.id,
      email: existingByEmail.email,
      name: existingByEmail.name,
    };
  }

  if (!explicitEmail) {
    const existingActiveAdmin = await db.user.findFirst({
      where: { role: 'ADMIN', isActive: true },
      select: { id: true, email: true, name: true },
    });
    if (existingActiveAdmin) {
      return {
        created: false,
        adminId: existingActiveAdmin.id,
        email: existingActiveAdmin.email,
        name: existingActiveAdmin.name,
      };
    }
  }

  const rawPassword = (options?.password ?? process.env.INITIAL_ADMIN_PASSWORD ?? '').trim();
  const isProduction = (options?.nodeEnv ?? process.env.NODE_ENV) === 'production';

  let passwordToUse: string;
  let generatedPassword: string | undefined;

  if (rawPassword) {
    validateInitialAdminPassword(rawPassword, isProduction);
    passwordToUse = rawPassword;
  } else {
    if (isProduction) {
      throw new Error(
        'INITIAL_ADMIN_PASSWORD must be set (minimum 12 characters) when seeding in production.'
      );
    }
    generatedPassword = randomBytes(12).toString('base64url');
    passwordToUse = generatedPassword;
  }

  const passwordHash = await bcrypt.hash(passwordToUse, 12);
  const createdAdmin = await db.user.create({
    data: {
      email,
      name,
      role: 'ADMIN',
      isActive: true,
      passwordHash,
    },
    select: {
      id: true,
      email: true,
      name: true,
    },
  });

  return {
    created: true,
    adminId: createdAdmin.id,
    email: createdAdmin.email,
    name: createdAdmin.name,
    ...(generatedPassword ? { generatedPassword } : {}),
  };
}

export const seedDatabase = seedInitialAdmin;

const isDirectRun =
  !process.env.VITEST &&
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const cliPrisma = new PrismaClient();
  seedInitialAdmin(cliPrisma)
    .then((summary) => {
      if (summary.created) {
        console.log(`Initial admin account created: ${summary.email} (${summary.name})`);
        if (summary.generatedPassword) {
          console.log(
            `One-time local dev password (change after first login): ${summary.generatedPassword}`
          );
        }
      } else {
        console.log(`Initial admin account already exists (${summary.email}); no changes made.`);
      }
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await cliPrisma.$disconnect();
    });
}
