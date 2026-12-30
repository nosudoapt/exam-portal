import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { AnswerValue, QuestionType } from "./contract";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not scheduled";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

export function formatDurationSeconds(totalSeconds: number, forceHours = false): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  if (hrs > 0 || forceHours) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isAnswered(value: AnswerValue | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0;
  return value.trim().length > 0;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multiple_choice: "Multiple Choice",
  checkboxes: "Checkboxes",
  dropdown: "Dropdown",
  true_false: "True / False",
  short_answer: "Short Answer",
  paragraph: "Paragraph",
  written: "Written (On Paper)",
  file_upload: "Answer Sheet Upload",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim());
}

export function extractEmailsFromText(raw: string): string[] {
  return raw
    .split(/[\n,;\t\s]+/)
    .map((s) => s.trim().replace(/^["']|["']$/g, "").toLowerCase())
    .filter((s) => s.length > 0 && s !== "email" && s !== "emails");
}

const ACCESS_CODE_KEY_PREFIX = "ep_access_code_";

export function saveAccessCode(candidateId: string, accessCode: string | null | undefined): void {
  if (!candidateId || !accessCode) return;
  try {
    localStorage.setItem(`${ACCESS_CODE_KEY_PREFIX}${candidateId}`, accessCode);
    sessionStorage.setItem(`${ACCESS_CODE_KEY_PREFIX}${candidateId}`, accessCode);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function getStoredAccessCode(candidateId: string | null | undefined): string | null {
  if (!candidateId) return null;
  try {
    return (
      sessionStorage.getItem(`${ACCESS_CODE_KEY_PREFIX}${candidateId}`) ||
      localStorage.getItem(`${ACCESS_CODE_KEY_PREFIX}${candidateId}`)
    );
  } catch {
    return null;
  }
}

/** True when a written question's prompt is only a generated placeholder such as "Question 17". */
export function isGenericQuestionHeading(prompt: string | null | undefined, paperNum: number): boolean {
  const text = (prompt || "").trim();
  if (!text) return true;
  const m = text.match(/^(?:question|q)\s*\.?\s*(\d+)\s*[.:)\-]?$/i);
  return Boolean(m && Number(m![1]) === paperNum);
}

/** Remove instruction sentences that only repeat the exam header lines. */
export function instructionsWithoutHeaderLines(instructions: string, headerLines?: string[] | null): string {
  if (!instructions) return "";
  if (!headerLines || headerLines.length === 0) return instructions;
  const norm = (v: string) => v.trim().replace(/[.]+$/, "").replace(/\s+/g, " ").toLowerCase();
  const headers = new Set(headerLines.map(norm));
  const segments = instructions.split(/(?<=[.!?])\s+|\n+/);
  const kept = segments.filter((seg) => !headers.has(norm(seg)));
  return kept.length === segments.length ? instructions : kept.join(" ").trim();
}
