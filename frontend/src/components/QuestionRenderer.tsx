import { useEffect, useRef, useState } from "react";
import { Check, Flag, Maximize2, PenLine, X } from "lucide-react";
import type { AnswerValue, Question, QuestionPart } from "@/lib/contract";
import { cn, isGenericQuestionHeading } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/controls";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

interface QuestionRendererProps {
  question: Question;
  index: number;
  total: number;
  sectionTitle?: string | null;
  value: AnswerValue;
  flagged: boolean;
  onChange: (value: AnswerValue) => void;
  onToggleFlag: () => void;
  disabled?: boolean;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function WrittenPartsList({ parts }: { parts: QuestionPart[] }) {
  return (
    <div className="space-y-3">
      {parts.map((part, i) => (
        <div
          key={`${part.label}-${i}`}
          className="grid grid-cols-[auto_1fr] items-baseline gap-x-2.5 text-[15px] sm:text-base leading-relaxed text-[#141726]"
        >
          <span className="font-semibold text-[#1E2A5A] tabular-nums">{part.label}</span>
          <div className="min-w-0 break-words [overflow-wrap:anywhere]">
            <span>{part.text}</span>
            {typeof part.marks === "number" && (
              <span className="ml-2 inline-flex items-center rounded-md bg-[#F3F2EC] px-1.5 py-0.5 text-[11px] font-medium text-[#4E5468] tabular-nums align-middle">
                {part.marks} {part.marks === 1 ? "mark" : "marks"}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function QuestionRenderer({
  question,
  index,
  total,
  sectionTitle,
  value,
  flagged,
  onChange,
  onToggleFlag,
  disabled = false,
}: QuestionRendererProps) {
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (question.type === "paragraph" && textareaRef.current) {
      const el = textareaRef.current;
      el.style.height = "auto";
      el.style.height = `${Math.max(150, el.scrollHeight)}px`;
    }
  }, [question.id, question.type, value]);

  const stringVal = typeof value === "string" ? value : "";
  const arrayVal = Array.isArray(value) ? value : [];
  const paperNum = question.number ?? index + 1;
  const isWritten = question.type === "written";

  function toggleCheckbox(optionId: string) {
    if (disabled) return;
    if (arrayVal.includes(optionId)) {
      const next = arrayVal.filter((id) => id !== optionId);
      onChange(next.length > 0 ? next : []);
    } else {
      onChange([...arrayVal, optionId]);
    }
  }

  return (
    <article aria-label={`Question ${paperNum}`} className="card-elevated rounded-2xl p-5 sm:p-8 transition-all break-words [overflow-wrap:anywhere]">
      {/* Top metadata row */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 pb-4 border-b border-[#EFECE4] sm:gap-x-3">
        <div className="contents sm:flex sm:flex-1 sm:min-w-0 sm:flex-wrap sm:items-center sm:gap-2">
          <span className="order-1 inline-flex shrink-0 items-center rounded-lg bg-[#EEF1FA] px-2.5 py-1 text-xs font-semibold text-[#1E2A5A] tabular-nums">
            Q{paperNum} <span className="ml-1 font-normal text-[#4E5468]">of {total}</span>
          </span>
          {sectionTitle && (
            <span className="order-3 basis-full sm:order-2 sm:basis-auto min-w-0 text-xs font-medium leading-relaxed text-[#676D82] break-words [overflow-wrap:anywhere]">
              {sectionTitle}
            </span>
          )}
        </div>

        <div className="order-2 ml-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="rounded-lg bg-[#F3F2EC] px-2 sm:px-2.5 py-1 text-xs font-medium text-[#4E5468] tabular-nums">
            {question.marks} {question.marks === 1 ? "mark" : "marks"}
          </span>
          {isWritten ? (
            <span className="inline-flex items-center gap-1 rounded-lg border border-[#D4DCF3] bg-[#F7F9FE] px-2 py-1 text-[11px] font-medium text-[#1E2A5A]">
              <PenLine className="h-3 w-3" aria-hidden="true" />
              Answer on paper
            </span>
          ) : (
            question.required && (
              <span className="rounded-lg bg-[#FDF0F1] px-2 py-1 text-[11px] font-medium text-[#9C222D]">
                Required
              </span>
            )
          )}
          <button
            type="button"
            onClick={onToggleFlag}
            disabled={disabled}
            aria-pressed={flagged}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8]",
              flagged
                ? "border-[#F6D8A4] bg-[#FEF7EA] text-[#8A4D06]"
                : "border-[#E7E5DE] bg-white text-[#4E5468] hover:bg-[#F3F2EC]"
            )}
          >
            <Flag className={cn("h-3.5 w-3.5", flagged && "fill-[#A85E08] text-[#A85E08]")} />
            <span>{flagged ? "Flagged" : "Flag"}</span>
          </button>
        </div>
      </div>

      {/* Prompt & Written Parts */}
      <div className="mt-5 space-y-4">
        {question.prompt && !(isWritten && isGenericQuestionHeading(question.prompt, paperNum)) && (
          <h2 className="text-[17px] sm:text-xl font-semibold leading-relaxed text-[#141726]">
            {question.prompt}
          </h2>
        )}
        {question.helpText && (
          <p className="text-sm text-[#4E5468] leading-relaxed">{question.helpText}</p>
        )}

        {isWritten && question.parts && question.parts.length > 0 && (
          <WrittenPartsList parts={question.parts} />
        )}
      </div>

      {/* OR Alternatives for Written Questions */}
      {isWritten && question.alternatives && question.alternatives.length > 0 && (
        <div className="mt-6 space-y-5">
          {question.alternatives.map((alt, altIdx) => (
            <div key={altIdx}>
              <div className="flex items-center gap-3 my-4" role="separator" aria-label="OR alternative">
                <span className="h-px flex-1 bg-[#E7E5DE]" />
                <span className="rounded-full border border-[#D4DCF3] bg-[#EEF1FA] px-3 py-0.5 text-xs font-bold tracking-wider text-[#1E2A5A]">
                  OR
                </span>
                <span className="h-px flex-1 bg-[#E7E5DE]" />
              </div>

              <div className="rounded-2xl border border-[#E7E5DE] bg-[#FAFAF7] p-4 sm:p-5 space-y-3">
                {alt.prompt && (
                  <p className="text-[15px] sm:text-base font-medium leading-relaxed text-[#141726]">
                    {alt.prompt}
                  </p>
                )}
                {alt.parts && alt.parts.length > 0 && <WrittenPartsList parts={alt.parts} />}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Question Image */}
      {question.imageUrl && (
        <div className="mt-5 overflow-hidden rounded-xl border border-[#E7E5DE] bg-[#FAFAF7]">
          <img
            src={question.imageUrl}
            alt="Question reference diagram"
            className="max-h-72 w-full object-contain p-3 cursor-zoom-in"
            onClick={() => setZoomSrc(question.imageUrl || null)}
          />
          <div className="flex items-center justify-between border-t border-[#EFECE4] bg-white px-3.5 py-2">
            <span className="text-xs text-[#676D82]">Reference diagram</span>
            <button
              type="button"
              onClick={() => setZoomSrc(question.imageUrl || null)}
              aria-label="Zoom image"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5DE] bg-[#FAFAF7] px-2.5 py-1 text-xs font-medium text-[#141726] hover:bg-[#F3F2EC] cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#1E2A5A]" />
              Zoom image
            </button>
          </div>
        </div>
      )}

      {/* Answer Controls (omitted for written on-paper questions) */}
      {!isWritten && (
        <div className="mt-6">
          {question.type === "multiple_choice" && (
            <div role="radiogroup" aria-label={question.prompt} className="space-y-2.5">
              {(question.options || []).map((opt, optIdx) => {
                const selected = stringVal === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={disabled}
                    onClick={() => onChange(opt.id)}
                    className={cn(
                      "group flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all duration-150 cursor-pointer",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8] focus-visible:ring-offset-2",
                      "disabled:cursor-not-allowed disabled:opacity-75",
                      selected
                        ? "border-[#1E2A5A] bg-[#EEF1FA]/70 shadow-[0_0_0_1px_#1E2A5A]"
                        : "border-[#E7E5DE] bg-white hover:border-[#C5C1B5] hover:bg-[#FAFAF7]"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold transition-colors",
                        selected
                          ? "bg-[#1E2A5A] text-white"
                          : "bg-[#F3F2EC] text-[#4E5468] group-hover:bg-[#E7E5DE]"
                      )}
                    >
                      {LETTERS[optIdx] || optIdx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block text-sm sm:text-[15px] font-medium text-[#141726] leading-relaxed break-words [overflow-wrap:anywhere]">
                        {opt.label}
                      </span>
                      {opt.imageUrl && (
                        <img
                          src={opt.imageUrl}
                          alt={opt.label}
                          className="mt-2.5 max-h-36 rounded-lg border border-[#E7E5DE] object-contain"
                        />
                      )}
                    </div>
                    <span
                      className={cn(
                        "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                        selected ? "border-[#1E2A5A] bg-[#1E2A5A]" : "border-[#C6C2B6]"
                      )}
                      aria-hidden="true"
                    >
                      {selected && <span className="h-2 w-2 rounded-full bg-white" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {question.type === "checkboxes" && (
            <div role="group" aria-label={question.prompt} className="space-y-2.5">
              <p className="text-xs font-medium text-[#676D82] mb-2">Select all that apply.</p>
              {(question.options || []).map((opt) => {
                const checked = arrayVal.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    disabled={disabled}
                    onClick={() => toggleCheckbox(opt.id)}
                    className={cn(
                      "flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-all duration-150 cursor-pointer",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8] focus-visible:ring-offset-2",
                      "disabled:cursor-not-allowed disabled:opacity-75",
                      checked
                        ? "border-[#1E2A5A] bg-[#EEF1FA]/70 shadow-[0_0_0_1px_#1E2A5A]"
                        : "border-[#E7E5DE] bg-white hover:border-[#C5C1B5] hover:bg-[#FAFAF7]"
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                        checked
                          ? "border-[#1E2A5A] bg-[#1E2A5A] text-white"
                          : "border-[#C6C2B6] bg-white"
                      )}
                      aria-hidden="true"
                    >
                      {checked && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block text-sm sm:text-[15px] font-medium text-[#141726] leading-relaxed break-words [overflow-wrap:anywhere]">
                        {opt.label}
                      </span>
                      {opt.imageUrl && (
                        <img
                          src={opt.imageUrl}
                          alt={opt.label}
                          className="mt-2.5 max-h-36 rounded-lg border border-[#E7E5DE] object-contain"
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {question.type === "dropdown" && (
            <div className="max-w-md">
              <label
                htmlFor={`dd-${question.id}`}
                className="block text-xs font-medium text-[#4E5468] mb-2"
              >
                Choose one option
              </label>
              <Select
                value={stringVal || undefined}
                onValueChange={(val) => onChange(val)}
                disabled={disabled}
              >
                <SelectTrigger id={`dd-${question.id}`} className="h-12 text-sm">
                  <SelectValue placeholder="Select an answer..." />
                </SelectTrigger>
                <SelectContent>
                  {(question.options || []).map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {question.type === "true_false" && (
            <div
              role="radiogroup"
              aria-label={question.prompt}
              className="grid grid-cols-2 gap-3 max-w-md"
            >
              {[
                { id: "true", label: "True" },
                { id: "false", label: "False" },
              ].map((opt) => {
                const selected = stringVal === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={disabled}
                    onClick={() => onChange(opt.id)}
                    className={cn(
                      "flex items-center justify-center gap-2.5 rounded-xl border px-5 py-4 text-sm font-semibold transition-all cursor-pointer",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8] focus-visible:ring-offset-2",
                      "disabled:cursor-not-allowed disabled:opacity-75",
                      selected
                        ? "border-[#1E2A5A] bg-[#1E2A5A] text-white shadow-sm"
                        : "border-[#E7E5DE] bg-white text-[#141726] hover:border-[#C5C1B5] hover:bg-[#FAFAF7]"
                    )}
                  >
                    {selected && <Check className="h-4 w-4" />}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          {question.type === "short_answer" && (
            <div className="max-w-xl">
              <label htmlFor={`sa-${question.id}`} className="sr-only">
                Your short answer
              </label>
              <Input
                id={`sa-${question.id}`}
                value={stringVal}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Type your concise answer here..."
                className="h-12 text-[15px]"
                maxLength={240}
              />
              <div className="mt-1.5 flex justify-end">
                <span className="text-xs text-[#676D82] tabular-nums">
                  {stringVal.length} / 240 characters
                </span>
              </div>
            </div>
          )}

          {question.type === "paragraph" && (
            <div>
              <label htmlFor={`pg-${question.id}`} className="sr-only">
                Your detailed response
              </label>
              <textarea
                ref={textareaRef}
                id={`pg-${question.id}`}
                value={stringVal}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
                placeholder="Write a clear, structured response..."
                rows={5}
                className="w-full rounded-xl border border-[#D4D1C7] bg-white px-4 py-3 text-[15px] leading-relaxed text-[#141726] placeholder:text-[#868B9E] transition-colors hover:border-[#B6B2A6] focus-visible:outline-none focus-visible:border-[#1E2A5A] focus-visible:ring-2 focus-visible:ring-[#3B52A8]/20 resize-none disabled:bg-[#F3F2EC] disabled:opacity-75"
              />
              <div className="mt-1.5 flex items-center justify-between text-xs text-[#676D82] tabular-nums">
                <span>{stringVal.trim() ? stringVal.trim().split(/\s+/).length : 0} words</span>
                <span>{stringVal.length} characters</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Image zoom lightbox */}
      <Dialog open={Boolean(zoomSrc)} onOpenChange={(open) => !open && setZoomSrc(null)}>
        <DialogContent className="max-w-3xl p-3 bg-[#141726] border-[#2A2F45]" showClose={false}>
          <DialogTitle className="sr-only">Zoomed question image</DialogTitle>
          <div className="relative">
            <button
              type="button"
              onClick={() => setZoomSrc(null)}
              aria-label="Close image preview"
              className="absolute right-2 top-2 rounded-lg bg-white/15 p-2 text-white hover:bg-white/25 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            {zoomSrc && (
              <img
                src={zoomSrc}
                alt="Zoomed diagram"
                className="w-full max-h-[80vh] object-contain rounded-xl bg-white p-4"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}
