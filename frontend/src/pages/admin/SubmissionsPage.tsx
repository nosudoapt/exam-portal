import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Search,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type { SubmissionDetail, SubmissionSummary } from "@/lib/contract";
import { cn, formatDateTime, QUESTION_TYPE_LABELS } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/controls";
import {
  Dialog,
  DialogDescription,
  DialogTitle,
  SheetContent,
} from "@/components/ui/dialog";

export function SubmissionsPage() {
  const [rows, setRows] = useState<SubmissionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [minScore, setMinScore] = useState("");
  const [maxScore, setMaxScore] = useState("");

  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [markDrafts, setMarkDrafts] = useState<Record<string, { marks: string; comment: string }>>({});
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getSubmissions({
        status: status === "all" ? undefined : status,
        q: search.trim() || undefined,
        minScore: minScore || undefined,
        maxScore: maxScore || undefined,
      });
      setRows(data);
    } finally {
      setLoading(false);
    }
  }, [status, search, minScore, maxScore]);

  useEffect(() => {
    load();
  }, [load]);

  async function openReview(attemptId: string) {
    setLoadingDetail(true);
    try {
      const d = await api.getSubmissionDetail(attemptId);
      setDetail(d);
      const drafts: Record<string, { marks: string; comment: string }> = {};
      for (const ans of d.answers) {
        drafts[ans.questionId] = {
          marks: ans.manualMarks !== null ? String(ans.manualMarks) : "",
          comment: ans.graderComment || "",
        };
      }
      setMarkDrafts(drafts);
    } finally {
      setLoadingDetail(false);
    }
  }

  async function saveManualMark(questionId: string, maxMarks: number) {
    if (!detail) return;
    const draft = markDrafts[questionId];
    const parsed = Math.max(0, Math.min(maxMarks, Number(draft?.marks || 0)));
    setSavingQuestionId(questionId);
    try {
      await api.updateSubmissionMarks(detail.attemptId, {
        questionId,
        marks: parsed,
        comment: draft?.comment || undefined,
      });
      const refreshed = await api.getSubmissionDetail(detail.attemptId);
      setDetail(refreshed);
      await load();
    } finally {
      setSavingQuestionId(null);
    }
  }

  function renderOptionLabels(
    val: string | string[] | null,
    options?: { id: string; label: string }[]
  ) {
    if (val === null || val === undefined || val === "") {
      return <span className="italic text-[#676D82]">No answer</span>;
    }
    const map = new Map((options || []).map((o) => [o.id, o.label]));
    if (Array.isArray(val)) {
      if (val.length === 0) return <span className="italic text-[#676D82]">No answer</span>;
      return val.map((id) => map.get(id) || id).join(", ");
    }
    return map.get(val) || val;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141726]">Submissions &amp; Grading</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            Inspect candidate answers, review tab-switch activity, award manual marks, and export CSVs.
          </p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <a href={api.getSubmissionsExportUrl()} download>
            <Download className="h-4 w-4" />
            Export CSV
          </a>
        </Button>
      </div>

      {/* Filters */}
      <div className="card-subtle rounded-2xl p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-12 items-end">
        <div className="lg:col-span-4 relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#676D82]" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search candidate name or email..."
            className="pl-9 h-10"
          />
        </div>
        <div className="lg:col-span-3">
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-10">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All attempts</SelectItem>
              <SelectItem value="submitted">Submitted</SelectItem>
              <SelectItem value="in_progress">In progress</SelectItem>
              <SelectItem value="needs_marking">Needs manual marking</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="lg:col-span-2">
          <Input
            type="number"
            min={0}
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            placeholder="Min score"
            className="h-10"
          />
        </div>
        <div className="lg:col-span-2">
          <Input
            type="number"
            min={0}
            value={maxScore}
            onChange={(e) => setMaxScore(e.target.value)}
            placeholder="Max score"
            className="h-10"
          />
        </div>
        <div className="lg:col-span-1">
          <Button
            variant="ghost"
            size="sm"
            className="w-full h-10"
            onClick={() => {
              setStatus("all");
              setSearch("");
              setMinScore("");
              setMaxScore("");
            }}
          >
            Reset
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className="card-elevated rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#676D82]">Loading submissions...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#676D82]">
            No submissions match your filters.
          </div>
        ) : (
          <div className="md:overflow-x-auto">
            <table className="responsive-admin-table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#EFECE4] bg-[#FAFAF7] text-xs font-semibold uppercase tracking-wider text-[#676D82]">
                  <th className="py-3.5 pl-5 pr-3">Candidate</th>
                  <th className="py-3.5 px-3">Submitted</th>
                  <th className="py-3.5 px-3">Score</th>
                  <th className="py-3.5 px-3">Tab Switches</th>
                  <th className="py-3.5 px-3">Grading</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] text-sm">
                {rows.map((row) => {
                  const pct =
                    row.totalMarks > 0 ? Math.round((row.score / row.totalMarks) * 100) : 0;
                  const highTabs = row.tabSwitches >= 3;
                  return (
                    <tr key={row.attemptId} className="hover:bg-[#FAFAF7] transition-colors">
                      <td data-label="Candidate" className="py-3.5 pl-5 pr-3">
                        <p className="font-semibold text-[#141726] break-words [overflow-wrap:anywhere]">{row.candidate.name}</p>
                        <p className="text-xs text-[#676D82] break-words [overflow-wrap:anywhere]">{row.candidate.email}</p>
                      </td>
                      <td data-label="Submitted" className="py-3.5 px-3 whitespace-nowrap">
                        {row.submittedAt ? (
                          <div>
                            <p className="text-xs font-medium text-[#141726] tabular-nums">
                              {formatDateTime(row.submittedAt)}
                            </p>
                            {row.autoSubmitted && (
                              <span className="mt-1 inline-flex rounded-md bg-[#FEF7EA] border border-[#F6D8A4] px-1.5 py-0.5 text-[10px] font-semibold text-[#8A4D06]">
                                Auto-submitted
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex rounded-full bg-[#EEF1FA] px-2.5 py-0.5 text-xs font-medium text-[#1E2A5A]">
                            In progress
                          </span>
                        )}
                      </td>
                      <td data-label="Score" className="py-3.5 px-3 whitespace-nowrap tabular-nums">
                        <span className="font-semibold text-[#141726]">
                          {row.score} / {row.totalMarks}
                        </span>
                        <span className="ml-2 rounded-md bg-[#F3F2EC] px-1.5 py-0.5 text-xs font-medium text-[#4E5468]">
                          {pct}%
                        </span>
                      </td>
                      <td data-label="Tab Switches" className="py-3.5 px-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums",
                            highTabs
                              ? "border-[#F5C2C7] bg-[#FDF0F1] text-[#9C222D]"
                              : row.tabSwitches > 0
                              ? "border-[#F6D8A4] bg-[#FEF7EA] text-[#8A4D06]"
                              : "border-[#BCE5D3] bg-[#ECF8F3] text-[#0B6342]"
                          )}
                        >
                          {highTabs && <AlertTriangle className="h-3 w-3" />}
                          {row.tabSwitches}
                        </span>
                      </td>
                      <td data-label="Grading" className="py-3.5 px-3 whitespace-nowrap">
                        {row.needsManualMarking ? (
                          <span className="inline-flex items-center rounded-full border border-[#F6D8A4] bg-[#FEF7EA] px-2.5 py-0.5 text-xs font-medium text-[#8A4D06]">
                            Manual review pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#BCE5D3] bg-[#ECF8F3] px-2.5 py-0.5 text-xs font-medium text-[#0B6342]">
                            <CheckCircle2 className="h-3 w-3" />
                            Graded
                          </span>
                        )}
                      </td>
                      <td data-label="Actions" className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openReview(row.attemptId)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Answer Review & Manual Grading Sheet */}
      <Dialog open={Boolean(detail) || loadingDetail} onOpenChange={(o) => !o && setDetail(null)}>
        <SheetContent side="right" className="p-6 max-w-2xl">
          {loadingDetail || !detail ? (
            <div className="py-12 text-center text-sm text-[#676D82]">Loading submission...</div>
          ) : (
            <div>
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#EFECE4]">
                <div>
                  <DialogTitle>{detail.candidate.name}</DialogTitle>
                  <DialogDescription>
                    {detail.candidate.email} · {detail.candidate.phone}
                  </DialogDescription>
                </div>
                <button
                  type="button"
                  onClick={() => setDetail(null)}
                  aria-label="Close review drawer"
                  className="rounded-lg p-1.5 text-[#676D82] hover:bg-[#F3F2EC] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Summary Strip */}
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3">
                  <p className="text-[11px] text-[#676D82]">Total Score</p>
                  <p className="mt-1 text-lg font-bold text-[#141726] tabular-nums">
                    {detail.score} / {detail.totalMarks}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3">
                  <p className="text-[11px] text-[#676D82]">Tab Switches</p>
                  <p
                    className={cn(
                      "mt-1 text-lg font-bold tabular-nums",
                      detail.tabSwitches >= 3 ? "text-[#B92B37]" : "text-[#141726]"
                    )}
                  >
                    {detail.tabSwitches}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3">
                  <p className="text-[11px] text-[#676D82]">Submitted</p>
                  <p className="mt-1 text-xs font-semibold text-[#141726]">
                    {detail.submittedAt ? formatDateTime(detail.submittedAt) : "In progress"}
                  </p>
                </div>
              </div>

              {/* Answers List */}
              <div className="mt-6 space-y-4">
                {detail.answers.map((ans) => {
                  const isManualType = ans.type === "short_answer" || ans.type === "paragraph";
                  const draft = markDrafts[ans.questionId] || { marks: "", comment: "" };
                  return (
                    <div
                      key={ans.questionId}
                      className="rounded-2xl border border-[#E7E5DE] bg-white p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-[#EEF1FA] px-2 py-0.5 text-xs font-semibold text-[#1E2A5A] tabular-nums">
                            Q{ans.position + 1}
                          </span>
                          <span className="rounded-md bg-[#F3F2EC] px-2 py-0.5 text-[11px] text-[#4E5468]">
                            {QUESTION_TYPE_LABELS[ans.type]}
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-[#141726] tabular-nums">
                          {ans.needsManualMarking ? "Pending" : ans.finalMarks} / {ans.marksPossible} marks
                        </span>
                      </div>

                      <p className="text-sm font-medium text-[#141726]">{ans.prompt}</p>

                      <div className="grid gap-2 text-xs">
                        <div className="rounded-xl bg-[#FAFAF7] border border-[#EFECE4] p-3">
                          <span className="block font-semibold text-[#676D82] mb-1">
                            Candidate Answer
                          </span>
                          <p className="text-sm text-[#141726] whitespace-pre-wrap">
                            {renderOptionLabels(ans.candidateValue, ans.options)}
                          </p>
                        </div>

                        {!isManualType && ans.correctAnswer !== null && (
                          <div className="rounded-xl bg-[#ECF8F3]/60 border border-[#BCE5D3] p-3">
                            <span className="block font-semibold text-[#0B6342] mb-1">
                              Expected Answer
                            </span>
                            <p className="text-sm text-[#0B6342]">
                              {renderOptionLabels(ans.correctAnswer, ans.options)}
                            </p>
                          </div>
                        )}
                      </div>

                      {isManualType && (
                        <div className="pt-2 border-t border-[#EFECE4] flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
                          <div className="w-full sm:w-28">
                            <label
                              htmlFor={`marks-${ans.questionId}`}
                              className="block text-[11px] font-medium text-[#4E5468] mb-1"
                            >
                              Award (0 to {ans.marksPossible})
                            </label>
                            <Input
                              id={`marks-${ans.questionId}`}
                              type="number"
                              min={0}
                              max={ans.marksPossible}
                              step="0.5"
                              value={draft.marks}
                              onChange={(e) =>
                                setMarkDrafts((prev) => ({
                                  ...prev,
                                  [ans.questionId]: { ...draft, marks: e.target.value },
                                }))
                              }
                              className="h-9"
                            />
                          </div>
                          <div className="flex-1">
                            <label
                              htmlFor={`comment-${ans.questionId}`}
                              className="block text-[11px] font-medium text-[#4E5468] mb-1"
                            >
                              Grader note (optional)
                            </label>
                            <Input
                              id={`comment-${ans.questionId}`}
                              value={draft.comment}
                              placeholder="Optional feedback..."
                              onChange={(e) =>
                                setMarkDrafts((prev) => ({
                                  ...prev,
                                  [ans.questionId]: { ...draft, comment: e.target.value },
                                }))
                              }
                              className="h-9"
                            />
                          </div>
                          <Button
                            size="sm"
                            className="h-9"
                            disabled={savingQuestionId === ans.questionId}
                            onClick={() => saveManualMark(ans.questionId, ans.marksPossible)}
                          >
                            {savingQuestionId === ans.questionId ? "Saving..." : "Save Mark"}
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </SheetContent>
      </Dialog>
    </div>
  );
}
