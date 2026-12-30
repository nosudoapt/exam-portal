import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  Clock,
  FileText,
  Layers,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import type { AdminExam, AdminExamPatch } from "@/lib/contract";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/controls";
import { FieldLabel, Input, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

const EMPTY_FORM: AdminExamPatch & { title: string } = {
  title: "",
  description: "",
  instructions: "",
  durationMinutes: 45,
  opensAt: null,
  closesAt: null,
  published: false,
  showScore: true,
  shuffleQuestions: false,
  requireAllowlist: false,
  autoApprove: false,
};

export function ExamsPage() {
  const [exams, setExams] = useState<AdminExam[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingExam, setEditingExam] = useState<AdminExam | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<AdminExamPatch & { title: string }>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const list = await api.getAdminExams();
      setExams(list);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function openCreate() {
    setEditingExam(null);
    setForm(EMPTY_FORM);
    setCreating(true);
  }

  function openEdit(exam: AdminExam) {
    setCreating(false);
    setEditingExam(exam);
    setForm({
      title: exam.title,
      description: exam.description,
      instructions: exam.instructions,
      durationMinutes: exam.durationMinutes,
      opensAt: exam.opensAt,
      closesAt: exam.closesAt,
      published: exam.published,
      showScore: exam.showScore,
      shuffleQuestions: exam.shuffleQuestions,
      requireAllowlist: exam.requireAllowlist,
      autoApprove: exam.autoApprove,
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      if (editingExam) {
        await api.updateAdminExam(editingExam.id, form);
      } else {
        await api.createAdminExam(form);
      }
      setEditingExam(null);
      setCreating(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    await api.deleteAdminExam(id);
    await load();
  }

  const modalOpen = creating || Boolean(editingExam);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#141726]">Exams &amp; Question Builder</h1>
          <p className="mt-1 text-sm text-[#4E5468]">
            Configure assessment windows, rules, and build questions with live candidate preview.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          New Exam
        </Button>
      </div>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="h-52 rounded-2xl bg-[#ECEAE2] animate-pulse" />
        </div>
      ) : exams.length === 0 ? (
        <div className="card-elevated rounded-2xl p-12 text-center">
          <p className="text-base font-semibold text-[#141726]">No exams yet</p>
          <p className="mt-1 text-sm text-[#676D82]">Create your first assessment to get started.</p>
          <Button className="mt-4" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Create Exam
          </Button>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {exams.map((exam) => (
            <article key={exam.id} className="card-elevated rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={
                      exam.published
                        ? "inline-flex items-center gap-1.5 rounded-full border border-[#BCE5D3] bg-[#ECF8F3] px-2.5 py-0.5 text-xs font-medium text-[#0B6342]"
                        : "inline-flex items-center gap-1.5 rounded-full border border-[#E7E5DE] bg-[#F3F2EC] px-2.5 py-0.5 text-xs font-medium text-[#4E5468]"
                    }
                  >
                    <span
                      className={
                        exam.published
                          ? "h-1.5 w-1.5 rounded-full bg-[#0F7A52]"
                          : "h-1.5 w-1.5 rounded-full bg-[#676D82]"
                      }
                    />
                    {exam.published ? "Published" : "Draft"}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Exam settings"
                      onClick={() => openEdit(exam)}
                    >
                      <Settings2 className="h-4 w-4" />
                    </Button>
                    {exams.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Delete exam"
                        className="hover:text-[#B92B37] hover:bg-[#FDF0F1]"
                        onClick={() => handleDelete(exam.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <h2 className="mt-3 text-xl font-bold text-[#141726] break-words [overflow-wrap:anywhere]">{exam.title}</h2>
                <p className="mt-1.5 text-sm text-[#4E5468] break-words [overflow-wrap:anywhere]">{exam.description}</p>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[#FAFAF7] border border-[#EFECE4] p-2.5">
                    <span className="flex items-center gap-1 text-[11px] text-[#676D82]">
                      <Clock className="h-3 w-3" /> Duration
                    </span>
                    <p className="mt-1 text-sm font-semibold text-[#141726] tabular-nums">
                      {exam.durationMinutes} min
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#FAFAF7] border border-[#EFECE4] p-2.5">
                    <span className="flex items-center gap-1 text-[11px] text-[#676D82]">
                      <FileText className="h-3 w-3" /> Questions
                    </span>
                    <p className="mt-1 text-sm font-semibold text-[#141726] tabular-nums">
                      {exam.questionCount}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#FAFAF7] border border-[#EFECE4] p-2.5">
                    <span className="flex items-center gap-1 text-[11px] text-[#676D82]">
                      <Award className="h-3 w-3" /> Marks
                    </span>
                    <p className="mt-1 text-sm font-semibold text-[#141726] tabular-nums">
                      {exam.totalMarks}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5 text-[11px]">
                  {exam.showScore && (
                    <span className="rounded-md bg-[#EEF1FA] px-2 py-0.5 font-medium text-[#1E2A5A]">
                      Show score
                    </span>
                  )}
                  {exam.requireAllowlist && (
                    <span className="rounded-md bg-[#FEF7EA] px-2 py-0.5 font-medium text-[#8A4D06]">
                      Allowlist required
                    </span>
                  )}
                  {exam.autoApprove && (
                    <span className="rounded-md bg-[#ECF8F3] px-2 py-0.5 font-medium text-[#0B6342]">
                      Auto-approve
                    </span>
                  )}
                  {exam.shuffleQuestions && (
                    <span className="rounded-md bg-[#F3F2EC] px-2 py-0.5 font-medium text-[#4E5468]">
                      Shuffled
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-[#EFECE4] flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#676D82]">
                  Closes {formatDateTime(exam.closesAt)}
                </span>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => openEdit(exam)}>
                    Settings
                  </Button>
                  <Button size="sm" asChild>
                    <Link to={`/admin/exams/${exam.id}/questions`}>
                      <Layers className="h-3.5 w-3.5" />
                      Question Builder
                    </Link>
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Exam Settings Dialog */}
      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
            setEditingExam(null);
          }
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogTitle>{editingExam ? "Exam Settings" : "Create New Exam"}</DialogTitle>
          <DialogDescription>
            Configure timing, access rules, and candidate-facing copy.
          </DialogDescription>

          <form onSubmit={handleSave} className="mt-5 space-y-4">
            <div>
              <FieldLabel htmlFor="exam-title">Title</FieldLabel>
              <Input
                id="exam-title"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Foundations Assessment"
              />
            </div>

            <div>
              <FieldLabel htmlFor="exam-desc">Description</FieldLabel>
              <Textarea
                id="exam-desc"
                rows={2}
                value={form.description || ""}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>

            <div>
              <FieldLabel htmlFor="exam-inst">Candidate instructions</FieldLabel>
              <Textarea
                id="exam-inst"
                rows={3}
                value={form.instructions || ""}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <FieldLabel htmlFor="exam-dur">Duration (min)</FieldLabel>
                <Input
                  id="exam-dur"
                  type="number"
                  min={5}
                  max={360}
                  value={form.durationMinutes ?? 45}
                  onChange={(e) =>
                    setForm({ ...form, durationMinutes: Number(e.target.value) || 45 })
                  }
                />
              </div>
              <div>
                <FieldLabel htmlFor="exam-open">Opens at (ISO)</FieldLabel>
                <Input
                  id="exam-open"
                  value={form.opensAt ? form.opensAt.slice(0, 16) : ""}
                  type="datetime-local"
                  onChange={(e) =>
                    setForm({
                      ...form,
                      opensAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                    })
                  }
                />
              </div>
              <div>
                <FieldLabel htmlFor="exam-close">Closes at (ISO)</FieldLabel>
                <Input
                  id="exam-close"
                  value={form.closesAt ? form.closesAt.slice(0, 16) : ""}
                  type="datetime-local"
                  onChange={(e) =>
                    setForm({
                      ...form,
                      closesAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                    })
                  }
                />
              </div>
            </div>

            <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] divide-y divide-[#EFECE4]">
              {[
                { key: "published" as const, label: "Published", desc: "Open to candidate registration" },
                { key: "showScore" as const, label: "Show score on submit", desc: "Display preliminary score on thank-you screen" },
                { key: "requireAllowlist" as const, label: "Require buyer allowlist", desc: "Block emails not in the allowlist" },
                { key: "autoApprove" as const, label: "Auto-approve registrations", desc: "Skip manual approval queue" },
                { key: "shuffleQuestions" as const, label: "Shuffle question order", desc: "Randomize order per candidate" },
              ].map((toggle) => (
                <div key={toggle.key} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-[#141726]">{toggle.label}</p>
                    <p className="text-xs text-[#676D82]">{toggle.desc}</p>
                  </div>
                  <Switch
                    checked={Boolean(form[toggle.key])}
                    onCheckedChange={(val) => setForm({ ...form, [toggle.key]: val })}
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setCreating(false);
                  setEditingExam(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingExam ? "Save Settings" : "Create Exam"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
