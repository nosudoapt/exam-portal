# Exam Portal API Contract (v1)

Single Vercel app serving the Vite React frontend (`frontend/dist`) alongside the serverless Express API at `/api/*`. Zero third-party API keys; backed by Neon Postgres.

## Deviations from Studio proposal

1. **`GET /api/candidates/me` returns `accessCode: null`**: Access codes are stored hashed in Postgres (never plaintext). The plaintext 6-character code is returned once from `POST /api/candidates/register` (and echoed back from `POST /api/candidates/resume`). The frontend should display and optionally hold the code from the register response in component/session state on the waiting screen.
2. **`POST /api/candidates/register` and `POST /api/candidates/resume` also return `token`**: In addition to setting the `HttpOnly` `ep_candidate` cookie, both responses include `token` so clients that want `Authorization: Bearer <token>` can use it directly.
3. **List endpoints wrap arrays in named keys** (e.g. `{ candidates }`, `{ entries }`, `{ exams }`, `{ sections }`, `{ questions }`, `{ submissions }`, `{ logs }`) for forward compatibility, while `GET /api/admin/overview`, `GET /api/public/exam`, `GET /api/candidates/me`, `POST /api/attempts/start`, `GET /api/attempts/current`, `GET /api/admin/submissions/:attemptId` return the exact top-level shapes proposed.
4. **Section update/delete routes**: `GET/POST /api/admin/exams/:id/sections` plus `PATCH/DELETE /api/admin/sections/:id`.
5. **Upload input formats**: `POST /api/admin/uploads` accepts `multipart/form-data` (field `file`), JSON `{ filename?, contentType, dataBase64 }`, or raw `image/*` body. Max size: 300 KB (stored in Postgres `bytea`, served at `/api/images/:id`).

---

## Authentication & Security

- **Candidate session**: `ep_candidate` cookie (`HttpOnly; SameSite=Lax; Path=/; Secure` in production) OR `Authorization: Bearer <token>`.
- **Admin session**: `ep_admin` cookie (`HttpOnly; SameSite=Lax; Path=/; Secure` in production) from `POST /api/admin/login`.
- **CSRF protection**: Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify that `Origin` (or `Referer`) matches the request `Host` when an `Origin` header is present.
- **Rate limiting (Postgres-backed)**:
  - `POST /api/candidates/register`: 10 requests / 15 min per IP
  - `POST /api/candidates/resume`: 15 requests / 15 min per IP
  - `POST /api/admin/login`: 10 requests / 15 min per IP
  - Returns `429 { error: "rate_limited", message }` with `Retry-After` header.
- **Security headers**: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.

---

## Public Endpoints

### `GET /api/health`
Returns `200 { ok: true, db: "ok", region: string, serverNow: string }`.

### `GET /api/public/exam`
Optional query: `?examId=<uuid>`. Defaults to the latest published exam.
Returns `200 PublicExam` or `404 { error: "no_published_exam" }`.

### `GET /api/images/:id`
Serves an uploaded question image from Postgres `bytea` with `Cache-Control: public, max-age=86400, immutable`.

---

## Candidate Endpoints

### `POST /api/candidates/register`
Body: `{ name, email, phone, examId? }`
- Validates Indian `+91` 10-digit mobile numbers (starting 6-9, e.g. `+919876543210` or `9876543210`) and international E.164 (`+<country><digits>`, 8-15 digits).
- If email is on allowlist OR exam `autoApprove` is true -> status `approved`.
- If exam `requireAllowlist` is true and email is not on allowlist -> `403 { error: "not_allowlisted" }`.
- If email already registered for this exam -> `409 { error: "email_exists" }`.
- If exam is closed or unpublished -> `403 { error: "registration_closed" }`.
- Sets `ep_candidate` cookie. Returns `201 { candidate, accessCode, token }`.

### `POST /api/candidates/resume`
Body: `{ email, accessCode, examId? }`
- Requires both valid email AND matching 6-character access code. Email alone is always rejected with `401 { error: "invalid_credentials" }`.
- Sets `ep_candidate` cookie. Returns `200 { candidate, token }`.

### `GET /api/candidates/me`
Auth: Candidate. Polled every ~5s on waiting screen.
Returns `200 Candidate` (`accessCode: null`). Lazily finalizes timed-out attempts.

### `POST /api/candidates/logout`
Auth: Candidate. Clears `ep_candidate` cookie. Returns `200 { ok: true }`.

---

## Attempt Endpoints (Auth: Candidate)

### `POST /api/attempts/start`
Starts (or resumes if already `in_progress` and before `deadlineAt`) the candidate's single attempt for their exam.
- Returns `200 AttemptPayload` with server-authoritative `startedAt`, `deadlineAt`, `serverNow`, `sections`, and `questions` (stripped of `correctAnswer`, deterministically shuffled per attempt when `exam.shuffleQuestions` is true).
- Errors: `403 not_approved`, `409 already_submitted`.

### `GET /api/attempts/current`
Returns `200 CurrentAttemptResponse` including saved `answers` map and `flagged` question IDs. Lazily auto-submits if `now >= deadlineAt`.

### `PUT /api/attempts/current/answers/:questionId`
Body: `{ value: string | string[] | null, flagged?: boolean }`
Autosaves one answer. Rejects with `409 { error: "attempt_closed" }` if submitted or past `deadlineAt`. Returns `200 { savedAt }`.

### `POST /api/attempts/current/events`
Body: `{ type: "tab_hidden" | "tab_visible" | "fullscreen_exit", at?: string }`
Logs proctoring event and increments `tabSwitches` on `tab_hidden`. Returns `200 { ok: true, tabSwitches }`.

### `POST /api/attempts/current/submit`
Body: `{ auto?: boolean }`
Finalizes attempt, auto-grades objective questions (`multiple_choice`, `checkboxes`, `dropdown`, `true_false`), and flags `short_answer` / `paragraph` for manual marking.
Returns `200 { submittedAt, autoSubmitted, score?, totalMarks?, needsManualMarking }` (`score` omitted when `exam.showScore` is false).

---

## Admin Endpoints

### Auth
- `POST /api/admin/login` `{ email, password }` -> `200 { admin }` (sets `ep_admin` cookie)
- `POST /api/admin/logout` -> `200 { ok: true }`
- `GET /api/admin/me` -> `200 { admin }`

### Dashboard & Queue
- `GET /api/admin/overview` -> `200 AdminOverviewResponse`
- `GET /api/admin/candidates?status=&q=&examId=` -> `200 { candidates: AdminCandidate[] }`
- `POST /api/admin/candidates/decision` `{ ids, decision: "approve" | "reject", reason? }` -> `200 { updated, candidates }`

### Allowlist
- `GET /api/admin/allowlist?q=` -> `200 { entries: AllowlistEntry[] }`
- `POST /api/admin/allowlist` `{ emails?, csv?, note? }` or raw `text/csv` -> `200 { added, duplicates, invalid, autoApprovedPending }` (automatically approves any matching `pending` candidates)
- `DELETE /api/admin/allowlist/:id` -> `200 { ok: true }`

### Exams, Sections & Questions
- `GET /api/admin/exams` -> `200 { exams: AdminExam[] }`
- `POST /api/admin/exams` -> `201 { exam: AdminExam }`
- `GET /api/admin/exams/:id` -> `200 { exam: AdminExam }`
- `PATCH /api/admin/exams/:id` -> `200 { exam: AdminExam }`
- `DELETE /api/admin/exams/:id` -> `200 { ok: true }`
- `GET /api/admin/exams/:id/sections` -> `200 { sections: ExamSection[] }`
- `POST /api/admin/exams/:id/sections` -> `201 { section: ExamSection }`
- `PATCH /api/admin/sections/:id` -> `200 { section: ExamSection }`
- `DELETE /api/admin/sections/:id` -> `200 { ok: true }`
- `GET /api/admin/exams/:id/questions` -> `200 { questions: AdminQuestion[] }`
- `POST /api/admin/exams/:id/questions` -> `201 { question: AdminQuestion }`
- `PATCH /api/admin/questions/:id` -> `200 { question: AdminQuestion }`
- `DELETE /api/admin/questions/:id` -> `200 { ok: true }`
- `POST /api/admin/exams/:id/questions/reorder` `{ ids }` -> `200 { ok: true }`
- `POST /api/admin/questions/:id/duplicate` -> `201 { question: AdminQuestion }`
- `POST /api/admin/exams/:id/questions/import` (CSV body or `{ csv }`) -> `200 QuestionImportResponse`

#### Question CSV Import Format
Header row:
```csv
section,type,prompt,helpText,options,correctAnswer,marks,required
```
- `type`: `multiple_choice`, `checkboxes`, `dropdown`, `true_false`, `short_answer`, `paragraph`
- `options`: pipe-separated labels for choice types (e.g. `Paris|London|Berlin|Madrid`)
- `correctAnswer`: matching option label(s) separated by `|` for `checkboxes`, `true`/`false` for `true_false`, or reference text for open questions
- `marks`: positive number (e.g. `2`)
- `required`: `true` or `false` (defaults to `true`)

### Uploads
- `POST /api/admin/uploads` -> `201 { id, url, contentType, sizeBytes }` (max 300 KB, PNG/JPEG/WebP/GIF/SVG)

### Submissions & Audit
- `GET /api/admin/submissions?examId=&status=&q=&minScore=&maxScore=` -> `200 { submissions: SubmissionSummary[] }`
- `GET /api/admin/submissions/:attemptId` -> `200 SubmissionDetail`
- `PATCH /api/admin/submissions/:attemptId/marks` `{ questionId, marks, comment? }` -> `200 UpdateManualMarkResponse`
- `GET /api/admin/submissions/export.csv?examId=` -> `200 text/csv`
- `GET /api/admin/audit-logs?limit=` -> `200 { logs: AuditEvent[] }`
