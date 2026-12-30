import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  RefreshCw,
  RotateCcw,
  Upload,
} from "lucide-react";
import { api, ApiError, uploadFileWithProgress } from "@/lib/api";
import type { AnswerSheet } from "@/lib/contract";
import { cn, formatDateTime, formatFileSize } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const DEFAULT_ACCEPT = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/heic",
  "image/webp",
];
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

function guessContentType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".heic") || lower.endsWith(".heif")) return "image/heic";
  if (lower.endsWith(".webp")) return "image/webp";
  return "application/octet-stream";
}

interface AnswerSheetUploaderProps {
  answerSheet: AnswerSheet | null;
  maxBytes?: number;
  acceptedTypes?: string[];
  disabled?: boolean;
  onUploaded: (sheet: AnswerSheet) => void;
}

export function AnswerSheetUploader({
  answerSheet,
  maxBytes = DEFAULT_MAX_BYTES,
  acceptedTypes = DEFAULT_ACCEPT,
  disabled = false,
  onUploaded,
}: AnswerSheetUploaderProps) {
  const fileInputId = useId();
  const cameraInputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState<"preparing" | "uploading" | "completing">("preparing");
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  const acceptAttr = Array.from(
    new Set([
      ...acceptedTypes,
      ".pdf",
      ".jpg",
      ".jpeg",
      ".png",
      ".heic",
      ".webp",
    ])
  ).join(",");

  async function processFile(file: File) {
    setError(null);
    setFailedFile(null);

    const contentType = guessContentType(file);
    if (!acceptedTypes.includes(contentType)) {
      setError(
        "Unsupported file format. Please upload a PDF or an image (JPG, PNG, HEIC, or WEBP)."
      );
      return;
    }

    if (file.size === 0) {
      setError("The selected file appears to be empty. Please choose a valid file.");
      return;
    }

    if (file.size > maxBytes) {
      setError(
        `File is too large (${formatFileSize(file.size)}). Maximum allowed size is ${formatFileSize(maxBytes)}.`
      );
      return;
    }

    setUploading(true);
    setUploadingName(file.name);
    setProgress(0);
    setPhase("preparing");

    try {
      const presigned = await api.requestAnswerSheetUploadUrl({
        filename: file.name,
        contentType,
        sizeBytes: file.size,
      });

      let highest = 0;
      let transferActive = true;
      setPhase("uploading");
      try {
        await uploadFileWithProgress(
          presigned.uploadUrl,
          file,
          presigned.headers,
          (pct) => {
            if (!transferActive || !Number.isFinite(pct)) return;
            // Reserve 100% for successful completion by the server.
            const next = Math.max(highest, Math.min(99, Math.max(0, Math.round(pct))));
            highest = next;
            setProgress(next);
          }
        );
      } finally {
        transferActive = false;
      }

      setPhase("completing");
      const completed = await api.completeAnswerSheetUpload({ key: presigned.key, filename: file.name });
      setProgress(100);

      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
      if (contentType.startsWith("image/")) {
        setLocalPreviewUrl(URL.createObjectURL(file));
      } else {
        setLocalPreviewUrl(null);
      }

      onUploaded(completed);
    } catch (err) {
      setFailedFile(file);
      if (err instanceof ApiError) {
        if (err.code === "too_large") {
          setError(`File exceeds the maximum allowed size of ${formatFileSize(maxBytes)}.`);
        } else if (err.code === "invalid_type") {
          setError("Unsupported file type. Upload a PDF or image (JPG, PNG, HEIC, WEBP).");
        } else {
          setError(err.message);
        }
      } else {
        setError("Upload failed. Check your connection and try again.");
      }
    } finally {
      setUploading(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      void processFile(file);
    }
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    if (disabled || uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  }

  const isImage = answerSheet?.contentType.startsWith("image/");
  const previewSrc = isImage ? localPreviewUrl || answerSheet?.viewUrl || null : null;

  return (
    <section
      aria-labelledby="answer-sheet-heading"
      className="card-elevated rounded-2xl p-5 sm:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EFECE4] pb-4">
        <div>
          <span className="inline-flex items-center rounded-lg bg-[#EEF1FA] px-2.5 py-1 text-xs font-semibold text-[#1E2A5A]">
            Final Required Step
          </span>
          <h2
            id="answer-sheet-heading"
            className="mt-2 text-lg sm:text-xl font-semibold text-[#141726]"
          >
            Upload Written Answer Sheet
          </h2>
          <p className="mt-1 text-sm text-[#4E5468] leading-relaxed">
            Scan all written pages for Sections B to E into{" "}
            <span className="font-semibold text-[#141726]">ONE PDF</span> (preferred) or upload a
            clear image. Maximum size {formatFileSize(maxBytes)}.
          </p>
        </div>
        {answerSheet && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BCE5D3] bg-[#ECF8F3] px-3 py-1 text-xs font-semibold text-[#0B6342]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Uploaded
          </span>
        )}
      </div>

      {/* Hidden inputs for file picker & mobile camera */}
      <input
        ref={fileInputRef}
        id={fileInputId}
        type="file"
        accept={acceptAttr}
        disabled={disabled || uploading}
        onChange={handleFileChange}
        className="sr-only"
      />
      <input
        ref={cameraInputRef}
        id={cameraInputId}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled || uploading}
        onChange={handleFileChange}
        className="sr-only"
      />

      {/* Inline error */}
      {error && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3.5 text-sm text-[#9C222D]"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span className="break-words [overflow-wrap:anywhere]">{error}</span>
          </div>
          {failedFile && !uploading && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white border-[#F5C2C7] text-[#9C222D]"
              onClick={() => void processFile(failedFile)}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry upload
            </Button>
          )}
        </div>
      )}

      {/* Upload progress bar */}
      {uploading && (
        <div className="mt-5 rounded-2xl border border-[#D4DCF3] bg-[#F7F9FE] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span role="status" className="font-medium text-[#141726] break-words [overflow-wrap:anywhere]">
              {phase === "preparing"
                ? `Preparing to upload ${uploadingName || "answer sheet"}...`
                : phase === "completing"
                ? `Saving ${uploadingName || "answer sheet"}...`
                : `Uploading ${uploadingName || "answer sheet"}...`}
            </span>
            {phase === "uploading" && (
              <span className="font-mono font-semibold text-[#1E2A5A] tabular-nums shrink-0">
                {progress}%
              </span>
            )}
          </div>
          <div
            role="progressbar"
            aria-label="Answer sheet upload"
            aria-valuenow={phase === "uploading" ? progress : undefined}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuetext={
              phase === "preparing"
                ? "Preparing upload"
                : phase === "completing"
                ? "File transferred, saving answer sheet"
                : `${progress}% uploaded`
            }
            className="relative mt-3 h-2 w-full overflow-hidden rounded-full bg-[#DCE3F7]"
          >
            {phase === "uploading" ? (
              <div
                className="h-full rounded-full bg-[#1E2A5A] transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            ) : (
              <>
                {phase === "completing" && <div className="absolute inset-0 rounded-full bg-[#1E2A5A]" />}
                <div className={phase === "completing" ? "upload-indeterminate relative h-full w-1/3 rounded-full bg-[#8C9BD6]" : "upload-indeterminate h-full w-1/3 rounded-full bg-[#1E2A5A]"} />
              </>
            )}
          </div>
        </div>
      )}

      {/* Uploaded file summary card */}
      {!uploading && answerSheet && (
        <div className="mt-5 rounded-2xl border border-[#BCE5D3] bg-[#ECF8F3]/60 p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#BCE5D3] bg-white">
              {previewSrc ? (
                <img
                  src={previewSrc}
                  alt="Uploaded answer sheet preview"
                  className="h-full w-full object-cover"
                />
              ) : (
                <FileText className="h-8 w-8 text-[#1E2A5A]" aria-hidden="true" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#141726] break-words [overflow-wrap:anywhere]">
                {answerSheet.filename}
              </p>
              <p className="mt-1 text-xs text-[#4E5468] tabular-nums">
                {formatFileSize(answerSheet.sizeBytes)} · Uploaded{" "}
                {formatDateTime(answerSheet.uploadedAt)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="bg-white"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Replace file
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="bg-white sm:hidden"
                disabled={disabled}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera className="h-3.5 w-3.5" />
                Retake
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Dropzone & action buttons */}
      {!uploading && !answerSheet && (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label="Upload answer sheet file. Drop a PDF or image here, or press Enter to choose a file."
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !disabled) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          onClick={() => {
            if (!disabled) fileInputRef.current?.click();
          }}
          className={cn(
            "mt-5 rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors cursor-pointer",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B52A8] focus-visible:ring-offset-2",
            dragActive
              ? "border-[#1E2A5A] bg-[#EEF1FA]/70"
              : "border-[#D4D1C7] bg-[#FAFAF7] hover:border-[#1E2A5A]/60 hover:bg-[#F5F4EE]",
            disabled && "opacity-60 pointer-events-none"
          )}
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF1FA] text-[#1E2A5A]">
            <Upload className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm sm:text-base font-semibold text-[#141726]">
            Drop your PDF or image here
          </p>
          <p className="mt-1 text-xs text-[#4E5468]">
            One combined PDF of all answer pages is preferred. Supports PDF, JPG, PNG, HEIC, WEBP up
            to {formatFileSize(maxBytes)}.
          </p>

          <div
            className="mt-5 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" />
              Choose file
            </Button>
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={disabled}
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera className="h-4 w-4" />
              Use camera
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
