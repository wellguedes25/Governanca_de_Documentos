const WINDOW_MS = 15 * 60 * 1000; // 15 minutos
const MAX_ATTEMPTS = 5;

declare global {
  var __goverdocLoginAttempts: Map<string, number[]> | undefined;
}

function getStore(): Map<string, number[]> {
  if (!globalThis.__goverdocLoginAttempts) {
    globalThis.__goverdocLoginAttempts = new Map<string, number[]>();
  }
  return globalThis.__goverdocLoginAttempts;
}

function pruneTimestamps(timestamps: number[], now: number): number[] {
  return timestamps.filter((ts) => now - ts < WINDOW_MS);
}

export function buildLoginRateLimitKey(request: Request, username: unknown): string {
  const forwarded = request.headers.get('x-forwarded-for') || '';
  const realIp = request.headers.get('x-real-ip') || '';
  const ip = (forwarded.split(',')[0] || realIp || 'unknown').trim().toLowerCase();
  const user = String(username || '').trim().toLowerCase() || 'anonymous';
  return `${ip}::${user}`;
}

export function checkLoginRateLimit(key: string): {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
} {
  const store = getStore();
  const now = Date.now();
  const recent = pruneTimestamps(store.get(key) || [], now);

  if (recent.length === 0) {
    store.delete(key);
    return { allowed: true, retryAfterSeconds: 0, remaining: MAX_ATTEMPTS };
  }

  store.set(key, recent);

  if (recent.length >= MAX_ATTEMPTS) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, MAX_ATTEMPTS - recent.length),
  };
}

export function recordFailedLogin(key: string): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const store = getStore();
  const now = Date.now();
  const recent = pruneTimestamps(store.get(key) || [], now);
  recent.push(now);
  store.set(key, recent);

  if (store.size > 5000) {
    for (const [k, list] of store.entries()) {
      const pruned = pruneTimestamps(list, now);
      if (pruned.length === 0) {
        store.delete(k);
      } else {
        store.set(k, pruned);
      }
    }
  }

  if (recent.length >= MAX_ATTEMPTS) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function clearLoginAttempts(key: string): void {
  getStore().delete(key);
}
