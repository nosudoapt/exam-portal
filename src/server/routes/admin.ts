import { Router, type Request, type Response, type NextFunction } from "express";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { get } from "@vercel/blob";
import { query, withTransaction } from "../db.js";
import {
  ADMIN_COOKIE,
  checkRateLimit,
  clearAuthCookie,
  createSessionToken,
  extractToken,
  getClientIp,
  normalizeEmail,
  setAuthCookie,
  sha256,
  verifyAdminPassword,
  verifySessionTokenFormat,
  writeAuditLog,
} from "../security.js";
import {
  computeSectionTotals,
  csvEscape,
  finalizeOverdueAttempts,
  isManualMarkedType,
  isObjectiveType,
  normalizeOptions,
  parseCsv,
} from "../grading.js";
import type {
  AdminExam,
  AdminQuestion,
  AnswerValue,
  AttemptEventType,
  QuestionAlternative,
  QuestionOption,
  QuestionPart,
  QuestionType,
  RegistrationField,
} from "../../types/api-contract.js";

export const adminRouter = Router();

const ADMIN_SESSION_TTL = 60 * 60 * 24 * 3;
const MAX_UPLOAD_BYTES = 300 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/svg+xml",
]);

interface AdminRow {
  id: string;
  email: string;
  name: string;
}

interface AuthedAdminRequest extends Request {
  admin?: AdminRow;
}

async function authenticateAdmin(req: Request): Promise<AdminRow | null> {
  const rawToken = extractToken(req, ADMIN_COOKIE);
  if (!rawToken || !verifySessionTokenFormat(rawToken)) return null;
  const tokenHash = sha256(rawToken);
  const res = await query<AdminRow>(
    `SELECT a.id, a.email, a.name
     FROM admin_sessions s
     JOIN admins a ON a.id = s.admin_id
     WHERE s.token_hash = $1 AND s.expires_at > now()
     LIMIT 1`,
    [tokenHash]
  );
  return res.rows[0] ?? null;
}

async function requireAdmin(req: AuthedAdminRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const admin = await authenticateAdmin(req);
    if (!admin) {
      res.status(401).json({ error: "unauthorized", message: "Admin authentication required." });
      return;
    }
    req.admin = admin;
    next();
  } catch (err) {
    console.error("requireAdmin error", err);
    res.status(500).json({ error: "internal_error" });
  }
}

function isUuid(val: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
}

function mapExamRow(r: Record<string, unknown>): AdminExam {
  return {
    id: String(r.id),
    title: String(r.title),
    description: String(r.description ?? ""),
    instructions: String(r.instructions ?? ""),
    headerLines: Array.isArray(r.header_lines) ? (r.header_lines as string[]) : [],
    registrationFields: Array.isArray(r.registration_fields) ? (r.registration_fields as RegistrationField[]) : [],
    requireAnswerSheet: Boolean(r.require_answer_sheet),
    answerSheetGraceMinutes: Number(r.answer_sheet_grace_minutes ?? 10),
    answerSheetMaxBytes: Number(r.answer_sheet_max_bytes ?? 10485760),
    answerSheetAccept: Array.isArray(r.answer_sheet_accept)
      ? (r.answer_sheet_accept as string[])
      : ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"],
    durationMinutes: Number(r.duration_minutes),
    opensAt: r.opens_at ? new Date(String(r.opens_at)).toISOString() : null,
    closesAt: r.closes_at ? new Date(String(r.closes_at)).toISOString() : null,
    published: Boolean(r.published),
    showScore: Boolean(r.show_score),
    shuffleQuestions: Boolean(r.shuffle_questions),
    requireAllowlist: Boolean(r.require_allowlist),
    autoApprove: Boolean(r.auto_approve),
    questionCount: Number(r.question_count ?? 0),
    totalMarks: Number(r.total_marks ?? 0),
    createdAt: new Date(String(r.created_at)).toISOString(),
    updatedAt: new Date(String(r.updated_at)).toISOString(),
  };
}

function mapQuestionRow(r: Record<string, unknown>): AdminQuestion {
  const opts = Array.isArray(r.options) ? (r.options as QuestionOption[]) : [];
  const parts = Array.isArray(r.parts) ? (r.parts as QuestionPart[]) : [];
  const alts = Array.isArray(r.alternatives) ? (r.alternatives as QuestionAlternative[]) : [];
  return {
    id: String(r.id),
    examId: String(r.exam_id),
    sectionId: r.section_id ? String(r.section_id) : null,
    position: Number(r.position),
    number: r.number !== null && r.number !== undefined ? Number(r.number) : null,
    type: r.type as QuestionType,
    prompt: String(r.prompt),
    helpText: r.help_text ? String(r.help_text) : null,
    imageUrl: r.image_url ? String(r.image_url) : null,
    options: opts.length > 0 ? opts : undefined,
    parts: parts.length > 0 ? parts : undefined,
    alternatives: alts.length > 0 ? alts : undefined,
    correctAnswer: (r.correct_answer as string | string[] | null) ?? null,
    marks: Number(r.marks),
    required: Boolean(r.required),
  };
}

// ---------- Auth ----------

adminRouter.post("/admin/login", async (req: Request, res: Response) => {
  try {
    const ip = getClientIp(req);
    const rl = await checkRateLimit(`admin_login:${ip}`, 10, 900);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSeconds));
      res.status(429).json({ error: "rate_limited", message: "Too many login attempts. Please wait and try again." });
      return;
    }

    const email = normalizeEmail(req.body?.email);
    if (email) {
      const emailRl = await checkRateLimit(`admin_login_email:${email}`, 10, 900);
      if (!emailRl.allowed) {
        res.setHeader("Retry-After", String(emailRl.retryAfterSeconds));
        res.status(429).json({ error: "rate_limited", message: "Too many login attempts for this account. Please wait and try again." });
        return;
      }
    }
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!email || !password) {
      res.status(401).json({ error: "invalid_credentials", message: "Email and password are required." });
      return;
    }

    const adminRes = await query<AdminRow & { password_hash: string }>(
      `SELECT id, email, name, password_hash FROM admins WHERE email = $1 LIMIT 1`,
      [email]
    );
    const admin = adminRes.rows[0];
    if (!admin || !(await verifyAdminPassword(password, admin.password_hash))) {
      await writeAuditLog({
        actorType: "system",
        action: "admin.login_failed",
        metadata: { email, ip },
      });
      res.status(401).json({ error: "invalid_credentials", message: "Invalid email or password." });
      return;
    }

    const { rawToken, tokenHash } = createSessionToken();
    await query(
      `INSERT INTO admin_sessions (admin_id, token_hash, expires_at)
       VALUES ($1, $2, now() + ($3 * interval '1 second'))`,
      [admin.id, tokenHash, ADMIN_SESSION_TTL]
    );
    setAuthCookie(req, res, ADMIN_COOKIE, rawToken, ADMIN_SESSION_TTL);

    await writeAuditLog({
      actorType: "admin",
      actorId: admin.id,
      action: "admin.login",
      targetType: "admin",
      targetId: admin.id,
      metadata: { email: admin.email },
    });

    res.json({ admin: { id: admin.id, email: admin.email, name: admin.name } });
  } catch (err) {
    console.error("POST /admin/login error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/logout", async (req: Request, res: Response) => {
  try {
    const rawToken = extractToken(req, ADMIN_COOKIE);
    if (rawToken) {
      await query(`DELETE FROM admin_sessions WHERE token_hash = $1`, [sha256(rawToken)]);
    }
    clearAuthCookie(req, res, ADMIN_COOKIE);
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /admin/logout error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.get("/admin/me", requireAdmin, (req: AuthedAdminRequest, res: Response) => {
  res.json({ admin: req.admin });
});

// ---------- Overview ----------

adminRouter.get("/admin/overview", requireAdmin, async (_req: AuthedAdminRequest, res: Response) => {
  try {
    await finalizeOverdueAttempts();
    const [countsRes, avgRes, allowRes, logsRes] = await Promise.all([
      query<{ status: string; cnt: string }>(
        `SELECT status, COUNT(*)::text AS cnt FROM access_requests GROUP BY status`
      ),
      query<{ avg_pct: string | null }>(
        `SELECT ROUND(AVG(CASE WHEN total_marks > 0 THEN (score / total_marks) * 100 ELSE 0 END), 1)::text AS avg_pct
         FROM attempts WHERE submitted_at IS NOT NULL`
      ),
      query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM allowlist_entries`),
      query<{
        id: string;
        actor_type: "admin" | "candidate" | "system";
        actor_id: string | null;
        action: string;
        target_type: string | null;
        target_id: string | null;
        metadata: Record<string, unknown>;
        created_at: Date;
      }>(
        `SELECT id, actor_type, actor_id, action, target_type, target_id, metadata, created_at
         FROM audit_logs ORDER BY created_at DESC LIMIT 20`
      ),
    ]);

    const counts: Record<string, number> = {
      pending: 0,
      approved: 0,
      in_progress: 0,
      submitted: 0,
      rejected: 0,
    };
    for (const r of countsRes.rows) counts[r.status] = Number(r.cnt);

    res.json({
      pending: counts.pending,
      approved: counts.approved,
      inProgress: counts.in_progress,
      submitted: counts.submitted,
      rejected: counts.rejected,
      avgScore: avgRes.rows[0]?.avg_pct !== null && avgRes.rows[0]?.avg_pct !== undefined
        ? Number(avgRes.rows[0].avg_pct)
        : null,
      allowlistCount: Number(allowRes.rows[0]?.cnt ?? 0),
      recentActivity: logsRes.rows.map((l) => ({
        id: l.id,
        actorType: l.actor_type,
        actorId: l.actor_id,
        action: l.action,
        targetType: l.target_type,
        targetId: l.target_id,
        metadata: l.metadata,
        createdAt: new Date(l.created_at).toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /admin/overview error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Candidates & Queue ----------

adminRouter.get("/admin/candidates", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    await finalizeOverdueAttempts();
    const status = typeof req.query.status === "string" && req.query.status ? req.query.status : null;
    const q = typeof req.query.q === "string" && req.query.q.trim() ? req.query.q.trim() : null;
    const examId = typeof req.query.examId === "string" && isUuid(req.query.examId) ? req.query.examId : null;

    const where: string[] = [];
    const params: unknown[] = [];

    if (status) {
      params.push(status);
      where.push(`ar.status = $${params.length}`);
    }
    if (examId) {
      params.push(examId);
      where.push(`ar.exam_id = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      where.push(`(ar.name ILIKE $${params.length} OR ar.email ILIKE $${params.length} OR ar.phone ILIKE $${params.length} OR ar.extra::text ILIKE $${params.length})`);
    }

    const sql = `
      SELECT ar.id, ar.exam_id, ar.name, ar.email, ar.phone, ar.extra, ar.status, ar.rejection_reason, ar.created_at,
             e.title AS exam_title,
             (al.id IS NOT NULL) AS allowlisted,
             a.id AS attempt_id, a.started_at, a.deadline_at, a.upload_deadline_at, a.submitted_at, a.auto_submitted,
             a.answer_sheet_missing, a.score, a.total_marks
      FROM access_requests ar
      JOIN exams e ON e.id = ar.exam_id
      LEFT JOIN allowlist_entries al ON al.email = ar.email
      LEFT JOIN attempts a ON a.candidate_id = ar.id
      ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY CASE WHEN ar.status = 'pending' THEN 0 ELSE 1 END, ar.created_at DESC
      LIMIT 500
    `;
    const rows = await query(sql, params);

    const candidates = rows.rows.map((r) => ({
      id: r.id,
      examId: r.exam_id,
      examTitle: r.exam_title,
      name: r.name,
      email: r.email,
      phone: r.phone,
      extra: r.extra && typeof r.extra === "object" ? r.extra : {},
      accessCode: null,
      status: r.status,
      rejectionReason: r.rejection_reason,
      allowlisted: Boolean(r.allowlisted),
      createdAt: new Date(r.created_at).toISOString(),
      attempt: r.attempt_id
        ? {
            id: r.attempt_id,
            startedAt: new Date(r.started_at).toISOString(),
            deadlineAt: new Date(r.deadline_at).toISOString(),
            uploadDeadlineAt: new Date(r.upload_deadline_at ?? r.deadline_at).toISOString(),
            submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
            autoSubmitted: Boolean(r.auto_submitted),
            answerSheetMissing: Boolean(r.answer_sheet_missing),
            score: r.submitted_at ? Number(r.score) : null,
            totalMarks: Number(r.total_marks),
          }
        : null,
    }));

    res.json({ candidates });
  } catch (err) {
    console.error("GET /admin/candidates error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/candidates/decision", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === "string" && isUuid(id)) : [];
    const decision = req.body?.decision;
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 500) : null;

    if (ids.length === 0 || (decision !== "approve" && decision !== "reject")) {
      res.status(400).json({ error: "invalid_input", message: "Provide ids array and decision ('approve' or 'reject')." });
      return;
    }

    const nextStatus = decision === "approve" ? "approved" : "rejected";
    const upd = await query(
      `UPDATE access_requests
       SET status = $1,
           rejection_reason = CASE WHEN $1 = 'rejected' THEN $2 ELSE NULL END,
           decided_by = $3,
           decided_at = now(),
           updated_at = now()
       WHERE id = ANY($4::uuid[]) AND status IN ('pending', 'approved', 'rejected')
       RETURNING id, exam_id, name, email, phone, extra, status, rejection_reason, created_at`,
      [nextStatus, reason, req.admin!.id, ids]
    );

    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: decision === "approve" ? "candidates.approved" : "candidates.rejected",
      targetType: "candidate",
      metadata: { ids: upd.rows.map((r) => r.id), count: upd.rowCount, reason },
    });

    res.json({
      updated: upd.rowCount ?? 0,
      candidates: upd.rows.map((r) => ({
        id: r.id,
        examId: r.exam_id,
        examTitle: "",
        name: r.name,
        email: r.email,
        phone: r.phone,
        extra: r.extra && typeof r.extra === "object" ? r.extra : {},
        accessCode: null,
        status: r.status,
        rejectionReason: r.rejection_reason,
        allowlisted: false,
        createdAt: new Date(r.created_at).toISOString(),
        attempt: null,
      })),
    });
  } catch (err) {
    console.error("POST /admin/candidates/decision error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Allowlist ----------

adminRouter.get("/admin/allowlist", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    const q = typeof req.query.q === "string" && req.query.q.trim() ? req.query.q.trim() : null;
    const rows = q
      ? await query(
          `SELECT id, email, note, created_at FROM allowlist_entries WHERE email ILIKE $1 ORDER BY created_at DESC LIMIT 1000`,
          [`%${q}%`]
        )
      : await query(`SELECT id, email, note, created_at FROM allowlist_entries ORDER BY created_at DESC LIMIT 1000`);

    res.json({
      entries: rows.rows.map((r) => ({
        id: r.id,
        email: r.email,
        note: r.note,
        createdAt: new Date(r.created_at).toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /admin/allowlist error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/allowlist", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    const rawTokens: string[] = [];
    let note: string | null = null;

    if (typeof req.body === "string") {
      for (const row of parseCsv(req.body)) {
        for (const cell of row) {
          const trimmed = cell.trim();
          if (trimmed && trimmed.toLowerCase() !== "email" && trimmed.toLowerCase() !== "emails") {
            rawTokens.push(trimmed);
          }
        }
      }
    } else if (req.body && typeof req.body === "object") {
      note = typeof req.body.note === "string" ? req.body.note.trim().slice(0, 200) : null;
      if (Array.isArray(req.body.emails)) {
        for (const e of req.body.emails) {
          if (typeof e === "string") rawTokens.push(...e.split(/[\s,;]+/));
        }
      }
      if (typeof req.body.csv === "string") {
        for (const row of parseCsv(req.body.csv)) {
          for (const cell of row) {
            const trimmed = cell.trim();
            if (trimmed && trimmed.toLowerCase() !== "email" && trimmed.toLowerCase() !== "emails") {
              rawTokens.push(trimmed);
            }
          }
        }
      }
    }

    const validEmails = new Set<string>();
    const invalid: string[] = [];
    for (const token of rawTokens) {
      const cleaned = token.trim();
      if (!cleaned) continue;
      const email = normalizeEmail(cleaned);
      if (email) validEmails.add(email);
      else invalid.push(cleaned);
    }

    if (validEmails.size === 0 && invalid.length === 0) {
      res.status(400).json({ error: "invalid_input", message: "No emails provided." });
      return;
    }

    let added = 0;
    let duplicates = 0;
    let autoApprovedPending = 0;

    await withTransaction(async (client) => {
      for (const email of validEmails) {
        const ins = await client.query(
          `INSERT INTO allowlist_entries (email, note) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING RETURNING id`,
          [email, note]
        );
        if ((ins.rowCount ?? 0) > 0) added++;
        else duplicates++;
      }

      if (validEmails.size > 0) {
        const autoUpd = await client.query(
          `UPDATE access_requests
           SET status = 'approved', decided_by = $1, decided_at = now(), updated_at = now()
           WHERE email = ANY($2::text[]) AND status = 'pending'`,
          [req.admin!.id, [...validEmails]]
        );
        autoApprovedPending = autoUpd.rowCount ?? 0;
      }
    });

    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "allowlist.updated",
      metadata: { added, duplicates, invalidCount: invalid.length, autoApprovedPending },
    });

    res.json({ added, duplicates, invalid, autoApprovedPending });
  } catch (err) {
    console.error("POST /admin/allowlist error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.delete("/admin/allowlist/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const del = await query(`DELETE FROM allowlist_entries WHERE id = $1 RETURNING email`, [req.params.id]);
    if (del.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "allowlist.removed",
      targetType: "allowlist",
      targetId: req.params.id,
      metadata: { email: del.rows[0].email },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /admin/allowlist/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Exams CRUD ----------

adminRouter.get("/admin/exams", requireAdmin, async (_req: AuthedAdminRequest, res: Response) => {
  try {
    const rows = await query(
      `SELECT e.*,
              COUNT(q.id) FILTER (WHERE q.type <> 'file_upload')::int AS question_count,
              COALESCE(SUM(q.marks) FILTER (WHERE q.type <> 'file_upload'), 0) AS total_marks
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       GROUP BY e.id
       ORDER BY e.published DESC, e.created_at DESC`
    );
    res.json({ exams: rows.rows.map(mapExamRow) });
  } catch (err) {
    console.error("GET /admin/exams error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/exams", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    const durationMinutes = Number(req.body?.durationMinutes ?? 30);
    if (!title || !Number.isFinite(durationMinutes) || durationMinutes < 1 || durationMinutes > 600) {
      res.status(400).json({ error: "invalid_input", message: "Title and valid durationMinutes (1-600) are required." });
      return;
    }

    const ins = await query(
      `INSERT INTO exams (
         title, description, instructions, header_lines, registration_fields,
         require_answer_sheet, answer_sheet_grace_minutes, answer_sheet_max_bytes, answer_sheet_accept,
         duration_minutes, opens_at, closes_at,
         published, show_score, shuffle_questions, require_allowlist, auto_approve
       )
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15, $16, $17)
       RETURNING *`,
      [
        title,
        typeof req.body?.description === "string" ? req.body.description : "",
        typeof req.body?.instructions === "string" ? req.body.instructions : "",
        JSON.stringify(Array.isArray(req.body?.headerLines) ? req.body.headerLines : []),
        JSON.stringify(Array.isArray(req.body?.registrationFields) ? req.body.registrationFields : []),
        Boolean(req.body?.requireAnswerSheet ?? false),
        Number.isFinite(Number(req.body?.answerSheetGraceMinutes)) ? Math.max(0, Number(req.body.answerSheetGraceMinutes)) : 10,
        Number.isFinite(Number(req.body?.answerSheetMaxBytes)) ? Math.max(1024, Number(req.body.answerSheetMaxBytes)) : 10485760,
        JSON.stringify(
          Array.isArray(req.body?.answerSheetAccept) && req.body.answerSheetAccept.length > 0
            ? req.body.answerSheetAccept
            : ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"]
        ),
        Math.round(durationMinutes),
        req.body?.opensAt ? new Date(req.body.opensAt) : null,
        req.body?.closesAt ? new Date(req.body.closesAt) : null,
        Boolean(req.body?.published ?? false),
        Boolean(req.body?.showScore ?? true),
        Boolean(req.body?.shuffleQuestions ?? false),
        Boolean(req.body?.requireAllowlist ?? false),
        Boolean(req.body?.autoApprove ?? false),
      ]
    );

    const exam = mapExamRow({ ...ins.rows[0], question_count: 0, total_marks: 0 });
    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "exam.created",
      targetType: "exam",
      targetId: exam.id,
      metadata: { title: exam.title },
    });
    res.status(201).json({ exam });
  } catch (err) {
    console.error("POST /admin/exams error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.get("/admin/exams/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const rows = await query(
      `SELECT e.*,
              COUNT(q.id) FILTER (WHERE q.type <> 'file_upload')::int AS question_count,
              COALESCE(SUM(q.marks) FILTER (WHERE q.type <> 'file_upload'), 0) AS total_marks
       FROM exams e
       LEFT JOIN questions q ON q.exam_id = e.id
       WHERE e.id = $1
       GROUP BY e.id`,
      [req.params.id]
    );
    if (rows.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json({ exam: mapExamRow(rows.rows[0]) });
  } catch (err) {
    console.error("GET /admin/exams/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.patch("/admin/exams/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const fields: Array<[string, unknown, string?]> = [];
    const b = req.body ?? {};
    if (typeof b.title === "string" && b.title.trim()) fields.push(["title", b.title.trim()]);
    if (typeof b.description === "string") fields.push(["description", b.description]);
    if (typeof b.instructions === "string") fields.push(["instructions", b.instructions]);
    if (Array.isArray(b.headerLines)) fields.push(["header_lines", JSON.stringify(b.headerLines), "::jsonb"]);
    if (Array.isArray(b.registrationFields)) fields.push(["registration_fields", JSON.stringify(b.registrationFields), "::jsonb"]);
    if (typeof b.requireAnswerSheet === "boolean") fields.push(["require_answer_sheet", b.requireAnswerSheet]);
    if (typeof b.answerSheetGraceMinutes === "number" && b.answerSheetGraceMinutes >= 0) {
      fields.push(["answer_sheet_grace_minutes", Math.round(b.answerSheetGraceMinutes)]);
    }
    if (typeof b.answerSheetMaxBytes === "number" && b.answerSheetMaxBytes >= 1024) {
      fields.push(["answer_sheet_max_bytes", Math.round(b.answerSheetMaxBytes)]);
    }
    if (Array.isArray(b.answerSheetAccept)) fields.push(["answer_sheet_accept", JSON.stringify(b.answerSheetAccept), "::jsonb"]);
    if (typeof b.durationMinutes === "number" && b.durationMinutes >= 1) {
      fields.push(["duration_minutes", Math.round(b.durationMinutes)]);
    }
    if (b.opensAt !== undefined) fields.push(["opens_at", b.opensAt ? new Date(b.opensAt) : null]);
    if (b.closesAt !== undefined) fields.push(["closes_at", b.closesAt ? new Date(b.closesAt) : null]);
    if (typeof b.published === "boolean") fields.push(["published", b.published]);
    if (typeof b.showScore === "boolean") fields.push(["show_score", b.showScore]);
    if (typeof b.shuffleQuestions === "boolean") fields.push(["shuffle_questions", b.shuffleQuestions]);
    if (typeof b.requireAllowlist === "boolean") fields.push(["require_allowlist", b.requireAllowlist]);
    if (typeof b.autoApprove === "boolean") fields.push(["auto_approve", b.autoApprove]);

    if (fields.length === 0) {
      res.status(400).json({ error: "invalid_input", message: "No valid fields provided." });
      return;
    }

    const sets = fields.map(([col, , cast], idx) => `${col} = $${idx + 1}${cast ?? ""}`);
    const values = fields.map(([, v]) => v);
    values.push(req.params.id);

    const upd = await query(
      `UPDATE exams SET ${sets.join(", ")}, updated_at = now() WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (upd.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const stats = await query<{ question_count: string; total_marks: string }>(
      `SELECT COUNT(*) FILTER (WHERE type <> 'file_upload')::text AS question_count,
              COALESCE(SUM(marks) FILTER (WHERE type <> 'file_upload'), 0)::text AS total_marks
       FROM questions WHERE exam_id = $1`,
      [req.params.id]
    );

    const exam = mapExamRow({
      ...upd.rows[0],
      question_count: stats.rows[0]?.question_count ?? 0,
      total_marks: stats.rows[0]?.total_marks ?? 0,
    });
    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "exam.updated",
      targetType: "exam",
      targetId: exam.id,
      metadata: { fields: fields.map(([k]) => k) },
    });
    res.json({ exam });
  } catch (err) {
    console.error("PATCH /admin/exams/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.delete("/admin/exams/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const del = await query(`DELETE FROM exams WHERE id = $1 RETURNING title`, [req.params.id]);
    if (del.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "exam.deleted",
      targetType: "exam",
      targetId: req.params.id,
      metadata: { title: del.rows[0].title },
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /admin/exams/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Sections CRUD ----------

adminRouter.get("/admin/exams/:id/sections", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const rows = await query(
      `SELECT id, exam_id, title, description, banner, position FROM exam_sections WHERE exam_id = $1 ORDER BY position ASC, created_at ASC`,
      [req.params.id]
    );
    res.json({
      sections: rows.rows.map((r) => ({
        id: r.id,
        examId: r.exam_id,
        title: r.title,
        description: r.description,
        banner: r.banner ?? null,
        position: r.position,
      })),
    });
  } catch (err) {
    console.error("GET /admin/exams/:id/sections error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/exams/:id/sections", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title) {
      res.status(400).json({ error: "invalid_input", message: "Section title is required." });
      return;
    }
    const posRes = await query<{ max_pos: number }>(
      `SELECT COALESCE(MAX(position), 0)::int AS max_pos FROM exam_sections WHERE exam_id = $1`,
      [req.params.id]
    );
    const position = typeof req.body?.position === "number" ? req.body.position : (posRes.rows[0]?.max_pos ?? 0) + 1;
    const ins = await query(
      `INSERT INTO exam_sections (exam_id, title, description, banner, position)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, exam_id, title, description, banner, position`,
      [
        req.params.id,
        title,
        typeof req.body?.description === "string" ? req.body.description : null,
        typeof req.body?.banner === "string" ? req.body.banner : null,
        position,
      ]
    );
    const r = ins.rows[0];
    res.status(201).json({
      section: { id: r.id, examId: r.exam_id, title: r.title, description: r.description, banner: r.banner ?? null, position: r.position },
    });
  } catch (err) {
    console.error("POST /admin/exams/:id/sections error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.patch("/admin/sections/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const upd = await query(
      `UPDATE exam_sections
       SET title = COALESCE($1, title),
           description = CASE WHEN $2::boolean THEN $3 ELSE description END,
           banner = CASE WHEN $4::boolean THEN $5 ELSE banner END,
           position = COALESCE($6, position)
       WHERE id = $7
       RETURNING id, exam_id, title, description, banner, position`,
      [
        typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim() : null,
        req.body?.description !== undefined,
        typeof req.body?.description === "string" ? req.body.description : null,
        req.body?.banner !== undefined,
        typeof req.body?.banner === "string" ? req.body.banner : null,
        typeof req.body?.position === "number" ? req.body.position : null,
        req.params.id,
      ]
    );
    if (upd.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const r = upd.rows[0];
    res.json({
      section: { id: r.id, examId: r.exam_id, title: r.title, description: r.description, banner: r.banner ?? null, position: r.position },
    });
  } catch (err) {
    console.error("PATCH /admin/sections/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.delete("/admin/sections/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const del = await query(`DELETE FROM exam_sections WHERE id = $1`, [req.params.id]);
    if (del.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /admin/sections/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Questions CRUD ----------

const VALID_TYPES = new Set<QuestionType>([
  "multiple_choice",
  "checkboxes",
  "dropdown",
  "true_false",
  "short_answer",
  "paragraph",
  "written",
  "file_upload",
]);

adminRouter.get("/admin/exams/:id/questions", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const rows = await query(
      `SELECT * FROM questions WHERE exam_id = $1 ORDER BY position ASC, created_at ASC`,
      [req.params.id]
    );
    res.json({ questions: rows.rows.map(mapQuestionRow) });
  } catch (err) {
    console.error("GET /admin/exams/:id/questions error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/exams/:id/questions", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const type = req.body?.type as QuestionType;
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    const marks = Number(req.body?.marks ?? 1);
    if (!VALID_TYPES.has(type) || !prompt || !Number.isFinite(marks) || marks < 0) {
      res.status(400).json({ error: "invalid_input", message: "Valid type, prompt, and non-negative marks required." });
      return;
    }

    const posRes = await query<{ max_pos: number }>(
      `SELECT COALESCE(MAX(position), 0)::int AS max_pos FROM questions WHERE exam_id = $1`,
      [req.params.id]
    );
    const position = typeof req.body?.position === "number" ? req.body.position : (posRes.rows[0]?.max_pos ?? 0) + 1;
    const options = normalizeOptions(type, req.body?.options);
    const sectionId = typeof req.body?.sectionId === "string" && isUuid(req.body.sectionId) ? req.body.sectionId : null;

    const ins = await query(
      `INSERT INTO questions (exam_id, section_id, position, number, type, prompt, help_text, image_url, options, parts, alternatives, correct_answer, marks, required)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14)
       RETURNING *`,
      [
        req.params.id,
        sectionId,
        position,
        typeof req.body?.number === "number" ? req.body.number : null,
        type,
        prompt,
        typeof req.body?.helpText === "string" ? req.body.helpText : null,
        typeof req.body?.imageUrl === "string" ? req.body.imageUrl : null,
        JSON.stringify(options),
        Array.isArray(req.body?.parts) ? JSON.stringify(req.body.parts) : null,
        Array.isArray(req.body?.alternatives) ? JSON.stringify(req.body.alternatives) : null,
        JSON.stringify(req.body?.correctAnswer ?? null),
        marks,
        Boolean(req.body?.required ?? true),
      ]
    );

    res.status(201).json({ question: mapQuestionRow(ins.rows[0]) });
  } catch (err) {
    console.error("POST /admin/exams/:id/questions error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.patch("/admin/questions/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const existingRes = await query(`SELECT * FROM questions WHERE id = $1`, [req.params.id]);
    if (existingRes.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const existing = existingRes.rows[0];
    const b = req.body ?? {};
    const nextType = VALID_TYPES.has(b.type) ? (b.type as QuestionType) : (existing.type as QuestionType);
    const nextOptions = b.options !== undefined ? normalizeOptions(nextType, b.options) : existing.options;

    const upd = await query(
      `UPDATE questions
       SET section_id = $1,
           position = $2,
           number = $3,
           type = $4,
           prompt = $5,
           help_text = $6,
           image_url = $7,
           options = $8::jsonb,
           parts = $9::jsonb,
           alternatives = $10::jsonb,
           correct_answer = $11::jsonb,
           marks = $12,
           required = $13,
           updated_at = now()
       WHERE id = $14
       RETURNING *`,
      [
        b.sectionId !== undefined ? (isUuid(String(b.sectionId)) ? b.sectionId : null) : existing.section_id,
        typeof b.position === "number" ? b.position : existing.position,
        b.number !== undefined ? (typeof b.number === "number" ? b.number : null) : existing.number,
        nextType,
        typeof b.prompt === "string" && b.prompt.trim() ? b.prompt.trim() : existing.prompt,
        b.helpText !== undefined ? (b.helpText ? String(b.helpText) : null) : existing.help_text,
        b.imageUrl !== undefined ? (b.imageUrl ? String(b.imageUrl) : null) : existing.image_url,
        JSON.stringify(nextOptions),
        b.parts !== undefined ? (Array.isArray(b.parts) ? JSON.stringify(b.parts) : null) : existing.parts ? JSON.stringify(existing.parts) : null,
        b.alternatives !== undefined ? (Array.isArray(b.alternatives) ? JSON.stringify(b.alternatives) : null) : existing.alternatives ? JSON.stringify(existing.alternatives) : null,
        JSON.stringify(b.correctAnswer !== undefined ? b.correctAnswer : existing.correct_answer),
        typeof b.marks === "number" && b.marks >= 0 ? b.marks : existing.marks,
        typeof b.required === "boolean" ? b.required : existing.required,
        req.params.id,
      ]
    );
    res.json({ question: mapQuestionRow(upd.rows[0]) });
  } catch (err) {
    console.error("PATCH /admin/questions/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.delete("/admin/questions/:id", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const del = await query(`DELETE FROM questions WHERE id = $1`, [req.params.id]);
    if (del.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /admin/questions/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/exams/:id/questions/reorder", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id: unknown) => typeof id === "string" && isUuid(id)) : [];
    if (ids.length === 0) {
      res.status(400).json({ error: "invalid_input", message: "Provide ordered ids array." });
      return;
    }
    await withTransaction(async (client) => {
      for (let i = 0; i < ids.length; i++) {
        await client.query(`UPDATE questions SET position = $1, updated_at = now() WHERE id = $2 AND exam_id = $3`, [
          i + 1,
          ids[i],
          req.params.id,
        ]);
      }
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /admin/exams/:id/questions/reorder error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/questions/:id/duplicate", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const origRes = await query(`SELECT * FROM questions WHERE id = $1`, [req.params.id]);
    if (origRes.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const q = origRes.rows[0];
    const posRes = await query<{ max_pos: number }>(
      `SELECT COALESCE(MAX(position), 0)::int AS max_pos FROM questions WHERE exam_id = $1`,
      [q.exam_id]
    );
    const ins = await query(
      `INSERT INTO questions (exam_id, section_id, position, number, type, prompt, help_text, image_url, options, parts, alternatives, correct_answer, marks, required)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14)
       RETURNING *`,
      [
        q.exam_id,
        q.section_id,
        (posRes.rows[0]?.max_pos ?? 0) + 1,
        q.number,
        q.type,
        `${q.prompt} (Copy)`,
        q.help_text,
        q.image_url,
        JSON.stringify(q.options),
        q.parts ? JSON.stringify(q.parts) : null,
        q.alternatives ? JSON.stringify(q.alternatives) : null,
        JSON.stringify(q.correct_answer),
        q.marks,
        q.required,
      ]
    );
    res.status(201).json({ question: mapQuestionRow(ins.rows[0]) });
  } catch (err) {
    console.error("POST /admin/questions/:id/duplicate error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.post("/admin/exams/:id/questions/import", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const csvText = typeof req.body === "string" ? req.body : typeof req.body?.csv === "string" ? req.body.csv : "";
    if (!csvText.trim()) {
      res.status(400).json({ error: "invalid_input", message: "CSV body is required." });
      return;
    }

    const rows = parseCsv(csvText);
    if (rows.length < 2) {
      res.status(400).json({ error: "invalid_input", message: "CSV must include header row and at least one question." });
      return;
    }

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const idx = (name: string) => headers.indexOf(name);
    const iSection = idx("section");
    const iType = idx("type");
    const iPrompt = idx("prompt");
    const iHelp = idx("helptext");
    const iOptions = idx("options");
    const iCorrect = idx("correctanswer");
    const iMarks = idx("marks");
    const iRequired = idx("required");

    if (iType < 0 || iPrompt < 0) {
      res.status(400).json({ error: "invalid_input", message: "CSV header must include 'type' and 'prompt' columns." });
      return;
    }

    const errors: Array<{ row: number; message: string }> = [];
    const imported: AdminQuestion[] = [];

    await withTransaction(async (client) => {
      const secRows = await client.query<{ id: string; title: string }>(
        `SELECT id, title FROM exam_sections WHERE exam_id = $1`,
        [req.params.id]
      );
      const sectionByTitle = new Map(secRows.rows.map((s) => [s.title.toLowerCase(), s.id]));

      const posRes = await client.query<{ max_pos: number }>(
        `SELECT COALESCE(MAX(position), 0)::int AS max_pos FROM questions WHERE exam_id = $1`,
        [req.params.id]
      );
      let nextPos = (posRes.rows[0]?.max_pos ?? 0) + 1;

      for (let r = 1; r < rows.length; r++) {
        const line = rows[r];
        const type = (line[iType] ?? "").trim().toLowerCase() as QuestionType;
        const prompt = (line[iPrompt] ?? "").trim();
        if (!VALID_TYPES.has(type)) {
          errors.push({ row: r + 1, message: `Unsupported question type: ${type}` });
          continue;
        }
        if (!prompt) {
          errors.push({ row: r + 1, message: "Prompt is empty." });
          continue;
        }

        const sectionName = iSection >= 0 ? (line[iSection] ?? "").trim() : "";
        let sectionId: string | null = null;
        if (sectionName) {
          const existingSec = sectionByTitle.get(sectionName.toLowerCase());
          if (existingSec) {
            sectionId = existingSec;
          } else {
            const newSec = await client.query<{ id: string }>(
              `INSERT INTO exam_sections (exam_id, title, position) VALUES ($1, $2, $3) RETURNING id`,
              [req.params.id, sectionName, sectionByTitle.size + 1]
            );
            sectionId = newSec.rows[0].id;
            sectionByTitle.set(sectionName.toLowerCase(), sectionId);
          }
        }

        const rawOpts = iOptions >= 0 ? (line[iOptions] ?? "").split("|").map((s) => s.trim()).filter(Boolean) : [];
        const options = normalizeOptions(
          type,
          rawOpts.map((label, idxOpt) => ({ id: `opt_${idxOpt + 1}`, label }))
        );

        const rawCorrect = iCorrect >= 0 ? (line[iCorrect] ?? "").trim() : "";
        let correctAnswer: string | string[] | null = null;
        if (type === "checkboxes") {
          const labels = rawCorrect.split("|").map((s) => s.trim().toLowerCase()).filter(Boolean);
          correctAnswer = options.filter((o) => labels.includes(o.label.toLowerCase()) || labels.includes(o.id.toLowerCase())).map((o) => o.id);
        } else if (type === "true_false") {
          correctAnswer = rawCorrect.toLowerCase() === "true" ? "true" : rawCorrect.toLowerCase() === "false" ? "false" : null;
        } else if (type === "multiple_choice" || type === "dropdown") {
          const match = options.find((o) => o.label.toLowerCase() === rawCorrect.toLowerCase() || o.id.toLowerCase() === rawCorrect.toLowerCase());
          correctAnswer = match ? match.id : null;
        } else {
          correctAnswer = rawCorrect || null;
        }

        const marks = iMarks >= 0 && line[iMarks] ? Number(line[iMarks]) : 1;
        const required = iRequired >= 0 && line[iRequired] ? line[iRequired].trim().toLowerCase() !== "false" : true;
        const helpText = iHelp >= 0 && line[iHelp] ? line[iHelp].trim() : null;

        const ins = await client.query(
          `INSERT INTO questions (exam_id, section_id, position, type, prompt, help_text, options, correct_answer, marks, required)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)
           RETURNING *`,
          [
            req.params.id,
            sectionId,
            nextPos++,
            type,
            prompt,
            helpText,
            JSON.stringify(options),
            JSON.stringify(correctAnswer),
            Number.isFinite(marks) && marks >= 0 ? marks : 1,
            required,
          ]
        );
        imported.push(mapQuestionRow(ins.rows[0]));
      }
    });

    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "questions.imported",
      targetType: "exam",
      targetId: req.params.id,
      metadata: { imported: imported.length, errorCount: errors.length },
    });

    res.json({ imported: imported.length, errors, questions: imported });
  } catch (err) {
    console.error("POST /admin/exams/:id/questions/import error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Image Uploads (bytea in Postgres, max 300KB) ----------

function parseMultipartSingleFile(body: Buffer, contentTypeHeader: string): { filename: string; contentType: string; data: Buffer } | null {
  const match = contentTypeHeader.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) return null;
  const boundary = match[1] || match[2];
  const delim = Buffer.from(`--${boundary}`);
  let start = body.indexOf(delim);
  while (start !== -1) {
    const partStart = start + delim.length;
    if (body.slice(partStart, partStart + 2).toString() === "--") break;
    const nextStart = body.indexOf(delim, partStart);
    if (nextStart === -1) break;
    const headerEnd = body.indexOf(Buffer.from("\r\n\r\n"), partStart);
    if (headerEnd !== -1 && headerEnd < nextStart) {
      const headersStr = body.slice(partStart, headerEnd).toString("utf8");
      const fnMatch = headersStr.match(/filename="([^"]+)"/i);
      if (fnMatch) {
        const ctMatch = headersStr.match(/content-type:\s*([^\r\n;]+)/i);
        const fileData = body.slice(headerEnd + 4, nextStart - 2);
        return {
          filename: fnMatch[1],
          contentType: (ctMatch?.[1] || "application/octet-stream").trim().toLowerCase(),
          data: fileData,
        };
      }
    }
    start = nextStart;
  }
  return null;
}

adminRouter.post("/admin/uploads", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    const ct = (req.headers["content-type"] || "").toLowerCase();
    let filename = "upload.png";
    let contentType = "";
    let data: Buffer | null = null;

    if (ct.includes("application/json")) {
      filename = typeof req.body?.filename === "string" ? req.body.filename.slice(0, 120) : "upload.png";
      contentType = typeof req.body?.contentType === "string" ? req.body.contentType.toLowerCase().trim() : "";
      const b64 = typeof req.body?.dataBase64 === "string" ? req.body.dataBase64.replace(/^data:[^;]+;base64,/, "") : "";
      if (b64) data = Buffer.from(b64, "base64");
    } else if (ct.includes("multipart/form-data") && Buffer.isBuffer(req.body)) {
      const parsed = parseMultipartSingleFile(req.body, req.headers["content-type"] || "");
      if (parsed) {
        filename = parsed.filename.slice(0, 120);
        contentType = parsed.contentType;
        data = parsed.data;
      }
    } else if (ct.startsWith("image/") && Buffer.isBuffer(req.body)) {
      contentType = ct.split(";")[0].trim();
      data = req.body;
    }

    if (!data || data.length === 0 || !ALLOWED_IMAGE_TYPES.has(contentType)) {
      res.status(400).json({
        error: "invalid_input",
        message: "Provide a valid PNG, JPEG, WebP, GIF, or SVG image (multipart, JSON dataBase64, or raw image/*).",
      });
      return;
    }
    if (data.length > MAX_UPLOAD_BYTES) {
      res.status(413).json({
        error: "payload_too_large",
        message: `Image exceeds maximum size of ${Math.round(MAX_UPLOAD_BYTES / 1024)} KB.`,
      });
      return;
    }

    const ins = await query<{ id: string }>(
      `INSERT INTO images (filename, content_type, size_bytes, data)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [filename, contentType, data.length, data]
    );
    const id = ins.rows[0].id;
    res.status(201).json({
      id,
      url: `/api/images/${id}`,
      contentType,
      sizeBytes: data.length,
    });
  } catch (err) {
    console.error("POST /admin/uploads error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Submissions, Answer Sheet Proxy, Manual Marking & CSV Export ----------

adminRouter.get("/admin/submissions", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    await finalizeOverdueAttempts();
    const examId = typeof req.query.examId === "string" && isUuid(req.query.examId) ? req.query.examId : null;
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const q = typeof req.query.q === "string" && req.query.q.trim() ? req.query.q.trim() : null;
    const minScore = req.query.minScore !== undefined && req.query.minScore !== "" ? Number(req.query.minScore) : null;
    const maxScore = req.query.maxScore !== undefined && req.query.maxScore !== "" ? Number(req.query.maxScore) : null;

    const where: string[] = [];
    const params: unknown[] = [];

    if (examId) {
      params.push(examId);
      where.push(`a.exam_id = $${params.length}`);
    }
    if (status === "submitted") where.push("a.submitted_at IS NOT NULL");
    else if (status === "in_progress") where.push("a.submitted_at IS NULL");
    else if (status === "needs_marking") where.push("a.needs_manual_marking = true");

    if (q) {
      params.push(`%${q}%`);
      where.push(`(ar.name ILIKE $${params.length} OR ar.email ILIKE $${params.length} OR ar.extra::text ILIKE $${params.length})`);
    }
    if (minScore !== null && Number.isFinite(minScore)) {
      params.push(minScore);
      where.push(`a.score >= $${params.length}`);
    }
    if (maxScore !== null && Number.isFinite(maxScore)) {
      params.push(maxScore);
      where.push(`a.score <= $${params.length}`);
    }

    const rows = await query(
      `SELECT a.id AS attempt_id, a.exam_id, e.title AS exam_title,
              ar.id AS candidate_id, ar.name, ar.email, ar.phone, ar.extra,
              a.started_at, a.submitted_at, a.auto_submitted, a.answer_sheet_missing,
              (aas.id IS NOT NULL) AS has_answer_sheet,
              a.score, a.total_marks, a.tab_switches, a.needs_manual_marking
       FROM attempts a
       JOIN access_requests ar ON ar.id = a.candidate_id
       JOIN exams e ON e.id = a.exam_id
       LEFT JOIN attempt_answer_sheets aas ON aas.attempt_id = a.id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY COALESCE(a.submitted_at, a.started_at) DESC
       LIMIT 500`,
      params
    );

    res.json({
      submissions: rows.rows.map((r) => ({
        attemptId: r.attempt_id,
        examId: r.exam_id,
        examTitle: r.exam_title,
        candidate: {
          id: r.candidate_id,
          name: r.name,
          email: r.email,
          phone: r.phone,
          extra: r.extra && typeof r.extra === "object" ? r.extra : {},
        },
        startedAt: new Date(r.started_at).toISOString(),
        submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
        autoSubmitted: Boolean(r.auto_submitted),
        answerSheetMissing: Boolean(r.answer_sheet_missing),
        hasAnswerSheet: Boolean(r.has_answer_sheet),
        score: Number(r.score),
        totalMarks: Number(r.total_marks),
        tabSwitches: Number(r.tab_switches),
        needsManualMarking: Boolean(r.needs_manual_marking),
      })),
    });
  } catch (err) {
    console.error("GET /admin/submissions error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.get("/admin/submissions/export.csv", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    await finalizeOverdueAttempts();
    const examId = typeof req.query.examId === "string" && isUuid(req.query.examId) ? req.query.examId : null;
    const rows = examId
      ? await query(
          `SELECT a.id AS attempt_id, a.exam_id, e.title AS exam_title, ar.name, ar.email, ar.phone, ar.extra,
                  a.started_at, a.submitted_at, a.auto_submitted, a.answer_sheet_missing, a.score, a.total_marks,
                  a.tab_switches, a.needs_manual_marking
           FROM attempts a
           JOIN access_requests ar ON ar.id = a.candidate_id
           JOIN exams e ON e.id = a.exam_id
           WHERE a.exam_id = $1
           ORDER BY COALESCE(a.submitted_at, a.started_at) DESC`,
          [examId]
        )
      : await query(
          `SELECT a.id AS attempt_id, a.exam_id, e.title AS exam_title, ar.name, ar.email, ar.phone, ar.extra,
                  a.started_at, a.submitted_at, a.auto_submitted, a.answer_sheet_missing, a.score, a.total_marks,
                  a.tab_switches, a.needs_manual_marking
           FROM attempts a
           JOIN access_requests ar ON ar.id = a.candidate_id
           JOIN exams e ON e.id = a.exam_id
           ORDER BY COALESCE(a.submitted_at, a.started_at) DESC`
        );

    // Compute per-section subtotals for every exported attempt
    const sectionTitlesSet = new Set<string>();
    const attemptSections = new Map<string, Map<string, number>>();
    for (const r of rows.rows) {
      const totals = await computeSectionTotals(r.attempt_id, r.exam_id);
      const m = new Map<string, number>();
      for (const t of totals) {
        sectionTitlesSet.add(t.title);
        m.set(t.title, t.score);
      }
      attemptSections.set(r.attempt_id, m);
    }
    const sectionTitles = [...sectionTitlesSet];

    const header = [
      "attempt_id",
      "exam_title",
      "candidate_name",
      "roll_number",
      "email",
      "phone",
      "started_at",
      "submitted_at",
      "auto_submitted",
      "answer_sheet_missing",
      ...sectionTitles.map((t) => `${t} Score`),
      "score",
      "total_marks",
      "tab_switches",
      "needs_manual_marking",
    ];
    const lines = [header.map(csvEscape).join(",")];
    for (const r of rows.rows) {
      const extra = r.extra && typeof r.extra === "object" ? (r.extra as Record<string, string>) : {};
      const secMap = attemptSections.get(r.attempt_id);
      lines.push(
        [
          r.attempt_id,
          r.exam_title,
          r.name,
          extra.rollNumber ?? "",
          r.email,
          r.phone,
          new Date(r.started_at).toISOString(),
          r.submitted_at ? new Date(r.submitted_at).toISOString() : "",
          r.auto_submitted ? "true" : "false",
          r.answer_sheet_missing ? "true" : "false",
          ...sectionTitles.map((t) => (secMap?.has(t) ? secMap.get(t) : "")),
          Number(r.score),
          Number(r.total_marks),
          Number(r.tab_switches),
          r.needs_manual_marking ? "true" : "false",
        ]
          .map(csvEscape)
          .join(",")
      );
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="exam-submissions.csv"');
    res.send(lines.join("\n") + "\n");
  } catch (err) {
    console.error("GET /admin/submissions/export.csv error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.get("/admin/submissions/:attemptId/answer-sheet", async (req: AuthedAdminRequest, res: Response) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  timer.unref();
  res.on("close", () => {
    clearTimeout(timer);
    if (!res.writableFinished) controller.abort();
  });
  try {

    const started = performance.now();
    const rawToken = extractToken(req, ADMIN_COOKIE);
    if (!rawToken || !verifySessionTokenFormat(rawToken)) {
      res.status(401).json({ error: "unauthorized", message: "Admin authentication required." });
      return;
    }
    // Authenticate and look up the sheet in a single database round trip.
    const attemptId = isUuid(req.params.attemptId) ? req.params.attemptId : null;
    const sheetRes = await query<{ blob_key: string | null; blob_url: string | null; filename: string; content_type: string; size_bytes: string | number }>(
      "SELECT sh.blob_key, sh.blob_url, sh.filename, sh.content_type, sh.size_bytes " +
      "FROM admin_sessions s JOIN admins a ON a.id = s.admin_id " +
      "LEFT JOIN attempt_answer_sheets sh ON sh.attempt_id = $2::uuid " +
      "WHERE s.token_hash = $1 AND s.expires_at > now() LIMIT 1",
      [sha256(rawToken), attemptId]
    );
    if (sheetRes.rowCount === 0) {
      res.status(401).json({ error: "unauthorized", message: "Admin authentication required." });
      return;
    }
    if (!attemptId) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    if (!blobToken) {
      res.status(500).json({ error: "internal_error", message: "Blob storage not configured." });
      return;
    }
    if (!sheetRes.rows[0].blob_key) {
      res.status(404).json({ error: "not_found", message: "No answer sheet uploaded for this submission." });
      return;
    }
    const dbDone = performance.now();

    const sheet = sheetRes.rows[0];
    const blobResult = await get(sheet.blob_url || sheet.blob_key || "", {
      access: "private",
      token: blobToken,
      abortSignal: controller.signal,
      headers: { "accept-encoding": "identity" },
    });
    if (!blobResult || blobResult.statusCode !== 200 || !blobResult.stream) {
      res.status(404).json({ error: "not_found", message: "Answer sheet file missing from storage." });
      return;
    }

    const download = req.query.download === "1" || req.query.download === "true";
    const safeName = sheet.filename.replace(/["\r\n]/g, "_");
    res.setHeader("Content-Type", sheet.content_type);
    res.setHeader("Content-Disposition", `${download ? "attachment" : "inline"}; filename="${safeName}"`);
    res.setHeader("Cache-Control", "private, no-store, no-transform");
    res.setHeader("Server-Timing", "db;dur=" + (dbDone - started).toFixed(1) + ", blob;dur=" + (performance.now() - dbDone).toFixed(1));
    const size = Number(sheet.size_bytes);
    if (Number.isSafeInteger(size) && size > 0) res.setHeader("Content-Length", String(size));
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Allow same-origin framing on this admin proxy route so the review panel can embed PDF/image sheets
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'self'");

    res.flushHeaders();
    const nodeStream = Readable.fromWeb(blobResult.stream as unknown as import("node:stream/web").ReadableStream);
    await pipeline(nodeStream, res);
  } catch (err) {
    if (res.destroyed && controller.signal.aborted) return;
    console.error("GET /admin/submissions/:attemptId/answer-sheet error", err);
    if (!res.headersSent) res.status(500).json({ error: "internal_error" });
    else res.destroy();
  }
});

adminRouter.get("/admin/submissions/:attemptId", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.attemptId)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    await finalizeOverdueAttempts();
    const attRes = await query(
      `SELECT a.id AS attempt_id, a.exam_id, e.title AS exam_title,
              ar.id AS candidate_id, ar.name, ar.email, ar.phone, ar.extra,
              a.started_at, a.submitted_at, a.auto_submitted, a.answer_sheet_missing,
              a.score, a.total_marks, a.tab_switches, a.needs_manual_marking
       FROM attempts a
       JOIN access_requests ar ON ar.id = a.candidate_id
       JOIN exams e ON e.id = a.exam_id
       WHERE a.id = $1`,
      [req.params.attemptId]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const r = attRes.rows[0];

    const [ansRes, evRes, sheetRes, sectionTotals] = await Promise.all([
      query(
        `SELECT q.id AS question_id, q.section_id, q.position, q.number, q.type, q.prompt, q.image_url,
                q.options, q.parts, q.alternatives, q.marks AS marks_possible, q.correct_answer,
                aa.value AS candidate_value, COALESCE(aa.flagged, false) AS flagged,
                aa.auto_marks, aa.manual_marks, aa.grader_comment
         FROM questions q
         LEFT JOIN attempt_answers aa ON aa.question_id = q.id AND aa.attempt_id = $1
         WHERE q.exam_id = $2 AND q.type <> 'file_upload'
         ORDER BY q.position ASC, q.created_at ASC`,
        [r.attempt_id, r.exam_id]
      ),
      query<{ type: AttemptEventType; at: Date }>(
        `SELECT type, at FROM attempt_events WHERE attempt_id = $1 ORDER BY at ASC`,
        [r.attempt_id]
      ),
      query<{ id: string; filename: string; content_type: string; size_bytes: number; uploaded_at: Date }>(
        `SELECT id, filename, content_type, size_bytes, uploaded_at FROM attempt_answer_sheets WHERE attempt_id = $1 LIMIT 1`,
        [r.attempt_id]
      ),
      computeSectionTotals(r.attempt_id, r.exam_id),
    ]);

    const sheet = sheetRes.rows[0];
    res.json({
      attemptId: r.attempt_id,
      examId: r.exam_id,
      examTitle: r.exam_title,
      candidate: {
        id: r.candidate_id,
        name: r.name,
        email: r.email,
        phone: r.phone,
        extra: r.extra && typeof r.extra === "object" ? r.extra : {},
      },
      startedAt: new Date(r.started_at).toISOString(),
      submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
      autoSubmitted: Boolean(r.auto_submitted),
      answerSheetMissing: Boolean(r.answer_sheet_missing),
      hasAnswerSheet: Boolean(sheet),
      answerSheet: sheet
        ? {
            id: sheet.id,
            filename: sheet.filename,
            contentType: sheet.content_type,
            sizeBytes: Number(sheet.size_bytes),
            uploadedAt: new Date(sheet.uploaded_at).toISOString(),
            viewUrl: `/api/admin/submissions/${r.attempt_id}/answer-sheet`,
            downloadUrl: `/api/admin/submissions/${r.attempt_id}/answer-sheet?download=1`,
          }
        : null,
      sectionTotals,
      score: Number(r.score),
      totalMarks: Number(r.total_marks),
      tabSwitches: Number(r.tab_switches),
      needsManualMarking: Boolean(r.needs_manual_marking),
      answers: ansRes.rows.map((a) => {
        const manualType = isManualMarkedType(a.type as QuestionType);
        const autoMarks = a.auto_marks !== null && a.auto_marks !== undefined ? Number(a.auto_marks) : null;
        const manualMarks = a.manual_marks !== null && a.manual_marks !== undefined ? Number(a.manual_marks) : null;
        const finalMarks = manualMarks !== null ? manualMarks : autoMarks !== null ? autoMarks : 0;
        const opts = Array.isArray(a.options) ? (a.options as QuestionOption[]) : [];
        const parts = Array.isArray(a.parts) ? (a.parts as QuestionPart[]) : [];
        const alts = Array.isArray(a.alternatives) ? (a.alternatives as QuestionAlternative[]) : [];
        const maxM = Number(a.marks_possible);
        return {
          questionId: a.question_id,
          sectionId: a.section_id,
          position: Number(a.position),
          number: a.number !== null && a.number !== undefined ? Number(a.number) : null,
          type: a.type as QuestionType,
          prompt: a.prompt,
          imageUrl: a.image_url,
          options: opts.length > 0 ? opts : undefined,
          parts: parts.length > 0 ? parts : undefined,
          alternatives: alts.length > 0 ? alts : undefined,
          marksPossible: maxM,
          maxMarks: maxM,
          correctAnswer: a.correct_answer ?? null,
          candidateValue: (a.candidate_value as AnswerValue) ?? null,
          flagged: Boolean(a.flagged),
          autoMarks,
          manualMarks,
          finalMarks,
          needsManualMarking: manualType && manualMarks === null,
          graderComment: a.grader_comment ?? null,
        };
      }),
      events: evRes.rows.map((e) => ({ type: e.type, at: new Date(e.at).toISOString() })),
    });
  } catch (err) {
    console.error("GET /admin/submissions/:attemptId error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

adminRouter.patch("/admin/submissions/:attemptId/marks", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    if (!isUuid(req.params.attemptId)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const questionId = typeof req.body?.questionId === "string" ? req.body.questionId : "";
    const marks = Number(req.body?.marks);
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim().slice(0, 500) : null;

    if (!isUuid(questionId) || !Number.isFinite(marks) || marks < 0) {
      res.status(400).json({ error: "invalid_input", message: "Valid questionId and non-negative marks required." });
      return;
    }

    const result = await withTransaction(async (client) => {
      const attRes = await client.query<{ id: string; exam_id: string }>(
        `SELECT id, exam_id FROM attempts WHERE id = $1 FOR UPDATE`,
        [req.params.attemptId]
      );
      if (attRes.rowCount === 0) return null;
      const att = attRes.rows[0];

      const qRes = await client.query<{ marks: string; type: QuestionType }>(
        `SELECT marks, type FROM questions WHERE id = $1 AND exam_id = $2`,
        [questionId, att.exam_id]
      );
      if (qRes.rowCount === 0) return "question_not_found" as const;
      const maxMarks = Number(qRes.rows[0].marks);
      const clampedMarks = Math.round(Math.min(marks, maxMarks) * 100) / 100;

      await client.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, value, manual_marks, grader_comment, saved_at)
         VALUES ($1, $2, 'null'::jsonb, $3, $4, now())
         ON CONFLICT (attempt_id, question_id)
         DO UPDATE SET manual_marks = $3, grader_comment = $4`,
        [att.id, questionId, clampedMarks, comment]
      );

      const allQ = await client.query<{
        id: string;
        type: QuestionType;
        marks: string;
        auto_marks: string | null;
        manual_marks: string | null;
      }>(
        `SELECT q.id, q.type, q.marks, aa.auto_marks, aa.manual_marks
         FROM questions q
         LEFT JOIN attempt_answers aa ON aa.question_id = q.id AND aa.attempt_id = $1
         WHERE q.exam_id = $2 AND q.type <> 'file_upload'`,
        [att.id, att.exam_id]
      );

      let score = 0;
      let totalMarks = 0;
      let needsManualMarking = false;
      for (const row of allQ.rows) {
        const qMax = Number(row.marks);
        totalMarks += qMax;
        if (row.manual_marks !== null && row.manual_marks !== undefined) {
          score += Math.min(Number(row.manual_marks), qMax);
        } else if (row.auto_marks !== null && row.auto_marks !== undefined) {
          score += Math.min(Number(row.auto_marks), qMax);
        } else if (isManualMarkedType(row.type)) {
          needsManualMarking = true;
        }
      }

      score = Math.min(Math.round(score * 100) / 100, Math.round(totalMarks * 100) / 100);
      totalMarks = Math.round(totalMarks * 100) / 100;

      await client.query(
        `UPDATE attempts SET score = $1, total_marks = $2, needs_manual_marking = $3 WHERE id = $4`,
        [score, totalMarks, needsManualMarking, att.id]
      );

      const sectionTotals = await computeSectionTotals(att.id, att.exam_id, client);
      return { clampedMarks, score, totalMarks, needsManualMarking, sectionTotals };
    });

    if (result === null || result === "question_not_found") {
      res.status(404).json({ error: "not_found" });
      return;
    }

    await writeAuditLog({
      actorType: "admin",
      actorId: req.admin!.id,
      action: "submission.marked",
      targetType: "attempt",
      targetId: req.params.attemptId,
      metadata: { questionId, marks: result.clampedMarks },
    });

    res.json({
      questionId,
      manualMarks: result.clampedMarks,
      graderComment: comment,
      attemptScore: result.score,
      totalMarks: result.totalMarks,
      needsManualMarking: result.needsManualMarking,
      sectionTotals: result.sectionTotals,
    });
  } catch (err) {
    console.error("PATCH /admin/submissions/:attemptId/marks error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Audit Logs ----------

adminRouter.get("/admin/audit-logs", requireAdmin, async (req: AuthedAdminRequest, res: Response) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
    const rows = await query(
      `SELECT id, actor_type, actor_id, action, target_type, target_id, metadata, created_at
       FROM audit_logs ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    res.json({
      logs: rows.rows.map((l) => ({
        id: l.id,
        actorType: l.actor_type,
        actorId: l.actor_id,
        action: l.action,
        targetType: l.target_type,
        targetId: l.target_id,
        metadata: l.metadata,
        createdAt: new Date(l.created_at).toISOString(),
      })),
    });
  } catch (err) {
    console.error("GET /admin/audit-logs error", err);
    res.status(500).json({ error: "internal_error" });
  }
});
