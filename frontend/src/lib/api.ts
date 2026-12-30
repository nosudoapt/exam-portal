import type {
  AdminCandidate,
  AdminExam,
  AdminExamPatch,
  AdminOverview,
  AdminQuestion,
  AdminUser,
  AllowlistAddResponse,
  AllowlistEntry,
  AnswerSheet,
  AttemptEventRequest,
  Candidate,
  CandidateDecisionRequest,
  CandidateDecisionResponse,
  CreateQuestionRequest,
  CsvImportResponse,
  CurrentAttemptResponse,
  ExamSection,
  ManualMarkRequest,
  PublicExam,
  RegisterRequest,
  RegisterResponse,
  ResumeRequest,
  ResumeResponse,
  SaveAnswerRequest,
  SaveAnswerResponse,
  StartAttemptResponse,
  SubmissionDetail,
  SubmissionSummary,
  SubmitAttemptRequest,
  SubmitAttemptResponse,
  UpdateManualMarkResponse,
  UploadResponse,
  UploadUrlRequest,
  UploadUrlResponse,
} from "./contract";

export class ApiError extends Error {
  status: number;
  code: string;
  field?: string;

  constructor(status: number, code: string, message: string, field?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const headers: Record<string, string> = isFormData
    ? {}
    : { "Content-Type": "application/json" };

  const res = await fetch(`/api${path}`, {
    credentials: "include",
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const code = String(obj.error || obj.code || `http_${res.status}`);
    const message = String(obj.message || obj.error || `Request failed (${res.status})`);
    const field = typeof obj.field === "string" ? obj.field : undefined;
    throw new ApiError(res.status, code, message, field);
  }

  return data as T;
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      sp.set(key, String(value));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : "";
}

export function uploadFileWithProgress(
  uploadUrl: string,
  file: File,
  headers: Record<string, string> | undefined,
  onProgress: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl, true);
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        xhr.setRequestHeader(k, v);
      }
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100);
        resolve();
      } else {
        reject(new ApiError(xhr.status, "upload_failed", `Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => {
      reject(new ApiError(0, "network_error", "Network error while uploading file. Please retry."));
    };
    xhr.onabort = () => {
      reject(new ApiError(0, "upload_aborted", "Upload was cancelled."));
    };
    xhr.send(file);
  });
}

export const api = {
  // Public & Candidate
  getPublicExam: () => request<PublicExam>("/public/exam"),

  registerCandidate: (body: RegisterRequest) =>
    request<RegisterResponse>("/candidates/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  resumeCandidate: (body: ResumeRequest) =>
    request<ResumeResponse>("/candidates/resume", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getCandidateMe: () => request<Candidate>("/candidates/me"),

  startAttempt: () =>
    request<StartAttemptResponse>("/attempts/start", {
      method: "POST",
    }),

  getCurrentAttempt: () => request<CurrentAttemptResponse>("/attempts/current"),

  saveAnswer: (questionId: string, body: SaveAnswerRequest) =>
    request<SaveAnswerResponse>(`/attempts/current/answers/${encodeURIComponent(questionId)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  postAttemptEvent: (body: AttemptEventRequest) =>
    request<{ ok: boolean; tabSwitches?: number }>("/attempts/current/events", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  requestAnswerSheetUploadUrl: (body: UploadUrlRequest) =>
    request<UploadUrlResponse>("/attempts/current/answer-sheet/upload-url", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  completeAnswerSheetUpload: (body: { key: string; filename?: string }) =>
    request<AnswerSheet>("/attempts/current/answer-sheet/complete", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  submitAttempt: (body: SubmitAttemptRequest = {}) =>
    request<SubmitAttemptResponse>("/attempts/current/submit", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Admin Auth
  adminLogin: (body: { email: string; password: string }) =>
    request<{ admin: AdminUser }>("/admin/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  adminLogout: () =>
    request<{ ok: boolean }>("/admin/logout", {
      method: "POST",
    }),

  adminMe: async () => {
    const res = await request<AdminUser | { admin: AdminUser }>("/admin/me");
    return "admin" in res ? res.admin : res;
  },

  // Admin Overview & Candidates
  getAdminOverview: () => request<AdminOverview>("/admin/overview"),

  getAdminCandidates: async (params?: { status?: string; q?: string; examId?: string }) => {
    const res = await request<{ candidates: AdminCandidate[] } | AdminCandidate[]>(
      `/admin/candidates${buildQuery(params || {})}`
    );
    return Array.isArray(res) ? res : res.candidates;
  },

  decideCandidates: (body: CandidateDecisionRequest) =>
    request<CandidateDecisionResponse>("/admin/candidates/decision", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Admin Allowlist
  getAllowlist: async () => {
    const res = await request<{ entries: AllowlistEntry[] } | AllowlistEntry[]>("/admin/allowlist");
    return Array.isArray(res) ? res : res.entries;
  },

  addAllowlist: (emails: string[]) =>
    request<AllowlistAddResponse>("/admin/allowlist", {
      method: "POST",
      body: JSON.stringify({ emails }),
    }),

  deleteAllowlistEntry: (id: string) =>
    request<{ ok: boolean }>(`/admin/allowlist/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  // Admin Exams
  getAdminExams: async () => {
    const res = await request<{ exams: AdminExam[] } | AdminExam[]>("/admin/exams");
    return Array.isArray(res) ? res : res.exams;
  },

  getAdminExam: async (id: string) => {
    const res = await request<{ exam: AdminExam } | AdminExam>(
      `/admin/exams/${encodeURIComponent(id)}`
    );
    return "exam" in res ? res.exam : res;
  },

  createAdminExam: async (body: AdminExamPatch & { title: string }) => {
    const res = await request<{ exam: AdminExam } | AdminExam>("/admin/exams", {
      method: "POST",
      body: JSON.stringify(body),
    });
    return "exam" in res ? res.exam : res;
  },

  updateAdminExam: async (id: string, body: AdminExamPatch) => {
    const res = await request<{ exam: AdminExam } | AdminExam>(
      `/admin/exams/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      }
    );
    return "exam" in res ? res.exam : res;
  },

  deleteAdminExam: (id: string) =>
    request<{ ok: boolean }>(`/admin/exams/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  // Admin Questions & Sections
  getExamSections: async (examId: string) => {
    const res = await request<{ sections: ExamSection[] } | ExamSection[]>(
      `/admin/exams/${encodeURIComponent(examId)}/sections`
    );
    return Array.isArray(res) ? res : res.sections;
  },

  getExamQuestions: async (examId: string) => {
    const [secRes, qRes] = await Promise.all([
      request<{ sections: ExamSection[] } | ExamSection[]>(
        `/admin/exams/${encodeURIComponent(examId)}/sections`
      ),
      request<{ questions: AdminQuestion[]; sections?: ExamSection[] } | AdminQuestion[]>(
        `/admin/exams/${encodeURIComponent(examId)}/questions`
      ),
    ]);
    const sections = Array.isArray(secRes) ? secRes : secRes.sections;
    const questions = Array.isArray(qRes) ? qRes : qRes.questions;
    return { sections, questions };
  },

  createQuestion: async (examId: string, body: CreateQuestionRequest) => {
    const res = await request<{ question: AdminQuestion } | AdminQuestion>(
      `/admin/exams/${encodeURIComponent(examId)}/questions`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
    return "question" in res ? res.question : res;
  },

  updateQuestion: async (id: string, body: Partial<CreateQuestionRequest>) => {
    const res = await request<{ question: AdminQuestion } | AdminQuestion>(
      `/admin/questions/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      }
    );
    return "question" in res ? res.question : res;
  },

  deleteQuestion: (id: string) =>
    request<{ ok: boolean }>(`/admin/questions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  reorderQuestions: (examId: string, ids: string[]) =>
    request<{ ok: boolean }>(`/admin/exams/${encodeURIComponent(examId)}/questions/reorder`, {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),

  duplicateQuestion: async (id: string) => {
    const res = await request<{ question: AdminQuestion } | AdminQuestion>(
      `/admin/questions/${encodeURIComponent(id)}/duplicate`,
      {
        method: "POST",
      }
    );
    return "question" in res ? res.question : res;
  },

  importQuestionsCsv: (examId: string, csv: string) =>
    request<CsvImportResponse>(`/admin/exams/${encodeURIComponent(examId)}/questions/import`, {
      method: "POST",
      body: JSON.stringify({ csv }),
    }),

  createSection: async (examId: string, body: { title: string; description?: string; banner?: string }) => {
    const res = await request<{ section: ExamSection } | ExamSection>(
      `/admin/exams/${encodeURIComponent(examId)}/sections`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
    return "section" in res ? res.section : res;
  },

  updateSection: async (
    sectionId: string,
    body: { title?: string; description?: string; banner?: string }
  ) => {
    const res = await request<{ section: ExamSection } | ExamSection>(
      `/admin/sections/${encodeURIComponent(sectionId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      }
    );
    return "section" in res ? res.section : res;
  },

  deleteSection: (sectionId: string) =>
    request<{ ok: boolean }>(`/admin/sections/${encodeURIComponent(sectionId)}`, {
      method: "DELETE",
    }),

  uploadImage: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<UploadResponse>("/admin/uploads", {
      method: "POST",
      body: fd,
    });
  },

  // Admin Submissions
  getSubmissions: async (params?: {
    examId?: string;
    status?: string;
    q?: string;
    minScore?: number | string;
    maxScore?: number | string;
  }) => {
    const res = await request<{ submissions: SubmissionSummary[] } | SubmissionSummary[]>(
      `/admin/submissions${buildQuery(params || {})}`
    );
    return Array.isArray(res) ? res : res.submissions;
  },

  getSubmissionDetail: (attemptId: string) =>
    request<SubmissionDetail>(`/admin/submissions/${encodeURIComponent(attemptId)}`),

  updateSubmissionMarks: (attemptId: string, body: ManualMarkRequest) =>
    request<UpdateManualMarkResponse>(
      `/admin/submissions/${encodeURIComponent(attemptId)}/marks`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      }
    ),

  getSubmissionsExportUrl: (examId?: string) =>
    `/api/admin/submissions/export.csv${buildQuery({ examId })}`,
};
