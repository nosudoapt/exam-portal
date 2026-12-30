import React, { useEffect, useState, useCallback } from "react";

type Mode = "candidate" | "admin";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: {
      ...(init?.body && typeof init.body === "string" && !(init.headers as Record<string, string>)?.["Content-Type"]
        ? { "Content-Type": "application/json" }
        : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const errObj = (data && typeof data === "object" ? data : {}) as { error?: string; message?: string };
    throw new Error(errObj.message || errObj.error || `Request failed (${res.status})`);
  }
  return data as T;
}

interface PublicExam {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  questionCount: number;
  totalMarks: number;
  instructions: string;
  registrationOpen: boolean;
}

interface Candidate {
  id: string;
  examId: string;
  name: string;
  email: string;
  phone: string;
  accessCode: string | null;
  status: "pending" | "approved" | "rejected" | "in_progress" | "submitted";
  rejectionReason?: string | null;
  attempt?: {
    id: string;
    startedAt: string;
    deadlineAt: string;
    submittedAt: string | null;
    score?: number | null;
    totalMarks?: number;
  } | null;
}

interface Question {
  id: string;
  sectionId?: string | null;
  position: number;
  type: "multiple_choice" | "checkboxes" | "dropdown" | "true_false" | "short_answer" | "paragraph";
  prompt: string;
  helpText?: string | null;
  imageUrl?: string | null;
  options?: Array<{ id: string; label: string }>;
  marks: number;
  required: boolean;
}

interface AttemptData {
  attempt: { id: string; startedAt: string; deadlineAt: string; serverNow: string; submittedAt?: string | null };
  sections: Array<{ id: string; title: string; description?: string | null }>;
  questions: Question[];
  answers?: Record<string, string | string[] | null>;
}

export default function App() {
  const [mode, setMode] = useState<Mode>(() => (window.location.pathname.startsWith("/admin") ? "admin" : "candidate"));

  const switchMode = (next: Mode) => {
    setMode(next);
    window.history.pushState({}, "", next === "admin" ? "/admin" : "/");
  };

  return (
    <div className="wrap">
      <header className="topbar">
        <div className="brand">Exam Portal</div>
        <nav className="nav">
          <button className={`btn btn-sm ${mode === "candidate" ? "btn-primary" : ""}`} onClick={() => switchMode("candidate")}>
            Candidate Portal
          </button>
          <button className={`btn btn-sm ${mode === "admin" ? "btn-primary" : ""}`} onClick={() => switchMode("admin")}>
            Admin Console
          </button>
        </nav>
      </header>
      {mode === "candidate" ? <CandidateView /> : <AdminView />}
    </div>
  );
}

function CandidateView() {
  const [exam, setExam] = useState<PublicExam | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [savedCode, setSavedCode] = useState<string | null>(null);
  const [tab, setTab] = useState<"register" | "resume">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<AttemptData | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | string[] | null>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [submitInfo, setSubmitInfo] = useState<{ submittedAt: string; score?: number; totalMarks?: number; needsManualMarking: boolean } | null>(null);

  useEffect(() => {
    api<PublicExam>("/api/public/exam").then(setExam).catch((e) => setError(e.message));
    api<Candidate>("/api/candidates/me").then(setCandidate).catch(() => {});
  }, []);

  // Poll status every 5 seconds while pending
  useEffect(() => {
    if (!candidate || candidate.status !== "pending") return;
    const id = window.setInterval(() => {
      api<Candidate>("/api/candidates/me").then(setCandidate).catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [candidate]);

  // If in_progress, auto-load current attempt
  useEffect(() => {
    if (candidate?.status === "in_progress" && !attempt) {
      api<AttemptData>("/api/attempts/current")
        .then((data) => {
          setAttempt(data);
          setAnswers(data.answers ?? {});
        })
        .catch(() => {});
    }
  }, [candidate, attempt]);

  // Countdown timer
  useEffect(() => {
    if (!attempt || attempt.attempt.submittedAt) return;
    const deadlineMs = new Date(attempt.attempt.deadlineAt).getTime();
    const tick = () => {
      const rem = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setSecondsLeft(rem);
      if (rem === 0) {
        api<{ submittedAt: string; score?: number; totalMarks?: number; needsManualMarking: boolean }>("/api/attempts/current/submit", {
          method: "POST",
          body: JSON.stringify({ auto: true }),
        })
          .then((res) => {
            setSubmitInfo(res);
            setAttempt(null);
            return api<Candidate>("/api/candidates/me").then(setCandidate);
          })
          .catch(() => {});
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [attempt]);

  // Tab switch logging
  useEffect(() => {
    if (!attempt || attempt.attempt.submittedAt) return;
    const onVis = () => {
      api("/api/attempts/current/events", {
        method: "POST",
        body: JSON.stringify({ type: document.hidden ? "tab_hidden" : "tab_visible", at: new Date().toISOString() }),
      }).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [attempt]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ candidate: Candidate; accessCode: string }>("/api/candidates/register", {
        method: "POST",
        body: JSON.stringify({ name, email, phone, examId: exam?.id }),
      });
      setCandidate(res.candidate);
      setSavedCode(res.accessCode);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleResume = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ candidate: Candidate }>("/api/candidates/resume", {
        method: "POST",
        body: JSON.stringify({ email, accessCode: code, examId: exam?.id }),
      });
      setCandidate(res.candidate);
      setSavedCode(code.toUpperCase());
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleStart = async () => {
    setError(null);
    try {
      const data = await api<AttemptData>("/api/attempts/start", { method: "POST", body: JSON.stringify({}) });
      setAttempt(data);
      const me = await api<Candidate>("/api/candidates/me");
      setCandidate(me);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveAnswer = useCallback(async (questionId: string, value: string | string[] | null) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    try {
      await api(`/api/attempts/current/answers/${questionId}`, {
        method: "PUT",
        body: JSON.stringify({ value }),
      });
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  const handleSubmit = async () => {
    setError(null);
    try {
      const res = await api<{ submittedAt: string; score?: number; totalMarks?: number; needsManualMarking: boolean }>(
        "/api/attempts/current/submit",
        { method: "POST", body: JSON.stringify({ auto: false }) }
      );
      setSubmitInfo(res);
      setAttempt(null);
      const me = await api<Candidate>("/api/candidates/me");
      setCandidate(me);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleLogout = async () => {
    await api("/api/candidates/logout", { method: "POST" }).catch(() => {});
    setCandidate(null);
    setAttempt(null);
    setSavedCode(null);
    setSubmitInfo(null);
  };

  if (attempt) {
    const mins = secondsLeft !== null ? Math.floor(secondsLeft / 60) : 0;
    const secs = secondsLeft !== null ? secondsLeft % 60 : 0;
    return (
      <div>
        <div className="card row" style={{ justifyContent: "space-between" }}>
          <div>
            <strong>{exam?.title || "Active Exam"}</strong>
            <div className="muted">Answers autosave on every change.</div>
          </div>
          <div className="timer">
            {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        {attempt.questions.map((q, idx) => {
          const val = answers[q.id] ?? null;
          return (
            <div className="card" key={q.id}>
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                <strong>
                  Q{idx + 1}. {q.prompt} {q.required ? "*" : ""}
                </strong>
                <span className="badge">{q.marks} marks</span>
              </div>
              {q.helpText && <div className="muted" style={{ marginBottom: 8 }}>{q.helpText}</div>}
              {q.imageUrl && <img className="q-img" src={q.imageUrl} alt="Question diagram" />}
              {(q.type === "multiple_choice" || q.type === "true_false") && q.options && (
                <div>
                  {q.options.map((opt) => (
                    <label key={opt.id} style={{ fontWeight: 400, display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <input
                        type="radio"
                        name={q.id}
                        checked={val === opt.id}
                        onChange={() => saveAnswer(q.id, opt.id)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              )}
              {q.type === "checkboxes" && q.options && (
                <div>
                  {q.options.map((opt) => {
                    const selected = Array.isArray(val) ? val : [];
                    const checked = selected.includes(opt.id);
                    return (
                      <label key={opt.id} style={{ fontWeight: 400, display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked ? selected.filter((x) => x !== opt.id) : [...selected, opt.id];
                            saveAnswer(q.id, next);
                          }}
                        />
                        {opt.label}
                      </label>
                    );
                  })}
                </div>
              )}
              {q.type === "dropdown" && q.options && (
                <select value={typeof val === "string" ? val : ""} onChange={(e) => saveAnswer(q.id, e.target.value || null)}>
                  <option value="">Select an option...</option>
                  {q.options.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              )}
              {q.type === "short_answer" && (
                <input
                  type="text"
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => saveAnswer(q.id, e.target.value)}
                  placeholder="Type your short answer..."
                />
              )}
              {q.type === "paragraph" && (
                <textarea
                  rows={4}
                  value={typeof val === "string" ? val : ""}
                  onChange={(e) => saveAnswer(q.id, e.target.value)}
                  placeholder="Type your response..."
                />
              )}
            </div>
          );
        })}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-primary" onClick={handleSubmit}>
            Submit Exam
          </button>
        </div>
      </div>
    );
  }

  if (candidate) {
    return (
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>{candidate.name}</h2>
            <div className="muted">{candidate.email} | {candidate.phone}</div>
          </div>
          <span className={`badge badge-${candidate.status}`}>{candidate.status.replace("_", " ")}</span>
        </div>

        {savedCode && (
          <div style={{ margin: "16px 0" }}>
            <div className="muted" style={{ marginBottom: 6 }}>
              Save your 6-character access code to resume on another device:
            </div>
            <div className="code-box">{savedCode}</div>
          </div>
        )}

        {error && <div className="error">{error}</div>}

        {candidate.status === "pending" && (
          <div className="ok">
            We will approve you shortly. This page checks your approval status automatically every 5 seconds.
          </div>
        )}

        {candidate.status === "rejected" && (
          <div className="error">
            Your access request was not approved.{candidate.rejectionReason ? ` Reason: ${candidate.rejectionReason}` : ""}
          </div>
        )}

        {candidate.status === "approved" && (
          <div style={{ marginTop: 12 }}>
            <div className="ok">You are approved. Click below when you are ready to start the timed exam.</div>
            <button className="btn btn-primary" onClick={handleStart}>Start Exam</button>
          </div>
        )}

        {candidate.status === "submitted" && (
          <div className="ok" style={{ marginTop: 12 }}>
            <strong>Exam submitted!</strong>
            {(submitInfo?.score !== undefined || candidate.attempt?.score !== undefined) && (
              <div>
                Score: {submitInfo?.score ?? candidate.attempt?.score} / {submitInfo?.totalMarks ?? candidate.attempt?.totalMarks}
                {submitInfo?.needsManualMarking ? " (written answers pending manual review)" : ""}
              </div>
            )}
          </div>
        )}

        <div style={{ marginTop: 16 }}>
          <button className="btn btn-sm" onClick={handleLogout}>Sign Out</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {exam && (
        <div className="card">
          <h1 style={{ marginTop: 0, marginBottom: 6 }}>{exam.title}</h1>
          <p className="muted" style={{ marginTop: 0 }}>{exam.description}</p>
          <div className="row" style={{ marginBottom: 8 }}>
            <span className="badge">{exam.durationMinutes} minutes</span>
            <span className="badge">{exam.questionCount} questions</span>
            <span className="badge">{exam.totalMarks} total marks</span>
          </div>
          {exam.instructions && <p style={{ fontSize: 14, marginBottom: 0 }}>{exam.instructions}</p>}
        </div>
      )}

      <div className="card">
        <div className="row" style={{ marginBottom: 16 }}>
          <button className={`btn btn-sm ${tab === "register" ? "btn-primary" : ""}`} onClick={() => setTab("register")}>
            New Registration
          </button>
          <button className={`btn btn-sm ${tab === "resume" ? "btn-primary" : ""}`} onClick={() => setTab("resume")}>
            Resume with Access Code
          </button>
        </div>

        {error && <div className="error">{error}</div>}

        {tab === "register" ? (
          <form onSubmit={handleRegister}>
            <div className="field">
              <label>Full Name</label>
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Aarav Sharma" />
            </div>
            <div className="field">
              <label>Email Address</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
            </div>
            <div className="field">
              <label>Phone Number (India +91 or International E.164)</label>
              <input type="text" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+919876543210" />
            </div>
            <button className="btn btn-primary" type="submit">Request Access</button>
          </form>
        ) : (
          <form onSubmit={handleResume}>
            <div className="field">
              <label>Email Address</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
            </div>
            <div className="field">
              <label>6-Character Access Code</label>
              <input type="text" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABC234" />
            </div>
            <button className="btn btn-primary" type="submit">Resume Session</button>
          </form>
        )}
      </div>
    </div>
  );
}

function AdminView() {
  const [admin, setAdmin] = useState<{ id: string; email: string; name: string } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"queue" | "allowlist" | "submissions">("queue");
  const [overview, setOverview] = useState<{ pending: number; approved: number; inProgress: number; submitted: number; rejected: number; allowlistCount: number } | null>(null);
  const [candidates, setCandidates] = useState<Array<{ id: string; name: string; email: string; phone: string; status: string }>>([]);
  const [allowText, setAllowText] = useState("");
  const [allowlist, setAllowlist] = useState<Array<{ id: string; email: string; note: string | null }>>([]);
  const [submissions, setSubmissions] = useState<Array<{ attemptId: string; candidate: { name: string; email: string }; score: number; totalMarks: number; tabSwitches: number; needsManualMarking: boolean }>>([]);

  const refreshAdmin = useCallback(async () => {
    const [ov, cands, al, subs] = await Promise.all([
      api<typeof overview>("/api/admin/overview"),
      api<{ candidates: typeof candidates }>("/api/admin/candidates"),
      api<{ entries: typeof allowlist }>("/api/admin/allowlist"),
      api<{ submissions: typeof submissions }>("/api/admin/submissions"),
    ]);
    setOverview(ov);
    setCandidates(cands.candidates);
    setAllowlist(al.entries);
    setSubmissions(subs.submissions);
  }, []);

  useEffect(() => {
    api<{ admin: { id: string; email: string; name: string } }>("/api/admin/me")
      .then((res) => {
        setAdmin(res.admin);
        return refreshAdmin();
      })
      .catch(() => {});
  }, [refreshAdmin]);

  useEffect(() => {
    if (!admin) return;
    const id = window.setInterval(() => {
      refreshAdmin().catch(() => {});
    }, 8000);
    return () => window.clearInterval(id);
  }, [admin, refreshAdmin]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api<{ admin: { id: string; email: string; name: string } }>("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setAdmin(res.admin);
      await refreshAdmin();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const decide = async (id: string, decision: "approve" | "reject") => {
    await api("/api/admin/candidates/decision", {
      method: "POST",
      body: JSON.stringify({ ids: [id], decision }),
    });
    await refreshAdmin();
  };

  const addAllowlist = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/api/admin/allowlist", {
      method: "POST",
      body: JSON.stringify({ emails: allowText.split(/[\s,;]+/).filter(Boolean) }),
    });
    setAllowText("");
    await refreshAdmin();
  };

  if (!admin) {
    return (
      <div className="card" style={{ maxWidth: 440, margin: "0 auto" }}>
        <h2 style={{ marginTop: 0 }}>Admin Sign In</h2>
        {error && <div className="error">{error}</div>}
        <form onSubmit={handleLogin}>
          <div className="field">
            <label>Admin Email</label>
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label>Password</label>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button className="btn btn-primary" type="submit">Sign In</button>
        </form>
      </div>
    );
  }

  return (
    <div>
      {overview && (
        <div className="grid" style={{ marginBottom: 16 }}>
          <div className="stat"><div className="muted">Pending</div><div className="stat-num">{overview.pending}</div></div>
          <div className="stat"><div className="muted">Approved</div><div className="stat-num">{overview.approved}</div></div>
          <div className="stat"><div className="muted">In Progress</div><div className="stat-num">{overview.inProgress}</div></div>
          <div className="stat"><div className="muted">Submitted</div><div className="stat-num">{overview.submitted}</div></div>
          <div className="stat"><div className="muted">Allowlist</div><div className="stat-num">{overview.allowlistCount}</div></div>
        </div>
      )}

      <div className="row" style={{ marginBottom: 16, justifyContent: "space-between" }}>
        <div className="row">
          <button className={`btn btn-sm ${tab === "queue" ? "btn-primary" : ""}`} onClick={() => setTab("queue")}>
            Queue {overview?.pending ? `(${overview.pending})` : ""}
          </button>
          <button className={`btn btn-sm ${tab === "allowlist" ? "btn-primary" : ""}`} onClick={() => setTab("allowlist")}>
            Allowlist
          </button>
          <button className={`btn btn-sm ${tab === "submissions" ? "btn-primary" : ""}`} onClick={() => setTab("submissions")}>
            Submissions
          </button>
        </div>
        <button
          className="btn btn-sm"
          onClick={async () => {
            await api("/api/admin/logout", { method: "POST" });
            setAdmin(null);
          }}
        >
          Log Out
        </button>
      </div>

      {tab === "queue" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Candidate Access Queue</h3>
          <table>
            <thead><tr><th>Candidate</th><th>Phone</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {candidates.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong><div className="muted">{c.email}</div></td>
                  <td>{c.phone}</td>
                  <td><span className={`badge badge-${c.status}`}>{c.status}</span></td>
                  <td className="row">
                    {c.status === "pending" && (
                      <>
                        <button className="btn btn-sm btn-primary" onClick={() => decide(c.id, "approve")}>Approve</button>
                        <button className="btn btn-sm btn-danger" onClick={() => decide(c.id, "reject")}>Reject</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "allowlist" && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Email Allowlist</h3>
          <form onSubmit={addAllowlist} style={{ marginBottom: 16 }}>
            <div className="field">
              <label>Paste emails (comma, space, or newline separated)</label>
              <textarea rows={3} value={allowText} onChange={(e) => setAllowText(e.target.value)} placeholder="student1@example.com, student2@example.com" />
            </div>
            <button className="btn btn-primary btn-sm" type="submit">Add to Allowlist</button>
          </form>
          <table>
            <thead><tr><th>Email</th><th>Note</th><th></th></tr></thead>
            <tbody>
              {allowlist.map((e) => (
                <tr key={e.id}>
                  <td>{e.email}</td>
                  <td className="muted">{e.note || ""}</td>
                  <td>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        await api(`/api/admin/allowlist/${e.id}`, { method: "DELETE" });
                        await refreshAdmin();
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "submissions" && (
        <div className="card">
          <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Submissions</h3>
            <a className="btn btn-sm" href="/api/admin/submissions/export.csv">Export CSV</a>
          </div>
          <table>
            <thead><tr><th>Candidate</th><th>Score</th><th>Tab Switches</th><th>Manual Review</th></tr></thead>
            <tbody>
              {submissions.map((s) => (
                <tr key={s.attemptId}>
                  <td><strong>{s.candidate.name}</strong><div className="muted">{s.candidate.email}</div></td>
                  <td>{s.score} / {s.totalMarks}</td>
                  <td>{s.tabSwitches}</td>
                  <td>{s.needsManualMarking ? <span className="badge badge-pending">Pending</span> : <span className="badge badge-approved">Complete</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
