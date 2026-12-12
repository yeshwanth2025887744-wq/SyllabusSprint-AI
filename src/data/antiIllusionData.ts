import type {
  AnonymousClassSubmission,
  ExamForecastEntry,
  ExplanationSnapshot,
} from '../types';
import { addDays, toLocalDateString } from '../utils/scheduler';

/* ------------------------------------------------------------------ */
/* Shared helper: Explain your "why" lucky-guess checker              */
/* ------------------------------------------------------------------ */

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'have', 'will', 'your', 'about',
  'because', 'since', 'when', 'where', 'which', 'what', 'there', 'their', 'them', 'then',
  'than', 'into', 'onto', 'only', 'just', 'very', 'more', 'most', 'some', 'each', 'also',
  'does', 'dont', 'cannot', 'cant', 'wont', 'true', 'false', 'right', 'correct', 'option',
  'answer', 'guess', 'guessed', 'think', 'feels', 'looks', 'sounds', 'maybe', 'probably',
  'being', 'makes', 'make', 'gets', 'give', 'gives', 'need', 'needs', 'must', 'should',
  'would', 'could', 'after', 'before', 'while', 'over', 'under', 'here', 'they', 'been',
]);

const GUESS_PHRASES = /\b(guess|guessed|random|idk|don't know|dont know|no idea|fluke|gut feeling|looks right|eliminat|by luck|just knew|memoriz|memoris)\b/i;

function extractConceptTokens(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[^a-z0-9+\-*/^≥≤=]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return Array.from(new Set(raw));
}

export interface WhyVerdict {
  status: 'solid' | 'lucky_guess' | 'missed';
  note: string;
  matchedHints: string[];
}

export function evaluateWhyReason(params: {
  optionCorrect: boolean;
  reason: string;
  correctOptionText: string;
  explanation: string;
}): WhyVerdict {
  const { optionCorrect, reason, correctOptionText, explanation } = params;
  if (!optionCorrect) {
    return {
      status: 'missed',
      note: 'Option selected was incorrect.',
      matchedHints: [],
    };
  }
  const clean = reason.trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (clean.length < 10 || words.length < 3) {
    return {
      status: 'lucky_guess',
      note: 'Right option, but no real reason given — counted as a lucky guess.',
      matchedHints: [],
    };
  }
  if (GUESS_PHRASES.test(clean)) {
    return {
      status: 'lucky_guess',
      note: 'Right option flagged as a guess based on your explanation — review the core rule so it sticks under pressure.',
      matchedHints: [],
    };
  }
  const referenceTokens = extractConceptTokens(`${explanation} ${correctOptionText}`);
  const studentTokens = extractConceptTokens(clean);
  const matched = studentTokens.filter((st) =>
    referenceTokens.some((rt) => rt === st || (st.length >= 4 && rt.startsWith(st)) || (rt.length >= 4 && st.startsWith(rt))),
  );
  if (matched.length >= 1) {
    return {
      status: 'solid',
      note: `Solid reasoning — connected the right choice to ${matched.slice(0, 3).join(', ')}.`,
      matchedHints: matched.slice(0, 4),
    };
  }
  return {
    status: 'lucky_guess',
    note: 'Right option, but your one-line reason missed the key mechanism — counted as a lucky guess (or click “Verify reason with AI” if you phrased it using a fresh analogy).',
    matchedHints: [],
  };
}

/* ------------------------------------------------------------------ */
/* 1. Disguised question (Story · Diagram · Numerical)                */
/* ------------------------------------------------------------------ */

export interface DisguisedFormItem {
  form: 'story' | 'diagram' | 'numerical';
  label: string;
  contextTitle: string;
  body: string;
  diagramLines?: string[];
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  surfaceCue: string;
}

export interface DisguisedQuestionSet {
  concept: string;
  corePrinciple: string;
  items: [DisguisedFormItem, DisguisedFormItem, DisguisedFormItem];
}

export const OFFLINE_DISGUISED_SETS: Array<{ match: RegExp; set: DisguisedQuestionSet }> = [
  {
    match: /avl|balanc|rotat/i,
    set: {
      concept: 'AVL Tree Double Rotation & Deletion Unwinding',
      corePrinciple:
        'A zig-zag imbalance (sign of parent balance factor differs from heavy child) requires a double rotation (LR or RL), and deleting a node can propagate imbalances all the way back to the root.',
      items: [
        {
          form: 'story',
          label: 'Form 1 · Story disguise',
          contextTitle: 'Hostel mess queue re-anchoring',
          body:
            'A warden insists that at every hallway fork, the left line and right line differ in depth by at most 1 doorway. The main fork leans heavily left (left depth 3, right depth 1), while its left sub-fork leans right (left depth 1, right depth 2).',
          prompt: 'Which single-pass restructuring brings the main fork back within the 1-doorway rule without breaking alphabetical roll-number order?',
          options: [
            'Shift the entire hallway one doorway right immediately',
            'First pivot the left sub-fork left to straighten the bend, then pivot the main fork right',
            'Swap only the first and last student without changing forks',
            'Pivot the main fork left, then pivot the right sub-fork right',
          ],
          correctIndex: 1,
          explanation: 'A left-leaning parent paired with a right-leaning left child is an LR zig-zag bend. Straighten the child with a left pivot first, then lift it with a right pivot.',
          surfaceCue: 'No mention of "AVL", "BST", or "LR case".',
        },
        {
          form: 'diagram',
          label: 'Form 2 · Diagram disguise',
          contextTitle: 'Snapshot immediately after inserting 25',
          body: 'Inspect the subtree balance factors (bf = height(L) − height(R)) shown in brackets:',
          diagramLines: [
            '        [40]  bf = +2',
            '       /    \\',
            '   [20] bf=-1  [50] bf=0',
            '   /    \\',
            '[10]    [30]  bf = +1',
            '        /',
            '      [25]',
          ],
          prompt: 'After restoring balance at node 40, which key becomes the new subtree root and where does 25 attach?',
          options: [
            'Root 20; 25 becomes left child of 40',
            'Root 30; 25 becomes right child of 20',
            'Root 30; 25 becomes left child of 40',
            'Root 25; 20 left and 30 right',
          ],
          correctIndex: 1,
          explanation: 'LR rotation elevates 30 above 20 and 40. Because 20 < 25 < 30, 30’s old left child (25) transfers cleanly to become 20’s new right child.',
          surfaceCue: 'Tests inner-subtree pointer transfer directly on a tree layout.',
        },
        {
          form: 'numerical',
          label: 'Form 3 · Numerical disguise',
          contextTitle: 'Fibonacci height-bound deletion count',
          body: 'Consider a minimal AVL tree of height h = 5 containing N(5) = 20 nodes (where N(0)=1, N(1)=2, N(h)=1+N(h−1)+N(h−2)). One leaf is deleted from the shallowest branch.',
          prompt: 'What is the tight upper bound on rotations needed during a single AVL deletion in a tree with n nodes?',
          options: [
            'At most 1 rotation (single only)',
            'At most 2 rotations (same as insertion)',
            'O(log n) rotations while unwinding back to the root',
            'Θ(n) rotations across every node',
          ],
          correctIndex: 2,
          explanation: 'Insertion stops after the first unbalanced ancestor is fixed (≤ 1 single or double rotation), but deletion can shorten a subtree height by 1 and trigger imbalances at up to O(log n) ancestors.',
          surfaceCue: 'Familiar exam-style numeric / bound wording.',
        },
      ],
    },
  },
  {
    match: /deadlock|banker|coffman/i,
    set: {
      concept: 'Deadlock Preconditions & Safe vs. Unsafe States',
      corePrinciple:
        'A deadlock requires all four Coffman conditions simultaneously (especially a circular hold cycle on non-shareable items). An unsafe state means deadlock is possible, not necessarily active.',
      items: [
        {
          form: 'story',
          label: 'Form 1 · Story disguise',
          contextTitle: 'Two lab benches, one oscilloscope & one signal generator',
          body:
            'Team A has plugged in the only oscilloscope and refuses to unplug it until they borrow the signal generator. Team B holds the signal generator and refuses to unplug it until they borrow the oscilloscope. The lab professor enforces a new rule: any team needing both instruments must always sign out the lower-numbered asset tag first.',
          prompt: 'Which fundamental stall condition did the professor’s asset-tag rule break?',
          options: [
            'Exclusive single-team ownership of each instrument',
            'Holding one device while asking for a second',
            'Ban on forcibly unplugging another team’s wire',
            'The closed loop where each team blocks the next',
          ],
          correctIndex: 3,
          explanation: 'Imposing a strict global acquisition order makes a closed waiting ring impossible — whoever holds the highest tag can never request a lower tag.',
          surfaceCue: 'Tests Coffman condition elimination disguised as a lab policy.',
        },
        {
          form: 'diagram',
          label: 'Form 2 · Diagram disguise',
          contextTitle: 'Multi-instance allocation graph',
          body: 'Boxes are device types containing dots for identical copies (• •). Dashed arrow = request, solid arrow = currently held:',
          diagramLines: [
            '  (P1) ---req---> [ R1: • • ] ---held---> (P2)',
            '    ^                 |                    |',
            '   held              held                 req',
            '    |                 v                    v',
            '  [ R2: • • ] <--req- (P3)               (P4) <-- no req!',
            '    ^                                      |',
            '    +----------------held------------------+ (actually R1 held by P4)',
          ],
          prompt: 'In general, when a system has 2 or more identical copies inside a device box, what does seeing a cycle in this graph prove?',
          options: [
            'The system is definitely frozen forever',
            'A freeze is possible (necessary), NOT guaranteed (not sufficient)',
            'No freeze can ever happen with 2+ copies',
            'All four jobs must be restarted immediately',
          ],
          correctIndex: 1,
          explanation: 'A cycle is necessary and sufficient ONLY for single-instance resources. With multiple copies, an independent process outside the cycle (like P4) can finish and release a copy that breaks the wait.',
          surfaceCue: 'Diagrammatic distinction between necessary vs sufficient cycle.',
        },
        {
          form: 'numerical',
          label: 'Form 3 · Numerical disguise',
          contextTitle: 'Minimum identical printers calculation',
          body: 'Four independent printing jobs each require at most 5 identical ink cartridges to finish and release them all. Requests arrive in arbitrary worst-case order.',
          prompt: 'What is the minimum number of cartridges that guarantees zero freeze?',
          options: ['16', '17', '20', '21'],
          correctIndex: 1,
          explanation: 'Give every job (max − 1) = 4 cartridges → 4 × 4 = 16 stuck jobs, then add 1 extra unit = 17 so at least one job hits 5 and releases all back to the pool.',
          surfaceCue: 'Standard pigeonhole GATE numerical.',
        },
      ],
    },
  },
  {
    match: /dijkstra|bellman|shortest/i,
    set: {
      concept: 'Dijkstra Greedy Invariant vs. Negative Edge Weights',
      corePrinciple:
        'Dijkstra locks a vertex’s shortest distance when popped from the min-heap because non-negative edges guarantee no future detour can yield a smaller total sum.',
      items: [
        {
          form: 'story',
          label: 'Form 1 · Story disguise',
          contextTitle: 'Electric scooter battery delivery routes',
          body:
            'A courier app permanently locks the "best battery drain" to each hostel the moment it picks the lowest-drain unvisited stop. On Tuesday, engineers open a steep downhill lane from Library to Block C where regenerative braking RECHARGES +6% battery (drain = −6%).',
          prompt: 'Why can the courier app now output the wrong best route to Block C?',
          options: [
            'The downhill lane creates an undirected graph',
            'Once Block C is popped early at +3%, a later detour via Library (+5% then −6% = −1%) is missed because Block C was already finalized',
            'Min-heaps cannot store negative numbers in memory',
            'Battery totals exceed integer limits',
          ],
          correctIndex: 1,
          explanation: 'Dijkstra assumes path cost never decreases when another edge is appended. A regenerative (negative-weight) edge violates that greedy invariant even when there is no negative cycle.',
          surfaceCue: 'Disguises negative edge weight as EV regenerative braking.',
        },
        {
          form: 'diagram',
          label: 'Form 2 · Diagram disguise',
          contextTitle: 'Directed weighted 3-node graph (source = S)',
          body: 'Trace standard Dijkstra with a visited set starting at S:',
          diagramLines: [
            '        +3',
            '  (S) -------> (B)',
            '   \\            ^',
            '  +5\\          / -6',
            '     v        /',
            '       (A) --+',
          ],
          prompt: 'What distance does standard Dijkstra (no re-popping finalized nodes) erroneously report for B vs. the true shortest path?',
          options: [
            'Reports −1; true is 3',
            'Reports 3; true is −1',
            'Reports 5; true is 3',
            'Loops infinitely because of a negative cycle',
          ],
          correctIndex: 1,
          explanation: 'S pops (0), relaxing B→3 and A→5. B has smaller key (3 < 5), so B is finalized at 3! Later A pops (5) and sees 5 + (−6) = −1, which cannot update finalized B. Note there is NO cycle here.',
          surfaceCue: 'Visual trace testing whether you confuse negative edge with negative cycle.',
        },
        {
          form: 'numerical',
          label: 'Form 3 · Numerical disguise',
          contextTitle: 'Edge shifting shortcut check',
          body: 'A student notices the minimum edge weight in a graph is −6, so they add +6 to EVERY edge weight so all edges are ≥ 0, then run Dijkstra from S to T.',
          prompt: 'Does adding a constant +6 to every edge always preserve the shortest path from S to T?',
          options: [
            'Yes — every route moves up equally',
            'Yes — as long as the graph is connected',
            'No — a 4-edge path gains +24 while a 1-edge path gains only +6, biasing toward fewer hops',
            'No — only multiplying by −1 preserves order',
          ],
          correctIndex: 2,
          explanation: 'Adding +c penalizes a path of k edges by +k·c. A cheaper multi-hop path gets unfairly inflated compared to a pricier single-hop edge.',
          surfaceCue: 'Classic numeric trick question on uniform reweighting.',
        },
      ],
    },
  },
];

export function getOfflineDisguisedSet(topicTitle: string): DisguisedQuestionSet {
  const hit = OFFLINE_DISGUISED_SETS.find((entry) => entry.match.test(topicTitle));
  if (hit) return hit.set;
  return {
    ...OFFLINE_DISGUISED_SETS[0].set,
  };
}

/* ------------------------------------------------------------------ */
/* 2. No-jargon test                                                  */
/* ------------------------------------------------------------------ */

export interface NoJargonChallenge {
  id: string;
  topic: string;
  bannedWords: string[];
  promptHint: string;
  keyIdeas: Array<{ label: string; patterns: RegExp }>;
  samplePlainAnswer: string;
}

export const OFFLINE_NO_JARGON: NoJargonChallenge[] = [
  {
    id: 'nj-deadlock',
    topic: 'Deadlock',
    bannedWords: ['resource', 'wait', 'mutex', 'circular', 'starvation'],
    promptHint: 'Imagine explaining it to a 12-year-old cousin over dinner using everyday objects.',
    keyIdeas: [
      { label: 'Two or more sides holding something exclusively', patterns: /\b(hold|holding|keep|keeping|grab|has|have|own|lock|refus|won't give|wont give)\b/i },
      { label: 'Each side needs what the other refuses to drop', patterns: /\b(other|each|swap|need|wants|both|borrow|pen|key|fork|spoon|auto|car|bridge|lane|toy)\b/i },
      { label: 'Nobody can move forward forever (stuck loop)', patterns: /\b(stuck|froze|frozen|forever|loop|ring|block|never finish|standstill|nobody moves|stop)\b/i },
    ],
    samplePlainAnswer:
      'Two friends are painting one poster: Maya keeps the only blue brush and refuses to put it down until Aarav hands her the only tape roll, while Aarav keeps the tape roll and refuses to drop it until Maya hands him the brush. Because neither lets go first, both stay frozen forever and the poster never finishes.',
  },
  {
    id: 'nj-avl',
    topic: 'AVL Tree',
    bannedWords: ['balance', 'rotation', 'height', 'logarithmic', 'subtree'],
    promptHint: 'Explain why lookup stays fast even if someone inserts numbers in sorted order.',
    keyIdeas: [
      { label: 'Ordered left/right branching layout', patterns: /\b(smaller|larger|bigger|left|right|sort|order|branch|folder|fork|tree)\b/i },
      { label: 'Prevents one side from stretching way longer', patterns: /\b(tall|long|chain|line|deep|lopsided|even|level|side|one step|depth|levels)\b/i },
      { label: 'Auto-rearranges locally when tilted to stay quick', patterns: /\b(shift|rearrang|reshuffl|flip|lift|fast|quick|few steps|half|cut)\b/i },
    ],
    samplePlainAnswer:
      'It is a branching filing cabinet where smaller roll numbers go left and bigger ones go right. Whenever one side grows two shelves deeper than its twin, the cabinet immediately lifts a middle divider to keep both sides nearly even—so finding any student always takes only a handful of hops instead of walking down one giant chain.',
  },
  {
    id: 'nj-eigen',
    topic: 'Eigenvalues & Eigenvectors',
    bannedWords: ['matrix', 'vector', 'determinant', 'scalar', 'linear'],
    promptHint: 'Describe what happens visually to arrows drawn on a stretchy rubber sheet.',
    keyIdeas: [
      { label: 'A grid/sheet stretch, twist, or squish rule', patterns: /\b(stretch|squish|twist|rotate|sheet|rubber|image|transform|grid|map|push)\b/i },
      { label: 'Special arrows that keep the exact same line/direction', patterns: /\b(direction|same line|axis|axes|angle|turn|point|pointing|stay|tilt|unchanged)\b/i },
      { label: 'The stretch multiplier number', patterns: /\b(double|triple|shrink|flip|longer|shorter|factor|number|amount|times|length)\b/i },
    ],
    samplePlainAnswer:
      'Draw arrows across a rubber sheet and then pull or twist the sheet smoothly. Almost every arrow tilts to a brand-new angle, except a few special directions that stay lying along the exact same line—only growing longer, shrinking, or flipping backward. Those stubborn directions and the stretch multiplier beside each one tell you the true behavior of the stretch.',
  },
  {
    id: 'nj-dijkstra',
    topic: 'Dijkstra’s Shortest Path',
    bannedWords: ['greedy', 'relax', 'priority', 'heap', 'vertex'],
    promptHint: 'Describe how you find the fastest route across city junctions with road tolls.',
    keyIdeas: [
      { label: 'Always step next from the closest unvisited junction', patterns: /\b(closest|nearest|smallest|cheapest|shortest|lowest|next|pick)\b/i },
      { label: 'Update neighbor totals when a faster road shows up', patterns: /\b(update|better|shorter|cheaper|neighbor|neighbour|next stop|road|route|note|pencil)\b/i },
      { label: 'Fails if a road pays you back (negative cost)', patterns: /\b(positive|negative|zero|pay|refund|downhill|cost|add|increase|never shrinks)\b/i },
    ],
    samplePlainAnswer:
      'Start at home labeled 0 minutes and pencil in travel times to neighboring stops. Repeatedly pick the closest stop whose time is still in pencil, lock it permanently in pen, and erase-and-lower any neighbor you can now reach faster through it. Because every extra road adds positive time, a locked stop can never later be beaten.',
  },
  {
    id: 'nj-recursion',
    topic: 'Recursion',
    bannedWords: ['function', 'itself', 'stack', 'base', 'iteration'],
    promptHint: 'Use a real-life layered problem like Russian dolls, folders, or waiting in a dark theater row.',
    keyIdeas: [
      { label: 'Shrinking a big job into a smaller copy of the same job', patterns: /\b(smaller|tiny|tinier|copy|version|same|layer|inside|folder|doll|row|ahead)\b/i },
      { label: 'Clear stopping point so it ends', patterns: /\b(stop|stops|smallest|empty|front|first|wall|end|last|simplest|trivial)\b/i },
      { label: 'Passing answers back up the chain', patterns: /\b(back|return|add one|combine|reply|answer|whisper|pass)\b/i },
    ],
    samplePlainAnswer:
      'Suppose you sit in a dark cinema and want your row number without leaving your seat. You tap the person in front and ask for theirs; each person passes the same question forward until someone in the very front row answers “1”. Everyone then adds 1 and passes the number back until it reaches you.',
  },
];

export interface BannedHit {
  word: string;
  count: number;
}

export function findBannedHits(text: string, bannedWords: string[]): BannedHit[] {
  const hits: BannedHit[] = [];
  for (const word of bannedWords) {
    const clean = word.trim().toLowerCase();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match exact word or simple plural/gerund suffix (wait -> waiting/waits/waited)
    const re = new RegExp(`\\b${escaped}(s|es|ed|ing)?\\b`, 'gi');
    const matches = text.match(re);
    if (matches && matches.length > 0) {
      hits.push({ word, count: matches.length });
    }
  }
  return hits;
}

export interface NoJargonGrade {
  score: number;
  passed: boolean;
  clarityVerdict: string;
  ideasHit: string[];
  ideasMissed: string[];
  suggestion: string;
  source: 'gemini' | 'offline';
}

export function gradeOfflineNoJargon(challenge: NoJargonChallenge, text: string): NoJargonGrade {
  const hits = findBannedHits(text, challenge.bannedWords);
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const ideasHit: string[] = [];
  const ideasMissed: string[] = [];

  for (const idea of challenge.keyIdeas) {
    if (idea.patterns.test(text)) ideasHit.push(idea.label);
    else ideasMissed.push(idea.label);
  }

  const coverage = challenge.keyIdeas.length > 0 ? ideasHit.length / challenge.keyIdeas.length : words >= 20 ? 0.7 : 0.4;
  const lengthFactor = words >= 22 ? 1 : words >= 12 ? 0.8 : 0.45;
  const raw = Math.round((coverage * 80 + lengthFactor * 20) - hits.length * 18);
  const score = Math.max(5, Math.min(100, raw));
  const passed = hits.length === 0 && score >= 65;

  return {
    score,
    passed,
    clarityVerdict:
      hits.length > 0
        ? `Used ${hits.length} banned textbook word${hits.length === 1 ? '' : 's'} (${hits.map((h) => h.word).join(', ')}). Rewrite those spots in everyday speech.`
        : passed
          ? 'Clear plain-English intuition with zero textbook crutches.'
          : 'No banned words used, but a reader still needs one more concrete piece of how it actually works.',
    ideasHit,
    ideasMissed,
    suggestion:
      ideasMissed.length > 0
        ? `Try working in: ${ideasMissed[0].toLowerCase()}.`
        : 'Compare your wording against the reference analogy below and check your Past-vs-Present log to see this snapshot saved.',
    source: 'offline',
  };
}

/* ------------------------------------------------------------------ */
/* 3. What if? condition-mutation predictor                           */
/* ------------------------------------------------------------------ */

export type ImpactChoice = 'slower' | 'wrong' | 'breaks_safety' | 'unchanged';

export const IMPACT_CHOICE_LABELS: Record<ImpactChoice, string> = {
  slower: 'Still correct, but much slower',
  wrong: 'Outputs wrong answer',
  breaks_safety: 'Infinite loop / crash / deadlock risk',
  unchanged: 'Works unchanged (invariant holds)',
};

export interface WhatIfScenario {
  id: string;
  topic: string;
  baseSetup: string;
  mutation: string;
  correctImpact: ImpactChoice;
  beforeMetric: string;
  afterMetric: string;
  whatHappens: string;
  whyItBreaks: string;
  howToFix: string;
  expectedKeywords: string[];
}

export const OFFLINE_WHAT_IF: WhatIfScenario[] = [
  {
    id: 'wi-bst-sorted',
    topic: 'Binary Search Tree (unbalanced)',
    baseSetup: 'Inserting n distinct keys in random order gives expected search/insert time O(log n).',
    mutation: 'What if the incoming keys are already sorted in ascending order (1, 2, 3, …, n)?',
    correctImpact: 'slower',
    beforeMetric: 'Height ≈ 1.4 · log₂ n · Search O(log n)',
    afterMetric: 'Height = n − 1 · Search O(n)',
    whatHappens: 'Every new key is larger than every prior key, so every insertion attaches strictly as a right child. The tree degenerates into a right-skewed linked list while remaining technically valid for BST ordering.',
    whyItBreaks: 'A plain BST enforces only the local ordering invariant (left < node < right), not a height-balance invariant, so nothing forces the root to stay near the median.',
    howToFix: 'Use a self-balancing tree (AVL or Red-Black tree) or shuffle batch input before building.',
    expectedKeywords: ['linked list', 'skew', 'o(n)', 'linear', 'right', 'height', 'n-1'],
  },
  {
    id: 'wi-dijkstra-neg',
    topic: 'Dijkstra’s Shortest Path',
    baseSetup: 'All directed edge weights satisfy w(u, v) ≥ 0, returning optimal single-source shortest paths.',
    mutation: 'What if a single directed edge has weight −5 (with NO negative cycle anywhere)?',
    correctImpact: 'wrong',
    beforeMetric: 'Optimal shortest paths in O((V + E) log V)',
    afterMetric: 'Suboptimal locked distance (silent wrong answer)',
    whatHappens: 'Dijkstra terminates without hanging, yet it can permanently finalize a nearer-looking vertex before a longer-starting detour uses the −5 edge to beat it.',
    whyItBreaks: 'Greedy finalization relies on path totals being monotonically non-decreasing as edges are appended.',
    howToFix: 'Switch to Bellman-Ford in O(VE) or SPFA when negative weights can appear.',
    expectedKeywords: ['wrong', 'finaliz', 'lock', 'early', 'detour', 'greedy', 'bellman', 'monotonic'],
  },
  {
    id: 'wi-hash-load',
    topic: 'Hash Table (Linear Probing)',
    baseSetup: 'Open addressing with linear probing runs at load factor α = 0.5 with O(1) expected lookup.',
    mutation: 'What if the table is never resized and fills up to load factor α = 0.98?',
    correctImpact: 'slower',
    beforeMetric: 'Avg probe length ≈ 1.5 – 2.5 slots',
    afterMetric: 'Primary clustering → probes explode toward O(n)',
    whatHappens: 'Contiguous occupied blocks fuse together (primary clustering). Every unsuccessful lookup or insertion crawls along huge occupied runs until hitting one of the last empty slots.',
    whyItBreaks: 'The expected probe bound ½(1 + 1/(1 − α)²) diverges sharply as α → 1.',
    howToFix: 'Double table capacity and rehash once α crosses ~0.7.',
    expectedKeywords: ['cluster', 'probe', 'o(n)', 'linear', 'collision', 'rehash', 'resize', 'slow'],
  },
  {
    id: 'wi-knapsack-loop',
    topic: '0/1 Knapsack (1D DP optimization)',
    baseSetup: '1D array dp[0..W] sweeps capacity w backwards from W down to wt[i].',
    mutation: 'What if you accidentally flip the inner loop to run forward from wt[i] up to W?',
    correctImpact: 'wrong',
    beforeMetric: 'Each item picked at most once (0/1 Knapsack)',
    afterMetric: 'Items reused unlimited times (Unbounded Knapsack)',
    whatHappens: 'Updating smaller indices first means dp[w − wt[i]] already reflects item i from the current pass, so the same item can be packed repeatedly into dp[w].',
    whyItBreaks: 'The space-compressed recurrence assumes dp[w − wt[i]] still holds the frozen value from row i − 1.',
    howToFix: 'Sweep w downward (W → wt[i]) for 0/1 Knapsack; keep forward only when repetition is intentionally allowed.',
    expectedKeywords: ['twice', 'repeat', 'multiple', 'unbounded', 'reuse', 'overwrite', 'same item'],
  },
  {
    id: 'wi-quicksort-eq',
    topic: 'Quicksort (Lomuto partition)',
    baseSetup: 'Distinct random elements split near the middle for O(n log n) average runtime.',
    mutation: 'What if every single element in the array is identical ([7, 7, 7, …, 7])?',
    correctImpact: 'slower',
    beforeMetric: 'Balanced split → O(n log n)',
    afterMetric: 'Split (n − 1) vs 0 every step → O(n²)',
    whatHappens: 'Lomuto partition places all elements ≤ pivot on one side, peeling off only a single element per recursive call and triggering quadratic work (and O(n) recursion stack depth).',
    whyItBreaks: 'Randomizing the pivot does NOT help when all keys are equal — every pivot produces the same degenerate split.',
    howToFix: 'Use 3-way Dutch National Flag partitioning (<, =, > pivot), collapsing all-equal arrays to O(n).',
    expectedKeywords: ['o(n^2)', 'o(n²)', 'quadratic', 'unbalanced', '3-way', 'dutch', 'one side', 'n-1'],
  },
];

export interface WhatIfEvaluation {
  impactRight: boolean;
  predictionStatus: 'sharp' | 'partial' | 'missed';
  matchedIdeas: string[];
  feedback: string;
  source: 'gemini' | 'offline';
}

export function evaluateOfflineWhatIf(
  scenario: WhatIfScenario,
  chosenImpact: ImpactChoice,
  prediction: string,
): WhatIfEvaluation {
  const impactRight = chosenImpact === scenario.correctImpact;
  const lower = prediction.toLowerCase();
  const matched = scenario.expectedKeywords.filter((kw) => lower.includes(kw.toLowerCase()));

  const predictionStatus: WhatIfEvaluation['predictionStatus'] =
    impactRight && matched.length >= 1
      ? 'sharp'
      : impactRight || matched.length >= 2
        ? 'partial'
        : 'missed';

  return {
    impactRight,
    predictionStatus,
    matchedIdeas: matched,
    feedback:
      predictionStatus === 'sharp'
        ? `Strong prediction — you nailed both the impact type and mechanism (${matched.slice(0, 3).join(', ')}).`
        : predictionStatus === 'partial'
          ? impactRight
            ? 'Right impact direction, though tighten the exact mechanism explaining why the invariant changed.'
            : 'You spotted a real clue in your note, but double-check the overall impact category.'
          : 'This twist caught a blind spot — notice the exact invariant that changed between the before and after metrics below.',
    source: 'offline',
  };
}

/* ------------------------------------------------------------------ */
/* 4. Past you vs. present you                                        */
/* ------------------------------------------------------------------ */

export function createSeededExplanationHistory(): ExplanationSnapshot[] {
  const today = toLocalDateString();
  return [
    {
      id: 'exp-seed-avl',
      courseCode: 'CS201',
      topicTitle: 'AVL Trees & Balancing Rotations',
      text: 'AVL tree is a sorted tree that stays balanced by rotating nodes when you insert something. I think balance factor has to be 0 or 1 and you just rotate left or right once to fix both insertion and deletion.',
      savedAt: addDays(today, -7),
      source: 'evolution',
      note: 'Sample baseline from 7 days ago (contains 2 classic fuzzy spots)',
    },
    {
      id: 'exp-seed-deadlock',
      courseCode: 'CS301',
      topicTitle: 'Deadlocks & Banker’s Algorithm',
      text: 'Deadlock happens when two processes get stuck waiting forever. If a graph has a cycle or the system enters an unsafe state then it is deadlocked right away.',
      savedAt: addDays(today, -5),
      source: 'evolution',
      note: 'Sample baseline from 5 days ago',
    },
  ];
}

export interface ExplanationDiffSummary {
  pastWords: number;
  presentWords: number;
  gainedTerms: string[];
  keptTerms: string[];
  fadedTerms: string[];
}

export function diffExplanations(
  pastText: string,
  presentText: string,
  focusTerms: string[] = [],
): ExplanationDiffSummary {
  const countWords = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
  const pastLower = pastText.toLowerCase();
  const presentLower = presentText.toLowerCase();

  const pool =
    focusTerms.length > 0
      ? focusTerms
      : Array.from(new Set([...extractConceptTokens(pastText), ...extractConceptTokens(presentText)])).slice(0, 14);

  const gainedTerms: string[] = [];
  const keptTerms: string[] = [];
  const fadedTerms: string[] = [];

  for (const term of pool) {
    const clean = term.trim();
    if (!clean) continue;
    const probe = clean.toLowerCase().split(/[/(,]/)[0].trim();
    if (probe.length < 2) continue;
    const inPast = pastLower.includes(probe);
    const inPresent = presentLower.includes(probe);
    if (!inPast && inPresent) gainedTerms.push(clean);
    else if (inPast && inPresent) keptTerms.push(clean);
    else if (inPast && !inPresent) fadedTerms.push(clean);
  }

  return {
    pastWords: countWords(pastText),
    presentWords: countWords(presentText),
    gainedTerms: gainedTerms.slice(0, 8),
    keptTerms: keptTerms.slice(0, 8),
    fadedTerms: fadedTerms.slice(0, 8),
  };
}

/* ------------------------------------------------------------------ */
/* 5. Class illusion map (anonymous cohort aggregation)               */
/* ------------------------------------------------------------------ */

export function createSeededClassSubmissions(): AnonymousClassSubmission[] {
  const today = toLocalDateString();
  const rows: Array<[string, number, number]>[] = [
    [
      ['AVL Trees & Balancing Rotations', 86, 33],
      ['Shortest Paths: Dijkstra & Bellman-Ford', 82, 42],
      ['Dynamic Programming: Knapsack, LCS & MCM', 48, 45],
      ['Binary Heaps & Heap Sort', 80, 82],
      ['Hashing & Collision Resolution', 76, 58],
    ],
    [
      ['AVL Trees & Balancing Rotations', 90, 33],
      ['Shortest Paths: Dijkstra & Bellman-Ford', 78, 33],
      ['Dynamic Programming: Knapsack, LCS & MCM', 40, 33],
      ['Binary Heaps & Heap Sort', 85, 88],
      ['Hashing & Collision Resolution', 72, 67],
    ],
    [
      ['AVL Trees & Balancing Rotations', 75, 50],
      ['Shortest Paths: Dijkstra & Bellman-Ford', 85, 50],
      ['Dynamic Programming: Knapsack, LCS & MCM', 55, 58],
      ['Binary Heaps & Heap Sort', 78, 84],
      ['Hashing & Collision Resolution', 80, 50],
    ],
    [
      ['AVL Trees & Balancing Rotations', 88, 33],
      ['Shortest Paths: Dijkstra & Bellman-Ford', 72, 67],
      ['Dynamic Programming: Knapsack, LCS & MCM', 50, 50],
      ['Binary Heaps & Heap Sort', 90, 92],
      ['Hashing & Collision Resolution', 68, 60],
    ],
    [
      ['AVL Trees & Balancing Rotations', 80, 45],
      ['Shortest Paths: Dijkstra & Bellman-Ford', 88, 33],
      ['Dynamic Programming: Knapsack, LCS & MCM', 42, 40],
      ['Binary Heaps & Heap Sort', 74, 79],
      ['Hashing & Collision Resolution', 74, 67],
    ],
    [
      ['AVL Trees & Balancing Rotations', 82, 33],
      ['Shortest Paths: Dijkstra & Bellman-Ford', 80, 45],
      ['Dynamic Programming: Knapsack, LCS & MCM', 58, 52],
      ['Binary Heaps & Heap Sort', 82, 85],
      ['Hashing & Collision Resolution', 79, 55],
    ],
  ];

  return rows.map((entries, i) => ({
    id: `anon-sample-${i + 1}`,
    courseCode: 'CS201',
    submittedAt: addDays(today, -(i % 3)),
    isSample: true,
    entries: entries.map(([topic, claimed, proved]) => ({ topic, claimed, proved })),
  }));
}

export interface ClassTopicAggregate {
  topic: string;
  count: number;
  avgClaimed: number;
  avgProved: number;
  illusionGap: number;
  overconfidentStudents: number;
  status: 'overconfident' | 'shaky' | 'proven';
}

export function aggregateClassIllusionMap(
  submissions: AnonymousClassSubmission[],
  courseFilter: string,
): ClassTopicAggregate[] {
  const filtered =
    courseFilter === 'ALL'
      ? submissions
      : submissions.filter((s) => s.courseCode.toLowerCase() === courseFilter.toLowerCase());

  const map = new Map<string, { claimedSum: number; provedSum: number; count: number; red: number }>();
  for (const sub of filtered) {
    for (const e of sub.entries) {
      const key = e.topic.trim();
      if (!key) continue;
      const prev = map.get(key) ?? { claimedSum: 0, provedSum: 0, count: 0, red: 0 };
      prev.claimedSum += e.claimed;
      prev.provedSum += e.proved;
      prev.count += 1;
      if (e.claimed - e.proved >= 20 && e.proved < 75) prev.red += 1;
      map.set(key, prev);
    }
  }

  return Array.from(map.entries())
    .map(([topic, agg]) => {
      const avgClaimed = Math.round(agg.claimedSum / agg.count);
      const avgProved = Math.round(agg.provedSum / agg.count);
      const illusionGap = avgClaimed - avgProved;
      const status: ClassTopicAggregate['status'] =
        illusionGap >= 20 && avgProved < 75
          ? 'overconfident'
          : avgProved >= 75 && illusionGap <= 15
            ? 'proven'
            : 'shaky';
      return {
        topic,
        count: agg.count,
        avgClaimed,
        avgProved,
        illusionGap,
        overconfidentStudents: agg.red,
        status,
      };
    })
    .sort((a, b) => b.illusionGap - a.illusionGap || a.avgProved - b.avgProved);
}

export function encodeAnonymousShareCode(payload: {
  courseCode: string;
  entries: Array<{ topic: string; claimed: number; proved: number }>;
}): string {
  const compact = {
    v: 1,
    c: payload.courseCode.slice(0, 24),
    e: payload.entries.slice(0, 20).map((x) => [
      x.topic.slice(0, 90),
      Math.max(0, Math.min(100, Math.round(x.claimed))),
      Math.max(0, Math.min(100, Math.round(x.proved))),
    ]),
  };
  const json = JSON.stringify(compact);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return `SS1:${btoa(bin)}`;
}

export function decodeAnonymousShareCode(raw: string): AnonymousClassSubmission | null {
  try {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const json = trimmed.startsWith('SS1:')
      ? new TextDecoder().decode(Uint8Array.from(atob(trimmed.slice(4).trim()), (c) => c.charCodeAt(0)))
      : trimmed;
    const parsed = JSON.parse(json) as {
      c?: string;
      courseCode?: string;
      e?: Array<[string, number, number]>;
      entries?: Array<{ topic: string; claimed: number; proved: number }>;
    };
    const courseCode = String(parsed.c ?? parsed.courseCode ?? 'GEN').trim().slice(0, 24) || 'GEN';
    const rawEntries = Array.isArray(parsed.e)
      ? parsed.e.map((tuple) => ({
          topic: String(tuple?.[0] ?? '').trim().slice(0, 90),
          claimed: Math.max(0, Math.min(100, Math.round(Number(tuple?.[1]) || 0))),
          proved: Math.max(0, Math.min(100, Math.round(Number(tuple?.[2]) || 0))),
        }))
      : Array.isArray(parsed.entries)
        ? parsed.entries.map((o) => ({
            topic: String(o?.topic ?? '').trim().slice(0, 90),
            claimed: Math.max(0, Math.min(100, Math.round(Number(o?.claimed) || 0))),
            proved: Math.max(0, Math.min(100, Math.round(Number(o?.proved) || 0))),
          }))
        : [];
    const entries = rawEntries.filter((x) => x.topic.length > 0).slice(0, 20);
    if (entries.length === 0) return null;
    return {
      id: `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      courseCode,
      submittedAt: toLocalDateString(),
      isSample: false,
      entries,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 6. Exam forecast calibration seeds                                 */
/* ------------------------------------------------------------------ */

export function createSeededExamForecasts(): ExamForecastEntry[] {
  const today = toLocalDateString();
  return [
    {
      id: 'fc-seed-1',
      courseCode: 'CS201',
      label: 'Unit 1–2 Baseline Mock (sample)',
      predictedPercent: 82,
      actualPercent: 54,
      errorDelta: 28,
      luckyGuesses: 2,
      date: addDays(today, -9),
      source: 'sample',
    },
    {
      id: 'fc-seed-2',
      courseCode: 'CS201',
      label: 'Mid-Sem Practice 2 (sample)',
      predictedPercent: 78,
      actualPercent: 63,
      errorDelta: 15,
      luckyGuesses: 1,
      date: addDays(today, -5),
      source: 'sample',
    },
    {
      id: 'fc-seed-3',
      courseCode: 'CS201',
      label: 'Trees & Graphs Check (sample)',
      predictedPercent: 74,
      actualPercent: 70,
      errorDelta: 4,
      luckyGuesses: 0,
      date: addDays(today, -2),
      source: 'sample',
    },
  ];
}
