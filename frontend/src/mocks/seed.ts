import type {
  AdminExam,
  AdminQuestion,
  AllowlistEntry,
  AnswerValue,
  AttemptEventType,
  AuditEvent,
  Candidate,
  ExamSection,
} from "@/lib/contract";

export const ARCHITECTURE_DIAGRAM_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 280" width="760" height="280">
  <rect width="760" height="280" rx="14" fill="#FAFAF7" />
  <rect x="24" y="24" width="712" height="232" rx="12" fill="#FFFFFF" stroke="#E7E5DE" stroke-width="1.5" />
  <text x="44" y="54" font-family="Inter, sans-serif" font-size="14" font-weight="600" fill="#141726">Request Flow Architecture (API Gateway to Primary Read/Write Tier)</text>
  <rect x="44" y="96" width="130" height="68" rx="10" fill="#EEF1FA" stroke="#1E2A5A" stroke-width="1.5" />
  <text x="109" y="126" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="600" fill="#1E2A5A">Client SPA</text>
  <text x="109" y="146" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" fill="#4E5468">HTTPS + Cookie</text>
  <line x1="174" y1="130" x2="218" y2="130" stroke="#1E2A5A" stroke-width="2" />
  <polygon points="218,125 228,130 218,135" fill="#1E2A5A" />
  <rect x="228" y="96" width="138" height="68" rx="10" fill="#FEF7EA" stroke="#A85E08" stroke-width="1.5" />
  <text x="297" y="126" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="600" fill="#8A4D06">API Gateway</text>
  <text x="297" y="146" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" fill="#8A4D06">Rate Limit + Auth</text>
  <line x1="366" y1="130" x2="410" y2="130" stroke="#1E2A5A" stroke-width="2" />
  <polygon points="410,125 420,130 410,135" fill="#1E2A5A" />
  <rect x="420" y="76" width="132" height="52" rx="10" fill="#ECF8F3" stroke="#0F7A52" stroke-width="1.5" />
  <text x="486" y="106" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="#0B6342">Redis Cache</text>
  <rect x="420" y="144" width="132" height="52" rx="10" fill="#EEF1FA" stroke="#1E2A5A" stroke-width="1.5" />
  <text x="486" y="174" text-anchor="middle" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="#1E2A5A">Worker Service</text>
  <line x1="552" y1="170" x2="594" y2="170" stroke="#1E2A5A" stroke-width="2" />
  <polygon points="594,165 604,170 594,175" fill="#1E2A5A" />
  <rect x="604" y="136" width="112" height="68" rx="10" fill="#1E2A5A" />
  <text x="660" y="166" text-anchor="middle" font-family="Inter, sans-serif" font-size="13" font-weight="600" fill="#FFFFFF">Postgres</text>
  <text x="660" y="185" text-anchor="middle" font-family="Inter, sans-serif" font-size="11" fill="#CFD8F2">Primary DB</text>
  <text x="44" y="236" font-family="Inter, sans-serif" font-size="11" fill="#676D82">Note: Cache misses fall through from API Gateway to Worker Service and Postgres.</text>
</svg>`;

export interface MockAttempt {
  id: string;
  examId: string;
  candidateId: string;
  startedAt: string;
  deadlineAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  answers: Record<string, AnswerValue>;
  flagged: string[];
  events: Array<{ type: AttemptEventType; at: string }>;
  manualMarks: Record<string, { marks: number; comment?: string }>;
}

export interface MockCandidateRecord extends Candidate {
  secretAccessCode: string;
}

const now = Date.now();
const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();
const minsFromNow = (m: number) => new Date(now + m * 60_000).toISOString();

export const INITIAL_EXAM: AdminExam = {
  id: "exam-foundations-2026",
  title: "Foundations Assessment",
  description:
    "A structured 45-minute technical evaluation covering systems fundamentals, data reasoning, security hygiene, and written problem analysis.",
  instructions:
    "Read each question carefully before answering. Your responses save automatically every few seconds. Keep this browser tab active throughout the assessment, as tab switches are recorded for review. You may flag questions to revisit before final submission.",
  durationMinutes: 45,
  opensAt: minsAgo(120),
  closesAt: minsFromNow(60 * 24 * 7),
  published: true,
  showScore: true,
  shuffleQuestions: false,
  requireAllowlist: false,
  autoApprove: false,
  questionCount: 12,
  totalMarks: 30,
  createdAt: minsAgo(600),
  updatedAt: minsAgo(45),
};

export const INITIAL_SECTIONS: Record<string, ExamSection[]> = {
  "exam-foundations-2026": [
    {
      id: "sec-core",
      examId: "exam-foundations-2026",
      title: "Section 1: Core Concepts & Architecture",
      description: "Foundational web, database, and system design questions.",
      position: 0,
    },
    {
      id: "sec-applied",
      examId: "exam-foundations-2026",
      title: "Section 2: Applied Reasoning & Written Analysis",
      description: "Scenario-based evaluation including short and long-form answers.",
      position: 1,
    },
  ],
};

export const INITIAL_QUESTIONS: Record<string, AdminQuestion[]> = {
  "exam-foundations-2026": [
    {
      id: "q-1",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 0,
      type: "multiple_choice",
      prompt:
        "Which HTTP status code best indicates that a registration request conflicted with an already registered email address?",
      helpText: "Choose the most semantically accurate RFC 9110 status code.",
      options: [
        { id: "q1-a", label: "400 Bad Request" },
        { id: "q1-b", label: "403 Forbidden" },
        { id: "q1-c", label: "409 Conflict" },
        { id: "q1-d", label: "422 Unprocessable Content" },
      ],
      correctAnswer: "q1-c",
      marks: 2,
      required: true,
    },
    {
      id: "q-2",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 1,
      type: "checkboxes",
      prompt:
        "Which cookie attributes strengthen session security against XSS and CSRF attacks?",
      helpText: "Select every attribute that directly mitigates one or both threat classes.",
      options: [
        { id: "q2-a", label: "HttpOnly" },
        { id: "q2-b", label: "SameSite=Lax or SameSite=Strict" },
        { id: "q2-c", label: "Secure" },
        { id: "q2-d", label: "Max-Age=99999999" },
      ],
      correctAnswer: ["q2-a", "q2-b", "q2-c"],
      marks: 3,
      required: true,
    },
    {
      id: "q-3",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 2,
      type: "multiple_choice",
      prompt:
        "Based on the request flow diagram below, which component is responsible for enforcing authentication and rate limits before requests reach the worker tier?",
      helpText: "Click the diagram to zoom in if needed.",
      imageUrl: "/api/images/arch-diagram-1",
      options: [
        { id: "q3-a", label: "Client SPA" },
        { id: "q3-b", label: "API Gateway" },
        { id: "q3-c", label: "Redis Cache" },
        { id: "q3-d", label: "Postgres Primary DB" },
      ],
      correctAnswer: "q3-b",
      marks: 2,
      required: true,
    },
    {
      id: "q-4",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 3,
      type: "true_false",
      prompt:
        "True or False: A composite B-tree index on (exam_id, created_at) can efficiently satisfy a query filtering only by exam_id.",
      helpText: "Consider the leftmost prefix rule in PostgreSQL B-tree indexes.",
      correctAnswer: "true",
      marks: 2,
      required: true,
    },
    {
      id: "q-5",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 4,
      type: "dropdown",
      prompt:
        "Select the PostgreSQL isolation level that prevents dirty reads and non-repeatable reads while allowing serialization anomalies only under specific write-skew patterns.",
      options: [
        { id: "q5-a", label: "Read Uncommitted" },
        { id: "q5-b", label: "Read Committed" },
        { id: "q5-c", label: "Repeatable Read" },
        { id: "q5-d", label: "Serializable" },
      ],
      correctAnswer: "q5-c",
      marks: 2,
      required: true,
    },
    {
      id: "q-6",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 5,
      type: "multiple_choice",
      prompt:
        "Why should exam countdown timers compute remaining time from serverNow and deadlineAt instead of trusting the client clock alone?",
      options: [
        { id: "q6-a", label: "Browser JavaScript cannot read Date.now() reliably" },
        { id: "q6-b", label: "Client device clocks may be skewed or manually adjusted" },
        { id: "q6-c", label: "Server timestamps compress better in JSON payloads" },
        { id: "q6-d", label: "HTTPS strips timezone offsets from client headers" },
      ],
      correctAnswer: "q6-b",
      marks: 2,
      required: true,
    },
    {
      id: "q-7",
      examId: "exam-foundations-2026",
      sectionId: "sec-core",
      position: 6,
      type: "true_false",
      prompt:
        "True or False: Storing candidate access codes as cryptographic hashes ensures that a read-only database leak does not expose reusable plaintext codes.",
      correctAnswer: "true",
      marks: 2,
      required: true,
    },
    {
      id: "q-8",
      examId: "exam-foundations-2026",
      sectionId: "sec-applied",
      position: 7,
      type: "checkboxes",
      prompt:
        "When designing an autosave pipeline for a timed exam on unreliable mobile networks, which practices improve resilience?",
      options: [
        { id: "q8-a", label: "Debounce rapid keystrokes before sending PUT requests" },
        { id: "q8-b", label: "Make answer writes idempotent per (attempt_id, question_id)" },
        { id: "q8-c", label: "Retry failed requests with backoff and surface a clear status indicator" },
        { id: "q8-d", label: "Reload the entire browser page after every saved character" },
      ],
      correctAnswer: ["q8-a", "q8-b", "q8-c"],
      marks: 3,
      required: true,
    },
    {
      id: "q-9",
      examId: "exam-foundations-2026",
      sectionId: "sec-applied",
      position: 8,
      type: "dropdown",
      prompt:
        "Which WCAG 2.2 AA minimum contrast ratio applies to normal body text (under 18pt regular or 14pt bold)?",
      options: [
        { id: "q9-a", label: "3.0 : 1" },
        { id: "q9-b", label: "4.5 : 1" },
        { id: "q9-c", label: "7.0 : 1" },
        { id: "q9-d", label: "2.5 : 1" },
      ],
      correctAnswer: "q9-b",
      marks: 2,
      required: true,
    },
    {
      id: "q-10",
      examId: "exam-foundations-2026",
      sectionId: "sec-applied",
      position: 9,
      type: "short_answer",
      prompt:
        "In one sentence, explain why parameterized SQL queries prevent SQL injection.",
      helpText: "Manual review question (up to 3 marks).",
      correctAnswer: null,
      marks: 3,
      required: true,
    },
    {
      id: "q-11",
      examId: "exam-foundations-2026",
      sectionId: "sec-applied",
      position: 10,
      type: "short_answer",
      prompt:
        "Name two observable metrics you would monitor during a 500-candidate concurrent exam window.",
      helpText: "Manual review question (up to 2 marks).",
      correctAnswer: null,
      marks: 2,
      required: false,
    },
    {
      id: "q-12",
      examId: "exam-foundations-2026",
      sectionId: "sec-applied",
      position: 11,
      type: "paragraph",
      prompt:
        "A candidate loses mobile connectivity for 90 seconds midway through an exam and switches to a laptop. Describe how the system should protect their work and maintain exam integrity.",
      helpText: "Manual review question (up to 5 marks). Aim for 3 to 5 clear points.",
      correctAnswer: null,
      marks: 5,
      required: true,
    },
  ],
};

export const INITIAL_CANDIDATES: MockCandidateRecord[] = [
  {
    id: "cand-1",
    examId: "exam-foundations-2026",
    name: "Priya Sharma",
    email: "priya.sharma@example.com",
    phone: "+91 98104 22190",
    accessCode: null,
    secretAccessCode: "EXM482",
    status: "pending",
    createdAt: minsAgo(14),
    attempt: null,
  },
  {
    id: "cand-2",
    examId: "exam-foundations-2026",
    name: "Arjun Mehta",
    email: "arjun.mehta@example.com",
    phone: "+91 98211 77430",
    accessCode: null,
    secretAccessCode: "EXM619",
    status: "pending",
    createdAt: minsAgo(9),
    attempt: null,
  },
  {
    id: "cand-3",
    examId: "exam-foundations-2026",
    name: "Neha Kulkarni",
    email: "neha.kulkarni@example.com",
    phone: "+91 99102 33814",
    accessCode: null,
    secretAccessCode: "EXM882",
    status: "pending",
    createdAt: minsAgo(4),
    attempt: null,
  },
  {
    id: "cand-4",
    examId: "exam-foundations-2026",
    name: "Rohan Verma",
    email: "rohan.verma@example.com",
    phone: "+91 98715 40218",
    accessCode: null,
    secretAccessCode: "EXM739",
    status: "approved",
    createdAt: minsAgo(32),
    attempt: null,
  },
  {
    id: "cand-5",
    examId: "exam-foundations-2026",
    name: "Vikram Nair",
    email: "vikram.nair@example.com",
    phone: "+91 97400 18523",
    accessCode: null,
    secretAccessCode: "EXM104",
    status: "rejected",
    rejectionReason: "Registration details did not match an active cohort seat.",
    createdAt: minsAgo(55),
    attempt: null,
  },
  {
    id: "cand-6",
    examId: "exam-foundations-2026",
    name: "Ananya Iyer",
    email: "ananya.iyer@example.com",
    phone: "+91 98451 62091",
    accessCode: null,
    secretAccessCode: "EXM551",
    status: "in_progress",
    createdAt: minsAgo(48),
    attempt: {
      id: "att-live-1",
      startedAt: minsAgo(16),
      deadlineAt: minsFromNow(29),
      submittedAt: null,
    },
  },
  {
    id: "cand-7",
    examId: "exam-foundations-2026",
    name: "Kabir Malhotra",
    email: "kabir.malhotra@example.com",
    phone: "+91 98119 50421",
    accessCode: null,
    secretAccessCode: "EXM310",
    status: "submitted",
    createdAt: minsAgo(110),
    attempt: {
      id: "att-sub-1",
      startedAt: minsAgo(95),
      deadlineAt: minsAgo(50),
      submittedAt: minsAgo(58),
      score: 26,
      totalMarks: 30,
    },
  },
  {
    id: "cand-8",
    examId: "exam-foundations-2026",
    name: "Meera Krishnan",
    email: "meera.krishnan@example.com",
    phone: "+91 98990 11240",
    accessCode: null,
    secretAccessCode: "EXM904",
    status: "submitted",
    createdAt: minsAgo(140),
    attempt: {
      id: "att-sub-2",
      startedAt: minsAgo(125),
      deadlineAt: minsAgo(80),
      submittedAt: minsAgo(80),
      score: 18,
      totalMarks: 30,
    },
  },
  {
    id: "cand-9",
    examId: "exam-foundations-2026",
    name: "Siddharth Rao",
    email: "siddharth.rao@example.com",
    phone: "+91 97170 84912",
    accessCode: null,
    secretAccessCode: "EXM227",
    status: "submitted",
    createdAt: minsAgo(160),
    attempt: {
      id: "att-sub-3",
      startedAt: minsAgo(145),
      deadlineAt: minsAgo(100),
      submittedAt: minsAgo(109),
      score: 23,
      totalMarks: 30,
    },
  },
];

export const INITIAL_ATTEMPTS: MockAttempt[] = [
  {
    id: "att-live-1",
    examId: "exam-foundations-2026",
    candidateId: "cand-6",
    startedAt: minsAgo(16),
    deadlineAt: minsFromNow(29),
    submittedAt: null,
    autoSubmitted: false,
    answers: {
      "q-1": "q1-c",
      "q-2": ["q2-a", "q2-b", "q2-c"],
      "q-3": "q3-b",
      "q-4": "true",
    },
    flagged: ["q-3"],
    events: [{ type: "tab_hidden", at: minsAgo(11) }],
    manualMarks: {},
  },
  {
    id: "att-sub-1",
    examId: "exam-foundations-2026",
    candidateId: "cand-7",
    startedAt: minsAgo(95),
    deadlineAt: minsAgo(50),
    submittedAt: minsAgo(58),
    autoSubmitted: false,
    answers: {
      "q-1": "q1-c",
      "q-2": ["q2-a", "q2-b", "q2-c"],
      "q-3": "q3-b",
      "q-4": "true",
      "q-5": "q5-c",
      "q-6": "q6-b",
      "q-7": "true",
      "q-8": ["q8-a", "q8-b", "q8-c"],
      "q-9": "q9-b",
      "q-10":
        "Parameterized queries separate SQL code from user-supplied values so input is always treated as data rather than executable syntax.",
      "q-11": "p95 answer-save API latency and Postgres connection pool saturation.",
      "q-12":
        "The client should queue unsent answers locally and flush on reconnect using idempotent PUTs. When the candidate resumes on a laptop with their email and access code, the server restores all saved answers and keeps the original server-enforced deadline without extending time.",
    },
    flagged: [],
    events: [],
    manualMarks: {
      "q-10": { marks: 3, comment: "Clear and accurate." },
      "q-11": { marks: 2 },
      "q-12": { marks: 4, comment: "Strong recovery model; could also mention session invalidation." },
    },
  },
  {
    id: "att-sub-2",
    examId: "exam-foundations-2026",
    candidateId: "cand-8",
    startedAt: minsAgo(125),
    deadlineAt: minsAgo(80),
    submittedAt: minsAgo(80),
    autoSubmitted: true,
    answers: {
      "q-1": "q1-c",
      "q-2": ["q2-a", "q2-c"],
      "q-3": "q3-b",
      "q-4": "true",
      "q-5": "q5-b",
      "q-6": "q6-b",
      "q-7": "true",
      "q-8": ["q8-a", "q8-b", "q8-c"],
      "q-9": "q9-b",
      "q-10": "They bind parameters safely in the database driver.",
      "q-11": "HTTP 5xx rate and CPU usage.",
      "q-12":
        "Autosave every answer when online and allow resuming from another device using the access code while keeping the same deadline.",
    },
    flagged: ["q-5"],
    events: [
      { type: "tab_hidden", at: minsAgo(118) },
      { type: "tab_visible", at: minsAgo(117) },
      { type: "tab_hidden", at: minsAgo(105) },
      { type: "tab_visible", at: minsAgo(104) },
      { type: "tab_hidden", at: minsAgo(96) },
      { type: "tab_visible", at: minsAgo(95) },
      { type: "tab_hidden", at: minsAgo(88) },
      { type: "tab_visible", at: minsAgo(87) },
    ],
    manualMarks: {},
  },
  {
    id: "att-sub-3",
    examId: "exam-foundations-2026",
    candidateId: "cand-9",
    startedAt: minsAgo(145),
    deadlineAt: minsAgo(100),
    submittedAt: minsAgo(109),
    autoSubmitted: false,
    answers: {
      "q-1": "q1-c",
      "q-2": ["q2-a", "q2-b", "q2-c"],
      "q-3": "q3-b",
      "q-4": "false",
      "q-5": "q5-c",
      "q-6": "q6-b",
      "q-7": "true",
      "q-8": ["q8-a", "q8-b", "q8-c"],
      "q-9": "q9-b",
      "q-10":
        "Prepared statements compile the SQL structure separately from bound parameter values.",
      "q-11": "API p99 latency and failed autosave retries.",
      "q-12":
        "Use optimistic local state with retryable PUT calls and server-authoritative deadline enforcement so switching devices resumes seamlessly without extra time.",
    },
    flagged: [],
    events: [{ type: "tab_hidden", at: minsAgo(130) }],
    manualMarks: {
      "q-10": { marks: 3 },
    },
  },
];

export const INITIAL_ALLOWLIST: AllowlistEntry[] = [
  { id: "al-1", email: "priya.sharma@example.com", note: "Cohort A", createdAt: minsAgo(300) },
  { id: "al-2", email: "rohan.verma@example.com", note: "Cohort A", createdAt: minsAgo(290) },
  { id: "al-3", email: "ananya.iyer@example.com", note: "Cohort A", createdAt: minsAgo(280) },
  { id: "al-4", email: "kabir.malhotra@example.com", note: "Cohort B", createdAt: minsAgo(270) },
  { id: "al-5", email: "cohort.buyer@example.com", note: "Direct purchase", createdAt: minsAgo(180) },
];

export const INITIAL_ACTIVITY: AuditEvent[] = [
  {
    id: "act-1",
    actorType: "candidate",
    actorId: "cand-3",
    action: "candidate.registered",
    targetType: "candidate",
    targetId: "cand-3",
    metadata: { name: "Neha Kulkarni", examTitle: "Foundations Assessment" },
    createdAt: minsAgo(4),
  },
  {
    id: "act-2",
    actorType: "candidate",
    actorId: "cand-2",
    action: "candidate.registered",
    targetType: "candidate",
    targetId: "cand-2",
    metadata: { name: "Arjun Mehta", examTitle: "Foundations Assessment" },
    createdAt: minsAgo(9),
  },
  {
    id: "act-3",
    actorType: "candidate",
    actorId: "cand-6",
    action: "attempt.started",
    targetType: "attempt",
    targetId: "att-live-1",
    metadata: { name: "Ananya Iyer" },
    createdAt: minsAgo(16),
  },
  {
    id: "act-4",
    actorType: "admin",
    actorId: "admin-1",
    action: "candidate.approved",
    targetType: "candidate",
    targetId: "cand-4",
    metadata: { name: "Rohan Verma" },
    createdAt: minsAgo(29),
  },
  {
    id: "act-5",
    actorType: "candidate",
    actorId: "cand-7",
    action: "attempt.submitted",
    targetType: "attempt",
    targetId: "att-sub-1",
    metadata: { name: "Kabir Malhotra", score: 26, totalMarks: 30 },
    createdAt: minsAgo(58),
  },
];
