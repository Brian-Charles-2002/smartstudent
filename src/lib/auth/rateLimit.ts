export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
}

const DEFAULT_MAX_FAILURES = 10;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;

interface FailureBucket {
  timestamps: number[];
}

const globalRateStore = globalThis as unknown as {
  __eduPulseLoginFailures?: Map<string, FailureBucket>;
};

function getStore(): Map<string, FailureBucket> {
  if (!globalRateStore.__eduPulseLoginFailures) {
    globalRateStore.__eduPulseLoginFailures = new Map();
  }
  return globalRateStore.__eduPulseLoginFailures;
}

function pruneTimestamps(timestamps: number[], cutoff: number): number[] {
  return timestamps.filter((t) => t > cutoff);
}

export function buildLoginRateLimitKey(req: Request, email: string): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const realIp = req.headers.get('x-real-ip')?.trim();
  const clientIp = forwarded || realIp || 'local';
  return `${clientIp}:${email.trim().toLowerCase()}`;
}

export function checkLoginRateLimit(
  key: string,
  nowMs: number = Date.now(),
  maxFailures: number = DEFAULT_MAX_FAILURES,
  windowMs: number = DEFAULT_WINDOW_MS
): RateLimitDecision {
  const store = getStore();
  const bucket = store.get(key);
  if (!bucket) {
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: maxFailures };
  }

  const cutoff = nowMs - windowMs;
  const active = pruneTimestamps(bucket.timestamps, cutoff);
  if (active.length === 0) {
    store.delete(key);
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: maxFailures };
  }

  bucket.timestamps = active;
  if (active.length >= maxFailures) {
    const oldest = active[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds, remainingAttempts: 0 };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remainingAttempts: maxFailures - active.length,
  };
}

export function recordLoginFailure(
  key: string,
  nowMs: number = Date.now(),
  windowMs: number = DEFAULT_WINDOW_MS
): void {
  const store = getStore();
  const cutoff = nowMs - windowMs;
  const existing = store.get(key);
  const active = existing ? pruneTimestamps(existing.timestamps, cutoff) : [];
  active.push(nowMs);
  store.set(key, { timestamps: active });
}

export function clearLoginFailures(key: string): void {
  getStore().delete(key);
}

export function resetAllRateLimits(): void {
  getStore().clear();
}
