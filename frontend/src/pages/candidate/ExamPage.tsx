import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  Flag,
  LayoutGrid,
  Loader2,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  AnswerValue,
  CurrentAttemptResponse,
  PublicExam,
} from "@/lib/contract";
import { cn, formatDurationSeconds, isAnswered } from "@/lib/utils";
import { QuestionRenderer } from "@/components/QuestionRenderer";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SheetContent,
} from "@/components/ui/dialog";

type SaveState = "idle" | "saving" | "saved" | "offline";

export function ExamPage() {
  const navigate = useNavigate();
  const [exam, setExam] = useState<PublicExam | null>(null);
  const [attemptData, setAttemptData] = useState<CurrentAttemptResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [saveState, setSaveState] = useState<SaveState>("saved");

  // Server-synced countdown timer
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [tabNotice, setTabNotice] = useState(false);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const debounceTimers = useRef<Record<string, number>>({});
  const pendingSaves = useRef<Record<string, { value: AnswerValue; flagged: boolean }>>({});
  const autoSubmittedRef = useRef(false);
  const warned5mRef = useRef(false);
  const warned1mRef = useRef(false);
  const clockOffsetRef = useRef(0);
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const previous = root.style.scrollPaddingTop;
    const update = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      setHeaderHeight(h);
      root.style.scrollPaddingTop = `${h + 12}px`;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.scrollPaddingTop = previous;
    };
  }, [loading]);
  const flaggedRef = useRef<Set<string>>(new Set());

  // Load exam & current attempt
  useEffect(() => {
    let active = true;
    Promise.all([api.getPublicExam(), api.getCurrentAttempt()])
      .then(([ex, cur]) => {
        if (!active) return;
        setExam(ex);
        setAttemptData(cur);

        const initialAns: Record<string, AnswerValue> = {};
        for (const [k, v] of Object.entries(cur.answers || {})) {
          initialAns[k] =
            v && typeof v === "object" && !Array.isArray(v) && "value" in v
              ? (v as { value: AnswerValue }).value
              : (v as AnswerValue);
        }
        setAnswers(initialAns);
        const initFlags = new Set(cur.flagged || []);
        flaggedRef.current = initFlags;
        setFlagged(initFlags);

        const serverNowMs = new Date(cur.attempt.serverNow).getTime();
        clockOffsetRef.current = serverNowMs - Date.now();
        const deadlineMs = new Date(cur.attempt.deadlineAt).getTime();
        setRemainingSeconds(Math.max(0, Math.floor((deadlineMs - (Date.now() + clockOffsetRef.current)) / 1000)));
      })
      .catch(() => {
        if (active) navigate("/instructions", { replace: true });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  const performSubmit = useCallback(
    async (auto = false) => {
      if (submitting) return;
      setSubmitting(true);
      try {
        // Flush any queued debounced answers first
        const pendingEntries = Object.entries(pendingSaves.current);
        for (const [qId, payload] of pendingEntries) {
          window.clearTimeout(debounceTimers.current[qId]);
          await api.saveAnswer(qId, payload).catch(() => {});
          delete pendingSaves.current[qId];
        }
        const res = await api.submitAttempt({ auto });
        navigate("/submitted", {
          replace: true,
          state: {
            submittedAt: res.submittedAt,
            score: res.score ?? null,
            totalMarks: res.totalMarks ?? null,
            autoSubmitted: auto,
          },
        });
      } catch {
        setSubmitting(false);
      }
    },
    [navigate, submitting]
  );

  // Countdown tick + 5m/1m warnings + auto-submit at 0
  useEffect(() => {
    if (!attemptData) return;
    const deadlineMs = new Date(attemptData.attempt.deadlineAt).getTime();

    const tick = () => {
      const nowSynced = Date.now() + clockOffsetRef.current;
      const secs = Math.max(0, Math.floor((deadlineMs - nowSynced) / 1000));
      setRemainingSeconds(secs);

      if (secs <= 300 && secs > 60 && !warned5mRef.current) {
        warned5mRef.current = true;
        setWarningBanner("5 minutes remaining. Review any flagged or unanswered questions soon.");
      }
      if (secs <= 60 && secs > 0 && !warned1mRef.current) {
        warned1mRef.current = true;
        setWarningBanner("Less than 1 minute remaining. Your exam will submit automatically at 00:00.");
      }
      if (secs === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        performSubmit(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [attemptData, performSubmit]);

  // Tab visibility & fullscreen proctoring events
  useEffect(() => {
    if (!attemptData) return;
    const onVis = () => {
      const type = document.hidden ? "tab_hidden" : "tab_visible";
      api.postAttemptEvent({ type, at: new Date().toISOString() }).catch(() => {});
      if (!document.hidden) {
        setTabNotice(true);
      }
    };
    const onFs = () => {
      if (!document.fullscreenElement) {
        api
          .postAttemptEvent({ type: "fullscreen_exit", at: new Date().toISOString() })
          .catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVis);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [attemptData]);

  // Flush offline saves when network returns
  const flushSave = useCallback(async (qId: string, value: AnswerValue, isFlagged: boolean) => {
    setSaveState("saving");
    try {
      await api.saveAnswer(qId, { value, flagged: isFlagged });
      delete pendingSaves.current[qId];
      if (Object.keys(pendingSaves.current).length === 0) {
        setSaveState("saved");
      }
    } catch {
      pendingSaves.current[qId] = { value, flagged: isFlagged };
      setSaveState("offline");
    }
  }, []);

  useEffect(() => {
    const onOnline = () => {
      for (const [qId, payload] of Object.entries(pendingSaves.current)) {
        flushSave(qId, payload.value, payload.flagged);
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flushSave]);

  function handleAnswerChange(qId: string, nextValue: AnswerValue) {
    setAnswers((prev) => ({ ...prev, [qId]: nextValue }));
    pendingSaves.current[qId] = { value: nextValue, flagged: flaggedRef.current.has(qId) };
    setSaveState("saving");
    window.clearTimeout(debounceTimers.current[qId]);
    debounceTimers.current[qId] = window.setTimeout(() => {
      flushSave(qId, nextValue, flaggedRef.current.has(qId));
    }, 800);
  }

  function handleToggleFlag(qId: string) {
    const next = new Set(flaggedRef.current);
    const nowFlagged = !next.has(qId);
    if (nowFlagged) next.add(qId);
    else next.delete(qId);
    flaggedRef.current = next;
    setFlagged(next);
    window.clearTimeout(debounceTimers.current[qId]);
    const val = answers[qId] ?? null;
    flushSave(qId, val, nowFlagged);
  }

  const questions = attemptData?.questions || [];
  const sectionsById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of attemptData?.sections || []) map.set(s.id, s.title);
    return map;
  }, [attemptData]);

  const answeredCount = useMemo(
    () => questions.filter((q) => isAnswered(answers[q.id])).length,
    [questions, answers]
  );

  const unansweredQuestions = useMemo(
    () => questions.map((q, i) => ({ q, i })).filter(({ q }) => !isAnswered(answers[q.id])),
    [questions, answers]
  );

  const flaggedQuestions = useMemo(
    () => questions.map((q, i) => ({ q, i })).filter(({ q }) => flagged.has(q.id)),
    [questions, flagged]
  );

  const currentQuestion = questions[currentIdx];
  const progressPct = questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;
  const isUrgent = remainingSeconds !== null && remainingSeconds <= 60;
  const isWarn = remainingSeconds !== null && remainingSeconds <= 300 && remainingSeconds > 60;

  if (loading || !attemptData || !currentQuestion) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[#4E5468]">
          <Loader2 className="h-5 w-5 animate-spin text-[#1E2A5A]" />
          Loading your exam session...
        </div>
      </div>
    );
  }

  const NavigatorGrid = ({ onSelect }: { onSelect?: () => void }) => (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-[#141726]">Question Navigator</h3>
        <span className="text-xs font-medium text-[#676D82] tabular-nums">
          {answeredCount} / {questions.length} answered
        </span>
      </div>
      <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-4 gap-2">
        {questions.map((q, idx) => {
          const isCurrent = idx === currentIdx;
          const done = isAnswered(answers[q.id]);
          const isFlag = flagged.has(q.id);
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setCurrentIdx(idx);
                onSelect?.();
              }}
              aria-label={`Question ${idx + 1}${done ? ", answered" : ", unanswered"}${isFlag ? ", flagged" : ""}`}
              aria-current={isCurrent ? "step" : undefined}
              className={cn(
                "relative flex h-10 items-center justify-center rounded-xl border text-xs font-semibold tabular-nums transition-all cursor-pointer",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8]",
                isCurrent
                  ? "border-[#1E2A5A] bg-[#1E2A5A] text-white shadow-sm"
                  : done
                  ? "border-[#BCE5D3] bg-[#ECF8F3] text-[#0B6342] hover:bg-[#DCF2E8]"
                  : "border-[#E7E5DE] bg-white text-[#4E5468] hover:border-[#C5C1B5] hover:bg-[#FAFAF7]"
              )}
            >
              {idx + 1}
              {isFlag && (
                <span
                  className="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#A85E08] text-white"
                  aria-hidden="true"
                >
                  <Flag className="h-2 w-2 fill-current" />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="mt-4 pt-3 border-t border-[#EFECE4] grid grid-cols-2 gap-2 text-[11px] text-[#676D82]">
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#1E2A5A]" />
          Current
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#ECF8F3] border border-[#BCE5D3]" />
          Answered
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-white border border-[#D4D1C7]" />
          Unanswered
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#A85E08]" />
          Flagged ({flagged.size})
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7] pb-24 lg:pb-12">
      {/* Sticky Exam Header */}
      <header ref={headerRef} className="sticky top-0 z-30 border-b border-[#E7E5DE] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
          <div className="flex flex-1 items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E2A5A] text-white">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold leading-snug text-[#141726] text-balance break-words [overflow-wrap:anywhere]">
                {exam?.title || "Assessment"}
              </p>
              <div
                aria-live="polite"
                className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#676D82]"
              >
                {saveState === "saving" && (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-[#1E2A5A]" />
                    <span>Saving...</span>
                  </>
                )}
                {saveState === "saved" && (
                  <>
                    <Cloud className="h-3 w-3 text-[#0F7A52]" />
                    <span>All changes saved</span>
                  </>
                )}
                {saveState === "offline" && (
                  <>
                    <CloudOff className="h-3 w-3 text-[#A85E08]" />
                    <span className="text-[#8A4D06]">Offline, retrying</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Timer Pill */}
            <div
              className={cn(
                "flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-mono font-semibold tabular-nums",
                isUrgent
                  ? "border-[#F5C2C7] bg-[#FDF0F1] text-[#9C222D]"
                  : isWarn
                  ? "border-[#F6D8A4] bg-[#FEF7EA] text-[#8A4D06]"
                  : "border-[#E7E5DE] bg-[#FAFAF7] text-[#141726]"
              )}
              aria-label="Time remaining"
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span>{remainingSeconds !== null ? formatDurationSeconds(remainingSeconds) : "--:--"}</span>
            </div>

            <Button
              size="sm"
              variant="primary"
              className="hidden sm:inline-flex"
              onClick={() => setReviewOpen(true)}
            >
              Review &amp; Submit
            </Button>
          </div>
        </div>

        {/* Thin progress bar */}
        <div className="h-1 w-full bg-[#EFECE4]" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
          <div
            className="h-full bg-[#1E2A5A] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Assertive timer warning banner */}
      <div aria-live="assertive" className="mx-auto w-full max-w-6xl px-4 sm:px-6">
        {warningBanner && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#F6D8A4] bg-[#FEF7EA] px-4 py-3 text-sm text-[#8A4D06]">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="font-medium">{warningBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setWarningBanner(null)}
              aria-label="Dismiss warning"
              className="rounded-md p-1 hover:bg-[#F6D8A4]/40 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {tabNotice && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#D4DCF3] bg-[#EEF1FA] px-4 py-2.5 text-xs text-[#1E2A5A]">
            <span>Tab switch recorded. Please stay on this tab until you submit.</span>
            <button
              type="button"
              onClick={() => setTabNotice(false)}
              className="font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Question Card Column */}
          <div className="lg:col-span-8 space-y-5">
            <QuestionRenderer
              question={currentQuestion}
              index={currentIdx}
              total={questions.length}
              sectionTitle={
                currentQuestion.sectionId ? sectionsById.get(currentQuestion.sectionId) : null
              }
              value={answers[currentQuestion.id] ?? null}
              flagged={flagged.has(currentQuestion.id)}
              onChange={(val) => handleAnswerChange(currentQuestion.id, val)}
              onToggleFlag={() => handleToggleFlag(currentQuestion.id)}
              disabled={submitting}
            />

            {/* Desktop Prev / Next Bar */}
            <div className="hidden lg:flex items-center justify-between pt-1">
              <Button
                variant="outline"
                size="md"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>

              <span className="text-xs text-[#676D82] tabular-nums">
                {answeredCount} of {questions.length} answered ({progressPct}%)
              </span>

              {currentIdx < questions.length - 1 ? (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                >
                  Next Question
                  <ChevronRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button variant="success" size="md" onClick={() => setReviewOpen(true)}>
                  Review &amp; Submit
                  <Send className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {/* Desktop Right Side Navigator */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-24" style={headerHeight ? { top: headerHeight + 24 } : undefined}>
            <div className="card-elevated rounded-2xl p-5">
              <NavigatorGrid />
              <div className="mt-5 pt-4 border-t border-[#EFECE4]">
                <Button
                  variant="primary"
                  size="md"
                  className="w-full"
                  onClick={() => setReviewOpen(true)}
                >
                  Review &amp; Submit Exam
                </Button>
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Sticky Bottom Controls */}
      <nav
        aria-label="Exam navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E7E5DE] bg-white/95 backdrop-blur-md px-3 py-2.5 lg:hidden"
      >
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-10 px-3"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>

          <Button
            variant="secondary"
            size="sm"
            className="h-10 px-3.5 tabular-nums"
            onClick={() => setMobileNavOpen(true)}
          >
            <LayoutGrid className="h-4 w-4 text-[#1E2A5A]" />
            <span>
              {currentIdx + 1}/{questions.length}
            </span>
          </Button>

          {currentIdx < questions.length - 1 ? (
            <Button
              variant="primary"
              size="sm"
              className="h-10 px-4"
              onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              variant="success"
              size="sm"
              className="h-10 px-4"
              onClick={() => setReviewOpen(true)}
            >
              Review
              <Send className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </nav>

      {/* Mobile Navigator Bottom Sheet */}
      <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <SheetContent side="bottom" className="p-5">
          <DialogTitle className="sr-only">Question Navigator</DialogTitle>
          <NavigatorGrid onSelect={() => setMobileNavOpen(false)} />
          <div className="mt-5 flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => setMobileNavOpen(false)}
            >
              Close
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={() => {
                setMobileNavOpen(false);
                setReviewOpen(true);
              }}
            >
              Review &amp; Submit
            </Button>
          </div>
        </SheetContent>
      </Dialog>

      {/* Review Before Submit Sheet */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <SheetContent side="right" className="p-6 max-w-lg">
          <div className="flex items-center justify-between pb-4 border-b border-[#EFECE4]">
            <div>
              <DialogTitle>Review before submitting</DialogTitle>
              <DialogDescription>
                Check any unanswered or flagged questions before final submission.
              </DialogDescription>
            </div>
            <button
              type="button"
              onClick={() => setReviewOpen(false)}
              aria-label="Close review"
              className="rounded-lg p-1.5 text-[#676D82] hover:bg-[#F3F2EC] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] p-3 text-center">
              <p className="text-xl font-bold text-[#0B6342] tabular-nums">{answeredCount}</p>
              <p className="text-[11px] font-medium text-[#0B6342]">Answered</p>
            </div>
            <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3 text-center">
              <p className="text-xl font-bold text-[#141726] tabular-nums">
                {unansweredQuestions.length}
              </p>
              <p className="text-[11px] font-medium text-[#4E5468]">Unanswered</p>
            </div>
            <div className="rounded-xl border border-[#F6D8A4] bg-[#FEF7EA] p-3 text-center">
              <p className="text-xl font-bold text-[#8A4D06] tabular-nums">
                {flaggedQuestions.length}
              </p>
              <p className="text-[11px] font-medium text-[#8A4D06]">Flagged</p>
            </div>
          </div>

          {flaggedQuestions.length > 0 && (
            <div className="mt-6">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#8A4D06] mb-2">
                Flagged for review
              </h3>
              <div className="space-y-2">
                {flaggedQuestions.map(({ q, i }) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(i);
                      setReviewOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#F6D8A4] bg-[#FEF7EA]/60 px-3.5 py-2.5 text-left text-sm hover:bg-[#FEF7EA] cursor-pointer"
                  >
                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] font-medium text-[#141726]">
                      Q{i + 1}. {q.prompt}
                    </span>
                    <span className="text-xs font-semibold text-[#1E2A5A] shrink-0">Jump</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {unansweredQuestions.length > 0 && (
            <div className="mt-6">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#676D82] mb-2">
                Unanswered questions
              </h3>
              <div className="space-y-2">
                {unansweredQuestions.map(({ q, i }) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(i);
                      setReviewOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#E7E5DE] bg-white px-3.5 py-2.5 text-left text-sm hover:bg-[#FAFAF7] cursor-pointer"
                  >
                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere] text-[#141726]">
                      Q{i + 1}. {q.prompt}
                    </span>
                    <span className="text-xs font-semibold text-[#1E2A5A] shrink-0">Answer</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {unansweredQuestions.length === 0 && flaggedQuestions.length === 0 && (
            <div className="mt-6 rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] p-4 flex items-center gap-3 text-sm text-[#0B6342]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>Every question is answered and nothing is flagged. Ready to submit!</span>
            </div>
          )}

          <div className="mt-8 pt-4 border-t border-[#EFECE4] flex items-center justify-end gap-3">
            <Button variant="outline" onClick={() => setReviewOpen(false)}>
              Back to Exam
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setReviewOpen(false);
                setConfirmSubmitOpen(true);
              }}
            >
              Submit Assessment
            </Button>
          </div>
        </SheetContent>
      </Dialog>

      {/* Final Submit Confirmation Dialog */}
      <Dialog open={confirmSubmitOpen} onOpenChange={setConfirmSubmitOpen}>
        <DialogContent>
          <DialogTitle>Submit your assessment?</DialogTitle>
          <DialogDescription>
            Once submitted, you cannot edit your answers. You have answered{" "}
            <span className="font-semibold text-[#141726]">
              {answeredCount} of {questions.length}
            </span>{" "}
            questions.
          </DialogDescription>
          {unansweredQuestions.length > 0 && (
            <div className="mt-4 rounded-xl border border-[#F6D8A4] bg-[#FEF7EA] p-3 text-xs text-[#8A4D06]">
              {unansweredQuestions.length} question(s) are still unanswered.
            </div>
          )}
          <div className="mt-6 flex items-center justify-end gap-3">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setConfirmSubmitOpen(false)}
            >
              Keep editing
            </Button>
            <Button
              variant="primary"
              disabled={submitting}
              onClick={() => performSubmit(false)}
            >
              {submitting ? "Submitting..." : "Confirm & Submit"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
