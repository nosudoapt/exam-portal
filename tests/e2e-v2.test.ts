import assert from "node:assert/strict";
import http from "node:http";
import { del, list } from "@vercel/blob";
import { loadEnv } from "../src/server/env.js";
loadEnv([".env.local", ".env"]);

import { createApp } from "../src/server/app.js";
import { closePool, query } from "../src/server/db.js";

class Client {
  private cookies = new Map<string, string>();
  constructor(private baseUrl: string) {}

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  async req<T = unknown>(
    method: string,
    urlPath: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ): Promise<{ status: number; headers: Headers; data: T; text: string; buffer: Buffer }> {
    const reqHeaders: Record<string, string> = { ...headers };
    const ch = this.cookieHeader();
    if (ch) reqHeaders["Cookie"] = ch;

    let reqBody: string | undefined;
    if (body !== undefined) {
      reqBody = typeof body === "string" ? body : JSON.stringify(body);
      if (typeof body !== "string" && !reqHeaders["Content-Type"]) {
        reqHeaders["Content-Type"] = "application/json";
      }
    }

    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      method,
      headers: reqHeaders,
      body: reqBody,
      redirect: "manual",
    });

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

    const arrBuf = await res.arrayBuffer();
    const buffer = Buffer.from(arrBuf);
    const text = buffer.toString("utf8");
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, headers: res.headers, data: data as T, text, buffer };
  }
}

function makePdfBuffer(sizeBytes: number, marker: string): Buffer {
  const header = Buffer.from(`%PDF-1.4\n%${marker}\n`, "utf8");
  const footer = Buffer.from("\n%%EOF\n", "utf8");
  const padLen = Math.max(0, sizeBytes - header.length - footer.length);
  const pad = Buffer.alloc(padLen, 0x20); // spaces
  return Buffer.concat([header, pad, footer]);
}

async function run() {
  const adminPassword = process.env.EXAM_ADMIN_PASSWORD;
  if (!adminPassword) {
    throw new Error("EXAM_ADMIN_PASSWORD env var is required");
  }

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
    if (!addr || typeof addr === "string") throw new Error("Failed to bind port");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }

  console.log(`Running v2 E2E against ${baseUrl} (runId=${runId})`);

  const createdEmails: string[] = [];
  const blobUrlsToClean: string[] = [];
  const results: string[] = [];
  const pass = (name: string, detail: string) => {
    results.push(`${name}: ${detail}`);
    console.log(`  [PASS] ${name}: ${detail}`);
  };

  try {
    const anon = new Client(baseUrl);
    const admin = new Client(baseUrl);

    // 1. Public exam is Mock 4 Chemistry (180 min, 70 marks, 33 questions, rollNumber required)
    const pub = await anon.req<{
      id: string;
      title: string;
      durationMinutes: number;
      questionCount: number;
      totalMarks: number;
      requireAnswerSheet: boolean;
      answerSheetGraceMinutes: number;
      answerSheetMaxBytes: number;
      registrationFields: Array<{ key: string; required: boolean }>;
      headerLines: string[];
    }>("GET", "/api/public/exam");
    assert.equal(pub.status, 200);
    assert.equal(pub.data.title, "Mock 4 chemistry series by Himanshu Sir");
    assert.equal(pub.data.durationMinutes, 180);
    assert.equal(pub.data.questionCount, 33);
    assert.equal(pub.data.totalMarks, 70);
    assert.equal(pub.data.requireAnswerSheet, true);
    assert.equal(pub.data.answerSheetGraceMinutes, 10);
    assert.equal(pub.data.answerSheetMaxBytes, 10485760);
    assert.ok(pub.data.registrationFields.some((f) => f.key === "rollNumber" && f.required));
    pass("Public Exam (Mock 4)", `${pub.data.questionCount} questions, ${pub.data.totalMarks} marks, 180m, rollNumber required`);

    // 2. Admin login
    const login = await admin.req("POST", "/api/admin/login", {
      email: "admin@examportal.local",
      password: adminPassword,
    });
    assert.equal(login.status, 200);

    // 3. Register missing roll number -> 400 invalid_field
    const cand1 = new Client(baseUrl);
    const email1 = `e2e-v2-main-${runId}@example.test`;
    createdEmails.push(email1);

    const missingRoll = await cand1.req<{ error: string; field: string }>("POST", "/api/candidates/register", {
      name: "V2 Chemistry Candidate",
      email: email1,
      phone: "+919876543211",
      extra: {},
    });
    assert.equal(missingRoll.status, 400);
    assert.equal(missingRoll.data.error, "invalid_field");
    assert.equal(missingRoll.data.field, "rollNumber");

    // Register WITH roll number -> 201 pending
    const reg1 = await cand1.req<{ candidate: { id: string; status: string; extra: Record<string, string> }; accessCode: string }>(
      "POST",
      "/api/candidates/register",
      {
        name: "V2 Chemistry Candidate",
        email: email1,
        phone: "+919876543211",
        extra: { rollNumber: `ROLL-${runId}` },
      }
    );
    assert.equal(reg1.status, 201);
    assert.equal(reg1.data.candidate.status, "pending");
    assert.equal(reg1.data.candidate.extra.rollNumber, `ROLL-${runId}`);
    pass("Registration Roll Number Validation", `400 invalid_field without rollNumber; 201 with ROLL-${runId}`);

    // Approve candidate
    const approve = await admin.req("POST", "/api/admin/candidates/decision", {
      ids: [reg1.data.candidate.id],
      decision: "approve",
    });
    assert.equal(approve.status, 200);

    // 4. Start exam & answer Section A MCQs (12 correct, 4 wrong -> auto score 12/16)
    const started = await cand1.req<{
      attempt: { id: string; deadlineAt: string; uploadDeadlineAt: string };
      sections: Array<{ id: string; title: string; banner?: string | null }>;
      questions: Array<{ id: string; number: number | null; type: string; marks: number }>;
    }>("POST", "/api/attempts/start", {});
    assert.equal(started.status, 200);
    assert.ok(new Date(started.data.attempt.uploadDeadlineAt).getTime() > new Date(started.data.attempt.deadlineAt).getTime());

    const mcqs = started.data.questions.filter((q) => q.type === "multiple_choice");
    const written = started.data.questions.filter((q) => q.type === "written");
    assert.equal(mcqs.length, 16);
    assert.equal(written.length, 17);

    // Fetch correct answers via admin endpoint so we answer exactly 12 right, 4 wrong
    const adminQs = await admin.req<{ questions: Array<{ id: string; correctAnswer: string | null }> }>(
      "GET",
      `/api/admin/exams/${pub.data.id}/questions`
    );
    const correctMap = new Map(adminQs.data.questions.map((q) => [q.id, q.correctAnswer]));

    for (let i = 0; i < mcqs.length; i++) {
      const q = mcqs[i];
      const corr = correctMap.get(q.id) || "a";
      const ans = i < 12 ? corr : corr === "a" ? "b" : "a";
      const sv = await cand1.req("PUT", `/api/attempts/current/answers/${q.id}`, { value: ans });
      assert.equal(sv.status, 200);
    }
    pass("Section A MCQs Autosaved", "12 correct, 4 wrong");

    // 5. Submit before uploading required answer sheet -> 409 answer_sheet_required
    const subNoSheet = await cand1.req<{ error: string }>("POST", "/api/attempts/current/submit", { auto: false });
    assert.equal(subNoSheet.status, 409);
    assert.equal(subNoSheet.data.error, "answer_sheet_required");
    pass("Required Answer Sheet Enforced", "409 answer_sheet_required before upload");

    // 6. Upload ~6 MB PDF via real direct client-upload flow (upload-url -> PUT to Vercel Blob -> complete)
    const pdf6Mb = makePdfBuffer(6 * 1024 * 1024 + 120_000, `E2E-6MB-${runId}`);
    const upUrl1 = await cand1.req<{ uploadUrl: string; method: string; headers: Record<string, string>; key: string }>(
      "POST",
      "/api/attempts/current/answer-sheet/upload-url",
      { filename: "mock4-6mb-scan.pdf", contentType: "application/pdf", sizeBytes: pdf6Mb.length }
    );
    assert.equal(upUrl1.status, 200);
    assert.equal(upUrl1.data.method, "PUT");

    const put1 = await fetch(upUrl1.data.uploadUrl, {
      method: "PUT",
      headers: upUrl1.data.headers,
      body: pdf6Mb,
    });
    assert.equal(put1.status, 200, `Direct Blob PUT 6MB failed: ${put1.status}`);
    const put1Json = (await put1.json()) as { url: string };
    blobUrlsToClean.push(put1Json.url);

    const comp1 = await cand1.req<{ id: string; sizeBytes: number; contentType: string; filename: string }>(
      "POST",
      "/api/attempts/current/answer-sheet/complete",
      { key: upUrl1.data.key, filename: "mock4-6mb-scan.pdf" }
    );
    assert.equal(comp1.status, 200);
    assert.equal(comp1.data.sizeBytes, pdf6Mb.length);
    assert.equal(comp1.data.contentType, "application/pdf");
    pass("6 MB Direct Blob Client Upload", `uploaded & verified ${(comp1.data.sizeBytes / (1024 * 1024)).toFixed(2)} MB PDF`);

    // 7. Replace sheet with a second PDF and verify old 6 MB blob is deleted
    const pdf2 = makePdfBuffer(95_000, `E2E-REPLACED-${runId}`);
    const upUrl2 = await cand1.req<{ uploadUrl: string; headers: Record<string, string>; key: string }>(
      "POST",
      "/api/attempts/current/answer-sheet/upload-url",
      { filename: "mock4-final.pdf", contentType: "application/pdf", sizeBytes: pdf2.length }
    );
    assert.equal(upUrl2.status, 200);
    const put2 = await fetch(upUrl2.data.uploadUrl, { method: "PUT", headers: upUrl2.data.headers, body: pdf2 });
    assert.equal(put2.status, 200);
    const put2Json = (await put2.json()) as { url: string };
    blobUrlsToClean.push(put2Json.url);

    const comp2 = await cand1.req<{ sizeBytes: number; filename: string }>(
      "POST",
      "/api/attempts/current/answer-sheet/complete",
      { key: upUrl2.data.key, filename: "mock4-final.pdf" }
    );
    assert.equal(comp2.status, 200);
    assert.equal(comp2.data.sizeBytes, pdf2.length);

    // Confirm old 6MB blob was deleted from private store (authoritative list check)
    let remaining = (await list({ prefix: upUrl1.data.key, token: process.env.BLOB_READ_WRITE_TOKEN! })).blobs;
    if (remaining.length > 0) {
      await new Promise((r) => setTimeout(r, 1500));
      remaining = (await list({ prefix: upUrl1.data.key, token: process.env.BLOB_READ_WRITE_TOKEN! })).blobs;
    }
    assert.equal(remaining.length, 0, "Old replaced blob should be deleted");
    pass("Answer Sheet Replacement", "replaced with 95 KB PDF and deleted old 6 MB blob");

    // 8. Submit -> Section A auto-scored to 12/70
    const sub1 = await cand1.req<{ score: number; totalMarks: number; needsManualMarking: boolean; answerSheetMissing: boolean }>(
      "POST",
      "/api/attempts/current/submit",
      { auto: false }
    );
    assert.equal(sub1.status, 200);
    assert.equal(sub1.data.score, 12);
    assert.equal(sub1.data.totalMarks, 70);
    assert.equal(sub1.data.needsManualMarking, true);
    assert.equal(sub1.data.answerSheetMissing, false);
    pass("Submit & Section A Auto-Score", "score=12/70, needsManualMarking=true");

    // 9. Admin reviews submission, downloads & views answer sheet, manually marks Q17..Q33 (and verifies cap at 70)
    const detail = await admin.req<{
      candidate: { extra: Record<string, string> };
      answerSheet: { viewUrl: string; downloadUrl: string; filename: string } | null;
      sectionTotals: Array<{ title: string; score: number; max: number }>;
    }>("GET", `/api/admin/submissions/${started.data.attempt.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.candidate.extra.rollNumber, `ROLL-${runId}`);
    assert.ok(detail.data.answerSheet?.downloadUrl);

    // Unauthenticated access to answer-sheet proxy must be 401
    const unauthSheet = await anon.req("GET", detail.data.answerSheet!.downloadUrl);
    assert.equal(unauthSheet.status, 401);

    // Admin view (inline, SAMEORIGIN) and download (attachment, exact bytes)
    const viewRes = await admin.req("GET", detail.data.answerSheet!.viewUrl);
    assert.equal(viewRes.status, 200);
    assert.equal(viewRes.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.ok(viewRes.headers.get("content-disposition")?.startsWith("inline"));

    const dlRes = await admin.req("GET", detail.data.answerSheet!.downloadUrl);
    assert.equal(dlRes.status, 200);
    assert.ok(dlRes.headers.get("content-disposition")?.startsWith("attachment"));
    assert.equal(dlRes.buffer.length, pdf2.length);
    assert.ok(dlRes.buffer.equals(pdf2), "Downloaded PDF bytes must match uploaded file");
    pass("Admin Private Answer Sheet View & Download", `200 inline+attachment, exact ${pdf2.length} bytes, 401 unauth`);

    // Manually mark all 17 written questions (attempt over-marking Q17 with 99 -> clamped to 2!)
    let lastMarkScore = 12;
    for (let i = 0; i < written.length; i++) {
      const q = written[i];
      const give = i === 0 ? 99 : q.marks; // over-mark first written Q to verify clamping & 70 cap
      const mk = await admin.req<{ manualMarks: number; attemptScore: number; totalMarks: number; needsManualMarking: boolean }>(
        "PATCH",
        `/api/admin/submissions/${started.data.attempt.id}/marks`,
        { questionId: q.id, marks: give }
      );
      assert.equal(mk.status, 200);
      assert.equal(mk.data.manualMarks, q.marks, "Marks must be clamped to question max");
      lastMarkScore = mk.data.attemptScore;
    }
    assert.equal(lastMarkScore, 66, "12 MCQ + 54 full written = 66 (<= 70)");

    // CSV export includes roll number and section subtotal columns
    const csv = await admin.req<string>("GET", `/api/admin/submissions/export.csv?examId=${pub.data.id}`);
    assert.equal(csv.status, 200);
    assert.ok(csv.text.includes("roll_number"));
    assert.ok(csv.text.includes("Section A Score"));
    assert.ok(csv.text.includes(`ROLL-${runId}`));
    pass("Manual Marking + Score Cap + CSV Section Columns", "clamped over-mark to max, final score=66/70, CSV verified");

    // 10. Grace period: after deadlineAt but before uploadDeadlineAt -> MCQ rejected 409 attempt_expired, upload & submit ACCEPTED!
    const candGrace = new Client(baseUrl);
    const email2 = `e2e-v2-grace-${runId}@example.test`;
    createdEmails.push(email2);
    const reg2 = await candGrace.req<{ candidate: { id: string } }>("POST", "/api/candidates/register", {
      name: "V2 Grace Candidate",
      email: email2,
      phone: "+919876543212",
      extra: { rollNumber: `GRACE-${runId}` },
    });
    assert.equal(reg2.status, 201);
    await admin.req("POST", "/api/admin/candidates/decision", { ids: [reg2.data.candidate.id], decision: "approve" });
    const start2 = await candGrace.req<{ attempt: { id: string } }>("POST", "/api/attempts/start", {});
    assert.equal(start2.status, 200);

    // Move deadline_at into the past (-1 min), keep upload_deadline_at in the future (+9 min)
    await query(
      `UPDATE attempts SET deadline_at = now() - interval '1 minute', upload_deadline_at = now() + interval '9 minutes' WHERE id = $1`,
      [start2.data.attempt.id]
    );

    const lateMcq = await candGrace.req<{ error: string }>("PUT", `/api/attempts/current/answers/${mcqs[0].id}`, { value: "a" });
    assert.equal(lateMcq.status, 409);
    assert.equal(lateMcq.data.error, "attempt_expired");

    const gracePdf = makePdfBuffer(32_000, `E2E-GRACE-${runId}`);
    const gUrl = await candGrace.req<{ uploadUrl: string; headers: Record<string, string>; key: string }>(
      "POST",
      "/api/attempts/current/answer-sheet/upload-url",
      { filename: "grace-sheet.pdf", contentType: "application/pdf", sizeBytes: gracePdf.length }
    );
    assert.equal(gUrl.status, 200);
    const gPut = await fetch(gUrl.data.uploadUrl, { method: "PUT", headers: gUrl.data.headers, body: gracePdf });
    assert.equal(gPut.status, 200);
    const gPutJson = (await gPut.json()) as { url: string };
    blobUrlsToClean.push(gPutJson.url);

    const gComp = await candGrace.req("POST", "/api/attempts/current/answer-sheet/complete", {
      key: gUrl.data.key,
      filename: "grace-sheet.pdf",
    });
    assert.equal(gComp.status, 200);

    const gSub = await candGrace.req<{ answerSheetMissing: boolean }>("POST", "/api/attempts/current/submit", { auto: false });
    assert.equal(gSub.status, 200);
    assert.equal(gSub.data.answerSheetMissing, false);
    pass("Upload Grace Period", "MCQ rejected 409 attempt_expired after deadline; upload & submit succeeded during grace");

    // Log out admin verification session
    await admin.req("POST", "/api/admin/logout");
    console.log(`\nALL ${results.length} V2 E2E SCENARIOS PASSED!`);
  } finally {
    // Cleanup all test DB rows and test Blobs
    try {
      if (blobUrlsToClean.length > 0 && process.env.BLOB_READ_WRITE_TOKEN) {
        await del(blobUrlsToClean, { token: process.env.BLOB_READ_WRITE_TOKEN }).catch(() => {});
      }
      if (createdEmails.length > 0) {
        await query(`DELETE FROM access_requests WHERE email = ANY($1::text[])`, [createdEmails]);
      }
      await query(`DELETE FROM audit_logs WHERE metadata::text LIKE $1`, [`%${runId}%`]);
      await query(`DELETE FROM rate_limits`);
    } catch (err) {
      console.error("Cleanup warning:", err);
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await closePool();
  }
}

run().catch((err) => {
  console.error("V2 E2E FAILED:", err);
  process.exit(1);
});
