import { Router, type Request, type Response } from "express";
import { randomBytes } from "node:crypto";
import { query, withTransaction } from "../db.js";
import { authenticateCandidate } from "./candidates.js";
import { finalizeAttempt, finalizeOverdueAttempts, shuffleWithSeed } from "../grading.js";
import { writeAuditLog } from "../security.js";
import type {
  AnswerValue,
  AttemptEventType,
  PublicQuestion,
  QuestionOption,
  QuestionType,
} from "../../types/api-contract.js";

export const attemptsRouter = Router();

async function loadExamQuestionsForAttempt(examId: string, shuffleQuestions: boolean, shuffleSeed: string) {
  const [secRes, qRes] = await Promise.all([
    query<{ id: string; title: string; description: string | null }>(
      `SELECT id, title, description FROM exam_sections WHERE exam_id = $1 ORDER BY position ASC, created_at ASC`,
      [examId]
    ),
    query<{
      id: string;
      section_id: string | null;
      position: number;
      type: QuestionType;
      prompt: string;
      help_text: string | null;
      image_url: string | null;
      options: QuestionOption[];
      marks: string;
      required: boolean;
    }>(
      `SELECT id, section_id, position, type, prompt, help_text, image_url, options, marks, required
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
      type: r.type,
      prompt: r.prompt,
      helpText: r.help_text,
      imageUrl: r.image_url,
      options: opts.length > 0 ? opts : undefined,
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

    const examRes = await query<{ duration_minutes: number; shuffle_questions: boolean }>(
      `SELECT duration_minutes, shuffle_questions FROM exams WHERE id = $1`,
      [candidate.exam_id]
    );
    if (examRes.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "Exam not found." });
      return;
    }
    const exam = examRes.rows[0];

    const attempt = await withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        started_at: Date;
        deadline_at: Date;
        submitted_at: Date | null;
        shuffle_seed: string;
      }>(
        `SELECT id, started_at, deadline_at, submitted_at, shuffle_seed
         FROM attempts WHERE candidate_id = $1 FOR UPDATE`,
        [candidate.id]
      );

      if ((existing.rowCount ?? 0) > 0) {
        return existing.rows[0];
      }

      const seed = randomBytes(12).toString("hex");
      const totalRes = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(marks), 0)::text AS total FROM questions WHERE exam_id = $1`,
        [candidate.exam_id]
      );
      const totalMarks = Number(totalRes.rows[0]?.total ?? 0);

      const ins = await client.query<{
        id: string;
        started_at: Date;
        deadline_at: Date;
        submitted_at: Date | null;
        shuffle_seed: string;
      }>(
        `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, shuffle_seed, total_marks)
         VALUES ($1, $2, now(), now() + ($3 * interval '1 minute'), $4, $5)
         RETURNING id, started_at, deadline_at, submitted_at, shuffle_seed`,
        [candidate.exam_id, candidate.id, exam.duration_minutes, seed, totalMarks]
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
      submitted_at: Date | null;
      auto_submitted: boolean;
      shuffle_seed: string;
      shuffle_questions: boolean;
    }>(
      `SELECT a.id, a.exam_id, a.started_at, a.deadline_at, a.submitted_at, a.auto_submitted, a.shuffle_seed, e.shuffle_questions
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
    const [{ sections, questions }, ansRes] = await Promise.all([
      loadExamQuestionsForAttempt(att.exam_id, att.shuffle_questions, att.shuffle_seed),
      query<{ question_id: string; value: AnswerValue; flagged: boolean }>(
        `SELECT question_id, value, flagged FROM attempt_answers WHERE attempt_id = $1`,
        [att.id]
      ),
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
        serverNow: new Date().toISOString(),
        submittedAt: att.submitted_at ? new Date(att.submitted_at).toISOString() : null,
        autoSubmitted: att.auto_submitted,
      },
      sections,
      questions,
      answers,
      flagged,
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
      submitted_at: Date | null;
    }>(
      `SELECT id, exam_id, deadline_at, submitted_at FROM attempts WHERE candidate_id = $1 LIMIT 1`,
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
    if (Date.now() >= new Date(att.deadline_at).getTime()) {
      await finalizeAttempt(att.id, true);
      res.status(409).json({ error: "attempt_closed", message: "Exam timer expired; attempt was auto-submitted." });
      return;
    }

    // Verify question belongs to this exam
    const qCheck = await query<{ id: string }>(
      `SELECT id FROM questions WHERE id = $1 AND exam_id = $2 LIMIT 1`,
      [questionId, att.exam_id]
    );
    if (qCheck.rowCount === 0) {
      res.status(404).json({ error: "not_found", message: "Question not found in this exam." });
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

    const attRes = await query<{ id: string; deadline_at: Date; show_score: boolean }>(
      `SELECT a.id, a.deadline_at, e.show_score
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
    const auto = Boolean(req.body?.auto) || Date.now() >= new Date(att.deadline_at).getTime();
    const result = await finalizeAttempt(att.id, auto);

    res.json({
      submittedAt: result.submittedAt,
      autoSubmitted: result.autoSubmitted,
      ...(att.show_score ? { score: result.score, totalMarks: result.totalMarks } : {}),
      needsManualMarking: result.needsManualMarking,
    });
  } catch (err) {
    console.error("POST /attempts/current/submit error", err);
    res.status(500).json({ error: "internal_error" });
  }
});
