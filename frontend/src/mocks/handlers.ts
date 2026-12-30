import { http, HttpResponse } from "msw";
import type {
  AdminExam,
  AdminQuestion,
  AllowlistEntry,
  AnswerSheet,
  AnswerValue,
  AttemptEventRequest,
  Candidate,
  CandidateDecisionRequest,
  CreateQuestionRequest,
  ExamSection,
  ManualMarkRequest,
  RegisterRequest,
  ResumeRequest,
  SaveAnswerRequest,
  SectionTotal,
  SubmissionAnswerDetail,
  SubmissionDetail,
  SubmissionSummary,
  UploadUrlRequest,
} from "@/lib/contract";
import { isValidEmail } from "@/lib/utils";
import {
  INITIAL_ACTIVITY,
  INITIAL_ALLOWLIST,
  INITIAL_ATTEMPTS,
  INITIAL_CANDIDATES,
  INITIAL_EXAM,
  INITIAL_QUESTIONS,
  INITIAL_SECTIONS,
  SAMPLE_ANSWER_SHEET_PDF,
  type MockAttempt,
  type MockCandidateRecord,
} from "./seed";

const exams: AdminExam[] = [structuredClone(INITIAL_EXAM)];
const sectionsByExam: Record<string, ExamSection[]> = structuredClone(INITIAL_SECTIONS);
const questionsByExam: Record<string, AdminQuestion[]> = structuredClone(INITIAL_QUESTIONS);
const candidates: MockCandidateRecord[] = structuredClone(INITIAL_CANDIDATES);
const attempts: MockAttempt[] = structuredClone(INITIAL_ATTEMPTS);
const allowlist: AllowlistEntry[] = structuredClone(INITIAL_ALLOWLIST);
const activity = structuredClone(INITIAL_ACTIVITY);

const uploadedImages = new Map<string, { contentType: string; body: ArrayBuffer | string }>();
const pendingSheetMeta = new Map<
  string,
  { attemptId: string; filename: string; contentType: string; sizeBytes: number }
>();
const storedSheets = new Map<
  string,
  { filename: string; contentType: string; body: ArrayBuffer | string }
>([
  [
    "sheet-kabir-1",
    {
      filename: "CHEM-2026-014-Mock4-AnswerSheet.pdf",
      contentType: "application/pdf",
      body: SAMPLE_ANSWER_SHEET_PDF,
    },
  ],
]);

function getActiveCandidateId(): string | null {
  try {
    return localStorage.getItem("ep_mock_candidate_id");
  } catch {
    return null;
  }
}
function setActiveCandidateId(id: string | null) {
  try {
    if (id) localStorage.setItem("ep_mock_candidate_id", id);
    else localStorage.removeItem("ep_mock_candidate_id");
  } catch {
    /* ignore */
  }
}
function isAdminLoggedIn(): boolean {
  try {
    return localStorage.getItem("ep_mock_admin") === "1";
  } catch {
    return false;
  }
}
function setAdminLoggedIn(v: boolean) {
  try {
    if (v) localStorage.setItem("ep_mock_admin", "1");
    else localStorage.removeItem("ep_mock_admin");
  } catch {
    /* ignore */
  }
}

function getPublishedExam(): AdminExam {
  return exams.find((e) => e.published) || exams[0];
}

function recalcExamStats(examId: string) {
  const exam = exams.find((e) => e.id === examId);
  if (!exam) return;
  const qs = questionsByExam[examId] || [];
  exam.questionCount = qs.length;
  exam.totalMarks = qs.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);
  exam.updatedAt = new Date().toISOString();
}

function sanitizeCandidateForMe(c: MockCandidateRecord): Candidate {
  return {
    id: c.id,
    examId: c.examId,
    name: c.name,
    email: c.email,
    phone: c.phone,
    extra: c.extra ? { ...c.extra } : {},
    accessCode: null,
    status: c.status,
    rejectionReason: c.rejectionReason ?? null,
    createdAt: c.createdAt,
    attempt: c.attempt ?? null,
  };
}

function stripCorrect(q: AdminQuestion) {
  const { correctAnswer: _c, examId: _e, ...pub } = q;
  return pub;
}

function scoreQuestion(
  q: AdminQuestion,
  given: AnswerValue
): { autoMarks: number | null; needsManual: boolean } {
  if (q.type === "short_answer" || q.type === "paragraph" || q.type === "written") {
    return { autoMarks: null, needsManual: true };
  }
  if (given === null || given === undefined) return { autoMarks: 0, needsManual: false };
  if (q.type === "checkboxes") {
    const expected = Array.isArray(q.correctAnswer) ? [...q.correctAnswer].sort() : [];
    const actual = Array.isArray(given) ? [...given].sort() : [];
    const exact =
      expected.length === actual.length && expected.every((val, i) => val === actual[i]);
    return { autoMarks: exact ? q.marks : 0, needsManual: false };
  }
  const exact =
    typeof given === "string" &&
    typeof q.correctAnswer === "string" &&
    given === q.correctAnswer;
  return { autoMarks: exact ? q.marks : 0, needsManual: false };
}

function computeSubmissionDetail(att: MockAttempt): SubmissionDetail {
  const cand = candidates.find((c) => c.id === att.candidateId)!;
  const exam = exams.find((e) => e.id === att.examId) || getPublishedExam();
  const qs = questionsByExam[att.examId] || [];
  const secs = sectionsByExam[att.examId] || [];

  let totalScore = 0;
  let totalMarks = 0;
  let needsManualMarking = false;

  const secScoreMap = new Map<string, { title: string; score: number; max: number }>();
  for (const s of secs) {
    secScoreMap.set(s.id, { title: s.title, score: 0, max: 0 });
  }

  const answerDetails: SubmissionAnswerDetail[] = qs.map((q, idx) => {
    totalMarks += q.marks;
    const given = att.answers[q.id] ?? null;
    const { autoMarks, needsManual } = scoreQuestion(q, given);
    const manual = att.manualMarks[q.id];
    const finalMarks = needsManual ? (manual ? manual.marks : 0) : (autoMarks ?? 0);
    if (needsManual && !manual) needsManualMarking = true;
    totalScore += finalMarks;

    if (q.sectionId && secScoreMap.has(q.sectionId)) {
      const bucket = secScoreMap.get(q.sectionId)!;
      bucket.score += finalMarks;
      bucket.max += q.marks;
    }

    return {
      questionId: q.id,
      sectionId: q.sectionId ?? null,
      position: idx,
      number: q.number ?? idx + 1,
      type: q.type,
      prompt: q.prompt,
      imageUrl: q.imageUrl ?? null,
      options: q.options,
      parts: q.parts,
      alternatives: q.alternatives,
      marksPossible: q.marks,
      maxMarks: q.marks,
      correctAnswer: q.correctAnswer ?? null,
      candidateValue: given,
      flagged: att.flagged.includes(q.id),
      autoMarks,
      manualMarks: manual ? manual.marks : null,
      finalMarks,
      needsManualMarking: needsManual && !manual,
      graderComment: manual?.comment ?? null,
    };
  });

  const sectionTotals: SectionTotal[] = secs.map((s) => {
    const b = secScoreMap.get(s.id) || { title: s.title, score: 0, max: 0 };
    return { sectionId: s.id, title: b.title, score: b.score, max: b.max };
  });

  const tabSwitches = att.events.filter((e) => e.type === "tab_hidden").length;

  return {
    attemptId: att.id,
    examId: att.examId,
    examTitle: exam.title,
    candidate: {
      id: cand.id,
      name: cand.name,
      email: cand.email,
      phone: cand.phone,
      extra: cand.extra ? { ...cand.extra } : {},
    },
    startedAt: att.startedAt,
    submittedAt: att.submittedAt,
    autoSubmitted: att.autoSubmitted,
    score: totalScore,
    totalMarks,
    tabSwitches,
    needsManualMarking,
    answerSheet: att.answerSheet,
    sectionTotals,
    events: att.events,
    answers: answerDetails,
  };
}

function requireAdmin() {
  if (!isAdminLoggedIn()) {
    return HttpResponse.json(
      { error: "unauthorized", message: "Admin authentication required." },
      { status: 401 }
    );
  }
  return null;
}

export const handlers = [
  // Same-origin proxy answer sheet viewer/download (mock mode)
  http.get("/api/admin/submissions/:attemptId/answer-sheet", ({ params, request }) => {
    const url = new URL(request.url);
    const isDownload = url.searchParams.get("download") === "1";
    const attId = String(params.attemptId);
    const att = attempts.find((a) => a.id === attId);
    const sheet =
      (att?.answerSheet?.id ? storedSheets.get(att.answerSheet.id) : undefined) ||
      Array.from(storedSheets.values())[0];
    if (!sheet) return new HttpResponse("Not found", { status: 404 });
    return new HttpResponse(sheet.body, {
      status: 200,
      headers: {
        "Content-Type": sheet.contentType,
        "Content-Disposition": `${isDownload ? "attachment" : "inline"}; filename="${sheet.filename}"`,
      },
    });
  }),

  http.get("/api/admin/answer-sheets/:id/download", ({ params }) => {
    const sheet = storedSheets.get(String(params.id));
    if (!sheet) return new HttpResponse("Not found", { status: 404 });
    return new HttpResponse(sheet.body, {
      status: 200,
      headers: {
        "Content-Type": sheet.contentType,
        "Content-Disposition": `attachment; filename="${sheet.filename}"`,
      },
    });
  }),

  // Direct PUT target for mock presigned answer-sheet upload
  http.put("/api/mock-upload/:key", async ({ params, request }) => {
    const key = String(params.key);
    const meta = pendingSheetMeta.get(key);
    const buf = await request.arrayBuffer();
    storedSheets.set(key, {
      filename: meta?.filename || "answer-sheet.pdf",
      contentType: meta?.contentType || request.headers.get("content-type") || "application/pdf",
      body: buf,
    });
    return new HttpResponse(null, { status: 200 });
  }),

  http.get("/api/images/:id", ({ params }) => {
    const entry = uploadedImages.get(String(params.id));
    if (!entry) return new HttpResponse("Not found", { status: 404 });
    return new HttpResponse(entry.body, {
      status: 200,
      headers: { "Content-Type": entry.contentType },
    });
  }),

  http.get("/api/public/exam", () => {
    const exam = getPublishedExam();
    recalcExamStats(exam.id);
    return HttpResponse.json({
      id: exam.id,
      title: exam.title,
      description: exam.description,
      durationMinutes: exam.durationMinutes,
      questionCount: exam.questionCount,
      totalMarks: exam.totalMarks,
      instructions: exam.instructions,
      opensAt: exam.opensAt,
      closesAt: exam.closesAt,
      registrationOpen: exam.published,
      registrationFields: exam.registrationFields || [],
      headerLines: exam.headerLines || [],
      requireAnswerSheet: Boolean(exam.requireAnswerSheet),
      answerSheetGraceMinutes: exam.answerSheetGraceMinutes ?? 10,
      answerSheetMaxBytes: exam.answerSheetMaxBytes ?? 10485760,
      answerSheetAccept: exam.answerSheetAccept ?? [
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/heic",
        "image/webp",
      ],
    });
  }),

  http.post("/api/candidates/register", async ({ request }) => {
    const body = (await request.json()) as RegisterRequest;
    const exam = getPublishedExam();
    const email = (body.email || "").trim().toLowerCase();

    if (!exam.published) {
      return HttpResponse.json(
        { error: "registration_closed", message: "Registration is currently closed." },
        { status: 403 }
      );
    }

    // Validate v2 dynamic registrationFields
    const extra: Record<string, string> = {};
    for (const f of exam.registrationFields || []) {
      const rawVal = (body.extra?.[f.key] ?? "").trim();
      if (f.required && !rawVal) {
        return HttpResponse.json(
          { error: "invalid_field", field: f.key, message: `${f.label} is required.` },
          { status: 400 }
        );
      }
      if (f.maxLength && rawVal.length > f.maxLength) {
        return HttpResponse.json(
          {
            error: "invalid_field",
            field: f.key,
            message: `${f.label} must be at most ${f.maxLength} characters.`,
          },
          { status: 400 }
        );
      }
      if (f.pattern && rawVal && !new RegExp(f.pattern).test(rawVal)) {
        return HttpResponse.json(
          { error: "invalid_field", field: f.key, message: `${f.label} format is invalid.` },
          { status: 400 }
        );
      }
      if (rawVal) extra[f.key] = rawVal;
    }

    const onAllowlist = allowlist.some((a) => a.email === email);
    if (exam.requireAllowlist && !onAllowlist) {
      return HttpResponse.json(
        {
          error: "not_allowlisted",
          message: "This email address is not on the approved buyer allowlist.",
        },
        { status: 403 }
      );
    }

    if (candidates.some((c) => c.email.toLowerCase() === email)) {
      return HttpResponse.json(
        {
          error: "email_exists",
          message: "A registration already exists for this email. Use Resume instead.",
        },
        { status: 409 }
      );
    }

    const accessCode = `EXM${Math.floor(100 + Math.random() * 900)}`;
    const newCand: MockCandidateRecord = {
      id: `cand-${Date.now()}`,
      examId: exam.id,
      name: body.name.trim(),
      email,
      phone: body.phone.trim(),
      extra,
      accessCode,
      secretAccessCode: accessCode,
      status: exam.autoApprove || onAllowlist ? "approved" : "pending",
      createdAt: new Date().toISOString(),
      attempt: null,
    };

    candidates.unshift(newCand);
    setActiveCandidateId(newCand.id);
    activity.unshift({
      id: `act-${Date.now()}`,
      actorType: "candidate",
      actorId: newCand.id,
      action: "candidate.registered",
      targetType: "candidate",
      targetId: newCand.id,
      metadata: { name: newCand.name, ...extra },
      createdAt: new Date().toISOString(),
    });

    return HttpResponse.json(
      {
        candidate: { ...sanitizeCandidateForMe(newCand), accessCode },
        accessCode,
        token: `mock-token-${newCand.id}`,
      },
      { status: 201 }
    );
  }),

  http.post("/api/candidates/resume", async ({ request }) => {
    const body = (await request.json()) as ResumeRequest;
    const email = (body.email || "").trim().toLowerCase();
    const code = (body.accessCode || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const found = candidates.find(
      (c) =>
        c.email.toLowerCase() === email &&
        c.secretAccessCode.toUpperCase().replace(/[^A-Z0-9]/g, "") === code
    );
    if (!found) {
      return HttpResponse.json(
        { error: "invalid_credentials", message: "Email or access code did not match our records." },
        { status: 401 }
      );
    }
    setActiveCandidateId(found.id);
    return HttpResponse.json({
      candidate: { ...sanitizeCandidateForMe(found), accessCode: found.secretAccessCode },
      token: `mock-token-${found.id}`,
    });
  }),

  http.get("/api/candidates/me", () => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json(
        { error: "unauthorized", message: "No active candidate session." },
        { status: 401 }
      );
    }
    return HttpResponse.json(sanitizeCandidateForMe(cand));
  }),

  http.post("/api/attempts/start", () => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json({ error: "unauthorized", message: "Not authenticated." }, { status: 401 });
    }
    if (cand.status !== "approved" && cand.status !== "in_progress") {
      return HttpResponse.json(
        { error: "not_approved", message: "Your registration must be approved before starting." },
        { status: 403 }
      );
    }

    const exam = exams.find((e) => e.id === cand.examId) || getPublishedExam();
    let att = attempts.find((a) => a.candidateId === cand.id && !a.submittedAt);
    const nowIso = new Date().toISOString();

    if (!att) {
      const deadlineMs = Date.now() + exam.durationMinutes * 60_000;
      const graceMins = exam.requireAnswerSheet ? (exam.answerSheetGraceMinutes ?? 10) : 0;
      const deadlineIso = new Date(deadlineMs).toISOString();
      const uploadDeadlineIso = graceMins > 0 ? new Date(deadlineMs + graceMins * 60_000).toISOString() : null;
      att = {
        id: `att-${Date.now()}`,
        examId: exam.id,
        candidateId: cand.id,
        startedAt: nowIso,
        deadlineAt: deadlineIso,
        uploadDeadlineAt: uploadDeadlineIso,
        submittedAt: null,
        autoSubmitted: false,
        answers: {},
        flagged: [],
        answerSheet: null,
        events: [],
        manualMarks: {},
      };
      attempts.unshift(att);
      cand.status = "in_progress";
      cand.attempt = {
        id: att.id,
        startedAt: att.startedAt,
        deadlineAt: att.deadlineAt,
        uploadDeadlineAt: att.uploadDeadlineAt,
        submittedAt: null,
      };
    }

    return HttpResponse.json({
      attempt: {
        id: att.id,
        startedAt: att.startedAt,
        deadlineAt: att.deadlineAt,
        uploadDeadlineAt: att.uploadDeadlineAt,
        serverNow: nowIso,
      },
      sections: sectionsByExam[exam.id] || [],
      questions: (questionsByExam[exam.id] || []).map(stripCorrect),
    });
  }),

  http.get("/api/attempts/current", () => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json({ error: "unauthorized", message: "Not authenticated." }, { status: 401 });
    }
    const att = attempts.find((a) => a.candidateId === cand.id);
    if (!att) {
      return HttpResponse.json({ error: "not_found", message: "No active attempt." }, { status: 404 });
    }
    return HttpResponse.json({
      attempt: {
        id: att.id,
        startedAt: att.startedAt,
        deadlineAt: att.deadlineAt,
        uploadDeadlineAt: att.uploadDeadlineAt,
        serverNow: new Date().toISOString(),
        submittedAt: att.submittedAt,
        autoSubmitted: att.autoSubmitted,
      },
      sections: sectionsByExam[att.examId] || [],
      questions: (questionsByExam[att.examId] || []).map(stripCorrect),
      answers: att.answers,
      flagged: att.flagged,
      answerSheet: att.answerSheet,
    });
  }),

  http.put("/api/attempts/current/answers/:questionId", async ({ params, request }) => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json({ error: "unauthorized", message: "Not authenticated." }, { status: 401 });
    }
    const att = attempts.find((a) => a.candidateId === cand.id && !a.submittedAt);
    if (!att) {
      return HttpResponse.json({ error: "attempt_closed", message: "Attempt is not active." }, { status: 400 });
    }
    if (Date.now() > new Date(att.deadlineAt).getTime()) {
      return HttpResponse.json(
        { error: "attempt_expired", message: "Exam time has ended. Answers are now read-only." },
        { status: 409 }
      );
    }
    const qId = String(params.questionId);
    const body = (await request.json()) as SaveAnswerRequest;
    att.answers[qId] = body.value;
    if (typeof body.flagged === "boolean") {
      const set = new Set(att.flagged);
      if (body.flagged) set.add(qId);
      else set.delete(qId);
      att.flagged = Array.from(set);
    }
    return HttpResponse.json({ savedAt: new Date().toISOString() });
  }),

  http.post("/api/attempts/current/answer-sheet/upload-url", async ({ request }) => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json({ error: "unauthorized", message: "Not authenticated." }, { status: 401 });
    }
    const att = attempts.find((a) => a.candidateId === cand.id && !a.submittedAt);
    if (!att) {
      return HttpResponse.json({ error: "attempt_closed", message: "Attempt is not active." }, { status: 400 });
    }
    const exam = exams.find((e) => e.id === att.examId) || getPublishedExam();
    const body = (await request.json()) as UploadUrlRequest;
    const maxBytes = exam.answerSheetMaxBytes ?? 10485760;
    const allowed = exam.answerSheetAccept ?? [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/heic",
      "image/webp",
    ];
    if (body.sizeBytes > maxBytes) {
      return HttpResponse.json(
        { error: "too_large", message: "File exceeds the 10 MB maximum size limit." },
        { status: 400 }
      );
    }
    if (!allowed.includes(body.contentType)) {
      return HttpResponse.json(
        { error: "invalid_type", message: "Unsupported file type. Upload a PDF or image." },
        { status: 400 }
      );
    }
    const key = `sheet-${att.id}-${Date.now()}`;
    pendingSheetMeta.set(key, {
      attemptId: att.id,
      filename: body.filename,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
    });
    return HttpResponse.json({
      uploadUrl: `/api/mock-upload/${key}`,
      method: "PUT",
      headers: { "Content-Type": body.contentType },
      key,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    });
  }),

  http.post("/api/attempts/current/answer-sheet/complete", async ({ request }) => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json({ error: "unauthorized", message: "Not authenticated." }, { status: 401 });
    }
    const att = attempts.find((a) => a.candidateId === cand.id && !a.submittedAt);
    if (!att) {
      return HttpResponse.json({ error: "attempt_closed", message: "Attempt is not active." }, { status: 400 });
    }
    const { key } = (await request.json()) as { key: string };
    const meta = pendingSheetMeta.get(key);
    const sheet: AnswerSheet = {
      id: key,
      filename: meta?.filename || "answer-sheet.pdf",
      contentType: meta?.contentType || "application/pdf",
      sizeBytes: meta?.sizeBytes || 0,
      uploadedAt: new Date().toISOString(),
      viewUrl: `/api/admin/answer-sheets/${key}/view`,
      downloadUrl: `/api/admin/answer-sheets/${key}/download`,
    };
    att.answerSheet = sheet;
    return HttpResponse.json(sheet);
  }),

  http.post("/api/attempts/current/events", async ({ request }) => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) return HttpResponse.json({ error: "unauthorized" }, { status: 401 });
    const att = attempts.find((a) => a.candidateId === cand.id && !a.submittedAt);
    let tabSwitches = 0;
    if (att) {
      const body = (await request.json()) as AttemptEventRequest;
      att.events.push({ type: body.type, at: body.at || new Date().toISOString() });
      tabSwitches = att.events.filter((e) => e.type === "tab_hidden").length;
    }
    return HttpResponse.json({ ok: true, tabSwitches });
  }),

  http.post("/api/attempts/current/submit", async ({ request }) => {
    const cand = candidates.find((c) => c.id === getActiveCandidateId());
    if (!cand) {
      return HttpResponse.json({ error: "unauthorized", message: "Not authenticated." }, { status: 401 });
    }
    const att = attempts.find((a) => a.candidateId === cand.id);
    if (!att) {
      return HttpResponse.json({ error: "not_found", message: "No attempt found." }, { status: 404 });
    }
    const body = (await request.json().catch(() => ({}))) as { auto?: boolean };
    const exam = exams.find((e) => e.id === att.examId) || getPublishedExam();

    if (exam.requireAnswerSheet && !att.answerSheet && !body.auto) {
      return HttpResponse.json(
        {
          error: "answer_sheet_required",
          message: "Please upload your written answer sheet before submitting the exam.",
        },
        { status: 409 }
      );
    }

    const submittedAt = new Date().toISOString();
    att.submittedAt = submittedAt;
    att.autoSubmitted = Boolean(body.auto);
    const detail = computeSubmissionDetail(att);

    cand.status = "submitted";
    cand.attempt = {
      id: att.id,
      startedAt: att.startedAt,
      deadlineAt: att.deadlineAt,
      uploadDeadlineAt: att.uploadDeadlineAt,
      submittedAt,
      autoSubmitted: att.autoSubmitted,
      score: exam.showScore ? detail.score : null,
      totalMarks: exam.showScore ? detail.totalMarks : undefined,
    };

    return HttpResponse.json({
      submittedAt,
      autoSubmitted: att.autoSubmitted,
      needsManualMarking: detail.needsManualMarking,
      ...(exam.showScore ? { score: detail.score, totalMarks: detail.totalMarks } : {}),
    });
  }),

  http.post("/api/admin/login", async ({ request }) => {
    const body = (await request.json()) as { email: string; password: string };
    if (
      body.email.trim().toLowerCase() === "admin@example.com" &&
      body.password === "admin123"
    ) {
      setAdminLoggedIn(true);
      return HttpResponse.json({
        admin: { id: "admin-1", email: "admin@example.com", name: "Exam Administrator" },
      });
    }
    return HttpResponse.json(
      { error: "invalid_credentials", message: "Invalid admin email or password." },
      { status: 401 }
    );
  }),

  http.post("/api/admin/logout", () => {
    setAdminLoggedIn(false);
    return HttpResponse.json({ ok: true });
  }),

  http.get("/api/admin/me", () => {
    const err = requireAdmin();
    if (err) return err;
    return HttpResponse.json({
      admin: { id: "admin-1", email: "admin@example.com", name: "Exam Administrator" },
    });
  }),

  http.get("/api/admin/overview", () => {
    const err = requireAdmin();
    if (err) return err;
    const submittedAtts = attempts.filter((a) => Boolean(a.submittedAt));
    const details = submittedAtts.map(computeSubmissionDetail);
    const avgScore =
      details.length > 0
        ? Math.round(
            (details.reduce(
              (acc, d) => acc + (d.totalMarks ? (d.score / d.totalMarks) * 100 : 0),
              0
            ) /
              details.length) *
              10
          ) / 10
        : null;

    return HttpResponse.json({
      pending: candidates.filter((c) => c.status === "pending").length,
      approved: candidates.filter((c) => c.status === "approved").length,
      inProgress: candidates.filter((c) => c.status === "in_progress").length,
      submitted: candidates.filter((c) => c.status === "submitted").length,
      rejected: candidates.filter((c) => c.status === "rejected").length,
      avgScore,
      allowlistCount: allowlist.length,
      recentActivity: activity.slice(0, 12),
    });
  }),

  http.get("/api/admin/candidates", ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const examId = url.searchParams.get("examId");

    const filtered = candidates
      .filter((c) => (!status || status === "all" ? true : c.status === status))
      .filter((c) => (!examId ? true : c.examId === examId))
      .filter((c) =>
        !q
          ? true
          : c.name.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            c.phone.toLowerCase().includes(q) || (c.extra?.rollNumber || "").toLowerCase().includes(q)
      )
      .map((c) => ({
        ...sanitizeCandidateForMe(c),
        examTitle: exams.find((e) => e.id === c.examId)?.title || "Assessment",
        allowlisted: allowlist.some((a) => a.email === c.email.toLowerCase()),
      }));

    return HttpResponse.json({ candidates: filtered });
  }),

  http.post("/api/admin/candidates/decision", async ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const body = (await request.json()) as CandidateDecisionRequest;
    const updated = [];
    for (const id of body.ids) {
      const cand = candidates.find((c) => c.id === id);
      if (!cand) continue;
      cand.status = body.decision === "approve" ? "approved" : "rejected";
      cand.rejectionReason =
        body.decision === "reject" ? body.reason || "Registration not approved." : null;
      updated.push({
        ...sanitizeCandidateForMe(cand),
        examTitle: exams.find((e) => e.id === cand.examId)?.title || "Assessment",
        allowlisted: allowlist.some((a) => a.email === cand.email.toLowerCase()),
      });
      activity.unshift({
        id: `act-${Date.now()}-${id}`,
        actorType: "admin",
        actorId: "admin-1",
        action: body.decision === "approve" ? "candidate.approved" : "candidate.rejected",
        targetType: "candidate",
        targetId: cand.id,
        metadata: { name: cand.name },
        createdAt: new Date().toISOString(),
      });
    }
    return HttpResponse.json({ updated: updated.length, candidates: updated });
  }),

  http.get("/api/admin/allowlist", () => {
    const err = requireAdmin();
    if (err) return err;
    return HttpResponse.json({ entries: allowlist });
  }),

  http.post("/api/admin/allowlist", async ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const body = (await request.json()) as { emails?: string[]; note?: string };
    let added = 0;
    let duplicates = 0;
    const invalid: string[] = [];
    const seen = new Set(allowlist.map((a) => a.email.toLowerCase()));

    for (const raw of body.emails || []) {
      const email = raw.trim().toLowerCase();
      if (!email) continue;
      if (!isValidEmail(email)) {
        invalid.push(raw);
      } else if (seen.has(email)) {
        duplicates += 1;
      } else {
        seen.add(email);
        allowlist.unshift({
          id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          email,
          note: body.note ?? null,
          createdAt: new Date().toISOString(),
        });
        added += 1;
      }
    }

    return HttpResponse.json({ added, duplicates, invalid, autoApprovedPending: 0 });
  }),

  http.delete("/api/admin/allowlist/:id", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    const idx = allowlist.findIndex((a) => a.id === params.id);
    if (idx !== -1) allowlist.splice(idx, 1);
    return HttpResponse.json({ ok: true });
  }),

  http.get("/api/admin/exams", () => {
    const err = requireAdmin();
    if (err) return err;
    exams.forEach((e) => recalcExamStats(e.id));
    return HttpResponse.json({ exams });
  }),

  http.post("/api/admin/exams", async ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const body = (await request.json()) as Partial<AdminExam>;
    const id = `exam-${Date.now()}`;
    const nowIso = new Date().toISOString();
    const created: AdminExam = {
      id,
      title: body.title || "Untitled Assessment",
      description: body.description || "",
      instructions: body.instructions || "",
      durationMinutes: Number(body.durationMinutes) || 45,
      opensAt: body.opensAt ?? null,
      closesAt: body.closesAt ?? null,
      published: Boolean(body.published),
      showScore: body.showScore ?? true,
      shuffleQuestions: Boolean(body.shuffleQuestions),
      requireAllowlist: Boolean(body.requireAllowlist),
      autoApprove: Boolean(body.autoApprove),
      questionCount: 0,
      totalMarks: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    exams.unshift(created);
    sectionsByExam[id] = [];
    questionsByExam[id] = [];
    return HttpResponse.json({ exam: created }, { status: 201 });
  }),

  http.get("/api/admin/exams/:id", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    const exam = exams.find((e) => e.id === params.id);
    if (!exam) return HttpResponse.json({ error: "not_found" }, { status: 404 });
    recalcExamStats(exam.id);
    return HttpResponse.json({ exam });
  }),

  http.patch("/api/admin/exams/:id", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const exam = exams.find((e) => e.id === params.id);
    if (!exam) return HttpResponse.json({ error: "not_found" }, { status: 404 });
    const patch = (await request.json()) as Partial<AdminExam>;
    Object.assign(exam, patch, { updatedAt: new Date().toISOString() });
    recalcExamStats(exam.id);
    return HttpResponse.json({ exam });
  }),

  http.delete("/api/admin/exams/:id", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    const idx = exams.findIndex((e) => e.id === params.id);
    if (idx !== -1) exams.splice(idx, 1);
    return HttpResponse.json({ ok: true });
  }),

  http.get("/api/admin/exams/:id/sections", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    return HttpResponse.json({ sections: sectionsByExam[String(params.id)] || [] });
  }),

  http.post("/api/admin/exams/:id/sections", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const examId = String(params.id);
    const body = (await request.json()) as { title: string; description?: string };
    const list = (sectionsByExam[examId] ||= []);
    const sec: ExamSection = {
      id: `sec-${Date.now()}`,
      examId,
      title: body.title,
      description: body.description || "",
      position: list.length,
    };
    list.push(sec);
    return HttpResponse.json({ section: sec }, { status: 201 });
  }),

  http.patch("/api/admin/sections/:id", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const patch = (await request.json()) as Partial<ExamSection>;
    for (const list of Object.values(sectionsByExam)) {
      const sec = list.find((s) => s.id === params.id);
      if (sec) {
        Object.assign(sec, patch);
        return HttpResponse.json({ section: sec });
      }
    }
    return HttpResponse.json({ error: "not_found" }, { status: 404 });
  }),

  http.delete("/api/admin/sections/:id", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    for (const list of Object.values(sectionsByExam)) {
      const idx = list.findIndex((s) => s.id === params.id);
      if (idx !== -1) list.splice(idx, 1);
    }
    return HttpResponse.json({ ok: true });
  }),

  http.get("/api/admin/exams/:id/questions", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    return HttpResponse.json({ questions: questionsByExam[String(params.id)] || [] });
  }),

  http.post("/api/admin/exams/:id/questions", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const examId = String(params.id);
    const body = (await request.json()) as CreateQuestionRequest;
    const list = (questionsByExam[examId] ||= []);
    const created: AdminQuestion = {
      id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      examId,
      sectionId: body.sectionId ?? null,
      position: list.length,
      type: body.type,
      prompt: body.prompt,
      helpText: body.helpText ?? null,
      imageUrl: body.imageUrl ?? null,
      options: body.options,
      correctAnswer: body.correctAnswer ?? null,
      marks: body.marks,
      required: body.required ?? true,
    };
    list.push(created);
    recalcExamStats(examId);
    return HttpResponse.json({ question: created }, { status: 201 });
  }),

  http.patch("/api/admin/questions/:id", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const qId = String(params.id);
    const patch = (await request.json()) as Partial<AdminQuestion>;
    for (const [examId, list] of Object.entries(questionsByExam)) {
      const q = list.find((item) => item.id === qId);
      if (q) {
        Object.assign(q, patch);
        recalcExamStats(examId);
        return HttpResponse.json({ question: q });
      }
    }
    return HttpResponse.json({ error: "not_found" }, { status: 404 });
  }),

  http.delete("/api/admin/questions/:id", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    const qId = String(params.id);
    for (const [examId, list] of Object.entries(questionsByExam)) {
      const idx = list.findIndex((item) => item.id === qId);
      if (idx !== -1) {
        list.splice(idx, 1);
        list.forEach((item, i) => (item.position = i));
        recalcExamStats(examId);
        return HttpResponse.json({ ok: true });
      }
    }
    return HttpResponse.json({ ok: true });
  }),

  http.post("/api/admin/exams/:id/questions/reorder", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const examId = String(params.id);
    const { ids } = (await request.json()) as { ids: string[] };
    const list = questionsByExam[examId] || [];
    const byId = new Map(list.map((q) => [q.id, q]));
    const reordered: AdminQuestion[] = [];
    ids.forEach((id, idx) => {
      const q = byId.get(id);
      if (q) {
        q.position = idx;
        reordered.push(q);
      }
    });
    questionsByExam[examId] = reordered;
    return HttpResponse.json({ ok: true });
  }),

  http.post("/api/admin/questions/:id/duplicate", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    const qId = String(params.id);
    for (const [examId, list] of Object.entries(questionsByExam)) {
      const idx = list.findIndex((item) => item.id === qId);
      if (idx !== -1) {
        const clone: AdminQuestion = structuredClone(list[idx]);
        clone.id = `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        clone.prompt = `${clone.prompt} (Copy)`;
        list.splice(idx + 1, 0, clone);
        list.forEach((item, i) => (item.position = i));
        recalcExamStats(examId);
        return HttpResponse.json({ question: clone }, { status: 201 });
      }
    }
    return HttpResponse.json({ error: "not_found" }, { status: 404 });
  }),

  http.post("/api/admin/exams/:id/questions/import", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const examId = String(params.id);
    const { csv } = (await request.json()) as { csv: string };
    const lines = (csv || "").split(/\r?\n/).filter((l) => l.trim().length > 0);
    const list = (questionsByExam[examId] ||= []);
    const created: AdminQuestion[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    lines.slice(1).forEach((line, idx) => {
      const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
      const [, type, prompt, helpText, optionsRaw, correctAnswer, marksRaw, requiredRaw] = cols;
      if (!prompt) {
        errors.push({ row: idx + 2, message: "Missing question prompt." });
        return;
      }
      const validTypes = [
        "multiple_choice",
        "checkboxes",
        "dropdown",
        "true_false",
        "short_answer",
        "paragraph",
      ];
      const qType = (validTypes.includes(type) ? type : "multiple_choice") as AdminQuestion["type"];
      const options = optionsRaw
        ? optionsRaw.split("|").map((label, oIdx) => ({
            id: `opt-${Date.now()}-${idx}-${oIdx}`,
            label: label.trim(),
          }))
        : undefined;
      const q: AdminQuestion = {
        id: `q-imp-${Date.now()}-${idx}`,
        examId,
        sectionId: (sectionsByExam[examId] || [])[0]?.id ?? null,
        position: list.length,
        type: qType,
        prompt,
        helpText: helpText || null,
        options,
        correctAnswer: correctAnswer || null,
        marks: Number(marksRaw) || 2,
        required: requiredRaw !== "false",
      };
      list.push(q);
      created.push(q);
    });

    recalcExamStats(examId);
    return HttpResponse.json({ imported: created.length, errors, questions: created });
  }),

  http.post("/api/admin/uploads", async ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const fd = await request.formData();
    const file = fd.get("file");
    const id = `img-${Date.now()}`;
    let contentType = "image/svg+xml";
    let sizeBytes = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"100\"></svg>".length;
    if (file instanceof File) {
      const buf = await file.arrayBuffer();
      contentType = file.type || "image/png";
      sizeBytes = buf.byteLength;
      uploadedImages.set(id, { contentType, body: buf });
    } else {
      uploadedImages.set(id, { contentType, body: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"200\" height=\"100\"></svg>" });
    }
    return HttpResponse.json(
      { id, url: `/api/images/${id}`, contentType, sizeBytes },
      { status: 201 }
    );
  }),

  http.get("/api/admin/submissions", ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const url = new URL(request.url);
    const examId = url.searchParams.get("examId");
    const status = url.searchParams.get("status");
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const minScore = url.searchParams.get("minScore");
    const maxScore = url.searchParams.get("maxScore");

    const rows: SubmissionSummary[] = attempts
      .filter((a) => (!examId ? true : a.examId === examId))
      .map((a) => {
        const d = computeSubmissionDetail(a);
        const { events: _e, answers: _a, ...summary } = d;
        return summary;
      })
      .filter((s) => {
        if (status === "submitted") return Boolean(s.submittedAt);
        if (status === "in_progress") return !s.submittedAt;
        if (status === "needs_marking") return s.needsManualMarking;
        return true;
      })
      .filter((s) =>
        !q
          ? true
          : s.candidate.name.toLowerCase().includes(q) ||
            s.candidate.email.toLowerCase().includes(q) || (s.candidate.extra?.rollNumber || "").toLowerCase().includes(q)
      )
      .filter((s) => (minScore !== null && minScore !== "" ? s.score >= Number(minScore) : true))
      .filter((s) => (maxScore !== null && maxScore !== "" ? s.score <= Number(maxScore) : true));

    return HttpResponse.json({ submissions: rows });
  }),

  http.get("/api/admin/submissions/export.csv", ({ request }) => {
    const err = requireAdmin();
    if (err) return err;
    const url = new URL(request.url);
    const examId = url.searchParams.get("examId");
    const rows = attempts
      .filter((a) => (!examId ? true : a.examId === examId))
      .map(computeSubmissionDetail);

    const header = "Name,Email,StartedAt,SubmittedAt,AutoSubmitted,Score,TotalMarks,TabSwitches";
    const lines = rows.map(
      (r) =>
        `"${r.candidate.name}","${r.candidate.email}","${r.startedAt}","${r.submittedAt || ""}",${r.autoSubmitted},${r.score},${r.totalMarks},${r.tabSwitches}`
    );
    return new HttpResponse([header, ...lines].join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="exam-submissions.csv"',
      },
    });
  }),

  http.get("/api/admin/submissions/:attemptId", ({ params }) => {
    const err = requireAdmin();
    if (err) return err;
    const att = attempts.find((a) => a.id === params.attemptId);
    if (!att) return HttpResponse.json({ error: "not_found" }, { status: 404 });
    return HttpResponse.json(computeSubmissionDetail(att));
  }),

  http.patch("/api/admin/submissions/:attemptId/marks", async ({ params, request }) => {
    const err = requireAdmin();
    if (err) return err;
    const att = attempts.find((a) => a.id === params.attemptId);
    if (!att) return HttpResponse.json({ error: "not_found" }, { status: 404 });
    const body = (await request.json()) as ManualMarkRequest;
    att.manualMarks[body.questionId] = {
      marks: body.marks,
      comment: body.comment,
    };
    const detail = computeSubmissionDetail(att);
    return HttpResponse.json({
      questionId: body.questionId,
      manualMarks: body.marks,
      graderComment: body.comment ?? null,
      attemptScore: detail.score,
      totalMarks: detail.totalMarks,
      needsManualMarking: detail.needsManualMarking,
    });
  }),
];
