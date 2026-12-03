interface AttemptBucket {
  count: number;
  resetAt: number;
}

declare global {
  var __goverdocAdminRateLimit: Map<string, AttemptBucket> | undefined;
}

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

function getStore(): Map<string, AttemptBucket> {
  if (!globalThis.__goverdocAdminRateLimit) {
    globalThis.__goverdocAdminRateLimit = new Map<string, AttemptBucket>();
  }
  return globalThis.__goverdocAdminRateLimit;
}

export function buildRateLimitKey(ip: string, username: string): string {
  return `${ip || 'unknown'}:${String(username || '').trim().toLowerCase()}`;
}

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSeconds: number } {
  const store = getStore();
  const bucket = store.get(key);
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };
  if (Date.now() > bucket.resetAt) {
    store.delete(key);
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (bucket.count >= MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - Date.now()) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordFailedLogin(key: string): void {
  const store = getStore();
  const existing = store.get(key);
  const now = Date.now();
  if (!existing || now > existing.resetAt) {
    store.set(key, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

export function clearLoginAttempts(key: string): void {
  getStore().delete(key);
}
