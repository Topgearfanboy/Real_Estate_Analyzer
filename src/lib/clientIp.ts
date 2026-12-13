import type { NextRequest } from "next/server";

/**
 * Resolves the client IP address used for rate limiting.
 *
 * X-Forwarded-For is client-spoofable, so it is only honored when the app
 * runs behind a reverse proxy that overwrites the header (Vercel, Cloudflare,
 * a properly configured nginx, ...). Set TRUST_PROXY=true in that case.
 * Without the flag we do not trust the header at all, which prevents
 * attackers from rotating fake X-Forwarded-For values to evade per-IP
 * rate limits.
 */
export function getClientIp(request: NextRequest): string {
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = request.headers.get("x-forwarded-for");
    const first = forwarded?.split(",")[0]?.trim();
    if (first) return first;
  }
  return "unknown";
}