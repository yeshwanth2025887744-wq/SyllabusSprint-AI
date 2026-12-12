import type {
  CourseSprint,
  Difficulty,
  FocusMode,
  PresetDefinition,
  SessionType,
  StudyModule,
  WorkspaceState,
} from '../types';
import { addDays, toLocalDateString } from '../utils/scheduler';
import { SAMPLE_STUDY_GUIDES } from './sampleGuides';
import { createSeededDemoMistakes } from './examToolsData';

export const SYLLABUS_PRESETS: PresetDefinition[] = [
  {
    id: 'dsa',
    courseCode: 'CS301',
    courseTitle: 'Data Structures & Algorithms',
    subtitle: 'Trees, heaps, graphs, shortest paths & DP',
    defaultDaysOut: 12,
    defaultDailyHours: 3.5,
    rawSyllabus: `CS301 — Data Structures & Algorithms (B.Tech CSE, Sem 3)

Unit 1: Asymptotic Analysis & Recurrences
- Big-O, Omega, Theta notations, best/average/worst case growth
- Solving recurrences via Master Theorem and recursion trees
- Amortized analysis (dynamic array doubling, aggregate method)

Unit 2: Balanced Search Trees, Heaps & Hashing
- Binary Search Trees & AVL Trees: balance factor, LL/RR/LR/RL rotations, min nodes
- Binary Heaps, bottom-up Build-Heap O(n), Priority Queues & Heap Sort
- Hash tables, load factor, separate chaining, open addressing (linear, quadratic, double hashing), tombstones

Unit 3: Graph Algorithms
- Adjacency list vs matrix, BFS (unweighted shortest path, bipartite check), DFS (edge classification, cycles)
- Topological sorting via Kahn's algorithm & reverse finish times
- Shortest paths: Dijkstra's algorithm, Bellman-Ford & negative cycle detection, Prim's & Kruskal's MST

Unit 4: Dynamic Programming & Complexity Classes
- Optimal substructure & overlapping subproblems, memoization vs tabulation
- 0/1 Knapsack, Longest Common Subsequence (LCS), Matrix Chain Multiplication
- P, NP, NP-Hard, NP-Complete, Cook-Levin overview & polynomial-time reductions`,
    modules: [
      {
        title: 'Asymptotic Bounds & Master Theorem',
        unit: 'Unit 1',
        summary: 'Big-O/Ω/Θ proofs, Master Theorem cases 1–3, recursion trees, and amortized array doubling.',
        estimatedHours: 2.0,
        difficulty: 'Easy',
        priority: 82,
        sessionType: 'Concept',
        keyTerms: ['Big-O & Theta', 'Master Theorem', 'Recursion tree', 'Amortized cost'],
        guideKey: 'dsa-complexity',
      },
      {
        title: 'AVL Trees & Balancing Rotations',
        unit: 'Unit 2',
        summary: 'Balance factors, LL/RR/LR/RL insert-delete traces, minimum node recurrence, and height proof.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 95,
        sessionType: 'Problem Solving',
        keyTerms: ['Balance factor', 'LL/RR/LR/RL rotations', 'Fibonacci bound', 'Deletion fixes'],
        guideKey: 'dsa-avl',
      },
      {
        title: 'Binary Heaps & Heap Sort',
        unit: 'Unit 2',
        summary: 'Array-packed complete trees, O(n) bottom-up Build-Heap proof, extract-max, and top-k streams.',
        estimatedHours: 1.5,
        difficulty: 'Easy',
        priority: 76,
        sessionType: 'Concept',
        keyTerms: ['Build-Heap O(n)', 'Max-Heapify', 'Priority queue', 'In-place sort'],
        guideKey: 'dsa-heaps',
      },
      {
        title: 'Hashing & Collision Resolution',
        unit: 'Unit 2',
        summary: 'Load factor α, separate chaining, linear/quadratic probing, double hashing, and deletion tombstones.',
        estimatedHours: 1.5,
        difficulty: 'Easy',
        priority: 74,
        sessionType: 'Concept',
        keyTerms: ['Load factor', 'Linear probing', 'Double hashing', 'Tombstone marker'],
        guideKey: 'dsa-hashing',
      },
      {
        title: 'BFS, DFS & Topological Sorting',
        unit: 'Unit 3',
        summary: 'O(V+E) traversal tracing, bipartite 2-coloring, directed cycle back edges, and Kahn’s algorithm.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 89,
        sessionType: 'Lab & Proof',
        keyTerms: ['Back edge', 'Kahn’s algorithm', 'DAG', 'Bipartite check'],
        guideKey: 'dsa-graphs',
      },
      {
        title: 'Shortest Paths: Dijkstra & Bellman-Ford',
        unit: 'Unit 3',
        summary: 'Edge relaxation, heap-backed Dijkstra, negative-edge Bellman-Ford detection, and Prim/Kruskal contrast.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 96,
        sessionType: 'Problem Solving',
        keyTerms: ['Edge relaxation', 'Dijkstra', 'Bellman-Ford', 'Negative cycle'],
        guideKey: 'dsa-shortest-paths',
      },
      {
        title: 'Dynamic Programming: Knapsack, LCS & MCM',
        unit: 'Unit 4',
        summary: 'State design, 0/1 Knapsack table & 1D optimization, LCS reconstruction, and Matrix Chain diagonals.',
        estimatedHours: 3.0,
        difficulty: 'Hard',
        priority: 98,
        sessionType: 'Problem Solving',
        keyTerms: ['Optimal substructure', '0/1 Knapsack', 'LCS', 'Matrix Chain'],
        guideKey: 'dsa-dp',
      },
      {
        title: 'P, NP & Polynomial Reductions',
        unit: 'Unit 4',
        summary: 'Verifier definition of NP, class Venn diagram, reduction direction A ≤ₚ B, and 2-SAT vs 3-SAT.',
        estimatedHours: 1.5,
        difficulty: 'Medium',
        priority: 81,
        sessionType: 'Concept',
        keyTerms: ['NP verifier', 'NP-Complete', 'Karp reduction', '2-SAT vs 3-SAT'],
        guideKey: 'dsa-np',
      },
    ],
  },
  {
    id: 'os',
    courseCode: 'CS304',
    courseTitle: 'Operating Systems',
    subtitle: 'Scheduling, mutexes, deadlocks & virtual memory',
    defaultDaysOut: 16,
    defaultDailyHours: 3.0,
    rawSyllabus: `CS304 — Operating Systems (B.Tech CSE/IT, Sem 4)

Unit 1: Processes & CPU Scheduling
- Process states, PCB, user vs kernel threads, context switch overhead
- FCFS, SJF, SRTF, Priority scheduling with aging, Round Robin Gantt charts, MLFQ

Unit 2: Process Synchronization & Deadlocks
- Critical section problem, race conditions, Peterson's solution, mutex locks & semaphores
- Classic problems: Producer-Consumer, Readers-Writers, Dining Philosophers
- Coffman's four deadlock conditions, Resource Allocation Graph, Banker's safety & request algorithm

Unit 3: Main Memory & Virtual Memory
- Contiguous allocation (First/Best/Worst fit), internal vs external fragmentation
- Paging, multi-level paging, page table size numericals, TLB & EMAT formula
- Demand paging, page fault handling, FIFO (Belady's anomaly), Optimal, LRU replacement & thrashing

Unit 4: Storage & File Systems
- File allocation methods (contiguous, linked, indexed/inodes)
- Disk scheduling: FCFS, SSTF, SCAN, C-SCAN, LOOK total head movement`,
    modules: [
      {
        title: 'Processes, Threads & Context Switching',
        unit: 'Unit 1',
        summary: '5/7-state lifecycle diagram, PCB internals, fork() tree counts, and user vs kernel thread models.',
        estimatedHours: 1.5,
        difficulty: 'Easy',
        priority: 75,
        sessionType: 'Concept',
        keyTerms: ['PCB', 'fork() processes', 'User vs kernel threads', 'Context switch'],
        guideKey: 'os-processes',
      },
      {
        title: 'CPU Scheduling & Gantt Charts',
        unit: 'Unit 1',
        summary: 'FCFS convoy effect, optimal SRTF, Priority aging, Round Robin ready queue trace, TAT/WT/RT.',
        estimatedHours: 2.5,
        difficulty: 'Medium',
        priority: 94,
        sessionType: 'Problem Solving',
        keyTerms: ['TAT & WT', 'SRTF', 'Round Robin quantum', 'Aging'],
        guideKey: 'os-cpu-sched',
      },
      {
        title: 'Semaphores & Synchronization Problems',
        unit: 'Unit 2',
        summary: 'Critical section criteria, counting/binary semaphores, Producer-Consumer & Dining Philosophers fixes.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 91,
        sessionType: 'Lab & Proof',
        keyTerms: ['Mutual exclusion', 'Semaphores', 'Bounded buffer', 'Deadlock-free ordering'],
        guideKey: 'os-sync',
      },
      {
        title: 'Deadlocks & Banker’s Algorithm',
        unit: 'Unit 2',
        summary: 'Four Coffman conditions, single vs multi-instance RAG cycles, Need matrix, and safe sequence tracing.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 96,
        sessionType: 'Problem Solving',
        keyTerms: ['Coffman conditions', 'Need matrix', 'Safe sequence', 'Pigeonhole bound'],
        guideKey: 'os-deadlocks',
      },
      {
        title: 'Paging, Multi-Level Tables & TLB EMAT',
        unit: 'Unit 3',
        summary: 'Logical/physical bit slicing, page table size math, 2-level paging savings, and EMAT calculations.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 95,
        sessionType: 'Problem Solving',
        keyTerms: ['Page offset bits', 'Page table size', 'TLB hit ratio', 'EMAT'],
        guideKey: 'os-paging',
      },
      {
        title: 'Virtual Memory & Page Replacement',
        unit: 'Unit 3',
        summary: 'Demand paging fault rate, tracing FIFO (Belady’s anomaly), Optimal, LRU frames, and working set thrashing.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 88,
        sessionType: 'Problem Solving',
        keyTerms: ['Belady’s anomaly', 'LRU vs Optimal', 'Stack property', 'Thrashing'],
        guideKey: 'os-vm',
      },
      {
        title: 'Inodes & Disk Scheduling Algorithms',
        unit: 'Unit 4',
        summary: 'Contiguous/linked/Unix inode max file size numericals and SSTF, SCAN, C-SCAN head seek counts.',
        estimatedHours: 1.5,
        difficulty: 'Easy',
        priority: 72,
        sessionType: 'Concept',
        keyTerms: ['Unix inode', 'SSTF', 'SCAN vs C-SCAN', 'Seek time'],
        guideKey: 'os-disk',
      },
    ],
  },
  {
    id: 'math',
    courseCode: 'MA201',
    courseTitle: 'Linear Algebra & Calculus',
    subtitle: 'Eigenvalues, multivariable maxima, vector calc & Laplace',
    defaultDaysOut: 14,
    defaultDailyHours: 3.0,
    rawSyllabus: `MA201 — Linear Algebra & Engineering Calculus (B.Tech Sem 2)

Unit 1: Matrices & Linear Systems
- Row echelon form, matrix rank, Rouché-Capelli consistency test for AX = B
- Homogeneous & non-homogeneous solution spaces, Gauss-Jordan inversion

Unit 2: Eigenvalues & Diagonalization
- Characteristic equation, trace & determinant identities, eigenvectors
- Cayley-Hamilton theorem for matrix powers and A⁻¹
- Algebraic vs geometric multiplicity, orthogonal diagonalization of symmetric matrices

Unit 3: Multivariable Calculus & Integrals
- Partial derivatives, Euler's theorem for homogeneous functions, Taylor expansion (2 variables)
- Maxima, minima & saddle points (rt − s² test), Lagrange multipliers
- Double & triple integrals, change of order of integration, Jacobians (polar/cylindrical)

Unit 4: Vector Calculus & Laplace Transforms
- Gradient, divergence, curl; solenoidal & irrotational fields
- Green's, Stokes' and Gauss Divergence theorems (applications)
- Laplace transforms, First & Second shifting, inverse partial fractions & solving 2nd-order ODEs`,
    modules: [
      {
        title: 'Matrix Rank & Consistency of AX = B',
        unit: 'Unit 1',
        summary: 'Gaussian elimination to REF, rank comparison ρ(A) vs ρ([A|B]), and parametric null-space solutions.',
        estimatedHours: 1.5,
        difficulty: 'Easy',
        priority: 79,
        sessionType: 'Problem Solving',
        keyTerms: ['Row echelon form', 'Rouché-Capelli', 'Rank-nullity', 'Free variables'],
        guideKey: 'ma-rank',
      },
      {
        title: 'Eigenvalues & Cayley-Hamilton Theorem',
        unit: 'Unit 2',
        summary: 'Characteristic polynomials, 3×3 principal-minor shortcut, trace/det checks, A⁻¹ and higher powers.',
        estimatedHours: 2.5,
        difficulty: 'Medium',
        priority: 97,
        sessionType: 'Problem Solving',
        keyTerms: ['det(A − λI) = 0', 'Trace & determinant', 'Cayley-Hamilton', 'Symmetric matrices'],
        guideKey: 'ma-eigen',
      },
      {
        title: 'Diagonalization & Gram-Schmidt Basis',
        unit: 'Unit 2',
        summary: 'Algebraic vs geometric multiplicity, P⁻¹AP = D factoring, and orthonormalizing real bases.',
        estimatedHours: 2.0,
        difficulty: 'Hard',
        priority: 85,
        sessionType: 'Lab & Proof',
        keyTerms: ['Multiplicity', 'A = PDP⁻¹', 'Orthogonal matrix', 'Gram-Schmidt'],
        guideKey: 'ma-diag',
      },
      {
        title: 'Maxima, Minima & Lagrange Multipliers',
        unit: 'Unit 3',
        summary: 'Stationary points, Hessian discriminant rt − s² classification, and constrained extrema via ∇f = λ∇g.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 90,
        sessionType: 'Problem Solving',
        keyTerms: ['rt − s² test', 'Saddle point', 'Lagrange multiplier', 'Euler theorem'],
        guideKey: 'ma-maxima',
      },
      {
        title: 'Double Integrals & Change of Order',
        unit: 'Unit 3',
        summary: 'Sketching integration strips, reversing dx dy to dy dx, and polar Jacobian r dr dθ substitutions.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 92,
        sessionType: 'Problem Solving',
        keyTerms: ['Region sketch', 'Order reversal', 'Jacobian determinant', 'Polar limits'],
        guideKey: 'ma-integrals',
      },
      {
        title: 'Green’s, Stokes’ & Gauss Theorems',
        unit: 'Unit 4',
        summary: 'Grad/div/curl tests, converting awkward line integrals to surface integrals and surface flux to volume.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 89,
        sessionType: 'Concept',
        keyTerms: ['Curl & divergence', 'Green’s theorem', 'Stokes’ theorem', 'Gauss flux'],
        guideKey: 'ma-vector',
      },
      {
        title: 'Laplace Transforms & Solving ODEs',
        unit: 'Unit 4',
        summary: 'Core transform pairs, First & Second shifting, completing the square, and 2nd-order IVPs.',
        estimatedHours: 2.5,
        difficulty: 'Medium',
        priority: 96,
        sessionType: 'Problem Solving',
        keyTerms: ['First shifting', 'Unit step u(t−a)', 'Partial fractions', 'L{y″}'],
        guideKey: 'ma-laplace',
      },
    ],
  },
  {
    id: 'dld',
    courseCode: 'EC202',
    courseTitle: 'Digital Logic Design',
    subtitle: 'K-maps, combinational muxes, flip-flops & counters',
    defaultDaysOut: 10,
    defaultDailyHours: 2.5,
    rawSyllabus: `EC202 — Digital Logic & Switching Theory (B.Tech ECE/CSE)

Unit 1: Number Systems & Boolean Algebra
- 2's complement arithmetic, overflow detection, BCD & Gray code
- De Morgan's laws, SOP/POS canonical forms, 4-variable & 5-variable K-maps with don't-cares

Unit 2: Combinational Circuits
- Half/Full adder, carry look-ahead adder propagation delay
- Multiplexers (implementing Boolean functions with 4:1/8:1 MUX), decoders & priority encoders

Unit 3: Sequential Circuits & FSMs
- SR, JK, D, and T flip-flops: characteristic & excitation tables, race-around condition
- Synchronous & ripple counters (mod-N design), shift registers, Mealy vs Moore state minimization`,
    modules: [
      {
        title: '2’s Complement & Gray Code Basics',
        unit: 'Unit 1',
        summary: 'Signed range −2ⁿ⁻¹ to 2ⁿ⁻¹−1, signed overflow flags, BCD correction (+6), and binary-Gray conversion.',
        estimatedHours: 1.5,
        difficulty: 'Easy',
        priority: 76,
        sessionType: 'Concept',
        keyTerms: ['2’s complement', 'Signed overflow', 'Gray code', 'BCD +6 rule'],
        guideKey: 'dld-num',
      },
      {
        title: 'Boolean Algebra & K-Map Minimization',
        unit: 'Unit 1',
        summary: 'Prime & essential prime implicants, 4-variable SOP/POS K-map grouping with don’t-care cells.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 95,
        sessionType: 'Problem Solving',
        keyTerms: ['Essential prime implicants', 'SOP vs POS', 'Don’t-care terms', 'NAND-only form'],
        guideKey: 'dld-kmap',
      },
      {
        title: 'Adders, Multiplexers & Decoders',
        unit: 'Unit 2',
        summary: 'Carry look-ahead generate/propagate delay and implementing 4-variable logic using 4:1/8:1 MUX.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 92,
        sessionType: 'Problem Solving',
        keyTerms: ['Carry look-ahead', '4:1/8:1 MUX', '3:8 Decoder', 'Propagation delay'],
        guideKey: 'dld-comb',
      },
      {
        title: 'Flip-Flops & Excitation Tables',
        unit: 'Unit 3',
        summary: 'SR/JK/D/T truth, characteristic, and excitation tables; JK race-around fix via master-slave/edge trigger.',
        estimatedHours: 2.0,
        difficulty: 'Medium',
        priority: 90,
        sessionType: 'Concept',
        keyTerms: ['Excitation table', 'Race-around condition', 'Edge triggering', 'FF conversion'],
        guideKey: 'dld-ff',
      },
      {
        title: 'Mod-N Counters & Mealy/Moore FSMs',
        unit: 'Unit 3',
        summary: 'Ripple vs synchronous mod-N frequency division, lock-out check, and state-table reduction.',
        estimatedHours: 2.5,
        difficulty: 'Hard',
        priority: 94,
        sessionType: 'Lab & Proof',
        keyTerms: ['Mod-N counter', 'Mealy vs Moore', 'State diagram', 'Setup/hold time'],
        guideKey: 'dld-fsm',
      },
    ],
  },
];

export function instantiatePresetSprint(
  preset: PresetDefinition,
  overrides?: {
    courseTitle?: string;
    courseCode?: string;
    examDate?: string;
    dailyHours?: number;
    focusMode?: FocusMode;
    withSeededProgress?: 'dsa' | 'os' | false;
  },
): CourseSprint {
  const today = toLocalDateString();
  const sprintId = `sprint-${preset.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const seed = overrides?.withSeededProgress ?? false;

  const modules: StudyModule[] = preset.modules.map((m, idx) => {
    const guide = SAMPLE_STUDY_GUIDES[m.guideKey];
    let completed = false;
    let masteryScore: number | null = null;
    let quizAttempts = 0;
    let lastQuizScore: number | null = null;
    let minutesSpent = 0;

    if (seed === 'dsa') {
      if (idx === 0) {
        completed = true;
        masteryScore = 100;
        lastQuizScore = 100;
        quizAttempts = 1;
        minutesSpent = 110;
      } else if (idx === 2) {
        completed = true;
        masteryScore = 80;
        lastQuizScore = 80;
        quizAttempts = 1;
        minutesSpent = 85;
      } else if (idx === 3) {
        completed = true;
        masteryScore = 90;
        lastQuizScore = 90;
        quizAttempts = 2;
        minutesSpent = 75;
      } else if (idx === 1) {
        minutesSpent = 50;
        masteryScore = 60;
        lastQuizScore = 60;
        quizAttempts = 1;
      }
    } else if (seed === 'os') {
      if (idx === 0) {
        completed = true;
        masteryScore = 90;
        lastQuizScore = 90;
        quizAttempts = 1;
        minutesSpent = 70;
      } else if (idx === 1) {
        completed = true;
        masteryScore = 80;
        lastQuizScore = 80;
        quizAttempts = 1;
        minutesSpent = 125;
      }
    }

    return {
      id: `${sprintId}-m${idx + 1}`,
      title: m.title,
      unit: m.unit,
      summary: m.summary,
      estimatedHours: m.estimatedHours,
      difficulty: m.difficulty,
      priority: m.priority,
      sessionType: m.sessionType,
      keyTerms: [...m.keyTerms],
      completed,
      masteryScore,
      quizAttempts,
      lastQuizScore,
      minutesSpent,
      studyGuide: guide,
    };
  });

  return {
    id: sprintId,
    courseTitle: overrides?.courseTitle?.trim() || preset.courseTitle,
    courseCode: (overrides?.courseCode?.trim() || preset.courseCode).toUpperCase(),
    examDate: overrides?.examDate || addDays(today, preset.defaultDaysOut),
    dailyHours: overrides?.dailyHours ?? preset.defaultDailyHours,
    focusMode: overrides?.focusMode ?? 'exam',
    source: 'sample',
    rawSyllabus: preset.rawSyllabus,
    createdAt: new Date().toISOString(),
    modules,
  };
}

export function createDefaultDemoWorkspace(): WorkspaceState {
  const dsaSprint = instantiatePresetSprint(SYLLABUS_PRESETS[0], { withSeededProgress: 'dsa' });
  const nowIso = new Date().toISOString();

  if (dsaSprint.modules[0]) {
    dsaSprint.modules[0].calibration = {
      status: 'proven',
      claimedConfidence: 85,
      demonstratedScore: 100,
      illusionScore: -15,
      testedAt: nowIso,
      source: 'sample',
      questionsCorrect: 3,
      totalQuestions: 3,
      summaryNote:
        'Strong transfer — you outperformed your own estimate by 15 points. Trust your grasp here and shift hours toward weaker chapters.',
    };
  }
  if (dsaSprint.modules[1]) {
    dsaSprint.modules[1].basePriority = 84;
    dsaSprint.modules[1].priority = 99;
    dsaSprint.modules[1].priorityReason =
      'Moved up (priority 84 → 99): claimed 85%, proved 33% (illusion +52).';
    dsaSprint.modules[1].calibration = {
      status: 'overconfident',
      claimedConfidence: 85,
      demonstratedScore: 33,
      illusionScore: 52,
      testedAt: nowIso,
      source: 'sample',
      questionsCorrect: 1,
      totalQuestions: 3,
      summaryNote:
        'Your confidence ran 52 points ahead of what you proved on unseen problems. Prioritizing this topic first closes your highest-risk exam blind spot.',
    };
  }
  if (dsaSprint.modules[2]) {
    dsaSprint.modules[2].calibration = {
      status: 'proven',
      claimedConfidence: 75,
      demonstratedScore: 83,
      illusionScore: -8,
      testedAt: nowIso,
      source: 'sample',
      questionsCorrect: 2.5,
      totalQuestions: 3,
      summaryNote:
        'Your confidence matches real performance on unseen application problems. Keep it warm with light revision before the exam.',
    };
  }
  if (dsaSprint.modules[4]) {
    dsaSprint.modules[4].priorityReason =
      'Shaky — claimed 45%, proved 50% (illusion −5). Keep in active practice.';
    dsaSprint.modules[4].calibration = {
      status: 'shaky',
      claimedConfidence: 45,
      demonstratedScore: 50,
      illusionScore: -5,
      testedAt: nowIso,
      source: 'sample',
      questionsCorrect: 1.5,
      totalQuestions: 3,
      summaryNote:
        'You estimated honestly — there is no major blind spot, but your working accuracy is still mid-range. Walk through a few worked edge cases before moving on.',
    };
  }

  const osSprint = instantiatePresetSprint(SYLLABUS_PRESETS[1], { withSeededProgress: 'os' });
  const mathSprint = instantiatePresetSprint(SYLLABUS_PRESETS[2], { withSeededProgress: false });
  if (mathSprint.modules[0]) {
    mathSprint.modules[0].completed = true;
    mathSprint.modules[0].masteryScore = 85;
    mathSprint.modules[0].lastQuizScore = 85;
    mathSprint.modules[0].quizAttempts = 1;
    mathSprint.modules[0].minutesSpent = 80;
  }
  const focusModule = dsaSprint.modules[1] ?? dsaSprint.modules[0];

  return {
    version: 1,
    sprints: [dsaSprint, osSprint, mathSprint],
    activeSprintId: dsaSprint.id,
    activeModuleId: focusModule?.id ?? null,
    mistakes: createSeededDemoMistakes(dsaSprint, osSprint),
    resolvedMistakesCount: 2,
  };
}

export function buildOfflineSprintFromSyllabus(params: {
  courseTitle: string;
  courseCode: string;
  rawSyllabus: string;
  examDate: string;
  dailyHours: number;
  focusMode: FocusMode;
}): CourseSprint {
  const normalizedInput = params.rawSyllabus.trim().toLowerCase();
  const matchedPreset = SYLLABUS_PRESETS.find(
    (p) => p.rawSyllabus.trim().toLowerCase() === normalizedInput,
  );
  if (matchedPreset) {
    const sprint = instantiatePresetSprint(matchedPreset, {
      courseTitle: params.courseTitle,
      courseCode: params.courseCode,
      examDate: params.examDate,
      dailyHours: params.dailyHours,
      focusMode: params.focusMode,
      withSeededProgress: false,
    });
    return { ...sprint, source: 'offline' };
  }

  const lines = params.rawSyllabus
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentUnit = 'Unit 1';
  const extracted: Array<{ unit: string; text: string }> = [];

  for (const line of lines) {
    const unitMatch = /^(unit|module|chapter|part|section)\s*[\dIVX]+\s*[:–—-]?\s*(.*)$/i.exec(line);
    if (unitMatch) {
      currentUnit = `${unitMatch[1][0].toUpperCase()}${unitMatch[1].slice(1).toLowerCase()} ${line.match(/[\dIVX]+/i)?.[0] ?? ''}`.trim();
      const rest = unitMatch[2]?.trim();
      if (rest && rest.length > 4) {
        extracted.push({ unit: currentUnit, text: rest });
      }
      continue;
    }

    const cleaned = line.replace(/^[-•*▪‣\d.)\s]+/, '').trim();
    if (cleaned.length < 4) continue;
    // Skip obvious single course title header line if it matches courseTitle
    if (params.courseTitle && cleaned.toLowerCase().includes(params.courseTitle.toLowerCase()) && cleaned.length < 70) {
      continue;
    }
    extracted.push({ unit: currentUnit, text: cleaned });
  }

  // Fallback split on semicolons/commas if pasted as one dense paragraph
  const items =
    extracted.length >= 2
      ? extracted
      : params.rawSyllabus
          .split(/[;,.]\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 5)
          .slice(0, 10)
          .map((text, idx) => ({ unit: `Unit ${Math.floor(idx / 2) + 1}`, text }));

  const sprintId = `sprint-offline-${Date.now().toString(36)}`;
  const hardHints = /theorem|proof|dynamic|eigen|jacobian|stokes|gauss|deadlock|virtual|paging|np-complete|reduction|optimization|fourier|laplace|compiler|fsm|avl|red-black|bellman|dijkstra/i;
  const easyHints = /intro|overview|basics|number system|definition|history|notation|types|syntax|fundamentals/i;
  const solveHints = /algorithm|numerical|solve|integral|matrix|equation|k-map|scheduling|sort|knapsack|probability|transform/i;
  const labHints = /proof|implementation|lab|design|circuit|trace|synchronization|semaphore/i;

  const baseModules: StudyModule[] = (items.length > 0 ? items : [{ unit: 'Unit 1', text: params.courseTitle || 'Core Syllabus Review' }])
    .slice(0, 12)
    .map((item, idx) => {
      const chunks = item.text.split(/[:–—]/);
      const rawTitle = (chunks[0] || item.text).trim();
      const title =
        rawTitle.length > 68 ? `${rawTitle.slice(0, 65).replace(/\s+\S*$/, '')}…` : rawTitle;
      const summary =
        chunks.length > 1
          ? `Cover ${chunks.slice(1).join(': ').trim().slice(0, 210)}.`
          : `Core concepts, definitions, and worked exam questions on ${title}.`;

      const difficulty: Difficulty = hardHints.test(item.text)
        ? 'Hard'
        : easyHints.test(item.text)
          ? 'Easy'
          : 'Medium';

      const estimatedHours = difficulty === 'Hard' ? 2.5 : difficulty === 'Easy' ? 1.5 : 2.0;
      const sessionType: SessionType = solveHints.test(item.text)
        ? 'Problem Solving'
        : labHints.test(item.text)
          ? 'Lab & Proof'
          : 'Concept';

      const focusBoost =
        params.focusMode === 'backlog' && difficulty === 'Medium'
          ? 7
          : params.focusMode === 'exam' && difficulty === 'Hard'
            ? 8
            : 0;
      const basePriority = difficulty === 'Hard' ? 88 : difficulty === 'Medium' ? 80 : 72;
      const priority = Math.min(98, Math.max(55, basePriority + focusBoost - (idx % 4) * 2));

      const keyTerms = item.text
        .split(/[,;&()–—:/]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3 && t.length <= 36)
        .slice(0, 4);

      return {
        id: `${sprintId}-m${idx + 1}`,
        title,
        unit: item.unit,
        summary,
        estimatedHours,
        difficulty,
        priority,
        sessionType,
        keyTerms: keyTerms.length > 0 ? keyTerms : [title],
        completed: false,
        masteryScore: null,
        quizAttempts: 0,
        lastQuizScore: null,
        minutesSpent: 0,
      };
    });

  return {
    id: sprintId,
    courseTitle: params.courseTitle.trim() || 'Custom Study Sprint',
    courseCode: (params.courseCode.trim() || 'PLAN').toUpperCase().slice(0, 16),
    examDate: params.examDate,
    dailyHours: params.dailyHours,
    focusMode: params.focusMode,
    source: 'offline',
    rawSyllabus: params.rawSyllabus.trim(),
    createdAt: new Date().toISOString(),
    modules: baseModules,
  };
}
