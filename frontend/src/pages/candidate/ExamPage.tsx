import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  FileUp,
  Info,
  LayoutGrid,
  Loader2,
  PenLine,
  Send,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type {
  AnswerSheet,
  AnswerValue,
  CurrentAttemptResponse,
  PublicExam,
  Question,
} from "@/lib/contract";
import { cn, formatDurationSeconds, isAnswered } from "@/lib/utils";
import { QuestionRenderer } from "@/components/QuestionRenderer";
import { AnswerSheetUploader } from "@/components/AnswerSheetUploader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

type SaveState = "idle" | "saving" | "saved" | "offline" | "error";

export function ExamPage() {
  const navigate = useNavigate();

  const [data, setData] = useState<CurrentAttemptResponse | null>(null);
  const [exam, setExam] = useState<PublicExam | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [answerSheet, setAnswerSheet] = useState<AnswerSheet | null>(null);

  // currentIdx === displayQuestions.length represents the Answer Sheet upload step
  const [currentIdx, setCurrentIdx] = useState(0);

  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [pendingCount, setPendingCount] = useState(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [graceRemainingSec, setGraceRemainingSec] = useState<number>(0);
  const [inGraceMode, setInGraceMode] = useState(false);

  const [liveNotice, setLiveNotice] = useState("");
  const [tabWarning, setTabWarning] = useState(false);

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const skewMsRef = useRef(0);
  const deadlineMsRef = useRef<number | null>(null);
  const uploadDeadlineMsRef = useRef<number | null>(null);
  const requireSheetRef = useRef(false);
  const warned5MinRef = useRef(false);
  const warned1MinRef = useRef(false);
  const graceWarned5MinRef = useRef(false);
  const graceWarned1MinRef = useRef(false);
  const autoSubmittedRef = useRef(false);

  const timersRef = useRef<Record<string, number>>({});
  const queuedRef = useRef<Record<string, AnswerValue>>({});

  // Initial load
  useEffect(() => {
    let active = true;
    Promise.all([api.getCurrentAttempt(), api.getPublicExam()])
      .then(([res, pubExam]) => {
        if (!active) return;
        setData(res);
        setExam(pubExam);
        setAnswers(res.answers || {});
        setAnswerSheet(res.answerSheet || null);

        const initialFlags: Record<string, boolean> = {};
        for (const qId of res.flagged || []) {
          initialFlags[qId] = true;
        }
        const storedFlags = sessionStorage.getItem(`ep_flags_${res.attempt.id}`);
        if (storedFlags) {
          try {
            Object.assign(initialFlags, JSON.parse(storedFlags));
          } catch {
            // ignore
          }
        }
        setFlagged(initialFlags);

        const serverNow = new Date(res.attempt.serverNow).getTime();
        skewMsRef.current = serverNow - Date.now();

        const deadlineMs = new Date(res.attempt.deadlineAt).getTime();
        deadlineMsRef.current = deadlineMs;

        const requireSheet = Boolean(pubExam.requireAnswerSheet);
        requireSheetRef.current = requireSheet;

        const graceMins = pubExam.answerSheetGraceMinutes ?? 10;
        const uploadDeadlineMs = res.attempt.uploadDeadlineAt
          ? new Date(res.attempt.uploadDeadlineAt).getTime()
          : deadlineMs + graceMins * 60 * 1000;
        uploadDeadlineMsRef.current = uploadDeadlineMs;

        const mainLeft = Math.max(0, Math.ceil((deadlineMs - serverNow) / 1000));
        setRemainingSec(mainLeft);

        const nonUploadCount = res.questions.filter((q) => q.type !== "file_upload").length;
        if (requireSheet && mainLeft <= 0) {
          setInGraceMode(true);
          const graceLeft = Math.max(0, Math.ceil((uploadDeadlineMs - serverNow) / 1000));
          setGraceRemainingSec(graceLeft);
          setCurrentIdx(nonUploadCount);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate("/resume", { replace: true });
        } else if (err instanceof ApiError && err.code === "already_submitted") {
          navigate("/submitted", { replace: true });
        } else {
          setLoadError(err instanceof Error ? err.message : "Unable to load exam attempt.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  // Persist flags in sessionStorage
  useEffect(() => {
    if (!data) return;
    try {
      sessionStorage.setItem(`ep_flags_${data.attempt.id}`, JSON.stringify(flagged));
    } catch {
      // ignore
    }
  }, [flagged, data]);

  // Flush a single answer to backend
  const flushAnswer = useCallback(async (questionId: string, val: AnswerValue) => {
    try {
      setSaveState("saving");
      await api.saveAnswer(questionId, { value: val });
      delete queuedRef.current[questionId];
      const remaining = Object.keys(queuedRef.current).length;
      setPendingCount(remaining);
      setSaveState(remaining > 0 ? "saving" : "saved");
    } catch (err) {
      if (err instanceof ApiError && err.code === "attempt_expired") {
        delete queuedRef.current[questionId];
        setPendingCount(Object.keys(queuedRef.current).length);
        setSaveState("saved");
        return;
      }
      if (!navigator.onLine) {
        setSaveState("offline");
      } else {
        setSaveState("error");
      }
    }
  }, []);

  // Flush all queued answers (used on reconnect and before submit)
  const flushAllQueued = useCallback(async () => {
    Object.values(timersRef.current).forEach((id) => window.clearTimeout(id));
    timersRef.current = {};
    const entries = Object.entries(queuedRef.current);
    if (entries.length === 0) return;
    setSaveState("saving");
    for (const [qId, val] of entries) {
      await flushAnswer(qId, val);
    }
  }, [flushAnswer]);

  // Online / offline listeners
  useEffect(() => {
    const onOffline = () => setSaveState("offline");
    const onOnline = () => {
      void flushAllQueued();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [flushAllQueued]);

  const questions: Question[] = useMemo(
    () => (data?.questions || []).filter((q) => q.type !== "file_upload"),
    [data?.questions]
  );

  const handleSubmit = useCallback(
    async (isAuto = false) => {
      if (submitting) return;
      if (!isAuto && requireSheetRef.current && !answerSheet) {
        setSubmitError("Please upload your written answer sheet before submitting.");
        setReviewOpen(false);
        setCurrentIdx(questions.length);
        return;
      }

      setSubmitting(true);
      setSubmitError(null);
      try {
        await flushAllQueued();
        const res = await api.submitAttempt({ auto: isAuto });
        navigate("/submitted", { replace: true, state: { submission: res } });
      } catch (err) {
        if (err instanceof ApiError && err.code === "already_submitted") {
          navigate("/submitted", { replace: true });
          return;
        }
        if (err instanceof ApiError && err.code === "answer_sheet_required") {
          setSubmitError(
            "Your written answer sheet is required before submitting. Please upload it below."
          );
          setReviewOpen(false);
          setCurrentIdx(questions.length);
          setSubmitting(false);
          return;
        }
        if (isAuto) {
          navigate("/submitted", { replace: true });
          return;
        }
        setSubmitError(
          err instanceof ApiError ? err.message : "Failed to submit exam. Please try again."
        );
        setSubmitting(false);
      }
    },
    [submitting, answerSheet, questions.length, flushAllQueued, navigate]
  );

  // Server-synced countdown timer + Upload Grace Mode transition
  useEffect(() => {
    if (!data || !deadlineMsRef.current) return;

    const tick = () => {
      const approxServerNow = Date.now() + skewMsRef.current;
      const mainLeft = Math.max(
        0,
        Math.ceil((deadlineMsRef.current! - approxServerNow) / 1000)
      );
      setRemainingSec(mainLeft);

      if (mainLeft > 0) {
        if (mainLeft <= 300 && !warned5MinRef.current) {
          warned5MinRef.current = true;
          setLiveNotice("Five minutes remaining in the assessment.");
        }
        if (mainLeft <= 60 && !warned1MinRef.current) {
          warned1MinRef.current = true;
          setLiveNotice("One minute remaining in the assessment.");
        }
        return;
      }

      // Main exam time reached 0
      if (requireSheetRef.current) {
        if (!inGraceMode) {
          setInGraceMode(true);
          setCurrentIdx(questions.length);
          setReviewOpen(false);
          setMobileNavOpen(false);
          setLiveNotice(
            "Exam time is over. Questions are locked. Upload your answer sheet before the upload grace timer ends."
          );
        }

        const graceDeadline = uploadDeadlineMsRef.current ?? deadlineMsRef.current!;
        const graceLeft = Math.max(0, Math.ceil((graceDeadline - approxServerNow) / 1000));
        setGraceRemainingSec(graceLeft);

        if (graceLeft <= 300 && graceLeft > 0 && !graceWarned5MinRef.current) {
          graceWarned5MinRef.current = true;
          setLiveNotice("Five minutes remaining in the answer sheet upload window.");
        }
        if (graceLeft <= 60 && graceLeft > 0 && !graceWarned1MinRef.current) {
          graceWarned1MinRef.current = true;
          setLiveNotice("One minute remaining to upload your answer sheet and submit.");
        }
        if (graceLeft === 0 && !autoSubmittedRef.current) {
          autoSubmittedRef.current = true;
          setLiveNotice("Upload grace period ended. Submitting your assessment now.");
          void handleSubmit(true);
        }
      } else if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        setLiveNotice("Time is up. Submitting your assessment automatically.");
        void handleSubmit(true);
      }
    };

    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [data, inGraceMode, questions.length, handleSubmit]);

  // Tab visibility / blur tracking
  useEffect(() => {
    if (!data) return;
    let lastEvent = 0;

    const recordSwitch = (type: "tab_hidden") => {
      const now = Date.now();
      if (now - lastEvent < 1500) return;
      lastEvent = now;
      setTabWarning(true);
      api.postAttemptEvent({ type }).catch(() => {});
    };

    const onVisibility = () => {
      if (document.hidden) recordSwitch("tab_hidden");
    };
    const onBlur = () => recordSwitch("tab_hidden");

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
    };
  }, [data]);

  const requireAnswerSheet = Boolean(exam?.requireAnswerSheet);
  const isUploadStep = requireAnswerSheet && currentIdx === questions.length;
  const currentQuestion = !isUploadStep ? questions[currentIdx] : undefined;

  const sectionMap = useMemo(() => {
    const m = new Map<
      string,
      { title: string; description?: string | null; banner?: string | null }
    >();
    for (const s of data?.sections || []) {
      m.set(s.id, { title: s.title, description: s.description, banner: s.banner });
    }
    return m;
  }, [data?.sections]);

  // Group questions by section for navigator
  const groupedSections = useMemo(() => {
    const groups: {
      id: string;
      title: string;
      items: { q: Question; idx: number }[];
    }[] = [];

    if (!data?.sections || data.sections.length === 0) {
      return [
        {
          id: "all",
          title: "Questions",
          items: questions.map((q, idx) => ({ q, idx })),
        },
      ];
    }

    for (const sec of data.sections) {
      const items = questions
        .map((q, idx) => ({ q, idx }))
        .filter(({ q }) => q.sectionId === sec.id);
      if (items.length > 0) {
        groups.push({ id: sec.id, title: sec.title, items });
      }
    }

    const unsectioned = questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => !q.sectionId || !sectionMap.has(q.sectionId));
    if (unsectioned.length > 0) {
      groups.push({ id: "other", title: "Other", items: unsectioned });
    }

    return groups;
  }, [data?.sections, questions, sectionMap]);

  const onlineQuestions = useMemo(
    () => questions.filter((q) => q.type !== "written"),
    [questions]
  );
  const writtenQuestions = useMemo(
    () => questions.filter((q) => q.type === "written"),
    [questions]
  );

  const answeredOnlineCount = useMemo(
    () => onlineQuestions.filter((q) => isAnswered(answers[q.id])).length,
    [onlineQuestions, answers]
  );
  const unansweredOnlineCount = onlineQuestions.length - answeredOnlineCount;
  const flaggedCount = useMemo(
    () => Object.values(flagged).filter(Boolean).length,
    [flagged]
  );

  const handleAnswerChange = (question: Question, value: AnswerValue) => {
    if (inGraceMode || question.type === "written") return;
    setAnswers((prev) => ({ ...prev, [question.id]: value }));
    queuedRef.current[question.id] = value;
    setPendingCount(Object.keys(queuedRef.current).length);

    if (timersRef.current[question.id]) {
      window.clearTimeout(timersRef.current[question.id]);
    }

    const isText = question.type === "short_answer" || question.type === "paragraph";
    const delay = isText ? 600 : 120;
    setSaveState("saving");
    timersRef.current[question.id] = window.setTimeout(() => {
      void flushAnswer(question.id, value);
    }, delay);
  };

  const toggleFlag = (questionId: string) => {
    if (inGraceMode) return;
    setFlagged((prev) => ({ ...prev, [questionId]: !prev[questionId] }));
  };

  const forceHoursTimer = (exam?.durationMinutes ?? 0) >= 60;
  const timerState = inGraceMode
    ? graceRemainingSec <= 60
      ? "danger"
      : "warning"
    : remainingSec <= 60
    ? "danger"
    : remainingSec <= 300
    ? "warning"
    : "normal";

  const activeSection = currentQuestion?.sectionId
    ? sectionMap.get(currentQuestion.sectionId)
    : undefined;

  const canSubmit = !submitting && (!requireAnswerSheet || Boolean(answerSheet));

  function renderNavigator(closeAfter?: boolean) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#676D82]">
            Navigator
          </span>
          <span className="text-xs font-medium text-[#4E5468] tabular-nums">
            {onlineQuestions.length > 0
              ? `${answeredOnlineCount}/${onlineQuestions.length} MCQ`
              : `${questions.length} items`}
          </span>
        </div>

        <div className="space-y-4">
          {groupedSections.map((group) => (
            <div key={group.id}>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#4E5468]">
                {group.title}
              </p>
              <div className="grid grid-cols-5 gap-1.5">
                {group.items.map(({ q, idx }) => {
                  const isCurrent = !isUploadStep && idx === currentIdx;
                  const isWrittenQ = q.type === "written";
                  const done = !isWrittenQ && isAnswered(answers[q.id]);
                  const isFlag = Boolean(flagged[q.id]);
                  const paperNum = q.number ?? idx + 1;

                  return (
                    <button
                      key={q.id}
                      type="button"
                      disabled={inGraceMode}
                      onClick={() => {
                        setCurrentIdx(idx);
                        if (closeAfter) setMobileNavOpen(false);
                      }}
                      aria-label={`Question ${paperNum}${
                        isWrittenQ ? ", answer on paper" : done ? ", answered" : ", unanswered"
                      }${isFlag ? ", flagged" : ""}`}
                      aria-current={isCurrent ? "step" : undefined}
                      className={cn(
                        "relative flex h-9 items-center justify-center rounded-lg text-xs font-semibold tabular-nums transition-all cursor-pointer",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8]",
                        "disabled:opacity-50 disabled:cursor-not-allowed",
                        isCurrent
                          ? "bg-[#1E2A5A] text-white shadow-sm ring-2 ring-[#1E2A5A]/20"
                          : isWrittenQ
                          ? "bg-[#F7F9FE] text-[#1E2A5A] border border-[#D4DCF3] hover:bg-[#EEF1FA]"
                          : done
                          ? "bg-[#ECF8F3] text-[#0B6342] border border-[#BCE5D3] hover:bg-[#DCF2E8]"
                          : "bg-[#FAFAF7] text-[#4E5468] border border-[#E7E5DE] hover:bg-[#F3F2EC]"
                      )}
                    >
                      {paperNum}
                      {isFlag && (
                        <span
                          className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[#D97706] ring-2 ring-white"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {requireAnswerSheet && (
            <div className="pt-2 border-t border-[#EFECE4]">
              <button
                type="button"
                onClick={() => {
                  setCurrentIdx(questions.length);
                  if (closeAfter) setMobileNavOpen(false);
                }}
                aria-current={isUploadStep ? "step" : undefined}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8]",
                  isUploadStep
                    ? "border-[#1E2A5A] bg-[#1E2A5A] text-white"
                    : answerSheet
                    ? "border-[#BCE5D3] bg-[#ECF8F3] text-[#0B6342] hover:bg-[#DCF2E8]"
                    : "border-[#D4DCF3] bg-[#F7F9FE] text-[#1E2A5A] hover:bg-[#EEF1FA]"
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  <FileUp className="h-3.5 w-3.5" />
                  Answer Sheet
                </span>
                <span>{answerSheet ? "Uploaded" : "Required"}</span>
              </button>
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="pt-3 border-t border-[#EFECE4] grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px] text-[#676D82]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#1E2A5A]" /> Current
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#ECF8F3] border border-[#BCE5D3]" />{" "}
            Answered
          </span>
          {writtenQuestions.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#F7F9FE] border border-[#D4DCF3]" /> On
              paper
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" /> Flagged ({flaggedCount})
          </span>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-[#4E5468]">
          <Loader2 className="h-5 w-5 animate-spin text-[#1E2A5A]" />
          Loading your assessment...
        </div>
      </div>
    );
  }

  if (loadError || !data || !exam) {
    return (
      <div className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-6">
        <div className="card-elevated rounded-2xl p-8 max-w-md text-center">
          <AlertCircle className="h-8 w-8 text-[#B92B37] mx-auto" />
          <h1 className="mt-3 text-lg font-semibold">Unable to open exam</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            {loadError || "No active attempt found."}
          </p>
          <Button className="mt-5" onClick={() => navigate("/resume")}>
            Resume session
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7]">
      {/* Screen-reader live region for timer warnings */}
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {liveNotice}
      </div>

      {/* Sticky Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E7E5DE] bg-[#FAFAF7]/95 backdrop-blur-md">
        <div className="mx-auto flex min-h-14 max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E2A5A] text-white text-xs font-bold">
              EP
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#141726] leading-snug break-words [overflow-wrap:anywhere]">
                {exam.title}
              </p>
              <p className="hidden sm:block text-[11px] text-[#676D82]">
                {exam.headerLines && exam.headerLines.length > 0
                  ? exam.headerLines.join(" · ")
                  : `${answeredOnlineCount} of ${onlineQuestions.length} answered`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Save status pill */}
            {!inGraceMode && (
              <div
                aria-live="polite"
                className={cn(
                  "hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border",
                  saveState === "saved" && "border-[#E7E5DE] bg-white text-[#4E5468]",
                  saveState === "saving" && "border-[#CFD8F2] bg-[#EEF1FA] text-[#1E2A5A]",
                  saveState === "offline" && "border-[#F6D8A4] bg-[#FEF7EA] text-[#8A4D06]",
                  saveState === "error" && "border-[#F5C2C7] bg-[#FDF0F1] text-[#9C222D]"
                )}
              >
                {saveState === "saving" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {saveState === "saved" && <Cloud className="h-3.5 w-3.5 text-[#0F7A52]" />}
                {saveState === "offline" && <CloudOff className="h-3.5 w-3.5" />}
                {saveState === "error" && <AlertCircle className="h-3.5 w-3.5" />}
                <span>
                  {saveState === "saving" && "Saving..."}
                  {saveState === "saved" && "Saved"}
                  {saveState === "offline" && `Offline (${pendingCount} queued)`}
                  {saveState === "error" && "Retry needed"}
                </span>
              </div>
            )}

            {/* Timer */}
            <div
              className={cn(
                "inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-sm font-semibold tabular-nums transition-colors",
                forceHoursTimer ? "min-w-[6.75rem]" : "min-w-[5.25rem]",
                timerState === "normal" && "border-[#E7E5DE] bg-white text-[#141726]",
                timerState === "warning" && "border-[#F6D8A4] bg-[#FEF7EA] text-[#8A4D06]",
                timerState === "danger" &&
                  "border-[#F5C2C7] bg-[#FDF0F1] text-[#9C222D] animate-pulse"
              )}
              aria-label={
                inGraceMode
                  ? `Upload grace time remaining ${formatDurationSeconds(graceRemainingSec)}`
                  : `Time remaining ${formatDurationSeconds(remainingSec, forceHoursTimer)}`
              }
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {inGraceMode
                  ? formatDurationSeconds(graceRemainingSec)
                  : formatDurationSeconds(remainingSec, forceHoursTimer)}
              </span>
            </div>

            {/* Submit button */}
            <Button
              size="sm"
              variant={inGraceMode || remainingSec <= 300 ? "primary" : "outline"}
              disabled={inGraceMode ? !canSubmit : false}
              onClick={() => {
                if (inGraceMode) {
                  void handleSubmit(false);
                } else {
                  setReviewOpen(true);
                }
              }}
              className="hidden sm:inline-flex"
            >
              <Send className="h-3.5 w-3.5" />
              {inGraceMode ? "Submit Exam" : "Review & Submit"}
            </Button>
          </div>
        </div>
      </header>

      {/* Upload Grace Mode full-width banner */}
      {inGraceMode && (
        <div
          role="alert"
          className="border-b border-[#F6D8A4] bg-[#FEF7EA] px-4 py-3 text-sm text-[#8A4D06]"
        >
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#A85E08]" />
              <p className="font-medium">
                Exam time is over. Questions are locked. Upload your written answer sheet within{" "}
                <span className="font-mono font-bold tabular-nums">
                  {formatDurationSeconds(graceRemainingSec)}
                </span>{" "}
                and click Submit Exam.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Offline / Tab switch subtle banners */}
      {!inGraceMode && (saveState === "offline" || saveState === "error") && (
        <div className="border-b border-[#F6D8A4] bg-[#FEF7EA] px-4 py-2 text-xs text-[#8A4D06]">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              {saveState === "offline"
                ? `You appear offline. ${pendingCount} response(s) are queued locally and will sync automatically when you reconnect.`
                : "A response could not be saved. Click retry to sync now."}
            </span>
            <button
              type="button"
              onClick={() => void flushAllQueued()}
              className="font-semibold underline underline-offset-2 shrink-0 cursor-pointer"
            >
              Retry sync
            </button>
          </div>
        </div>
      )}

      {tabWarning && (
        <div className="border-b border-[#E7E5DE] bg-[#F3F2EC] px-4 py-2 text-xs text-[#4E5468]">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-[#A85E08] shrink-0" />
              Tab switch recorded. Please keep this assessment window active.
            </span>
            <button
              type="button"
              onClick={() => setTabWarning(false)}
              className="font-medium text-[#141726] hover:underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content + Desktop Sidebar Navigator */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 gap-6 px-3 py-5 sm:px-6 sm:py-8 pb-24 sm:pb-10">
        {/* Left: Question Stage or Answer Sheet Upload Stage */}
        <div className="flex flex-1 min-w-0 max-w-3xl flex-col gap-5 sm:gap-6 [&>*]:my-0">
          {submitError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3.5 text-sm text-[#9C222D]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Section Banner (e.g., Section B instructions) */}
          {!isUploadStep && activeSection?.banner && (
            <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#D4DCF3] bg-[#F7F9FE] px-4 py-3 text-xs sm:text-sm text-[#1E2A5A]">
              <Info className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-semibold">{activeSection.title}</p>
                <p className="mt-0.5 text-[#374578]">{activeSection.banner}</p>
              </div>
            </div>
          )}

          {isUploadStep ? (
            <div className="space-y-4">
              <AnswerSheetUploader
                answerSheet={answerSheet}
                maxBytes={exam.answerSheetMaxBytes}
                acceptedTypes={exam.answerSheetAccept}
                disabled={submitting}
                onUploaded={(sheet) => {
                  setAnswerSheet(sheet);
                  setSubmitError(null);
                }}
              />

              <div className="card-subtle rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-xs sm:text-sm text-[#4E5468]">
                  {answerSheet ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#0B6342]">
                      <CheckCircle2 className="h-4 w-4" />
                      Answer sheet attached. Ready to submit your assessment.
                    </span>
                  ) : (
                    <span>
                      Upload your written answer sheet above to enable final submission.
                    </span>
                  )}
                </div>
                <Button
                  size="lg"
                  disabled={!canSubmit}
                  onClick={() => {
                    if (inGraceMode) {
                      void handleSubmit(false);
                    } else {
                      setReviewOpen(true);
                    }
                  }}
                  className="w-full sm:w-auto"
                >
                  <Send className="h-4 w-4" />
                  {submitting
                    ? "Submitting..."
                    : inGraceMode
                    ? "Submit Exam Now"
                    : "Review & Submit"}
                </Button>
              </div>
            </div>
          ) : (
            currentQuestion && (
              <QuestionRenderer
                question={currentQuestion}
                index={currentIdx}
                total={questions.length}
                sectionTitle={activeSection?.title}
                value={answers[currentQuestion.id] ?? null}
                flagged={Boolean(flagged[currentQuestion.id])}
                onChange={(val) => handleAnswerChange(currentQuestion, val)}
                onToggleFlag={() => toggleFlag(currentQuestion.id)}
                disabled={inGraceMode}
              />
            )
          )}

          {/* Desktop prev/next controls */}
          {!inGraceMode && (
            <div className="mt-5 hidden sm:flex items-center justify-between gap-3">
              <Button
                variant="outline"
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                disabled={currentIdx === 0}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>

              <div className="flex items-center gap-2">
                {!isUploadStep ? (
                  currentIdx < questions.length - 1 ? (
                    <Button onClick={() => setCurrentIdx((i) => i + 1)}>
                      Next question
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  ) : requireAnswerSheet ? (
                    <Button onClick={() => setCurrentIdx(questions.length)}>
                      <FileUp className="h-4 w-4" />
                      Upload Answer Sheet
                    </Button>
                  ) : (
                    <Button onClick={() => setReviewOpen(true)}>
                      <Send className="h-4 w-4" />
                      Review & Submit
                    </Button>
                  )
                ) : (
                  <Button disabled={!canSubmit} onClick={() => setReviewOpen(true)}>
                    <Send className="h-4 w-4" />
                    Review & Submit
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Desktop Section-Grouped Navigator Sidebar */}
        <aside className="hidden lg:block w-72 shrink-0">
          <div className="sticky top-20 card-elevated rounded-2xl p-5 max-h-[calc(100vh-6rem)] overflow-y-auto">
            {renderNavigator(false)}

            <Button
              variant="primary"
              className="mt-5 w-full"
              disabled={inGraceMode ? !canSubmit : false}
              onClick={() => {
                if (inGraceMode) {
                  void handleSubmit(false);
                } else {
                  setReviewOpen(true);
                }
              }}
            >
              <Send className="h-4 w-4" />
              {inGraceMode ? "Submit Exam" : "Review & Submit"}
            </Button>
          </div>
        </aside>
      </main>

      {/* Mobile Sticky Bottom Action Bar */}
      <nav
        aria-label="Exam navigation"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-[#E7E5DE] bg-[#FAFAF7]/95 backdrop-blur-md px-3 py-2.5 sm:hidden"
      >
        {inGraceMode ? (
          <Button
            className="w-full"
            size="lg"
            disabled={!canSubmit}
            onClick={() => void handleSubmit(false)}
          >
            <Send className="h-4 w-4" />
            {submitting
              ? "Submitting..."
              : answerSheet
              ? "Submit Exam Now"
              : "Upload Answer Sheet First"}
          </Button>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </Button>

            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5DE] bg-white px-3 py-2 text-xs font-semibold text-[#141726] tabular-nums cursor-pointer"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[#1E2A5A]" />
              {isUploadStep
                ? "Answer Sheet"
                : `Q${currentQuestion?.number ?? currentIdx + 1}/${questions.length}`}
              {saveState === "saving" && (
                <Loader2 className="h-3 w-3 animate-spin text-[#1E2A5A]" />
              )}
              {saveState === "saved" && <Check className="h-3 w-3 text-[#0F7A52]" />}
            </button>

            {!isUploadStep && currentIdx < questions.length - 1 ? (
              <Button size="sm" onClick={() => setCurrentIdx((i) => i + 1)}>
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            ) : !isUploadStep && requireAnswerSheet ? (
              <Button size="sm" onClick={() => setCurrentIdx(questions.length)}>
                <FileUp className="h-3.5 w-3.5" />
                Upload
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={isUploadStep && !canSubmit}
                onClick={() => setReviewOpen(true)}
              >
                <Send className="h-3.5 w-3.5" />
                Submit
              </Button>
            )}
          </div>
        )}
      </nav>

      {/* Mobile Question Navigator Drawer */}
      <Dialog open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <div>
            <DialogTitle>Question Navigator</DialogTitle>
            <DialogDescription>
              {answeredOnlineCount} of {onlineQuestions.length} MCQ answered
              {writtenQuestions.length > 0
                ? ` · ${writtenQuestions.length} written on paper`
                : ""}
              {flaggedCount > 0 ? ` · ${flaggedCount} flagged` : ""}
            </DialogDescription>
          </div>
          <div className="mt-4">{renderNavigator(true)}</div>
          <div className="mt-5">
            <Button
              className="w-full"
              onClick={() => {
                setMobileNavOpen(false);
                setReviewOpen(true);
              }}
            >
              <Send className="h-4 w-4" />
              Review & Submit Exam
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review & Submit Confirmation Modal */}
      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="max-w-md">
          <div>
            <DialogTitle>Ready to submit your assessment?</DialogTitle>
            <DialogDescription>
              Once submitted, your answers are locked and cannot be edited.
            </DialogDescription>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] p-3 text-center">
              <p className="text-xl font-bold text-[#0B6342] tabular-nums">
                {answeredOnlineCount}
              </p>
              <p className="text-[11px] font-medium text-[#0B6342]">MCQ Answered</p>
            </div>
            <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3 text-center">
              <p className="text-xl font-bold text-[#141726] tabular-nums">
                {unansweredOnlineCount}
              </p>
              <p className="text-[11px] font-medium text-[#4E5468]">MCQ Blank</p>
            </div>
            <div className="rounded-xl border border-[#F6D8A4] bg-[#FEF7EA] p-3 text-center">
              <p className="text-xl font-bold text-[#8A4D06] tabular-nums">{flaggedCount}</p>
              <p className="text-[11px] font-medium text-[#8A4D06]">Flagged</p>
            </div>
          </div>

          {writtenQuestions.length > 0 && (
            <div className="mt-3 rounded-xl border border-[#D4DCF3] bg-[#F7F9FE] p-3 text-xs text-[#1E2A5A] flex items-center gap-2">
              <PenLine className="h-4 w-4 shrink-0" />
              <span>
                {writtenQuestions.length} written questions (Sections B to E) are answered on paper.
              </span>
            </div>
          )}

          {requireAnswerSheet && (
            <div
              className={cn(
                "mt-2 rounded-xl border p-3 text-xs flex items-center justify-between gap-2",
                answerSheet
                  ? "border-[#BCE5D3] bg-[#ECF8F3] text-[#0B6342]"
                  : "border-[#F5C2C7] bg-[#FDF0F1] text-[#9C222D]"
              )}
            >
              <span className="font-medium break-words [overflow-wrap:anywhere]">
                {answerSheet
                  ? `Answer sheet uploaded: ${answerSheet.filename}`
                  : "Answer sheet not uploaded yet (required)."}
              </span>
              {!answerSheet && (
                <Button
                  size="sm"
                  variant="outline"
                  className="bg-white shrink-0"
                  onClick={() => {
                    setReviewOpen(false);
                    setCurrentIdx(questions.length);
                  }}
                >
                  Upload now
                </Button>
              )}
            </div>
          )}

          {unansweredOnlineCount > 0 && (
            <p className="mt-2 rounded-xl border border-[#F6D8A4] bg-[#FEF7EA] p-3 text-xs text-[#8A4D06]">
              You still have {unansweredOnlineCount} unanswered MCQ{" "}
              {unansweredOnlineCount === 1 ? "question" : "questions"}. You can go back to complete
              them or submit as is.
            </p>
          )}

          {submitError && (
            <p
              role="alert"
              className="mt-2 rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3 text-xs text-[#9C222D]"
            >
              {submitError}
            </p>
          )}

          <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setReviewOpen(false)}
              disabled={submitting}
            >
              Keep reviewing
            </Button>
            <Button onClick={() => void handleSubmit(false)} disabled={!canSubmit}>
              {submitting ? "Submitting..." : "Confirm & Submit"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
