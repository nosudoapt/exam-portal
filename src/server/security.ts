import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import type { Request, Response, NextFunction } from "express";
import { query } from "./db.js";

export const CANDIDATE_COOKIE = "ep_candidate";
export const ADMIN_COOKIE = "ep_admin";

const ACCESS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function getSessionSecret(): string {
  return process.env.SESSION_SECRET || "dev-exam-portal-session-secret-change-in-prod-48bytes";
}

export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export async function hashAdminPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyAdminPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function generateAccessCode(length = 6): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ACCESS_CODE_ALPHABET[bytes[i] % ACCESS_CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeAccessCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashAccessCode(code: string): string {
  const norm = normalizeAccessCode(code);
  return createHmac("sha256", getSessionSecret()).update(`access_code:${norm}`).digest("hex");
}

export function verifyAccessCode(code: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashAccessCode(code), "hex");
  const expected = Buffer.from(storedHash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

export function createSessionToken(): { rawToken: string; tokenHash: string } {
  const id = randomBytes(24).toString("hex");
  const sig = createHmac("sha256", getSessionSecret()).update(id).digest("hex");
  const rawToken = `${id}.${sig}`;
  return { rawToken, tokenHash: sha256(rawToken) };
}

export function verifySessionTokenFormat(rawToken: string): boolean {
  const dot = rawToken.indexOf(".");
  if (dot <= 0) return false;
  const id = rawToken.slice(0, dot);
  const sig = rawToken.slice(dot + 1);
  if (!/^[0-9a-f]{48}$/.test(id) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const expected = createHmac("sha256", getSessionSecret()).update(id).digest("hex");
  return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"));
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractToken(req: Request, cookieName: string): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[cookieName] || null;
}

function isSecureRequest(req: Request): boolean {
  if (process.env.NODE_ENV === "production") return true;
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string" && proto.includes("https")) return true;
  return Boolean(req.secure);
}

export function setAuthCookie(req: Request, res: Response, name: string, value: string, maxAgeSeconds: number): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

export function clearAuthCookie(req: Request, res: Response, name: string): void {
  const parts = [
    `${name}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isSecureRequest(req)) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

/**
 * Validates Indian +91 (10 digits starting with 6-9) and international E.164 numbers.
 * Accepts common formatting (spaces, hyphens, parentheses) and returns canonical E.164.
 */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[\s().-]/g, "");
  // Bare 10-digit Indian mobile number starting 6-9
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  // 0-prefixed 11-digit Indian mobile number
  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  // +91 Indian mobile number (must be 10 digits starting 6-9)
  if (cleaned.startsWith("+91")) {
    const rest = cleaned.slice(3);
    if (/^[6-9]\d{9}$/.test(rest)) return `+91${rest}`;
    return null;
  }
  // 91-prefixed 12-digit Indian mobile without +
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  // International E.164 (+ followed by 8 to 15 digits, first digit 1-9)
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function getClientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim().slice(0, 64);
  }
  return (req.socket?.remoteAddress || "unknown").slice(0, 64);
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://vercel.com; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
}

export function csrfProtectionMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  if (typeof origin === "string" && origin && typeof host === "string" && host) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = host.split(",")[0].trim().toLowerCase();
      if (originHost !== expectedHost) {
        res.status(403).json({ error: "csrf_rejected", message: "Cross-origin state-changing request rejected." });
        return;
      }
    } catch {
      res.status(403).json({ error: "csrf_rejected", message: "Invalid Origin header." });
      return;
    }
  }
  next();
}

export async function checkRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const res = await query<{ count: number; window_start: Date }>(
    `INSERT INTO rate_limits (key, count, window_start)
     VALUES ($1, 1, now())
     ON CONFLICT (key) DO UPDATE SET
       count = CASE
         WHEN rate_limits.window_start + ($2 * interval '1 second') <= now() THEN 1
         ELSE rate_limits.count + 1
       END,
       window_start = CASE
         WHEN rate_limits.window_start + ($2 * interval '1 second') <= now() THEN now()
         ELSE rate_limits.window_start
       END
     RETURNING count, window_start`,
    [bucketKey, windowSeconds]
  );
  const row = res.rows[0];
  const elapsed = Math.floor((Date.now() - new Date(row.window_start).getTime()) / 1000);
  const retryAfterSeconds = Math.max(1, windowSeconds - elapsed);
  return {
    allowed: row.count <= limit,
    remaining: Math.max(0, limit - row.count),
    retryAfterSeconds,
  };
}

export async function writeAuditLog(entry: {
  actorType: "admin" | "candidate" | "system";
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        entry.actorType,
        entry.actorId ?? null,
        entry.action,
        entry.targetType ?? null,
        entry.targetId ?? null,
        JSON.stringify(entry.metadata ?? {}),
      ]
    );
  } catch (err) {
    console.error("audit log write failed", err);
  }
}
