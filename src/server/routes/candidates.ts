import { Router, type Request, type Response } from "express";
import { query } from "../db.js";
import {
  CANDIDATE_COOKIE,
  checkRateLimit,
  clearAuthCookie,
  createSessionToken,
  extractToken,
  generateAccessCode,
  getClientIp,
  hashAccessCode,
  normalizeEmail,
  normalizePhone,
  setAuthCookie,
  sha256,
  verifyAccessCode,
  verifySessionTokenFormat,
  writeAuditLog,
} from "../security.js";
import { finalizeOverdueAttempts } from "../grading.js";
import type { Candidate, CandidateStatus } from "../../types/api-contract.js";

export const candidatesRouter = Router();

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

interface CandidateRow {
  id: string;
  exam_id: string;
  name: string;
  email: string;
  phone: string;
  status: CandidateStatus;
  rejection_reason: string | null;
  created_at: Date;
}

async function buildCandidatePayload(row: CandidateRow, accessCode: string | null = null): Promise<Candidate> {
  const attRes = await query<{
    id: string;
    started_at: Date;
    deadline_at: Date;
    submitted_at: Date | null;
    auto_submitted: boolean;
    score: string;
    total_marks: string;
    show_score: boolean;
  }>(
    `SELECT a.id, a.started_at, a.deadline_at, a.submitted_at, a.auto_submitted, a.score, a.total_marks, e.show_score
     FROM attempts a
     JOIN exams e ON e.id = a.exam_id
     WHERE a.candidate_id = $1 LIMIT 1`,
    [row.id]
  );

  const att = attRes.rows[0];
  return {
    id: row.id,
    examId: row.exam_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    accessCode,
    status: row.status,
    rejectionReason: row.rejection_reason,
    createdAt: new Date(row.created_at).toISOString(),
    attempt: att
      ? {
          id: att.id,
          startedAt: new Date(att.started_at).toISOString(),
          deadlineAt: new Date(att.deadline_at).toISOString(),
          submittedAt: att.submitted_at ? new Date(att.submitted_at).toISOString() : null,
          autoSubmitted: att.auto_submitted,
          ...(att.submitted_at && att.show_score
            ? { score: Number(att.score), totalMarks: Number(att.total_marks) }
            : {}),
        }
      : null,
  };
}

export async function authenticateCandidate(req: Request): Promise<CandidateRow | null> {
  const rawToken = extractToken(req, CANDIDATE_COOKIE);
  if (!rawToken || !verifySessionTokenFormat(rawToken)) return null;
  const tokenHash = sha256(rawToken);
  const res = await query<CandidateRow>(
    `SELECT ar.id, ar.exam_id, ar.name, ar.email, ar.phone, ar.status, ar.rejection_reason, ar.created_at
     FROM candidate_sessions cs
     JOIN access_requests ar ON ar.id = cs.candidate_id
     WHERE cs.token_hash = $1 AND cs.expires_at > now()
     LIMIT 1`,
    [tokenHash]
  );
  return res.rows[0] ?? null;
}

async function resolveExam(examId?: string) {
  const res = examId
    ? await query<{
        id: string;
        published: boolean;
        opens_at: Date | null;
        closes_at: Date | null;
        require_allowlist: boolean;
        auto_approve: boolean;
      }>(
        `SELECT id, published, opens_at, closes_at, require_allowlist, auto_approve FROM exams WHERE id = $1 LIMIT 1`,
        [examId]
      )
    : await query<{
        id: string;
        published: boolean;
        opens_at: Date | null;
        closes_at: Date | null;
        require_allowlist: boolean;
        auto_approve: boolean;
      }>(
        `SELECT id, published, opens_at, closes_at, require_allowlist, auto_approve
         FROM exams WHERE published = true ORDER BY created_at DESC LIMIT 1`
      );
  return res.rows[0] ?? null;
}

candidatesRouter.post("/candidates/register", async (req: Request, res: Response) => {
  try {
    const ip = getClientIp(req);
    const rl = await checkRateLimit(`register:${ip}`, 10, 900);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSeconds));
      res.status(429).json({ error: "rate_limited", message: "Too many registration attempts. Please try again later." });
      return;
    }

    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    const email = normalizeEmail(req.body?.email);
    const phone = normalizePhone(req.body?.phone);
    const examId = typeof req.body?.examId === "string" && req.body.examId ? req.body.examId : undefined;

    if (name.length < 2 || name.length > 120) {
      res.status(400).json({ error: "invalid_input", message: "Please enter your full name (2 to 120 characters)." });
      return;
    }
    if (!email) {
      res.status(400).json({ error: "invalid_input", message: "Please enter a valid email address." });
      return;
    }
    if (!phone) {
      res.status(400).json({
        error: "invalid_input",
        message: "Please enter a valid Indian (+91 10-digit) or international E.164 phone number.",
      });
      return;
    }

    const exam = await resolveExam(examId);
    if (!exam) {
      res.status(404).json({ error: "no_published_exam", message: "No published exam found." });
      return;
    }

    const now = Date.now();
    const open =
      exam.published &&
      (!exam.opens_at || now >= new Date(exam.opens_at).getTime()) &&
      (!exam.closes_at || now <= new Date(exam.closes_at).getTime());
    if (!open) {
      res.status(403).json({ error: "registration_closed", message: "Registration for this exam is currently closed." });
      return;
    }

    // Check duplicate email for this exam
    const existing = await query<{ id: string }>(
      `SELECT id FROM access_requests WHERE exam_id = $1 AND email = $2 LIMIT 1`,
      [exam.id, email]
    );
    if ((existing.rowCount ?? 0) > 0) {
      res.status(409).json({
        error: "email_exists",
        message: "This email is already registered. Use Resume with your email and 6-character access code.",
      });
      return;
    }

    // Check allowlist
    const allowRes = await query<{ id: string }>(`SELECT id FROM allowlist_entries WHERE email = $1 LIMIT 1`, [email]);
    const isAllowlisted = (allowRes.rowCount ?? 0) > 0;

    if (exam.require_allowlist && !isAllowlisted) {
      res.status(403).json({
        error: "not_allowlisted",
        message: "Your email is not on the approved list for this exam.",
      });
      return;
    }

    const initialStatus: CandidateStatus = isAllowlisted || exam.auto_approve ? "approved" : "pending";
    const accessCode = generateAccessCode(6);
    const accessCodeHash = hashAccessCode(accessCode);

    const ins = await query<CandidateRow>(
      `INSERT INTO access_requests (exam_id, name, email, phone, access_code_hash, status, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $6 = 'approved' THEN now() ELSE NULL END)
       RETURNING id, exam_id, name, email, phone, status, rejection_reason, created_at`,
      [exam.id, name, email, phone, accessCodeHash, initialStatus]
    );
    const candidateRow = ins.rows[0];

    const { rawToken, tokenHash } = createSessionToken();
    await query(
      `INSERT INTO candidate_sessions (candidate_id, token_hash, expires_at)
       VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
      [candidateRow.id, tokenHash, SESSION_TTL_SECONDS]
    );
    setAuthCookie(req, res, CANDIDATE_COOKIE, rawToken, SESSION_TTL_SECONDS);

    await writeAuditLog({
      actorType: "candidate",
      actorId: candidateRow.id,
      action: isAllowlisted ? "candidate.registered_allowlisted" : "candidate.registered",
      targetType: "candidate",
      targetId: candidateRow.id,
      metadata: { email, examId: exam.id, status: initialStatus },
    });

    const candidate = await buildCandidatePayload(candidateRow, accessCode);
    res.status(201).json({ candidate, accessCode, token: rawToken });
  } catch (err) {
    console.error("POST /candidates/register error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

candidatesRouter.post("/candidates/resume", async (req: Request, res: Response) => {
  try {
    const ip = getClientIp(req);
    const rl = await checkRateLimit(`resume:${ip}`, 15, 900);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSeconds));
      res.status(429).json({ error: "rate_limited", message: "Too many resume attempts. Please try again later." });
      return;
    }

    const email = normalizeEmail(req.body?.email);
    if (email) {
      const emailRl = await checkRateLimit(`resume_email:${email}`, 10, 900);
      if (!emailRl.allowed) {
        res.setHeader("Retry-After", String(emailRl.retryAfterSeconds));
        res.status(429).json({ error: "rate_limited", message: "Too many resume attempts for this email. Please try again later." });
        return;
      }
    }
    const accessCodeRaw = typeof req.body?.accessCode === "string" ? req.body.accessCode.trim() : "";
    const examId = typeof req.body?.examId === "string" && req.body.examId ? req.body.examId : undefined;

    if (!email || accessCodeRaw.length < 4) {
      res.status(401).json({ error: "invalid_credentials", message: "Email and 6-character access code are required." });
      return;
    }

    const candidateRes = examId
      ? await query<CandidateRow & { access_code_hash: string }>(
          `SELECT id, exam_id, name, email, phone, status, rejection_reason, created_at, access_code_hash
           FROM access_requests WHERE exam_id = $1 AND email = $2 LIMIT 1`,
          [examId, email]
        )
      : await query<CandidateRow & { access_code_hash: string }>(
          `SELECT id, exam_id, name, email, phone, status, rejection_reason, created_at, access_code_hash
           FROM access_requests WHERE email = $1 ORDER BY created_at DESC LIMIT 1`,
          [email]
        );

    const row = candidateRes.rows[0];
    if (!row || !verifyAccessCode(accessCodeRaw, row.access_code_hash)) {
      res.status(401).json({ error: "invalid_credentials", message: "Invalid email or access code." });
      return;
    }

    await finalizeOverdueAttempts(row.id);

    // Refresh status in case overdue finalization just submitted it
    const freshRes = await query<CandidateRow>(
      `SELECT id, exam_id, name, email, phone, status, rejection_reason, created_at
       FROM access_requests WHERE id = $1`,
      [row.id]
    );
    const freshRow = freshRes.rows[0] ?? row;

    const { rawToken, tokenHash } = createSessionToken();
    await query(
      `INSERT INTO candidate_sessions (candidate_id, token_hash, expires_at)
       VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
      [freshRow.id, tokenHash, SESSION_TTL_SECONDS]
    );
    setAuthCookie(req, res, CANDIDATE_COOKIE, rawToken, SESSION_TTL_SECONDS);

    await writeAuditLog({
      actorType: "candidate",
      actorId: freshRow.id,
      action: "candidate.resumed",
      targetType: "candidate",
      targetId: freshRow.id,
      metadata: { email },
    });

    const candidate = await buildCandidatePayload(freshRow, accessCodeRaw.toUpperCase());
    res.json({ candidate, token: rawToken });
  } catch (err) {
    console.error("POST /candidates/resume error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

candidatesRouter.get("/candidates/me", async (req: Request, res: Response) => {
  try {
    const candidateRow = await authenticateCandidate(req);
    if (!candidateRow) {
      res.status(401).json({ error: "unauthorized", message: "Candidate session required." });
      return;
    }

    const finalized = await finalizeOverdueAttempts(candidateRow.id);
    let current = candidateRow;
    if (finalized > 0) {
      const fresh = await query<CandidateRow>(
        `SELECT id, exam_id, name, email, phone, status, rejection_reason, created_at
         FROM access_requests WHERE id = $1`,
        [candidateRow.id]
      );
      if (fresh.rows[0]) current = fresh.rows[0];
    }

    const payload = await buildCandidatePayload(current, null);
    res.json(payload);
  } catch (err) {
    console.error("GET /candidates/me error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

candidatesRouter.post("/candidates/logout", async (req: Request, res: Response) => {
  try {
    const rawToken = extractToken(req, CANDIDATE_COOKIE);
    if (rawToken) {
      await query(`DELETE FROM candidate_sessions WHERE token_hash = $1`, [sha256(rawToken)]);
    }
    clearAuthCookie(req, res, CANDIDATE_COOKIE);
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /candidates/logout error", err);
    res.status(500).json({ error: "internal_error" });
  }
});
