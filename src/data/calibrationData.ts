import type { CalibrationStatus, ProveQuestion, StudyModule, TopicCalibration } from '../types';

export interface CalibrationClassification {
  status: Exclude<CalibrationStatus, 'untested'>;
  illusionScore: number;
  label: string;
  summary: string;
}

export interface PriorityAdjustment {
  previousPriority: number;
  newPriority: number;
  basePriority: number;
  movedUp: boolean;
  reopened: boolean;
  reason: string;
}

export function formatIllusionScore(score: number): string {
  const rounded = Math.round(score);
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  return '0';
}

export function confidenceAnchorLabel(value: number): { title: string; hint: string } {
  if (value <= 15) {
    return { title: 'Guessing', hint: 'I barely recognize the topic and would rely on luck.' };
  }
  if (value <= 35) {
    return { title: 'Vague recall', hint: 'I know the main terms, but I get stuck setting up problems.' };
  }
  if (value <= 55) {
    return { title: 'Familiar from class', hint: 'I can follow solved notes, though fresh twists slow me down.' };
  }
  if (value <= 75) {
    return { title: 'Comfortable on standard work', hint: 'I can solve typical exam questions without peeking.' };
  }
  if (value <= 90) {
    return { title: 'Strong under pressure', hint: 'I expect to handle unseen edge cases and spot flaws quickly.' };
  }
  return { title: 'Could teach this cold', hint: 'I am ready for tricky traces, counterexamples, and debugging.' };
}

export function classifyCalibration(
  claimedConfidence: number,
  demonstratedScore: number,
): CalibrationClassification {
  const claimed = Math.max(0, Math.min(100, Math.round(claimedConfidence)));
  const demonstrated = Math.max(0, Math.min(100, Math.round(demonstratedScore)));
  const illusionScore = claimed - demonstrated;

  if (illusionScore >= 20 || (claimed >= 60 && demonstrated < 55 && illusionScore >= 15)) {
    return {
      status: 'overconfident',
      illusionScore,
      label: 'Overconfident',
      summary: `Your confidence ran ${illusionScore} points ahead of what you proved on unseen problems. Prioritizing this topic first closes your highest-risk exam blind spot.`,
    };
  }

  if (demonstrated >= 70) {
    return {
      status: 'proven',
      illusionScore,
      label: 'Proven',
      summary:
        illusionScore <= -15
          ? `Strong transfer — you outperformed your own estimate by ${Math.abs(illusionScore)} points. Trust your grasp here and shift hours toward weaker chapters.`
          : 'Your confidence matches real performance on unseen application problems. Keep it warm with light revision before the exam.',
    };
  }

  return {
    status: 'shaky',
    illusionScore,
    label: 'Shaky',
    summary:
      'You estimated honestly — there is no major blind spot, but your working accuracy is still mid-range. Walk through a few worked edge cases before moving on.',
  };
}

export function computeCalibrationPriorityUpdate(
  mod: StudyModule,
  calibration: TopicCalibration,
): PriorityAdjustment {
  const previousPriority = mod.priority;
  const basePriority = mod.basePriority ?? mod.priority;
  const illusionText = formatIllusionScore(calibration.illusionScore);

  if (calibration.status === 'overconfident') {
    const boost = Math.min(22, Math.max(8, Math.round(calibration.illusionScore * 0.35)));
    const newPriority = Math.min(99, Math.max(92, previousPriority + boost));
    const reopened = mod.completed;
    const priorityPhrase =
      newPriority > previousPriority
        ? `Moved up (priority ${previousPriority} → ${newPriority})`
        : `Pinned to top of queue (priority ${newPriority})`;
    const reopenPhrase = reopened ? ' Reopened from completed so it returns to Today’s schedule.' : '';
    return {
      previousPriority,
      newPriority,
      basePriority,
      movedUp: true,
      reopened,
      reason: `${priorityPhrase}: claimed ${calibration.claimedConfidence}%, proved ${calibration.demonstratedScore}% (illusion ${illusionText}).${reopenPhrase}`,
    };
  }

  if (calibration.status === 'proven') {
    const wasOverconfident = mod.calibration?.status === 'overconfident';
    const newPriority = wasOverconfident ? Math.min(previousPriority, basePriority) : previousPriority;
    return {
      previousPriority,
      newPriority,
      basePriority,
      movedUp: false,
      reopened: false,
      reason: `Proven (${calibration.demonstratedScore}% vs ${calibration.claimedConfidence}% claimed, illusion ${illusionText}).`,
    };
  }

  const newPriority = previousPriority;
  return {
    previousPriority,
    newPriority,
    basePriority,
    movedUp: false,
    reopened: false,
    reason: `Shaky — claimed ${calibration.claimedConfidence}%, proved ${calibration.demonstratedScore}% (illusion ${illusionText}). Keep in active practice.`,
  };
}

export const CALIBRATION_STATUS_META: Record<
  CalibrationStatus,
  {
    label: string;
    shortHint: string;
    cardClass: string;
    activeRingClass: string;
    textClass: string;
    mutedClass: string;
  }
> = {
  overconfident: {
    label: 'Overconfident',
    shortHint: 'Moved up in study plan',
    cardClass: 'border-[#FECACA] bg-[#FEF2F2] hover:border-[#F87171]',
    activeRingClass: 'ring-2 ring-[#B91C1C] ring-offset-1',
    textClass: 'text-[#991B1B]',
    mutedClass: 'text-[#7F1D1D]/80',
  },
  shaky: {
    label: 'Shaky',
    shortHint: 'Honest gap · needs practice',
    cardClass: 'border-[#FEDF89] bg-[#FFFAEB] hover:border-[#F59E0B]',
    activeRingClass: 'ring-2 ring-[#B45309] ring-offset-1',
    textClass: 'text-[#92400E]',
    mutedClass: 'text-[#78350F]/80',
  },
  proven: {
    label: 'Proven',
    shortHint: 'Verified on unseen tasks',
    cardClass: 'border-[#A6F4C5] bg-[#ECFDF3] hover:border-[#34D399]',
    activeRingClass: 'ring-2 ring-[#047857] ring-offset-1',
    textClass: 'text-[#065F46]',
    mutedClass: 'text-[#065F46]/80',
  },
  untested: {
    label: 'Untested',
    shortHint: 'Click to claim & prove',
    cardClass: 'border-[#E4E7EC] bg-[#F8FAFC] hover:border-[#98A2B3] hover:bg-white',
    activeRingClass: 'ring-2 ring-[#1D4ED8] ring-offset-1',
    textClass: 'text-[#475467]',
    mutedClass: 'text-[#667085]',
  },
};

export interface SampleProveEntry {
  key: string;
  label: string;
  match: RegExp;
  questions: ProveQuestion[];
}

export const SAMPLE_PROVE_SETS: SampleProveEntry[] = [
  {
    key: 'avl',
    label: 'AVL Trees & Balancing Rotations',
    match: /\bavl\b|balancing rotation/i,
    questions: [
      {
        id: 'sample-avl-1',
        type: 'mcq',
        skillTested: 'Concrete rotation trace',
        scenario:
          'You insert the keys 40, 20, 60, 10, 30, and finally 25 into an initially empty AVL tree (balance factor = height(left) − height(right)).',
        prompt:
          'Immediately after inserting 25, which node is the lowest unbalanced ancestor, what rotation is triggered, and which key becomes the new root of that subtree?',
        options: [
          'Node 20 · RL rotation · key 25 becomes the new subtree root',
          'Node 40 · LR rotation · key 30 becomes the new root',
          'Node 40 · LR rotation · key 25 becomes the new root',
          'Node 40 · LL single right rotation · key 20 becomes the new root',
        ],
        correctIndex: 1,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'After inserting 25 under 30.left, heights are: 25(1), 30(2, bf +1), 10(1), 20(3, bf −1), 60(1), and 40(4, bf +2). So 40 is the lowest unbalanced node (bf +2) with a right-heavy left child 20 (bf −1) — an LR double rotation. Left-rotating 20 promotes 30 (handing 25 to 20.right); right-rotating 40 makes 30 the new root. Many students skip recomputing 20’s balance factor or assume the newly inserted key 25 always rises to the top.',
      },
      {
        id: 'sample-avl-2',
        type: 'mcq',
        skillTested: 'Deletion vs insertion bound',
        scenario:
          'A hostel friend claims: “Just like insertion, deleting a key from a 10,000-node AVL tree needs at most one single or double rotation to restore balance across the entire tree.”',
        prompt: 'Is your friend right when deleting a leaf from a sparsely packed (Fibonacci) AVL tree?',
        options: [
          'Yes — one single or double rotation always restores the deleted subtree’s original height.',
          'Yes — at most two rotations are ever needed, once at the parent and once at the root.',
          'No — rotating after deletion can shrink that subtree’s height by 1, cascading up to O(log n) rotations toward the root.',
          'No — AVL deletion can require O(n) rotations in the worst case unless lazy tombstones are used.',
        ],
        correctIndex: 2,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'On insertion, fixing the first node with |bf| = 2 restores its pre-insertion height, so ancestors never notice. On deletion, a rotation fixes local balance but often leaves that subtree 1 level shorter than before — forcing balance checks and potential rotations all the way up the root path, which is O(log n) in the worst case.',
      },
      {
        id: 'sample-avl-3',
        type: 'short',
        skillTested: 'Height propagation rule',
        scenario:
          'During AVL deletion, removing a key from node X’s left subtree shrinks height(left) from 2 to 1 while height(right) remains 1, changing X’s balance factor from +1 to 0.',
        prompt:
          'Should your delete function stop unwinding at node X, or keep propagating balance checks up to X’s parent? Explain why this is the opposite of insertion.',
        options: [],
        correctIndex: 0,
        modelAnswer:
          'It must continue propagating upward to X’s parent. Changing balance factor from +1 to 0 dropped X’s overall subtree height from 3 to 2, which alters the parent’s balance factor. Deletion stops only when bf moves from 0 to ±1 (height unchanged) — the exact reverse of insertion, which stops when bf becomes 0.',
        expectedPoints: ['continue', 'height', 'shrank', 'parent', '0 to'],
        explanation:
          'The real stopping condition for both insertion and deletion is “did this subtree’s height stay the same?” — memorizing “stop at bf = 0” only works for insertion and silently breaks AVL deletion.',
      },
    ],
  },
  {
    key: 'shortest-paths',
    label: 'Shortest Paths: Dijkstra & Bellman-Ford',
    match: /dijkstra|bellman|shortest path/i,
    questions: [
      {
        id: 'sample-sp-1',
        type: 'mcq',
        skillTested: 'Broken shortcut check',
        scenario:
          'A directed graph has no negative cycles, but its smallest edge weight is −4. To avoid Bellman-Ford’s O(VE) runtime, a teammate adds +4 to every edge weight and runs standard Dijkstra.',
        prompt: 'Why can this uniform shift produce the wrong shortest path between S and T?',
        options: [
          'Adding +4 creates zero-weight edges, which causes Dijkstra’s min-heap to loop forever.',
          'A path with k edges increases in cost by 4k, unfairly penalizing cheaper paths that use more hops.',
          'Uniform shifting only breaks undirected graphs; it preserves shortest paths on directed graphs.',
          'It invalidates the triangle inequality even when all shifted weights are strictly positive.',
        ],
        correctIndex: 1,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'Consider S → T with weight 5 (1 edge) vs S → A → B → T with weights 2 + (−4) + 5 = 3 (3 edges). Adding +4 turns the 1-edge path into 9, and the 3-edge path into 6 + 0 + 9 = 15 — flipping the winner. Reweighting safely requires node potentials (Johnson’s algorithm), where intermediate terms telescope.',
      },
      {
        id: 'sample-sp-2',
        type: 'mcq',
        skillTested: 'Counterexample trace',
        scenario:
          'In a directed weighted graph from source S, the edges are: S → A (4), S → B (6), B → A (−3), and A → T (2). Standard Dijkstra permanently locks a vertex the first time it is popped from the min-heap.',
        prompt: 'What distance does standard Dijkstra output for T, compared with the true shortest distance?',
        options: [
          'Dijkstra outputs 5; true shortest distance is 5.',
          'Dijkstra outputs 6; true shortest distance is 5.',
          'Dijkstra outputs 8; true shortest distance is 6.',
          'Dijkstra enters an infinite loop toggling between A and B.',
        ],
        correctIndex: 1,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'Dijkstra pops S(0) and sets A = 4, B = 6. Next it pops A(4) because 4 < 6, locks A permanently, and sets T = 6. When B(6) is popped later, the shorter path S → B → A = 3 is ignored because A was already finalized. The true path S → B → A → T costs 6 − 3 + 2 = 5.',
      },
      {
        id: 'sample-sp-3',
        type: 'short',
        skillTested: 'Reachability edge case',
        scenario:
          'After running |V| − 1 passes of Bellman-Ford from source S, you run one extra pass and observe that edge (u, v) still relaxes.',
        prompt:
          'Does this guarantee that the shortest path from S to a specific destination node T is −∞? Justify your answer briefly.',
        options: [],
        correctIndex: 0,
        modelAnswer:
          'No. A relaxation on the |V|-th pass only proves that some negative-weight cycle is reachable from S. If T lies on a separate branch that cannot be reached from that negative cycle, the shortest path from S to T remains finite and unaffected.',
        expectedPoints: ['no', 'reachable', 'separate', 'finite'],
        explanation:
          'Students frequently read “relaxation on pass |V|” as “all distances are invalid.” To test whether a specific target T drops to −∞, verify reachability from the relaxed edge’s vertex v to T (via BFS/DFS).',
      },
    ],
  },
  {
    key: 'dp',
    label: 'Dynamic Programming: Knapsack, LCS & MCM',
    match: /dynamic programming|knapsack|\blcs\b|matrix chain/i,
    questions: [
      {
        id: 'sample-dp-1',
        type: 'mcq',
        skillTested: 'Loop-order bug diagnosis',
        scenario:
          'While optimizing 0/1 Knapsack to O(W) space using a single array dp[0..W], a student writes the inner loop forward: for (w = wt[i]; w <= W; w++) dp[w] = max(dp[w], val[i] + dp[w − wt[i]]).',
        prompt: 'What subtle bug does iterating capacity w forward introduce?',
        options: [
          'It reads out-of-bounds indices whenever wt[i] exceeds W / 2.',
          'It skips every item whose weight is smaller than the previous item’s weight.',
          'It allows the same item i to be picked multiple times, solving Unbounded Knapsack instead.',
          'It produces the exact same answer as iterating backward because max is commutative.',
        ],
        correctIndex: 2,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'Moving left-to-right overwrites dp[w − wt[i]] using row i before dp[w] reads it. Thus dp[w] can include item i on top of a state that already included item i. Sweeping w backward from W down to wt[i] guarantees dp[w − wt[i]] still holds the previous row (i − 1).',
      },
      {
        id: 'sample-dp-2',
        type: 'mcq',
        skillTested: 'Associativity cost impact',
        scenario:
          'You need to multiply three matrices with dimensions A (10 × 100), B (100 × 5), and C (5 × 50) using standard matrix multiplication.',
        prompt: 'How many scalar multiplications do you save by choosing the optimal parenthesization instead of the worse one?',
        options: ['7,500', '25,000', '67,500', '75,000'],
        correctIndex: 2,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          '((AB)C) takes 10×100×5 + 10×5×50 = 5,000 + 2,500 = 7,500 multiplications. (A(BC)) takes 100×5×50 + 10×100×50 = 25,000 + 50,000 = 75,000. The question asks for the savings: 75,000 − 7,500 = 67,500.',
      },
      {
        id: 'sample-dp-3',
        type: 'short',
        skillTested: 'Counterexample construction',
        scenario:
          'A classmate proposes avoiding the O(mn) LCS table by scanning string X left-to-right and greedily matching each character to its earliest remaining position in string Y.',
        prompt: 'Give a tiny counterexample (at most 4 characters per string) where this greedy strategy misses the longest common subsequence, and compare its length to optimal.',
        options: [],
        correctIndex: 0,
        modelAnswer:
          'Take X = "CAB" and Y = "ABC". Greedy picks "C" first at the very end of Y, leaving no room after it and outputting length 1 ("C"). The true LCS skips "C" and matches "AB", giving length 2.',
        expectedPoints: ['skip', 'length 2', 'length 1', 'ab'],
        explanation:
          'An early match deep inside Y locks out multiple later characters simultaneously — proving why LCS requires exploring the “skip X[i]” branch instead of committing greedily.',
      },
    ],
  },
  {
    key: 'deadlocks',
    label: 'Deadlocks & Banker’s Algorithm',
    match: /deadlock|banker/i,
    questions: [
      {
        id: 'sample-dl-1',
        type: 'mcq',
        skillTested: 'State distinction check',
        scenario:
          'Process P2 requests 1 extra GPU. You tentatively allocate it and run Banker’s safety check, which finds no valid safe sequence — marking the resulting state as unsafe.',
        prompt: 'What does an “unsafe” verdict strictly tell the operating system at that instant?',
        options: [
          'The processes are already deadlocked and at least one must be killed immediately.',
          'Deadlock cannot be ruled out if processes claim their remaining declared maxima; it has not necessarily occurred yet.',
          'All four Coffman conditions hold with a circular wait present right now.',
          'P2 exceeded its declared Max vector, triggering a resource access fault.',
        ],
        correctIndex: 1,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'Every deadlocked state is unsafe, but NOT every unsafe state is deadlocked. Processes in an unsafe state might release resources before requesting their full Max — Banker’s conservatively denies/defers the request because it can no longer guarantee avoidance.',
      },
      {
        id: 'sample-dl-2',
        type: 'mcq',
        skillTested: 'Pigeonhole capacity bound',
        scenario:
          'Four independent batch jobs each declare a maximum requirement of 3 identical hardware encoders. No preemption is allowed, and each job releases all encoders once finished.',
        prompt: 'What is the minimum total number of encoders required to guarantee deadlock is impossible?',
        options: ['7', '8', '9', '12'],
        correctIndex: 2,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'Worst-case starvation occurs when every job holds (Max − 1) = 2 encoders → 4 × 2 = 8 encoders stuck with nobody able to finish. Adding 1 more encoder (8 + 1 = 9) guarantees at least one job reaches 3, completes, and frees its pool.',
      },
      {
        id: 'sample-dl-3',
        type: 'short',
        skillTested: 'RAG cycle condition',
        scenario:
          'In your OS lab snapshot, the Resource Allocation Graph clearly displays the directed cycle P1 → R1 → P2 → R2 → P1.',
        prompt: 'Under what exact condition does this cycle NOT represent a deadlock?',
        options: [],
        correctIndex: 0,
        modelAnswer:
          'A cycle is only necessary — not sufficient — for deadlock when at least one resource type in the cycle has multiple instances (≥ 2). If another process outside the cycle (say P3) holds an instance of R1 or R2 and can finish and release it, the cycle breaks.',
        expectedPoints: ['multiple instance', 'outside', 'release'],
        explanation:
          'A cycle guarantees deadlock only in single-instance resource allocation graphs. With multi-instance resources, you must check whether external holders can terminate and unblock the cycle.',
      },
    ],
  },
  {
    key: 'eigen',
    label: 'Eigenvalues & Cayley-Hamilton Theorem',
    match: /eigen|cayley-hamilton/i,
    questions: [
      {
        id: 'sample-eig-1',
        type: 'mcq',
        skillTested: 'Invariant deduction',
        scenario:
          'A 3 × 3 real matrix A has two known eigenvalues λ₁ = 4 and λ₂ = −1. You are also told the sum of its main diagonal entries (trace) is 3.',
        prompt: 'Without inspecting a single entry of A, what can you conclude about A⁻¹?',
        options: [
          'A⁻¹ exists and has determinant −1/12.',
          'A⁻¹ exists only if A is symmetric.',
          'A⁻¹ does not exist because A is guaranteed to have eigenvalue 0.',
          'Not enough information — the determinant cannot be inferred from the trace.',
        ],
        correctIndex: 2,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'The sum of eigenvalues equals tr(A): 4 + (−1) + λ₃ = 3 ⇒ λ₃ = 0. Since det(A) is the product of eigenvalues, det(A) = 4 × (−1) × 0 = 0, so A is singular and has no inverse.',
      },
      {
        id: 'sample-eig-2',
        type: 'mcq',
        skillTested: 'Polynomial mapping rule',
        scenario: 'A square matrix A has eigenvalues {2, −3}. You define a new matrix B = A² − 2A + 5I.',
        prompt: 'What are the eigenvalues of B?',
        options: ['{5, 20}', '{0, 15}', '{4, 9}', '{5, −4}'],
        correctIndex: 0,
        modelAnswer: '',
        expectedPoints: [],
        explanation:
          'If Av = λv, then (A² − 2A + 5I)v = (λ² − 2λ + 5)v. For λ = 2: 4 − 4 + 5 = 5. For λ = −3: (−3)² − 2(−3) + 5 = 9 + 6 + 5 = 20. Watch the double negative on −2(−3) and remember +5I contributes +5, not 0.',
      },
      {
        id: 'sample-eig-3',
        type: 'short',
        skillTested: 'Theorem hygiene check',
        scenario:
          'Given a 2 × 2 matrix A with characteristic equation λ² − 5λ + 6 = 0, a student applies Cayley-Hamilton by writing “A² − 5A + 6 = 0”.',
        prompt: 'Spot the formal error in that equation, and show how the corrected identity yields A⁻¹ in one rearrangement.',
        options: [],
        correctIndex: 0,
        modelAnswer:
          'The constant term 6 must multiply the identity matrix I, so the valid matrix equation is A² − 5A + 6I = 0 (you cannot add a scalar to a matrix). Since det(A) = 6 ≠ 0, multiply through by A⁻¹ and isolate it: A⁻¹ = (1/6)(5I − A).',
        expectedPoints: ['identity', '6i', '5i', '1/6'],
        explanation:
          'Dropping the identity matrix I leads straight to adding scalars to every matrix entry instead of just the main diagonal — one of the most common marks-losers in engineering maths.',
      },
    ],
  },
];

export function findSampleProveSet(moduleTitle: string): SampleProveEntry | null {
  return SAMPLE_PROVE_SETS.find((entry) => entry.match.test(moduleTitle)) ?? null;
}

export function findFlagshipDemoModule(modules: StudyModule[]): StudyModule | null {
  return (
    modules.find((m) => /\bavl\b/i.test(m.title)) ??
    modules.find((m) => findSampleProveSet(m.title) !== null) ??
    modules[0] ??
    null
  );
}

export function buildOfflineProveFallback(mod: StudyModule): ProveQuestion[] {
  const sample = findSampleProveSet(mod.title);
  if (sample) return sample.questions;

  const t1 = mod.keyTerms[0] ?? mod.title;
  const t2 = mod.keyTerms[1] ?? 'boundary conditions';
  const t3 = mod.keyTerms[2] ?? 'complexity or validity constraints';

  return [
    {
      id: `offline-prove-${mod.id}-1`,
      type: 'mcq',
      skillTested: 'Precondition check (offline)',
      scenario: `During an exam numerical on ${mod.title}, a classmate skips verifying the assumptions behind ${t1} and plugs the given values straight into the standard textbook formula.`,
      prompt: 'Which diagnostic habit best catches a hidden trap before you lose half the marks?',
      options: [
        `Check whether ${t2} and ${t3} satisfy the method’s required preconditions on the given input first.`,
        'Memorize one extra numerical example and copy its intermediate formatting verbatim.',
        'Drop negative, zero, or repeated inputs so the main formula terminates cleanly.',
        'Assume the quickest formula from the summary sheet works for every university question.',
      ],
      correctIndex: 0,
      modelAnswer: '',
      expectedPoints: [],
      explanation: `Offline prompt: connect with Gemini for custom numerical traces tailored to ${mod.title}. Checking preconditions on ${t2} and ${t3} is the primary check examiners target in twist questions.`,
    },
    {
      id: `offline-prove-${mod.id}-2`,
      type: 'mcq',
      skillTested: 'Transfer readiness (offline)',
      scenario: `You read your notes on ${mod.title} (${mod.unit}) once and everything looks clear when solved on the page.`,
      prompt: 'Which action genuinely proves mastery instead of passive recognition?',
      options: [
        `Re-highlighting the definition of ${t1} in a brighter color before the exam.`,
        `Closing your notes and testing ${t1} on an edge-case input where a naive shortcut breaks.`,
        'Reading the same worked example twice to confirm each line sounds familiar.',
        'Skipping straight to the final answer box and nodding that you would have written it.',
      ],
      correctIndex: 1,
      modelAnswer: '',
      expectedPoints: [],
      explanation:
        'Fluency while reading notes is the classic illusion of competence. Solving an unseen edge case without peeking forces active retrieval and exposes skipped steps.',
    },
    {
      id: `offline-prove-${mod.id}-3`,
      type: 'short',
      skillTested: 'Failure-case explanation (offline)',
      scenario: `Offline self-audit for ${mod.title}. (Reconnect to Gemini anytime to generate topic-specific scenario math and code traces.)`,
      prompt: `Without looking at your notes, write a 2-sentence explanation of how ${t1} interacts with ${t2}, and name one concrete case where a common shortcut fails.`,
      options: [],
      correctIndex: 0,
      modelAnswer: `A solid answer states the exact invariant linking ${t1} and ${t2}, specifies the validity boundary (${t3}), and walks through one failing input instead of just giving a textbook label.`,
      expectedPoints: [t1.toLowerCase(), t2.toLowerCase(), 'fail'],
      explanation:
        'Grade yourself strictly here — if you can only define the term without naming when it breaks or changes behavior, rate Partial or Missed so your study plan elevates this topic.',
    },
  ];
}

export interface KeepRetestPlan {
  retestDate: string;
  intervalDays: number;
  reason: string;
  sm2IntervalDays: number;
  sm2Date: string;
  sm2Note: string;
}

export function computeKeepRetestPlan(params: {
  todayIso: string;
  examDateIso: string;
  daysUntilExam: number;
  demonstratedScore: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  caughtMisconception?: boolean;
  addDaysFn: (base: string, offset: number) => string;
}): KeepRetestPlan {
  const { todayIso, examDateIso, daysUntilExam, demonstratedScore, difficulty, caughtMisconception, addDaysFn } =
    params;

  // Exact Keep rule: schedule retest after 2 days, or sooner if the exam is closer
  let intervalDays = 2;
  let reason = 'Scheduled in 2 days to catch forgetting while the trace is still fresh.';

  if (daysUntilExam <= 0) {
    intervalDays = 0;
    reason = 'Exam is today — do one crisp 2-minute cold recall check before entering the hall.';
  } else if (daysUntilExam === 1) {
    intervalDays = 1;
    reason = 'Exam is tomorrow — pulled retest forward from 2 days to 1 day.';
  } else if (daysUntilExam === 2) {
    intervalDays = 1;
    reason = `Exam is in 2 days (${examDateIso}) — moved retest to tomorrow so you still have time to fix gaps.`;
  } else if (caughtMisconception === false) {
    intervalDays = 1;
    reason = 'The junior’s misconception slipped past — pulled retest forward to tomorrow (1 day) instead of 2.';
  }

  const retestDate = addDaysFn(todayIso, intervalDays);

  // Approximate SM-2 interval for long-term forgetting-curve comparison
  const diffFactor = difficulty === 'Hard' ? 0.75 : difficulty === 'Easy' ? 1.25 : 1.0;
  const rawSm2 =
    demonstratedScore >= 90
      ? Math.round(6 * diffFactor)
      : demonstratedScore >= 70
        ? Math.round(4 * diffFactor)
        : demonstratedScore >= 45
          ? Math.round(2 * diffFactor)
          : 1;
  const cappedSm2 =
    daysUntilExam > 1 ? Math.max(1, Math.min(rawSm2, daysUntilExam - 1)) : Math.max(0, daysUntilExam);
  const sm2Date = addDaysFn(todayIso, cappedSm2);
  const sm2Note =
    demonstratedScore >= 85
      ? `SM-2 estimate (${cappedSm2}d) for ${difficulty.toLowerCase()} topic at ${demonstratedScore}% accuracy.`
      : `Low retention stability at ${demonstratedScore}% — repeat early to flatten the forgetting curve.`;

  return {
    retestDate,
    intervalDays,
    reason,
    sm2IntervalDays: cappedSm2,
    sm2Date,
    sm2Note,
  };
}

export interface OfflineTeachScript {
  openingQuestion: string;
  misconceptionTurn: string;
  misconceptionSummary: string;
  correctionKeywords: string[];
  followUpTurn: string;
  nextTip: string;
}

export function getOfflineTeachScript(moduleTitle: string, keyTerms: string[]): OfflineTeachScript {
  if (/\bavl\b|balancing rotation/i.test(moduleTitle)) {
    return {
      openingQuestion:
        'Hey senior, I get regular BSTs, but why do we bother tracking balance factors in AVL trees instead of just rebuilding the tree once in a while?',
      misconceptionTurn:
        'Okay that actually makes sense! Wait — while deleting a node in my lab code, if a node’s balance factor changes from +1 to 0, I should stop checking its ancestors right there, just like insertion stops at 0, right?',
      misconceptionSummary:
        'Wrong assumption: stopping AVL deletion when bf changes from +1 to 0. Reality: height shrank by 1, so deletion must keep unwinding upward (it stops only when bf goes 0 → ±1).',
      correctionKeywords: ['no', 'wrong', 'not', 'continue', 'keep', 'shrink', 'shrank', 'decrease', 'height', 'parent', 'ancestor'],
      followUpTurn:
        'Ohhh, I almost submitted that bug! Last doubt: if I trigger an LR imbalance at root 40 (left child 20, grandchild 30), do I rotate around 40 first or around 20 first?',
      nextTip: 'During your retest, trace deletion height change first before checking bf values.',
    };
  }
  if (/dijkstra|bellman|shortest path/i.test(moduleTitle)) {
    return {
      openingQuestion:
        'Senior, I always mix up when to pick Dijkstra versus Bellman-Ford in exam numericals — what’s the intuition behind why Dijkstra is greedy and fast?',
      misconceptionTurn:
        'Got it! Wait, if an exam graph has one negative edge like −5 (no negative cycle), can’t I just add +5 to every single edge weight so everything turns positive and run Dijkstra?',
      misconceptionSummary:
        'Wrong assumption: adding +c to every edge preserves shortest paths. Reality: a k-edge path grows by k·c, unfairly penalizing cheaper paths with more edges.',
      correctionKeywords: ['no', 'wrong', 'not', 'more edges', 'hop', 'k', 'penal', 'change', 'johnson', 'bellman'],
      followUpTurn:
        'Whoa, good catch — extra edges get taxed extra times! One more: if Bellman-Ford relaxes an edge on pass |V|, does that mean every node in the graph has distance −∞?',
      nextTip: 'Remember the 4-node counterexample S→A(4), S→B(6), B→A(−3), A→T(2) where greedy locks A too early.',
    };
  }
  const t1 = keyTerms[0] ?? moduleTitle;
  const t2 = keyTerms[1] ?? 'the edge case';
  return {
    openingQuestion: `Hey senior, I read the lecture slides on ${moduleTitle} twice and it still feels foggy. How would you explain the core idea of ${t1} in two simple sentences?`,
    misconceptionTurn: `That’s way clearer! Wait — so in the exam, as long as I plug numbers straight into the main rule for ${t1}, I don’t ever need to check boundary conditions or ${t2}, right?`,
    misconceptionSummary: `Wrong assumption: skipping boundary conditions and ${t2} for ${t1}. Reality: verifying preconditions first is where most twist questions and bugs live.`,
    correctionKeywords: ['no', 'wrong', 'not', 'must', 'check', 'always', 'depend', 'break', 'edge', 'condition'],
    followUpTurn: `Fair point! Quick last check: what’s the one smallest example or counterexample you’d draw to remember ${moduleTitle} under exam time pressure?`,
    nextTip: `Lead your next retest with the precondition for ${t1} and one failing edge case for ${t2}.`,
  };
}

export function evaluateOfflineTeachSession(
  studentReplies: string[],
  script: OfflineTeachScript,
): {
  clarityScore: number;
  caughtMisconception: boolean;
  misconceptionSummary: string;
  feedback: string;
  nextTip: string;
  completedAt: string;
  source: 'sample';
} {
  const reply2 = (studentReplies[1] ?? '').toLowerCase();
  const hits = script.correctionKeywords.filter((kw) => reply2.includes(kw));
  const negated = /\b(no|nope|not|wrong|actually|careful|wait|false|incorrect|opposite)\b/.test(reply2);
  const caughtMisconception = (negated && hits.length >= 2) || hits.length >= 3;
  const avgWords =
    studentReplies.length > 0
      ? studentReplies.reduce((s, r) => s + r.trim().split(/\s+/).filter(Boolean).length, 0) /
        studentReplies.length
      : 0;
  const depthScore = Math.min(48, Math.round(avgWords * 2.1));
  const clarityScore = Math.max(25, Math.min(96, depthScore + (caughtMisconception ? 44 : 18)));

  return {
    clarityScore,
    caughtMisconception,
    misconceptionSummary: script.misconceptionSummary,
    feedback: caughtMisconception
      ? 'Nice save — you spotted the junior’s shortcut trap and pushed back with the underlying mechanism instead of hand-waving.'
      : 'You gave helpful intuition, but the junior’s wrong shortcut slipped through without a firm correction. Re-state the exact stopping/validity rule out loud before your retest.',
    nextTip: script.nextTip,
    completedAt: new Date().toISOString(),
    source: 'sample',
  };
}

