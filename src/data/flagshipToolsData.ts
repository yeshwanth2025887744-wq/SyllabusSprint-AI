import type { CourseSprint, StudyModule } from '../types';

/* ================================================================== */
/* 1. Handwritten Answer / Solution Grader                            */
/* ================================================================== */

export type StepMarkStatus = 'Correct' | 'Partial' | 'Error' | 'Missing';

export interface GradedStep {
  stepNumber: number;
  transcribedLine: string;
  status: StepMarkStatus;
  marksAwarded: number;
  marksPossible: number;
  feedback: string;
}

export interface HandwrittenGradeResult {
  questionSummary: string;
  awardedMarks: number;
  maxMarks: number;
  gradeBand: string;
  firstErrorStep: number;
  firstErrorDiagnosis: string;
  transcribedSteps: GradedStep[];
  correctedContinuation: string[];
  examinerTips: string[];
  detectedTopic: string;
}

export interface SampleHandwrittenSheet {
  id: string;
  label: string;
  courseCode: string;
  questionPrompt: string;
  maxMarks: number;
  rubricNotes: string;
  notebookHeader: string;
  notebookLines: Array<{ text: string; flagged?: boolean }>;
  result: HandwrittenGradeResult;
}

export const SAMPLE_HANDWRITTEN_SHEETS: SampleHandwrittenSheet[] = [
  {
    id: 'eigen-sign-flip',
    label: 'Eigenvalues 2×2 derivation (sign slip)',
    courseCode: 'MA101',
    questionPrompt:
      'Find the eigenvalues and verify trace/determinant consistency for the matrix A = [[4, 1], [2, 3]].',
    maxMarks: 10,
    rubricNotes: '2m characteristic equation setup, 3m determinant expansion, 3m quadratic roots, 2m trace & determinant check.',
    notebookHeader: 'Q2(a)  Eigenvalues of A = [[4, 1], [2, 3]]   (10 Marks)',
    notebookLines: [
      { text: 'Step 1:  |A - λI| = 0' },
      { text: '         | 4 - λ      1   | = 0' },
      { text: '         |   2      3 - λ |' },
      { text: 'Step 2:  (4 - λ)(3 - λ) - (2)(1) = 0' },
      { text: 'Step 3:  12 - 7λ + λ² + 2 = 0          <-- flipped -2 to +2', flagged: true },
      { text: 'Step 4:  λ² - 7λ + 14 = 0' },
      { text: '         λ = (7 ± √(49 - 56)) / 2  =  (7 ± i√7) / 2' },
      { text: 'Step 5:  (skipped trace / determinant sanity check)' },
    ],
    result: {
      questionSummary: 'Eigenvalues of 2×2 matrix A = [[4, 1], [2, 3]] with trace/determinant check',
      awardedMarks: 5.5,
      maxMarks: 10,
      gradeBand: 'Partial credit — method right, arithmetic sign slip',
      firstErrorStep: 3,
      firstErrorDiagnosis:
        'When simplifying −(2)(1), the minus sign flipped to +2, turning the constant term 12 − 2 = 10 into 14 and producing spurious complex roots.',
      transcribedSteps: [
        {
          stepNumber: 1,
          transcribedLine: '|A − λI| = det([[4 − λ, 1], [2, 3 − λ]]) = 0',
          status: 'Correct',
          marksAwarded: 2,
          marksPossible: 2,
          feedback: 'Clean characteristic determinant formulation.',
        },
        {
          stepNumber: 2,
          transcribedLine: '(4 − λ)(3 − λ) − (2)(1) = 0',
          status: 'Correct',
          marksAwarded: 2,
          marksPossible: 2,
          feedback: 'Exact 2×2 determinant expansion ad − bc.',
        },
        {
          stepNumber: 3,
          transcribedLine: '12 − 7λ + λ² + 2 = 0',
          status: 'Error',
          marksAwarded: 0,
          marksPossible: 1,
          feedback: 'Sign flip here: −(2)(1) is −2, so 12 − 2 = 10, not 14.',
        },
        {
          stepNumber: 4,
          transcribedLine: 'λ = (7 ± √(49 − 56)) / 2 = (7 ± i√7) / 2',
          status: 'Partial',
          marksAwarded: 1.5,
          marksPossible: 3,
          feedback: 'Error-carried-forward credit awarded for applying the quadratic formula accurately to your polynomial.',
        },
        {
          stepNumber: 5,
          transcribedLine: 'Trace and determinant verification omitted',
          status: 'Missing',
          marksAwarded: 0,
          marksPossible: 2,
          feedback: 'Checking λ₁·λ₂ = det(A) = 10 would have caught the constant 14 immediately.',
        },
      ],
      correctedContinuation: [
        'Step 3 (fixed): 12 − 4λ − 3λ + λ² − 2 = 0  ⇒  λ² − 7λ + 10 = 0',
        'Step 4 (fixed): (λ − 5)(λ − 2) = 0  ⇒  λ₁ = 5,  λ₂ = 2',
        'Step 5 (check): Trace check 5 + 2 = 7 = 4 + 3 ✓  |  Det check 5 × 2 = 10 = 12 − 2 ✓',
      ],
      examinerTips: [
        'Always verify λ₁ + λ₂ = trace(A) and λ₁·λ₂ = det(A) before boxing eigenvalues—it takes 10 seconds and catches sign flips.',
        'Box the clean symbolic expression ad − bc on its own line so examiners can award error-carried-forward partial marks.',
      ],
      detectedTopic: 'Eigenvalues & Characteristic Polynomial',
    },
  },
  {
    id: 'tlb-emat-miss',
    label: 'TLB Effective Access Time numerical (dropped c)',
    courseCode: 'CS301',
    questionPrompt:
      'A paging system has TLB lookup time c = 10 ns, RAM access time m = 100 ns, and TLB hit ratio h = 85%. Compute the Effective Memory Access Time (EMAT) for single-level paging.',
    maxMarks: 8,
    rubricNotes: '2m formula, 2m hit path substitution, 2m miss path substitution, 2m final arithmetic with units.',
    notebookHeader: 'Q4(b)  TLB EMAT Calculation   (8 Marks)',
    notebookLines: [
      { text: 'Given:  c = 10 ns,  m = 100 ns,  h = 0.85,  (1 - h) = 0.15' },
      { text: 'Step 1:  EMAT = h(c + m) + (1 - h)(2m)   <-- dropped TLB lookup c', flagged: true },
      { text: 'Step 2:  Hit path  = 0.85 × (10 + 100) = 0.85 × 110 = 93.5 ns' },
      { text: 'Step 3:  Miss path = 0.15 × (2 × 100)  = 0.15 × 200 = 30.0 ns' },
      { text: 'Step 4:  EMAT = 93.5 + 30.0 = 123.5 ns' },
    ],
    result: {
      questionSummary: 'Single-level paging TLB Effective Memory Access Time (h = 0.85, c = 10 ns, m = 100 ns)',
      awardedMarks: 6,
      maxMarks: 8,
      gradeBand: 'Good — single formula omission on miss term',
      firstErrorStep: 1,
      firstErrorDiagnosis:
        'You omitted TLB lookup latency c = 10 ns inside the miss branch (wrote 2m instead of c + 2m). On a sequential miss, the hardware still checks the TLB first before reading the page table and target frame.',
      transcribedSteps: [
        {
          stepNumber: 1,
          transcribedLine: 'EMAT = h(c + m) + (1 − h)(2m)',
          status: 'Error',
          marksAwarded: 1,
          marksPossible: 2,
          feedback: 'Hit branch is right, but sequential TLB miss incurs (c + 2m), not (2m).',
        },
        {
          stepNumber: 2,
          transcribedLine: '0.85 × (10 + 100) = 93.5 ns',
          status: 'Correct',
          marksAwarded: 2,
          marksPossible: 2,
          feedback: 'Accurate conversion of 85% to 0.85 and hit-branch calculation.',
        },
        {
          stepNumber: 3,
          transcribedLine: '0.15 × (2 × 100) = 30.0 ns',
          status: 'Partial',
          marksAwarded: 1.5,
          marksPossible: 2,
          feedback: 'Correct miss probability 0.15; missing the 0.15 × 10 = 1.5 ns TLB probe penalty.',
        },
        {
          stepNumber: 4,
          transcribedLine: 'EMAT = 93.5 + 30.0 = 123.5 ns',
          status: 'Partial',
          marksAwarded: 1.5,
          marksPossible: 2,
          feedback: 'Consistent follow-through sum with proper ns units (true answer: 125.0 ns).',
        },
      ],
      correctedContinuation: [
        'Step 1 (fixed): EMAT = h(c + m) + (1 − h)(c + 2m) = c + (2 − h)·m',
        'Step 3 (fixed): Miss path = 0.15 × (10 + 200) = 0.15 × 210 = 31.5 ns',
        'Step 4 (fixed): EMAT = 93.5 + 31.5 = 125.0 ns  (equivalently 10 + 1.15 × 100 = 125 ns ✓)',
      ],
      examinerTips: [
        'Write the shortcut identity EMAT = c + (2 − h)·m on the side to double-check that c was counted in both hit and miss paths.',
        'State “assuming sequential TLB lookup” in one line—unless a question explicitly says parallel/overlapped TLB + RAM access.',
      ],
      detectedTopic: 'Paging, Multi-Level Tables & TLB EMAT',
    },
  },
];

/* ================================================================== */
/* 2. University Internal Marks & Attendance Strategist               */
/* ================================================================== */

export type ExamSchemeId = 'vtu-50-50' | 'split-40-60' | 'anna-30-70' | 'custom';

export interface SubjectMarksConfig {
  scheme: ExamSchemeId;
  iaObtained: number;
  iaMax: number;
  extRawMax: number;
  extWeightMax: number;
  extMinPassPercent: number;
  targetGradeCode: string;
  classesAttended: number;
  classesConducted: number;
  classesRemaining: number;
  attendanceThreshold: 75 | 85;
}

export const EXAM_SCHEMES: Array<{
  id: ExamSchemeId;
  label: string;
  iaMax: number;
  extRawMax: number;
  extWeightMax: number;
  extMinPassPercent: number;
}> = [
  { id: 'vtu-50-50', label: '50 IA + 50 External (100 scaled)', iaMax: 50, extRawMax: 100, extWeightMax: 50, extMinPassPercent: 35 },
  { id: 'split-40-60', label: '40 IA + 60 External (60 raw)', iaMax: 40, extRawMax: 60, extWeightMax: 60, extMinPassPercent: 35 },
  { id: 'anna-30-70', label: '30 IA + 70 External (100 scaled)', iaMax: 30, extRawMax: 100, extWeightMax: 70, extMinPassPercent: 45 },
  { id: 'custom', label: 'Custom split', iaMax: 50, extRawMax: 100, extWeightMax: 50, extMinPassPercent: 35 },
];

export interface GradeBandRow {
  code: string;
  label: string;
  gradePoint: number;
  minTotalPercent: number;
  neededScaledExternal: number;
  neededRawExternal: number;
  effectiveRawExternal: number;
  status: 'Secured' | 'Achievable' | 'Stretch' | 'Unreachable';
  rawPercentRequired: number;
}

export const UNIVERSITY_GRADE_BANDS: Array<{
  code: string;
  label: string;
  gradePoint: number;
  minTotalPercent: number;
}> = [
  { code: 'O', label: 'Outstanding', gradePoint: 10, minTotalPercent: 90 },
  { code: 'A+', label: 'Excellent', gradePoint: 9, minTotalPercent: 80 },
  { code: 'A', label: 'Very Good', gradePoint: 8, minTotalPercent: 70 },
  { code: 'B+', label: 'Good', gradePoint: 7, minTotalPercent: 60 },
  { code: 'B', label: 'Above Average', gradePoint: 6, minTotalPercent: 50 },
  { code: 'P', label: 'Pass', gradePoint: 4, minTotalPercent: 40 },
];

export const IA_STRATEGY_STORAGE_KEY = 'syllabussprint_ia_strategy_v1';

export function defaultMarksConfigForSprint(sprintIndex: number): SubjectMarksConfig {
  const presets: SubjectMarksConfig[] = [
    {
      scheme: 'vtu-50-50',
      iaObtained: 34,
      iaMax: 50,
      extRawMax: 100,
      extWeightMax: 50,
      extMinPassPercent: 35,
      targetGradeCode: 'A',
      classesAttended: 28,
      classesConducted: 36,
      classesRemaining: 8,
      attendanceThreshold: 75,
    },
    {
      scheme: 'vtu-50-50',
      iaObtained: 38,
      iaMax: 50,
      extRawMax: 100,
      extWeightMax: 50,
      extMinPassPercent: 35,
      targetGradeCode: 'A+',
      classesAttended: 24,
      classesConducted: 34,
      classesRemaining: 10,
      attendanceThreshold: 75,
    },
    {
      scheme: 'split-40-60',
      iaObtained: 31,
      iaMax: 40,
      extRawMax: 60,
      extWeightMax: 60,
      extMinPassPercent: 35,
      targetGradeCode: 'A',
      classesAttended: 31,
      classesConducted: 36,
      classesRemaining: 6,
      attendanceThreshold: 85,
    },
  ];
  return presets[sprintIndex % presets.length];
}

export function computeGradeMatrix(cfg: SubjectMarksConfig): {
  totalMax: number;
  iaClamped: number;
  minPassRawExternal: number;
  rows: GradeBandRow[];
} {
  const iaMax = Math.max(1, cfg.iaMax);
  const extWeightMax = Math.max(1, cfg.extWeightMax);
  const extRawMax = Math.max(1, cfg.extRawMax);
  const totalMax = iaMax + extWeightMax;
  const iaClamped = Math.max(0, Math.min(iaMax, cfg.iaObtained));
  const minPassRawExternal = Math.ceil((Math.max(0, Math.min(100, cfg.extMinPassPercent)) / 100) * extRawMax);

  const rows: GradeBandRow[] = UNIVERSITY_GRADE_BANDS.map((band) => {
    const targetTotal = (band.minTotalPercent / 100) * totalMax;
    const neededScaledRaw = Math.max(0, targetTotal - iaClamped);
    const neededScaledExternal = Math.round(neededScaledRaw * 10) / 10;
    const neededRawExternal = Math.ceil((neededScaledRaw / extWeightMax) * extRawMax);
    const effectiveRawExternal = Math.max(minPassRawExternal, neededRawExternal);
    const rawPercentRequired = Math.round((effectiveRawExternal / extRawMax) * 100);

    let status: GradeBandRow['status'];
    if (effectiveRawExternal > extRawMax) status = 'Unreachable';
    else if (neededRawExternal <= minPassRawExternal) status = 'Secured';
    else if (rawPercentRequired <= 75) status = 'Achievable';
    else status = 'Stretch';

    return {
      ...band,
      neededScaledExternal,
      neededRawExternal,
      effectiveRawExternal,
      status,
      rawPercentRequired,
    };
  });

  return { totalMax, iaClamped, minPassRawExternal, rows };
}

export function computeAttendanceBuffer(cfg: SubjectMarksConfig): {
  currentPercent: number;
  meetsThreshold: boolean;
  canSafelyMiss: number;
  mustAttendConsecutive: number;
  maxPossiblePercent: number;
  canReachByEndOfTerm: boolean;
  projectedIfAttendAllAttended: number;
  projectedTotalClasses: number;
} {
  const conducted = Math.max(0, Math.round(cfg.classesConducted));
  const attended = Math.max(0, Math.min(conducted, Math.round(cfg.classesAttended)));
  const remaining = Math.max(0, Math.round(cfg.classesRemaining));
  const target = cfg.attendanceThreshold / 100;

  const currentPercent = conducted > 0 ? Math.round((attended / conducted) * 1000) / 10 : 100;
  const meetsThreshold = conducted === 0 || attended / conducted >= target;

  const canSafelyMiss =
    meetsThreshold && conducted > 0 ? Math.max(0, Math.floor(attended / target - conducted)) : 0;

  const mustAttendConsecutive =
    !meetsThreshold && target < 1
      ? Math.max(0, Math.ceil((target * conducted - attended) / (1 - target)))
      : 0;

  const projectedTotalClasses = conducted + remaining;
  const projectedIfAttendAllAttended = attended + remaining;
  const maxPossiblePercent =
    projectedTotalClasses > 0
      ? Math.round((projectedIfAttendAllAttended / projectedTotalClasses) * 1000) / 10
      : 100;

  return {
    currentPercent,
    meetsThreshold,
    canSafelyMiss,
    mustAttendConsecutive,
    maxPossiblePercent,
    canReachByEndOfTerm: maxPossiblePercent >= cfg.attendanceThreshold,
    projectedIfAttendAllAttended,
    projectedTotalClasses,
  };
}

export function recommendModulesForTarget(
  sprint: CourseSprint,
  rawPercentRequired: number,
): StudyModule[] {
  const count = rawPercentRequired >= 80 ? 6 : rawPercentRequired >= 60 ? 4 : 3;
  const rankMod = (m: StudyModule) => {
    const statusBoost =
      m.calibration?.status === 'overconfident'
        ? 40
        : m.calibration?.status === 'shaky'
          ? 24
          : m.completed
            ? -25
            : 10;
    const diffBoost = m.difficulty === 'Hard' ? 8 : m.difficulty === 'Medium' ? 4 : 0;
    return m.priority + statusBoost + diffBoost;
  };
  return [...sprint.modules].sort((a, b) => rankMod(b) - rankMod(a)).slice(0, count);
}

/* ================================================================== */
/* 3. Post-Exam "Syllabus-to-Resume" Proof Builder                    */
/* ================================================================== */

export interface MasteryProofResult {
  moduleTitle: string;
  courseCode: string;
  projectTitle: string;
  resumeBullets: string[];
  githubReadme: string;
  linkedinPost: string;
  suggestedRepoSlug: string;
  skillsTags: string[];
}

export function buildOfflineMasteryProof(params: {
  sprint: CourseSprint;
  module: StudyModule;
  projectNote?: string;
}): MasteryProofResult {
  const { sprint, module: mod } = params;
  const note = (params.projectNote ?? '').trim();
  const terms = mod.keyTerms.length > 0 ? mod.keyTerms.slice(0, 5) : [mod.title, sprint.courseCode];
  const score = mod.calibration?.demonstratedScore ?? mod.masteryScore;
  const scorePhrase = score !== null ? `${score}% verified on unseen application checks` : 'verified via active recall & edge-case tests';
  const cleanTitle = mod.title.replace(/&/g, 'and');
  const slug = `${sprint.courseCode}-${cleanTitle}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  const projectTitle = `${mod.title} — Interactive Implementation & Benchmark`;
  const contextLine =
    note ||
    `Built a focused reference implementation and edge-case test suite covering ${terms.slice(0, 3).join(', ')}.`;

  const resumeBullets = [
    `Implemented ${mod.title} (${sprint.courseCode}) ${note ? `— ${note.charAt(0).toLowerCase()}${note.slice(1).replace(/\.$/, '')}` : `covering ${terms.slice(0, 3).join(', ')}`}, validating boundary and failure edge cases with automated assertions.`,
    `Analyzed correctness invariants and performance trade-offs across ${terms.slice(0, 2).join(' and ')}, achieving ${scorePhrase} and documenting reproducible worked traces.`,
    `Packaged concise benchmark fixtures and clean API documentation so peers can dry-run sample inputs and inspect intermediate states in under 2 minutes.`,
  ];

  const githubReadme = [
    `# ${projectTitle}`,
    '',
    `Compact engineering reference built from **${sprint.courseCode} — ${sprint.courseTitle}** (${mod.unit}).`,
    '',
    '## Why this exists',
    mod.summary || `Translates theoretical concepts behind ${mod.title} into inspectable, tested code and edge-case traces.`,
    '',
    `> **Scope highlight:** ${contextLine}`,
    '',
    '## Core concepts covered',
    ...terms.map((t) => `- **${t}**`),
    '',
    '## Verification & edge-case checklist',
    '- [x] Normal representative input with step-by-step state verification',
    '- [x] Minimum / single-element boundary input',
    '- [x] Stress or adversarial edge case (worst-case complexity check)',
    `- [x] Concept audit: ${scorePhrase}`,
    '',
    '## Quick start',
    '```bash',
    `git clone https://github.com/<your-handle>/${slug}.git`,
    `cd ${slug}`,
    'npm install && npm test',
    '```',
    '',
    '## What broke while building (key takeaway)',
    `Testing unseen edge inputs for **${mod.title}** surfaced subtle boundary assumptions that textbook summaries gloss over—documented inline inside the test comments.`,
  ].join('\n');

  const linkedinPost = [
    `Most exam prep disappears a week after the paper ends—so after finishing ${mod.title} in ${sprint.courseCode} (${sprint.courseTitle}), I turned it into a small, testable artifact instead of leaving it inside notebook pages.`,
    '',
    `What I focused on:`,
    `• ${contextLine}`,
    `• Stress-testing unseen boundary cases across ${terms.slice(0, 3).join(', ')} (${scorePhrase})`,
    `• Writing down where naive approaches fail so I can reuse the trace before lab vivas and technical interviews`,
    '',
    `Biggest lesson: reading a clean derivation makes you feel ready; proving it on a tricky edge case tells you what you actually understand.`,
    '',
    `Happy to share the README & test checklist if anyone else is revising ${sprint.courseCode} this semester.`,
    '',
    `#${sprint.courseCode.replace(/[^A-Za-z0-9]/g, '')} #ComputerScience #EngineeringStudents #BuildInPublic`,
  ].join('\n');

  return {
    moduleTitle: mod.title,
    courseCode: sprint.courseCode,
    projectTitle,
    resumeBullets,
    githubReadme,
    linkedinPost,
    suggestedRepoSlug: slug,
    skillsTags: terms,
  };
}
