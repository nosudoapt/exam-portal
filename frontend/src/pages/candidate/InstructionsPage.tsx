import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Cloud,
  Eye,
  Flag,
  PenLine,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { Candidate, PublicExam } from "@/lib/contract";
import { BrandHeader } from "@/components/BrandHeader";
import { instructionsWithoutHeaderLines } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

export function InstructionsPage() {
  const navigate = useNavigate();
  const [exam, setExam] = useState<PublicExam | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([api.getPublicExam(), api.getCandidateMe()])
      .then(([ex, me]) => {
        if (!active) return;
        if (me.status === "pending" || me.status === "rejected") {
          navigate("/waiting", { replace: true });
          return;
        }
        if (me.status === "in_progress") {
          navigate("/exam", { replace: true });
          return;
        }
        if (me.status === "submitted") {
          navigate("/submitted", { replace: true });
          return;
        }
        setExam(ex);
        setCandidate(me);
      })
      .catch(() => {
        if (active) navigate("/resume", { replace: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  async function handleStart() {
    setError(null);
    setStarting(true);
    try {
      await api.startAttempt();
      navigate("/exam", { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not start the exam. Please try again."
      );
      setStarting(false);
    }
  }

  const graceMins = exam?.answerSheetGraceMinutes ?? 10;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7]">
      <BrandHeader
        rightSlot={
          candidate ? (
            <span className="text-xs font-medium text-[#4E5468] hidden sm:inline">
              {candidate.name}
              {candidate.extra?.rollNumber ? ` · ${candidate.extra.rollNumber}` : ""}
            </span>
          ) : null
        }
      />

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {loading || !exam ? (
          <div className="card-elevated rounded-2xl p-8 space-y-4">
            <div className="h-7 w-2/3 rounded-lg bg-[#ECEAE2] animate-pulse" />
            <div className="h-24 w-full rounded-xl bg-[#ECEAE2] animate-pulse" />
          </div>
        ) : (
          <div className="card-elevated rounded-2xl p-6 sm:p-8">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#1E2A5A]">
              <ShieldCheck className="h-4 w-4" />
              Before you begin
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold text-[#141726] break-words [overflow-wrap:anywhere]">
              {exam.title}
            </h1>

            {exam.headerLines && exam.headerLines.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {exam.headerLines.map((line) => (
                  <span
                    key={line}
                    className="inline-flex items-center rounded-lg border border-[#D4DCF3] bg-[#F7F9FE] px-2.5 py-1 text-xs font-medium text-[#1E2A5A]"
                  >
                    {line}
                  </span>
                ))}
              </div>
            )}

            {instructionsWithoutHeaderLines(exam.instructions, exam.headerLines) && (
              <p className="mt-3 text-sm text-[#4E5468] leading-relaxed">
                {instructionsWithoutHeaderLines(exam.instructions, exam.headerLines)}
              </p>
            )}

            {/* Key rules */}
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#141726]">
                  <Clock className="h-4 w-4 text-[#1E2A5A]" />
                  {exam.durationMinutes >= 60 && exam.durationMinutes % 60 === 0
                    ? `${exam.durationMinutes / 60} hours timed`
                    : `${exam.durationMinutes} minutes timed`}
                </div>
                <p className="mt-1 text-xs text-[#4E5468] leading-relaxed">
                  {exam.requireAnswerSheet
                    ? `The main countdown runs for ${exam.durationMinutes} minutes, followed by a ${graceMins}-minute upload grace period to scan and upload your written sheets.`
                    : "The countdown runs continuously from the moment you start and auto-submits at 00:00."}
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#141726]">
                  <Cloud className="h-4 w-4 text-[#0F7A52]" />
                  Automatic cloud save
                </div>
                <p className="mt-1 text-xs text-[#4E5468] leading-relaxed">
                  Your online MCQ selections save automatically in the background, even on flaky
                  mobile connections.
                </p>
              </div>

              {exam.requireAnswerSheet && (
                <>
                  <div className="rounded-xl border border-[#D4DCF3] bg-[#F7F9FE] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#1E2A5A]">
                      <PenLine className="h-4 w-4" />
                      Written sections on paper
                    </div>
                    <p className="mt-1 text-xs text-[#4E5468] leading-relaxed">
                      Write answers for Sections B to E clearly on paper with question numbers
                      (Q17 to Q33). No typing box is required for written questions.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#D4DCF3] bg-[#F7F9FE] p-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#1E2A5A]">
                      <Upload className="h-4 w-4" />
                      Answer sheet upload ({graceMins} min grace)
                    </div>
                    <p className="mt-1 text-xs text-[#4E5468] leading-relaxed">
                      Scan all pages into ONE PDF (preferred) or image up to 10 MB. When the main
                      timer ends, questions lock and you get {graceMins} extra minutes strictly to
                      upload and submit.
                    </p>
                  </div>
                </>
              )}

              <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#141726]">
                  <Eye className="h-4 w-4 text-[#A85E08]" />
                  Tab-switch awareness
                </div>
                <p className="mt-1 text-xs text-[#4E5468] leading-relaxed">
                  Stay inside this browser tab. Leaving or switching tabs is recorded with
                  timestamps for review.
                </p>
              </div>
              <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#141726]">
                  <Flag className="h-4 w-4 text-[#1E2A5A]" />
                  Flag and review anytime
                </div>
                <p className="mt-1 text-xs text-[#4E5468] leading-relaxed">
                  Move freely across all {exam.questionCount} questions by section, flag items to
                  double-check, and review before submitting.
                </p>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2 rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3.5 text-sm text-[#9C222D]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-6 rounded-xl border border-[#E7E5DE] bg-white p-4">
              <label
                htmlFor="confirm-rules"
                className="flex items-start gap-3 cursor-pointer select-none"
              >
                <Checkbox
                  id="confirm-rules"
                  checked={confirmed}
                  onCheckedChange={(v) => setConfirmed(Boolean(v))}
                  className="mt-0.5"
                />
                <span className="text-sm text-[#141726] leading-snug">
                  I have read the instructions and understand that the timer starts immediately when
                  I click Start Exam.
                </span>
              </label>
            </div>

            <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
              <span className="text-xs text-[#676D82] tabular-nums">
                {exam.questionCount} questions · {exam.totalMarks} total marks
              </span>
              <Button
                size="lg"
                disabled={!confirmed || starting}
                onClick={handleStart}
                className="w-full sm:w-auto px-7"
              >
                {starting ? "Starting assessment..." : "Start Exam Now"}
                {!starting && <ArrowRight className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
