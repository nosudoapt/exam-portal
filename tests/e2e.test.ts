import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { loadEnv } from "../src/server/env.js";
loadEnv([".env.local", ".env"]);

import { createApp } from "../src/server/app.js";
import { closePool, query } from "../src/server/db.js";

function readAdminCreds(): { email: string; password: string } {
  const text = fs.readFileSync(path.resolve("ADMIN_CREDENTIALS.txt"), "utf8");
  const email = text.match(/^Email:\s*(.+)$/m)?.[1]?.trim();
  const password = text.match(/^Password:\s*(.+)$/m)?.[1]?.trim();
  if (!email || !password) throw new Error("Missing credentials in ADMIN_CREDENTIALS.txt");
  return { email, password };
}

class Client {
  private cookies = new Map<string, string>();
  constructor(private baseUrl: string, private extraHeaders: Record<string, string> = {}) {}

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async req<T = unknown>(
    method: string,
    urlPath: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ): Promise<{ status: number; headers: Headers; data: T; text: string }> {
    const reqHeaders: Record<string, string> = {
      ...this.extraHeaders,
      ...headers,
    };
    const ch = this.cookieHeader();
    if (ch) reqHeaders["Cookie"] = ch;

    let reqBody: string | undefined;
    if (body !== undefined) {
      if (typeof body === "string") {
        reqBody = body;
      } else {
        reqBody = JSON.stringify(body);
        if (!reqHeaders["Content-Type"]) reqHeaders["Content-Type"] = "application/json";
      }
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: reqBody,
      redirect: "manual",
    });

    // Capture Set-Cookie headers
    const setCookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const pair = sc.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq > 0) {
        const k = pair.slice(0, eq).trim();
        const v = pair.slice(eq + 1).trim();
        if (v === "") this.cookies.delete(k);
        else this.cookies.set(k, v);
      }
    }

    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, headers: res.headers, data: data as T, text };
  }
}

async function run() {
  const runId = Date.now().toString(36);
  const externalBaseUrl = process.env.BASE_URL?.replace(/\/$/, "");
  let server: http.Server | null = null;
  let baseUrl = externalBaseUrl || "";

  if (!baseUrl) {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind local port");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }

  console.log(`Running E2E against ${baseUrl} (runId=${runId})`);

  const createdEmails: string[] = [];
  const createdExamIds: string[] = [];
  const createdImageIds: string[] = [];
  const results: Array<{ name: string; pass: boolean; detail: string }> = [];

  const record = (name: string, detail: string) => {
    results.push({ name, pass: true, detail });
    console.log(`  [PASS] ${name}: ${detail}`);
  };

  try {
    const anon = new Client(baseUrl);
    const admin = new Client(baseUrl);
    const { email: adminEmail, password: adminPassword } = readAdminCreds();

    // 1. Health + Security headers (+ root HTML if testing external production URL)
    const health = await anon.req<{ ok: boolean; db: string; region: string }>("GET", "/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.db, "ok");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    if (externalBaseUrl) {
      const root = await anon.req<string>("GET", "/");
      assert.equal(root.status, 200, "Root / must return 200 unauthenticated (SSO off)");
      assert.ok(root.text.includes("<div id=\"root\">"), "Root HTML should serve React app");
    }
    record("Health & Security Headers", `db=ok, region=${health.data.region}`);

    // 2. Public exam + image endpoint
    const pubExam = await anon.req<{ id: string; title: string; questionCount: number; totalMarks: number }>("GET", "/api/public/exam");
    assert.equal(pubExam.status, 200);
    assert.ok(pubExam.data.questionCount >= 10, "Demo exam should have >=10 questions");
    record("Public Exam", `"${pubExam.data.title}" (${pubExam.data.questionCount} questions, ${pubExam.data.totalMarks} marks)`);

    // 3. Admin login + seeded overview
    const loginRes = await admin.req<{ admin: { email: string } }>("POST", "/api/admin/login", {
      email: adminEmail,
      password: adminPassword,
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.admin.email, adminEmail);
    const ovRes = await admin.req<{ pending: number; allowlistCount: number }>("GET", "/api/admin/overview");
    assert.equal(ovRes.status, 200);
    record("Admin Login & Overview", `pending=${ovRes.data.pending}, allowlist=${ovRes.data.allowlistCount}`);

    // 4. Full candidate lifecycle: register -> pending -> admin approve -> start -> autosave -> tab event -> submit -> score -> manual mark -> CSV export
    const cand1 = new Client(baseUrl);
    const email1 = `e2e-flow-${runId}@example.test`;
    createdEmails.push(email1);

    // Invalid phone rejected
    const badPhone = await cand1.req<{ error: string }>("POST", "/api/candidates/register", {
      name: "Test Flow",
      email: email1,
      phone: "12345",
    });
    assert.equal(badPhone.status, 400);

    // Valid Indian phone accepted
    const reg1 = await cand1.req<{ candidate: { id: string; status: string }; accessCode: string; token: string }>(
      "POST",
      "/api/candidates/register",
      { name: "E2E Flow Candidate", email: email1, phone: "+91 98765 43210" }
    );
    assert.equal(reg1.status, 201);
    assert.equal(reg1.data.candidate.status, "pending");
    assert.equal(reg1.data.accessCode.length, 6);

    // Duplicate registration returns 409 email_exists
    const dupReg = await cand1.req<{ error: string }>("POST", "/api/candidates/register", {
      name: "E2E Flow Candidate",
      email: email1,
      phone: "+919876543210",
    });
    assert.equal(dupReg.status, 409);
    assert.equal(dupReg.data.error, "email_exists");

    // Cannot start while pending
    const startPending = await cand1.req<{ error: string }>("POST", "/api/attempts/start", {});
    assert.equal(startPending.status, 403);
    assert.equal(startPending.data.error, "not_approved");

    // Admin approves candidate
    const decRes = await admin.req<{ updated: number }>("POST", "/api/admin/candidates/decision", {
      ids: [reg1.data.candidate.id],
      decision: "approve",
    });
    assert.equal(decRes.status, 200);
    assert.equal(decRes.data.updated, 1);

    // Candidate polls /me -> approved, accessCode is null (stored hashed)
    const me1 = await cand1.req<{ status: string; accessCode: string | null }>("GET", "/api/candidates/me");
    assert.equal(me1.status, 200);
    assert.equal(me1.data.status, "approved");
    assert.equal(me1.data.accessCode, null);

    // Start exam
    const started = await cand1.req<{
      attempt: { id: string; startedAt: string; deadlineAt: string };
      sections: Array<{ id: string; title: string }>;
      questions: Array<{ id: string; type: string; imageUrl?: string | null; correctAnswer?: unknown }>;
    }>("POST", "/api/attempts/start", {});
    assert.equal(started.status, 200);
    assert.ok(started.data.sections.length >= 2);
    assert.ok(started.data.questions.length >= 10);
    // Ensure correctAnswer is NEVER leaked to candidate
    for (const q of started.data.questions) {
      assert.equal("correctAnswer" in q, false, "correctAnswer must not be sent to candidate");
    }

    // Verify image question serves 200
    const imgQ = started.data.questions.find((q) => q.imageUrl);
    assert.ok(imgQ?.imageUrl, "Seeded exam must have an image question");
    const imgRes = await anon.req("GET", imgQ.imageUrl!);
    assert.equal(imgRes.status, 200);

    // Autosave answers for first few questions (Q1=b, Q2=[a,b,c], Q4=true, Q11=short text)
    const q1 = started.data.questions[0];
    const q2 = started.data.questions[1];
    const qShort = started.data.questions.find((q) => q.type === "short_answer")!;
    assert.equal((await cand1.req("PUT", `/api/attempts/current/answers/${q1.id}`, { value: "b" })).status, 200);
    assert.equal((await cand1.req("PUT", `/api/attempts/current/answers/${q2.id}`, { value: ["a", "b", "c"], flagged: true })).status, 200);
    assert.equal((await cand1.req("PUT", `/api/attempts/current/answers/${qShort.id}`, { value: "Server enforces deadline." })).status, 200);

    // Log tab_hidden event
    const evRes = await cand1.req<{ tabSwitches: number }>("POST", "/api/attempts/current/events", { type: "tab_hidden" });
    assert.equal(evRes.status, 200);
    assert.equal(evRes.data.tabSwitches, 1);

    // Submit exam
    const subRes = await cand1.req<{ submittedAt: string; score: number; totalMarks: number; needsManualMarking: boolean }>(
      "POST",
      "/api/attempts/current/submit",
      { auto: false }
    );
    assert.equal(subRes.status, 200);
    assert.equal(subRes.data.score, 5, "Q1 (2) + Q2 (3) should auto-grade to 5");
    assert.equal(subRes.data.needsManualMarking, true);

    // Admin manually marks Q11 (+4 marks -> total score becomes 9)
    const markRes = await admin.req<{ attemptScore: number }>(
      "PATCH",
      `/api/admin/submissions/${started.data.attempt.id}/marks`,
      { questionId: qShort.id, marks: 4, comment: "Good answer" }
    );
    assert.equal(markRes.status, 200);
    assert.equal(markRes.data.attemptScore, 9);

    // CSV export includes this candidate
    const csvRes = await admin.req<string>("GET", "/api/admin/submissions/export.csv");
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes(email1));

    record("Full Lifecycle + Grading + Manual Marking + CSV Export", `autoScore=5 -> manualScore=9, tabSwitches=1`);

    // 5. Second attempt blocked
    const secondStart = await cand1.req<{ error: string }>("POST", "/api/attempts/start", {});
    assert.equal(secondStart.status, 409);
    assert.equal(secondStart.data.error, "already_submitted");
    record("Second Attempt Blocked", "409 already_submitted");

    // 6. Resume on new session with email + code (and email alone rejected)
    const freshDevice = new Client(baseUrl);
    const badResume = await freshDevice.req<{ error: string }>("POST", "/api/candidates/resume", {
      email: email1,
      accessCode: "",
    });
    assert.equal(badResume.status, 401);
    assert.equal(badResume.data.error, "invalid_credentials");

    const wrongCode = await freshDevice.req<{ error: string }>("POST", "/api/candidates/resume", {
      email: email1,
      accessCode: "ZZZZZZ",
    });
    assert.equal(wrongCode.status, 401);

    const okResume = await freshDevice.req<{ candidate: { id: string; status: string }; token: string }>(
      "POST",
      "/api/candidates/resume",
      { email: email1, accessCode: reg1.data.accessCode }
    );
    assert.equal(okResume.status, 200);
    assert.equal(okResume.data.candidate.id, reg1.data.candidate.id);
    assert.equal(okResume.data.candidate.status, "submitted");
    record("Resume with Email + Code (Email-Alone Rejected)", "401 on blank/wrong code, 200 on valid code");

    // 7. Allowlist auto-approve (both pre-listed and retroactively approving pending)
    const allowEmail = `e2e-allow-${runId}@example.test`;
    createdEmails.push(allowEmail);
    const addAl = await admin.req<{ added: number }>("POST", "/api/admin/allowlist", {
      emails: [allowEmail],
      note: "E2E test",
    });
    assert.equal(addAl.status, 200);
    assert.equal(addAl.data.added, 1);

    const candAllow = new Client(baseUrl);
    const regAllow = await candAllow.req<{ candidate: { status: string } }>("POST", "/api/candidates/register", {
      name: "E2E Allowlisted",
      email: allowEmail,
      phone: "+14155552671", // International E.164 test!
    });
    assert.equal(regAllow.status, 201);
    assert.equal(regAllow.data.candidate.status, "approved");
    record("Allowlist Auto-Approve + International E.164 Phone", "instant approved status");

    // 8. Timeout auto-submit (manipulate deadline_at in DB to past, verify answer rejected & lazy finalized)
    const candTimeout = new Client(baseUrl);
    const timeoutEmail = `e2e-timeout-${runId}@example.test`;
    createdEmails.push(timeoutEmail);
    await admin.req("POST", "/api/admin/allowlist", { emails: [timeoutEmail] });
    const regTo = await candTimeout.req<{ candidate: { id: string } }>("POST", "/api/candidates/register", {
      name: "E2E Timeout",
      email: timeoutEmail,
      phone: "9876501234", // Bare 10-digit Indian phone test
    });
    assert.equal(regTo.status, 201);
    const startTo = await candTimeout.req<{ attempt: { id: string }; questions: Array<{ id: string }> }>(
      "POST",
      "/api/attempts/start",
      {}
    );
    assert.equal(startTo.status, 200);
    // Backdate deadline in Postgres to simulate timeout
    await query(`UPDATE attempts SET deadline_at = now() - interval '5 seconds' WHERE id = $1`, [
      startTo.data.attempt.id,
    ]);
    const lateSave = await candTimeout.req<{ error: string }>(
      "PUT",
      `/api/attempts/current/answers/${startTo.data.questions[0].id}`,
      { value: "b" }
    );
    assert.equal(lateSave.status, 409);
    assert.equal(lateSave.data.error, "attempt_closed");

    const meTo = await candTimeout.req<{ status: string; attempt?: { autoSubmitted?: boolean } }>(
      "GET",
      "/api/candidates/me"
    );
    assert.equal(meTo.status, 200);
    assert.equal(meTo.data.status, "submitted");
    assert.equal(meTo.data.attempt?.autoSubmitted, true);
    record("Server Timeout Auto-Submit", "late write rejected 409 attempt_closed, attempt autoSubmitted=true");

    // 9. Admin Exams CRUD + CSV question import + bytea upload
    const newExam = await admin.req<{ exam: { id: string } }>("POST", "/api/admin/exams", {
      title: `E2E Temp Exam ${runId}`,
      durationMinutes: 10,
      published: false,
    });
    assert.equal(newExam.status, 201);
    createdExamIds.push(newExam.data.exam.id);

    const csvImport = await admin.req<{ imported: number }>(
      "POST",
      `/api/admin/exams/${newExam.data.exam.id}/questions/import`,
      {
        csv: [
          "section,type,prompt,helpText,options,correctAnswer,marks,required",
          "Part 1,multiple_choice,2 + 2 = ?,Basic math,3|4|5,4,2,true",
          "Part 1,true_false,Water boils at 100C at sea level.,,True|False,true,1,true",
        ].join("\n"),
      }
    );
    assert.equal(csvImport.status, 200);
    assert.equal(csvImport.data.imported, 2);

    const tinySvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>').toString("base64");
    const upRes = await admin.req<{ id: string; url: string }>("POST", "/api/admin/uploads", {
      filename: "tiny.svg",
      contentType: "image/svg+xml",
      dataBase64: tinySvg,
    });
    assert.equal(upRes.status, 201);
    createdImageIds.push(upRes.data.id);
    assert.equal((await anon.req("GET", upRes.data.url)).status, 200);
    record("Admin Exams CRUD + CSV Import + Image Upload", "imported=2, image bytea served 200");

    // 10. Rate limit triggers 429 on repeated resume attempts
    const rlClient = new Client(baseUrl);
    let hit429 = false;
    for (let i = 0; i < 18; i++) {
      const r = await rlClient.req<{ error: string }>("POST", "/api/candidates/resume", {
        email: `e2e-rl-${runId}@example.test`,
        accessCode: "BAD123",
      });
      if (r.status === 429 && r.data.error === "rate_limited") {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, "Rate limit must trigger 429 rate_limited");
    record("Rate Limiting", "triggered 429 rate_limited within 18 rapid resume requests");

    console.log(`\nALL ${results.length} E2E SCENARIOS PASSED!`);
  } finally {
    // Cleanup E2E test records so live admin stays clean
    try {
      if (createdEmails.length > 0) {
        await query(`DELETE FROM access_requests WHERE email = ANY($1::text[])`, [createdEmails]);
        await query(`DELETE FROM allowlist_entries WHERE email = ANY($1::text[])`, [createdEmails]);
      }
      if (createdExamIds.length > 0) {
        await query(`DELETE FROM exams WHERE id = ANY($1::uuid[])`, [createdExamIds]);
      }
      if (createdImageIds.length > 0) {
        await query(`DELETE FROM images WHERE id = ANY($1::uuid[])`, [createdImageIds]);
      }
      // Clear rate_limits table so test IP isn't locked out for real users
      await query(`DELETE FROM rate_limits`);
      await query(`DELETE FROM audit_logs WHERE metadata::text LIKE $1`, [`%${runId}%`]);
    } catch (cleanErr) {
      console.error("Cleanup warning:", cleanErr);
    }

    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await closePool();
  }
}

run().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
