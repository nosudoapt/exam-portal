import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Maximize2,
  RefreshCw,
  Loader2,
  Save,
  Search,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  AdminExam,
  SubmissionAnswerDetail,
  SubmissionDetail,
  SubmissionSummary,
} from "@/lib/contract";
import {
  cn,
  formatDateTime,
  isGenericQuestionHeading,
  formatFileSize,
  QUESTION_TYPE_LABELS,
} from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/controls";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

// pdf.js is only fetched when an admin opens a PDF answer sheet on the review screen.
const PdfAnswerSheetViewer = lazy(() => import("@/components/PdfAnswerSheetViewer"));

function WrittenParts({ parts }: { parts: NonNullable<SubmissionAnswerDetail["parts"]> }) {
  return (
    <div className="space-y-1.5">
      {parts.map((part, i) => (
        <div
          key={`${part.label}-${i}`}
          className="grid grid-cols-[auto_1fr] items-baseline gap-x-2 text-xs sm:text-sm leading-relaxed text-[#141726]"
        >
          <span className="font-semibold text-[#1E2A5A]">{part.label}</span>
          <div className="min-w-0 break-words [overflow-wrap:anywhere]">
            <span>{part.text}</span>
            {typeof part.marks === "number" && (
              <span className="ml-1.5 text-[11px] font-medium text-[#676D82] tabular-nums">
                ({part.marks} {part.marks === 1 ? "mark" : "marks"})
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function SubmissionsPage() {
  const [list, setList] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [exams, setExams] = useState<AdminExam[]>([]);
  const [examId, setExamId] = useState("");
  const [examsLoaded, setExamsLoaded] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [gradeInputs, setGradeInputs] = useState<Record<string, string>>({});
  const [savingAnswerId, setSavingAnswerId] = useState<string | null>(null);
  const [savedAnswerIds, setSavedAnswerIds] = useState<Record<string, boolean>>({});
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [all, pub] = await Promise.all([
          api.getAdminExams(),
          api.getPublicExam().catch(() => null),
        ]);
        if (!active) return;
        setExams(all);
        const preferred =
          (pub && all.find((e) => e.id === pub.id)) || all.find((e) => e.published) || all[0];
        setExamId(preferred?.id || "");
        if (!preferred) setLoading(false);
      } catch {
        if (active) {
          setListError("Could not load the exams. Refresh the page to try again.");
          setLoading(false);
        }
      } finally {
        if (active) setExamsLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchList = useCallback(async () => {
    if (!examId) return;
    const seq = ++requestSeq.current;
    try {
      const data = await api.getSubmissions({ examId, status: "submitted" });
      if (seq !== requestSeq.current) return;
      setList(data.filter((s) => s.examId === examId && Boolean(s.submittedAt)));
      setListError(null);
    } catch {
      if (seq === requestSeq.current) {
        setList([]);
        setListError("Could not load submissions for this exam. Try refreshing.");
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    if (!examId) return;
    setLoading(true);
    setList([]);
    void fetchList();
  }, [examId, fetchList]);

  const selectedExam = exams.find((e) => e.id === examId) || null;
  const maxMarks = selectedExam?.totalMarks ?? list[0]?.totalMarks ?? 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) => {
      const roll = (s.candidate.extra?.rollNumber || "").toLowerCase();
      return (
        s.candidate.name.toLowerCase().includes(q) ||
        s.candidate.email.toLowerCase().includes(q) ||
        roll.includes(q)
      );
    });
  }, [list, search]);

  async function openDetail(attemptId: string) {
    setDetailLoading(true);
    setSavedAnswerIds({});
    try {
      const d = await api.getSubmissionDetail(attemptId);
      setDetail(d);
      const inputs: Record<string, string> = {};
      for (const a of d.answers) {
        inputs[a.questionId] =
          a.manualMarks !== null && a.manualMarks !== undefined ? String(a.manualMarks) : "";
      }
      setGradeInputs(inputs);
    } finally {
      setDetailLoading(false);
    }
  }

  async function saveGrade(questionId: string, maxMarks: number) {
    if (!detail) return;
    const raw = gradeInputs[questionId];
    const parsed = Number(raw);
    if (Number.isNaN(parsed) || parsed < 0 || parsed > maxMarks) return;
    setSavingAnswerId(questionId);
    try {
      await api.updateSubmissionMarks(detail.attemptId, {
        questionId,
        marks: parsed,
      });
      const refreshed = await api.getSubmissionDetail(detail.attemptId);
      setDetail(refreshed);
      setSavedAnswerIds((prev) => ({ ...prev, [questionId]: true }));
      window.setTimeout(() => {
        setSavedAnswerIds((prev) => ({ ...prev, [questionId]: false }));
      }, 2500);
      await fetchList();
    } finally {
      setSavingAnswerId(null);
    }
  }

  // Live section subtotals computed from detail + live input values for immediate feedback
  const liveTotals = useMemo(() => {
    if (!detail) return { sections: [], grandEarned: 0, grandMax: 0 };

    const answers = detail.answers.filter((a) => a.type !== "file_upload");
    let grandEarned = 0;
    let grandMax = 0;

    const earnedFor = (ans: SubmissionAnswerDetail) => {
      const maxM = ans.maxMarks ?? ans.marksPossible;
      const isManual =
        ans.type === "written" || ans.type === "paragraph" || ans.type === "short_answer";
      if (isManual) {
        const typed = gradeInputs[ans.questionId];
        if (typed !== undefined && typed !== "" && !Number.isNaN(Number(typed))) {
          return Math.min(maxM, Math.max(0, Number(typed)));
        }
        return ans.manualMarks ?? 0;
      }
      return ans.autoMarks ?? 0;
    };

    for (const ans of answers) {
      grandMax += ans.maxMarks ?? ans.marksPossible;
      grandEarned += earnedFor(ans);
    }

    const sectionOrder = detail.sectionTotals || [];
    const sections = sectionOrder.map((st) => {
      const matching = answers.filter((a) => a.sectionId === st.sectionId);
      if (matching.length > 0) {
        const score = matching.reduce((sum, a) => sum + earnedFor(a), 0);
        return { ...st, score };
      }
      return st;
    });

    return { sections, grandEarned, grandMax };
  }, [detail, gradeInputs]);

  function renderAnswerText(ans: SubmissionAnswerDetail) {
    if (ans.type === "written") {
      return (
        <span className="text-xs italic text-[#4E5468]">
          Answered on uploaded written sheet
        </span>
      );
    }
    const val = ans.candidateValue;
    if (val === null || val === "" || (Array.isArray(val) && val.length === 0)) {
      return <span className="italic text-[#868B9E]">No response</span>;
    }
    if (Array.isArray(val)) {
      const labels = val.map((id) => ans.options?.find((o) => o.id === id)?.label || id);
      return labels.join(", ");
    }
    if (ans.options && ans.options.length > 0) {
      return ans.options.find((o) => o.id === val)?.label || val;
    }
    return val;
  }

  const avgScore = useMemo(() => {
    if (list.length === 0) return 0;
    const sum = list.reduce((acc, s) => acc + s.score, 0);
    return Math.round((sum / list.length) * 10) / 10;
  }, [list]);

  const sheetIsPdf = Boolean(
    detail?.answerSheet &&
      (detail.answerSheet.contentType.split(";")[0].trim().toLowerCase() === "application/pdf" ||
        (!detail.answerSheet.contentType.startsWith("image/") &&
          detail.answerSheet.filename.toLowerCase().endsWith(".pdf")))
  );
  const sheetIsImage = detail?.answerSheet?.contentType.startsWith("image/");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141726]">Submissions & Grading</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            Inspect completed attempts, review uploaded answer sheets, and assign marks.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void fetchList()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </Button>
          <Button size="sm" asChild={list.length > 0} disabled={list.length === 0}>
            {list.length > 0 ? (
              <a href={api.getSubmissionsExportUrl(examId)} download>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
            ) : (
              <span>
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* Exam filter */}
      <div className="flex w-full min-w-0 flex-col gap-1.5 sm:max-w-2xl">
        <label htmlFor="submissions-exam" className="text-xs font-semibold text-[#4E5468]">
          Exam
        </label>
        <Select
          value={examId}
          disabled={!examsLoaded || exams.length === 0}
          onValueChange={setExamId}
        >
          <SelectTrigger
            id="submissions-exam"
            className="min-w-0 focus-visible:ring-2 focus-visible:ring-[#3B52A8] [&>span]:min-w-0 [&>span]:flex-1"
          >
            <SelectValue placeholder={examsLoaded ? "No exams available" : "Loading exams..."} />
          </SelectTrigger>
          <SelectContent className="w-[var(--radix-select-trigger-width)] max-w-[calc(100vw-2rem)]">
            {exams.map((e) => (
              <SelectItem key={e.id} value={e.id} textValue={e.title} className="min-w-0 whitespace-normal [&>span:last-child]:block [&>span:last-child]:min-w-0 [&>span:last-child]:flex-1">
                <span className="block min-w-0 whitespace-normal break-words [overflow-wrap:anywhere]">
                  <span className="block font-medium text-[#141726]">{e.title}</span>
                  <span className="mt-0.5 block text-xs text-[#4E5468]">
                    {e.totalMarks} marks · {e.published ? "Published" : "Unpublished"}
                  </span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-[#676D82]" aria-live="polite">
          Showing submitted attempts only.
        </p>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="card-elevated rounded-xl p-4">
          <p className="text-xs font-medium text-[#676D82]">Total Submissions</p>
          <p className="mt-1 text-2xl font-bold text-[#141726] tabular-nums">{list.length}</p>
        </div>
        <div className="card-elevated rounded-xl p-4">
          <p className="text-xs font-medium text-[#676D82]">Average Score</p>
          <p className="mt-1 text-2xl font-bold text-[#1E2A5A] tabular-nums">
            {avgScore}
            {selectedExam || list[0] ? ` / ${maxMarks}` : ""}
          </p>
          {!loading && maxMarks > 0 && list.length > 0 && (
            <p className="mt-0.5 text-xs text-[#676D82] tabular-nums">
              {Math.round((avgScore / maxMarks) * 1000) / 10}% of the exam maximum
            </p>
          )}
        </div>
        <div className="card-elevated rounded-xl p-4 col-span-2 sm:col-span-1">
          <p className="text-xs font-medium text-[#676D82]">Pending Manual Grade</p>
          <p className="mt-1 text-2xl font-bold text-[#8A4D06] tabular-nums">
            {list.filter((s) => s.needsManualMarking).length}
          </p>
        </div>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#868B9E]" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search candidate name, roll no., email..."
          className="pl-9 h-9 text-xs"
          aria-label="Search submissions"
        />
      </div>

      {listError && (
        <div role="alert" className="rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3.5 text-sm text-[#9C222D]">
          {listError}
        </div>
      )}

      {/* Submissions table */}
      <div className="card-elevated rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#676D82]">Loading submissions...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center">
            <Award className="h-8 w-8 text-[#B6B2A6] mx-auto" />
            <p className="mt-3 text-sm font-semibold text-[#141726]">No submissions yet</p>
            <p className="mt-1 text-xs text-[#676D82]">
              Completed candidate attempts will appear here automatically.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#EFECE4] bg-[#FAFAF7] text-xs font-semibold uppercase tracking-wider text-[#676D82]">
                  <tr>
                    <th className="px-5 py-3">Candidate</th>
                    <th className="px-4 py-3">Roll No.</th>
                    <th className="px-4 py-3">Submitted</th>
                    <th className="px-4 py-3">Score</th>
                    <th className="px-4 py-3">Tab Switches</th>
                    <th className="px-5 py-3 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4]">
                  {filtered.map((s) => (
                    <tr key={s.attemptId} className="hover:bg-[#FAFAF7]/70 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-[#141726]">{s.candidate.name}</p>
                        <p className="text-xs text-[#676D82]">{s.candidate.email}</p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs font-medium text-[#141726]">
                        {s.candidate.extra?.rollNumber || "N/A"}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#4E5468] tabular-nums">
                        {formatDateTime(s.submittedAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-semibold text-[#141726] tabular-nums">
                          {s.score} / {s.totalMarks}
                        </span>
                        {s.needsManualMarking && (
                          <span className="ml-2 inline-flex rounded-full bg-[#FEF7EA] border border-[#F6D8A4] px-2 py-0.5 text-[10px] font-medium text-[#8A4D06]">
                            Needs grading
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums",
                            s.tabSwitches > 0
                              ? "bg-[#FEF7EA] text-[#8A4D06] border border-[#F6D8A4]"
                              : "bg-[#ECF8F3] text-[#0B6342] border border-[#BCE5D3]"
                          )}
                        >
                          {s.tabSwitches > 0 && <AlertTriangle className="h-3 w-3" />}
                          {s.tabSwitches}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openDetail(s.attemptId)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[#EFECE4] md:hidden">
              {filtered.map((s) => (
                <div key={s.attemptId} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#141726] break-words [overflow-wrap:anywhere]">
                        {s.candidate.name}
                      </p>
                      <p className="text-xs text-[#676D82] break-all">{s.candidate.email}</p>
                      {s.candidate.extra?.rollNumber && (
                        <p className="mt-1 text-xs text-[#4E5468]">
                          Roll No.:{" "}
                          <span className="font-mono font-semibold text-[#141726]">
                            {s.candidate.extra.rollNumber}
                          </span>
                        </p>
                      )}
                    </div>
                    <span className="text-sm font-bold text-[#1E2A5A] tabular-nums shrink-0">
                      {s.score}/{s.totalMarks}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#676D82]">
                    <span>{s.tabSwitches} tab switch(es)</span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void openDetail(s.attemptId)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Inspect
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Submission Detail & Side-by-Side Grading Modal */}
      <Dialog open={Boolean(detail) || detailLoading} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto overflow-x-hidden p-5 sm:p-6">
          {detailLoading || !detail ? (
            <div className="py-12 text-center text-sm text-[#676D82]">Loading submission...</div>
          ) : (
            <>
              <div className="border-b border-[#EFECE4] pb-4">
                <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
                  <div>
                    <DialogTitle className="text-xl">{detail.candidate.name}</DialogTitle>
                    <DialogDescription className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      {detail.candidate.extra?.rollNumber && (
                        <span className="font-mono font-semibold text-[#141726]">
                          Roll No.: {detail.candidate.extra.rollNumber}
                        </span>
                      )}
                      <span>{detail.candidate.email}</span>
                      <span>· Submitted {formatDateTime(detail.submittedAt)}</span>
                    </DialogDescription>
                  </div>
                  <div className="rounded-xl border border-[#D4DCF3] bg-[#EEF1FA] px-4 py-2 text-right">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1E2A5A]">
                      Grand Total
                    </p>
                    <p className="text-xl font-bold text-[#141726] tabular-nums">
                      {liveTotals.grandEarned} / {liveTotals.grandMax}
                    </p>
                  </div>
                </div>
              </div>

              {/* Section-by-Section Subtotals Strip */}
              {liveTotals.sections.length > 0 && (
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {liveTotals.sections.map((st) => (
                    <div
                      key={st.sectionId}
                      className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] px-3 py-2"
                    >
                      <p className="text-[11px] font-semibold text-[#4E5468]">{st.title}</p>
                      <p className="mt-0.5 text-sm font-bold text-[#141726] tabular-nums">
                        {st.score} / {st.max}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Side-by-side on desktop (lg:grid-cols-12), stacked on mobile */}
              <div className="mt-5 grid gap-6 lg:grid-cols-12 lg:items-start">
                {/* Left column: Sticky Answer Sheet Viewer */}
                <div className="lg:col-span-6 lg:sticky lg:top-0 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[#141726] flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#1E2A5A]" />
                      Uploaded Answer Sheet
                    </h2>
                    {detail.answerSheet && !sheetIsPdf && (
                      <div className="flex flex-wrap items-center gap-2">
                        {detail.answerSheet.viewUrl && (
                          <Button variant="outline" size="sm" asChild>
                            <a
                              href={detail.answerSheet.viewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Open tab
                            </a>
                          </Button>
                        )}
                        {detail.answerSheet.downloadUrl && (
                          <Button variant="outline" size="sm" asChild>
                            <a
                              href={detail.answerSheet.downloadUrl}
                              download={detail.answerSheet.filename}
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </a>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {!detail.answerSheet ? (
                    <div className="rounded-2xl border border-dashed border-[#D4D1C7] bg-[#FAFAF7] p-8 text-center">
                      <FileText className="h-8 w-8 text-[#B6B2A6] mx-auto" />
                      <p className="mt-2 text-sm font-semibold text-[#141726]">
                        No answer sheet uploaded
                      </p>
                      <p className="mt-1 text-xs text-[#676D82]">
                        This submission does not include a written answer sheet file.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-2xl border border-[#E7E5DE] bg-white">
                      <div className="border-b border-[#EFECE4] bg-[#FAFAF7] px-4 py-2.5 text-xs text-[#4E5468] flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-[#141726] break-words [overflow-wrap:anywhere]">
                          {detail.answerSheet.filename}
                        </span>
                        <span className="tabular-nums">
                          {formatFileSize(detail.answerSheet.sizeBytes)} ·{" "}
                          {formatDateTime(detail.answerSheet.uploadedAt)}
                        </span>
                      </div>

                      {sheetIsPdf && detail.answerSheet.viewUrl ? (
                        <Suspense
                          fallback={
                            <div
                              role="status"
                              className="flex min-h-[320px] items-center justify-center gap-2 bg-[#F3F2EC] text-sm text-[#4E5468]"
                            >
                              <Loader2 className="h-5 w-5 animate-spin text-[#1E2A5A]" />
                              Loading PDF viewer...
                            </div>
                          }
                        >
                          <PdfAnswerSheetViewer
                            key={detail.answerSheet.viewUrl}
                            viewUrl={detail.answerSheet.viewUrl}
                            downloadUrl={detail.answerSheet.downloadUrl}
                            filename={detail.answerSheet.filename}
                          />
                        </Suspense>
                      ) : sheetIsImage && detail.answerSheet.viewUrl ? (
                        <div className="relative bg-[#FAFAF7] p-3">
                          <img
                            src={detail.answerSheet.viewUrl}
                            alt={`Answer sheet image for ${detail.candidate.name}`}
                            className="max-h-[520px] w-full object-contain rounded-lg cursor-zoom-in"
                            onClick={() => setZoomImageUrl(detail.answerSheet?.viewUrl || null)}
                          />
                          <div className="mt-2 flex justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setZoomImageUrl(detail.answerSheet?.viewUrl || null)}
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                              Zoom sheet
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="p-8 text-center text-xs text-[#676D82]">
                          Inline preview unavailable. Use Open tab or Download above.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Audit Events summary */}
                  <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#676D82]">
                      Proctoring Events ({detail.events.length})
                    </p>
                    {detail.events.length === 0 ? (
                      <p className="mt-1.5 text-xs text-[#0B6342] flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        No tab switches recorded during this attempt.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-xs text-[#4E5468]">
                        {detail.events.map((ev, i) => (
                          <li key={i} className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#8A4D06]">
                              {ev.type === "tab_hidden" ? "Tab hidden" : "Window blur"}
                            </span>
                            <span className="tabular-nums text-[#676D82]">
                              {formatDateTime(ev.at)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Right column: Per-Question Marks & MCQ Breakdown */}
                <div className="lg:col-span-6 space-y-3">
                  <div
                    className="sticky top-0 z-10 rounded-xl border border-[#D4DCF3] bg-[#F7F9FE]/95 p-3 backdrop-blur"
                    aria-live="polite"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[#1E2A5A]">
                        Marks summary
                      </p>
                      <p className="text-sm font-bold text-[#141726] tabular-nums">
                        Total {liveTotals.grandEarned} / {liveTotals.grandMax}
                      </p>
                    </div>
                    {liveTotals.sections.length > 0 && (
                      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {liveTotals.sections.map((st) => (
                          <div
                            key={st.sectionId}
                            className="rounded-lg border border-[#E7E5DE] bg-white px-2 py-1.5"
                          >
                            <p className="text-[11px] font-medium text-[#4E5468] break-words">
                              {st.title}
                            </p>
                            <p className="text-xs font-bold text-[#141726] tabular-nums">
                              {st.score} / {st.max}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#141726]">
                      Question-by-Question Grading (
                      {detail.answers.filter((a) => a.type !== "file_upload").length} items)
                    </h2>
                  </div>

                  <div className="space-y-3">
                    {detail.answers
                      .filter((a) => a.type !== "file_upload")
                      .map((ans, idx) => {
                        const paperNum = ans.number ?? idx + 1;
                        const maxM = ans.maxMarks ?? ans.marksPossible;
                        const isManual =
                          ans.type === "written" ||
                          ans.type === "paragraph" ||
                          ans.type === "short_answer";
                        const isSaved = Boolean(savedAnswerIds[ans.questionId]);

                        return (
                          <div
                            key={ans.questionId}
                            className="rounded-xl border border-[#E7E5DE] bg-white p-4 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#676D82]">
                                  Q{paperNum} · {QUESTION_TYPE_LABELS[ans.type] || ans.type}
                                </span>
                                {ans.prompt && !(ans.type === "written" && isGenericQuestionHeading(ans.prompt, paperNum)) && (
                                  <p className="mt-0.5 text-sm font-semibold text-[#141726] leading-snug break-words [overflow-wrap:anywhere]">
                                    {ans.prompt}
                                  </p>
                                )}
                                {ans.type === "written" && ans.parts && ans.parts.length > 0 && (
                                  <div className="mt-2">
                                    <WrittenParts parts={ans.parts} />
                                  </div>
                                )}
                                {ans.type === "written" &&
                                  ans.alternatives &&
                                  ans.alternatives.length > 0 &&
                                  ans.alternatives.map((alt, altIdx) => (
                                    <div key={altIdx} className="mt-2">
                                      <div
                                        className="my-2 flex items-center gap-2"
                                        role="separator"
                                        aria-label="OR alternative"
                                      >
                                        <span className="h-px flex-1 bg-[#E7E5DE]" />
                                        <span className="rounded-full border border-[#D4DCF3] bg-[#EEF1FA] px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#1E2A5A]">
                                          OR
                                        </span>
                                        <span className="h-px flex-1 bg-[#E7E5DE]" />
                                      </div>
                                      <div className="rounded-lg border border-[#E7E5DE] bg-[#FAFAF7] p-2.5 space-y-1.5">
                                        {alt.prompt && (
                                          <p className="text-xs sm:text-sm font-medium leading-relaxed text-[#141726] break-words [overflow-wrap:anywhere]">
                                            {alt.prompt}
                                          </p>
                                        )}
                                        {alt.parts && alt.parts.length > 0 && (
                                          <WrittenParts parts={alt.parts} />
                                        )}
                                      </div>
                                    </div>
                                  ))}
                              </div>

                              {!isManual && (
                                <span
                                  className={cn(
                                    "shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums",
                                    (ans.autoMarks ?? 0) >= maxM
                                      ? "bg-[#ECF8F3] text-[#0B6342]"
                                      : "bg-[#F3F2EC] text-[#4E5468]"
                                  )}
                                >
                                  {ans.autoMarks ?? 0} / {maxM}
                                </span>
                              )}
                            </div>

                            {ans.type !== "written" && (
                              <div className="rounded-lg bg-[#FAFAF7] border border-[#EFECE4] p-2.5 text-xs sm:text-sm text-[#141726] leading-relaxed break-words [overflow-wrap:anywhere]">
                                {renderAnswerText(ans)}
                              </div>
                            )}

                            {isManual && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <label
                                  htmlFor={`grade-${ans.questionId}`}
                                  className="text-xs font-medium text-[#4E5468]"
                                >
                                  Marks (0 to {maxM}):
                                </label>
                                <div className="flex items-center gap-2">
                                  <Input
                                    id={`grade-${ans.questionId}`}
                                    type="number"
                                    min={0}
                                    max={maxM}
                                    step={0.5}
                                    value={gradeInputs[ans.questionId] ?? ""}
                                    onChange={(e) =>
                                      setGradeInputs((prev) => ({
                                        ...prev,
                                        [ans.questionId]: e.target.value,
                                      }))
                                    }
                                    className="h-8 w-20 text-xs tabular-nums"
                                  />
                                  <span className="text-xs font-medium text-[#676D82] tabular-nums">
                                    / {maxM}
                                  </span>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8"
                                    disabled={savingAnswerId === ans.questionId}
                                    onClick={() => void saveGrade(ans.questionId, maxM)}
                                  >
                                    {isSaved ? (
                                      <>
                                        <Check className="h-3.5 w-3.5 text-[#0F7A52]" />
                                        Saved
                                      </>
                                    ) : (
                                      <>
                                        <Save className="h-3.5 w-3.5" />
                                        {savingAnswerId === ans.questionId ? "Saving..." : "Save"}
                                      </>
                                    )}
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Image zoom lightbox for image answer sheets */}
      <Dialog open={Boolean(zoomImageUrl)} onOpenChange={(o) => !o && setZoomImageUrl(null)}>
        <DialogContent className="max-w-4xl p-3 bg-[#141726] border-[#2A2F45]" showClose={false}>
          <DialogTitle className="sr-only">Zoomed answer sheet image</DialogTitle>
          <div className="relative">
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              aria-label="Close zoomed answer sheet"
              className="absolute right-2 top-2 rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            {zoomImageUrl && (
              <img
                src={zoomImageUrl}
                alt="Zoomed answer sheet"
                className="w-full max-h-[85vh] object-contain rounded-xl bg-white p-3"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
