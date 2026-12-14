import { NextRequest } from "next/server";
import crypto from "crypto";

export interface CronAuthResult {
  authorized: boolean;
  reason?: string;
  source: "cron_secret";
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Cron endpoints are platform-wide (they process every workspace), so they are
 * only reachable with the server-side CRON_SECRET. Sessions, query-string secrets,
 * and hardcoded dev secrets are intentionally NOT accepted.
 */
export async function verifyCronAuthorization(request: NextRequest): Promise<CronAuthResult> {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return {
      authorized: false,
      reason: "CRON_SECRET is not configured",
      source: "cron_secret",
    };
  }

  const authHeader = request.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const customHeader = request.headers.get("x-cron-secret")?.trim() ?? null;

  if ((bearer && safeEqual(bearer, cronSecret)) || (customHeader && safeEqual(customHeader, cronSecret))) {
    return { authorized: true, source: "cron_secret" };
  }

  return {
    authorized: false,
    reason: "Missing or invalid cron authorization secret",
    source: "cron_secret",
  };
}
