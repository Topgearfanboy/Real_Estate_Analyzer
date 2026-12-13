interface RateLimitEntry {
  count: number;
  windowStart: number;
  windowMs: number;
}

const store = new Map<string, RateLimitEntry>();

// Periodically evict expired entries so the in-memory store cannot grow
// unbounded (e.g. when keys are derived from spoofable client input).
const CLEANUP_INTERVAL_MS = 60 * 1000;
let lastCleanup = Date.now();

function evictExpiredEntries(now: number): void {
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  lastCleanup = now;
  for (const [key, entry] of store) {
    if (now - entry.windowStart >= entry.windowMs) {
      store.delete(key);
    }
  }
}

export interface RateLimitOptions {
  maxRequests: number;
  windowMs: number;
}

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
): { allowed: boolean; retryAfterMs: number } {
  // Disable rate limiting in development so local/E2E testing isn't blocked
  if (process.env.NODE_ENV === "development") {
    return { allowed: true, retryAfterMs: 0 };
  }

  const now = Date.now();
  evictExpiredEntries(now);
  const entry = store.get(key);

  if (!entry || now - entry.windowStart >= options.windowMs) {
    store.set(key, { count: 1, windowStart: now, windowMs: options.windowMs });
    return { allowed: true, retryAfterMs: 0 };
  }

  if (entry.count < options.maxRequests) {
    entry.count += 1;
    return { allowed: true, retryAfterMs: 0 };
  }

  const retryAfterMs = options.windowMs - (now - entry.windowStart);
  return { allowed: false, retryAfterMs };
}
