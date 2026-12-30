import { Router, type Request, type Response } from "express";
import { randomBytes } from "node:crypto";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import { del, get } from "@vercel/blob";
import { query, withTransaction } from "../db.js";
import { authenticateCandidate } from "./candidates.js";
import { finalizeAttempt, finalizeOverdueAttempts, shuffleWithSeed } from "../grading.js";
import { writeAuditLog } from "../security.js";
import type {
  AnswerSheet,
  AnswerValue,
  AttemptEventType,
  PublicQuestion,
  QuestionAlternative,
  QuestionOption,
  QuestionPart,
  QuestionType,
} from "../../types/api-contract.js";

export const attemptsRouter = Router();

const BLOB_API_VERSION = "13";

function normalizeContentType(ct: string): string {
  const lower = ct.split(";")[0].trim().toLowerCase();
  if (lower === "image/jpg") return "image/jpeg";
  return lower;
}

function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || "answer-sheet.pdf";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80);
  return cleaned || "answer-sheet.pdf";
}

async function loadExamQuestionsForAttempt(examId: string, shuffleQuestions: boolean, shuffleSeed: string) {
  const [secRes, qRes] = await Promise.all([
    query<{ id: string; title: string; description: string | null; banner: string | null }>(
      `SELECT id, title, description, banner FROM exam_sections WHERE exam_id = $1 ORDER BY position ASC, created_at ASC`,
      [examId]
    ),
    query<{
      id: string;
      section_id: string | null;
      position: number;
      number: number | null;
      type: QuestionType;
      prompt: string;
      help_text: string | null;
      image_url: string | null;
      options: QuestionOption[];
      parts: QuestionPart[] | null;
      alternatives: QuestionAlternative[] | null;
      marks: string;
      required: boolean;
    }>(
      `SELECT id, section_id, position, number, type, prompt, help_text, image_url, options, parts, alternatives, marks, required
       FROM questions WHERE exam_id = $1 ORDER BY position ASC, created_at ASC`,
      [examId]
    ),
  ]);

  let questions: PublicQuestion[] = qRes.rows.map((r) => {
    let opts = Array.isArray(r.options) ? r.options : [];
    if (shuffleQuestions && (r.type === "multiple_choice" || r.type === "checkboxes" || r.type === "dropdown")) {
      opts = shuffleWithSeed(opts, `${shuffleSeed}:${r.id}`);
    }
    return {
      id: r.id,
      sectionId: r.section_id,
      position: r.position,
      number: r.number ?? null,
      type: r.type,
      prompt: r.prompt,
      helpText: r.help_text,
      imageUrl: r.image_url,
      options: opts.length > 0 ? opts : undefined,
      parts: Array.isArray(r.parts) && r.parts.length > 0 ? r.parts : undefined,
      alternatives: Array.isArray(r.alternatives) && r.alternatives.length > 0 ? r.alternatives : undefined,
      marks: Number(r.marks),
      required: r.required,
    };
  });

  if (shuffleQuestions) {
    questions = shuffleWithSeed(questions, `${shuffleSeed}:questions`).map((q, idx) => ({
      ...q,
      position: idx + 1,
    }));
  }

  return { sections: secRes.rows, questions };
}

async function getAttemptSheet(attemptId: string): Promise<AnswerSheet | null> {
  const res = await query<{
    id: string;
    filename: string;
    content_type: string;
    size_bytes: number;
    uploaded_at: Date;
  }>(
    `SELECT id, filename, content_type, size_bytes, uploaded_at FROM attempt_answer_sheets WHERE attempt_id = $1 LIMIT 1`,
    [attemptId]
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    id: r.id,
    filename: r.filename,
    contentType: r.content_type,
    sizeBytes: Number(r.size_bytes),
    uploadedAt: new Date(r.uploaded_at).toISOString(),
  };
}

attemptsRouter.post("/attempts/start", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized", message: "Candidate session required." });
      return;
    }

    await finalizeOverdueAttempts(candidate.id);

    const freshRes = await query<{ status: string }>(
      `SELECT status FROM access_requests WHERE id = $1`,
      [candidate.id]
    );
    const status = freshRes.rows[0]?.status ?? candidate.status;

    if (status === "submitted") {
      res.status(409).json({ error: "already_submitted", message: "You have already completed this exam." });
      return;
    }
    if (status !== "approved" && status !== "in_progress") {
      res.status(403).json({ error: "not_approved", message: "Your access request has not been approved yet." });
      return;
    }

    const examRes = await query<{
      duration_minutes: number;
      shuffle_questions: boolean;
      require_answer_sheet: boolean;
      answer_sheet_grace_minutes: number;
    }>(
      `SELECT duration_minutes, shuffle_questions, require_answer_sheet, answer_sheet_grace_minutes
       FROM exams WHERE id = $1`,
      [candidate.exam_id]
    );
    if (examRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "Exam not found." });
      return;
    }
    const exam = examRes.rows[0];
    const graceMin = exam.require_answer_sheet ? Math.max(0, Number(exam.answer_sheet_grace_minutes ?? 10)) : 0;

    const attempt = await withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        started_at: Date;
        deadline_at: Date;
        upload_deadline_at: Date | null;
        submitted_at: Date | null;
        shuffle_seed: string;
      }>(
        `SELECT id, started_at, deadline_at, upload_deadline_at, submitted_at, shuffle_seed
         FROM attempts WHERE candidate_id = $1 FOR UPDATE`,
        [candidate.id]
      );

      if ((existing.rowCount ?? 0) > 0) {
        return existing.rows[0];
      }

      const seed = randomBytes(12).toString("hex");
      const totalRes = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(marks) FILTER (WHERE type <> 'file_upload'), 0)::text AS total FROM questions WHERE exam_id = $1`,
        [candidate.exam_id]
      );
      const totalMarks = Number(totalRes.rows[0]?.total ?? 0);

      const ins = await client.query<{
        id: string;
        started_at: Date;
        deadline_at: Date;
        upload_deadline_at: Date | null;
        submitted_at: Date | null;
        shuffle_seed: string;
      }>(
        `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, upload_deadline_at, shuffle_seed, total_marks)
         VALUES (
           $1, $2, now(),
           now() + ($3 * interval '1 minute'),
           now() + (($3 + $4) * interval '1 minute'),
           $5, $6
         )
         RETURNING id, started_at, deadline_at, upload_deadline_at, submitted_at, shuffle_seed`,
        [candidate.exam_id, candidate.id, exam.duration_minutes, graceMin, seed, totalMarks]
      );

      await client.query(
        `UPDATE access_requests SET status = 'in_progress', updated_at = now() WHERE id = $1`,
        [candidate.id]
      );

      return ins.rows[0];
    });

    if (attempt.submitted_at) {
      res.status(409).json({ error: "already_submitted", message: "You have already completed this exam." });
      return;
    }

    await writeAuditLog({
      actorType: "candidate",
      actorId: candidate.id,
      action: "attempt.started",
      targetType: "attempt",
      targetId: attempt.id,
      metadata: { examId: candidate.exam_id },
    });

    const { sections, questions } = await loadExamQuestionsForAttempt(
      candidate.exam_id,
      exam.shuffle_questions,
      attempt.shuffle_seed
    );

    res.json({
      attempt: {
        id: attempt.id,
        startedAt: new Date(attempt.started_at).toISOString(),
        deadlineAt: new Date(attempt.deadline_at).toISOString(),
        uploadDeadlineAt: new Date(attempt.upload_deadline_at ?? attempt.deadline_at).toISOString(),
        serverNow: new Date().toISOString(),
      },
      sections,
      questions,
    });
  } catch (err) {
    console.error("POST /attempts/start error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

attemptsRouter.get("/attempts/current", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized", message: "Candidate session required." });
      return;
    }

    await finalizeOverdueAttempts(candidate.id);

    const attRes = await query<{
      id: string;
      exam_id: string;
      started_at: Date;
      deadline_at: Date;
      upload_deadline_at: Date | null;
      submitted_at: Date | null;
      auto_submitted: boolean;
      answer_sheet_missing: boolean;
      shuffle_seed: string;
      shuffle_questions: boolean;
    }>(
      `SELECT a.id, a.exam_id, a.started_at, a.deadline_at, a.upload_deadline_at, a.submitted_at,
              a.auto_submitted, a.answer_sheet_missing, a.shuffle_seed, e.shuffle_questions
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       WHERE a.candidate_id = $1 LIMIT 1`,
      [candidate.id]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "No active attempt found." });
      return;
    }

    const att = attRes.rows[0];
    const [{ sections, questions }, ansRes, answerSheet] = await Promise.all([
      loadExamQuestionsForAttempt(att.exam_id, att.shuffle_questions, att.shuffle_seed),
      query<{ question_id: string; value: AnswerValue; flagged: boolean }>(
        `SELECT question_id, value, flagged FROM attempt_answers WHERE attempt_id = $1`,
        [att.id]
      ),
      getAttemptSheet(att.id),
    ]);

    const answers: Record<string, AnswerValue> = {};
    const flagged: string[] = [];
    for (const row of ansRes.rows) {
      answers[row.question_id] = row.value;
      if (row.flagged) flagged.push(row.question_id);
    }

    res.json({
      attempt: {
        id: att.id,
        startedAt: new Date(att.started_at).toISOString(),
        deadlineAt: new Date(att.deadline_at).toISOString(),
        uploadDeadlineAt: new Date(att.upload_deadline_at ?? att.deadline_at).toISOString(),
        serverNow: new Date().toISOString(),
        submittedAt: att.submitted_at ? new Date(att.submitted_at).toISOString() : null,
        autoSubmitted: att.auto_submitted,
        answerSheetMissing: att.answer_sheet_missing,
      },
      sections,
      questions,
      answers,
      flagged,
      answerSheet,
    });
  } catch (err) {
    console.error("GET /attempts/current error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

attemptsRouter.put("/attempts/current/answers/:questionId", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }

    const questionId = req.params.questionId;
    if (!/^[0-9a-f-]{36}$/i.test(questionId)) {
      res.status(400).json({ error: "invalid_input", message: "Invalid question ID." });
      return;
    }

    const attRes = await query<{
      id: string;
      exam_id: string;
      deadline_at: Date;
      upload_deadline_at: Date | null;
      submitted_at: Date | null;
    }>(
      `SELECT id, exam_id, deadline_at, upload_deadline_at, submitted_at FROM attempts WHERE candidate_id = $1 LIMIT 1`,
      [candidate.id]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "No active attempt." });
      return;
    }

    const att = attRes.rows[0];
    if (att.submitted_at) {
      res.status(409).json({ error: "attempt_closed", message: "Attempt has already been submitted." });
      return;
    }

    const now = Date.now();
    const uploadDeadlineMs = new Date(att.upload_deadline_at ?? att.deadline_at).getTime();
    const deadlineMs = new Date(att.deadline_at).getTime();

    if (now >= uploadDeadlineMs) {
      await finalizeAttempt(att.id, true);
      res.status(409).json({ error: "attempt_closed", message: "Exam timer and upload grace period expired; attempt was auto-submitted." });
      return;
    }
    if (now >= deadlineMs) {
      res.status(409).json({
        error: "attempt_expired",
        message: "Exam time has ended. Objective answers are locked, but you may still upload your answer sheet and submit.",
      });
      return;
    }

    const qCheck = await query<{ id: string; type: QuestionType }>(
      `SELECT id, type FROM questions WHERE id = $1 AND exam_id = $2 LIMIT 1`,
      [questionId, att.exam_id]
    );
    if (qCheck.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "Question not found in this exam." });
      return;
    }
    if (qCheck.rows[0].type === "written" || qCheck.rows[0].type === "file_upload") {
      res.status(400).json({ error: "invalid_input", message: "This question does not accept direct text/choice answers." });
      return;
    }

    const value = req.body?.value ?? null;
    const flagged = typeof req.body?.flagged === "boolean" ? req.body.flagged : undefined;

    const saveRes = await query<{ saved_at: Date }>(
      `INSERT INTO attempt_answers (attempt_id, question_id, value, flagged, saved_at)
       VALUES ($1, $2, $3::jsonb, COALESCE($4, false), now())
       ON CONFLICT (attempt_id, question_id)
       DO UPDATE SET
         value = $3::jsonb,
         flagged = COALESCE($4, attempt_answers.flagged),
         saved_at = now()
       RETURNING saved_at`,
      [att.id, questionId, JSON.stringify(value), flagged ?? null]
    );

    res.json({ savedAt: new Date(saveRes.rows[0].saved_at).toISOString() });
  } catch (err) {
    console.error("PUT /attempts/current/answers/:questionId error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

// ---------- Answer Sheet Direct Client Upload (Private Vercel Blob) ----------

attemptsRouter.post("/attempts/current/answer-sheet/upload-url", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized", message: "Candidate session required." });
      return;
    }

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    if (!blobToken) {
      res.status(500).json({ error: "internal_error", message: "Blob storage is not configured." });
      return;
    }

    const attRes = await query<{
      id: string;
      submitted_at: Date | null;
      deadline_at: Date;
      upload_deadline_at: Date | null;
      answer_sheet_max_bytes: number;
      answer_sheet_accept: string[];
    }>(
      `SELECT a.id, a.submitted_at, a.deadline_at, a.upload_deadline_at,
              e.answer_sheet_max_bytes, e.answer_sheet_accept
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       WHERE a.candidate_id = $1 LIMIT 1`,
      [candidate.id]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "No active attempt found." });
      return;
    }

    const att = attRes.rows[0];
    if (att.submitted_at) {
      res.status(409).json({ error: "attempt_closed", message: "Attempt has already been submitted." });
      return;
    }

    const uploadDeadlineMs = new Date(att.upload_deadline_at ?? att.deadline_at).getTime();
    if (Date.now() >= uploadDeadlineMs) {
      await finalizeAttempt(att.id, true);
      res.status(409).json({ error: "attempt_closed", message: "Upload grace period has ended; attempt was auto-submitted." });
      return;
    }

    const rawFilename = typeof req.body?.filename === "string" ? req.body.filename : "answer-sheet.pdf";
    const contentType = normalizeContentType(typeof req.body?.contentType === "string" ? req.body.contentType : "");
    const sizeBytes = Number(req.body?.sizeBytes);

    const allowed = Array.isArray(att.answer_sheet_accept)
      ? att.answer_sheet_accept.map(normalizeContentType)
      : ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];
    const maxBytes = Number(att.answer_sheet_max_bytes ?? 10485760);

    if (!contentType || !allowed.includes(contentType)) {
      res.status(400).json({
        error: "invalid_type",
        message: `Unsupported file type (${contentType || "unknown"}). Allowed: ${allowed.join(", ")}.`,
      });
      return;
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
      res.status(400).json({
        error: "too_large",
        message: `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      });
      return;
    }

    const safeName = sanitizeFilename(rawFilename);
    const key = `answer-sheets/${att.id}/${randomBytes(12).toString("hex")}-${safeName}`;
    const validUntilMs = Math.min(Date.now() + 10 * 60 * 1000, uploadDeadlineMs + 60 * 1000);

    const clientToken = await generateClientTokenFromReadWriteToken({
      token: blobToken,
      pathname: key,
      maximumSizeInBytes: maxBytes,
      allowedContentTypes: [contentType],
      addRandomSuffix: false,
      allowOverwrite: true,
      validUntil: validUntilMs,
    });

    const uploadUrl = `https://vercel.com/api/blob/?pathname=${encodeURIComponent(key)}`;

    res.json({
      uploadUrl,
      method: "PUT",
      headers: {
        authorization: `Bearer ${clientToken}`,
        "x-api-version": BLOB_API_VERSION,
        "x-content-type": contentType,
        "x-vercel-blob-access": "private",
        "x-add-random-suffix": "0",
        "x-allow-overwrite": "1",
      },
      key,
      expiresAt: new Date(validUntilMs).toISOString(),
    });
  } catch (err) {
    console.error("POST /attempts/current/answer-sheet/upload-url error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

attemptsRouter.post("/attempts/current/answer-sheet/complete", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized", message: "Candidate session required." });
      return;
    }

    const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
    if (!blobToken) {
      res.status(500).json({ error: "internal_error", message: "Blob storage is not configured." });
      return;
    }

    const key = typeof req.body?.key === "string" ? req.body.key.trim() : "";
    const providedFilename = typeof req.body?.filename === "string" && req.body.filename.trim()
      ? sanitizeFilename(req.body.filename.trim())
      : null;

    const attRes = await query<{
      id: string;
      submitted_at: Date | null;
      deadline_at: Date;
      upload_deadline_at: Date | null;
      answer_sheet_max_bytes: number;
      answer_sheet_accept: string[];
    }>(
      `SELECT a.id, a.submitted_at, a.deadline_at, a.upload_deadline_at,
              e.answer_sheet_max_bytes, e.answer_sheet_accept
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       WHERE a.candidate_id = $1 LIMIT 1`,
      [candidate.id]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "No active attempt found." });
      return;
    }

    const att = attRes.rows[0];
    if (att.submitted_at) {
      res.status(409).json({ error: "attempt_closed", message: "Attempt has already been submitted." });
      return;
    }

    const uploadDeadlineMs = new Date(att.upload_deadline_at ?? att.deadline_at).getTime();
    if (Date.now() >= uploadDeadlineMs) {
      await finalizeAttempt(att.id, true);
      res.status(409).json({ error: "attempt_closed", message: "Upload grace period has ended; attempt was auto-submitted." });
      return;
    }

    if (!key.startsWith(`answer-sheets/${att.id}/`) || key.includes("..")) {
      res.status(400).json({ error: "invalid_input", message: "Invalid upload key for this attempt." });
      return;
    }

    // Verify blob exists in our private store and check real size & content type server-side
    const fetched = await get(key, { access: "private", token: blobToken });
    if (!fetched || fetched.statusCode !== 200 || !fetched.blob) {
      res.status(400).json({ error: "invalid_input", message: "Uploaded file not found in storage." });
      return;
    }
    try {
      await fetched.stream?.cancel();
    } catch {
      // ignore stream cancel error
    }

    const actualSize = Number(fetched.blob.size);
    const actualType = normalizeContentType(fetched.blob.contentType || "");
    const maxBytes = Number(att.answer_sheet_max_bytes ?? 10485760);
    const allowed = Array.isArray(att.answer_sheet_accept)
      ? att.answer_sheet_accept.map(normalizeContentType)
      : ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"];

    if (actualSize <= 0 || actualSize > maxBytes) {
      await del(fetched.blob.url, { token: blobToken }).catch(() => {});
      res.status(400).json({ error: "too_large", message: "Uploaded file exceeds allowed size." });
      return;
    }
    if (!allowed.includes(actualType)) {
      await del(fetched.blob.url, { token: blobToken }).catch(() => {});
      res.status(400).json({ error: "invalid_type", message: "Uploaded file type is not allowed." });
      return;
    }

    const derivedName = providedFilename || key.split("/").pop()?.replace(/^[0-9a-f]{24}-/, "") || "answer-sheet.pdf";

    // Check for existing sheet to delete old blob on replacement
    const prevRes = await query<{ blob_url: string }>(
      `SELECT blob_url FROM attempt_answer_sheets WHERE attempt_id = $1 LIMIT 1`,
      [att.id]
    );
    const oldBlobUrl = prevRes.rows[0]?.blob_url ?? null;

    const upsertRes = await query<{
      id: string;
      filename: string;
      content_type: string;
      size_bytes: number;
      uploaded_at: Date;
    }>(
      `INSERT INTO attempt_answer_sheets (attempt_id, blob_key, blob_url, filename, content_type, size_bytes, uploaded_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (attempt_id)
       DO UPDATE SET
         blob_key = EXCLUDED.blob_key,
         blob_url = EXCLUDED.blob_url,
         filename = EXCLUDED.filename,
         content_type = EXCLUDED.content_type,
         size_bytes = EXCLUDED.size_bytes,
         uploaded_at = now()
       RETURNING id, filename, content_type, size_bytes, uploaded_at`,
      [att.id, key, fetched.blob.url, derivedName, actualType, actualSize]
    );

    if (oldBlobUrl && oldBlobUrl !== fetched.blob.url) {
      await del(oldBlobUrl, { token: blobToken }).catch((e) => console.error("old blob delete error", e));
    }

    const saved = upsertRes.rows[0];
    await writeAuditLog({
      actorType: "candidate",
      actorId: candidate.id,
      action: oldBlobUrl ? "answer_sheet.replaced" : "answer_sheet.uploaded",
      targetType: "attempt",
      targetId: att.id,
      metadata: { filename: saved.filename, contentType: saved.content_type, sizeBytes: saved.size_bytes },
    });

    res.json({
      id: saved.id,
      filename: saved.filename,
      contentType: saved.content_type,
      sizeBytes: Number(saved.size_bytes),
      uploadedAt: new Date(saved.uploaded_at).toISOString(),
    });
  } catch (err) {
    console.error("POST /attempts/current/answer-sheet/complete error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

attemptsRouter.post("/attempts/current/events", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }

    const type = req.body?.type as AttemptEventType;
    if (!["tab_hidden", "tab_visible", "fullscreen_exit"].includes(type)) {
      res.status(400).json({ error: "invalid_input", message: "Invalid event type." });
      return;
    }

    const attRes = await query<{ id: string; submitted_at: Date | null; tab_switches: number }>(
      `SELECT id, submitted_at, tab_switches FROM attempts WHERE candidate_id = $1 LIMIT 1`,
      [candidate.id]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const att = attRes.rows[0];
    if (att.submitted_at) {
      res.json({ ok: true, tabSwitches: att.tab_switches });
      return;
    }

    const atDate = typeof req.body?.at === "string" && !Number.isNaN(Date.parse(req.body.at))
      ? new Date(req.body.at)
      : new Date();

    await query(
      `INSERT INTO attempt_events (attempt_id, type, at) VALUES ($1, $2, $3)`,
      [att.id, type, atDate]
    );

    let tabSwitches = att.tab_switches;
    if (type === "tab_hidden") {
      const upd = await query<{ tab_switches: number }>(
        `UPDATE attempts SET tab_switches = tab_switches + 1 WHERE id = $1 RETURNING tab_switches`,
        [att.id]
      );
      tabSwitches = upd.rows[0]?.tab_switches ?? tabSwitches + 1;
    }

    res.json({ ok: true, tabSwitches });
  } catch (err) {
    console.error("POST /attempts/current/events error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

attemptsRouter.post("/attempts/current/submit", async (req: Request, res: Response) => {
  try {
    const candidate = await authenticateCandidate(req);
    if (!candidate) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }

    const attRes = await query<{
      id: string;
      deadline_at: Date;
      upload_deadline_at: Date | null;
      show_score: boolean;
      require_answer_sheet: boolean;
    }>(
      `SELECT a.id, a.deadline_at, a.upload_deadline_at, e.show_score, e.require_answer_sheet
       FROM attempts a
       JOIN exams e ON e.id = a.exam_id
       WHERE a.candidate_id = $1 LIMIT 1`,
      [candidate.id]
    );
    if (attRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "No attempt found to submit." });
      return;
    }
    const att = attRes.rows[0];
    const uploadDeadlineMs = new Date(att.upload_deadline_at ?? att.deadline_at).getTime();
    const auto = Boolean(req.body?.auto) || Date.now() >= uploadDeadlineMs;

    if (!auto && att.require_answer_sheet) {
      const sheetCheck = await query<{ id: string }>(
        `SELECT id FROM attempt_answer_sheets WHERE attempt_id = $1 LIMIT 1`,
        [att.id]
      );
      if ((sheetCheck.rowCount ?? 0) === 0) {
        res.status(409).json({
          error: "answer_sheet_required",
          message: "Please upload your scanned answer sheet before submitting the exam.",
        });
        return;
      }
    }

    const result = await finalizeAttempt(att.id, auto);

    res.json({
      submittedAt: result.submittedAt,
      autoSubmitted: result.autoSubmitted,
      answerSheetMissing: result.answerSheetMissing,
      ...(att.show_score ? { score: result.score, totalMarks: result.totalMarks } : {}),
      needsManualMarking: result.needsManualMarking,
    });
  } catch (err) {
    console.error("POST /attempts/current/submit error", err);
    res.status(500).json({ error: "internal_error" });
  }
});
