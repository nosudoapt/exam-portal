import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  FolderPlus,
  GripVertical,
  ImagePlus,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import type {
  AdminExam,
  AdminQuestion,
  AnswerValue,
  ExamSection,
  QuestionOption,
  QuestionType,
} from "@/lib/contract";
import { cn, QUESTION_TYPE_LABELS } from "@/lib/utils";
import { QuestionRenderer } from "@/components/QuestionRenderer";
import { Button } from "@/components/ui/button";
import {
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@/components/ui/controls";
import { FieldLabel, Input, Textarea } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

function SortableQuestionRow({
  question,
  index,
  sectionTitle,
  onEdit,
  onDuplicate,
  onDelete,
}: {
  question: AdminQuestion;
  index: number;
  sectionTitle?: string;
  onEdit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: question.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "card-subtle rounded-2xl p-4 sm:p-5 flex items-start gap-3 transition-shadow",
        isDragging && "shadow-xl ring-2 ring-[#1E2A5A]/25 z-10"
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder question ${index + 1}`}
        className="mt-1 rounded-lg p-1.5 text-[#676D82] hover:bg-[#F3F2EC] hover:text-[#141726] cursor-grab active:cursor-grabbing shrink-0"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-md bg-[#EEF1FA] px-2 py-0.5 text-xs font-semibold text-[#1E2A5A] tabular-nums">
            Q{index + 1}
          </span>
          <span className="rounded-md bg-[#F3F2EC] px-2 py-0.5 text-xs font-medium text-[#4E5468]">
            {QUESTION_TYPE_LABELS[question.type]}
          </span>
          <span className="rounded-md bg-[#FAFAF7] border border-[#E7E5DE] px-2 py-0.5 text-xs font-medium text-[#4E5468] tabular-nums">
            {question.marks} {question.marks === 1 ? "mark" : "marks"}
          </span>
          {question.required && (
            <span className="rounded-md bg-[#FDF0F1] px-2 py-0.5 text-[11px] font-medium text-[#9C222D]">
              Required
            </span>
          )}
          {question.imageUrl && (
            <span className="rounded-md bg-[#ECF8F3] px-2 py-0.5 text-[11px] font-medium text-[#0B6342]">
              Image attached
            </span>
          )}
          {sectionTitle && (
            <span className="min-w-0 max-w-full text-xs text-[#676D82] break-words [overflow-wrap:anywhere]">{sectionTitle}</span>
          )}
        </div>

        <p className="mt-2 text-sm sm:text-[15px] font-medium text-[#141726] leading-snug break-words [overflow-wrap:anywhere]">
          {question.prompt}
        </p>

        {question.options && question.options.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {question.options.map((opt) => {
              const isCorrect = Array.isArray(question.correctAnswer)
                ? question.correctAnswer.includes(opt.id)
                : question.correctAnswer === opt.id;
              return (
                <span
                  key={opt.id}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs",
                    isCorrect
                      ? "border-[#BCE5D3] bg-[#ECF8F3] text-[#0B6342] font-medium"
                      : "border-[#E7E5DE] bg-[#FAFAF7] text-[#4E5468]"
                  )}
                >
                  {isCorrect && <Check className="h-3 w-3" />}
                  {opt.label}
                </span>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <Button variant="ghost" size="icon" aria-label="Edit question" onClick={onEdit}>
          <Pencil className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Duplicate question" onClick={onDuplicate}>
          <Copy className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Delete question"
          className="hover:text-[#B92B37] hover:bg-[#FDF0F1]"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

const CHOICE_TYPES: QuestionType[] = ["multiple_choice", "checkboxes", "dropdown"];

export function QuestionBuilderPage() {
  const { examId } = useParams<{ examId: string }>();
  const [exam, setExam] = useState<AdminExam | null>(null);
  const [sections, setSections] = useState<ExamSection[]>([]);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [loading, setLoading] = useState(true);

  // Question editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<AdminQuestion, "id" | "position">>({
    sectionId: null,
    type: "multiple_choice",
    prompt: "",
    helpText: "",
    imageUrl: null,
    options: [
      { id: "opt-1", label: "Option A" },
      { id: "opt-2", label: "Option B" },
    ],
    correctAnswer: "opt-1",
    marks: 2,
    required: true,
  });
  const [uploadingImage, setUploadingImage] = useState(false);
  const [saving, setSaving] = useState(false);

  // Section modal
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [newSectionDesc, setNewSectionDesc] = useState("");

  // CSV Import modal
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    'section,type,prompt,helpText,options,correctAnswer,marks,required\nSection 1,multiple_choice,"Which port does HTTPS use by default?","","80|443|8080|22","443",2,true'
  );
  const [csvResult, setCsvResult] = useState<string | null>(null);

  // Preview as candidate modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, AnswerValue>>({});
  const [previewFlagged, setPreviewFlagged] = useState<Set<string>>(new Set());

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const load = useCallback(async () => {
    if (!examId) return;
    try {
      const [ex, data] = await Promise.all([
        api.getAdminExam(examId),
        api.getExamQuestions(examId),
      ]);
      setExam(ex);
      setSections(data.sections);
      setQuestions(data.questions);
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    load();
  }, [load]);

  const sectionsById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sections) map.set(s.id, s.title);
    return map;
  }, [sections]);

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id || !examId) return;
    const oldIndex = questions.findIndex((q) => q.id === active.id);
    const newIndex = questions.findIndex((q) => q.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const next = arrayMove(questions, oldIndex, newIndex);
    setQuestions(next);
    await api.reorderQuestions(
      examId,
      next.map((q) => q.id)
    );
  }

  function openNewQuestion() {
    setEditingId(null);
    setDraft({
      sectionId: sections[0]?.id ?? null,
      type: "multiple_choice",
      prompt: "",
      helpText: "",
      imageUrl: null,
      options: [
        { id: `opt-${Date.now()}-1`, label: "" },
        { id: `opt-${Date.now()}-2`, label: "" },
      ],
      correctAnswer: null,
      marks: 2,
      required: true,
    });
    setEditorOpen(true);
  }

  function openEditQuestion(q: AdminQuestion) {
    setEditingId(q.id);
    setDraft({
      sectionId: q.sectionId ?? null,
      type: q.type,
      prompt: q.prompt,
      helpText: q.helpText ?? "",
      imageUrl: q.imageUrl ?? null,
      options: q.options ? structuredClone(q.options) : [],
      correctAnswer: q.correctAnswer ?? null,
      marks: q.marks,
      required: q.required,
    });
    setEditorOpen(true);
  }

  async function handleSaveQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!examId || !draft.prompt.trim()) return;
    setSaving(true);
    try {
      const payload: Omit<AdminQuestion, "id" | "position"> = {
        ...draft,
        options: CHOICE_TYPES.includes(draft.type) ? draft.options : undefined,
      };
      if (editingId) {
        await api.updateQuestion(editingId, payload);
      } else {
        await api.createQuestion(examId, payload);
      }
      setEditorOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function handleDuplicate(id: string) {
    await api.duplicateQuestion(id);
    await load();
  }

  async function handleDelete(id: string) {
    await api.deleteQuestion(id);
    await load();
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const res = await api.uploadImage(file);
      setDraft((prev) => ({ ...prev, imageUrl: res.url }));
    } finally {
      setUploadingImage(false);
      e.target.value = "";
    }
  }

  async function handleCreateSection(e: React.FormEvent) {
    e.preventDefault();
    if (!examId || !newSectionTitle.trim()) return;
    await api.createSection(examId, {
      title: newSectionTitle.trim(),
      description: newSectionDesc.trim() || undefined,
    });
    setNewSectionTitle("");
    setNewSectionDesc("");
    setSectionModalOpen(false);
    await load();
  }

  async function handleImportCsv() {
    if (!examId || !csvText.trim()) return;
    const res = await api.importQuestionsCsv(examId, csvText);
    setCsvResult(`Imported ${res.imported} question(s). ${res.errors.length} row error(s).`);
    await load();
  }

  function updateOption(idx: number, patch: Partial<QuestionOption>) {
    setDraft((prev) => {
      const opts = [...(prev.options || [])];
      opts[idx] = { ...opts[idx], ...patch };
      return { ...prev, options: opts };
    });
  }

  function addOption() {
    setDraft((prev) => ({
      ...prev,
      options: [
        ...(prev.options || []),
        { id: `opt-${Date.now()}-${(prev.options || []).length + 1}`, label: "" },
      ],
    }));
  }

  function removeOption(idx: number) {
    setDraft((prev) => {
      const opts = [...(prev.options || [])];
      opts.splice(idx, 1);
      return { ...prev, options: opts };
    });
  }

  function toggleCorrectOption(optId: string) {
    setDraft((prev) => {
      if (prev.type === "checkboxes") {
        const arr = Array.isArray(prev.correctAnswer) ? [...prev.correctAnswer] : [];
        const next = arr.includes(optId) ? arr.filter((x) => x !== optId) : [...arr, optId];
        return { ...prev, correctAnswer: next };
      }
      return { ...prev, correctAnswer: optId };
    });
  }

  const totalMarks = questions.reduce((acc, q) => acc + (Number(q.marks) || 0), 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/admin/exams"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4E5468] hover:text-[#1E2A5A]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Exams
          </Link>
          <h1 className="mt-1.5 text-2xl font-bold text-[#141726]">
            {exam ? exam.title : "Question Builder"}
          </h1>
          <p className="mt-1 text-sm text-[#4E5468] tabular-nums">
            {questions.length} questions · {totalMarks} total marks · {sections.length} sections · Drag handle to reorder
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setSectionModalOpen(true)}>
            <FolderPlus className="h-4 w-4" />
            Add Section
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCsvResult(null);
              setCsvOpen(true);
            }}
          >
            <Upload className="h-4 w-4" />
            Import CSV
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={questions.length === 0}
            onClick={() => {
              setPreviewIdx(0);
              setPreviewOpen(true);
            }}
          >
            <Eye className="h-4 w-4" />
            Preview as Candidate
          </Button>
          <Button size="sm" onClick={openNewQuestion}>
            <Plus className="h-4 w-4" />
            Add Question
          </Button>
        </div>
      </div>

      {/* Sections Strip */}
      {sections.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {sections.map((sec) => (
            <span
              key={sec.id}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E7E5DE] bg-white px-3 py-1.5 text-xs font-medium text-[#141726]"
            >
              <span>{sec.title}</span>
              <span className="text-[#676D82] tabular-nums">
                ({questions.filter((q) => q.sectionId === sec.id).length})
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Sortable Question List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-[#ECEAE2] animate-pulse" />
          ))}
        </div>
      ) : questions.length === 0 ? (
        <div className="card-elevated rounded-2xl p-12 text-center">
          <p className="text-base font-semibold text-[#141726]">No questions in this exam</p>
          <p className="mt-1 text-sm text-[#676D82]">
            Add questions manually or import a CSV to populate this assessment.
          </p>
          <Button className="mt-4" onClick={openNewQuestion}>
            <Plus className="h-4 w-4" />
            Add First Question
          </Button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={questions.map((q) => q.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-3">
              {questions.map((q, idx) => (
                <SortableQuestionRow
                  key={q.id}
                  question={q}
                  index={idx}
                  sectionTitle={q.sectionId ? sectionsById.get(q.sectionId) : undefined}
                  onEdit={() => openEditQuestion(q)}
                  onDuplicate={() => handleDuplicate(q.id)}
                  onDelete={() => handleDelete(q.id)}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {/* Question Editor Dialog */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>{editingId ? "Edit Question" : "Add Question"}</DialogTitle>
          <DialogDescription>
            Configure question type, options, correct answer key, and marks.
          </DialogDescription>

          <form onSubmit={handleSaveQuestion} className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <FieldLabel>Question Type</FieldLabel>
                <Select
                  value={draft.type}
                  onValueChange={(val) => {
                    const nextType = val as QuestionType;
                    setDraft((prev) => ({
                      ...prev,
                      type: nextType,
                      options:
                        CHOICE_TYPES.includes(nextType) && (!prev.options || prev.options.length === 0)
                          ? [
                              { id: `opt-${Date.now()}-1`, label: "Option A" },
                              { id: `opt-${Date.now()}-2`, label: "Option B" },
                            ]
                          : prev.options,
                      correctAnswer: nextType === "checkboxes" ? [] : nextType === "true_false" ? "true" : null,
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(QUESTION_TYPE_LABELS) as QuestionType[]).map((t) => (
                      <SelectItem key={t} value={t}>
                        {QUESTION_TYPE_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <FieldLabel>Section</FieldLabel>
                <Select
                  value={draft.sectionId || "none"}
                  onValueChange={(val) =>
                    setDraft({ ...draft, sectionId: val === "none" ? null : val })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="No section" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No section</SelectItem>
                    {sections.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <FieldLabel htmlFor="q-marks">Marks</FieldLabel>
                <Input
                  id="q-marks"
                  type="number"
                  min={0}
                  max={100}
                  value={draft.marks}
                  onChange={(e) => setDraft({ ...draft, marks: Number(e.target.value) || 0 })}
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="q-prompt">Question prompt</FieldLabel>
              <Textarea
                id="q-prompt"
                required
                rows={3}
                value={draft.prompt}
                onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                placeholder="Write a clear, unambiguous question..."
              />
            </div>

            <div>
              <FieldLabel htmlFor="q-help">Help text (optional)</FieldLabel>
              <Input
                id="q-help"
                value={draft.helpText || ""}
                onChange={(e) => setDraft({ ...draft, helpText: e.target.value })}
                placeholder="Hint or formatting note shown below the prompt"
              />
            </div>

            {/* Image Upload */}
            <div className="rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#141726]">Reference Image</span>
                <div className="flex items-center gap-2">
                  {draft.imageUrl && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setDraft({ ...draft, imageUrl: null })}
                    >
                      Remove
                    </Button>
                  )}
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4D1C7] bg-white px-3 py-1.5 text-xs font-medium text-[#141726] hover:bg-[#FAFAF7] cursor-pointer">
                    <ImagePlus className="h-3.5 w-3.5" />
                    {uploadingImage ? "Uploading..." : "Upload Image"}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>
              {draft.imageUrl && (
                <img
                  src={draft.imageUrl}
                  alt="Attached question diagram"
                  className="mt-3 max-h-40 rounded-lg border border-[#E7E5DE] bg-white p-1.5 object-contain"
                />
              )}
            </div>

            {/* Choice options editor */}
            {CHOICE_TYPES.includes(draft.type) && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <FieldLabel className="mb-0">
                    Options (mark correct answer{draft.type === "checkboxes" ? "s" : ""})
                  </FieldLabel>
                  <Button type="button" variant="outline" size="sm" onClick={addOption}>
                    <Plus className="h-3.5 w-3.5" />
                    Add Option
                  </Button>
                </div>
                {(draft.options || []).map((opt, idx) => {
                  const isCorrect = Array.isArray(draft.correctAnswer)
                    ? draft.correctAnswer.includes(opt.id)
                    : draft.correctAnswer === opt.id;
                  return (
                    <div key={opt.id} className="flex items-center gap-2">
                      <Checkbox
                        checked={isCorrect}
                        onCheckedChange={() => toggleCorrectOption(opt.id)}
                        aria-label={`Mark option ${idx + 1} correct`}
                      />
                      <Input
                        value={opt.label}
                        onChange={(e) => updateOption(idx, { label: e.target.value })}
                        placeholder={`Option ${idx + 1}`}
                        className="h-10"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={(draft.options || []).length <= 2}
                        onClick={() => removeOption(idx)}
                        aria-label="Remove option"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* True/False answer key */}
            {draft.type === "true_false" && (
              <div>
                <FieldLabel>Correct Answer</FieldLabel>
                <div className="flex gap-2">
                  {["true", "false"].map((val) => (
                    <Button
                      key={val}
                      type="button"
                      variant={draft.correctAnswer === val ? "primary" : "outline"}
                      size="sm"
                      onClick={() => setDraft({ ...draft, correctAnswer: val })}
                    >
                      {val === "true" ? "True" : "False"}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl border border-[#E7E5DE] bg-[#FAFAF7] px-4 py-3">
              <div>
                <p className="text-sm font-medium text-[#141726]">Required question</p>
                <p className="text-xs text-[#676D82]">Highlight if left unanswered during review</p>
              </div>
              <Switch
                checked={draft.required}
                onCheckedChange={(val) => setDraft({ ...draft, required: val })}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditorOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save Changes" : "Create Question"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Section Dialog */}
      <Dialog open={sectionModalOpen} onOpenChange={setSectionModalOpen}>
        <DialogContent>
          <DialogTitle>Add Section</DialogTitle>
          <DialogDescription>Group related questions into logical exam sections.</DialogDescription>
          <form onSubmit={handleCreateSection} className="mt-4 space-y-4">
            <div>
              <FieldLabel htmlFor="sec-title">Section title</FieldLabel>
              <Input
                id="sec-title"
                required
                placeholder="e.g. Section 3: Practical Debugging"
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="sec-desc">Description (optional)</FieldLabel>
              <Input
                id="sec-desc"
                value={newSectionDesc}
                onChange={(e) => setNewSectionDesc(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setSectionModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create Section</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* CSV Import Dialog */}
      <Dialog open={csvOpen} onOpenChange={setCsvOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>Import Questions from CSV</DialogTitle>
          <DialogDescription>
            Columns: section, type, prompt, helpText, options (pipe-separated), correctAnswer, marks, required.
          </DialogDescription>
          <div className="mt-4 space-y-3">
            <Textarea
              rows={7}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="font-mono text-xs"
            />
            {csvResult && (
              <p className="rounded-xl border border-[#BCE5D3] bg-[#ECF8F3] px-3.5 py-2 text-xs font-medium text-[#0B6342]">
                {csvResult}
              </p>
            )}
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCsvOpen(false)}>
              Close
            </Button>
            <Button onClick={handleImportCsv}>Import Questions</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Preview as Candidate Dialog (reuses real QuestionRenderer!) */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-3xl bg-[#FAFAF7] p-5 sm:p-6">
          <div className="flex items-center justify-between pr-8 pb-3 border-b border-[#E7E5DE]">
            <div>
              <DialogTitle>Candidate Preview</DialogTitle>
              <DialogDescription>
                Interactive preview using the exact candidate exam renderer.
              </DialogDescription>
            </div>
          </div>

          {questions[previewIdx] && (
            <div className="mt-4">
              <QuestionRenderer
                question={questions[previewIdx]}
                index={previewIdx}
                total={questions.length}
                sectionTitle={
                  questions[previewIdx].sectionId
                    ? sectionsById.get(questions[previewIdx].sectionId!)
                    : null
                }
                value={previewAnswers[questions[previewIdx].id] ?? null}
                flagged={previewFlagged.has(questions[previewIdx].id)}
                onChange={(val) =>
                  setPreviewAnswers((prev) => ({
                    ...prev,
                    [questions[previewIdx].id]: val,
                  }))
                }
                onToggleFlag={() =>
                  setPreviewFlagged((prev) => {
                    const next = new Set(prev);
                    const id = questions[previewIdx].id;
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
              />

              <div className="mt-4 flex items-center justify-between">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={previewIdx === 0}
                  onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                >
                  Previous
                </Button>
                <span className="text-xs text-[#676D82] tabular-nums">
                  {previewIdx + 1} / {questions.length}
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={previewIdx >= questions.length - 1}
                  onClick={() => setPreviewIdx((i) => Math.min(questions.length - 1, i + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
