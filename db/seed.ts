import fs from "node:fs";
import path from "node:path";
import { loadEnv } from "../src/server/env.js";
loadEnv([".env.local", ".env"]);

import { closePool, query } from "../src/server/db.js";
import { hashAccessCode, hashAdminPassword } from "../src/server/security.js";
import { finalizeAttempt } from "../src/server/grading.js";

function readAdminCredentials(): { email: string; password: string } {
  const credPath = path.resolve("ADMIN_CREDENTIALS.txt");
  const text = fs.readFileSync(credPath, "utf8");
  const emailMatch = text.match(/^Email:\s*(.+)$/m);
  const pwMatch = text.match(/^Password:\s*(.+)$/m);
  if (!emailMatch || !pwMatch) {
    throw new Error("Could not parse Email/Password from ADMIN_CREDENTIALS.txt");
  }
  return { email: emailMatch[1].trim().toLowerCase(), password: pwMatch[1].trim() };
}

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200" viewBox="0 0 480 200">
  <rect width="480" height="200" rx="12" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
  <text x="240" y="28" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="bold" fill="#0f172a">Simple Request Pipeline Latency (ms)</text>
  <rect x="28" y="65" width="90" height="54" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>
  <text x="73" y="88" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="#1e3a8a">CDN Edge</text>
  <text x="73" y="106" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#1d4ed8">15 ms</text>
  <line x1="118" y1="92" x2="152" y2="92" stroke="#475569" stroke-width="2"/>
  <rect x="152" y="65" width="110" height="54" rx="8" fill="#dcfce7" stroke="#16a34a" stroke-width="2"/>
  <text x="207" y="88" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="#14532d">API Function</text>
  <text x="207" y="106" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#15803d">35 ms</text>
  <line x1="262" y1="92" x2="296" y2="92" stroke="#475569" stroke-width="2"/>
  <rect x="296" y="65" width="150" height="54" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>
  <text x="371" y="88" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="#78350f">Postgres Query</text>
  <text x="371" y="106" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#b45309">70 ms</text>
  <text x="240" y="164" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#475569">Total sequential round-trip = sum of all three stages</text>
</svg>`;

async function main() {
  const { email: adminEmail, password: adminPassword } = readAdminCredentials();
  const pwHash = await hashAdminPassword(adminPassword);

  await query(
    `INSERT INTO admins (email, name, password_hash)
     VALUES ($1, 'Portal Administrator', $2)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
    [adminEmail, pwHash]
  );
  console.log("Seeded admin:", adminEmail);

  // Check if demo exam already exists
  const existingExam = await query<{ id: string }>(
    `SELECT id FROM exams WHERE title = $1 LIMIT 1`,
    ["Volunteer Tech & Problem-Solving Assessment"]
  );
  if ((existingExam.rowCount ?? 0) > 0) {
    console.log("Demo exam already seeded:", existingExam.rows[0].id);
    return;
  }

  // Upload diagram SVG into images bytea
  const svgBuf = Buffer.from(SAMPLE_SVG, "utf8");
  const imgRes = await query<{ id: string }>(
    `INSERT INTO images (filename, content_type, size_bytes, data)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    ["pipeline-latency.svg", "image/svg+xml", svgBuf.length, svgBuf]
  );
  const diagramUrl = `/api/images/${imgRes.rows[0].id}`;

  // Create published demo exam
  const examRes = await query<{ id: string }>(
    `INSERT INTO exams (
       title, description, instructions, duration_minutes,
       published, show_score, shuffle_questions, require_allowlist, auto_approve
     )
     VALUES ($1, $2, $3, 15, true, true, false, false, false)
     RETURNING id`,
    [
      "Volunteer Tech & Problem-Solving Assessment",
      "A 15-minute online assessment covering web fundamentals, data reasoning, and short written explanations.",
      "Read each question carefully. Your answers save automatically as you work. Objective questions are scored immediately upon submission; written responses are reviewed by an evaluator. Switching tabs is logged.",
    ]
  );
  const examId = examRes.rows[0].id;

  // Create 2 sections
  const secA = (
    await query<{ id: string }>(
      `INSERT INTO exam_sections (exam_id, title, description, position)
       VALUES ($1, 'Section A: Core Fundamentals', 'Objective multiple-choice, checkbox, dropdown, and true/false questions.', 1)
       RETURNING id`,
      [examId]
    )
  ).rows[0].id;

  const secB = (
    await query<{ id: string }>(
      `INSERT INTO exam_sections (exam_id, title, description, position)
       VALUES ($1, 'Section B: Practical Reasoning & Written Response', 'Diagram analysis and short written answers reviewed by an admin.', 2)
       RETURNING id`,
      [examId]
    )
  ).rows[0].id;

  // Seed 12 mixed questions covering all 6 types + 1 image question
  const questionsData = [
    {
      sectionId: secA,
      type: "multiple_choice",
      prompt: "Which HTTP status code indicates that a newly created resource was saved successfully?",
      helpText: "Select one best answer.",
      options: [
        { id: "a", label: "200 OK" },
        { id: "b", label: "201 Created" },
        { id: "c", label: "204 No Content" },
        { id: "d", label: "304 Not Modified" },
      ],
      correctAnswer: "b",
      marks: 2,
      required: true,
    },
    {
      sectionId: secA,
      type: "checkboxes",
      prompt: "Which of the following attributes help protect session cookies in a browser?",
      helpText: "Select all that apply.",
      options: [
        { id: "a", label: "HttpOnly" },
        { id: "b", label: "Secure" },
        { id: "c", label: "SameSite=Lax" },
        { id: "d", label: "PublicRead" },
      ],
      correctAnswer: ["a", "b", "c"],
      marks: 3,
      required: true,
    },
    {
      sectionId: secA,
      type: "dropdown",
      prompt: "Which SQL clause is used to combine rows from two tables based on a related column?",
      options: [
        { id: "a", label: "GROUP BY" },
        { id: "b", label: "JOIN" },
        { id: "c", label: "ORDER BY" },
        { id: "d", label: "HAVING" },
      ],
      correctAnswer: "b",
      marks: 2,
      required: true,
    },
    {
      sectionId: secA,
      type: "true_false",
      prompt: "In Postgres, a UNIQUE index prevents two rows from storing the same non-null value.",
      options: [
        { id: "true", label: "True" },
        { id: "false", label: "False" },
      ],
      correctAnswer: "true",
      marks: 1,
      required: true,
    },
    {
      sectionId: secA,
      type: "multiple_choice",
      prompt: "What is the time complexity of looking up a key in a balanced B-tree index with N rows?",
      options: [
        { id: "a", label: "O(1)" },
        { id: "b", label: "O(log N)" },
        { id: "c", label: "O(N)" },
        { id: "d", label: "O(N log N)" },
      ],
      correctAnswer: "b",
      marks: 2,
      required: true,
    },
    {
      sectionId: secA,
      type: "true_false",
      prompt: "Client-side validation alone is sufficient to prevent invalid data from reaching a database.",
      options: [
        { id: "true", label: "True" },
        { id: "false", label: "False" },
      ],
      correctAnswer: "false",
      marks: 1,
      required: true,
    },
    {
      sectionId: secA,
      type: "checkboxes",
      prompt: "Which of these HTTP methods are considered idempotent by the HTTP specification?",
      helpText: "Select all that apply.",
      options: [
        { id: "a", label: "GET" },
        { id: "b", label: "PUT" },
        { id: "c", label: "DELETE" },
        { id: "d", label: "POST" },
      ],
      correctAnswer: ["a", "b", "c"],
      marks: 3,
      required: true,
    },
    {
      sectionId: secA,
      type: "dropdown",
      prompt: "Which data format uses comma-separated values for tabular spreadsheet exports?",
      options: [
        { id: "a", label: "CSV" },
        { id: "b", label: "YAML" },
        { id: "c", label: "XML" },
        { id: "d", label: "TOML" },
      ],
      correctAnswer: "a",
      marks: 1,
      required: true,
    },
    {
      sectionId: secB,
      type: "multiple_choice",
      prompt: "Refer to the request pipeline diagram below. What is the total sequential latency for one request?",
      helpText: "Add the CDN Edge, API Function, and Postgres Query times shown in the diagram.",
      imageUrl: diagramUrl,
      options: [
        { id: "a", label: "50 ms" },
        { id: "b", label: "105 ms" },
        { id: "c", label: "120 ms" },
        { id: "d", label: "140 ms" },
      ],
      correctAnswer: "c",
      marks: 3,
      required: true,
    },
    {
      sectionId: secB,
      type: "multiple_choice",
      prompt: "In the same pipeline, which stage contributes the largest share of total latency?",
      options: [
        { id: "a", label: "CDN Edge" },
        { id: "b", label: "API Function" },
        { id: "c", label: "Postgres Query" },
        { id: "d", label: "All stages are equal" },
      ],
      correctAnswer: "c",
      marks: 2,
      required: true,
    },
    {
      sectionId: secB,
      type: "short_answer",
      prompt: "In one or two sentences, why should an exam timer be enforced on the server rather than only in browser JavaScript?",
      helpText: "Reviewed manually by an evaluator.",
      options: [],
      correctAnswer: "Browser timers can be paused or altered in DevTools; the server must enforce the authoritative deadline.",
      marks: 5,
      required: true,
    },
    {
      sectionId: secB,
      type: "paragraph",
      prompt: "Describe two practical steps you would take to keep a volunteer web portal reliable on a zero-dollar free hosting tier.",
      helpText: "Aim for 3 to 5 concise sentences. Reviewed manually.",
      options: [],
      correctAnswer: "Examples: connection pooling, compact assets, Postgres rate limiting, caching static responses, avoiding paid third-party APIs.",
      marks: 5,
      required: false,
    },
  ];

  const questionIds: string[] = [];
  for (let i = 0; i < questionsData.length; i++) {
    const q = questionsData[i];
    const r = await query<{ id: string }>(
      `INSERT INTO questions (exam_id, section_id, position, type, prompt, help_text, image_url, options, correct_answer, marks, required)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11)
       RETURNING id`,
      [
        examId,
        q.sectionId,
        i + 1,
        q.type,
        q.prompt,
        q.helpText ?? null,
        q.imageUrl ?? null,
        JSON.stringify(q.options),
        JSON.stringify(q.correctAnswer),
        q.marks,
        q.required,
      ]
    );
    questionIds.push(r.rows[0].id);
  }

  // Seed allowlist entries (clearly fake @example.test emails)
  const allowEmails = [
    ["aarav.sharma@example.test", "Cohort A allowlist"],
    ["meera.nair@example.test", "Cohort A allowlist"],
    ["priya.patel@example.test", "Cohort B allowlist"],
  ];
  for (const [email, note] of allowEmails) {
    await query(
      `INSERT INTO allowlist_entries (email, note) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING`,
      [email, note]
    );
  }

  // Seed candidates in each status using @example.test
  const seedCandidates = [
    { name: "Rohan Verma", email: "rohan.verma@example.test", phone: "+919810000101", status: "pending", code: "PEND23" },
    { name: "Ananya Iyer", email: "ananya.iyer@example.test", phone: "+919810000102", status: "pending", code: "PEND24" },
    { name: "Kabir Malhotra", email: "kabir.malhotra@example.test", phone: "+919810000103", status: "approved", code: "APPR25" },
    { name: "Sneha Kulkarni", email: "sneha.kulkarni@example.test", phone: "+919810000104", status: "rejected", code: "REJC26", reason: "Duplicate registration under another cohort" },
    { name: "Vikram Joshi", email: "vikram.joshi@example.test", phone: "+919810000105", status: "in_progress", code: "PROG27" },
    { name: "Aarav Sharma", email: "aarav.sharma@example.test", phone: "+919810000106", status: "approved", code: "SUBM28" },
    { name: "Meera Nair", email: "meera.nair@example.test", phone: "+919810000107", status: "approved", code: "SUBM29" },
  ];

  const candIds: Record<string, string> = {};
  for (const c of seedCandidates) {
    const res = await query<{ id: string }>(
      `INSERT INTO access_requests (exam_id, name, email, phone, access_code_hash, status, rejection_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [examId, c.name, c.email, c.phone, hashAccessCode(c.code), c.status, c.reason ?? null]
    );
    candIds[c.email] = res.rows[0].id;
  }

  // Create an active in_progress attempt for Vikram
  await query(
    `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, shuffle_seed, total_marks)
     VALUES ($1, $2, now() - interval '3 minutes', now() + interval '12 minutes', 'seed-vikram', 30)`,
    [examId, candIds["vikram.joshi@example.test"]]
  );

  // Create Submission 1 (Aarav) — needs manual marking on Q11 & Q12
  const att1 = (
    await query<{ id: string }>(
      `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, shuffle_seed, total_marks, tab_switches)
       VALUES ($1, $2, now() - interval '25 minutes', now() - interval '10 minutes', 'seed-aarav', 30, 1)
       RETURNING id`,
      [examId, candIds["aarav.sharma@example.test"]]
    )
  ).rows[0].id;

  const aaravAnswers: Array<[number, unknown]> = [
    [0, "b"],
    [1, ["a", "b", "c"]],
    [2, "b"],
    [3, "true"],
    [4, "b"],
    [5, "false"],
    [6, ["a", "b", "c"]],
    [7, "a"],
    [8, "c"],
    [9, "c"],
    [10, "A candidate can modify browser JavaScript or pause timers in DevTools, so the server must store deadlineAt and reject late writes."],
    [11, "Use pooled database connections with Neon, keep images small and cached, and avoid paid third-party email APIs by polling in-app status."],
  ];
  for (const [idx, val] of aaravAnswers) {
    await query(
      `INSERT INTO attempt_answers (attempt_id, question_id, value) VALUES ($1, $2, $3::jsonb)`,
      [att1, questionIds[idx], JSON.stringify(val)]
    );
  }
  await finalizeAttempt(att1, false);

  // Create Submission 2 (Meera) — already manually marked too
  const att2 = (
    await query<{ id: string }>(
      `INSERT INTO attempts (exam_id, candidate_id, started_at, deadline_at, shuffle_seed, total_marks, tab_switches)
       VALUES ($1, $2, now() - interval '40 minutes', now() - interval '25 minutes', 'seed-meera', 30, 0)
       RETURNING id`,
      [examId, candIds["meera.nair@example.test"]]
    )
  ).rows[0].id;

  const meeraAnswers: Array<[number, unknown, number | null, string | null]> = [
    [0, "b", null, null],
    [1, ["a", "b"], null, null],
    [2, "b", null, null],
    [3, "true", null, null],
    [4, "b", null, null],
    [5, "false", null, null],
    [6, ["a", "b", "c"], null, null],
    [7, "a", null, null],
    [8, "c", null, null],
    [9, "b", null, null],
    [10, "Client timers can be manipulated, so server-side deadlines ensure fairness for every candidate.", 5, "Clear and accurate."],
    [11, "Store small assets in Postgres or static bundles, apply rate limiting to prevent abuse, and monitor free-tier quotas.", 4, "Good practical points."],
  ];
  for (const [idx, val, manualMarks, comment] of meeraAnswers) {
    await query(
      `INSERT INTO attempt_answers (attempt_id, question_id, value, manual_marks, grader_comment)
       VALUES ($1, $2, $3::jsonb, $4, $5)`,
      [att2, questionIds[idx], JSON.stringify(val), manualMarks, comment]
    );
  }
  await finalizeAttempt(att2, false);

  console.log(`Seeded demo exam (${examId}) with 2 sections, 12 questions (1 image), 3 allowlist entries, 7 candidates, and 2 submissions.`);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(() => closePool());
