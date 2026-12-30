import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Award, CheckCircle2, Clock } from "lucide-react";
import { api } from "@/lib/api";
import type { Candidate } from "@/lib/contract";
import { formatDateTime } from "@/lib/utils";
import { BrandHeader } from "@/components/BrandHeader";
import { Button } from "@/components/ui/button";

interface SubmittedState {
  submittedAt?: string;
  score?: number | null;
  totalMarks?: number | null;
  autoSubmitted?: boolean;
}

export function SubmittedPage() {
  const location = useLocation();
  const state = (location.state as SubmittedState | null) || null;
  const [candidate, setCandidate] = useState<Candidate | null>(null);

  useEffect(() => {
    api
      .getCandidateMe()
      .then((me) => setCandidate(me))
      .catch(() => {});
  }, []);

  const submittedAt = state?.submittedAt || candidate?.attempt?.submittedAt || null;
  const score =
    state?.score !== undefined ? state.score : candidate?.attempt?.score ?? null;
  const totalMarks =
    state?.totalMarks !== undefined ? state.totalMarks : candidate?.attempt?.totalMarks ?? null;

  const pct =
    score !== null && totalMarks && totalMarks > 0
      ? Math.round((score / totalMarks) * 100)
      : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7]">
      <BrandHeader />

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-10">
        <div className="card-elevated rounded-2xl p-6 sm:p-8 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#ECF8F3] border border-[#BCE5D3] text-[#0F7A52]">
            <CheckCircle2 className="h-8 w-8" />
          </div>

          <h1 className="mt-5 text-2xl font-bold text-[#141726]">Assessment submitted</h1>
          <p className="mt-2 text-sm text-[#4E5468] leading-relaxed">
            {state?.autoSubmitted
              ? "Time expired and your saved answers were submitted automatically."
              : "Thank you for completing the assessment. Your responses have been safely recorded."}
          </p>

          {submittedAt && (
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#F3F2EC] px-3 py-1 text-xs font-medium text-[#4E5468]">
              <Clock className="h-3.5 w-3.5 text-[#1E2A5A]" />
              Submitted {formatDateTime(submittedAt)}
            </div>
          )}

          {/* Score shown ONLY if returned by the server */}
          {score !== null && totalMarks !== null && (
            <div className="mt-6 rounded-2xl border border-[#D4DCF3] bg-[#F7F9FE] p-5 text-left">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#1E2A5A]">
                  <Award className="h-4 w-4" />
                  Preliminary Score
                </span>
                {pct !== null && (
                  <span className="rounded-full bg-[#1E2A5A] px-2.5 py-0.5 text-xs font-semibold text-white tabular-nums">
                    {pct}%
                  </span>
                )}
              </div>
              <p className="mt-2 text-3xl font-bold text-[#141726] tabular-nums">
                {score} <span className="text-base font-medium text-[#676D82]">/ {totalMarks}</span>
              </p>
              <p className="mt-1.5 text-xs text-[#4E5468]">
                Written responses requiring manual review may update your final score once graded.
              </p>
            </div>
          )}

          <div className="mt-7 pt-5 border-t border-[#EFECE4]">
            <Button variant="outline" asChild>
              <Link to="/">Return to exam home</Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
