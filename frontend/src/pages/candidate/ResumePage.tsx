import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, ArrowRight, KeyRound } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { isValidEmail, saveAccessCode } from "@/lib/utils";
import { BrandHeader } from "@/components/BrandHeader";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/input";

export function ResumePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState(searchParams.get("email") || "");
  const [accessCode, setAccessCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidEmail(email)) {
      setError("Please enter the email address you registered with.");
      return;
    }
    if (accessCode.trim().length < 4) {
      setError("Please enter your personal access code.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.resumeCandidate({
        email: email.trim(),
        accessCode: accessCode.trim(),
      });
      const codeToStore = res.candidate.accessCode || accessCode.trim().toUpperCase();
      saveAccessCode(res.candidate.id, codeToStore);

      const status = res.candidate.status;
      if (status === "in_progress") {
        navigate("/exam");
      } else if (status === "submitted") {
        navigate("/submitted");
      } else if (status === "approved") {
        navigate("/instructions");
      } else {
        navigate("/waiting", {
          state: { candidate: res.candidate, accessCode: codeToStore },
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Could not verify your details. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7]">
      <BrandHeader
        rightSlot={
          <Button variant="ghost" size="sm" asChild>
            <Link to="/">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </Link>
          </Button>
        }
      />

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
        <div className="card-elevated rounded-2xl p-6 sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF1FA] text-[#1E2A5A]">
            <KeyRound className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-2xl font-bold text-[#141726]">Resume your session</h1>
          <p className="mt-1.5 text-sm text-[#4E5468]">
            Sign back in with your registered email and personal access code to check approval
            status or continue your assessment.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3.5 text-sm text-[#9C222D]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
            <div>
              <FieldLabel htmlFor="resume-email">Registered email</FieldLabel>
              <Input
                id="resume-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <FieldLabel htmlFor="resume-code">Access code</FieldLabel>
              <Input
                id="resume-code"
                placeholder="e.g. EXM-4821"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                className="font-mono tracking-wider uppercase"
              />
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? "Verifying..." : "Continue"}
              {!submitting && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <p className="mt-5 pt-4 border-t border-[#EFECE4] text-center text-xs text-[#676D82]">
            Need to register first?{" "}
            <Link to="/" className="font-semibold text-[#1E2A5A] hover:underline">
              Create a registration
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
