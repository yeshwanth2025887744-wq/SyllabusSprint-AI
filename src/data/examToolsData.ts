import type {
  CourseSprint,
  Difficulty,
  MistakeItem,
  PyqAnalysisResult,
  PyqMatch,
  RephrasedQuestion,
  StudyModule,
  VivaFinalReport,
} from '../types';
import { addDays, getModuleReadiness, toLocalDateString } from '../utils/scheduler';

export const SPACED_INTERVAL_DAYS: readonly [1, 3, 7] = [1, 3, 7];

export const SAMPLE_PYQ_PAPERS: Record<string, { label: string; text: string }> = {
  CS301: {
    label: 'CS301 Sample Papers (2023–2025)',
    text: `--- End-Semester Exam: Dec 2024 ---
Q1. Solve the recurrence T(n) = 4T(n/2) + n² using Master Theorem. [5 marks]
Q2. Insert 30, 10, 20, 40, 50, 25 into an initially empty AVL tree showing every balance factor and rotation. [10 marks]
Q3. Trace Dijkstra's shortest path algorithm from vertex A and prove why negative edge weights can break its greedy choice. [10 marks]
Q4. Fill the 0/1 Knapsack DP table for W = 7 with items (w,v): (1,1), (3,4), (4,5), (5,7) and backtrack the chosen subset. [10 marks]

--- End-Semester Exam: May 2024 ---
Q1. Construct a max-heap bottom-up for [12, 7, 15, 3, 22, 9, 18] and explain why Build-Heap runs in O(n). [6 marks]
Q2. Delete key 40 from the given AVL tree and explain why deletion may need O(log n) rotations. [8 marks]
Q3. Find the Longest Common Subsequence (LCS) of "AGGTA" and "GXTXA" using tabulation. [10 marks]
Q4. Run Kahn's topological sort algorithm on the given DAG and show how it detects a cycle. [6 marks]

--- End-Semester Exam: Dec 2023 ---
Q1. Find optimal parenthesization for Matrix Chain dimensions [10, 20, 30, 40, 30] using Dynamic Programming. [10 marks]
Q2. Run Bellman-Ford from source S to detect whether the directed graph contains a negative-weight cycle. [8 marks]
Q3. Differentiate P, NP, NP-Hard, and NP-Complete; explain why 3-SAT reduces to Clique (direction of reduction). [6 marks]
Q4. Derive the minimum number of nodes in an AVL tree of height h = 5. [5 marks]`,
  },
  CS304: {
    label: 'CS304 Sample Papers (2023–2025)',
    text: `--- End-Semester Exam: Dec 2024 ---
Q1. Draw Gantt charts for SRTF and Round Robin (q = 3 ms) and compute average TAT and WT. [10 marks]
Q2. Given Allocation, Max, and Available matrices, compute Need and test whether request P1(1,0,2) leaves the system safe using Banker's Algorithm. [10 marks]
Q3. A 32-bit virtual space uses 4 KB pages with TLB hit ratio 0.92, TLB = 10 ns, RAM = 100 ns. Compute page table size and EMAT. [10 marks]

--- End-Semester Exam: May 2024 ---
Q1. Solve the Bounded-Buffer Producer-Consumer problem using counting semaphores and binary mutex. [8 marks]
Q2. Compare FIFO, Optimal, and LRU page replacement on reference string 7,0,1,2,0,3,0,4,2,3,0,3,2 (3 frames) and note Belady's anomaly. [10 marks]
Q3. State Coffman's four necessary deadlock conditions; prove why single-instance RAG cycle is necessary and sufficient. [7 marks]
Q4. Calculate EMAT for a 2-level paging machine with 85% TLB hit rate. [8 marks]`,
  },
  MA201: {
    label: 'MA201 Sample Papers (2023–2025)',
    text: `--- End-Semester Exam: Dec 2024 ---
Q1. Find eigenvalues and eigenvectors of A = [[2, -1, 1], [-1, 2, -1], [1, -1, 2]] and verify trace & determinant identities. [10 marks]
Q2. Verify Cayley-Hamilton theorem for a 3×3 matrix and hence compute A⁻¹ and A⁴. [10 marks]
Q3. Solve y″ + 4y′ + 3y = e^(−t), y(0) = 1, y′(0) = 0 using Laplace transforms. [10 marks]

--- End-Semester Exam: May 2024 ---
Q1. Change the order of integration and evaluate ∫₀¹ ∫ₓ^√x (x² + y²) dy dx. [10 marks]
Q2. Find local maxima, minima, and saddle points of f(x, y) = x³ + y³ − 3axy using rt − s² test. [8 marks]
Q3. Find inverse Laplace transform of (s + 2) / (s² + 4s + 13) and e^(−3s) / s³. [8 marks]
Q4. Verify Cayley-Hamilton and express A⁵ as a quadratic polynomial in A. [8 marks]`,
  },
};

export const SAMPLE_VIVA_SNIPPETS: Array<{
  id: string;
  label: string;
  courseHint: string;
  topicTitle: string;
  code: string;
}> = [
  {
    id: 'dijkstra',
    label: 'Dijkstra with Min-Heap (Lab 7)',
    courseHint: 'CS301',
    topicTitle: 'Dijkstra’s Shortest Path using Priority Queue',
    code: `import heapq

def dijkstra(adj, src):
    dist = {u: float('inf') for u in adj}
    dist[src] = 0
    pq = [(0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue  # lazy deletion of stale entry
        for v, w in adj[u]:
            if dist[u] + w < dist[v]:
                dist[v] = dist[u] + w
                heapq.heappush(pq, (dist[v], v))
    return dist`,
  },
  {
    id: 'avl',
    label: 'AVL Right Rotation (Lab 4)',
    courseHint: 'CS301',
    topicTitle: 'AVL Tree Balancing & Right Rotation',
    code: `Node* rightRotate(Node* y) {
    Node* x = y->left;
    Node* T2 = x->right;
    x->right = y;
    y->left = T2;
    y->height = 1 + max(h(y->left), h(y->right));
    x->height = 1 + max(h(x->left), h(x->right));
    return x;
}`,
  },
  {
    id: 'banker',
    label: 'Banker’s Safety Check (OS Lab 5)',
    courseHint: 'CS304',
    topicTitle: 'Deadlock Avoidance via Banker’s Algorithm',
    code: `while (count < n) {
    bool found = false;
    for (int i = 0; i < n; i++) {
        if (!finish[i] && canSatisfy(need[i], work, m)) {
            for (int j = 0; j < m; j++) work[j] += alloc[i][j];
            safeSeq[count++] = i;
            finish[i] = true;
            found = true;
        }
    }
    if (!found) return false; // unsafe state
}`,
  },
];

export function createSeededDemoMistakes(dsaSprint: CourseSprint, osSprint?: CourseSprint): MistakeItem[] {
  const today = toLocalDateString();
  const items: MistakeItem[] = [];
  const avlMod = dsaSprint.modules[1];
  const spMod = dsaSprint.modules[5];

  if (avlMod) {
    items.push({
      id: 'mistake-seed-avl',
      sprintId: dsaSprint.id,
      courseCode: dsaSprint.courseCode,
      moduleId: avlMod.id,
      moduleTitle: avlMod.title,
      originalPrompt:
        'Insert keys 30, 10, 20 in order into an empty AVL tree. Which rotation restores balance and what is the new root?',
      correctSummary: 'LR double rotation; new root is 20.',
      explanation:
        '10 goes left of 30 and 20 goes right of 10 (Left-Right bend at 30). Rotate left on child 10 first, then right on ancestor 30 so 20 becomes root.',
      userAttempt: 'Single Right rotation; root 10',
      stageIndex: 0,
      consecutiveCorrect: 1,
      nextReviewDate: today, // Due right now for demo!
      createdAt: addDays(today, -1),
    });
  }

  if (spMod) {
    items.push({
      id: 'mistake-seed-dijkstra',
      sprintId: dsaSprint.id,
      courseCode: dsaSprint.courseCode,
      moduleId: spMod.id,
      moduleTitle: spMod.title,
      originalPrompt:
        'If you add +10 to every edge weight in a connected graph, do shortest paths or the Minimum Spanning Tree stay unchanged?',
      correctSummary: 'MST remains unchanged; shortest paths may change.',
      explanation:
        'Every spanning tree has exactly V − 1 edges so all total weights shift identically by +10(V − 1). Shortest paths differ in hop count, penalizing longer-hop detours.',
      userAttempt: 'Both shortest paths and MST remain unchanged',
      stageIndex: 0,
      consecutiveCorrect: 0,
      nextReviewDate: today,
      createdAt: addDays(today, -1),
    });
  }

  const schedMod = osSprint?.modules[1];
  if (osSprint && schedMod) {
    items.push({
      id: 'mistake-seed-os',
      sprintId: osSprint.id,
      courseCode: osSprint.courseCode,
      moduleId: schedMod.id,
      moduleTitle: schedMod.title,
      originalPrompt:
        'Which scheduling algorithm is provably optimal for minimizing average waiting time when processes have distinct arrival times?',
      correctSummary: 'SRTF (Preemptive Shortest Job First).',
      explanation:
        'Shortest Remaining Time First always dispatches the process closest to finishing, shifting completion times as early as possible.',
      userAttempt: 'Round Robin (q = 2)',
      stageIndex: 1,
      consecutiveCorrect: 1,
      nextReviewDate: addDays(today, 2),
      createdAt: addDays(today, -2),
    });
  }

  return items;
}

export type OneNightBucket = 'study' | 'skim' | 'skip';

export interface OneNightItem {
  module: StudyModule;
  bucket: OneNightBucket;
  allocatedHours: number;
  readiness: number;
  roiScore: number;
  weightSharePct: number;
  reason: string;
}

export interface TimelineSlot {
  id: string;
  startMinute: number;
  endMinute: number;
  kind: 'study' | 'skim' | 'break';
  title: string;
  subtitle: string;
  moduleId?: string;
}

export interface OneNightPlan {
  hoursLeft: number;
  studyItems: OneNightItem[];
  skimItems: OneNightItem[];
  skipItems: OneNightItem[];
  slots: TimelineSlot[];
  totalActiveMinutes: number;
  totalBreakMinutes: number;
  projectedCoveragePct: number;
  baselineCoveragePct: number;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'using', 'find', 'show', 'explain',
  'what', 'why', 'how', 'give', 'given', 'write', 'marks', 'mark', 'exam', 'paper', 'unit', 'solve',
  'also', 'when', 'where', 'which', 'their', 'does', 'then', 'than', 'only', 'both', 'each',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

export function analyzePastPapersOffline(modules: StudyModule[], rawPapers: string): PyqAnalysisResult {
  const lines = rawPapers
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let currentPaper = 'Past paper';
  const matches: PyqMatch[] = [];
  const counts = new Map<string, { freq: number; marks: number }>();

  const modTokens = modules.map((m) => ({
    mod: m,
    tokens: new Set(tokenize(`${m.title} ${m.summary} ${m.keyTerms.join(' ')}`)),
  }));

  for (const line of lines) {
    if (/^[-=*#]*\s*(end|mid|sem|dec|may|jun|nov|apr|jan|gate|paper|year|20\d{2})/i.test(line) && !/^Q\d/i.test(line)) {
      currentPaper = line.replace(/^[-=*#\s]+|[-=*#\s]+$/g, '').slice(0, 32) || currentPaper;
      continue;
    }
    if (line.length < 14) continue;

    const marksMatch = /[\[(]\s*(\d{1,2})\s*(?:marks?|m)\s*[\])]/i.exec(line);
    const marks = marksMatch ? Math.min(25, Math.max(1, Number(marksMatch[1]))) : 6;
    const cleaned = line.replace(/[\[(]\s*\d{1,2}\s*(?:marks?|m)\s*[\])]/gi, '').trim();
    const qTokens = tokenize(cleaned);

    let bestMod: StudyModule | null = null;
    let bestScore = 0;

    for (const entry of modTokens) {
      let score = 0;
      for (const t of qTokens) {
        if (entry.tokens.has(t)) score += t.length >= 5 ? 2 : 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestMod = entry.mod;
      }
    }

    const matched = bestScore >= 2 ? bestMod : null;
    if (matched) {
      const curr = counts.get(matched.id) ?? { freq: 0, marks: 0 };
      curr.freq += 1;
      curr.marks += marks;
      counts.set(matched.id, curr);
    }

    matches.push({
      questionSnippet: cleaned.slice(0, 175),
      paperLabel: currentPaper,
      marks,
      moduleId: matched?.id ?? null,
      moduleTitle: matched?.title ?? 'Unmatched / General',
    });
  }

  const totalMarksAnalyzed = matches.reduce((s, m) => s + (m.moduleId ? m.marks : 0), 0);
  const totalQuestionsMatched = matches.filter((m) => m.moduleId !== null).length;

  const recommendations = modules
    .map((mod) => {
      const hit = counts.get(mod.id) ?? { freq: 0, marks: 0 };
      const share = totalMarksAnalyzed > 0 ? hit.marks / totalMarksAnalyzed : 0;
      const suggested =
        hit.freq > 0
          ? Math.min(99, Math.max(60, Math.max(mod.priority, 68) + Math.round(hit.freq * 3 + share * 26)))
          : Math.max(45, mod.priority - 4);
      const reason =
        hit.freq > 0
          ? `Matched ${hit.freq}× locally (${hit.marks} marks, ${Math.round(share * 100)}% of matched paper weight).`
          : 'No keyword match found in pasted papers; slightly lowered so repeated topics come first.';
      return {
        moduleId: mod.id,
        moduleTitle: mod.title,
        unit: mod.unit,
        previousPriority: mod.priority,
        suggestedPriority: suggested,
        frequency: hit.freq,
        totalMarks: hit.marks,
        reason,
      };
    })
    .sort((a, b) => b.totalMarks - a.totalMarks || b.frequency - a.frequency || b.suggestedPriority - a.suggestedPriority);

  return {
    source: 'offline',
    paperSummary: `Offline matcher linked ${totalQuestionsMatched} of ${matches.length} question lines (${totalMarksAnalyzed} marks) across ${counts.size} modules.`,
    totalQuestionsMatched,
    totalMarksAnalyzed,
    matches,
    recommendations,
  };
}

export function buildOneNightPlan(
  sprint: CourseSprint,
  hoursLeft: number,
  cadence: '50-10' | '35-5',
  overrides: Record<string, OneNightBucket>,
): OneNightPlan {
  const studyChunkMin = cadence === '50-10' ? 50 : 35;
  const breakChunkMin = cadence === '50-10' ? 10 : 5;
  const totalBudgetMin = Math.max(60, Math.round(hoursLeft * 60));
  // Effective active minutes after accounting for short rest breaks
  const ratio = studyChunkMin / (studyChunkMin + breakChunkMin);
  const activeBudgetHrs = Math.round(((totalBudgetMin * ratio) / 60) * 4) / 4;

  const weights = sprint.modules.map((m) => m.priority + (m.pyqMarks ? Math.min(35, m.pyqMarks) : 0));
  const totalCourseWeight = weights.reduce((a, b) => a + b, 0) || 1;

  const difficultyFactor: Record<Difficulty, number> = { Easy: 0.72, Medium: 0.82, Hard: 0.9 };
  const skimHours = 0.35; // ~20 min cram sheet + quick recall check

  const scored = sprint.modules.map((mod, idx) => {
    const readiness = getModuleReadiness(mod);
    const weight = weights[idx];
    const weightSharePct = Math.round((weight / totalCourseWeight) * 100);
    const gap = Math.max(0.08, (100 - readiness) / 100);
    // Compressed exam-night deep pass takes slightly less time than calm semester study
    const studyHrs = Math.max(0.75, Math.min(2.5, Math.round(mod.estimatedHours * difficultyFactor[mod.difficulty] * 4) / 4));
    const roiScore = Math.round(((weight * gap) / studyHrs) * 10) / 10;
    return { mod, readiness, weight, weightSharePct, studyHrs, roiScore };
  });

  // Sort unfinished high-ROI topics first; already mastered topics default to skim/skip quickly
  const sorted = [...scored].sort((a, b) => {
    if (a.mod.completed !== b.mod.completed) return a.mod.completed ? 1 : -1;
    return b.roiScore - a.roiScore;
  });

  let remainingHrs = activeBudgetHrs;
  const items: OneNightItem[] = [];

  for (const entry of sorted) {
    const manual = overrides[entry.mod.id];
    let bucket: OneNightBucket;
    let allocatedHours = 0;
    let reason = '';

    if (manual) {
      bucket = manual;
      allocatedHours = manual === 'study' ? entry.studyHrs : manual === 'skim' ? skimHours : 0;
      reason = 'Pinned manually by you.';
    } else if (entry.mod.completed && entry.readiness >= 85) {
      if (remainingHrs >= skimHours && entry.mod.priority >= 88) {
        bucket = 'skim';
        allocatedHours = skimHours;
        reason = 'Already mastered — quick 20m cram refresh protects high-weight marks.';
      } else {
        bucket = 'skip';
        allocatedHours = 0;
        reason = `Already at ${entry.readiness}% mastery — protect tonight’s hours for weaker gaps.`;
      }
    } else if (remainingHrs >= entry.studyHrs) {
      bucket = 'study';
      allocatedHours = entry.studyHrs;
      reason = entry.mod.pyqFrequency
        ? `High ROI: asked ${entry.mod.pyqFrequency}× in past papers, currently ${entry.readiness}% ready.`
        : `High marks-per-hour return (Priority ${entry.mod.priority}, currently ${entry.readiness}% ready).`;
    } else if (remainingHrs >= skimHours) {
      bucket = 'skim';
      allocatedHours = skimHours;
      reason = 'Not enough time for a full pass — grab formulas & 60s cram bullets for partial credit.';
    } else {
      bucket = 'skip';
      allocatedHours = 0;
      reason = `Lower ROI per hour vs. above topics; skipping frees ${entry.studyHrs.toFixed(1)} hrs.`;
    }

    if (!manual) {
      remainingHrs = Math.max(0, Math.round((remainingHrs - allocatedHours) * 100) / 100);
    }

    items.push({
      module: entry.mod,
      bucket,
      allocatedHours,
      readiness: entry.readiness,
      roiScore: entry.roiScore,
      weightSharePct: entry.weightSharePct,
      reason,
    });
  }

  const studyItems = items.filter((i) => i.bucket === 'study');
  const skimItems = items.filter((i) => i.bucket === 'skim');
  const skipItems = items.filter((i) => i.bucket === 'skip');

  // Build sequential timed slots starting from +00:00 with interleaved short breaks
  const slots: TimelineSlot[] = [];
  let cursor = 0;
  let sinceBreak = 0;
  let totalActiveMinutes = 0;
  let totalBreakMinutes = 0;

  const queue = [...studyItems, ...skimItems];
  for (const item of queue) {
    let minsLeft = Math.max(15, Math.round(item.allocatedHours * 60));
    let part = 1;
    const needsSplit = item.bucket === 'study' && minsLeft > studyChunkMin + 10;

    while (minsLeft > 0) {
      const room = studyChunkMin - sinceBreak;
      const slice = room >= 15 ? Math.min(minsLeft, room) : Math.min(minsLeft, studyChunkMin);
      slots.push({
        id: `slot-${item.module.id}-${part}-${cursor}`,
        startMinute: cursor,
        endMinute: cursor + slice,
        kind: item.bucket === 'study' ? 'study' : 'skim',
        title: item.module.title,
        subtitle:
          item.bucket === 'skim'
            ? `${item.module.unit} · 60s cram sheet & key formulas`
            : `${item.module.unit} · Deep pass + recall quiz${needsSplit ? ` (block ${part})` : ''}`,
        moduleId: item.module.id,
      });
      cursor += slice;
      sinceBreak += slice;
      totalActiveMinutes += slice;
      minsLeft -= slice;
      part += 1;

      const moreWorkRemains = minsLeft > 0 || item !== queue[queue.length - 1];
      if (sinceBreak >= studyChunkMin && moreWorkRemains) {
        slots.push({
          id: `break-${cursor}`,
          startMinute: cursor,
          endMinute: cursor + breakChunkMin,
          kind: 'break',
          title: `Short break (${breakChunkMin} min)`,
          subtitle: 'Step away from the screen, drink water, stretch your neck.',
        });
        cursor += breakChunkMin;
        totalBreakMinutes += breakChunkMin;
        sinceBreak = 0;
      }
    }
  }

  // Baseline & projected exam-weight readiness estimate
  const baselineSum = scored.reduce((s, e) => s + e.weight * (e.readiness / 100), 0);
  const projectedSum = items.reduce((s, item) => {
    const mIdx = sprint.modules.findIndex((m) => m.id === item.module.id);
    const modWeight = mIdx >= 0 ? weights[mIdx] : 80;
    const lifted =
      item.bucket === 'study'
        ? Math.max(item.readiness, 84)
        : item.bucket === 'skim'
          ? Math.max(item.readiness, Math.min(62, item.readiness + 28))
          : item.readiness;
    return s + modWeight * (lifted / 100);
  }, 0);

  return {
    hoursLeft,
    studyItems,
    skimItems,
    skipItems,
    slots,
    totalActiveMinutes,
    totalBreakMinutes,
    baselineCoveragePct: Math.round((baselineSum / totalCourseWeight) * 100),
    projectedCoveragePct: Math.min(100, Math.round((projectedSum / totalCourseWeight) * 100)),
  };
}

export function buildOfflineRephrase(mistake: MistakeItem): RephrasedQuestion {
  return {
    source: 'offline',
    conceptTag: mistake.moduleTitle,
    prompt: `[Original card — offline review] ${mistake.originalPrompt}`,
    options: [
      mistake.correctSummary,
      mistake.userAttempt && mistake.userAttempt !== mistake.correctSummary
        ? mistake.userAttempt
        : 'None of the stated preconditions apply',
      'Always runs in constant time regardless of input',
      'Skip invariant verification during the trace',
    ],
    correctIndex: 0,
    explanation: mistake.explanation,
  };
}

export const OFFLINE_VIVA_QUESTIONS: Array<{ angle: string; build: (topic: string) => string }> = [
  {
    angle: 'Design choice & intuition',
    build: (topic) => `In your own words, why do we use ${topic} here instead of a simpler brute-force approach?`,
  },
  {
    angle: 'Edge-case probe',
    build: (topic) => `Suppose I feed an extreme or degenerate input (empty, duplicate keys, or negative values) to ${topic}. What breaks first, and how would you guard against it?`,
  },
  {
    angle: 'What-if twist',
    build: (topic) => `For ${topic}, what changes in time or space complexity if the input size scales up by 100× or becomes read-heavy instead of write-heavy?`,
  },
  {
    angle: 'Verification & tracing',
    build: (topic) => `How would you quickly prove or sanity-check on paper that your step-by-step output for ${topic} is correct?`,
  },
];

export function buildOfflineVivaReport(topicTitle: string, studentAnswers: string[]): VivaFinalReport {
  const avgWords =
    studentAnswers.length > 0
      ? Math.round(studentAnswers.reduce((s, a) => s + a.trim().split(/\s+/).filter(Boolean).length, 0) / studentAnswers.length)
      : 0;
  const base = avgWords >= 28 ? 8 : avgWords >= 14 ? 7 : 5;
  return {
    overallScore: base,
    maxScore: 10,
    summary: `Offline practice transcript completed for ${topicTitle} (${studentAnswers.length} replies recorded, averaging ${avgWords} words). Retry with live Gemini when connected for deep technical fact-checking.`,
    rubric: [
      { criterion: 'Core intuition', score: base, maxScore: 10, note: 'Check that your opening sentence states the exact invariant before naming steps.' },
      { criterion: 'Edge cases & bounds', score: Math.max(4, base - 1), maxScore: 10, note: 'Always name one explicit failure case (empty input, negative edge, or overflow).' },
      { criterion: 'Trade-off reasoning', score: base, maxScore: 10, note: 'Compare time and auxiliary space directly against one alternative structure.' },
    ],
    improvements: [
      `State the exact precondition that makes ${topicTitle} valid in your first 10 seconds.`,
      'Give a tiny 3-element counterexample when defending an edge-case answer.',
      'Conclude complexity answers by naming auxiliary space alongside Big-O time.',
    ],
    idealTakeaway: 'Examiners reward crisp "invariant → edge case → trade-off" answers over memorized textbook paragraphs.',
  };
}
