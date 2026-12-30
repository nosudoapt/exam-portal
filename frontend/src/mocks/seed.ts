import type {
  AdminExam,
  AdminQuestion,
  AllowlistEntry,
  AnswerSheet,
  AnswerValue,
  AttemptEventType,
  AuditEvent,
  Candidate,
  ExamSection,
} from "@/lib/contract";

// Minimal valid 1-page PDF for realistic embedded PDF preview in dev mock mode
export const SAMPLE_ANSWER_SHEET_PDF = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 215 >> stream
BT
/F1 18 Tf
56 720 Td
(Mock 4 Chemistry - Candidate Written Answer Sheet) Tj
/F1 12 Tf
0 -34 Td
(Roll No: CHEM-2026-014 | Candidate: Kabir Malhotra) Tj
0 -28 Td
(Q17(a) Amylopectin is the branched, water-insoluble component of starch.) Tj
0 -22 Td
(Q17(b) Primary structure of protein remains intact during denaturation.) Tj
0 -22 Td
(Q20 alpha = 39.05 / (349.6 + 40.9) = 39.05 / 390.5 = 0.10) Tj
ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000508 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
576
%%EOF`;

export interface MockAttempt {
  id: string;
  examId: string;
  candidateId: string;
  startedAt: string;
  deadlineAt: string;
  uploadDeadlineAt: string | null;
  submittedAt: string | null;
  autoSubmitted: boolean;
  answers: Record<string, AnswerValue>;
  flagged: string[];
  answerSheet: AnswerSheet | null;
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
  id: "exam-mock4-chemistry",
  title: "Mock 4 chemistry series by Himanshu Sir",
  description:
    "Full-length 3-hour Class 12 Chemistry board-pattern mock examination with 16 auto-graded MCQs in Section A and 17 written questions across Sections B to E.",
  instructions:
    "Time: 3 hours. Max marks: 70. No calculators or log tables. All questions are compulsory.",
  headerLines: [
    "Time: 3 hours",
    "Max marks: 70",
    "No calculators or log tables",
    "All questions are compulsory",
  ],
  registrationFields: [
    {
      key: "rollNumber",
      label: "Roll number",
      type: "text",
      required: true,
      placeholder: "e.g. CHEM-2026-041",
      maxLength: 32,
    },
  ],
  durationMinutes: 180,
  requireAnswerSheet: true,
  answerSheetGraceMinutes: 10,
  answerSheetMaxBytes: 10485760,
  answerSheetAccept: [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/heic",
    "image/webp",
  ],
  opensAt: minsAgo(120),
  closesAt: minsFromNow(60 * 24 * 7),
  published: true,
  showScore: false,
  shuffleQuestions: false,
  requireAllowlist: false,
  autoApprove: false,
  questionCount: 33,
  totalMarks: 70,
  createdAt: minsAgo(600),
  updatedAt: minsAgo(30),
};

export const INITIAL_SECTIONS: Record<string, ExamSection[]> = {
  "exam-mock4-chemistry": [
    {
      id: "sec-a",
      examId: "exam-mock4-chemistry",
      title: "Section A",
      description: "1 mark each, auto-graded MCQ (16 marks)",
      position: 0,
    },
    {
      id: "sec-b",
      examId: "exam-mock4-chemistry",
      title: "Section B",
      description: "2 marks each, written on paper (10 marks)",
      banner:
        "Write the answers on paper with question numbers. Scan all pages into ONE PDF and upload it at the end.",
      position: 1,
    },
    {
      id: "sec-c",
      examId: "exam-mock4-chemistry",
      title: "Section C",
      description: "3 marks each, written on paper (21 marks)",
      position: 2,
    },
    {
      id: "sec-d",
      examId: "exam-mock4-chemistry",
      title: "Section D",
      description: "4 marks each, case-based written on paper (8 marks)",
      position: 3,
    },
    {
      id: "sec-e",
      examId: "exam-mock4-chemistry",
      title: "Section E",
      description: "5 marks each, long-answer written on paper (15 marks)",
      position: 4,
    },
  ],
};

export const INITIAL_QUESTIONS: Record<string, AdminQuestion[]> = {
  "exam-mock4-chemistry": [
    // Section A (Q1-Q16, 1 mark each, verbatim)
    {
      id: "q-1",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 0,
      number: 1,
      type: "multiple_choice",
      prompt:
        "When KMnO₄ is added to oxalic acid in acid medium, decolourisation is slow at first but becomes fast after some time because",
      options: [
        { id: "q1-a", label: "Mn²⁺ ions formed act as auto catalyst" },
        { id: "q1-b", label: "CO₂ is formed as the product" },
        { id: "q1-c", label: "The reaction is exothermic" },
        { id: "q1-d", label: "MnO₄⁻ catalyses the reaction" },
      ],
      correctAnswer: "q1-a",
      marks: 1,
      required: true,
    },
    {
      id: "q-2",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 1,
      number: 2,
      type: "multiple_choice",
      prompt: "The complex having minimum Δ₀ value is",
      options: [
        { id: "q2-a", label: "[Co(NH₃)₆]³⁺" },
        { id: "q2-b", label: "[Cr(H₂O)₆]³⁺" },
        { id: "q2-c", label: "[Cr(CN)₆]³⁻" },
        { id: "q2-d", label: "[CoCl₆]³⁻" },
      ],
      correctAnswer: "q2-d",
      marks: 1,
      required: true,
    },
    {
      id: "q-3",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 2,
      number: 3,
      type: "multiple_choice",
      prompt:
        "Toluene reacts with a halogen in the presence of iron(III) chloride giving ortho and para halo compounds. The reaction is",
      options: [
        { id: "q3-a", label: "Electrophilic substitution reaction" },
        { id: "q3-b", label: "Nucleophilic substitution reaction" },
        { id: "q3-c", label: "Electrophilic elimination reaction" },
        { id: "q3-d", label: "Free radical addition reaction" },
      ],
      correctAnswer: "q3-a",
      marks: 1,
      required: true,
    },
    {
      id: "q-4",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 3,
      number: 4,
      type: "multiple_choice",
      prompt: "Which of the following ions is colourless?",
      options: [
        { id: "q4-a", label: "Fe²⁺" },
        { id: "q4-b", label: "Zn²⁺" },
        { id: "q4-c", label: "Mn²⁺" },
        { id: "q4-d", label: "Ni²⁺" },
      ],
      correctAnswer: "q4-b",
      marks: 1,
      required: true,
    },
    {
      id: "q-5",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 4,
      number: 5,
      type: "multiple_choice",
      prompt: "Which alkyl halide undergoes SN2 reaction at the fastest rate?",
      options: [
        { id: "q5-a", label: "CH₃CH₂CH₂Br" },
        { id: "q5-b", label: "(CH₃)₂CHBr" },
        { id: "q5-c", label: "(CH₃)₃CBr" },
        { id: "q5-d", label: "CH₃Br" },
      ],
      correctAnswer: "q5-d",
      marks: 1,
      required: true,
    },
    {
      id: "q-6",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 5,
      number: 6,
      type: "multiple_choice",
      prompt:
        "Which compounds give a positive iodoform test? (i) CH₃CH₂OH (ii) CH₃CH₂CH₂OH (iii) CH₃COCH₂CH₃ (iv) C₆H₅CHO",
      options: [
        { id: "q6-a", label: "(ii) and (iv)" },
        { id: "q6-b", label: "(i) and (iv)" },
        { id: "q6-c", label: "(i) and (iii)" },
        { id: "q6-d", label: "(ii) and (iii)" },
      ],
      correctAnswer: "q6-c",
      marks: 1,
      required: true,
    },
    {
      id: "q-7",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 6,
      number: 7,
      type: "multiple_choice",
      prompt:
        "In a reaction X → Y, the rate doubles when the concentration of X is increased four times. The order with respect to X is",
      options: [
        { id: "q7-a", label: "1" },
        { id: "q7-b", label: "0" },
        { id: "q7-c", label: "2" },
        { id: "q7-d", label: "½" },
      ],
      correctAnswer: "q7-d",
      marks: 1,
      required: true,
    },
    {
      id: "q-8",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 7,
      number: 8,
      type: "multiple_choice",
      prompt: "On oxidation of chloroform in presence of light, which poisonous gas is formed?",
      options: [
        { id: "q8-a", label: "Carbon dioxide" },
        { id: "q8-b", label: "Phosphine" },
        { id: "q8-c", label: "Phosgene" },
        { id: "q8-d", label: "Mustard gas" },
      ],
      correctAnswer: "q8-c",
      marks: 1,
      required: true,
    },
    {
      id: "q-9",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 8,
      number: 9,
      type: "multiple_choice",
      prompt: "Nucleotides are joined together by",
      options: [
        { id: "q9-a", label: "Glycosidic bond" },
        { id: "q9-b", label: "Peptide linkage" },
        { id: "q9-c", label: "Hydrogen bond" },
        { id: "q9-d", label: "Phosphodiester linkage" },
      ],
      correctAnswer: "q9-d",
      marks: 1,
      required: true,
    },
    {
      id: "q-10",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 9,
      number: 10,
      type: "multiple_choice",
      prompt: "Which compound is most reactive towards nucleophilic addition reaction?",
      options: [
        { id: "q10-a", label: "CH₃CHO" },
        { id: "q10-b", label: "CH₃COCH₃" },
        { id: "q10-c", label: "C₆H₅CHO" },
        { id: "q10-d", label: "C₆H₅COCH₃" },
      ],
      correctAnswer: "q10-a",
      marks: 1,
      required: true,
    },
    {
      id: "q-11",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 10,
      number: 11,
      type: "multiple_choice",
      prompt: "Which test is given by both aldehydes and ketones?",
      options: [
        { id: "q11-a", label: "Tollens’ reagent test" },
        { id: "q11-b", label: "2,4-DNP test" },
        { id: "q11-c", label: "Schiff’s reagent test" },
        { id: "q11-d", label: "All of the above" },
      ],
      correctAnswer: "q11-b",
      marks: 1,
      required: true,
    },
    {
      id: "q-12",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 11,
      number: 12,
      type: "multiple_choice",
      prompt: "Which of the following is NOT matched correctly?",
      options: [
        { id: "q12-a", label: "Dry cell - NH₄Cl + ZnCl₂" },
        { id: "q12-b", label: "Mercury cell - Zn(Hg) + HgO → ZnO + Hg" },
        { id: "q12-c", label: "Lead storage battery - 38% solution of H₂SO₄" },
        { id: "q12-d", label: "Fuel cell - PbO₂ anode" },
      ],
      correctAnswer: "q12-d",
      marks: 1,
      required: true,
    },
    {
      id: "q-13",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 12,
      number: 13,
      type: "multiple_choice",
      prompt:
        "Assertion: The pentaacetate of glucose does not react with hydroxylamine. Reason: Glucose contains an aldehyde group.",
      options: [
        { id: "q13-a", label: "Both A and R are true and R is the correct explanation of A" },
        { id: "q13-b", label: "Both A and R are true but R is not the correct explanation of A" },
        { id: "q13-c", label: "A is true but R is false" },
        { id: "q13-d", label: "A is false but R is true" },
      ],
      correctAnswer: "q13-b",
      marks: 1,
      required: true,
    },
    {
      id: "q-14",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 13,
      number: 14,
      type: "multiple_choice",
      prompt:
        "Assertion: The rate constant of a reaction increases with increase in temperature. Reason: The activation energy of a reaction is always positive.",
      options: [
        { id: "q14-a", label: "Both A and R are true and R is the correct explanation of A" },
        { id: "q14-b", label: "Both A and R are true but R is not the correct explanation of A" },
        { id: "q14-c", label: "A is true but R is false" },
        { id: "q14-d", label: "A is false but R is true" },
      ],
      correctAnswer: "q14-b",
      marks: 1,
      required: true,
    },
    {
      id: "q-15",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 14,
      number: 15,
      type: "multiple_choice",
      prompt:
        "Assertion: Molecularity has no meaning for a complex reaction. Reason: The overall molecularity of a complex reaction is equal to the molecularity of the slowest step.",
      options: [
        { id: "q15-a", label: "Both A and R are true and R is the correct explanation of A" },
        { id: "q15-b", label: "Both A and R are true but R is not the correct explanation of A" },
        { id: "q15-c", label: "A is true but R is false" },
        { id: "q15-d", label: "A is false but R is true" },
      ],
      correctAnswer: "q15-c",
      marks: 1,
      required: true,
    },
    {
      id: "q-16",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-a",
      position: 15,
      number: 16,
      type: "multiple_choice",
      prompt:
        "Assertion: Toxic metal ions are removed by chelating ligands. Reason: Chelate complexes tend to be more stable.",
      options: [
        { id: "q16-a", label: "Both A and R are true and R is the correct explanation of A" },
        { id: "q16-b", label: "Both A and R are true but R is not the correct explanation of A" },
        { id: "q16-c", label: "A is true but R is false" },
        { id: "q16-d", label: "A is false but R is true" },
      ],
      correctAnswer: "q16-a",
      marks: 1,
      required: true,
    },

    // Section B (Q17-Q21, 2 marks each, written)
    {
      id: "q-17",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-b",
      position: 16,
      number: 17,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(a)",
          text: "Which component of starch is a branched polymer of D-glucose and insoluble in water?",
        },
        {
          label: "(b)",
          text: "Which structure of protein remains intact during denaturation?",
        },
      ],
      correctAnswer: null,
      marks: 2,
      required: false,
    },
    {
      id: "q-18",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-b",
      position: 17,
      number: 18,
      type: "written",
      prompt: "Draw the geometrical isomers of [Co(NH₃)₃Cl₃].",
      correctAnswer: null,
      marks: 2,
      required: false,
    },
    {
      id: "q-19",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-b",
      position: 18,
      number: 19,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(a)",
          text: "Why is the boiling point of a solution of a non-volatile solute higher than that of the pure solvent?",
        },
        {
          label: "(b)",
          text: "What is the van’t Hoff factor for K₂SO₄ assuming complete dissociation?",
        },
      ],
      correctAnswer: null,
      marks: 2,
      required: false,
    },
    {
      id: "q-20",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-b",
      position: 19,
      number: 20,
      type: "written",
      prompt:
        "Calculate the degree of dissociation (α) of acetic acid if its molar conductivity is 39.05 S cm² mol⁻¹. λ°(H⁺) = 349.6 and λ°(CH₃COO⁻) = 40.9 S cm² mol⁻¹.",
      alternatives: [
        {
          prompt:
            "The resistance of a conductance cell containing 7.5 × 10⁻³ M KCl solution at 298 K was 1005 ohm. Calculate the molar conductance if the cell constant is 1.25 cm⁻¹.",
        },
      ],
      correctAnswer: null,
      marks: 2,
      required: false,
    },
    {
      id: "q-21",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-b",
      position: 20,
      number: 21,
      type: "written",
      prompt: "Explain with an example:",
      parts: [
        {
          label: "(1)",
          text: "How will you distinguish between ethanamine and N-methylethanamine?",
        },
        {
          label: "(2)",
          text: "How will you convert aniline into benzene diazonium chloride?",
        },
      ],
      correctAnswer: null,
      marks: 2,
      required: false,
    },

    // Section C (Q22-Q28, 3 marks each, written)
    {
      id: "q-22",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 21,
      number: 22,
      type: "written",
      prompt: "",
      parts: [
        { label: "(a)", text: "Write an example of a polydentate ligand." },
        {
          label: "(b)",
          text: "Using crystal field theory, write the electronic configuration of the central metal ion and calculate the spin-only magnetic moment of (i) [Fe(H₂O)₆]²⁺ (ii) [Co(NH₃)₆]³⁺.",
        },
      ],
      correctAnswer: null,
      marks: 3,
      required: false,
    },
    {
      id: "q-23",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 22,
      number: 23,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(i)",
          text: "Why do carboxylic acids have higher boiling points than alcohols of comparable molecular mass?",
        },
        {
          label: "(ii)",
          text: "Formic acid reduces Tollens’ reagent but acetic acid does not. Why?",
        },
        {
          label: "(iii)",
          text: "Distinguish between ethanal and propanone.",
        },
      ],
      alternatives: [
        {
          parts: [
            {
              label: "(i)",
              text: "Write equations: (a) propanone reacts with hydrazine followed by KOH and ethylene glycol (b) ethanal reacts with dilute NaOH followed by heating.",
            },
            {
              label: "(ii)",
              text: "What is formalin? Give its use.",
            },
          ],
        },
      ],
      correctAnswer: null,
      marks: 3,
      required: false,
    },
    {
      id: "q-24",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 23,
      number: 24,
      type: "written",
      prompt:
        "Calculate the e.m.f. and ΔG for the cell: Mg(s) | Mg²⁺(0.001 M) || Cu²⁺(0.0001 M) | Cu(s). E°(Mg²⁺/Mg) = -2.37 V, E°(Cu²⁺/Cu) = +0.34 V.",
      correctAnswer: null,
      marks: 3,
      required: false,
    },
    {
      id: "q-25",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 24,
      number: 25,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(i)",
          text: "Give reasons: (a) The dipole moment of chlorobenzene is lower than that of cyclohexyl chloride. (b) The SN1 reaction of an optically active alkyl halide gives a racemic mixture.",
        },
        {
          label: "(ii)",
          text: "Write the major product: CH₃CH₂CH(Br)CH₃ + alcoholic KOH, heat.",
        },
      ],
      correctAnswer: null,
      marks: 3,
      required: false,
    },
    {
      id: "q-26",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 25,
      number: 26,
      type: "written",
      prompt: "Write the reactions of D-glucose with (i) Br₂ water (ii) HI (iii) concentrated HNO₃.",
      correctAnswer: null,
      marks: 3,
      required: false,
    },
    {
      id: "q-27",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 26,
      number: 27,
      type: "written",
      prompt:
        "Distinguish between: (i) methanal and ethanal (ii) acetophenone and benzophenone (iii) phenol and benzoic acid.",
      correctAnswer: null,
      marks: 3,
      required: false,
    },
    {
      id: "q-28",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-c",
      position: 27,
      number: 28,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(i)",
          text: "Define Kohlrausch’s law of independent migration of ions.",
        },
        {
          label: "(ii)",
          text: "What is the function of a salt bridge in a galvanic cell?",
        },
        {
          label: "(iii)",
          text: "Write the reactions taking place in a fuel cell.",
        },
      ],
      correctAnswer: null,
      marks: 3,
      required: false,
    },

    // Section D (Q29-Q30, 4 marks each, written)
    {
      id: "q-29",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-d",
      position: 28,
      number: 29,
      type: "written",
      prompt:
        "The half-life of a reaction is the time for the reactant concentration to halve. For a first order reaction t½ = 0.693/k, independent of initial concentration.",
      parts: [
        {
          label: "(i)",
          text: "k = 3.01 × 10⁻³ s⁻¹. How long will it take to decompose half of the reactant? (A) 2.303 s (B) 23.03 s (C) 230.3 s (D) 2303 s",
        },
        {
          label: "(ii)",
          text: "What is the unit of the rate constant for a first order gaseous reaction?",
        },
        {
          label: "(iii)",
          text: "A first order reaction has k = 2.303 × 10⁻¹ s⁻¹. How long will 5 g of reactant take to reduce to 3 g? (log 5 = 0.699, log 3 = 0.477)",
        },
      ],
      alternatives: [
        {
          parts: [
            {
              label: "(iii)",
              text: "What is a pseudo first order reaction? Give one example.",
            },
          ],
        },
      ],
      correctAnswer: null,
      marks: 4,
      required: false,
    },
    {
      id: "q-30",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-d",
      position: 29,
      number: 30,
      type: "written",
      prompt:
        "Primary amines can be prepared by Gabriel phthalimide reaction and Hoffmann bromamide degradation. Basicity of aliphatic amines in water depends on the +I effect, hydrogen bonding and steric effect. Aromatic amines are weaker bases than aliphatic amines.",
      parts: [
        {
          label: "(i)",
          text: "Why can Gabriel phthalimide reaction not be used to prepare aniline?",
        },
        {
          label: "(ii)",
          text: "On what factors does the basicity of aliphatic amines depend?",
        },
        {
          label: "(iii)",
          text: "Which has more pKb value: aliphatic amines or ammonia?",
        },
      ],
      alternatives: [
        {
          parts: [
            {
              label: "(iii)",
              text: "Why is aniline less basic than ammonia?",
            },
          ],
        },
      ],
      correctAnswer: null,
      marks: 4,
      required: false,
    },

    // Section E (Q31-Q33, 5 marks each, written)
    {
      id: "q-31",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-e",
      position: 30,
      number: 31,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(i)",
          text: "What type of deviation from Raoult’s law is shown by a maximum boiling azeotrope?",
        },
        {
          label: "(ii)",
          text: "What is abnormal molecular mass?",
        },
        {
          label: "(iii)",
          text: "Gas A is more soluble in water than gas B at the same temperature. Which has the higher K_H and why?",
        },
        {
          label: "(iv)",
          text: "Find the osmotic pressure of a solution of 25 mg K₂SO₄ in 2 L water at 25 °C, assuming complete dissociation.",
        },
      ],
      alternatives: [
        {
          parts: [
            {
              label: "(i)",
              text: "18 g glucose and 6 g urea are dissolved in 1 kg water. Calculate the depression in freezing point. (Kf = 1.86 K kg mol⁻¹; glucose = 180, urea = 60 g mol⁻¹)",
            },
            {
              label: "(ii)",
              text: "State Henry’s law.",
            },
            {
              label: "(iii)",
              text: "What is the ebullioscopic constant?",
            },
          ],
        },
      ],
      correctAnswer: null,
      marks: 5,
      required: false,
    },
    {
      id: "q-32",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-e",
      position: 31,
      number: 32,
      type: "written",
      prompt: "",
      parts: [
        { label: "(i)", text: "What is lanthanoid contraction?" },
        {
          label: "(ii)",
          text: "Account for: (a) transition metals and many of their compounds are paramagnetic (b) zinc is not regarded as a transition element (c) transition metals form interstitial compounds (d) transition metals have high enthalpies of atomisation.",
        },
      ],
      alternatives: [
        {
          parts: [
            {
              label: "(a)",
              text: "Calculate the magnetic moment of the divalent ion in aqueous solution of the element with atomic number 25.",
            },
            {
              label: "(b)",
              text: "Why are melting and boiling points of Zn, Cd and Hg very low?",
            },
            {
              label: "(c)",
              text: "Why do transition metals form alloys easily?",
            },
            {
              label: "(d)",
              text: "Why do transition metals show variable oxidation states?",
            },
            {
              label: "(e)",
              text: "What is Misch metal?",
            },
          ],
        },
      ],
      correctAnswer: null,
      marks: 5,
      required: false,
    },
    {
      id: "q-33",
      examId: "exam-mock4-chemistry",
      sectionId: "sec-e",
      position: 32,
      number: 33,
      type: "written",
      prompt: "",
      parts: [
        {
          label: "(i)",
          text: "Identify A, B, C and D: CH₃OH —HI→ A —KCN→ B —[H]→ C —HNO₂→ D",
        },
        {
          label: "(ii)",
          text: "Convert: (a) propene to propan-1-ol (b) formaldehyde to propan-1-ol (c) phenol to salicylaldehyde.",
        },
      ],
      alternatives: [
        {
          parts: [
            {
              label: "(i)",
              text: "What happens when phenol reacts with bromine water?",
            },
            {
              label: "(ii)",
              text: "Why is o-nitrophenol more volatile than p-nitrophenol?",
            },
            {
              label: "(iii)",
              text: "Convert cumene to phenol.",
            },
            {
              label: "(iv)",
              text: "Arrange in increasing order: (a) acidic strength: p-cresol, p-nitrophenol, phenol, picric acid (b) boiling point: ethanol, propan-1-ol, butan-1-ol, butan-2-ol.",
            },
          ],
        },
      ],
      correctAnswer: null,
      marks: 5,
      required: false,
    },
  ],
};

export const INITIAL_CANDIDATES: MockCandidateRecord[] = [
  {
    id: "cand-1",
    examId: "exam-mock4-chemistry",
    name: "Priya Sharma",
    email: "priya.sharma@example.com",
    phone: "+91 98104 22190",
    extra: { rollNumber: "CHEM-2026-008" },
    accessCode: null,
    secretAccessCode: "EXM482",
    status: "pending",
    createdAt: minsAgo(14),
    attempt: null,
  },
  {
    id: "cand-2",
    examId: "exam-mock4-chemistry",
    name: "Arjun Mehta",
    email: "arjun.mehta@example.com",
    phone: "+91 98211 77430",
    extra: { rollNumber: "CHEM-2026-011" },
    accessCode: null,
    secretAccessCode: "EXM619",
    status: "pending",
    createdAt: minsAgo(9),
    attempt: null,
  },
  {
    id: "cand-4",
    examId: "exam-mock4-chemistry",
    name: "Rohan Verma",
    email: "rohan.verma@example.com",
    phone: "+91 98715 40218",
    extra: { rollNumber: "CHEM-2026-012" },
    accessCode: null,
    secretAccessCode: "EXM739",
    status: "approved",
    createdAt: minsAgo(32),
    attempt: null,
  },
  {
    id: "cand-6",
    examId: "exam-mock4-chemistry",
    name: "Ananya Iyer",
    email: "ananya.iyer@example.com",
    phone: "+91 98451 62091",
    extra: { rollNumber: "CHEM-2026-013" },
    accessCode: null,
    secretAccessCode: "EXM551",
    status: "in_progress",
    createdAt: minsAgo(48),
    attempt: {
      id: "att-live-1",
      startedAt: minsAgo(22),
      deadlineAt: minsFromNow(158),
      uploadDeadlineAt: minsFromNow(168),
      submittedAt: null,
    },
  },
  {
    id: "cand-7",
    examId: "exam-mock4-chemistry",
    name: "Kabir Malhotra",
    email: "kabir.malhotra@example.com",
    phone: "+91 98119 50421",
    extra: { rollNumber: "CHEM-2026-014" },
    accessCode: null,
    secretAccessCode: "EXM310",
    status: "submitted",
    createdAt: minsAgo(220),
    attempt: {
      id: "att-sub-1",
      startedAt: minsAgo(200),
      deadlineAt: minsAgo(20),
      uploadDeadlineAt: minsAgo(10),
      submittedAt: minsAgo(18),
      score: 36,
      totalMarks: 70,
    },
  },
  {
    id: "cand-8",
    examId: "exam-mock4-chemistry",
    name: "Meera Krishnan",
    email: "meera.krishnan@example.com",
    phone: "+91 98990 11240",
    extra: { rollNumber: "CHEM-2026-019" },
    accessCode: null,
    secretAccessCode: "EXM904",
    status: "submitted",
    createdAt: minsAgo(240),
    attempt: {
      id: "att-sub-2",
      startedAt: minsAgo(215),
      deadlineAt: minsAgo(35),
      uploadDeadlineAt: minsAgo(25),
      submittedAt: minsAgo(25),
      score: 12,
      totalMarks: 70,
    },
  },
];

export const INITIAL_ATTEMPTS: MockAttempt[] = [
  {
    id: "att-live-1",
    examId: "exam-mock4-chemistry",
    candidateId: "cand-6",
    startedAt: minsAgo(22),
    deadlineAt: minsFromNow(158),
    uploadDeadlineAt: minsFromNow(168),
    submittedAt: null,
    autoSubmitted: false,
    answers: {
      "q-1": "q1-a",
      "q-2": "q2-d",
      "q-3": "q3-a",
      "q-13": "q13-b",
    },
    flagged: ["q-13", "q-20"],
    answerSheet: null,
    events: [],
    manualMarks: {},
  },
  {
    id: "att-sub-1",
    examId: "exam-mock4-chemistry",
    candidateId: "cand-7",
    startedAt: minsAgo(200),
    deadlineAt: minsAgo(20),
    uploadDeadlineAt: minsAgo(10),
    submittedAt: minsAgo(18),
    autoSubmitted: false,
    answers: {
      "q-1": "q1-a",
      "q-2": "q2-d",
      "q-3": "q3-a",
      "q-4": "q4-b",
      "q-5": "q5-d",
      "q-6": "q6-c",
      "q-7": "q7-d",
      "q-8": "q8-c",
      "q-9": "q9-d",
      "q-10": "q10-a",
      "q-11": "q11-b",
      "q-12": "q12-d",
      "q-13": "q13-b",
      "q-14": "q14-a",
      "q-15": "q15-c",
      "q-16": "q16-a",
    },
    flagged: [],
    answerSheet: {
      id: "sheet-kabir-1",
      filename: "CHEM-2026-014-Mock4-AnswerSheet.pdf",
      contentType: "application/pdf",
      sizeBytes: SAMPLE_ANSWER_SHEET_PDF.length,
      uploadedAt: minsAgo(19),
      viewUrl: "/api/admin/submissions/att-sub-1/answer-sheet",
      downloadUrl: "/api/admin/submissions/att-sub-1/answer-sheet?download=1",
    },
    events: [],
    manualMarks: {
      "q-17": { marks: 2, comment: "Both sub-parts accurate." },
      "q-18": { marks: 1.5, comment: "Fac/mer isomers drawn cleanly; minor label slip." },
      "q-19": { marks: 2 },
      "q-20": { marks: 2 },
      "q-21": { marks: 1.5 },
      "q-22": { marks: 3 },
      "q-23": { marks: 2.5 },
      "q-24": { marks: 3 },
      "q-25": { marks: 2.5 },
      "q-26": { marks: 3 },
    },
  },
  {
    id: "att-sub-2",
    examId: "exam-mock4-chemistry",
    candidateId: "cand-8",
    startedAt: minsAgo(215),
    deadlineAt: minsAgo(35),
    uploadDeadlineAt: minsAgo(25),
    submittedAt: minsAgo(25),
    autoSubmitted: true,
    answers: {
      "q-1": "q1-a",
      "q-2": "q2-d",
      "q-3": "q3-a",
      "q-4": "q4-b",
      "q-5": "q5-d",
      "q-6": "q6-c",
      "q-7": "q7-d",
      "q-8": "q8-c",
      "q-9": "q9-d",
      "q-10": "q10-a",
      "q-11": "q11-b",
      "q-12": "q12-d",
    },
    flagged: [],
    answerSheet: null,
    events: [
      { type: "tab_hidden", at: minsAgo(150) },
      { type: "tab_visible", at: minsAgo(149) },
    ],
    manualMarks: {},
  },
];

export const INITIAL_ALLOWLIST: AllowlistEntry[] = [
  { id: "al-1", email: "priya.sharma@example.com", note: "Batch 2026", createdAt: minsAgo(300) },
  { id: "al-2", email: "kabir.malhotra@example.com", note: "Batch 2026", createdAt: minsAgo(280) },
];

export const INITIAL_ACTIVITY: AuditEvent[] = [
  {
    id: "act-1",
    actorType: "candidate",
    actorId: "cand-2",
    action: "candidate.registered",
    targetType: "candidate",
    targetId: "cand-2",
    metadata: { name: "Arjun Mehta", rollNumber: "CHEM-2026-011" },
    createdAt: minsAgo(9),
  },
  {
    id: "act-2",
    actorType: "candidate",
    actorId: "cand-7",
    action: "attempt.submitted",
    targetType: "attempt",
    targetId: "att-sub-1",
    metadata: { name: "Kabir Malhotra", rollNumber: "CHEM-2026-014" },
    createdAt: minsAgo(18),
  },
];
