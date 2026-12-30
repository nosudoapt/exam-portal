import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { put } from "@vercel/blob";
import { loadEnv } from "../src/server/env.js";
loadEnv([".env.local", ".env"]);

import { closePool, query } from "../src/server/db.js";
import { hashAccessCode } from "../src/server/security.js";
import { finalizeAttempt } from "../src/server/grading.js";
import type { QuestionAlternative, QuestionOption, QuestionPart } from "../src/types/api-contract.js";

const SOURCE_PATH = "/workspace/exam-portal-content/mock4-chemistry.md";

interface ParsedMcq {
  number: number;
  prompt: string;
  options: QuestionOption[];
  correctAnswer: string;
  marks: number;
}

interface ParsedWritten {
  section: string;
  number: number;
  marks: number;
  prompt: string;
  parts?: QuestionPart[];
  alternatives?: QuestionAlternative[];
  rawLines: string[];
}

function parsePartsFromLines(lines: string[]): { prompt: string; parts: QuestionPart[] } {
  const stemLines: string[] = [];
  const parts: QuestionPart[] = [];
  const partRe = /^(\([a-z0-9]+\)|\([ivx]+\))\s+(.*)$/i;

  for (const line of lines) {
    const m = line.match(partRe);
    if (m) {
      parts.push({ label: m[1], text: m[2] });
    } else if (parts.length === 0) {
      stemLines.push(line);
    } else {
      // Append continuation line to previous part
      parts[parts.length - 1].text += "\n" + line;
    }
  }
  return { prompt: stemLines.join("\n"), parts };
}

function parseMock4(md: string) {
  const lines = md.split(/\r?\n/);
  const titleLine = lines.find((l) => l.startsWith("# "));
  assert.ok(titleLine, "Title missing");
  const title = titleLine.slice(2).trim();

  const instrLine = lines.find((l) => l.startsWith("Instructions: "));
  assert.ok(instrLine, "Instructions missing");
  const instructions = instrLine.slice("Instructions: ".length).trim();

  const bannerLine = lines.find((l) => l.startsWith("Banner text: "));
  assert.ok(bannerLine, "Banner text missing");
  const banner = bannerLine.slice("Banner text: ".length).trim().replace(/^"|"$/g, "");

  // Parse Section A MCQs (1..16)
  const secAStart = lines.findIndex((l) => l.startsWith("## Section A"));
  const secBtoEStart = lines.findIndex((l) => l.startsWith("## Sections B to E"));
  assert.ok(secAStart >= 0 && secBtoEStart > secAStart, "Section A bounds missing");

  const mcqs: ParsedMcq[] = [];
  let curMcq: ParsedMcq | null = null;
  for (let i = secAStart + 1; i < secBtoEStart; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const qMatch = line.match(/^(\d+)\.\s+(.*)$/);
    if (qMatch) {
      if (curMcq) mcqs.push(curMcq);
      curMcq = {
        number: Number(qMatch[1]),
        prompt: qMatch[2],
        options: [],
        correctAnswer: "",
        marks: 1,
      };
    } else if (line.startsWith("- ") && curMcq) {
      let optText = line.slice(2);
      const isCorrect = optText.startsWith("[*] ");
      if (isCorrect) optText = optText.slice(4);
      const optId = String.fromCharCode(97 + curMcq.options.length); // a, b, c, d
      curMcq.options.push({ id: optId, label: optText });
      if (isCorrect) curMcq.correctAnswer = optId;
    }
  }
  if (curMcq) mcqs.push(curMcq);
  assert.equal(mcqs.length, 16, "Expected 16 MCQs in Section A");

  // Parse Sections B..E written questions (17..33)
  const finalStart = lines.findIndex((l) => l.startsWith("## Final required question"));
  assert.ok(finalStart > secBtoEStart, "Final required question header missing");

  const written: ParsedWritten[] = [];
  let curSection = "";
  let curW: { section: string; number: number; marks: number; bodyLines: string[] } | null = null;

  const flushWritten = () => {
    if (!curW) return;
    const orIdx = curW.bodyLines.findIndex((l) => l.trim() === "OR");
    let mainLines = curW.bodyLines;
    let altLines: string[] = [];
    if (orIdx >= 0) {
      mainLines = curW.bodyLines.slice(0, orIdx);
      altLines = curW.bodyLines.slice(orIdx + 1);
    }

    const mainParsed = parsePartsFromLines(mainLines);
    const alternatives: QuestionAlternative[] = [];
    if (altLines.length > 0) {
      const altParsed = parsePartsFromLines(altLines);
      alternatives.push({
        ...(altParsed.prompt ? { prompt: altParsed.prompt } : {}),
        ...(altParsed.parts.length > 0 ? { parts: altParsed.parts } : {}),
      });
    }

    written.push({
      section: curW.section,
      number: curW.number,
      marks: curW.marks,
      prompt: mainParsed.prompt || `Question ${curW.number}`,
      ...(mainParsed.parts.length > 0 ? { parts: mainParsed.parts } : {}),
      ...(alternatives.length > 0 ? { alternatives } : {}),
      rawLines: curW.bodyLines,
    });
  };

  for (let i = secBtoEStart + 1; i < finalStart; i++) {
    const line = lines[i];
    if (!line.trim() || line.startsWith("Banner text:")) continue;
    if (line.startsWith("### ")) {
      flushWritten();
      curW = null;
      curSection = line.slice(4).trim();
      continue;
    }
    const qHeader = line.match(/^Question\s+(\d+)\s+\((\d+)\s+marks?\)$/);
    if (qHeader) {
      flushWritten();
      curW = {
        section: curSection,
        number: Number(qHeader[1]),
        marks: Number(qHeader[2]),
        bodyLines: [],
      };
      continue;
    }
    if (curW) {
      curW.bodyLines.push(line);
    }
  }
  flushWritten();
  assert.equal(written.length, 17, "Expected 17 written questions (Q17..Q33)");

  const uploadLine = lines.slice(finalStart + 1).find((l) => l.trim().length > 0) ||
    "Answer sheet upload (required): Upload 1 supported file: PDF or image. Max 10 MB.";

  return { title, instructions, banner, mcqs, written, uploadPrompt: uploadLine.trim() };
}

function buildTinyValidPdf(label: string): Buffer {
  // Minimal valid single-page PDF with readable text
  const content = `BT /F1 14 Tf 50 740 Td (${label}) Tj ET`;
  const objs = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj",
    `4 0 obj << /Length ${Buffer.byteLength(content, "utf8")} >> stream\n${content}\nendstream endobj`,
    "5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += o + "\n";
  }
  const xrefPos = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

async function main() {
  const md = fs.readFileSync(SOURCE_PATH, "utf8");
  const parsed = parseMock4(md);

  // Verify marks totals
  const secTotals: Record<string, number> = { "Section A": 0 };
  for (const m of parsed.mcqs) secTotals["Section A"] += m.marks;
  for (const w of parsed.written) {
    secTotals[w.section] = (secTotals[w.section] ?? 0) + w.marks;
  }
  const grandTotal = Object.values(secTotals).reduce((a, b) => a + b, 0);
  console.log("Parsed marks check:", secTotals, "TOTAL =", grandTotal);
  assert.equal(secTotals["Section A"], 16);
  assert.equal(secTotals["Section B"], 10);
  assert.equal(secTotals["Section C"], 21);
  assert.equal(secTotals["Section D"], 8);
  assert.equal(secTotals["Section E"], 15);
  assert.equal(grandTotal, 70);

  // 1. Unpublish existing demo exam (keep it as draft!)
  await query(`UPDATE exams SET published = false, updated_at = now() WHERE title <> $1 AND published = true`, [
    parsed.title,
  ]);

  // Check if Mock 4 already exists
  const existing = await query<{ id: string }>(`SELECT id FROM exams WHERE title = $1 LIMIT 1`, [parsed.title]);
  let examId: string;
  if ((existing.rowCount ?? 0) > 0) {
    examId = existing.rows[0].id;
    console.log("Mock 4 already exists, skipping re-insert:", examId);
    return;
  }

  // 2. Create Mock 4 exam (published = true)
  const examRes = await query<{ id: string }>(
    `INSERT INTO exams (
       title, description, instructions, header_lines, registration_fields,
       require_answer_sheet, answer_sheet_grace_minutes, answer_sheet_max_bytes, answer_sheet_accept,
       duration_minutes, published, show_score, shuffle_questions, require_allowlist, auto_approve
     )
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, true, 10, 10485760, $6::jsonb, 180, true, true, false, false, false)
     RETURNING id`,
    [
      parsed.title,
      "Class 12 Chemistry Mock Test 4: Section A (16 auto-graded MCQs) and Sections B to E (17 written questions on paper with scanned answer sheet upload).",
      parsed.instructions,
      JSON.stringify([
        "Time: 3 hours",
        "Max marks: 70",
        "No calculators or log tables",
        "All questions are compulsory",
      ]),
      JSON.stringify([
        {
          key: "rollNumber",
          label: "Roll number",
          type: "text",
          required: true,
          placeholder: "Enter your roll number",
          maxLength: 50,
        },
      ]),
      JSON.stringify(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic"]),
    ]
  );
  examId = examRes.rows[0].id;

  // 3. Create sections A..E + Upload section
  const secDefs = [
    { key: "Section A", title: "Section A", description: "16 single-choice MCQs (1 mark each, auto-graded).", banner: null },
    { key: "Section B", title: "Section B", description: "5 short-answer written questions (2 marks each).", banner: parsed.banner },
    { key: "Section C", title: "Section C", description: "7 written questions (3 marks each).", banner: parsed.banner },
    { key: "Section D", title: "Section D", description: "2 case-based written questions (4 marks each).", banner: parsed.banner },
    { key: "Section E", title: "Section E", description: "3 long-answer written questions (5 marks each).", banner: parsed.banner },
    { key: "Upload", title: "Answer Sheet Upload", description: "Upload your scanned handwritten answers for Sections B to E.", banner: parsed.banner },
  ];

  const secIds: Record<string, string> = {};
  for (let i = 0; i < secDefs.length; i++) {
    const s = secDefs[i];
    const r = await query<{ id: string }>(
      `INSERT INTO exam_sections (exam_id, title, description, banner, position)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [examId, s.title, s.description, s.banner, i + 1]
    );
    secIds[s.key] = r.rows[0].id;
  }

  // 4. Insert Section A MCQs (Q1..Q16)
  const mcqIds: string[] = [];
  let pos = 1;
  for (const m of parsed.mcqs) {
    const r = await query<{ id: string }>(
      `INSERT INTO questions (exam_id, section_id, position, number, type, prompt, options, correct_answer, marks, required)
       VALUES ($1, $2, $3, $4, 'multiple_choice', $5, $6::jsonb, $7::jsonb, $8, true)
       RETURNING id`,
      [examId, secIds["Section A"], pos++, m.number, m.prompt, JSON.stringify(m.options), JSON.stringify(m.correctAnswer), m.marks]
    );
    mcqIds.push(r.rows[0].id);
  }

  // 5. Insert Sections B..E written questions (Q17..Q33)
  for (const w of parsed.written) {
    await query(
      `INSERT INTO questions (exam_id, section_id, position, number, type, prompt, parts, alternatives, options, correct_answer, marks, required)
       VALUES ($1, $2, $3, $4, 'written', $5, $6::jsonb, $7::jsonb, '[]'::jsonb, 'null'::jsonb, $8, false)`,
      [
        examId,
        secIds[w.section],
        pos++,
        w.number,
        w.prompt,
        w.parts ? JSON.stringify(w.parts) : null,
        w.alternatives ? JSON.stringify(w.alternatives) : null,
        w.marks,
      ]
    );
  }

  // 6. Insert final required file_upload question
  await query(
    `INSERT INTO questions (exam_id, section_id, position, number, type, prompt, help_text, options, correct_answer, marks, required)
     VALUES ($1, $2, $3, NULL, 'file_upload', $4, $5, '[]'::jsonb, 'null'::jsonb, 0, true)`,
    [
      examId,
      secIds["Upload"],
      pos++,
      parsed.uploadPrompt,
      "Accepted: PDF, JPG, PNG, WebP, HEIC. Max 10 MB. You can replace the file until you submit.",
    ]
  );

  // 7. CHARACTER-FOR-CHARACTER DIFF CHECK against mock4-chemistry.md!
  const storedQ = await query<{
    number: number | null;
    type: string;
    prompt: string;
    options: QuestionOption[];
    parts: QuestionPart[] | null;
    alternatives: QuestionAlternative[] | null;
    marks: string;
  }>(`SELECT number, type, prompt, options, parts, alternatives, marks FROM questions WHERE exam_id = $1 ORDER BY position ASC`, [examId]);

  let diffErrors = 0;
  for (const m of parsed.mcqs) {
    const row = storedQ.rows.find((r) => r.number === m.number);
    assert.ok(row, `Missing stored MCQ ${m.number}`);
    if (row.prompt !== m.prompt) {
      console.error(`DIFF MCQ ${m.number} prompt:`, { expected: m.prompt, actual: row.prompt });
      diffErrors++;
    }
    for (let i = 0; i < m.options.length; i++) {
      if (row.options[i]?.label !== m.options[i].label) {
        console.error(`DIFF MCQ ${m.number} opt ${i}:`, { expected: m.options[i].label, actual: row.options[i]?.label });
        diffErrors++;
      }
    }
  }
  for (const w of parsed.written) {
    const row = storedQ.rows.find((r) => r.number === w.number);
    assert.ok(row, `Missing stored written Q${w.number}`);
    // Reconstruct lines from stored prompt + parts + alternatives and compare verbatim to rawLines
    const reconstructed: string[] = [];
    if (row.prompt && row.prompt !== `Question ${w.number}`) {
      reconstructed.push(...row.prompt.split("\n"));
    }
    for (const p of row.parts ?? []) {
      reconstructed.push(`${p.label} ${p.text}`);
    }
    for (const alt of row.alternatives ?? []) {
      reconstructed.push("OR");
      if (alt.prompt) reconstructed.push(...alt.prompt.split("\n"));
      for (const p of alt.parts ?? []) {
        reconstructed.push(`${p.label} ${p.text}`);
      }
    }
    const expStr = w.rawLines.join("\n");
    const actStr = reconstructed.join("\n");
    if (expStr !== actStr) {
      console.error(`DIFF Written Q${w.number}:\nEXPECTED:\n${expStr}\nACTUAL:\n${actStr}`);
      diffErrors++;
    }
  }
  assert.equal(diffErrors, 0, `Found ${diffErrors} character diffs against mock4-chemistry.md!`);
  console.log("Character-for-character diff check PASSED: 0 diffs across all 33 questions and 64 MCQ options!");

  // 8. Seed 3 fake Mock 4 demo candidates (pending, in_progress, submitted with real sample PDF sheet)
  const pendingRes = await query<{ id: string }>(
    `INSERT INTO access_requests (exam_id, name, email, phone, extra, access_code_hash, status)
     VALUES ($1, 'Rohit Kulkarni', 'rohit.chem@example.test', '+919811000201', $2::jsonb, $3, 'pending')
     RETURNING id`,
    [examId, JSON.stringify({ rollNumber: "CHEM-2026-011" }), hashAccessCode("CHM111")]
  );

  const inProgRes = await query<{ id: string }>(
    `INSERT INTO access_requests (exam_id, name, email, phone, extra, access_code_hash, status, decided_at)
     VALUES ($1, 'Diya Sen', 'diya.chem@example.test', '+919811000202', $2::jsonb, $3, 'in_progress', now())
     RETURNING id`,
    [examId, JSON.stringify({ rollNumber: "CHEM-2026-012" }), hashAccessCode("CHM112")]
  );
  await query(
    `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, upload_deadline_at, shuffle_seed, total_marks)
     VALUES ($1, $2, now() - interval '15 minutes', now() + interval '165 minutes', now() + interval '175 minutes', 'seed-diya', 70)`,
    [examId, inProgRes.rows[0].id]
  );

  const subCandRes = await query<{ id: string }>(
    `INSERT INTO access_requests (exam_id, name, email, phone, extra, access_code_hash, status, decided_at)
     VALUES ($1, 'Kunal Deshmukh', 'kunal.chem@example.test', '+919811000203', $2::jsonb, $3, 'approved', now())
     RETURNING id`,
    [examId, JSON.stringify({ rollNumber: "CHEM-2026-013" }), hashAccessCode("CHM113")]
  );
  const subAttRes = await query<{ id: string }>(
    `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, upload_deadline_at, shuffle_seed, total_marks)
     VALUES ($1, $2, now() - interval '120 minutes', now() + interval '60 minutes', now() + interval '70 minutes', 'seed-kunal', 70)
     RETURNING id`,
    [examId, subCandRes.rows[0].id]
  );
  const subAttId = subAttRes.rows[0].id;

  // Save 14/16 correct MCQ answers for Kunal
  for (let i = 0; i < parsed.mcqs.length; i++) {
    const val = i < 14 ? parsed.mcqs[i].correctAnswer : (parsed.mcqs[i].correctAnswer === "a" ? "b" : "a");
    await query(
      `INSERT INTO attempt_answers (attempt_id, question_id, value) VALUES ($1, $2, $3::jsonb)`,
      [subAttId, mcqIds[i], JSON.stringify(val)]
    );
  }

  // Upload a real small sample PDF sheet to private Vercel Blob
  const samplePdf = buildTinyValidPdf("Mock 4 Chemistry - Roll CHEM-2026-013 - Sample Handwritten Sheet");
  const blobKey = `answer-sheets/${subAttId}/sample-mock4-sheet.pdf`;
  const uploaded = await put(blobKey, samplePdf, {
    access: "private",
    contentType: "application/pdf",
    addRandomSuffix: false,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });

  await query(
    `INSERT INTO attempt_answer_sheets (attempt_id, blob_key, blob_url, filename, content_type, size_bytes)
     VALUES ($1, $2, $3, 'kunal-mock4-answers.pdf', 'application/pdf', $4)`,
    [subAttId, blobKey, uploaded.url, samplePdf.length]
  );

  await finalizeAttempt(subAttId, false);
  console.log("Loaded Mock 4 Chemistry exam:", examId, "with 3 fake demo candidates (pending, in_progress, submitted+PDF).");
  console.log("Pending ID:", pendingRes.rows[0].id, "| Submitted Attempt ID:", subAttId);
}

main()
  .catch((err) => {
    console.error("Load Mock 4 failed:", err);
    process.exit(1);
  })
  .finally(() => closePool());
