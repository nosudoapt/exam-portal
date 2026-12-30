/**
 * Exam Portal API Contract (v2)
 * Shared between backend (src/server) and Studio frontend (frontend/).
 */

export type CandidateStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "in_progress"
  | "submitted";

export type QuestionType =
  | "multiple_choice"
  | "checkboxes"
  | "dropdown"
  | "true_false"
  | "short_answer"
  | "paragraph"
  | "written"
  | "file_upload";

export type AnswerValue = string | string[] | null;

export type AttemptEventType = "tab_hidden" | "tab_visible" | "fullscreen_exit";

export interface RegistrationField {
  key: string;
  label: string;
  type: "text" | "number";
  required: boolean;
  placeholder?: string;
  pattern?: string;
  maxLength?: number;
}

export interface QuestionPart {
  label: string;
  text: string;
  marks?: number;
}

export interface QuestionAlternative {
  prompt?: string;
  parts?: QuestionPart[];
}

export interface AnswerSheet {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface AdminAnswerSheet extends AnswerSheet {
  viewUrl: string;
  downloadUrl: string;
}

export interface SectionTotal {
  sectionId: string;
  title: string;
  score: number;
  max: number;
}

export interface ApiError {
  error:
    | "invalid_input"
    | "invalid_field"
    | "invalid_type"
    | "too_large"
    | "unauthorized"
    | "forbidden"
    | "not_found"
    | "email_exists"
    | "not_allowlisted"
    | "registration_closed"
    | "not_approved"
    | "already_submitted"
    | "attempt_closed"
    | "attempt_expired"
    | "answer_sheet_required"
    | "invalid_credentials"
    | "rate_limited"
    | "payload_too_large"
    | "no_published_exam"
    | "csrf_rejected"
    | "internal_error";
  field?: string;
  message?: string;
  details?: unknown;
}

export interface HealthResponse {
  ok: true;
  db: "ok";
  region: string;
  serverNow: string;
}

export interface PublicExam {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  instructions: string;
  headerLines: string[];
  registrationFields: RegistrationField[];
  requireAnswerSheet: boolean;
  answerSheetGraceMinutes: number;
  answerSheetMaxBytes: number;
  answerSheetAccept: string[];
  opensAt: string | null;
  closesAt: string | null;
  registrationOpen: boolean;
}

export interface CandidateAttemptSummary {
  id: string;
  startedAt: string;
  deadlineAt: string;
  uploadDeadlineAt: string;
  submittedAt: string | null;
  autoSubmitted?: boolean;
  answerSheetMissing?: boolean;
  score?: number | null;
  totalMarks?: number;
}

export interface Candidate {
  id: string;
  examId: string;
  name: string;
  email: string;
  phone: string;
  extra: Record<string, string>;
  /**
   * Stored hashed on the server. Plaintext code is returned only from
   * POST /api/candidates/register (and echoed on resume). GET /api/candidates/me returns null.
   */
  accessCode: string | null;
  status: CandidateStatus;
  rejectionReason?: string | null;
  createdAt: string;
  attempt?: CandidateAttemptSummary | null;
}

export interface RegisterRequest {
  name: string;
  email: string;
  phone: string;
  extra?: Record<string, string>;
  examId?: string;
}

export interface RegisterResponse {
  candidate: Candidate;
  accessCode: string;
  token: string;
}

export interface ResumeRequest {
  email: string;
  accessCode: string;
  examId?: string;
}

export interface ResumeResponse {
  candidate: Candidate;
  token: string;
}

export interface ExamSection {
  id: string;
  examId: string;
  title: string;
  description?: string | null;
  banner?: string | null;
  position: number;
}

export interface QuestionOption {
  id: string;
  label: string;
  imageUrl?: string | null;
}

export interface PublicQuestion {
  id: string;
  sectionId?: string | null;
  position: number;
  number?: number | null;
  type: QuestionType;
  prompt: string;
  helpText?: string | null;
  imageUrl?: string | null;
  options?: QuestionOption[];
  parts?: QuestionPart[];
  alternatives?: QuestionAlternative[];
  marks: number;
  required: boolean;
}

export interface AdminQuestion extends PublicQuestion {
  examId: string;
  /**
   * For multiple_choice / dropdown / true_false: option id string (or "true"/"false").
   * For checkboxes: array of correct option id strings.
   * For short_answer / paragraph / written / file_upload: optional reference string or null.
   */
  correctAnswer: string | string[] | null;
}

export interface AttemptPayload {
  attempt: {
    id: string;
    startedAt: string;
    deadlineAt: string;
    uploadDeadlineAt: string;
    serverNow: string;
    submittedAt?: string | null;
    autoSubmitted?: boolean;
    answerSheetMissing?: boolean;
  };
  sections: Array<{ id: string; title: string; description?: string | null; banner?: string | null }>;
  questions: PublicQuestion[];
}

export interface CurrentAttemptResponse extends AttemptPayload {
  answers: Record<string, AnswerValue>;
  flagged: string[];
  answerSheet: AnswerSheet | null;
}

export interface SaveAnswerRequest {
  value: AnswerValue;
  flagged?: boolean;
}

export interface SaveAnswerResponse {
  savedAt: string;
}

export interface AnswerSheetUploadUrlRequest {
  filename: string;
  contentType: string;
  sizeBytes: number;
}

export interface AnswerSheetUploadUrlResponse {
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  key: string;
  expiresAt: string;
}

export interface AnswerSheetCompleteRequest {
  key: string;
  filename?: string;
}

export interface AttemptEventRequest {
  type: AttemptEventType;
  at?: string;
}

export interface AttemptEventResponse {
  ok: true;
  tabSwitches: number;
}

export interface SubmitAttemptRequest {
  auto?: boolean;
}

export interface SubmitAttemptResponse {
  submittedAt: string;
  autoSubmitted: boolean;
  answerSheetMissing: boolean;
  score?: number;
  totalMarks?: number;
  needsManualMarking: boolean;
}

// ---------- Admin ----------

export interface AdminUser {
  id: string;
  email: string;
  name: string;
}

export interface AdminLoginRequest {
  email: string;
  password: string;
}

export interface AdminLoginResponse {
  admin: AdminUser;
}

export interface AuditEvent {
  id: string;
  actorType: "admin" | "candidate" | "system";
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminOverviewResponse {
  pending: number;
  approved: number;
  inProgress: number;
  submitted: number;
  rejected: number;
  avgScore: number | null;
  allowlistCount: number;
  recentActivity: AuditEvent[];
}

export interface AdminCandidate extends Candidate {
  examTitle: string;
  allowlisted: boolean;
}

export interface CandidateDecisionRequest {
  ids: string[];
  decision: "approve" | "reject";
  reason?: string;
}

export interface CandidateDecisionResponse {
  updated: number;
  candidates: AdminCandidate[];
}

export interface AllowlistEntry {
  id: string;
  email: string;
  note: string | null;
  createdAt: string;
}

export interface AllowlistAddRequest {
  emails?: string[];
  csv?: string;
  note?: string;
}

export interface AllowlistAddResponse {
  added: number;
  duplicates: number;
  invalid: string[];
  autoApprovedPending: number;
}

export interface AdminExam {
  id: string;
  title: string;
  description: string;
  instructions: string;
  headerLines: string[];
  registrationFields: RegistrationField[];
  requireAnswerSheet: boolean;
  answerSheetGraceMinutes: number;
  answerSheetMaxBytes: number;
  answerSheetAccept: string[];
  durationMinutes: number;
  opensAt: string | null;
  closesAt: string | null;
  published: boolean;
  showScore: boolean;
  shuffleQuestions: boolean;
  requireAllowlist: boolean;
  autoApprove: boolean;
  questionCount: number;
  totalMarks: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateExamRequest {
  title: string;
  description?: string;
  instructions?: string;
  headerLines?: string[];
  registrationFields?: RegistrationField[];
  requireAnswerSheet?: boolean;
  answerSheetGraceMinutes?: number;
  answerSheetMaxBytes?: number;
  answerSheetAccept?: string[];
  durationMinutes: number;
  opensAt?: string | null;
  closesAt?: string | null;
  published?: boolean;
  showScore?: boolean;
  shuffleQuestions?: boolean;
  requireAllowlist?: boolean;
  autoApprove?: boolean;
}

export type UpdateExamRequest = Partial<CreateExamRequest>;

export interface CreateQuestionRequest {
  sectionId?: string | null;
  position?: number;
  number?: number | null;
  type: QuestionType;
  prompt: string;
  helpText?: string | null;
  imageUrl?: string | null;
  options?: QuestionOption[];
  parts?: QuestionPart[];
  alternatives?: QuestionAlternative[];
  correctAnswer?: string | string[] | null;
  marks: number;
  required?: boolean;
}

export type UpdateQuestionRequest = Partial<CreateQuestionRequest>;

export interface QuestionImportResponse {
  imported: number;
  errors: Array<{ row: number; message: string }>;
  questions: AdminQuestion[];
}

export interface UploadResponse {
  id: string;
  url: string;
  contentType: string;
  sizeBytes: number;
}

export interface SubmissionSummary {
  attemptId: string;
  examId: string;
  examTitle: string;
  candidate: {
    id: string;
    name: string;
    email: string;
    phone: string;
    extra: Record<string, string>;
  };
  startedAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  answerSheetMissing: boolean;
  hasAnswerSheet: boolean;
  score: number;
  totalMarks: number;
  tabSwitches: number;
  needsManualMarking: boolean;
}

export interface SubmissionAnswerDetail {
  questionId: string;
  sectionId: string | null;
  position: number;
  number: number | null;
  type: QuestionType;
  prompt: string;
  imageUrl: string | null;
  options?: QuestionOption[];
  parts?: QuestionPart[];
  alternatives?: QuestionAlternative[];
  marksPossible: number;
  maxMarks: number;
  correctAnswer: string | string[] | null;
  candidateValue: AnswerValue;
  flagged: boolean;
  autoMarks: number | null;
  manualMarks: number | null;
  finalMarks: number;
  needsManualMarking: boolean;
  graderComment: string | null;
}

export interface SubmissionDetail extends SubmissionSummary {
  answerSheet: AdminAnswerSheet | null;
  sectionTotals: SectionTotal[];
  answers: SubmissionAnswerDetail[];
  events: Array<{ type: AttemptEventType; at: string }>;
}

export interface UpdateManualMarkRequest {
  questionId: string;
  marks: number;
  comment?: string;
}

export interface UpdateManualMarkResponse {
  questionId: string;
  manualMarks: number;
  graderComment: string | null;
  attemptScore: number;
  totalMarks: number;
  needsManualMarking: boolean;
  sectionTotals: SectionTotal[];
}
