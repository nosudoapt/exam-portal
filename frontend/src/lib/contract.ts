/**
 * Exam Portal API Contract (v1)
 * Aligned with backend /workspace/exam-portal/src/types/api-contract.ts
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
  | "paragraph";

export type AnswerValue = string | string[] | null;

export type AttemptEventType = "tab_hidden" | "tab_visible" | "fullscreen_exit";

export interface PublicExam {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  instructions: string;
  opensAt: string | null;
  closesAt: string | null;
  registrationOpen: boolean;
}

export interface CandidateAttemptSummary {
  id: string;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  autoSubmitted?: boolean;
  score?: number | null;
  totalMarks?: number;
}

export interface Candidate {
  id: string;
  examId: string;
  name: string;
  email: string;
  phone: string;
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
  examId?: string;
}

export interface RegisterResponse {
  candidate: Candidate;
  accessCode: string;
  token?: string;
}

export interface ResumeRequest {
  email: string;
  accessCode: string;
  examId?: string;
}

export interface ResumeResponse {
  candidate: Candidate;
  token?: string;
}

export interface ExamSection {
  id: string;
  examId?: string;
  title: string;
  description?: string | null;
  position?: number;
}

export interface QuestionOption {
  id: string;
  label: string;
  imageUrl?: string | null;
}

export interface Question {
  id: string;
  sectionId?: string | null;
  position: number;
  type: QuestionType;
  prompt: string;
  helpText?: string | null;
  imageUrl?: string | null;
  options?: QuestionOption[];
  marks: number;
  required: boolean;
}

export interface AdminQuestion extends Question {
  examId?: string;
  correctAnswer: string | string[] | null;
}

export interface AttemptMeta {
  id: string;
  startedAt: string;
  deadlineAt: string;
  serverNow: string;
  submittedAt?: string | null;
  autoSubmitted?: boolean;
}

export interface StartAttemptResponse {
  attempt: AttemptMeta;
  sections: Array<{ id: string; title: string; description?: string | null }>;
  questions: Question[];
}

export interface CurrentAttemptResponse extends StartAttemptResponse {
  answers: Record<string, AnswerValue>;
  flagged: string[];
}

export interface SaveAnswerRequest {
  value: AnswerValue;
  flagged?: boolean;
}

export interface SaveAnswerResponse {
  savedAt: string;
}

export interface AttemptEventRequest {
  type: AttemptEventType;
  at?: string;
}

export interface SubmitAttemptRequest {
  auto?: boolean;
}

export interface SubmitAttemptResponse {
  submittedAt: string;
  autoSubmitted?: boolean;
  score?: number | null;
  totalMarks?: number | null;
  needsManualMarking?: boolean;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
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

export interface AdminOverview {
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
  examTitle?: string;
  allowlisted?: boolean;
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
  createdAt?: string;
  updatedAt?: string;
}

export type AdminExamPatch = Partial<
  Omit<AdminExam, "id" | "questionCount" | "totalMarks" | "createdAt" | "updatedAt">
>;

export interface CreateQuestionRequest {
  sectionId?: string | null;
  position?: number;
  type: QuestionType;
  prompt: string;
  helpText?: string | null;
  imageUrl?: string | null;
  options?: QuestionOption[];
  correctAnswer?: string | string[] | null;
  marks: number;
  required?: boolean;
}

export interface CsvImportResponse {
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
  examTitle?: string;
  candidate: {
    id: string;
    name: string;
    email: string;
    phone: string;
  };
  startedAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  score: number;
  totalMarks: number;
  tabSwitches: number;
  needsManualMarking: boolean;
}

export interface SubmissionAnswerDetail {
  questionId: string;
  sectionId: string | null;
  position: number;
  type: QuestionType;
  prompt: string;
  imageUrl: string | null;
  options?: QuestionOption[];
  marksPossible: number;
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
  answers: SubmissionAnswerDetail[];
  events: Array<{ type: AttemptEventType; at: string }>;
}

export interface ManualMarkRequest {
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
}
