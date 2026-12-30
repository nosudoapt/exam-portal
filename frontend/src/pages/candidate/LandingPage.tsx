import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  KeyRound,
  Lock,
  Sparkles,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { PublicExam } from "@/lib/contract";
import { formatDateTime, isValidEmail, saveAccessCode } from "@/lib/utils";
import { BrandHeader } from "@/components/BrandHeader";
import { Button } from "@/components/ui/button";
import { FieldLabel, Input } from "@/components/ui/input";

export function LandingPage() {
  const navigate = useNavigate();
  const [exam, setExam] = useState<PublicExam | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [extraValues, setExtraValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<{ code: string; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPublicExam()
      .then((data) => {
        if (active) setExam(data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(err instanceof Error ? err.message : "Unable to load exam details.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function validate() {
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = "Please enter your full name.";
    if (!isValidEmail(email)) errs.email = "Please enter a valid email address.";
    if (phone.trim().replace(/[^0-9+]/g, "").length < 7) {
      errs.phone = "Please enter a valid phone number.";
    }
    for (const f of exam?.registrationFields || []) {
      const val = (extraValues[f.key] || "").trim();
      if (f.required && !val) {
        errs[f.key] = `Please enter your ${f.label.toLowerCase()}.`;
      } else if (f.maxLength && val.length > f.maxLength) {
        errs[f.key] = `${f.label} must be at most ${f.maxLength} characters.`;
      } else if (f.pattern && val) {
        try {
          if (!new RegExp(f.pattern).test(val)) {
            errs[f.key] = `Please enter a valid ${f.label.toLowerCase()}.`;
          }
        } catch {
          // Ignore malformed regex from server
        }
      }
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const extra: Record<string, string> = {};
      for (const f of exam?.registrationFields || []) {
        const val = (extraValues[f.key] || "").trim();
        if (val) extra[f.key] = val;
      }
      const res = await api.registerCandidate({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        ...(Object.keys(extra).length > 0 ? { extra } : {}),
      });
      saveAccessCode(res.candidate.id, res.accessCode);
      navigate("/waiting", {
        state: { candidate: res.candidate, accessCode: res.accessCode },
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "invalid_field" && err.field) {
          setFieldErrors((prev) => ({ ...prev, [err.field!]: err.message }));
        } else {
          setFormError({ code: err.code, message: err.message });
        }
      } else {
        setFormError({
          code: "unknown",
          message: "Something went wrong while registering. Please try again.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAF7]">
      <BrandHeader
        rightSlot={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/resume">
                <KeyRound className="h-3.5 w-3.5" />
                Resume
              </Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/admin/login">Admin</Link>
            </Button>
          </>
        }
      />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        {loading ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7 space-y-4">
              <div className="h-6 w-36 rounded-full bg-[#ECEAE2] animate-pulse" />
              <div className="h-11 w-3/4 rounded-xl bg-[#ECEAE2] animate-pulse" />
              <div className="h-20 w-full rounded-xl bg-[#ECEAE2] animate-pulse" />
            </div>
            <div className="lg:col-span-5 h-96 rounded-2xl bg-[#ECEAE2] animate-pulse" />
          </div>
        ) : loadError || !exam ? (
          <div className="card-elevated rounded-2xl p-8 text-center max-w-md mx-auto">
            <AlertCircle className="h-8 w-8 text-[#B92B37] mx-auto" />
            <h1 className="mt-3 text-lg font-semibold">Assessment unavailable</h1>
            <p className="mt-1 text-sm text-[#4E5468]">
              {loadError || "No active assessment is published right now."}
            </p>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
            {/* Left column: Exam info + How it works */}
            <section className="lg:col-span-7 space-y-6">
              <div>
                <span
                  className={
                    exam.registrationOpen
                      ? "inline-flex items-center gap-1.5 rounded-full border border-[#BCE5D3] bg-[#ECF8F3] px-3 py-1 text-xs font-medium text-[#0B6342]"
                      : "inline-flex items-center gap-1.5 rounded-full border border-[#F5C2C7] bg-[#FDF0F1] px-3 py-1 text-xs font-medium text-[#9C222D]"
                  }
                >
                  <span
                    className={
                      exam.registrationOpen
                        ? "h-1.5 w-1.5 rounded-full bg-[#0F7A52]"
                        : "h-1.5 w-1.5 rounded-full bg-[#B92B37]"
                    }
                  />
                  {exam.registrationOpen ? "Registration Open" : "Registration Closed"}
                </span>

                <h1 className="mt-4 text-3xl sm:text-4xl font-bold tracking-tight text-[#141726] break-words [overflow-wrap:anywhere]">
                  {exam.title}
                </h1>
                <p className="mt-3 text-sm sm:text-base text-[#4E5468] leading-relaxed">
                  {exam.description}
                </p>

                {exam.headerLines && exam.headerLines.length > 0 && (
                  <div className="mt-4 hidden flex-wrap gap-2 lg:flex">
                    {exam.headerLines.map((line) => (
                      <span
                        key={line}
                        className="inline-flex items-center rounded-lg border border-[#D4DCF3] bg-[#F7F9FE] px-2.5 py-1 text-xs font-medium text-[#1E2A5A]"
                      >
                        {line}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Exam info chips */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="card-subtle rounded-xl p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#676D82]">
                    <Clock className="h-3.5 w-3.5 text-[#1E2A5A]" />
                    Duration
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-[#141726] tabular-nums">
                    {exam.durationMinutes >= 60 && exam.durationMinutes % 60 === 0
                      ? `${exam.durationMinutes / 60} hours`
                      : `${exam.durationMinutes} min`}
                  </p>
                </div>
                <div className="card-subtle rounded-xl p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#676D82]">
                    <FileText className="h-3.5 w-3.5 text-[#1E2A5A]" />
                    Questions
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-[#141726] tabular-nums">
                    {exam.questionCount} items
                  </p>
                </div>
                <div className="card-subtle rounded-xl p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#676D82]">
                    <Award className="h-3.5 w-3.5 text-[#1E2A5A]" />
                    Max Marks
                  </div>
                  <p className="mt-1.5 text-base font-semibold text-[#141726] tabular-nums">
                    {exam.totalMarks} pts
                  </p>
                </div>
                <div className="card-subtle rounded-xl p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#676D82]">
                    <Calendar className="h-3.5 w-3.5 text-[#1E2A5A]" />
                    Closes
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-[#141726] leading-snug">
                    {formatDateTime(exam.closesAt)}
                  </p>
                </div>
              </div>

              {/* How it works 3 steps */}
              <div className="card-subtle rounded-2xl p-5 sm:p-6">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#676D82]">
                  <Sparkles className="h-3.5 w-3.5 text-[#1E2A5A]" />
                  How it works
                </div>
                <ol className="mt-4 space-y-4">
                  {[
                    {
                      step: "1",
                      title: "Register and save your access code",
                      body: "Submit your details to receive a personal access code that lets you resume seamlessly on any device.",
                    },
                    {
                      step: "2",
                      title: "Brief proctor verification",
                      body: "Stay on the waiting screen while an administrator approves your entry. Your page updates automatically.",
                    },
                    {
                      step: "3",
                      title: exam.requireAnswerSheet
                        ? "Complete MCQs, write Sections B to E on paper, and upload PDF"
                        : "Complete the assessment with autosave",
                      body: exam.requireAnswerSheet
                        ? `Section A saves automatically online. Write Sections B to E on paper, scan all pages into ONE PDF, and upload within the ${exam.answerSheetGraceMinutes ?? 10}-minute upload grace window.`
                        : "Every response saves automatically in the background. Flag tricky questions and review everything before submitting.",
                    },
                  ].map((item) => (
                    <li key={item.step} className="flex items-start gap-3.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EEF1FA] text-xs font-bold text-[#1E2A5A] tabular-nums">
                        {item.step}
                      </span>
                      <div>
                        <p className="text-sm font-semibold text-[#141726]">{item.title}</p>
                        <p className="mt-0.5 text-xs sm:text-sm text-[#4E5468] leading-relaxed">
                          {item.body}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </section>

            {/* Right column: Registration form card */}
            <section className="lg:col-span-5">
              <div className="card-elevated rounded-2xl p-6 sm:p-7">
                <div className="border-b border-[#EFECE4] pb-4">
                  <h2 className="text-xl font-semibold text-[#141726]">
                    Candidate Registration
                  </h2>
                  <p className="mt-1 text-sm text-[#4E5468]">
                    Enter your details below to request exam access.
                  </p>
                  {exam.headerLines && exam.headerLines.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 lg:hidden" aria-label="Exam details">
                      {exam.headerLines.map((line) => (
                        <span
                          key={line}
                          className="inline-flex items-center rounded-lg border border-[#D4DCF3] bg-[#F7F9FE] px-2 py-0.5 text-[11px] font-medium text-[#1E2A5A]"
                        >
                          {line}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-xl border border-[#F5C2C7] bg-[#FDF0F1] p-3.5 text-sm text-[#9C222D]"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium">{formError.message}</p>
                        {formError.code === "email_exists" && (
                          <Link
                            to={`/resume?email=${encodeURIComponent(email.trim())}`}
                            className="mt-1.5 inline-flex items-center gap-1 font-semibold underline underline-offset-2 text-[#1E2A5A]"
                          >
                            Resume your existing session
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
                  <div>
                    <FieldLabel htmlFor="reg-name">Full name</FieldLabel>
                    <Input
                      id="reg-name"
                      autoComplete="name"
                      placeholder="e.g. Jordan Taylor"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.name)}
                      disabled={!exam.registrationOpen || submitting}
                    />
                    {fieldErrors.name && (
                      <p className="mt-1 text-xs text-[#B92B37]">{fieldErrors.name}</p>
                    )}
                  </div>

                  <div>
                    <FieldLabel htmlFor="reg-email">Email address</FieldLabel>
                    <Input
                      id="reg-email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.email)}
                      disabled={!exam.registrationOpen || submitting}
                    />
                    {fieldErrors.email && (
                      <p className="mt-1 text-xs text-[#B92B37]">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <FieldLabel htmlFor="reg-phone">Phone number</FieldLabel>
                    <Input
                      id="reg-phone"
                      type="tel"
                      autoComplete="tel"
                      placeholder="+91 98104 22190"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      aria-invalid={Boolean(fieldErrors.phone)}
                      disabled={!exam.registrationOpen || submitting}
                    />
                    {fieldErrors.phone && (
                      <p className="mt-1 text-xs text-[#B92B37]">{fieldErrors.phone}</p>
                    )}
                  </div>

                  {/* Dynamic v2 registration fields (e.g. Roll number) */}
                  {(exam.registrationFields || []).map((field) => {
                    const inputId = `reg-extra-${field.key}`;
                    return (
                      <div key={field.key}>
                        <FieldLabel htmlFor={inputId}>
                          {field.label}
                          {field.required && (
                            <span className="ml-1 text-[#B92B37]" aria-hidden="true">
                              *
                            </span>
                          )}
                        </FieldLabel>
                        <Input
                          id={inputId}
                          type={field.type === "number" ? "number" : "text"}
                          placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`}
                          maxLength={field.maxLength}
                          value={extraValues[field.key] || ""}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setExtraValues((prev) => ({ ...prev, [field.key]: nextVal }));
                            if (fieldErrors[field.key]) {
                              setFieldErrors((prev) => {
                                const copy = { ...prev };
                                delete copy[field.key];
                                return copy;
                              });
                            }
                          }}
                          aria-required={field.required}
                          aria-invalid={Boolean(fieldErrors[field.key])}
                          disabled={!exam.registrationOpen || submitting}
                        />
                        {fieldErrors[field.key] && (
                          <p className="mt-1 text-xs text-[#B92B37]">{fieldErrors[field.key]}</p>
                        )}
                      </div>
                    );
                  })}

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full mt-2"
                    disabled={!exam.registrationOpen || submitting}
                  >
                    {submitting ? "Submitting registration..." : "Register for Assessment"}
                    {!submitting && <ArrowRight className="h-4 w-4" />}
                  </Button>
                </form>

                <div className="mt-5 pt-4 border-t border-[#EFECE4] flex flex-col gap-3">
                  <div className="flex items-center justify-between text-xs text-[#4E5468]">
                    <span>Already registered?</span>
                    <Link
                      to="/resume"
                      className="font-semibold text-[#1E2A5A] hover:underline underline-offset-2"
                    >
                      Resume with access code
                    </Link>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[#676D82]">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#0F7A52]" />
                    <span>Protected session cookies and server-verified exam timing.</span>
                  </div>
                </div>
              </div>

              {exam.opensAt && (
                <p className="mt-3 text-center text-xs text-[#676D82] flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0F7A52]" />
                  Window opened {formatDateTime(exam.opensAt)}
                </p>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
