import type {
  CourseSprint,
  Mock48HourPlan,
  MockExamQuestion,
  OverlapResolverResult,
  SkipImpactResult,
  StudyModule,
  StudyResource,
} from '../types';
import { SAMPLE_PROVE_SETS } from './calibrationData';
import { runHybridConflictResolver } from '../utils/conflictResolver';

export function buildOfflineMockExam(sprint: CourseSprint): MockExamQuestion[] {
  const weighted = [...sprint.modules].sort(
    (a, b) =>
      b.priority - a.priority ||
      (a.masteryScore ?? 40) - (b.masteryScore ?? 40),
  );
  const pool: MockExamQuestion[] = [];
  const difficulties: Array<'Easy' | 'Medium' | 'Hard'> = [
    'Easy',
    'Medium',
    'Hard',
    'Easy',
    'Medium',
    'Hard',
    'Easy',
    'Medium',
    'Medium',
    'Hard',
  ];

  // Pull real quiz & unseen prove questions across modules first
  for (const mod of weighted) {
    const prove = SAMPLE_PROVE_SETS.find((s) => s.match.test(mod.title));
    if (prove) {
      for (const pq of prove.questions) {
        pool.push({
          id: `off-mock-${pool.length + 1}`,
          moduleId: mod.id,
          moduleTitle: mod.title,
          difficulty: pq.type === 'short' ? 'Hard' : 'Medium',
          type: pq.type,
          prompt: pq.scenario ? `${pq.scenario} ${pq.prompt}` : pq.prompt,
          options: pq.options,
          correctIndex: pq.correctIndex,
          modelAnswer: pq.modelAnswer,
          expectedPoints: pq.expectedPoints,
          explanation: pq.explanation,
        });
      }
    }
    if (mod.studyGuide?.quiz) {
      for (const q of mod.studyGuide.quiz.slice(0, 2)) {
        pool.push({
          id: `off-mock-${pool.length + 1}`,
          moduleId: mod.id,
          moduleTitle: mod.title,
          difficulty: q.type === 'short' ? 'Hard' : 'Easy',
          type: q.type,
          prompt: q.prompt,
          options: q.options,
          correctIndex: q.correctIndex,
          modelAnswer: q.modelAnswer,
          expectedPoints: q.expectedPoints,
          explanation: q.explanation,
        });
      }
    }
  }

  // Fill up to 10 questions cleanly for arbitrary custom syllabi
  while (pool.length < 10 && weighted.length > 0) {
    const idx = pool.length;
    const mod = weighted[idx % weighted.length];
    const diff = difficulties[idx % difficulties.length];
    const term = mod.keyTerms[0] ?? mod.title;
    pool.push({
      id: `off-mock-${idx + 1}`,
      moduleId: mod.id,
      moduleTitle: mod.title,
      difficulty: diff,
      type: idx >= 7 ? 'short' : 'mcq',
      prompt:
        idx >= 7
          ? `Explain the core rule behind ${term} in ${mod.title} and name one exam edge case where a naive approach breaks.`
          : `Which exam-prep step yields the most reliable marks on ${mod.title} (${term})?`,
      options:
        idx >= 7
          ? []
          : [
              `State preconditions for ${term}, trace an edge case, and verify boundary output.`,
              'Write the final formula with no justification or variable definitions.',
              'Skip checking constraints whenever the input looks small.',
              'Substitute numbers from a memorized class slide instead of the given data.',
            ],
      correctIndex: 0,
      modelAnswer: `Define ${term}, verify its validity constraints from ${mod.unit}, and trace one concrete edge case step-by-step.`,
      expectedPoints: [term.toLowerCase(), 'edge case', 'condition'],
      explanation: `Offline mock prompt for ${mod.title}. Click "Generate live 10-Q mock" for freshly authored numericals.`,
    });
  }

  return pool.slice(0, 10).map((q, i) => ({
    ...q,
    id: `mock-q-${i + 1}`,
    difficulty: q.difficulty || difficulties[i],
  }));
}

export function buildOffline48HourPlan(
  results: Array<{ moduleTitle: string; accuracy: number; total: number }>,
  hoursBudget: number,
): Mock48HourPlan {
  const sorted = [...results].sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);
  const windows = [
    'Hours 0–6 · Today',
    'Hours 6–12 · Tonight',
    'Hours 20–28 · Tomorrow morning',
    'Hours 28–36 · Tomorrow afternoon',
    'Hours 36–44 · Tomorrow evening',
    'Hours 44–48 · Final light scan',
  ];
  const count = Math.min(sorted.length, windows.length);
  let remaining = Math.max(2, hoursBudget);
  const slots = sorted.slice(0, count).map((r, idx) => {
    const share = idx === count - 1 ? remaining : Math.max(0.5, Math.round((remaining / (count - idx)) * 2) / 2);
    remaining = Math.max(0.5, Math.round((remaining - share) * 2) / 2);
    return {
      window: windows[idx],
      moduleTitle: r.moduleTitle,
      hours: share,
      focus:
        r.accuracy < 50
          ? 'Re-read core intuition, solve 2 worked numericals from scratch, then retest mistakes.'
          : r.accuracy < 80
            ? 'Drill edge cases and fix partial steps via 60-second cram sheet + recall quiz.'
            : 'Quick 30-min formula scan and 1 timed transfer question to stay sharp.',
      priority: (r.accuracy < 50 ? 'High' : r.accuracy < 80 ? 'Medium' : 'Quick check') as
        | 'High'
        | 'Medium'
        | 'Quick check',
    };
  });

  return {
    summary: `Ordered your ${hoursBudget}-hour sprint strictly from lowest mock accuracy upward so maximum marks are recovered first.`,
    slots,
    examDayTip: 'Stop solving brand-new hard derivations 4 hours before the exam; scan only formula sheets and your Mistake Notebook.',
  };
}

export function computeOfflineSkipImpact(params: {
  currentReadiness: number;
  selectedModules: StudyModule[];
  allRemainingModules: StudyModule[];
}): SkipImpactResult {
  const { currentReadiness, selectedModules, allRemainingModules } = params;
  const hoursFreed =
    Math.round(selectedModules.reduce((sum, m) => sum + m.estimatedHours, 0) * 10) / 10;
  const totalRemWeight = allRemainingModules.reduce(
    (sum, m) => sum + m.estimatedHours * (m.priority / 50),
    0,
  );
  const droppedWeight = selectedModules.reduce(
    (sum, m) => sum + m.estimatedHours * (m.priority / 50),
    0,
  );
  const potentialPool = Math.max(25, 100 - currentReadiness * 0.25);
  const readinessDrop =
    totalRemWeight > 0 ? Math.min(60, Math.max(3, Math.round((droppedWeight / totalRemWeight) * potentialPool * 0.65))) : 0;
  const newReadiness = Math.max(10, Math.round(currentReadiness - readinessDrop * 0.55));
  const maxPriority = Math.max(...selectedModules.map((m) => m.priority), 0);
  const riskLevel: SkipImpactResult['riskLevel'] =
    readinessDrop >= 26 || maxPriority >= 95
      ? 'Critical'
      : readinessDrop >= 18 || maxPriority >= 88
        ? 'High'
        : readinessDrop >= 10
          ? 'Medium'
          : 'Low';

  const highPri = selectedModules.filter((m) => m.priority >= 84).map((m) => m.title);
  const remainingHigh = allRemainingModules
    .filter((m) => !selectedModules.some((s) => s.id === m.id) && m.priority >= 88)
    .slice(0, 2)
    .map((m) => m.title);
  const keepLight = highPri.length > 0 ? highPri : selectedModules.slice(0, 2).map((m) => m.title);
  const lightHrs = Math.max(0.5, Math.round(hoursFreed * 0.35 * 2) / 2);

  return {
    source: 'offline',
    newReadiness,
    readinessDrop,
    hoursFreed,
    riskLevel,
    riskExplanation:
      riskLevel === 'Critical' || riskLevel === 'High'
        ? `Dropping ${selectedModules.length} module(s) includes high-weightage exam material (peak priority ${maxPriority}/100), leaving roughly ${readinessDrop} readiness points exposed.`
        : `These topics carry lower weightage relative to your core chapters, so freeing ${hoursFreed.toFixed(1)} hrs creates manageable risk if reinvested well.`,
    affectedHighPriorityTopics: Array.from(new Set([...highPri, ...remainingHigh])).slice(0, 4),
    recommendation:
      riskLevel === 'Low'
        ? `Skip the full deep dive for now and immediately reinvest those ${hoursFreed.toFixed(1)} hrs into practicing worked questions on your highest-priority or overconfident modules.`
        : `Avoid a zero-mark full skip on ${keepLight[0]}. Convert it to a 60-second cram sheet + 1 canonical numerical so you can still collect partial/step marks in the exam.`,
    smarterAlternative: {
      action: 'Reduce depth to Cram + 1 standard problem instead of full skip',
      modulesToKeepLight: keepLight,
      suggestedTimeAllocation: `Spend ~${lightHrs.toFixed(1)} hrs (35% of original ${hoursFreed.toFixed(1)} hrs) to retain step-marking safety and still free ${(hoursFreed - lightHrs).toFixed(1)} hrs.`,
    },
    motivationalNote:
      'Strategic scoping beats trying to finish everything half-asleep—protect your core scoring chapters first.',
  };
}

export function computeOfflineOverlaps(sprints: CourseSprint[]): OverlapResolverResult {
  const modules = sprints.flatMap((s) =>
    s.modules.map((m, idx) => ({
      id: m.id,
      title: m.title,
      subject: `${s.courseCode} · ${s.courseTitle}`,
      courseCode: s.courseCode,
      examDate: s.examDate,
      unit: m.unit,
      summary: m.summary,
      keyTerms: m.keyTerms,
      estimatedHours: m.estimatedHours,
      priority: m.priority,
      difficulty: m.difficulty,
      completed: m.completed,
      unitIndex: idx,
    })),
  );
  return runHybridConflictResolver({ modules, source: 'offline' });
}

export function getCuratedResourcesForModule(mod: StudyModule, courseTitle: string): StudyResource[] {
  if (mod.resources && mod.resources.length > 0) return mod.resources;
  const title = mod.title;
  if (/avl/i.test(title)) {
    return [
      {
        title: 'AVL Tree Insertion & Deletion Rotations',
        provider: 'Abdul Bari (YouTube)',
        kind: 'Lecture',
        focusHint: 'Watch LR/RL double-rotation pointer transfer and deletion unwinding rule.',
        searchQuery: 'Abdul Bari AVL tree insertion rotation deletion',
      },
      {
        title: 'Balanced Search Trees — Lecture Module',
        provider: 'NPTEL · IIT Delhi (Naveen Garg)',
        kind: 'Lecture',
        focusHint: 'Review the Fibonacci minimum-node height bound proof N(h) = 1 + N(h−1) + N(h−2).',
        searchQuery: 'NPTEL Naveen Garg AVL trees height proof',
      },
      {
        title: 'AVL Tree Insertion & Deletion Worked Trace',
        provider: 'GeeksforGeeks',
        kind: 'Article',
        focusHint: 'Check the update-height-before-getBalance ordering inside rotateLeft/rotateRight.',
        searchQuery: 'GeeksforGeeks AVL tree insertion deletion',
      },
    ];
  }
  if (/dijkstra|bellman|shortest path/i.test(title)) {
    return [
      {
        title: 'Single Source Shortest Paths (Ch. 24)',
        provider: 'CLRS Textbook',
        kind: 'Textbook',
        focusHint: 'Focus on the greedy correctness proof assumption w(u, v) ≥ 0 and Bellman-Ford pass |V|.',
        searchQuery: 'CLRS Dijkstra Bellman Ford single source shortest path',
      },
      {
        title: 'Dijkstra vs Bellman-Ford Counterexamples',
        provider: 'NPTEL · Data Structures & Algorithms',
        kind: 'Lecture',
        focusHint: 'Trace one negative-edge graph where Dijkstra locks a suboptimal distance.',
        searchQuery: 'NPTEL Dijkstra negative edge Bellman Ford',
      },
      {
        title: 'Shortest Path Practice Numericals',
        provider: 'GeeksforGeeks',
        kind: 'Practice',
        focusHint: 'Solve priority-queue relaxation with stale heap entries skipped.',
        searchQuery: 'GeeksforGeeks Dijkstra priority queue Bellman Ford',
      },
    ];
  }
  if (/deadlock|banker/i.test(title)) {
    return [
      {
        title: 'Deadlocks & Banker’s Algorithm (Ch. 8)',
        provider: 'Silberschatz / Galvin OS',
        kind: 'Textbook',
        focusHint: 'Verify Need = Max − Allocation and the resource-request 3-step check.',
        searchQuery: 'Galvin Operating System Concepts Bankers algorithm safe sequence',
      },
      {
        title: 'Deadlock Avoidance & RAG Cycles',
        provider: 'Gate Smashers (YouTube)',
        kind: 'Lecture',
        focusHint: 'Contrast single-instance vs multi-instance Resource Allocation Graph cycles.',
        searchQuery: 'Gate Smashers deadlock Bankers algorithm RAG',
      },
    ];
  }
  if (/eigen|cayley/i.test(title)) {
    return [
      {
        title: 'Eigenvalues & Eigenvectors (Lec. 21)',
        provider: 'MIT OCW · Gilbert Strang',
        kind: 'Lecture',
        focusHint: 'Focus on the geometric meaning Av = λv plus trace/determinant sanity checks.',
        searchQuery: 'Gilbert Strang MIT 18.06 lecture 21 eigenvalues eigenvectors',
      },
      {
        title: 'Cayley-Hamilton Theorem Applications',
        provider: 'NPTEL Engineering Mathematics',
        kind: 'Lecture',
        focusHint: 'Practice finding A⁻¹ and A⁴ without explicitly computing eigenvectors.',
        searchQuery: 'NPTEL Engineering Mathematics Cayley Hamilton theorem problems',
      },
    ];
  }
  const term = mod.keyTerms[0] ?? title;
  return [
    {
      title: `${title} — Concept Lecture`,
      provider: 'NPTEL (IIT/IISc)',
      kind: 'Lecture',
      focusHint: `Look up the core derivation and worked numericals on ${term}.`,
      searchQuery: `NPTEL ${courseTitle} ${title}`,
    },
    {
      title: `${title} — Concise Notes & Examples`,
      provider: 'GeeksforGeeks / MIT OCW',
      kind: 'Article',
      focusHint: `Compare preconditions, edge cases, and complexity for ${term}.`,
      searchQuery: `${title} ${term} worked examples engineering`,
    },
  ];
}

// Offline sample demos for all Student Lab tools

export interface ForensicsResult {
  headline: string;
  patterns: Array<{
    category: string;
    severity: string;
    frequencyLabel: string;
    rootCause: string;
    guardrailRule: string;
  }>;
  preventionChecklist: string[];
  drills: Array<{
    patternTag: string;
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
}

export const SAMPLE_FORENSICS_INPUT = `1. Binary search infinite loop when left = 2, right = 3: wrote mid = (left + right)/2 and set left = mid instead of mid + 1.
2. Cayley-Hamilton quiz: characteristic eq λ² - 5λ + 6 = 0, wrote A⁻¹ = (5A - 6)/something and forgot the identity matrix 6I.
3. 0/1 Knapsack 1D DP: looped w from wt[i] up to W, accidentally counted item twice.
4. Eigenvalues of A² - 2A with λ = -3: wrote 9 - 6 = 3 instead of 9 + 6 = 15.`;

export const OFFLINE_FORENSICS_RESULT: ForensicsResult = {
  headline: 'Two high-frequency traps cause 75% of your lost marks: boundary updates and algebraic sign/identity slips.',
  patterns: [
    {
      category: 'Off-by-one / update direction',
      severity: 'High',
      frequencyLabel: '2 of 4 errors',
      rootCause: 'Loop progress invariant was not checked on a 2-element boundary (left=2, right=3) or overwrite direction (1D DP row reuse).',
      guardrailRule: 'Always dry-run size n = 2 and ask: “Does this read row i−1 or freshly mutated row i?”',
    },
    {
      category: 'Sign flip on negative substitution',
      severity: 'High',
      frequencyLabel: '1 of 4 errors',
      rootCause: 'Substituted λ = −3 mentally into −2λ without wrapping the negative number in parentheses.',
      guardrailRule: 'Always write −2(−3) with explicit brackets before collapsing signs.',
    },
    {
      category: 'Matrix–scalar type mismatch',
      severity: 'Medium',
      frequencyLabel: '1 of 4 errors',
      rootCause: 'Converted the constant term in a scalar polynomial straight into a bare integer inside a matrix identity.',
      guardrailRule: 'Every constant c becomes cI the moment λ is replaced by matrix A.',
    },
  ],
  preventionChecklist: [
    'Wrap negative substitutions inside parentheses on the first line.',
    'Confirm binary search shrinks [left, right] strictly when right − left = 1.',
    'Check constant terms in matrix equations carry the identity matrix I.',
    'Sweep 1D 0/1 Knapsack capacity w strictly backwards from W down to wt[i].',
  ],
  drills: [
    {
      patternTag: 'Sign flip',
      prompt: 'Evaluate p(λ) = λ² − 4λ + 2 at λ = −2 without skipping brackets.',
      options: ['−2', '6', '10', '14'],
      correctIndex: 3,
      explanation: '(−2)² − 4(−2) + 2 = 4 + 8 + 2 = 14. Dropping brackets around −2 flips −4(−2) to −8 and yields −2.',
    },
    {
      patternTag: 'Off-by-one',
      prompt: 'With left = 4, right = 5, and mid = floor((left + right) / 2) = 4, which branch risks an infinite loop?',
      options: ['left = mid + 1', 'right = mid − 1', 'left = mid', 'right = mid'],
      correctIndex: 2,
      explanation: 'Since mid equals left (4), assigning left = mid leaves the interval [4, 5] identical forever.',
    },
    {
      patternTag: 'Matrix–scalar type',
      prompt: 'If A satisfies λ² − 3λ + 2 = 0, which expression correctly represents A⁻¹?',
      options: ['(1/2)(3 − A)', '(1/2)(3I − A)', '(1/3)(2I − A)', '3A − 2I'],
      correctIndex: 1,
      explanation: 'From A² − 3A + 2I = 0, multiply by A⁻¹ → A − 3I + 2A⁻¹ = 0 → A⁻¹ = (1/2)(3I − A).',
    },
  ],
};

export interface ConceptGraphResult {
  topic: string;
  whyItMatters: string;
  coreMentalModel: string;
  prerequisites: Array<{
    id: string;
    name: string;
    level: string;
    whyNeeded: string;
    quickDiagnosticQuestion: string;
    miniLesson: string;
    workedExample: string;
  }>;
  downstream: Array<{
    name: string;
    context: string;
    connection: string;
  }>;
}

export const OFFLINE_CONCEPT_GRAPH: ConceptGraphResult = {
  topic: 'Eigenvalues & Eigenvectors',
  whyItMatters:
    'Most matrices twist and rotate vectors into messy directions, making high powers A¹⁰⁰ painful. Eigenvectors reveal the hidden natural axes where a matrix simply stretches space by a plain number λ.',
  coreMentalModel: 'Find the special directions v that stay on their own span after transformation A: Av = λv.',
  prerequisites: [
    {
      id: 'p1',
      name: 'Determinant & Singular Matrices',
      level: 'Core',
      whyNeeded: 'Non-zero eigenvectors exist only when (A − λI) collapses volume, i.e., det(A − λI) = 0.',
      quickDiagnosticQuestion: 'If det(M) = 0 for a 3×3 matrix M, how many solutions does Mx = 0 have?',
      miniLesson:
        'A matrix’s determinant measures how much it scales area or volume. When det(M) = 0, at least one dimension gets squashed flat to zero, which means non-zero vectors get mapped straight to the origin (a non-trivial null space).',
      workedExample: 'For M = [[2, 4], [1, 2]], det = 4 − 4 = 0, so x = [−2, 1]ᵀ solves Mx = 0 without being the zero vector.',
    },
    {
      id: 'p2',
      name: 'Null Space & Solving Homogeneous Systems',
      level: 'Core',
      whyNeeded: 'Once you find each λ, every eigenvector is literally just a basis vector of null(A − λI).',
      quickDiagnosticQuestion: 'What happens to a row of zeros during row reduction of (A − λI)v = 0?',
      miniLesson:
        'After substituting a valid eigenvalue λ, at least one row MUST become dependent (all zeros in row echelon form). Assign a free parameter t = 1 to the non-pivot column and back-substitute for the eigenvector.',
      workedExample: 'If row reduction gives v₁ − 3v₂ = 0, set v₂ = 1 → v = [3, 1]ᵀ.',
    },
    {
      id: 'p3',
      name: 'Trace & Factoring Quadratics / Cubics',
      level: 'Helpful',
      whyNeeded: 'Sum of eigenvalues = trace and product = determinant give instant zero-effort error checks.',
      quickDiagnosticQuestion: 'A 2×2 matrix has trace 7 and one eigenvalue 2. What is the other?',
      miniLesson:
        'For any square matrix, Σλᵢ = tr(A) (sum of diagonal entries) and Πλᵢ = det(A). Checking these two lines catches 90% of characteristic-polynomial sign bugs in 5 seconds.',
      workedExample: 'tr(A) = 7 and λ₁ = 2 immediately forces λ₂ = 5.',
    },
  ],
  downstream: [
    {
      name: 'Principal Component Analysis (PCA)',
      context: 'Machine Learning · Sem 5/6',
      connection: 'Top eigenvectors of the covariance matrix capture the directions of maximum data variance.',
    },
    {
      name: 'Google PageRank & Markov Chains',
      context: 'Graph Mining · Internships',
      connection: 'Long-run web surfer probabilities equal the steady-state eigenvector for λ = 1.',
    },
    {
      name: 'Natural Frequencies & Stability',
      context: 'Control Systems & DSP',
      connection: 'Eigenvalue signs/magnitudes tell you whether a bridge oscillates or a filter blows up.',
    },
  ],
};

export interface SlideDiagramResult {
  title: string;
  oneLineModel: string;
  flowSteps: Array<{ step: number; title: string; detail: string; branchNote: string }>;
  comparison: { heading: string; columns: string[]; rows: string[][] };
  beforeAfter: {
    beforeTitle: string;
    beforePoints: string[];
    afterTitle: string;
    afterPoints: string[];
  };
}

export const SAMPLE_SLIDE_NOTES = `CPU sends virtual address (p, d). Check TLB first (fast associative cache inside MMU).
If TLB hit: grab frame number f immediately, combine (f, d) to read RAM. Total time = t_tlb + t_mem.
If TLB miss: access page table in RAM using p. If valid bit is 1, load (p, f) into TLB, then fetch actual data (t_tlb + 2*t_mem).
If valid bit is 0: page fault trap to OS! OS checks backing store on disk, picks victim frame via LRU/Optimal if RAM full, swaps page in, updates page table valid bit = 1, restarts instruction.`;

export const OFFLINE_SLIDE_DIAGRAM: SlideDiagramResult = {
  title: 'Virtual Memory Address Translation & TLB Pipeline',
  oneLineModel: 'CPU splits address into (page p, offset d), checks TLB → RAM Page Table → Disk only when each faster layer misses.',
  flowSteps: [
    { step: 1, title: 'CPU emits (p, d)', detail: 'Split logical address into page number p and unchanged offset d.', branchNote: '' },
    { step: 2, title: 'Lookup p in TLB', detail: 'Parallel associative lookup inside the MMU cache.', branchNote: 'Hit → skip to Step 5 (1 RAM access)' },
    { step: 3, title: 'Walk Page Table in RAM', detail: 'On TLB miss, read entry p from main memory and inspect valid bit.', branchNote: 'Valid = 1 → update TLB, go to Step 5' },
    { step: 4, title: 'Handle Page Fault (OS Trap)', detail: 'Valid = 0: evict victim frame (e.g., LRU), read page from disk, mark valid = 1.', branchNote: 'Milliseconds · restart instruction' },
    { step: 5, title: 'Access Physical Frame (f, d)', detail: 'Concatenate frame base f with offset d and deliver word to CPU.', branchNote: '' },
  ],
  comparison: {
    heading: 'Access path latency comparison',
    columns: ['Path', 'Memory Cost', 'Relative Speed'],
    rows: [
      ['TLB Hit', 't_tlb + t_mem', 'Fastest (baseline)'],
      ['TLB Miss (in RAM)', 't_tlb + 2 · t_mem', '~2× slower'],
      ['Page Fault (on Disk)', 'OS trap + Disk I/O', '10,000×+ slower'],
    ],
  },
  beforeAfter: {
    beforeTitle: 'Without TLB (naive paging)',
    beforePoints: [
      'Every single instruction fetch requires 2 physical RAM trips.',
      'Effective memory speed drops roughly in half.',
      'Multi-level 4-stage tables require 5 RAM reads per pointer dereference.',
    ],
    afterTitle: 'With TLB (~95%+ hit ratio)',
    afterPoints: [
      'Spatial & temporal locality resolve >95% translations inside MMU.',
      'EMAT stays within ~5–10% of raw unpaged RAM latency.',
      'Multi-level page table savings come nearly for free.',
    ],
  },
};

export interface CommuteBriefResult {
  title: string;
  estimatedMinutes: number;
  segments: Array<{
    heading: string;
    spokenScript: string;
    checkpointPrompt: string;
    checkpointAnswer: string;
  }>;
  recapQuiz: Array<{
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }>;
}

export const OFFLINE_COMMUTE_BRIEF: CommuteBriefResult = {
  title: 'Deadlocks & Banker’s Algorithm — Bus/Metro Audio Briefing',
  estimatedMinutes: 15,
  segments: [
    {
      heading: 'Part 1 · The four-lock gridlock',
      spokenScript:
        'Picture four autos meeting nose-to-nose at a tight Silk Board lane with zero reverse room. In an operating system, a deadlock happens only when all four Coffman conditions hold at the exact same moment: mutual exclusion, hold and wait, no preemption, and circular wait. Break just one of those four legs, and deadlock collapses.',
      checkpointPrompt: 'Quick mental check: if processes are allowed to steal locks away (preemption enabled), can deadlock still occur?',
      checkpointAnswer: 'No — eliminating even one Coffman condition makes deadlock strictly impossible.',
    },
    {
      heading: 'Part 2 · Safe vs unsafe states',
      spokenScript:
        'Banker’s algorithm works like a cautious bank manager checking whether cash left in the vault can finish at least one customer completely. Before granting any request, compute the Need matrix as Maximum minus Allocation. If no safe finish order exists, the state is unsafe — meaning deadlock could happen if everyone asks for their full limit, not that the system is frozen yet.',
      checkpointPrompt: 'Pause & recall: is every unsafe state already deadlocked?',
      checkpointAnswer: 'No — every deadlocked state is unsafe, but processes in an unsafe state might release resources early.',
    },
    {
      heading: 'Part 3 · One-line pigeonhole trick',
      spokenScript:
        'For quick multiple-choice exam questions asking the minimum identical resources needed so deadlock can never happen, give every process one fewer than its maximum, add them all up, and then add just one extra resource. That single extra unit breaks the tie and lets one job finish and release everything.',
      checkpointPrompt: 'Mental math: 3 jobs each need at most 4 printers. Minimum printers to guarantee no deadlock?',
      checkpointAnswer: '3 times 3 plus 1 equals 10 printers.',
    },
  ],
  recapQuiz: [
    {
      prompt: 'Which matrix formula gives each process’s remaining maximum claim in Banker’s algorithm?',
      options: ['Max + Allocation', 'Max − Allocation', 'Available − Allocation', 'Allocation − Max'],
      correctIndex: 1,
      explanation: 'Need[i] = Max[i] − Allocation[i] represents how many more units process i might still request.',
    },
    {
      prompt: 'Five jobs each require at most 3 identical scanners. Minimum scanners to prevent deadlock?',
      options: ['10', '11', '14', '15'],
      correctIndex: 1,
      explanation: '5 × (3 − 1) + 1 = 11 scanners guarantees at least one job can collect all 3.',
    },
    {
      prompt: 'Ordering all mutex locks globally from 1 to N breaks which Coffman condition?',
      options: ['Mutual exclusion', 'No preemption', 'Circular wait', 'Bounded waiting'],
      correctIndex: 2,
      explanation: 'Always acquiring locks in strictly increasing ID order makes a closed wait cycle impossible.',
    },
  ],
};

export interface PaperPracticeResult {
  title: string;
  coreRules: Array<{ rule: string; whenToUse: string }>;
  problems: Array<{
    title: string;
    difficulty: string;
    prompt: string;
    hints: string[];
    solution: string;
  }>;
}

export const SAMPLE_HANDOUT_TEXT = `Handout: Master Theorem for Divide-and-Conquer Recurrences
Form: T(n) = a T(n / b) + f(n), where a ≥ 1, b > 1.
Compute critical exponent: c_crit = log_b(a), compare f(n) against n^(c_crit).
- Case 1 (Leaf-heavy): f(n) = O(n^(c_crit − ε)) for some ε > 0 → T(n) = Θ(n^(c_crit)).
- Case 2 (Balanced): f(n) = Θ(n^(c_crit) · log^k n) with k ≥ 0 → T(n) = Θ(n^(c_crit) · log^(k+1) n).
- Case 3 (Root-heavy): f(n) = Ω(n^(c_crit + ε)) AND regularity a·f(n/b) ≤ c·f(n) (c < 1) → T(n) = Θ(f(n)).
Note: The polynomial gap ε > 0 is mandatory for Cases 1 and 3!`;

export const OFFLINE_PAPER_PRACTICE: PaperPracticeResult = {
  title: 'Master Theorem — Worked Practice Ladder',
  coreRules: [
    { rule: 'Compute n^(log_b a) first', whenToUse: 'Always compare total leaf cost against root combine cost f(n).' },
    { rule: 'Multiply by an extra log n in Case 2', whenToUse: 'Whenever f(n) matches n^(log_b a) up to a log^k n factor.' },
    { rule: 'Check polynomial gap ε > 0', whenToUse: 'Before claiming Case 1 or Case 3; a mere log n gap does NOT qualify.' },
  ],
  problems: [
    {
      title: 'Standard merge-like split',
      difficulty: 'Easy',
      prompt: 'Solve T(n) = 4 T(n / 2) + n.',
      hints: [
        'Identify a = 4, b = 2, and f(n) = n.',
        'Compute critical exponent log₂(4) = 2, so n^(c_crit) = n².',
        'Compare f(n) = n¹ against n² — there is a polynomial gap of ε = 1 favoring leaves (Case 1).',
      ],
      solution: 'n^(log₂ 4) = n². Since f(n) = n = O(n^(2−1)), Case 1 applies ⇒ T(n) = Θ(n²).',
    },
    {
      title: 'Extra log factor at the root',
      difficulty: 'Medium',
      prompt: 'Solve T(n) = 2 T(n / 2) + n log n.',
      hints: [
        'Here a = 2, b = 2, so n^(log₂ 2) = n.',
        'Watch the trap: is n log n polynomially larger than n (like n^(1+ε))? No!',
        'Apply extended Case 2 with k = 1: Θ(n^(c_crit) · log^(k+1) n).',
      ],
      solution: 'Extended Case 2 matches with c_crit = 1 and k = 1 ⇒ T(n) = Θ(n log² n).',
    },
    {
      title: 'The classic gap trap',
      difficulty: 'Exam-Hard',
      prompt: 'Does the standard Master Theorem solve T(n) = 2 T(n / 2) + n / log n? Explain and state the tight bound.',
      hints: [
        'Compute n^(log₂ 2) = n and check ratio f(n) / n = 1 / log n.',
        'For any ε > 0, log n grows slower than n^ε, so 1 / log n is NOT polynomially smaller than 1.',
        'Case 2 requires k ≥ 0, yet here k = −1. Sum the recursion tree across log₂ n levels: Σ (n / i) for i = 1..log n.',
      ],
      solution: 'Master Theorem does NOT apply (falls in the gap between Case 1 and Case 2 with k = −1). By recursion tree harmonic sum, T(n) = Θ(n log log n).',
    },
  ],
};

export interface LabIntegratorResult {
  summary: string;
  experiments: Array<{
    title: string;
    dependsOnTheory: string[];
    estimatedHours: number;
    difficulty: 'Easy' | 'Medium' | 'Hard';
    objective: string;
    preLabChecklist: string[];
  }>;
}

export const SAMPLE_LAB_MANUAL = `Exp 1: Implement AVL Tree insertion with LL, RR, LR, RL rotations and print inorder + balance factors.
Exp 2: Implement a Priority Queue using Binary Max-Heap and benchmark Heap Sort on 10,000 integers.
Exp 3: Compute shortest campus routes using Dijkstra's algorithm with an adjacency list and min-heap.
Exp 4: Solve 0/1 Knapsack using bottom-up tabulation and reconstruct the chosen item indices.`;

export const OFFLINE_LAB_INTEGRATOR: LabIntegratorResult = {
  summary: 'Mapped 4 lab experiments to Unit 2–4 theory chapters (6.5 hrs total pre-lab prep).',
  experiments: [
    {
      title: 'Lab 1: AVL Rotations Implementation',
      dependsOnTheory: ['AVL Trees & Balancing Rotations'],
      estimatedHours: 2.0,
      difficulty: 'Hard',
      objective: 'Code height-tracked BST insertion handling LL/RR/LR/RL rebalances.',
      preLabChecklist: [
        'Verify helper getHeight(null) returns 0 consistently.',
        'Update child height before parent height inside rotateLeft/rotateRight.',
        'Prepare test trace: 40, 20, 60, 10, 30, 25 (expects LR root 30).',
      ],
    },
    {
      title: 'Lab 2: Max-Heap & Heap Sort Benchmark',
      dependsOnTheory: ['Binary Heaps & Heap Sort', 'Asymptotic Bounds & Master Theorem'],
      estimatedHours: 1.5,
      difficulty: 'Easy',
      objective: 'Build O(n) bottom-up heapify and time in-place Heap Sort.',
      preLabChecklist: [
        'Confirm 0-based index math: left = 2i + 1, right = 2i + 2.',
        'Start Build-Heap loop from floor(n/2) − 1 down to 0.',
        'Pass shrinking heap size (not full array length) during extract loop.',
      ],
    },
    {
      title: 'Lab 3: Min-Heap Dijkstra Route Finder',
      dependsOnTheory: ['Shortest Paths: Dijkstra & Bellman-Ford', 'BFS, DFS & Topological Sorting'],
      estimatedHours: 1.5,
      difficulty: 'Medium',
      objective: 'Implement O((V + E) log V) shortest path with predecessor tracking.',
      preLabChecklist: [
        'Initialize dist[] to Infinity and dist[source] = 0.',
        'Skip stale heap pairs where poppedDist > dist[u].',
        'Handle unreachable destination gracefully (no parent loop).',
      ],
    },
    {
      title: 'Lab 4: 0/1 Knapsack Table & Traceback',
      dependsOnTheory: ['Dynamic Programming: Knapsack, LCS & MCM'],
      estimatedHours: 1.5,
      difficulty: 'Medium',
      objective: 'Fill 2D DP table and backtrack picked item indices.',
      preLabChecklist: [
        'Keep full 2D table (not 1D) since item index reconstruction is required.',
        'Initialize row 0 and column 0 to 0.',
        'Backtrack by checking dp[i][w] !== dp[i−1][w] and subtracting wt[i−1].',
      ],
    },
  ],
};

export interface LabReportResult {
  integrityNote: string;
  hypothesis: string;
  anomalyNotes: string[];
  errorSources: Array<{ source: string; type: string; mitigation: string }>;
  conclusionDraft: string;
  missingChecks: string[];
}

export const OFFLINE_LAB_REPORT: LabReportResult = {
  integrityNote: 'Only your entered trial readings were evaluated. No numerical observations were fabricated, altered, or interpolated.',
  hypothesis: 'Measured values should match the theoretical expected reading within instrument least-count tolerance across repeated trials.',
  anomalyNotes: [
    'Review any trial automatically flagged as an outlier above before averaging; keep it logged in your observation table with a footnote rather than silently deleting it.',
  ],
  errorSources: [
    { source: 'Zero offset / instrument calibration drift', type: 'Systematic', mitigation: 'Record zero reading before trial 1 and subtract uniformly.' },
    { source: 'Parallax while reading analog scale', type: 'Random', mitigation: 'Align eye level perpendicular to pointer or switch to digital readout.' },
    { source: 'Timing / contact resistance variance', type: 'Random', mitigation: 'Repeat anomalous trial under identical steady-state setup.' },
  ],
  conclusionDraft:
    'Based strictly on the recorded readings supplied, the non-anomalous trials align closely with the expected values. The flagged outlier increases overall percentage spread and should be verified with a repeated lab measurement rather than edited manually.',
  missingChecks: [
    'Attach apparatus least count and model number from your lab bench.',
    'Include one hand-verified sample calculation showing exact units.',
    'Record ambient condition notes if relevant (e.g., room temperature or supply voltage).',
  ],
};

export interface SkillBridgeResult {
  gapSummary: string;
  syllabusMappings: Array<{
    topic: string;
    realWorldSkill: string;
    statusHint: string;
    missingPrereq: string;
  }>;
  projects: Array<{
    title: string;
    pitch: string;
    difficulty: string;
    skillsPracticed: string[];
    syllabusTopicsUsed: string[];
    weekendMilestones: string[];
  }>;
}

export const OFFLINE_SKILL_BRIDGE: SkillBridgeResult = {
  gapSummary:
    'Your syllabus already covers core backend/interview fundamentals, but exams test hand traces rather than profiling, persistence, or API design. Three scoped weekend builds turn those chapters straight into resume-ready artifacts.',
  syllabusMappings: [
    { topic: 'Hashing & Collision Resolution', realWorldSkill: 'In-memory caching & rate limiters (Redis internals)', statusHint: 'Direct interview overlap', missingPrereq: 'HTTP middleware basics' },
    { topic: 'Shortest Paths: Dijkstra', realWorldSkill: 'Delivery/transit routing engines & weighted graphs', statusHint: 'Needs practical build', missingPrereq: 'JSON graph serialization' },
    { topic: 'Binary Heaps & Priority Queues', realWorldSkill: 'Job schedulers, leaderboards & top-k telemetry', statusHint: 'Direct interview overlap', missingPrereq: 'None' },
    { topic: 'BFS, DFS & Topological Sort', realWorldSkill: 'Build-tool dependency resolution & cycle linters', statusHint: 'Foundational', missingPrereq: 'None' },
  ],
  projects: [
    {
      title: 'Campus Route & Walk-Time Finder',
      pitch: 'Weighted graph API finding fastest shaded/accessible routes between hostel, mess, library, and labs.',
      difficulty: 'Starter',
      skillsPracticed: ['Graph modeling', 'Dijkstra min-heap', 'REST API', 'Unit tests'],
      syllabusTopicsUsed: ['Shortest Paths', 'Binary Heaps'],
      weekendMilestones: [
        'Fri: Map 15 campus landmarks as a weighted JSON adjacency list.',
        'Sat: Implement Dijkstra with path reconstruction and blocked-path toggles.',
        'Sun: Wrap in a clean web UI with edge-case tests & README complexity note.',
      ],
    },
    {
      title: 'Prerequisite Course Planner & Cycle Linter',
      pitch: 'Validates elective choices across semesters, flags circular prerequisites, and outputs a valid order.',
      difficulty: 'Intermediate',
      skillsPracticed: ['Kahn’s topological sort', 'Cycle diagnostics', 'TypeScript state'],
      syllabusTopicsUsed: ['BFS, DFS & Topological Sorting'],
      weekendMilestones: [
        'Fri: Define sample B.Tech course graph schema with credit counts.',
        'Sat: Build Kahn’s algorithm returning both semester order and offending cycles.',
        'Sun: Add exportable semester plan table and deploy live demo link.',
      ],
    },
    {
      title: 'LRU + TTL Mini Cache Engine',
      pitch: 'Benchmarked key-value cache comparing hit rate under zipfian requests with expiration heap cleanup.',
      difficulty: 'Portfolio',
      skillsPracticed: ['Hash map + doubly linked list', 'Min-heap expiry', 'Latency benchmarking'],
      syllabusTopicsUsed: ['Hashing & Collision Resolution', 'Binary Heaps'],
      weekendMilestones: [
        'Fri: Implement O(1) get/put LRU structure with deterministic tests.',
        'Sat: Layer lazy + min-heap TTL eviction and collision-rate metrics.',
        'Sun: Publish benchmark chart (ops/sec & hit ratio) in GitHub README.',
      ],
    },
  ],
};

export interface HackScoperResult {
  projectName: string;
  sharpenedPitch: string;
  mvpFeatures: Array<{ feature: string; ownerRole: string; hours: number }>;
  cutToLater: Array<{ feature: string; whyCut: string }>;
  roleSplits: Array<{ role: string; primaryDeliverables: string[] }>;
  milestones: Array<{ window: string; goal: string }>;
  demoScript: string[];
}

export const SAMPLE_HACK_IDEA =
  'A campus mess food-waste tracker where students tap meal skips before 8 AM, AI predicts exact rice/dal quantity from weather and exam dates, admin dashboard shows savings, plus gamified rewards, UPI hostel bill rebates, mobile app notifications, and QR plate scanning.';

export const OFFLINE_HACK_SCOPER: HackScoperResult = {
  projectName: 'MessPulse',
  sharpenedPitch: 'Cut hostel mess overcooking by collecting 1-tap meal skip check-ins and outputting an exact morning headcount forecast.',
  mvpFeatures: [
    { feature: '1-tap student Skip Meal toggle for Lunch/Dinner with cutoff lock', ownerRole: 'Frontend Lead', hours: 6 },
    { feature: 'Headcount & kg-saved predictor using skip count + weekday/exam weight', ownerRole: 'Backend / AI', hours: 8 },
    { feature: 'Mess manager kitchen card (expected plates + rice/dal kg delta)', ownerRole: 'Frontend Lead', hours: 6 },
    { feature: 'Seeded 30-day hostel dataset + live demo reset switch', ownerRole: 'Full-Stack / Demo', hours: 5 },
    { feature: '3-minute rehearsed pitch deck & fallback recording', ownerRole: 'Full-Stack / Demo', hours: 4 },
  ],
  cutToLater: [
    { feature: 'UPI hostel bill automated rebates', whyCut: 'Payment/KYC & college accounting integration kills 20+ hours with zero demo payoff.' },
    { feature: 'QR plate optical waste scanning', whyCut: 'Lighting calibration & CV dataset collection fail frequently on stage.' },
    { feature: 'Native Android/iOS push app', whyCut: 'Mobile-responsive web link opens instantly on judge phones without APK installs.' },
    { feature: 'Gamified leaderboard badges store', whyCut: 'Nice retention hook, but does not prove the core waste-reduction loop.' },
  ],
  roleSplits: [
    { role: 'Frontend Lead', primaryDeliverables: ['Student 1-tap RSVP screen', 'Kitchen manager morning summary view', 'Mobile polish & loading states'] },
    { role: 'Backend / AI', primaryDeliverables: ['REST endpoints for check-ins & forecast', 'Gemini/regression demand explanation', '30-day realistic mess CSV seed'] },
    { role: 'Full-Stack / Demo', primaryDeliverables: ['State wiring & deployment link', 'Impact metric math (kg + ₹ saved)', 'Live script, backup video & Q&A'] },
  ],
  milestones: [
    { window: 'Hours 0–6', goal: 'Freeze API JSON contract and render working static student + kitchen screens.' },
    { window: 'Hours 6–20', goal: 'Connect live check-ins to forecast recalculation with seeded 30-day history.' },
    { window: 'Hours 20–36', goal: 'Polish edge cases, mobile viewport, reset-demo button, and kg/₹ counters.' },
    { window: 'Hours 36–48', goal: 'Feature freeze! Deploy, test on phone network, record 60s backup clip, rehearse 3×.' },
  ],
  demoScript: [
    '0:00–0:35 Hook: State one tangible hostel mess stat — even 12% unannounced weekend skips wastes ~40 kg of cooked food per block.',
    '0:35–1:30 Live click: Toggle 3 student meal skips on mobile view, immediately switch to kitchen view and watch cooked-quantity guidance drop live.',
    '1:30–2:15 Intelligence: Trigger exam-week adjustment explaining why headcount shifts late-night vs morning with real kg and ₹ saved.',
    '2:15–3:00 Close: Share honest rollout path (one hostel block pilot, zero hardware cost) and invite judge Q&A.',
  ],
};

export interface PitchCoachResult {
  verdict: string;
  fluffCut: string[];
  sections: Array<{ label: string; seconds: number; script: string }>;
  jargonFlags: Array<{ term: string; plainEnglish: string }>;
  toughQa: Array<{ question: string; strongAnswer: string }>;
}

export const SAMPLE_PITCH_DRAFT = `Good morning respected judges, today we are very excited and honored to present our revolutionary next-generation AI-powered synergistic ed-tech paradigm called SyllabusSprint AI. In today's fast-paced VUCA world, students face huge cognitive overload and metacognitive miscalibration due to fragmented asynchronous pedagogical artifacts. Our platform leverages multi-modal agentic LLM orchestration with heuristic ROI prioritization and spaced-repetition decay algorithms to holistically optimize outcomes. First we decompose syllabi, then we run 4-stage illusion checks where Claim minus Proved exposes overconfidence, and then move red topics up automatically. Thank you!`;

export const OFFLINE_PITCH_COACH: PitchCoachResult = {
  verdict: 'Strong core hook buried under 35 seconds of generic opening fluff and dense academic buzzwords. Lead immediately with the illusion-of-competence demo.',
  fluffCut: [
    'Cut “very excited and honored to present our revolutionary next-generation paradigm” — wastes 10 prime seconds and tells judges nothing.',
    'Cut “in today’s fast-paced VUCA world” — replace with a concrete night-before-exam moment every judge recognizes.',
    'Replace abstract tool listing with one live example (claiming 85% on AVL Trees and proving 33%).',
  ],
  sections: [
    {
      label: 'Hook & real pain',
      seconds: 30,
      script: 'The night before an engineering exam, the biggest mark killer isn’t chapters you skipped—it’s chapters you read twice, felt 85% sure about, and froze on when the question twisted.',
    },
    {
      label: 'How it works (live loop)',
      seconds: 55,
      script: 'SyllabusSprint AI turns any raw syllabus or photo into a daily plan built around one loop: find what you only think you know. Pick a topic like AVL Trees, lock your confidence score, face three unseen edge-case questions, teach a confused junior who drops a wrong shortcut, and lock a two-day retest.',
    },
    {
      label: 'Adaptive payoff',
      seconds: 45,
      script: 'Watch the illusion score: claimed 85 minus proved 33 equals plus 52. AVL Trees immediately flips red on the topic map and jumps to the top of today’s schedule with a plain-English reason—so finite study hours fix blind spots instead of comfortable chapters.',
    },
    {
      label: 'Student-ready close',
      seconds: 50,
      script: 'It fits real Indian campus life too: Hinglish, Hindi, and Kannada guides with English formulas, past-paper weighting, one-night triage, audio commute briefings, and zero-login local saving with offline demo sets. We’d love to run a live topic you choose during Q&A.',
    },
  ],
  jargonFlags: [
    { term: 'metacognitive miscalibration', plainEnglish: 'thinking you know a chapter better than you actually do' },
    { term: 'fragmented asynchronous pedagogical artifacts', plainEnglish: 'scattered lecture slides, PDFs, and past papers' },
    { term: 'multi-modal agentic LLM orchestration', plainEnglish: 'AI that reads syllabus photos and adapts your study plan' },
    { term: 'heuristic ROI prioritization', plainEnglish: 'ranking topics by marks gained per hour' },
  ],
  toughQa: [
    {
      question: 'How is this different from just pasting my syllabus into a generic chat box?',
      strongAnswer: 'A chat box dumps a static wall of text and agrees when you say you understand. We enforce Claim-before-Prove scoring, persist a 4-state illusion map, automatically reorder your daily schedule with reasons, and bring back mistakes with freshly worded questions.',
    },
    {
      question: 'What happens if the student is offline or the AI API hits a rate limit?',
      strongAnswer: 'Every core workflow keeps local state in the browser, flags API errors transparently without faking AI responses, and offers one-click offline sample sets, local schedule recovery, and deterministic triage.',
    },
    {
      question: 'Couldn’t a student cheat on the self-graded short answers?',
      strongAnswer: 'Yes—so we grade 2 of 3 Prove checks automatically with scenario MCQs and show spotted key points beside the model answer on Question 3. The incentive is private self-diagnosis before the real exam, not a course grade.',
    },
  ],
};

export interface GroupSyncResult {
  balanceNote: string;
  assignments: Array<{
    member: string;
    estimatedHours: number;
    topics: string[];
    checklist: string[];
  }>;
  sharedQuiz: Array<{ question: string; ownerMember: string; expectedPoint: string }>;
}

export function buildOfflineGroupSync(members: string[], topicsText: string): GroupSyncResult {
  const cleanMembers = members.map((m) => m.trim()).filter(Boolean);
  const team = cleanMembers.length > 0 ? cleanMembers : ['Aarav', 'Diya', 'Karthik'];
  const topics = topicsText
    .split(/\r?\n|,|;/)
    .map((t) => t.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter((t) => t.length >= 2);
  const list =
    topics.length > 0
      ? topics
      : ['AVL Rotations', 'Binary Heaps', 'Hashing & Probing', 'BFS/DFS Cycles', 'Dijkstra Shortest Path', '0/1 Knapsack DP'];

  const buckets: string[][] = team.map(() => []);
  list.forEach((topic, idx) => buckets[idx % team.length].push(topic));

  const assignments = team.map((member, idx) => {
    const owned = buckets[idx];
    return {
      member,
      estimatedHours: Math.max(1, owned.length * 1.5),
      topics: owned,
      checklist: [
        `Prepare a 1-page formula + trap summary for ${owned[0] ?? 'assigned chapter'}.`,
        'Bring 1 unseen edge-case numerical for the group to solve cold.',
        'Lead a 5-minute teach-back during the shared check-in.',
      ],
    };
  });

  return {
    balanceNote: `Distributed ${list.length} topic(s) round-robin across ${team.length} members with zero duplication.`,
    assignments,
    sharedQuiz: assignments.slice(0, 4).map((a) => ({
      question: `What is the single most common exam mistake in ${a.topics[0] ?? 'your assigned section'}, and how do you avoid it?`,
      ownerMember: a.member,
      expectedPoint: `Clear precondition check + concise worked trace from ${a.member}’s summary.`,
    })),
  };
}

export interface PeerMember {
  id: string;
  name: string;
  strong: [string, string];
  stuck: [string, string];
}

export interface PeerMatchPair {
  a: string;
  b: string;
  aTeachesB: string[];
  bTeachesA: string[];
  score: number;
  agenda: string[];
}

export const SAMPLE_PEER_MEMBERS: PeerMember[] = [
  { id: 'pm1', name: 'Ananya', strong: ['AVL Trees', 'Recursion'], stuck: ['Dynamic Programming', 'Deadlocks'] },
  { id: 'pm2', name: 'Rohan', strong: ['Dynamic Programming', 'Dijkstra'], stuck: ['AVL Trees', 'Paging EMAT'] },
  { id: 'pm3', name: 'Meera', strong: ['Deadlocks', 'Paging EMAT'], stuck: ['Recursion', 'Eigenvalues'] },
  { id: 'pm4', name: 'Vikram', strong: ['Eigenvalues', 'SQL Joins'], stuck: ['Dijkstra', 'AVL Trees'] },
];

export function matchPeersComplementary(members: PeerMember[]): { pairs: PeerMatchPair[]; unpaired: string[] } {
  const norm = (s: string) => s.trim().toLowerCase();
  const overlap = (from: string[], to: string[]) =>
    from.filter((x) => x.trim() && to.some((y) => norm(y) === norm(x)));

  const edges: Array<{ i: number; j: number; ab: string[]; ba: string[]; score: number }> = [];
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const ab = overlap(members[i].strong, members[j].stuck);
      const ba = overlap(members[j].strong, members[i].stuck);
      const mutualBonus = ab.length > 0 && ba.length > 0 ? 3 : 0;
      edges.push({ i, j, ab, ba, score: ab.length * 2 + ba.length * 2 + mutualBonus });
    }
  }
  edges.sort((x, y) => y.score - x.score);

  const used = new Set<number>();
  const pairs: PeerMatchPair[] = [];
  for (const e of edges) {
    if (used.has(e.i) || used.has(e.j)) continue;
    used.add(e.i);
    used.add(e.j);
    const a = members[e.i].name || `Student ${e.i + 1}`;
    const b = members[e.j].name || `Student ${e.j + 1}`;
    const topicA = e.ab[0] ?? members[e.i].strong.find(Boolean) ?? 'core topic';
    const topicB = e.ba[0] ?? members[e.j].strong.find(Boolean) ?? 'core topic';
    pairs.push({
      a,
      b,
      aTeachesB: e.ab,
      bTeachesA: e.ba,
      score: e.score,
      agenda: [
        `Min 0–4 · ${a} explains ${topicA} using 1 whiteboard example (no slides).`,
        `Min 4–5 · ${b} repeats the key rule back + asks 1 edge-case doubt.`,
        `Min 5–9 · Swap: ${b} teaches ${topicB} with 1 common mistake highlighted.`,
        `Min 9–10 · Agree on 1 past-paper question each will solve solo tonight.`,
      ],
    });
  }

  const unpaired = members.filter((_, idx) => !used.has(idx)).map((m) => m.name);
  return { pairs, unpaired };
}

export interface StressResetResult {
  calmingLine: string;
  singleNextAction: {
    title: string;
    minutes: number;
    firstPhysicalStep: string;
    whyFirst: string;
  };
  queue48h: Array<{
    title: string;
    window: string;
    minutes: number;
    bucket: string;
    note: string;
  }>;
  permissionToPause: string;
}

export const SAMPLE_STRESS_DUMP = `- OS lab record submission tomorrow 9 AM (need observation table + conclusion for 2 experiments)
- DSA mid-sem in 2 days (haven't revised AVL deletion & Dijkstra)
- Math tutorial sheet (10 questions, worth 2 internal marks, due Friday)
- Hackathon team slides draft (meeting tomorrow night 8 PM)
- Reply to internship form email (takes 5 mins, closes tonight 11:59 PM)`;

export const OFFLINE_STRESS_RESET: StressResetResult = {
  calmingLine: 'You do not have to finish all five tonight—clearing one small deadline right now drops half the noise.',
  singleNextAction: {
    title: 'Submit the internship form email before midnight',
    minutes: 10,
    firstPhysicalStep: 'Open the email draft tab and fill only your name, roll number, and resume link.',
    whyFirst: 'Hard cutoff at 11:59 PM tonight and finishes in under 10 minutes for an instant mental reset.',
  },
  queue48h: [
    { title: 'Reply & submit internship form email', window: 'Right now', minutes: 10, bucket: 'Do today', note: 'Hard cutoff 11:59 PM — quick complete closure.' },
    { title: 'Finish OS lab record tables & conclusions', window: 'Tonight · Block 1', minutes: 60, bucket: 'Do today', note: 'Due tomorrow 9 AM; keep conclusions crisp and honest (aim for done, not decorative).' },
    { title: 'AVL deletion trace + 3 Prove questions', window: 'Tonight · Block 2', minutes: 45, bucket: 'Do today', note: 'Close your highest-risk DSA gap before sleeping.' },
    { title: 'Dijkstra negative-edge & relaxation practice', window: 'Tomorrow · Afternoon', minutes: 60, bucket: 'Tomorrow', note: 'Solve 2 standard numericals + skim cram sheet.' },
    { title: 'Draft 4 rough bullet slides for hackathon sync', window: 'Tomorrow · 6:30 PM', minutes: 30, bucket: 'Tomorrow', note: 'Enough structure for the 8 PM meeting — polish later.' },
    { title: 'Math tutorial sheet (2 internal marks)', window: 'After DSA exam', minutes: 45, bucket: 'Defer / ask extension', note: 'Due Friday and tiny weight; protect sleep tonight.' },
  ],
  permissionToPause: 'Park the Math tutorial sheet and slide visual polish completely until after tomorrow’s lab submission and core DSA block.',
};
