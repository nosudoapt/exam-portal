import type { PoolClient } from "pg";
import { query, withTransaction } from "./db.js";
import type { AnswerValue, QuestionOption, QuestionType, SectionTotal } from "../types/api-contract.js";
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

export function isManualMarkedType(type: QuestionType): boolean {
  return type === "short_answer" || type === "paragraph" || type === "written";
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

export async function computeSectionTotals(
  attemptId: string,
  examId: string,
  client?: PoolClient
): Promise<SectionTotal[]> {
  const run = client ? client.query.bind(client) : query;
  const rows = await run<{
    section_id: string | null;
    title: string | null;
    position: number | null;
    q_marks: string;
    auto_marks: string | null;
    manual_marks: string | null;
    type: QuestionType;
  }>(
    `SELECT q.section_id, s.title, s.position, q.marks AS q_marks, q.type,
            aa.auto_marks, aa.manual_marks
     FROM questions q
     LEFT JOIN exam_sections s ON s.id = q.section_id
     LEFT JOIN attempt_answers aa ON aa.question_id = q.id AND aa.attempt_id = $1
     WHERE q.exam_id = $2 AND q.type <> 'file_upload'
     ORDER BY COALESCE(s.position, 9999) ASC, q.position ASC`,
    [attemptId, examId]
  );

  const map = new Map<string, SectionTotal>();
  for (const r of rows.rows) {
    const secId = r.section_id ?? "unsectioned";
    const title = r.title ?? "General";
    let entry = map.get(secId);
    if (!entry) {
      entry = { sectionId: secId, title, score: 0, max: 0 };
      map.set(secId, entry);
    }
    const maxM = Number(r.q_marks);
    entry.max = Math.round((entry.max + maxM) * 100) / 100;
    const earned =
      r.manual_marks !== null && r.manual_marks !== undefined
        ? Number(r.manual_marks)
        : r.auto_marks !== null && r.auto_marks !== undefined
        ? Number(r.auto_marks)
        : 0;
    entry.score = Math.round((entry.score + Math.min(earned, maxM)) * 100) / 100;
  }

  return [...map.values()];
}

export interface FinalizeResult {
  attemptId: string;
  submittedAt: string;
  autoSubmitted: boolean;
  answerSheetMissing: boolean;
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
    answer_sheet_missing: boolean;
    score: string;
    total_marks: string;
    needs_manual_marking: boolean;
    require_answer_sheet: boolean;
  }>(
    `SELECT a.id, a.exam_id, a.candidate_id, a.submitted_at, a.auto_submitted, a.answer_sheet_missing,
            a.score, a.total_marks, a.needs_manual_marking, e.require_answer_sheet
     FROM attempts a
     JOIN exams e ON e.id = a.exam_id
     WHERE a.id = $1 FOR UPDATE OF a`,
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
      answerSheetMissing: att.answer_sheet_missing,
      score: Number(att.score),
      totalMarks: Number(att.total_marks),
      needsManualMarking: att.needs_manual_marking,
    };
  }

  const sheetRes = await client.query<{ id: string }>(
    `SELECT id FROM attempt_answer_sheets WHERE attempt_id = $1 LIMIT 1`,
    [att.id]
  );
  const answerSheetMissing = att.require_answer_sheet && (sheetRes.rowCount ?? 0) === 0;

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
    if (q.type === "file_upload") continue;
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
    } else if (isManualMarkedType(q.type)) {
      if (ans?.manual_marks !== null && ans?.manual_marks !== undefined) {
        score += Math.min(Number(ans.manual_marks), qMarks);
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

  score = Math.min(Math.round(score * 100) / 100, Math.round(totalMarks * 100) / 100);
  totalMarks = Math.round(totalMarks * 100) / 100;

  const nowRes = await client.query<{ submitted_at: Date }>(
    `UPDATE attempts
     SET submitted_at = now(),
         auto_submitted = $2,
         answer_sheet_missing = $3,
         score = $4,
         total_marks = $5,
         needs_manual_marking = $6
     WHERE id = $1
     RETURNING submitted_at`,
    [att.id, autoSubmitted, answerSheetMissing, score, totalMarks, needsManualMarking]
  );

  await client.query(
    `UPDATE access_requests SET status = 'submitted', updated_at = now() WHERE id = $1`,
    [att.candidate_id]
  );

  return {
    attemptId: att.id,
    submittedAt: new Date(nowRes.rows[0].submitted_at).toISOString(),
    autoSubmitted,
    answerSheetMissing,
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
    metadata: {
      score: result.score,
      totalMarks: result.totalMarks,
      needsManualMarking: result.needsManualMarking,
      answerSheetMissing: result.answerSheetMissing,
    },
  });
  return result;
}

export async function finalizeOverdueAttempts(candidateId?: string): Promise<number> {
  const res = candidateId
    ? await query<{ id: string }>(
        `SELECT id FROM attempts WHERE candidate_id = $1 AND submitted_at IS NULL AND COALESCE(upload_deadline_at, deadline_at) <= now()`,
        [candidateId]
      )
    : await query<{ id: string }>(
        `SELECT id FROM attempts WHERE submitted_at IS NULL AND COALESCE(upload_deadline_at, deadline_at) <= now() LIMIT 50`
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
