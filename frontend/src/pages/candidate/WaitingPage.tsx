import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { api } from "@/lib/api";
import type { Candidate } from "@/lib/contract";
import { getStoredAccessCode } from "@/lib/utils";
import { BrandHeader } from "@/components/BrandHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";

interface WaitingLocationState {
  candidate?: Candidate;
  accessCode?: string;
}

export function WaitingPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = (location.state as WaitingLocationState | null) || null;

  const [candidate, setCandidate] = useState<Candidate | null>(state?.candidate || null);
  const [accessCode, setAccessCode] = useState<string | null>(
    state?.accessCode || getStoredAccessCode(state?.candidate?.id) || null
  );
  const [loading, setLoading] = useState(!state?.candidate);
  const [copied, setCopied] = useState(false);
  const [lastChecked, setLastChecked] = useState<string>("");

  useEffect(() => {
    let mounted = true;

    async function pollMe() {
      try {
        const me = await api.getCandidateMe();
        if (!mounted) return;
        setCandidate(me);
        setLoading(false);
        setLastChecked(
          new Intl.DateTimeFormat("en-US", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }).format(new Date())
        );

        const stored = getStoredAccessCode(me.id);
        if (stored && !accessCode) setAccessCode(stored);

        if (me.status === "in_progress") {
          navigate("/exam", { replace: true });
        } else if (me.status === "submitted") {
          navigate("/submitted", { replace: true });
        }
      } catch {
        if (!mounted) return;
        setLoading(false);
        if (!candidate) {
          navigate("/resume", { replace: true });
        }
      }
    }

    pollMe();
    const timer = window.setInterval(pollMe, 5000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [navigate]);

  async function handleCopy() {
    if (!accessCode) return;
    try {
      await navigator.clipboard.writeText(accessCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  }

  const resolvedCode = accessCode || getStoredAccessCode(candidate?.id);
  const rollNumber = candidate?.extra?.rollNumber;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7]">
      <BrandHeader
        rightSlot={candidate ? <StatusBadge status={candidate.status} /> : null}
      />

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8 sm:px-6">
        {loading || !candidate ? (
          <div className="card-elevated rounded-2xl p-8 text-center">
            <div className="h-12 w-12 rounded-full bg-[#ECEAE2] mx-auto animate-pulse" />
            <div className="mt-4 h-6 w-48 rounded-lg bg-[#ECEAE2] mx-auto animate-pulse" />
            <div className="mt-2 h-4 w-64 rounded-lg bg-[#ECEAE2] mx-auto animate-pulse" />
          </div>
        ) : (
          <div className="card-elevated rounded-2xl p-6 sm:p-8">
            <div className="flex flex-col items-center text-center">
              {candidate.status === "pending" && (
                <>
                  <div className="relative flex h-20 w-20 items-center justify-center">
                    <span
                      className="absolute inset-0 rounded-full bg-[#1E2A5A]/15 animate-calm-breathe"
                      aria-hidden="true"
                    />
                    <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-[#EEF1FA] border border-[#CFD8F2] text-[#1E2A5A]">
                      <RefreshCw className="h-6 w-6" aria-hidden="true" />
                    </span>
                  </div>
                  <h1 className="mt-5 text-2xl font-bold text-[#141726]">
                    We&apos;ll approve you shortly
                  </h1>
                  <p className="mt-2 text-sm text-[#4E5468] max-w-sm leading-relaxed">
                    Thank you,{" "}
                    <span className="font-medium text-[#141726]">{candidate.name}</span>. An
                    administrator is reviewing your registration. This screen will unlock
                    automatically as soon as you are approved.
                  </p>
                </>
              )}

              {candidate.status === "approved" && (
                <>
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#ECF8F3] border border-[#BCE5D3] text-[#0F7A52]">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <h1 className="mt-5 text-2xl font-bold text-[#141726]">
                    You&apos;re approved to start
                  </h1>
                  <p className="mt-2 text-sm text-[#4E5468] max-w-sm leading-relaxed">
                    Your seat is confirmed. Review the assessment instructions on the next screen
                    when you are ready to begin your timed window.
                  </p>
                  <Button
                    size="lg"
                    className="mt-6 w-full sm:w-auto px-8"
                    onClick={() => navigate("/instructions")}
                  >
                    Start exam
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </>
              )}

              {candidate.status === "rejected" && (
                <>
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FDF0F1] border border-[#F5C2C7] text-[#B92B37]">
                    <ShieldAlert className="h-8 w-8" />
                  </div>
                  <h1 className="mt-5 text-2xl font-bold text-[#141726]">
                    Registration not approved
                  </h1>
                  <p className="mt-2 text-sm text-[#4E5468] max-w-sm leading-relaxed">
                    {candidate.rejectionReason ||
                      "Your registration could not be approved for this assessment window."}
                  </p>
                  <Button variant="outline" className="mt-6" asChild>
                    <Link to="/">Return to exam home</Link>
                  </Button>
                </>
              )}

              {rollNumber && (
                <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#E7E5DE] bg-[#FAFAF7] px-3.5 py-1 text-xs font-medium text-[#4E5468]">
                  <span>Roll number:</span>
                  <span className="font-mono font-semibold text-[#141726] break-all">
                    {rollNumber}
                  </span>
                </div>
              )}
            </div>

            {resolvedCode && candidate.status !== "rejected" && (
              <div className="mt-7 rounded-2xl border border-[#D4DCF3] bg-[#F7F9FE] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#1E2A5A]">
                    Your Access Code
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopy}
                    className="h-8 bg-white"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#0F7A52]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy code
                      </>
                    )}
                  </Button>
                </div>
                <p className="mt-2.5 font-mono text-2xl sm:text-3xl font-semibold tracking-[0.14em] text-[#141726] select-all">
                  {resolvedCode}
                </p>
                <p className="mt-2.5 flex items-start gap-2 text-xs text-[#4E5468] leading-relaxed">
                  <Smartphone className="h-4 w-4 shrink-0 text-[#1E2A5A] mt-0.5" />
                  <span>
                    Save this code now. For security it is only displayed here; you will need it
                    along with{" "}
                    <span className="font-medium text-[#141726] [overflow-wrap:anywhere]">
                      {candidate.email}
                    </span>{" "}
                    if you resume on another device.
                  </span>
                </p>
              </div>
            )}

            <div className="mt-6 pt-4 border-t border-[#EFECE4] flex flex-wrap items-center justify-between gap-2 text-xs text-[#676D82]">
              <span className="min-w-0 break-all">{candidate.email}</span>
              <span aria-live="polite" className="tabular-nums sm:text-right">
                {candidate.status === "pending"
                  ? lastChecked
                    ? `Auto-checking (last ${lastChecked})`
                    : "Auto-checking every 5s"
                  : `Updated ${lastChecked || "just now"}`}
              </span>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
