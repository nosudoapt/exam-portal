import type { PoolClient } from "pg";
import { query, withTransaction } from "./db.js";
import type { AnswerValue, QuestionOption, QuestionType } from "../types/api-contract.js";
import { writeAuditLog } from "./security.js";

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWithSeed<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  const rand = mulberry32(hashSeed(seedStr));
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function isObjectiveType(type: QuestionType): boolean {
  return (
    type === "multiple_choice" ||
    type === "checkboxes" ||
    type === "dropdown" ||
    type === "true_false"
  );
}

export function gradeObjectiveAnswer(
  type: QuestionType,
  correctAnswer: unknown,
  candidateValue: AnswerValue,
  marks: number
): number | null {
  if (!isObjectiveType(type)) return null;
  if (candidateValue === null || candidateValue === undefined) return 0;

  if (type === "checkboxes") {
    const expected = Array.isArray(correctAnswer)
      ? [...new Set(correctAnswer.map((v) => String(v).trim()))].sort()
      : [];
    const actual = Array.isArray(candidateValue)
      ? [...new Set(candidateValue.map((v) => String(v).trim()))].sort()
      : [];
    if (expected.length === 0) return 0;
    if (expected.length !== actual.length) return 0;
    return expected.every((v, idx) => v === actual[idx]) ? marks : 0;
  }

  const expected = String(correctAnswer ?? "").trim().toLowerCase();
  const actual = typeof candidateValue === "string" ? candidateValue.trim().toLowerCase() : "";
  if (!expected) return 0;
  return expected === actual ? marks : 0;
}

export interface FinalizeResult {
  attemptId: string;
  submittedAt: string;
  autoSubmitted: boolean;
  score: number;
  totalMarks: number;
  needsManualMarking: boolean;
}

async function finalizeAttemptTx(
  client: PoolClient,
  attemptId: string,
  autoSubmitted: boolean
): Promise<FinalizeResult> {
  const attRes = await client.query<{
    id: string;
    exam_id: string;
    candidate_id: string;
    submitted_at: Date | null;
    auto_submitted: boolean;
    score: string;
    total_marks: string;
    needs_manual_marking: boolean;
  }>(
    `SELECT id, exam_id, candidate_id, submitted_at, auto_submitted, score, total_marks, needs_manual_marking
     FROM attempts WHERE id = $1 FOR UPDATE`,
    [attemptId]
  );
  if (attRes.rowCount === 0) {
    throw new Error("Attempt not found");
  }
  const att = attRes.rows[0];
  if (att.submitted_at) {
    return {
      attemptId: att.id,
      submittedAt: new Date(att.submitted_at).toISOString(),
      autoSubmitted: att.auto_submitted,
      score: Number(att.score),
      totalMarks: Number(att.total_marks),
      needsManualMarking: att.needs_manual_marking,
    };
  }

  const qRes = await client.query<{
    id: string;
    type: QuestionType;
    correct_answer: unknown;
    marks: string;
  }>(
    `SELECT id, type, correct_answer, marks FROM questions WHERE exam_id = $1`,
    [att.exam_id]
  );

  const ansRes = await client.query<{
    question_id: string;
    value: AnswerValue;
    manual_marks: string | null;
  }>(
    `SELECT question_id, value, manual_marks FROM attempt_answers WHERE attempt_id = $1`,
    [att.id]
  );
  const ansMap = new Map(ansRes.rows.map((r) => [r.question_id, r]));

  let totalMarks = 0;
  let score = 0;
  let needsManualMarking = false;

  for (const q of qRes.rows) {
    const qMarks = Number(q.marks);
    totalMarks += qMarks;
    const ans = ansMap.get(q.id);
    const val = ans?.value ?? null;

    if (isObjectiveType(q.type)) {
      const autoMarks = gradeObjectiveAnswer(q.type, q.correct_answer, val, qMarks) ?? 0;
      score += autoMarks;
      await client.query(
        `INSERT INTO attempt_answers (attempt_id, question_id, value, auto_marks, saved_at)
         VALUES ($1, $2, $3::jsonb, $4, now())
         ON CONFLICT (attempt_id, question_id)
         DO UPDATE SET auto_marks = $4`,
        [att.id, q.id, JSON.stringify(val), autoMarks]
      );
    } else {
      // Short answer / paragraph: flag for manual marking if not yet manually graded
      if (ans?.manual_marks !== null && ans?.manual_marks !== undefined) {
        score += Number(ans.manual_marks);
      } else {
        needsManualMarking = true;
      }
      if (!ans) {
        await client.query(
          `INSERT INTO attempt_answers (attempt_id, question_id, value, auto_marks, saved_at)
           VALUES ($1, $2, 'null'::jsonb, NULL, now())
           ON CONFLICT (attempt_id, question_id) DO NOTHING`,
          [att.id, q.id]
        );
      }
    }
  }

  const nowRes = await client.query<{ submitted_at: Date }>(
    `UPDATE attempts
     SET submitted_at = now(),
         auto_submitted = $2,
         score = $3,
         total_marks = $4,
         needs_manual_marking = $5
     WHERE id = $1
     RETURNING submitted_at`,
    [att.id, autoSubmitted, score, totalMarks, needsManualMarking]
  );

  await client.query(
    `UPDATE access_requests SET status = 'submitted', updated_at = now() WHERE id = $1`,
    [att.candidate_id]
  );

  return {
    attemptId: att.id,
    submittedAt: new Date(nowRes.rows[0].submitted_at).toISOString(),
    autoSubmitted,
    score,
    totalMarks,
    needsManualMarking,
  };
}

export async function finalizeAttempt(attemptId: string, autoSubmitted: boolean): Promise<FinalizeResult> {
  const result = await withTransaction((client) => finalizeAttemptTx(client, attemptId, autoSubmitted));
  await writeAuditLog({
    actorType: autoSubmitted ? "system" : "candidate",
    action: autoSubmitted ? "attempt.auto_submitted" : "attempt.submitted",
    targetType: "attempt",
    targetId: attemptId,
    metadata: { score: result.score, totalMarks: result.totalMarks, needsManualMarking: result.needsManualMarking },
  });
  return result;
}

export async function finalizeOverdueAttempts(candidateId?: string): Promise<number> {
  const res = candidateId
    ? await query<{ id: string }>(
        `SELECT id FROM attempts WHERE candidate_id = $1 AND submitted_at IS NULL AND deadline_at <= now()`,
        [candidateId]
      )
    : await query<{ id: string }>(
        `SELECT id FROM attempts WHERE submitted_at IS NULL AND deadline_at <= now() LIMIT 50`
      );
  let count = 0;
  for (const row of res.rows) {
    await finalizeAttempt(row.id, true);
    count++;
  }
  return count;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell);
        cell = "";
      } else if (ch === "\r") {
        // skip
      } else if (ch === "\n") {
        row.push(cell);
        if (row.some((c) => c.trim() !== "")) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export function csvEscape(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function normalizeOptions(type: QuestionType, rawOptions?: QuestionOption[]): QuestionOption[] {
  if (type === "true_false") {
    return [
      { id: "true", label: "True" },
      { id: "false", label: "False" },
    ];
  }
  if (!Array.isArray(rawOptions)) return [];
  return rawOptions
    .filter((o) => o && typeof o.label === "string" && o.label.trim().length > 0)
    .map((o, idx) => ({
      id: typeof o.id === "string" && o.id.trim() ? o.id.trim() : `opt_${idx + 1}`,
      label: o.label.trim(),
      ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}),
    }));
}
