import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  Loader2,
  Maximize2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface PdfAnswerSheetViewerProps {
  viewUrl: string;
  downloadUrl?: string;
  filename: string;
}

type LoadState = "loading" | "ready" | "error";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.25;

/**
 * Renders every page of a PDF answer sheet with pdf.js onto canvases.
 * pdf.js and its worker are loaded on demand (dynamic import), so candidates never download them.
 * The worker is emitted by Vite as a same-origin asset (?url), which satisfies script-src 'self'.
 * If the worker cannot start, pdf.js falls back to its main-thread "fake worker".
 */
export default function PdfAnswerSheetViewer({
  viewUrl,
  downloadUrl,
  filename,
}: PdfAnswerSheetViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pagesRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [renderedCount, setRenderedCount] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [fitWidth, setFitWidth] = useState(true);
  const [containerWidth, setContainerWidth] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const docRef = useRef<import("pdfjs-dist").PDFDocumentProxy | null>(null);
  const [docReady, setDocReady] = useState(0);

  // Track container width for fit-width scaling
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fetch the PDF with credentials and open it with pdf.js
  useEffect(() => {
    let cancelled = false;
    let loadingTask: import("pdfjs-dist").PDFDocumentLoadingTask | null = null;
    setState("loading");
    setErrorText(null);
    setPageCount(0);
    setRenderedCount(0);

    (async () => {
      try {
        const res = await fetch(viewUrl, { credentials: "include" });
        if (!res.ok) {
          throw new Error(
            res.status === 404
              ? "The answer sheet file could not be found in storage."
              : res.status === 401 || res.status === 403
              ? "Your admin session has expired. Sign in again to view this sheet."
              : `Could not load the answer sheet (HTTP ${res.status}).`
          );
        }
        const data = new Uint8Array(await res.arrayBuffer());
        const pdfjs = await import("pdfjs-dist");
        const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
        if (cancelled) return;
        loadingTask = pdfjs.getDocument({ data });
        const doc = await loadingTask.promise;
        if (cancelled) {
          void doc.destroy();
          return;
        }
        docRef.current = doc;
        setPageCount(doc.numPages);
        setDocReady((n) => n + 1);
      } catch (err) {
        if (cancelled) return;
        setErrorText(err instanceof Error ? err.message : "Could not load the answer sheet.");
        setState("error");
      }
    })();

    return () => {
      cancelled = true;
      if (loadingTask) void loadingTask.destroy().catch(() => {});
      if (docRef.current) {
        void docRef.current.destroy().catch(() => {});
        docRef.current = null;
      }
    };
  }, [viewUrl, retryKey]);

  // Render all pages whenever the document, zoom, or width changes
  useEffect(() => {
    const doc = docRef.current;
    const host = pagesRef.current;
    if (!doc || !host || containerWidth <= 0) return;
    let cancelled = false;
    const tasks: Array<{ cancel: () => void }> = [];

    (async () => {
      try {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const available = Math.max(160, containerWidth - 24);
        const fragment = document.createDocumentFragment();
        const canvases: HTMLCanvasElement[] = [];

        for (let n = 1; n <= doc.numPages; n++) {
          if (cancelled) return;
          const page = await doc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const fitScale = available / base.width;
          const scale = fitScale * (fitWidth ? 1 : zoom);
          const viewport = page.getViewport({ scale });

          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.maxWidth = "100%";
          canvas.style.height = "auto";
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.className = "block max-w-none rounded-md bg-white shadow-sm ring-1 ring-[#E7E5DE]";
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", `Answer sheet page ${n} of ${doc.numPages}`);
          canvas.dataset.page = String(n);

          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          const task = page.render({
            canvas,
            canvasContext: ctx,
            viewport,
            transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
          });
          tasks.push(task);
          await task.promise;
          if (cancelled) return;

          const wrapper = document.createElement("div");
          wrapper.className = "flex flex-col items-center gap-1.5";
          wrapper.appendChild(canvas);
          const caption = document.createElement("span");
          caption.className = "text-[11px] font-medium text-[#676D82] tabular-nums";
          caption.textContent = `Page ${n} of ${doc.numPages}`;
          wrapper.appendChild(caption);
          fragment.appendChild(wrapper);
          canvases.push(canvas);
          setRenderedCount(n);
        }

        if (cancelled) return;
        host.replaceChildren(fragment);
        setState("ready");
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "RenderingCancelledException") return;
        setErrorText("The answer sheet could not be rendered. Use Open in new tab or Download.");
        setState("error");
      }
    })();

    return () => {
      cancelled = true;
      tasks.forEach((t) => t.cancel());
    };
  }, [docReady, zoom, fitWidth, containerWidth]);

  const effectiveZoom = fitWidth ? 1 : zoom;

  return (
    <div className="overflow-hidden rounded-2xl border border-[#E7E5DE] bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] bg-[#FAFAF7] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E5468]">
          <span
            className="font-medium text-[#141726] break-words [overflow-wrap:anywhere]"
            title={filename}
          >
            {filename}
          </span>
          <span aria-live="polite" className="tabular-nums">
            {pageCount > 0 ? `${pageCount} ${pageCount === 1 ? "page" : "pages"}` : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="PDF zoom and actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2"
            aria-label="Zoom out"
            disabled={state !== "ready" || effectiveZoom <= MIN_ZOOM}
            onClick={() => {
              setFitWidth(false);
              setZoom(Math.max(MIN_ZOOM, Math.round((effectiveZoom - ZOOM_STEP) * 100) / 100));
            }}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="min-w-[3.25rem] text-center text-xs font-medium text-[#141726] tabular-nums">
            {fitWidth ? "Fit" : `${Math.round(zoom * 100)}%`}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 px-2"
            aria-label="Zoom in"
            disabled={state !== "ready" || effectiveZoom >= MAX_ZOOM}
            onClick={() => {
              setFitWidth(false);
              setZoom(Math.min(MAX_ZOOM, Math.round((effectiveZoom + ZOOM_STEP) * 100) / 100));
            }}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant={fitWidth ? "secondary" : "outline"}
            size="sm"
            className="h-8"
            aria-pressed={fitWidth}
            disabled={state !== "ready"}
            onClick={() => {
              setFitWidth(true);
              setZoom(1);
            }}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fit width
          </Button>
          <Button variant="outline" size="sm" className="h-8" asChild>
            <a href={viewUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5" />
              Open in new tab
            </a>
          </Button>
          {downloadUrl && (
            <Button variant="outline" size="sm" className="h-8" asChild>
              <a href={downloadUrl} download={filename}>
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* Pages */}
      <div
        ref={scrollRef}
        className="relative max-h-[68vh] min-h-[320px] overflow-auto bg-[#F3F2EC] p-3"
        aria-busy={state === "loading"}
      >
        {state === "loading" && (
          <div
            role="status"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-[#F3F2EC]/90 text-sm text-[#4E5468]"
          >
            <Loader2 className="h-5 w-5 animate-spin text-[#1E2A5A]" />
            <span>
              {pageCount > 0
                ? `Rendering page ${Math.min(renderedCount + 1, pageCount)} of ${pageCount}...`
                : "Loading answer sheet..."}
            </span>
          </div>
        )}
        {state === "error" && (
          <div role="alert" className="flex flex-col items-center justify-center gap-3 py-12 text-center">
            <AlertCircle className="h-7 w-7 text-[#B92B37]" />
            <p className="max-w-sm text-sm text-[#9C222D] break-words [overflow-wrap:anywhere]">
              {errorText || "Could not load the answer sheet."}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setRetryKey((k) => k + 1)}>
                <RotateCcw className="h-3.5 w-3.5" />
                Retry
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={viewUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open in new tab
                </a>
              </Button>
            </div>
          </div>
        )}
        <div ref={pagesRef} className="flex flex-col items-center gap-4" />
      </div>
    </div>
  );
}
