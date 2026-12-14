import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';
import { validateInitialAdminPassword } from '../../prisma/seed';
import { POST as adminImportPOST } from '@/app/api/admin/users/import/route';
import { GET as healthGET } from '@/app/api/health/route';
import { createNdjsonChatStream } from '@/lib/ai/ndjsonStream';
import { createAIProvider } from '@/lib/ai/provider';
import * as authGuards from '@/lib/auth/guards';
import {
  checkLoginRateLimit,
  clearLoginFailures,
  recordLoginFailure,
  resetAllRateLimits,
} from '@/lib/auth/rateLimit';
import { isSecureCookie, validateJwtSecretForProduction } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import {
  getSchoolCurrentHm,
  getSchoolDateString,
  getSchoolDayOfWeek,
  getSchoolTimeZone,
} from '@/lib/time/schoolTime';

describe('Red-Team Hardening Regression Suite (Tiers 1-3)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetAllRateLimits();
  });

  it('Tier 1: calculates school date, weekday, and 24h HH:MM in Africa/Harare (UTC+2)', () => {
    expect(getSchoolTimeZone()).toBe('Africa/Harare');

    // 2026-12-09 22:30 UTC is already 2026-12-10 00:30 in Harare (UTC+2, Thursday = 4)
    const utcLateNight = new Date('2026-12-09T22:30:00.000Z');
    expect(getSchoolDateString(utcLateNight, 'Africa/Harare')).toBe('2026-12-10');
    expect(getSchoolDayOfWeek(utcLateNight, 'Africa/Harare')).toBe(4);
    expect(getSchoolCurrentHm(utcLateNight, 'Africa/Harare')).toBe('00:30');

    // Sunday morning 07:15 UTC -> Sunday 09:15 Harare (ISO day 7)
    const sundayUtc = new Date('2026-12-06T07:15:00.000Z');
    expect(getSchoolDateString(sundayUtc, 'Africa/Harare')).toBe('2026-12-06');
    expect(getSchoolDayOfWeek(sundayUtc, 'Africa/Harare')).toBe(7);
    expect(getSchoolCurrentHm(sundayUtc, 'Africa/Harare')).toBe('09:15');
  });

  it('Tier 2: enforces sliding-window login rate limits and clears bucket on success', () => {
    const key = '127.0.0.1:admin@school.test';
    const base = 1_700_000_000_000;

    for (let i = 0; i < 10; i += 1) {
      expect(checkLoginRateLimit(key, base + i * 1000).allowed).toBe(true);
      recordLoginFailure(key, base + i * 1000);
    }

    const blocked = checkLoginRateLimit(key, base + 15_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // After 15+ minutes window elapses, login attempts are permitted again
    const afterWindow = checkLoginRateLimit(key, base + 16 * 60 * 1000);
    expect(afterWindow.allowed).toBe(true);

    // Clearing failures resets counter immediately
    recordLoginFailure(key, base + 20_000);
    clearLoginFailures(key);
    expect(checkLoginRateLimit(key, base + 21_000).remainingAttempts).toBe(10);
  });

  it('Tier 2: handles NDJSON AI stream completion and client disconnect/cancel safely without throwing', async () => {
    async function* slowChunks() {
      yield 'First chunk ';
      await new Promise((r) => setTimeout(r, 25));
      yield 'Second chunk';
    }

    // Normal full read
    const normalStream = createNdjsonChatStream({
      streamIterable: slowChunks(),
      persistTurn: async (text) => ({ assistantText: text }),
    });
    const reader = normalStream.getReader();
    const decoder = new TextDecoder();
    let combined = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      combined += decoder.decode(value, { stream: true });
    }
    expect(combined).toContain('"type":"delta"');
    expect(combined).toContain('"assistantText":"First chunk Second chunk"');

    // Early client cancellation after first chunk must not throw or crash
    const persistSpy = vi.fn().mockResolvedValue({});
    const cancelStream = createNdjsonChatStream({
      streamIterable: slowChunks(),
      persistTurn: persistSpy,
    });
    const cancelReader = cancelStream.getReader();
    const first = await cancelReader.read();
    expect(first.done).toBe(false);
    await expect(cancelReader.cancel('client navigated away')).resolves.toBeUndefined();
    await new Promise((r) => setTimeout(r, 40));
    expect(persistSpy).not.toHaveBeenCalled();
  });

  it('Tier 2: fails over to fallback model when primary AI model times out', async () => {
    const neverResolves = () => new Promise<never>(() => {});
    const mockGemini = {
      models: {
        generateContent: vi
          .fn()
          .mockImplementationOnce(neverResolves) // attempt 1 times out
          .mockImplementationOnce(neverResolves) // attempt 2 retry times out
          .mockResolvedValueOnce({ text: 'Fallback answered quickly' }),
      },
    };

    const provider = createAIProvider(
      {
        AI_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'test-key',
        GEMINI_MODEL: 'gemini-2.5-flash',
      },
      {
        gemini: mockGemini as never,
        retryDelayMs: 0,
        attemptTimeoutMs: 25,
      }
    );

    const reply = await provider.generateChatResponse({
      systemPrompt: 'Admin',
      history: [],
      userMessage: 'Status',
    });

    expect(reply).toBe('Fallback answered quickly');
    expect(mockGemini.models.generateContent.mock.calls.map((c) => c[0].model)).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
    ]);
  });

  it('Tier 2: sets Secure cookie automatically in production unless explicitly overridden, configures Next security headers, caps CSV import size, and exposes /api/health', async () => {
    expect(isSecureCookie({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(true);
    expect(isSecureCookie({ NODE_ENV: 'development' } as NodeJS.ProcessEnv)).toBe(false);
    expect(
      isSecureCookie({ NODE_ENV: 'production', COOKIE_SECURE: 'false' } as NodeJS.ProcessEnv)
    ).toBe(false);
    expect(
      isSecureCookie({ NODE_ENV: 'development', COOKIE_SECURE: 'true' } as NodeJS.ProcessEnv)
    ).toBe(true);

    const headerRules = await nextConfig.headers!();
    const headerMap = new Map(
      headerRules[0].headers.map((h) => [h.key, h.value])
    );
    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');

    // CSV import payload cap (> 512 KB -> 400)
    vi.spyOn(authGuards, 'requireRole').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@school.test',
      name: 'Admin',
      role: 'ADMIN',
      isActive: true,
    });
    const hugeCsv = 'x'.repeat(520_000);
    const importRes = await adminImportPOST(
      new Request('http://localhost/api/admin/users/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csvText: hugeCsv, dryRun: true }),
      })
    );
    expect(importRes.status).toBe(400);
    const importJson = await importRes.json();
    expect(importJson.code).toBe('VALIDATION_ERROR');

    // Healthcheck 200 vs 503
    vi.spyOn(prisma.term, 'count').mockResolvedValueOnce(3);
    const okHealth = await healthGET();
    expect(okHealth.status).toBe(200);
    expect((await okHealth.json()).status).toBe('ok');

    vi.spyOn(prisma.term, 'count').mockRejectedValueOnce(new Error('DB down'));
    const badHealth = await healthGET();
    expect(badHealth.status).toBe(503);
    expect((await badHealth.json()).status).toBe('degraded');
  });

  it('Production readiness: enforces strong admin bootstrap passwords, strong JWT secrets, and zero demo data in production artifacts', () => {
    expect(() => validateInitialAdminPassword('DemoPass123!', true)).toThrow(/weak or demo/i);
    expect(() => validateInitialAdminPassword('shortpass', true)).toThrow(/at least 12/i);
    expect(() => validateInitialAdminPassword('SchoolAdmin#2026!', true)).not.toThrow();

    expect(() => validateJwtSecretForProduction(undefined)).toThrow(/must be set/i);
    expect(() => validateJwtSecretForProduction('too-short-secret')).toThrow(/at least 32/i);
    expect(() =>
      validateJwtSecretForProduction('edupulse-local-dev-jwt-secret-change-me')
    ).toThrow(/placeholder or development/i);
    expect(() =>
      validateJwtSecretForProduction(
        'replace-with-a-long-random-secret-for-local-dev'
      )
    ).toThrow(/placeholder or development/i);
    expect(
      validateJwtSecretForProduction('a'.repeat(64))
    ).toBe('a'.repeat(64));

    const root = process.cwd();
    const filesToCheck = [
      'src/app/login/page.tsx',
      'src/app/admin/users/page.tsx',
      'prisma/seed.ts',
      'docker-compose.yml',
      'Dockerfile',
      '.env.example',
    ];
    const forbiddenPatterns = [
      /DemoPass123/i,
      /DEMO_ACCOUNTS/,
      /SHOW_DEMO_ACCOUNTS/,
      /@edupulse\.local/i,
      /@zimmail\.local/i,
    ];

    for (const relPath of filesToCheck) {
      const content = fs.readFileSync(path.join(root, relPath), 'utf8');
      for (const pattern of forbiddenPatterns) {
        expect(content, `${relPath} matched ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
