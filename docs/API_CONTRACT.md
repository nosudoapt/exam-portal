# Exam Portal API Contract (v2)

Single Vercel app serving the Vite React frontend (`frontend/dist`) alongside the serverless Express API at `/api/*`. Backed by Neon Postgres and a private Vercel Blob store for candidate answer-sheet PDFs/images.

## v2 Changes (Studio Contract Adopted)

1. **Per-exam registration fields & metadata on `PublicExam` / `AdminExam`**:
   - Added `registrationFields: RegistrationField[]` (Mock 4: `[{ key: "rollNumber", label: "Roll number", type: "text", required: true }]`), `headerLines: string[]`, `requireAnswerSheet: boolean`, `answerSheetGraceMinutes: number` (default 10), `answerSheetMaxBytes: number` (10485760), `answerSheetAccept: string[]` (`application/pdf`, `image/jpeg`, `image/png`, `image/webp`, `image/heic`).
   - `POST /api/candidates/register` accepts `extra?: Record<string, string>`. Missing or invalid required fields return `400 { error: "invalid_field", field, message }`.
   - `Candidate`, `AdminCandidate`, `SubmissionSummary`, and `SubmissionDetail` include `extra: Record<string, string>`.
2. **Sections & Question Types**:
   - `Section` adds `banner?: string | null`.
   - `Question.type` adds `"written"` (display-only, no candidate input/autosave, manually marked by admin) and `"file_upload"` (final required answer-sheet upload question).
   - `Question` adds `number?: number | null` (1-16 for MCQs, 17-33 for written), `parts?: [{ label, text, marks? }]`, and `alternatives?: [{ prompt?, parts? }]` for OR blocks.
3. **Direct Client Answer-Sheet Upload (Private Vercel Blob)**:
   - `POST /api/attempts/current/answer-sheet/upload-url` `{ filename, contentType, sizeBytes }` -> `{ uploadUrl, method: "PUT", headers, key, expiresAt }` (400 `invalid_type` | `too_large`).
   - Client uploads the file directly via XHR `PUT` to `uploadUrl` (`https://vercel.com/api/blob/?pathname=...`) with the returned `headers` (supports real upload progress and files up to 10 MB, bypassing Vercel's 4.5 MB function body limit).
   - `POST /api/attempts/current/answer-sheet/complete` `{ key, filename? }` -> `AnswerSheet { id, filename, contentType, sizeBytes, uploadedAt }`. Verifies blob existence, size, and content type server-side via Vercel Blob `head()`/`get()`, and deletes any previous blob when replacing.
   - **CSP**: `connect-src 'self' https://vercel.com` allows the direct Blob PUT.
4. **Upload Grace Period & Deadlines**:
   - `attempt` adds `uploadDeadlineAt` (= `deadlineAt + answerSheetGraceMinutes`).
   - Between `deadlineAt` and `uploadDeadlineAt`: `PUT /api/attempts/current/answers/:questionId` returns `409 { error: "attempt_expired" }`, while `upload-url`, `complete`, and `submit` continue to work.
   - `POST /api/attempts/current/submit` returns `409 { error: "answer_sheet_required" }` if `exam.requireAnswerSheet` is true and no sheet has been uploaded (unless `auto: true`).
   - Auto-submit occurs lazily at `uploadDeadlineAt`, setting `autoSubmitted: true` and `answerSheetMissing: true` if no sheet was uploaded.
5. **Admin Submission Detail, Section Totals & Private Proxy Routes**:
   - `SubmissionDetail` adds `candidate.extra`, `answerSheet: { id, filename, contentType, sizeBytes, uploadedAt, viewUrl, downloadUrl } | null`, `answerSheetMissing`, `sectionTotals: [{ sectionId, title, score, max }]`, and includes `written` questions in `answers` with `maxMarks` + `manualMarks`.
   - `viewUrl` = `/api/admin/submissions/:attemptId/answer-sheet` (sets `Content-Disposition: inline`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'self'` so the admin UI can iframe/preview it on the same origin).
   - `downloadUrl` = `/api/admin/submissions/:attemptId/answer-sheet?download=1` (sets `Content-Disposition: attachment`).
   - `GET /api/admin/submissions/export.csv` adds `roll_number` (and any exam `registrationFields`) plus per-section subtotal columns.

## Deviations from Studio proposal

1. **`GET /api/candidates/me` returns `accessCode: null`**: Access codes are stored hashed in Postgres. Plaintext code is returned once from `POST /api/candidates/register` (and echoed on resume).
2. **`POST /api/attempts/current/answer-sheet/complete` accepts optional `filename`**: So the original user-friendly filename is preserved cleanly even though the Blob key uses a random prefix.
3. **`SubmissionAnswerDetail` includes both `marksPossible` (v1) and `maxMarks` (v2)** for backward compatibility.
4. **Private Blob delivery uses admin-authenticated proxy routes** (`viewUrl` / `downloadUrl`) rather than exposing direct Blob URLs; no third-party or storage host needs to be added to `img-src` or `frame-src`, only `https://vercel.com` in `connect-src`.

---

## Authentication & Security

- **Candidate session**: `ep_candidate` cookie (`HttpOnly; SameSite=Lax; Path=/; Secure` in production) OR `Authorization: Bearer <token>`.
- **Admin session**: `ep_admin` cookie (`HttpOnly; SameSite=Lax; Path=/; Secure` in production) from `POST /api/admin/login`.
- **CSRF protection**: Mutating requests verify `Origin` matches `Host` when present.
- **Rate limiting (Postgres-backed)**:
  - `POST /api/candidates/register`: 10 req / 15 min per IP
  - `POST /api/candidates/resume`: 15 req / 15 min per IP, 10 req / 15 min per email
  - `POST /api/admin/login`: 10 req / 15 min per IP, 10 req / 15 min per email
- **Security headers**:
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://vercel.com; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  - `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`
  - Exception: `GET /api/admin/submissions/:attemptId/answer-sheet` sets `X-Frame-Options: SAMEORIGIN` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'self'` so the admin UI can embed PDF/image sheets safely.

---

## Endpoint Reference

### Public
- `GET /api/health` -> `HealthResponse`
- `GET /api/public/exam?examId=` -> `PublicExam`
- `GET /api/images/:id` -> image bytes (question diagram)

### Candidate
- `POST /api/candidates/register` `{ name, email, phone, extra?, examId? }` -> `201 { candidate, accessCode, token }`
- `POST /api/candidates/resume` `{ email, accessCode, examId? }` -> `200 { candidate, token }`
- `GET /api/candidates/me` -> `200 Candidate`
- `POST /api/candidates/logout` -> `200 { ok: true }`

### Attempts & Answer Sheet
- `POST /api/attempts/start` -> `200 AttemptPayload`
- `GET /api/attempts/current` -> `200 CurrentAttemptResponse`
- `PUT /api/attempts/current/answers/:questionId` `{ value, flagged? }` -> `200 { savedAt }` (409 `attempt_expired` after `deadlineAt`, 409 `attempt_closed` after submission)
- `POST /api/attempts/current/answer-sheet/upload-url` `{ filename, contentType, sizeBytes }` -> `200 AnswerSheetUploadUrlResponse`
- `POST /api/attempts/current/answer-sheet/complete` `{ key, filename? }` -> `200 AnswerSheet`
- `POST /api/attempts/current/events` `{ type, at? }` -> `200 { ok: true, tabSwitches }`
- `POST /api/attempts/current/submit` `{ auto? }` -> `200 SubmitAttemptResponse`

### Admin
- `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`
- `GET /api/admin/overview`
- `GET /api/admin/candidates?status=&q=&examId=`, `POST /api/admin/candidates/decision`
- `GET/POST /api/admin/allowlist`, `DELETE /api/admin/allowlist/:id`
- `GET/POST /api/admin/exams`, `GET/PATCH/DELETE /api/admin/exams/:id`
- `GET/POST /api/admin/exams/:id/sections`, `PATCH/DELETE /api/admin/sections/:id`
- `GET/POST /api/admin/exams/:id/questions`, `PATCH/DELETE /api/admin/questions/:id`, `POST /api/admin/exams/:id/questions/reorder`, `POST /api/admin/questions/:id/duplicate`, `POST /api/admin/exams/:id/questions/import`
- `POST /api/admin/uploads`
- `GET /api/admin/submissions?examId=&status=&q=&minScore=&maxScore=`
- `GET /api/admin/submissions/export.csv?examId=`
- `GET /api/admin/submissions/:attemptId`
- `GET /api/admin/submissions/:attemptId/answer-sheet` (inline view; `?download=1` for attachment)
- `PATCH /api/admin/submissions/:attemptId/marks` `{ questionId, marks, comment? }`
- `GET /api/admin/audit-logs?limit=`
