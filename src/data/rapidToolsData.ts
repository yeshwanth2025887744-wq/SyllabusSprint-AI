import type { CourseSprint, Difficulty } from '../types';
import { addDays, getDaysUntil, toLocalDateString } from '../utils/scheduler';

/* ================================================================== */
/* 1. TestCase-First Solver                                           */
/* ================================================================== */

export interface EdgeCaseItem {
  kind: 'Normal' | 'Boundary' | 'Tricky Edge Case';
  label: string;
  input: string;
  expectedOutput: string;
  observationHint: string;
  whyNaiveFails: string;
}

export interface TestCaseChallenge {
  topic: string;
  promptQuestion: string;
  cases: EdgeCaseItem[];
  deducedRule: string;
  invariant: string;
  fullExplanation: string;
  keyCheckpoints: string[];
  expectedKeywords: string[];
}

export const TEST_CASE_PRESETS: TestCaseChallenge[] = [
  {
    topic: 'Binary Search Loop Bounds & Midpoint',
    promptQuestion:
      'Inspect how the search window reacts across these three arrays. What exact loop condition, pointer update, and return rule handles all three without missing the target or looping forever?',
    cases: [
      {
        kind: 'Normal',
        label: 'Interior match in sorted array',
        input: 'arr = [2, 5, 9, 14, 21, 30], target = 14',
        expectedOutput: 'index = 3',
        observationHint: 'First mid is index 2 (value 9 < 14). Index 2 cannot be the answer anymore.',
        whyNaiveFails: 'Works even for sloppy bounds, which hides off-by-one bugs during lab demos.',
      },
      {
        kind: 'Boundary',
        label: 'Single-element matching array',
        input: 'arr = [42], target = 42',
        expectedOutput: 'index = 0',
        observationHint: 'Initially low = 0 and high = 0. Look closely at strict < versus <=.',
        whyNaiveFails: 'Writing while (low < high) skips checking index 0 entirely and wrongly returns -1.',
      },
      {
        kind: 'Tricky Edge Case',
        label: 'Missing value right between two neighbors',
        input: 'arr = [4, 10], target = 7',
        expectedOutput: 'index = -1 (terminates in 2 iterations)',
        observationHint: 'When arr[mid] = 4 < 7, what happens if you set low = mid instead of low = mid + 1?',
        whyNaiveFails: 'Setting low = mid traps floor((0 + 1) / 2) = 0 in an infinite loop.',
      },
    ],
    deducedRule:
      'Maintain a closed search interval [low, high] using while (low <= high), compute mid = low + Math.floor((high - low) / 2), strictly exclude mid via low = mid + 1 or high = mid - 1, and return -1 once low > high.',
    invariant: 'If target exists in arr, it always lies inside the inclusive slice arr[low..high].',
    fullExplanation:
      'Because both low and high remain inclusive candidates, the interval still holds one unchecked element when low === high (solving Case 2). Once arr[mid] is compared and does not match, keeping mid inside the interval violates strict shrinking and causes an infinite loop when high - low === 1 (Case 3). Computing mid from the offset low + (high - low) / 2 also avoids 32-bit integer overflow in C/C++/Java.',
    keyCheckpoints: [
      'Loop runs while low <= high for inclusive endpoints',
      'Updates exclude checked midpoint (mid + 1 and mid - 1)',
      'Safe midpoint formula avoids signed integer overflow',
    ],
    expectedKeywords: ['<=', 'low <= high', 'mid + 1', 'mid - 1', 'inclusive', 'exclude', 'shrink', 'infinite', 'overflow', '-1'],
  },
  {
    topic: "Banker's Algorithm Safe-State Check",
    promptQuestion:
      'Given total available resources and each process’s remaining Need vector, when is a system genuinely safe versus unsafe/deadlock-prone?',
    cases: [
      {
        kind: 'Normal',
        label: 'Clear runnable chain',
        input: 'Avail = [3], Need = [P0: 2, P1: 4], Alloc = [P0: 2, P1: 1]',
        expectedOutput: 'SAFE -> <P0, P1>',
        observationHint: 'After P0 finishes, Work rises to 3 + 2 = 5, not 3 - 2.',
        whyNaiveFails: 'Subtracting P0’s Need without reclaiming its Allocation falsely marks recoverable states unsafe.',
      },
      {
        kind: 'Boundary',
        label: 'Exact resource match with zero slack',
        input: 'Avail = [2, 1], Need = [P0: (2, 1)], Alloc = [P0: (1, 0)]',
        expectedOutput: 'SAFE -> <P0>',
        observationHint: 'Every coordinate of Need[i] must satisfy Need[i][r] <= Work[r].',
        whyNaiveFails: 'Using strict inequality (<) rejects exact fits even though P0 can run to completion.',
      },
      {
        kind: 'Tricky Edge Case',
        label: 'One resource plentiful, one resource short by 1',
        input: 'Avail = [9, 0], Need = [P0: (1, 1), P1: (2, 1)], Alloc = [P0: (0, 2), P1: (1, 1)]',
        expectedOutput: 'UNSAFE (no process qualifies)',
        observationHint: 'Total scalar sum of Avail is 9, far larger than any row sum—why does nothing start?',
        whyNaiveFails: 'Comparing summed resource counts instead of component-wise vectors hides single-resource starvation.',
      },
    ],
    deducedRule:
      'Repeatedly pick any unfinished process whose Need vector is component-wise <= Work across every resource type, mark it finished, and release its Allocation into Work (Work += Alloc[i]). Safe iff all n processes finish.',
    invariant: 'Work tracks the guaranteed free resource vector once all already-sequenced processes terminate.',
    fullExplanation:
      'Safety is checked vector-by-vector across distinct resource classes (Case 3)—extra printers never substitute for a missing tape drive. Equality is sufficient to execute (Case 2), and upon simulated completion the process hands back every unit it currently holds in Allocation (Case 1).',
    keyCheckpoints: [
      'Compare Need[i] <= Work component-wise for every resource type',
      'On finishing, add Allocation[i] back into Work',
      'State is safe only if all processes can be ordered',
    ],
    expectedKeywords: ['need', 'work', '<=', 'alloc', 'allocation', 'release', 'add', 'vector', 'every', 'component', 'all'],
  },
  {
    topic: 'Dijkstra Shortest Path Relaxation',
    promptQuestion:
      'Look at the distances settled across these three small weighted graphs. When is popping a vertex from the min-heap guaranteed to lock in its true shortest distance?',
    cases: [
      {
        kind: 'Normal',
        label: 'Indirect path beats direct edge',
        input: 'S->A (10), S->B (3), B->A (4); source = S',
        expectedOutput: 'dist[B] = 3, dist[A] = 7',
        observationHint: 'B is popped before A because 3 < 10, relaxing A down from 10 to 7.',
        whyNaiveFails: 'Stopping as soon as A is first discovered (BFS-style) locks in the suboptimal cost 10.',
      },
      {
        kind: 'Boundary',
        label: 'Zero-weight directed chain',
        input: 'S->A (0), A->B (0), S->B (1); source = S',
        expectedOutput: 'dist[A] = 0, dist[B] = 0',
        observationHint: 'Zero weights never decrease an already accumulated path total.',
        whyNaiveFails: 'Treating 0 weight as “no edge” in an adjacency matrix silently drops valid zero-cost transitions.',
      },
      {
        kind: 'Tricky Edge Case',
        label: 'Negative edge leading into an already settled node',
        input: 'S->A (4), S->B (5), B->A (-3); source = S',
        expectedOutput: 'True dist[A] = 2 (Dijkstra wrongly settles 4)',
        observationHint: 'A is finalized at 4 while B waits at 5, because Dijkstra assumes paths extending from 5 can never drop below 4.',
        whyNaiveFails: 'Finalizing popped nodes breaks when any reachable edge weight is strictly negative; use Bellman-Ford.',
      },
    ],
    deducedRule:
      'Pop the unsettled node u with minimum tentative dist[u], finalize it, and relax each outgoing edge (u, v, w) when dist[u] + w < dist[v]—valid strictly when all edge weights satisfy w >= 0.',
    invariant: 'With non-negative edge weights, the first time a node is extracted from the min-heap its dist equals the global minimum.',
    fullExplanation:
      'Greedy finalization relies on monotonicity: adding non-negative edges (including 0, Case 2) cannot shrink a path’s cost. So waiting paths with dist >= dist[u] can never undercut u later. A single negative edge (Case 3) breaks that proof and requires repeated full-edge relaxation (Bellman-Ford).',
    keyCheckpoints: [
      'Finalize node only on min-heap extraction, not first discovery',
      'Relax edge if dist[u] + w < dist[v]',
      'Requires non-negative edge weights (w >= 0)',
    ],
    expectedKeywords: ['min', 'heap', 'non-negative', 'negative', '>= 0', 'relax', 'pop', 'finalize', 'bellman', 'smaller'],
  },
];

export function evaluateHypothesisOffline(
  challenge: TestCaseChallenge,
  hypothesis: string,
): { verdict: 'Spot on' | 'Partially right' | 'Needs sharper rule'; matched: number; total: number; note: string } {
  const normalized = hypothesis.toLowerCase();
  const hits = challenge.expectedKeywords.filter((kw) => normalized.includes(kw.toLowerCase()));
  const matched = hits.length;
  const target = Math.min(4, Math.max(2, Math.ceil(challenge.expectedKeywords.length * 0.35)));
  if (matched >= target && hypothesis.trim().length >= 30) {
    return {
      verdict: 'Spot on',
      matched,
      total: challenge.expectedKeywords.length,
      note: `You caught the core mechanism (${hits.slice(0, 4).join(', ')}). Compare your wording against the formal invariant below to tighten exam phrasing.`,
    };
  }
  if (matched >= 1) {
    return {
      verdict: 'Partially right',
      matched,
      total: challenge.expectedKeywords.length,
      note: `Good instinct on ${hits.slice(0, 2).join(', ')}, but inspect the boundary and tricky edge case again—check the exact inequality or update rule.`,
    };
  }
  return {
    verdict: 'Needs sharper rule',
    matched: 0,
    total: challenge.expectedKeywords.length,
    note: 'Your rule missed the condition separating the normal case from the tricky edge case. Compare each checkpoint below against what you expected.',
  };
}

/* ================================================================== */
/* 2. Concept-vs-Code Trace Visualizer                                */
/* ================================================================== */

export interface TraceVariable {
  name: string;
  value: string;
  previousValue?: string;
  changed: boolean;
}

export interface TraceStep {
  step: number;
  line: number;
  explanation: string;
  variables: TraceVariable[];
  callStack: string[];
  output: string;
  highlightNote: string;
}

export interface CodeTraceResult {
  title: string;
  language: string;
  sampleInput: string;
  codeLines: string[];
  complexity: string;
  finalOutput: string;
  keyTakeaway: string;
  steps: TraceStep[];
}

export const CODE_TRACE_PRESETS: CodeTraceResult[] = [
  {
    title: 'Binary Search on Sorted Array',
    language: 'pseudocode',
    sampleInput: 'arr = [2, 5, 9, 14, 21, 30], target = 14',
    codeLines: [
      'function binarySearch(arr, target):',
      '  low = 0, high = len(arr) - 1',
      '  while low <= high:',
      '    mid = low + floor((high - low) / 2)',
      '    if arr[mid] == target: return mid',
      '    else if arr[mid] < target: low = mid + 1',
      '    else: high = mid - 1',
      '  return -1',
    ],
    complexity: 'Time O(log n) · Space O(1)',
    finalOutput: 'Returned index 3 in 2 comparisons',
    keyTakeaway: 'Every rejected comparison discards mid itself plus an entire half, halving the candidate window.',
    steps: [
      {
        step: 1,
        line: 2,
        explanation: 'Initialize inclusive pointers spanning the whole 6-element array [0..5].',
        variables: [
          { name: 'low', value: '0', changed: true },
          { name: 'high', value: '5', changed: true },
          { name: 'mid', value: '—', changed: false },
          { name: 'arr[mid]', value: '—', changed: false },
          { name: 'target', value: '14', changed: false },
        ],
        callStack: ['binarySearch([2,5,9,14,21,30], 14)'],
        output: 'Window size = 6 indices',
        highlightNote: 'Invariant holds: 14 is inside arr[0..5].',
      },
      {
        step: 2,
        line: 3,
        explanation: 'Check loop guard: low (0) <= high (5) is true, so enter iteration 1.',
        variables: [
          { name: 'low', value: '0', changed: false },
          { name: 'high', value: '5', changed: false },
          { name: 'mid', value: '—', changed: false },
          { name: 'arr[mid]', value: '—', changed: false },
          { name: 'low <= high', value: 'true', changed: true },
        ],
        callStack: ['binarySearch([2,5,9,14,21,30], 14)'],
        output: 'Iteration 1 started',
        highlightNote: 'Active slice: [2, 5, 9, 14, 21, 30]',
      },
      {
        step: 3,
        line: 4,
        explanation: 'Compute midpoint safely: 0 + floor((5 - 0) / 2) = 2, inspecting arr[2] = 9.',
        variables: [
          { name: 'low', value: '0', changed: false },
          { name: 'high', value: '5', changed: false },
          { name: 'mid', value: '2', previousValue: '—', changed: true },
          { name: 'arr[mid]', value: '9', previousValue: '—', changed: true },
          { name: 'target', value: '14', changed: false },
        ],
        callStack: ['binarySearch([2,5,9,14,21,30], 14)'],
        output: 'Probe index 2 -> value 9',
        highlightNote: 'Comparing 9 against target 14.',
      },
      {
        step: 4,
        line: 6,
        explanation: 'Since arr[2] = 9 < 14, discard indices 0, 1, and 2 by advancing low to mid + 1 = 3.',
        variables: [
          { name: 'low', value: '3', previousValue: '0', changed: true },
          { name: 'high', value: '5', changed: false },
          { name: 'mid', value: '2', changed: false },
          { name: 'arr[mid]', value: '9', changed: false },
          { name: 'target', value: '14', changed: false },
        ],
        callStack: ['binarySearch([2,5,9,14,21,30], 14)'],
        output: 'Discarded left half [2, 5, 9]',
        highlightNote: 'Active slice shrinks from 6 elements to 3: [14, 21, 30].',
      },
      {
        step: 5,
        line: 4,
        explanation: 'Loop guard 3 <= 5 passes. New midpoint: 3 + floor((5 - 3) / 2) = 4, reading arr[4] = 21.',
        variables: [
          { name: 'low', value: '3', changed: false },
          { name: 'high', value: '5', changed: false },
          { name: 'mid', value: '4', previousValue: '2', changed: true },
          { name: 'arr[mid]', value: '21', previousValue: '9', changed: true },
          { name: 'target', value: '14', changed: false },
        ],
        callStack: ['binarySearch([2,5,9,14,21,30], 14)'],
        output: 'Probe index 4 -> value 21',
        highlightNote: '21 overshoots target 14.',
      },
      {
        step: 6,
        line: 7,
        explanation: 'Because 21 > 14, drop indices 4 and 5 by pulling high down to mid - 1 = 3.',
        variables: [
          { name: 'low', value: '3', changed: false },
          { name: 'high', value: '3', previousValue: '5', changed: true },
          { name: 'mid', value: '4', changed: false },
          { name: 'arr[mid]', value: '21', changed: false },
          { name: 'target', value: '14', changed: false },
        ],
        callStack: ['binarySearch([2,5,9,14,21,30], 14)'],
        output: 'Discarded right half [21, 30]',
        highlightNote: 'Notice low == high == 3; while (low < high) would bug out right here.',
      },
      {
        step: 7,
        line: 5,
        explanation: 'Compute mid = 3. arr[3] == 14 matches target, returning index 3 immediately.',
        variables: [
          { name: 'low', value: '3', changed: false },
          { name: 'high', value: '3', changed: false },
          { name: 'mid', value: '3', previousValue: '4', changed: true },
          { name: 'arr[mid]', value: '14', previousValue: '21', changed: true },
          { name: 'return', value: '3', changed: true },
        ],
        callStack: ['binarySearch -> returns 3'],
        output: 'MATCH: return 3',
        highlightNote: 'Done in 3 probes for n = 6.',
      },
    ],
  },
  {
    title: "Kadane's Maximum Subarray Sum",
    language: 'pseudocode',
    sampleInput: 'nums = [-2, 5, -1, 4, -8, 6]',
    codeLines: [
      'function maxSubarray(nums):',
      '  curr = nums[0], best = nums[0]',
      '  for i from 1 to len(nums) - 1:',
      '    curr = max(nums[i], curr + nums[i])',
      '    best = max(best, curr)',
      '  return best',
    ],
    complexity: 'Time O(n) · Space O(1)',
    finalOutput: 'best = 8 (subarray [5, -1, 4])',
    keyTakeaway: 'Whenever the running sum drags down the new element (curr < 0), starting fresh at nums[i] strictly dominates extending.',
    steps: [
      {
        step: 1,
        line: 2,
        explanation: 'Seed both running sum (curr) and global record (best) with nums[0] = -2 (never 0, so all-negative arrays still work).',
        variables: [
          { name: 'i', value: '0', changed: true },
          { name: 'nums[i]', value: '-2', changed: true },
          { name: 'curr', value: '-2', changed: true },
          { name: 'best', value: '-2', changed: true },
        ],
        callStack: ['maxSubarray([-2,5,-1,4,-8,6])'],
        output: 'Seeded window: [-2]',
        highlightNote: 'Initializing to nums[0] protects against negative-only inputs.',
      },
      {
        step: 2,
        line: 4,
        explanation: 'At i = 1 (val = 5): max(5, -2 + 5) = 5. Drop the negative prefix [-2] and restart at 5.',
        variables: [
          { name: 'i', value: '1', previousValue: '0', changed: true },
          { name: 'nums[i]', value: '5', previousValue: '-2', changed: true },
          { name: 'curr', value: '5', previousValue: '-2', changed: true },
          { name: 'best', value: '5', previousValue: '-2', changed: true },
        ],
        callStack: ['maxSubarray([-2,5,-1,4,-8,6])'],
        output: 'Restarted window: [5] -> new best 5',
        highlightNote: 'Negative prefix discarded cleanly.',
      },
      {
        step: 3,
        line: 4,
        explanation: 'At i = 2 (val = -1): max(-1, 5 + (-1)) = 4. Keep extending because 4 > -1, while best stays 5.',
        variables: [
          { name: 'i', value: '2', previousValue: '1', changed: true },
          { name: 'nums[i]', value: '-1', previousValue: '5', changed: true },
          { name: 'curr', value: '4', previousValue: '5', changed: true },
          { name: 'best', value: '5', changed: false },
        ],
        callStack: ['maxSubarray([-2,5,-1,4,-8,6])'],
        output: 'Window: [5, -1] (sum 4); best stays 5',
        highlightNote: 'Tolerating a small dip keeps a profitable prefix alive.',
      },
      {
        step: 4,
        line: 5,
        explanation: 'At i = 3 (val = 4): curr jumps to 4 + 4 = 8, beating best (5) so best updates to 8.',
        variables: [
          { name: 'i', value: '3', previousValue: '2', changed: true },
          { name: 'nums[i]', value: '4', previousValue: '-1', changed: true },
          { name: 'curr', value: '8', previousValue: '4', changed: true },
          { name: 'best', value: '8', previousValue: '5', changed: true },
        ],
        callStack: ['maxSubarray([-2,5,-1,4,-8,6])'],
        output: 'Window: [5, -1, 4] -> new best 8',
        highlightNote: 'Keeping the earlier prefix paid off immediately.',
      },
      {
        step: 5,
        line: 4,
        explanation: 'At i = 4 (val = -8): curr drops to max(-8, 8 - 8) = 0; best remembers 8.',
        variables: [
          { name: 'i', value: '4', previousValue: '3', changed: true },
          { name: 'nums[i]', value: '-8', previousValue: '4', changed: true },
          { name: 'curr', value: '0', previousValue: '8', changed: true },
          { name: 'best', value: '8', changed: false },
        ],
        callStack: ['maxSubarray([-2,5,-1,4,-8,6])'],
        output: 'Sum dipped to 0; best remains 8',
        highlightNote: 'Separating curr from best stops crashes from erasing prior peaks.',
      },
      {
        step: 6,
        line: 6,
        explanation: 'At i = 5 (val = 6): curr = max(6, 0 + 6) = 6. Loop ends and returns best = 8.',
        variables: [
          { name: 'i', value: '5', previousValue: '4', changed: true },
          { name: 'nums[i]', value: '6', previousValue: '-8', changed: true },
          { name: 'curr', value: '6', previousValue: '0', changed: true },
          { name: 'best', value: '8', changed: false },
        ],
        callStack: ['maxSubarray -> returns 8'],
        output: 'RETURN 8',
        highlightNote: 'Final answer comes from [5, -1, 4].',
      },
    ],
  },
  {
    title: 'Recursive Factorial Call Stack',
    language: 'pseudocode',
    sampleInput: 'n = 4',
    codeLines: [
      'function fact(n):',
      '  if n <= 1: return 1',
      '  sub = fact(n - 1)',
      '  return n * sub',
    ],
    complexity: 'Time O(n) · Stack Space O(n)',
    finalOutput: '24',
    keyTakeaway: 'No multiplication executes while winding down the stack; every frame pauses at line 3 until the base case returns.',
    steps: [
      {
        step: 1,
        line: 3,
        explanation: 'fact(4) sees 4 > 1 and suspends at line 3 waiting for fact(3).',
        variables: [
          { name: 'n', value: '4', changed: true },
          { name: 'sub', value: 'waiting…', changed: true },
        ],
        callStack: ['fact(4) [line 3]'],
        output: 'Push frame fact(4)',
        highlightNote: 'Depth 1 of 4.',
      },
      {
        step: 2,
        line: 3,
        explanation: 'fact(3) pauses waiting for fact(2), stacking on top of fact(4).',
        variables: [
          { name: 'n', value: '3', previousValue: '4', changed: true },
          { name: 'sub', value: 'waiting…', changed: false },
        ],
        callStack: ['fact(4) [line 3]', 'fact(3) [line 3]'],
        output: 'Push frame fact(3)',
        highlightNote: 'Depth 2 of 4.',
      },
      {
        step: 3,
        line: 3,
        explanation: 'fact(2) pauses waiting for fact(1). Still zero multiplications done.',
        variables: [
          { name: 'n', value: '2', previousValue: '3', changed: true },
          { name: 'sub', value: 'waiting…', changed: false },
        ],
        callStack: ['fact(4) [line 3]', 'fact(3) [line 3]', 'fact(2) [line 3]'],
        output: 'Push frame fact(2)',
        highlightNote: 'Depth 3 of 4.',
      },
      {
        step: 4,
        line: 2,
        explanation: 'Base case hit! fact(1) returns 1 immediately and begins unwinding the stack.',
        variables: [
          { name: 'n', value: '1', previousValue: '2', changed: true },
          { name: 'return', value: '1', changed: true },
        ],
        callStack: ['fact(4) [line 3]', 'fact(3) [line 3]', 'fact(2) [line 3]', 'fact(1) -> 1'],
        output: 'Base case hit: returns 1',
        highlightNote: 'Peak stack height = 4 frames.',
      },
      {
        step: 5,
        line: 4,
        explanation: 'fact(2) resumes with sub = 1 and returns 2 * 1 = 2.',
        variables: [
          { name: 'n', value: '2', previousValue: '1', changed: true },
          { name: 'sub', value: '1', changed: true },
          { name: 'return', value: '2', changed: true },
        ],
        callStack: ['fact(4) [line 3]', 'fact(3) [line 3]', 'fact(2) -> 2'],
        output: 'Unwind: 2 * 1 = 2',
        highlightNote: 'Pop fact(2).',
      },
      {
        step: 6,
        line: 4,
        explanation: 'fact(3) resumes with sub = 2 and returns 3 * 2 = 6.',
        variables: [
          { name: 'n', value: '3', previousValue: '2', changed: true },
          { name: 'sub', value: '2', previousValue: '1', changed: true },
          { name: 'return', value: '6', previousValue: '2', changed: true },
        ],
        callStack: ['fact(4) [line 3]', 'fact(3) -> 6'],
        output: 'Unwind: 3 * 2 = 6',
        highlightNote: 'Pop fact(3).',
      },
      {
        step: 7,
        line: 4,
        explanation: 'fact(4) resumes with sub = 6 and computes the final answer 4 * 6 = 24.',
        variables: [
          { name: 'n', value: '4', previousValue: '3', changed: true },
          { name: 'sub', value: '6', previousValue: '2', changed: true },
          { name: 'return', value: '24', previousValue: '6', changed: true },
        ],
        callStack: ['fact(4) -> 24'],
        output: 'RETURN 24',
        highlightNote: 'Stack empty after return.',
      },
    ],
  },
];

/* ================================================================== */
/* 3. Lecture-to-CheatSheet Compactor                                 */
/* ================================================================== */

export interface CheatSheetResult {
  title: string;
  subtitle: string;
  definitions: Array<{ term: string; meaning: string }>;
  formulasAndSyntax: Array<{ label: string; expression: string; note: string }>;
  pitfalls: string[];
  fiveMinChecklist: string[];
}

export const SAMPLE_LECTURE_NOTES = `Virtual Memory & Paging — Lecture 11 Notes
Virtual memory decouples logical addresses seen by a process from physical RAM frames so programs larger than RAM can execute via demand paging.
A logical address of m bits with page size 2^n bytes splits into page number p (top m - n bits) and page offset d (bottom n bits). Offset d never changes during translation!
Page Table maps page number p to frame number f, storing valid/invalid bit, dirty (modified) bit, and reference bit.
Translation Lookaside Buffer (TLB): small, fast associative hardware cache holding recent (p -> f) translations.
Effective Memory Access Time formula: EMAT = h * (c + m) + (1 - h) * (c + 2m), where h is TLB hit ratio, c is TLB lookup latency, and m is RAM access time.
With k-level hierarchical paging on a TLB miss, memory lookup requires (k + 1) RAM accesses instead of 2m.
Page Fault happens when the valid bit is 0. OS traps, swaps victim frame out to disk ONLY if dirty bit = 1, loads required page, updates page table, and restarts instruction.
Effective Access Time with page fault rate p: EAT = (1 - p) * ma + p * page_fault_service_time.
Page Replacement Algorithms: FIFO suffers from Belady's anomaly (more frames can cause MORE page faults!). Optimal (Belady/OPT) replaces the page unused longest in the future — optimal lower bound, not implementable online. LRU approximates OPT and is a stack algorithm, so it never suffers Belady's anomaly.
Thrashing occurs when working sets exceed available frames and the CPU spends more time paging than executing instructions. Fix using Working-Set model or Page-Fault Frequency (PFF) control.
Watch out: in exam numericals students forget to convert hit ratio from percentage (e.g. 90% = 0.9), add c only once on a TLB miss, and double-check whether page fault time is in milliseconds while RAM access is in nanoseconds (1 ms = 1,000,000 ns).`;

export const OFFLINE_CHEATSHEET_PRESET: CheatSheetResult = {
  title: 'Virtual Memory, Paging & Page Replacement',
  subtitle: 'One-page exam & lab reference sheet · Demand paging, TLB EMAT, replacement traps',
  definitions: [
    {
      term: 'Demand paging',
      meaning: 'Loads pages into physical RAM frames only when referenced, allowing processes larger than physical memory.',
    },
    {
      term: 'TLB (Translation Lookaside Buffer)',
      meaning: 'High-speed associative hardware cache holding recent virtual page-to-frame (p → f) mappings.',
    },
    {
      term: 'Dirty bit',
      meaning: 'Page-table flag set on write; a victim page is written back to disk during swap-out only if dirty = 1.',
    },
    {
      term: 'Belady’s anomaly',
      meaning: 'Counter-intuitive jump in page faults when allocating extra frames—occurs in FIFO, never in LRU or OPT.',
    },
    {
      term: 'Thrashing',
      meaning: 'Collapse in CPU utilization when combined working sets exceed RAM and the OS spends most cycles paging.',
    },
  ],
  formulasAndSyntax: [
    {
      label: 'Address bit split',
      expression: 'p = top (m − n) bits,  d = bottom n bits  (page size = 2^n)',
      note: 'Offset d is copied unchanged into the physical address.',
    },
    {
      label: 'TLB Effective Memory Access Time',
      expression: 'EMAT = h·(c + m) + (1 − h)·(c + 2m)',
      note: 'h = hit ratio (0–1), c = TLB latency, m = single RAM read.',
    },
    {
      label: 'k-level page table (TLB miss)',
      expression: 'Miss cost = c + (k + 1)·m',
      note: 'Each table level takes one RAM read plus one for the actual word.',
    },
    {
      label: 'Page-fault EAT',
      expression: 'EAT = (1 − p)·ma + p·t_fault',
      note: 'Convert units first: 1 ms = 10⁶ ns; 1 µs = 10³ ns.',
    },
    {
      label: 'Number of page-table entries',
      expression: 'Entries = 2^(m − n)   |   Table size = Entries × PTE size',
      note: 'Align byte vs. bit units before multiplying.',
    },
  ],
  pitfalls: [
    'Don’t drop TLB lookup latency c inside the miss term—the TLB is always probed first before walking RAM.',
    'Convert milliseconds (page-fault service time) to nanoseconds before plugging into EAT.',
    'Check whether the question includes dirty-bit write-back overhead on a fraction of page faults.',
    'FIFO can worsen with extra frames; never mark “LRU shows Belady’s anomaly” on MCQs.',
  ],
  fiveMinChecklist: [
    'Split a 32-bit address with 4 KB pages (n = 12, p = 20 bits) cleanly from memory.',
    'Solve one EMAT numerical with 95% TLB hit rate, checking both hit and miss paths.',
    'Trace 8 references on 3 frames with FIFO, LRU, and Optimal without miscounting cold misses.',
    'State the 5 steps the OS runs on a page fault (trap → pick victim → write if dirty → load → restart).',
    'Recall both thrashing remedies: Working-Set window and Page-Fault Frequency (PFF) bounds.',
  ],
};

export function compactCheatSheetOffline(rawTitle: string, notes: string): CheatSheetResult {
  const trimmed = notes.trim();
  if (!trimmed || trimmed === SAMPLE_LECTURE_NOTES.trim()) {
    return OFFLINE_CHEATSHEET_PRESET;
  }
  const lines = trimmed
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 16);

  const definitions: Array<{ term: string; meaning: string }> = [];
  const formulasAndSyntax: Array<{ label: string; expression: string; note: string }> = [];
  const pitfalls: string[] = [];

  for (const line of lines) {
    if (/(watch out|pitfall|avoid|never|don't|forget|mistake|trap|warning|careful|anomaly)/i.test(line)) {
      if (pitfalls.length < 5) pitfalls.push(line);
      continue;
    }
    if (/[=<>^*/]|O\([^)]+\)|2\^|\bformula\b/i.test(line) && line.length < 180) {
      const [left, ...rest] = line.split(':');
      if (rest.length > 0 && left.length < 48) {
        formulasAndSyntax.push({ label: left.trim(), expression: rest.join(':').trim(), note: 'Verify units and variable bounds.' });
      } else {
        formulasAndSyntax.push({ label: `Rule ${formulasAndSyntax.length + 1}`, expression: line, note: 'Extracted expression from notes.' });
      }
      if (formulasAndSyntax.length >= 6) continue;
      continue;
    }
    const colonIdx = line.indexOf(':');
    if (colonIdx > 2 && colonIdx < 48) {
      definitions.push({ term: line.slice(0, colonIdx).trim(), meaning: line.slice(colonIdx + 1).trim() });
    } else {
      const isMatch = line.match(/^([A-Z][A-Za-z0-9\s/-]{2,36})\s+(is|are|maps|occurs|means|defines)\s+(.+)$/);
      if (isMatch) {
        definitions.push({ term: isMatch[1].trim(), meaning: `${isMatch[2]} ${isMatch[3]}` });
      } else if (definitions.length < 5) {
        definitions.push({ term: `Key point ${definitions.length + 1}`, meaning: line });
      }
    }
  }

  return {
    title: rawTitle.trim() || lines[0]?.slice(0, 60) || 'Compacted Reference Sheet',
    subtitle: `Offline one-page compaction · ${lines.length} statements condensed`,
    definitions: definitions.slice(0, 6).length > 0 ? definitions.slice(0, 6) : [{ term: 'Summary', meaning: trimmed.slice(0, 220) }],
    formulasAndSyntax:
      formulasAndSyntax.slice(0, 5).length > 0
        ? formulasAndSyntax.slice(0, 5)
        : [{ label: 'Core syntax / rule', expression: 'No explicit “=” equations detected—add formulas using “Name: expr = …” lines.', note: 'Run live Gemini compaction for inferred rules.' }],
    pitfalls:
      pitfalls.length > 0
        ? pitfalls
        : ['Double-check boundary conditions, units, and edge inputs before finalizing exam answers.'],
    fiveMinChecklist: [
      ...definitions.slice(0, 3).map((d) => `Define “${d.term}” in one plain sentence without peeking.`),
      ...formulasAndSyntax.slice(0, 2).map((f) => `Write out ${f.label} and test it on a tiny numerical example.`),
    ].slice(0, 5),
  };
}

export function cheatSheetToMarkdown(sheet: CheatSheetResult): string {
  const parts = [
    `# ${sheet.title}`,
    `_${sheet.subtitle}_`,
    '',
    '## Core Definitions',
    ...sheet.definitions.map((d) => `- **${d.term}**: ${d.meaning}`),
    '',
    '## Key Formulas & Syntax',
    ...sheet.formulasAndSyntax.map((f) => `- **${f.label}**: \`${f.expression}\` — ${f.note}`),
    '',
    '## Common Pitfalls',
    ...sheet.pitfalls.map((p) => `- ${p}`),
    '',
    '## 5-Minute Pre-Exam Scan Checklist',
    ...sheet.fiveMinChecklist.map((c) => `- [ ] ${c}`),
  ];
  return parts.join('\n');
}

/* ================================================================== */
/* 4. Syllabus-to-Timeline Back-Planner                               */
/* ================================================================== */

export interface BackPlanTopicInput {
  id: string;
  title: string;
  baseHours: number;
  difficulty: Difficulty;
}

export interface BackPlanBlock {
  topicId: string;
  title: string;
  difficulty: Difficulty;
  hours: number;
  kind: 'study' | 'buffer';
}

export interface BackPlanDay {
  date: string;
  daysBeforeDeadline: number;
  isBuffer: boolean;
  isDeadline: boolean;
  capacityHours: number;
  allocatedHours: number;
  blocks: BackPlanBlock[];
}

export interface BackPlanSchedule {
  days: BackPlanDay[];
  totalAvailableDays: number;
  studyDays: number;
  bufferDays: number;
  totalWeightedHours: number;
  totalStudyCapacity: number;
  overflowHours: number;
  recommendedDailyHours: number;
  firstStartDate: string;
}

export const DIFFICULTY_WEIGHT: Record<Difficulty, number> = {
  Easy: 0.75,
  Medium: 1.0,
  Hard: 1.35,
};

export const DEMO_DAY_PRESET_TOPICS: BackPlanTopicInput[] = [
  { id: 'dd-1', title: 'Lock problem statement, user metric & core workflow', baseHours: 1.5, difficulty: 'Easy' },
  { id: 'dd-2', title: 'Build end-to-end live screen with preloaded sample inputs', baseHours: 3.5, difficulty: 'Hard' },
  { id: 'dd-3', title: 'Wire Gemini JSON backend + offline fallback reliability', baseHours: 3.0, difficulty: 'Hard' },
  { id: 'dd-4', title: 'Test edge cases, mobile layout & zero-error console', baseHours: 2.0, difficulty: 'Medium' },
  { id: 'dd-5', title: 'Draft 7-slide deck (01/07 – 07/07) & remove instructions slide', baseHours: 2.0, difficulty: 'Medium' },
  { id: 'dd-6', title: 'Rehearse 3-minute live demo + tough judge Q&A', baseHours: 1.5, difficulty: 'Easy' },
];

export function topicsFromSprint(sprint: CourseSprint): BackPlanTopicInput[] {
  const remaining = sprint.modules.filter((m) => !m.completed);
  const pool = remaining.length > 0 ? remaining : sprint.modules;
  return pool.slice(0, 12).map((m) => ({
    id: m.id,
    title: m.title,
    baseHours: m.estimatedHours,
    difficulty: m.difficulty,
  }));
}

export function buildReverseTimeline(params: {
  deadlineDate: string;
  dailyHours: number;
  bufferDays: number;
  topics: BackPlanTopicInput[];
  today?: string;
}): BackPlanSchedule {
  const today = params.today ?? toLocalDateString();
  const rawSpan = getDaysUntil(params.deadlineDate, today);
  const totalAvailableDays = Math.max(1, Math.min(45, rawSpan));
  const dailyCap = Math.max(0.5, Math.min(14, params.dailyHours));
  const safeBuffer = Math.min(Math.max(0, params.bufferDays), Math.max(0, totalAvailableDays - 1));
  const studyDaysCount = Math.max(1, totalAvailableDays - safeBuffer);

  // Build calendar forward [today .. deadline - 1], then walk backward from last study day
  const days: BackPlanDay[] = [];
  for (let offset = 0; offset < totalAvailableDays; offset++) {
    const date = addDays(today, offset);
    const daysBeforeDeadline = totalAvailableDays - offset;
    const isBuffer = offset >= studyDaysCount;
    days.push({
      date,
      daysBeforeDeadline,
      isBuffer,
      isDeadline: daysBeforeDeadline === 0,
      capacityHours: dailyCap,
      allocatedHours: isBuffer ? dailyCap : 0,
      blocks: isBuffer
        ? [
            {
              topicId: `buf-${offset}`,
              title:
                daysBeforeDeadline === 1
                  ? 'Final light recap, formula scan & rest (no new heavy topics)'
                  : 'Protected revision buffer — timed practice & weak-spot repair',
              difficulty: 'Medium',
              hours: Math.round(dailyCap * 10) / 10,
              kind: 'buffer',
            },
          ]
        : [],
    });
  }

  // Weight hours by difficulty and reverse-assign from right before the buffer back to today
  const weighted = params.topics.map((t) => ({
    ...t,
    remaining: Math.max(0.5, Math.round(t.baseHours * DIFFICULTY_WEIGHT[t.difficulty] * 2) / 2),
  }));
  const totalWeightedHours = Math.round(weighted.reduce((s, t) => s + t.remaining, 0) * 10) / 10;

  let dayCursor = studyDaysCount - 1;
  for (let i = weighted.length - 1; i >= 0; i--) {
    const item = weighted[i];
    let left = item.remaining;
    while (left > 0.05 && dayCursor >= 0) {
      const slot = days[dayCursor];
      const free = Math.round((slot.capacityHours - slot.allocatedHours) * 10) / 10;
      if (free <= 0.05) {
        dayCursor--;
        continue;
      }
      const chunk = Math.min(left, free);
      slot.blocks.unshift({
        topicId: item.id,
        title: item.title,
        difficulty: item.difficulty,
        hours: Math.round(chunk * 10) / 10,
        kind: 'study',
      });
      slot.allocatedHours = Math.round((slot.allocatedHours + chunk) * 10) / 10;
      left = Math.round((left - chunk) * 10) / 10;
      if (slot.allocatedHours >= slot.capacityHours - 0.05) {
        dayCursor--;
      }
    }
    item.remaining = left;
  }

  const overflowHours = Math.round(weighted.reduce((s, t) => s + t.remaining, 0) * 10) / 10;
  const totalStudyCapacity = Math.round(studyDaysCount * dailyCap * 10) / 10;
  const recommendedDailyHours = Math.round((totalWeightedHours / studyDaysCount) * 10) / 10;
  const firstActive = days.find((d) => d.blocks.length > 0 && !d.isBuffer);

  return {
    days,
    totalAvailableDays,
    studyDays: studyDaysCount,
    bufferDays: safeBuffer,
    totalWeightedHours,
    totalStudyCapacity,
    overflowHours,
    recommendedDailyHours,
    firstStartDate: firstActive?.date ?? today,
  };
}

/* ================================================================== */
/* 5. Plain-English Presentation Refiner                              */
/* ================================================================== */

export interface PlainEnglishResult {
  audience: string;
  estimatedSeconds: number;
  rewrites: Array<{
    originalBullet: string;
    spokenLine: string;
    pacingCue: string;
  }>;
  jargonSwaps: Array<{ jargon: string; plain: string }>;
  likelyQuestions: Array<{ question: string; crispAnswer: string }>;
}

export const SAMPLE_JARGON_SLIDES = `• Leverages an automated multi-modal semantic decomposition pipeline to optimize heterogeneous curricular artifact ingestion.
• Implements an algorithmic metacognitive calibration differential matrix quantifying epistemic overconfidence across longitudinal cohorts.
• Utilizes asynchronous telemetry-free client-state serialization ensuring low-latency offline fault resilience during bandwidth degradation.
• Operationalizes heuristic topological scheduling with dynamic feedback-arc mitigation to minimize cross-disciplinary cognitive redundancy.`;

export const OFFLINE_PLAIN_ENGLISH: PlainEnglishResult = {
  audience: 'Hackathon Judges',
  estimatedSeconds: 52,
  rewrites: [
    {
      originalBullet: 'Leverages an automated multi-modal semantic decomposition pipeline to optimize heterogeneous curricular artifact ingestion.',
      spokenLine: 'Students paste a messy syllabus—or upload a PDF—and we break it into bite-sized study topics with realistic hour estimates in seconds.',
      pacingCue: 'Show the paste box on screen · 1s pause after “seconds”',
    },
    {
      originalBullet: 'Implements an algorithmic metacognitive calibration differential matrix quantifying epistemic overconfidence across longitudinal cohorts.',
      spokenLine: 'We ask how confident you feel before a short unseen quiz, subtract your real score, and flag the exact topics you only think you know.',
      pacingCue: 'Slow down on “only think you know”',
    },
    {
      originalBullet: 'Utilizes asynchronous telemetry-free client-state serialization ensuring low-latency offline fault resilience during bandwidth degradation.',
      spokenLine: 'Everything saves right in your browser, so it loads fast and still works with realistic offline demos even on weak hostel Wi-Fi.',
      pacingCue: 'Conversational tone · nod toward Demo Day reliability',
    },
    {
      originalBullet: 'Operationalizes heuristic topological scheduling with dynamic feedback-arc mitigation to minimize cross-disciplinary cognitive redundancy.',
      spokenLine: 'When two subjects cover the same concept—like graphs in DSA and deadlocks in OS—we order the foundation first so you do not study it twice.',
      pacingCue: 'Point to one overlapping edge · clean 2s closing beat',
    },
  ],
  jargonSwaps: [
    { jargon: 'heterogeneous curricular artifact ingestion', plain: 'paste a syllabus or upload a PDF' },
    { jargon: 'epistemic overconfidence differential', plain: 'gap between how sure you feel and what you score' },
    { jargon: 'bandwidth degradation resilience', plain: 'still works on weak hostel Wi-Fi' },
    { jargon: 'cross-disciplinary cognitive redundancy', plain: 'studying the same concept twice across subjects' },
  ],
  likelyQuestions: [
    {
      question: 'How is this different from just pasting my syllabus into a regular chatbot?',
      crispAnswer: 'A chatbot outputs a wall of text you forget to revisit. Here your confidence gap, mistake intervals, and cross-subject overlaps automatically reorder your actual daily study plan.',
    },
    {
      question: 'What happens during the exam week if the AI API is slow or hits rate limits?',
      crispAnswer: 'Every core planner and graph engine runs right in the app with preloaded demos and local persistence, so a student is never locked out of their revision queue.',
    },
    {
      question: 'How would you measure whether it truly helps students?',
      crispAnswer: 'Track two numbers over two weeks: shrinking illusion gap between predicted and actual quiz marks, and duplicate study hours removed across overlapping subjects.',
    },
  ],
};

/* ================================================================== */
/* 6. Doubt-to-Micro-Lesson Builder                                   */
/* ================================================================== */

export interface MicroLessonResult {
  stuckPoint: string;
  estimatedMinutes: number;
  intuitionTitle: string;
  intuition: string;
  analogy: string;
  quickExampleTitle: string;
  quickExampleSteps: string[];
  checkQuestion: {
    prompt: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  };
  oneLineTakeaway: string;
}

export const SAMPLE_DOUBTS = [
  'Why does Dijkstra fail when there is even one negative edge weight?',
  'Why write mid = low + (high - low) / 2 instead of (low + high) / 2?',
  'What is the actual difference between a mutex and a binary semaphore?',
];

export const OFFLINE_MICRO_LESSONS: Record<string, MicroLessonResult> = {
  [SAMPLE_DOUBTS[0]]: {
    stuckPoint: SAMPLE_DOUBTS[0],
    estimatedMinutes: 3,
    intuitionTitle: 'Greedy locking assumes future tolls only go up',
    intuition:
      'Once Dijkstra picks the closest unvisited city from its min-heap, it permanently locks that distance and never revisits it. That shortcut is only true if every remaining road costs zero or more—because a longer detour could never get cheaper later. One negative “cashback” road destroys that promise.',
    analogy:
      'Think of picking the cheapest auto ride at ₹40 and tearing up all other quotes immediately—only to learn a ₹50 metro route gives a ₹30 student rebate on the final stop (net ₹20).',
    quickExampleTitle: '3-node counterexample (source = S)',
    quickExampleSteps: [
      'Edges: S → A costs 4, S → B costs 5, and B → A costs −3.',
      'Start at S: tentative distances are dist[A] = 4 and dist[B] = 5.',
      'Min-heap pops A first (4 < 5) and locks dist[A] = 4 forever.',
      'Next it pops B (5) and sees path S → B → A = 5 + (−3) = 2, which beats 4—too late if A is already finalized.',
    ],
    checkQuestion: {
      prompt: 'If a graph has only edges from the source S with weight 0 and all other edges positive, is Dijkstra safe?',
      options: [
        'Yes — non-negative weights (≥ 0) never decrease an accumulated path cost',
        'No — zero-weight edges behave identically to negative edges',
        'Only if the graph is a tree with no cycles',
        'Only if we run BFS before Dijkstra',
      ],
      correctIndex: 0,
      explanation: 'Adding 0 keeps path costs monotonically non-decreasing, so greedy extraction remains completely exact.',
    },
    oneLineTakeaway: 'Dijkstra locks nodes early using monotonicity; any reachable negative edge breaks monotonicity, so switch to Bellman-Ford.',
  },
  [SAMPLE_DOUBTS[1]]: {
    stuckPoint: SAMPLE_DOUBTS[1],
    estimatedMinutes: 3,
    intuitionTitle: 'Same math algebraically, safer inside fixed-width integers',
    intuition:
      'On paper, (low + high) / 2 and low + (high - low) / 2 are identical. Inside a 32-bit signed int (max 2,147,483,647), adding low + high FIRST can overflow into a negative number before division ever runs—even when both indices fit easily.',
    analogy:
      'Instead of pouring two 700 ml bottles into a 1-litre jug just to measure half, find the difference between them and add half of the gap to the smaller bottle.',
    quickExampleTitle: 'Toy 8-bit integer limit (max = 127)',
    quickExampleSteps: [
      'Suppose low = 90 and high = 110 (true midpoint = 100, which fits under 127).',
      'Naive: low + high = 200 → overflows the 127 ceiling and wraps negative.',
      'Safe: high - low = 20 (fits easily under 127).',
      'Add half the gap: 90 + floor(20 / 2) = 100 with zero overflow.',
    ],
    checkQuestion: {
      prompt: 'Assuming 0 <= low <= high <= INT_MAX, what is the largest intermediate value computed by low + (high - low) / 2?',
      options: ['2 * INT_MAX', 'high (at most INT_MAX)', 'high + low / 2', 'INT_MAX + 1'],
      correctIndex: 1,
      explanation: 'Since high - low <= INT_MAX and adding half of it lands between low and high, no step ever exceeds high.',
    },
    oneLineTakeaway: 'Subtract first to stay inside the gap between low and high, preventing silent integer overflow.',
  },
  [SAMPLE_DOUBTS[2]]: {
    stuckPoint: SAMPLE_DOUBTS[2],
    estimatedMinutes: 3,
    intuitionTitle: 'Both hold 0 or 1, but only a mutex has an owner',
    intuition:
      'A mutex is a locking mechanism with strict ownership: the exact thread that locks it must be the one that unlocks it. A binary semaphore is a signaling mechanism without ownership: Thread A can wait (sleep) while Thread B—or an interrupt handler—calls signal to wake it up.',
    analogy:
      'A mutex is a single hostel bathroom key—whoever locks the door from inside unlocks it. A binary semaphore is a relay baton or green flag dropped by one runner to wake the next.',
    quickExampleTitle: 'Producer waking a Consumer',
    quickExampleSteps: [
      'Consumer checks buffer, finds it empty, and calls wait(dataReady) where dataReady starts at 0.',
      'Producer inserts an item into the buffer.',
      'Producer (a different thread!) calls signal(dataReady), waking the Consumer.',
      'A mutex cannot express this cleanly because the Producer never locked dataReady in the first place.',
    ],
    checkQuestion: {
      prompt: 'Which mechanism supports priority inheritance in real-time OS kernels to fight priority inversion?',
      options: [
        'Mutex, because the kernel knows which thread owns the lock',
        'Binary semaphore, because any thread can signal it',
        'Neither — priority inversion only happens with spinlocks',
        'Both equally without tracking threads',
      ],
      correctIndex: 0,
      explanation: 'To temporarily boost the holder’s priority, the OS must know which exact thread holds the resource—only a mutex tracks ownership.',
    },
    oneLineTakeaway: 'Use a mutex for mutual exclusion (same thread locks and unlocks); use a semaphore for cross-thread signaling.',
  },
};

/* ================================================================== */
/* 7. Assignment Rubric & Checklist Auditor                           */
/* ================================================================== */

export interface RubricCriterionResult {
  criterion: string;
  weight: string;
  status: 'Covered' | 'Partial' | 'Missing';
  evidence: string;
  fixAction: string;
}

export interface RubricAuditResult {
  completenessScore: number;
  verdict: string;
  criteria: RubricCriterionResult[];
  overlookedConstraints: string[];
  weakExplanations: string[];
  preSubmissionChecklist: string[];
}

export const SAMPLE_RUBRIC_TEXT = `1. Problem statement & target user context (15 marks) — Must include one concrete Indian campus/student scenario and measurable baseline pain point.
2. Algorithm / system architecture diagram (20 marks) — Explain data flow, chosen data structure, and justify why it beats at least one alternative.
3. Time & space complexity analysis (15 marks) — Provide best, average, and worst-case Big-O bounds with brief proof or derivation.
4. Edge-case test table (20 marks) — Show at least 5 test cases including empty input, boundary size, and invalid input handling.
5. Implementation screenshot & reproducible steps (15 marks) — Include sample input/output and clear command instructions to run locally.
6. Limitations & future improvements (15 marks) — Mention at least two concrete limitations honestly (word limit: 800–1200 words, PDF only).`;

export const SAMPLE_DRAFT_TEXT = `Title: Campus Bus Route Finder using Dijkstra's Algorithm
1. Problem: Students commuting across campus and Bengaluru suburbs spend time comparing stop timings across chat messages. Our web app computes the fastest bus transfer path between two stops.
2. Architecture: We store stops as nodes and routes as weighted adjacency list edges in TypeScript. The frontend calls the shortest-path solver and highlights the winning route on screen.
3. Complexity: Dijkstra runs in O((V + E) log V) using a min-heap.
4. Tests: Tested Silk Board to Majestic (returned 38 mins) and Koramangala to Indiranagar (returned 22 mins).
5. Running locally: Run npm install and npm run dev, then pick source and destination stops. Screenshot attached.`;

export function auditRubricOffline(rubricText: string, draftText: string): RubricAuditResult {
  const stop = new Set([
    'with', 'that', 'this', 'from', 'have', 'must', 'include', 'your', 'into', 'than', 'only',
    'marks', 'points', 'least', 'clear', 'brief', 'using', 'show', 'explain', 'provide',
  ]);
  const tokenize = (s: string) =>
    (s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 4 && !stop.has(w));

  const draftTokens = new Set(tokenize(draftText));
  const rawLines = rubricText
    .split(/\n+/)
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 10);

  const lines = rawLines.length > 0 ? rawLines : ['Core rubric requirement'];
  const criteria: RubricCriterionResult[] = lines.map((line) => {
    const weightMatch = line.match(/\(([^)]*(?:mark|pt|point|%)[^)]*)\)/i);
    const weight = weightMatch ? weightMatch[1].trim() : 'Required';
    const [head, detail] = line.split(/\s+[—–-]\s+/);
    const title = head.replace(/\([^)]*\)/g, '').trim();
    const tokens = Array.from(new Set(tokenize(line)));
    const matched = tokens.filter((t) => draftTokens.has(t));
    const ratio = tokens.length > 0 ? matched.length / tokens.length : 0;

    let status: 'Covered' | 'Partial' | 'Missing';
    if (ratio >= 0.45) status = 'Covered';
    else if (ratio >= 0.18) status = 'Partial';
    else status = 'Missing';

    const missingTerms = tokens.filter((t) => !draftTokens.has(t)).slice(0, 4);
    return {
      criterion: title || line.slice(0, 60),
      weight,
      status,
      evidence:
        matched.length > 0
          ? `Draft touches: ${matched.slice(0, 4).join(', ')}.`
          : 'No clear matching section or keywords found in your draft.',
      fixAction:
        status === 'Covered'
          ? 'Verify depth and specific numbers directly match the marking note.'
          : detail
            ? `Address explicitly: ${detail.trim()}`
            : `Add concrete coverage for: ${missingTerms.join(', ') || title}.`,
    };
  });

  const scoreRaw = criteria.reduce(
    (sum, c) => sum + (c.status === 'Covered' ? 1 : c.status === 'Partial' ? 0.5 : 0),
    0,
  );
  const completenessScore = Math.round((scoreRaw / criteria.length) * 100);
  const wordCount = (draftText.trim().match(/\S+/g) ?? []).length;

  const overlookedConstraints: string[] = [];
  if (/\bpdf\b/i.test(rubricText) && !/\bpdf\b/i.test(draftText)) {
    overlookedConstraints.push('Rubric specifies PDF export—verify final file format before upload.');
  }
  const rangeMatch = rubricText.match(/(\d{3,4})\s*[–-]\s*(\d{3,4})\s*words/i);
  if (rangeMatch) {
    const minW = Number(rangeMatch[1]);
    if (wordCount < minW) {
      overlookedConstraints.push(`Current draft is ~${wordCount} words, below the ${rangeMatch[0]} requirement.`);
    }
  }
  if (/at least 5 test/i.test(rubricText)) {
    overlookedConstraints.push('Confirm at least 5 distinct test cases including empty, boundary, and invalid inputs.');
  }
  if (/alternative/i.test(rubricText) && !/\b(vs|versus|compared|alternative|bellman|bfs)\b/i.test(draftText)) {
    overlookedConstraints.push('Missing justification comparing your chosen approach against at least one alternative.');
  }
  if (overlookedConstraints.length === 0) {
    overlookedConstraints.push(`Double-check formatting, file naming, and citations (draft length: ~${wordCount} words).`);
  }

  const weakExplanations = criteria
    .filter((c) => c.status === 'Partial')
    .map((c) => `${c.criterion}: mentioned briefly without full rubric detail.`);

  const preSubmissionChecklist = [
    ...criteria.filter((c) => c.status === 'Missing').map((c) => `Write missing section: ${c.criterion}`),
    ...criteria.filter((c) => c.status === 'Partial').map((c) => `Expand partial section: ${c.criterion}`),
    ...overlookedConstraints.slice(0, 2),
  ];

  const verdict =
    completenessScore >= 80
      ? 'Almost ready — polish remaining nuances before submitting.'
      : completenessScore >= 50
        ? 'Solid base, but key rubric points are still partial or missing.'
        : 'High risk of losing easy marks — fill missing rubric sections first.';

  return {
    completenessScore,
    verdict,
    criteria,
    overlookedConstraints,
    weakExplanations:
      weakExplanations.length > 0
        ? weakExplanations
        : ['No shallow partial sections detected—verify concrete numbers and edge cases.'],
    preSubmissionChecklist:
      preSubmissionChecklist.length > 0 ? preSubmissionChecklist : ['Final proofread and submit on time.'],
  };
}

/* ================================================================== */
/* 8. Spaced-Revision Queue (concept-level localStorage deck)         */
/* ================================================================== */

export interface SpacedConceptCard {
  id: string;
  concept: string;
  courseLabel: string;
  recallCue: string;
  intervalDays: number;
  streak: number;
  lastRating: 'forgot' | 'shaky' | 'sharp' | 'new';
  nextReviewDate: string;
  sprintId?: string;
  moduleId?: string;
}

export const SPACED_QUEUE_STORAGE_KEY = 'syllabussprint_spaced_queue_v1';

export function buildInitialSpacedQueue(sprints: CourseSprint[]): SpacedConceptCard[] {
  const today = toLocalDateString();
  const seeded: SpacedConceptCard[] = [];

  for (const sprint of sprints) {
    for (const mod of sprint.modules) {
      const isWeak =
        mod.calibration?.status === 'overconfident' ||
        mod.calibration?.status === 'shaky' ||
        (mod.masteryScore !== null && mod.masteryScore < 72);
      if (isWeak) {
        const isOver = mod.calibration?.status === 'overconfident';
        seeded.push({
          id: `mod-${mod.id}`,
          concept: mod.title,
          courseLabel: sprint.courseCode,
          recallCue: mod.summary || `Recall core formula, boundary condition, and one trap in ${mod.title}.`,
          intervalDays: isOver ? 1 : 2,
          streak: 0,
          lastRating: isOver ? 'forgot' : 'shaky',
          nextReviewDate: isOver ? today : addDays(today, 1),
          sprintId: sprint.id,
          moduleId: mod.id,
        });
      }
    }
  }

  if (seeded.length >= 3) return seeded.slice(0, 12);

  const defaults: SpacedConceptCard[] = [
    {
      id: 'seed-tlb-emat',
      concept: 'TLB Effective Memory Access Time (EMAT)',
      courseLabel: 'CS301',
      recallCue: 'State EMAT with hit ratio h, TLB time c, and RAM time m. What changes for 2-level paging?',
      intervalDays: 1,
      streak: 0,
      lastRating: 'shaky',
      nextReviewDate: today,
    },
    {
      id: 'seed-banker-safe',
      concept: "Banker's Algorithm Safe vs. Unsafe State",
      courseLabel: 'CS301',
      recallCue: 'Does every unsafe state immediately mean deadlock? Explain with a 2-line distinction.',
      intervalDays: 1,
      streak: 0,
      lastRating: 'forgot',
      nextReviewDate: addDays(today, -1),
    },
    {
      id: 'seed-dijkstra-neg',
      concept: 'Why Dijkstra Fails on Negative Edges',
      courseLabel: 'CS201',
      recallCue: 'Draw the smallest 3-node counterexample where finalizing the min-heap root gives the wrong distance.',
      intervalDays: 2,
      streak: 1,
      lastRating: 'shaky',
      nextReviewDate: today,
    },
    {
      id: 'seed-cayley-inv',
      concept: 'Cayley-Hamilton Inverse Shortcut',
      courseLabel: 'MA101',
      recallCue: 'How do you multiply the characteristic matrix polynomial by A⁻¹ to compute A⁻¹ without row reduction?',
      intervalDays: 4,
      streak: 2,
      lastRating: 'sharp',
      nextReviewDate: addDays(today, 3),
    },
  ];

  const existingIds = new Set(seeded.map((c) => c.id));
  for (const d of defaults) {
    if (!existingIds.has(d.id)) seeded.push(d);
  }
  return seeded;
}

export function applySpacedRating(
  card: SpacedConceptCard,
  rating: 'forgot' | 'shaky' | 'sharp',
  today = toLocalDateString(),
): SpacedConceptCard {
  if (rating === 'forgot') {
    return {
      ...card,
      intervalDays: 1,
      streak: 0,
      lastRating: 'forgot',
      nextReviewDate: addDays(today, 1),
    };
  }
  if (rating === 'shaky') {
    const nextInterval = Math.max(2, Math.round(card.intervalDays * 1.25));
    return {
      ...card,
      intervalDays: nextInterval,
      streak: Math.max(1, card.streak),
      lastRating: 'shaky',
      nextReviewDate: addDays(today, nextInterval),
    };
  }
  const nextStreak = card.streak + 1;
  const nextInterval =
    card.streak === 0 ? 3 : card.streak === 1 ? 6 : Math.min(30, Math.round(card.intervalDays * 2.1));
  return {
    ...card,
    intervalDays: nextInterval,
    streak: nextStreak,
    lastRating: 'sharp',
    nextReviewDate: addDays(today, nextInterval),
  };
}

/* ================================================================== */
/* 9. Multi-Source Note Merger                                        */
/* ================================================================== */

export interface MergedNoteResult {
  topic: string;
  duplicatesRemoved: number;
  unifiedPoints: Array<{ point: string; sources: string[] }>;
  contradictions: Array<{
    claimA: string;
    sourceA: string;
    claimB: string;
    sourceB: string;
    resolutionNote: string;
  }>;
  uniqueExtras: Array<{ source: string; detail: string }>;
  cleanSummary: string;
}

export const SAMPLE_MERGE_SOURCES = {
  topic: 'CPU Scheduling & Starvation',
  sourceAName: 'Class Notes',
  sourceAText: `Shortest Job First (SJF) gives the minimum average waiting time among non-preemptive scheduling algorithms.
Round Robin uses a fixed time quantum q so every interactive process gets a responsive turn.
If time quantum q is too small, context-switch overhead increases sharply.
Priority scheduling can cause starvation of low-priority processes.
Aging solves starvation by gradually boosting the priority of waiting processes.
Round Robin suffers from starvation when CPU burst lengths vary widely.`,
  sourceBName: 'Lecture Slides',
  sourceBText: `SJF achieves minimum average waiting time for a given set of ready processes.
SRTF is the preemptive version of Shortest Job First.
Round Robin allocates a fixed time quantum q in cyclic FIFO order and does not suffer from starvation.
Very large time quantum q causes Round Robin to degenerate into FCFS (First-Come First-Served).
Priority scheduling causes indefinite blocking (starvation) for low-priority jobs; fixed via aging.`,
  sourceCName: 'Textbook Reference',
  sourceCText: `Non-preemptive SJF minimizes average waiting time, though predicting exact next CPU burst requires exponential averaging: tau(n+1) = alpha * t_n + (1 - alpha) * tau_n.
Convoy effect occurs in FCFS when short I/O-bound jobs wait behind one long CPU-bound job.
Rule of thumb for Round Robin quantum q: roughly 80% of CPU bursts should finish within one time quantum.`,
};

function stemWord(raw: string): string {
  const w = raw.toLowerCase();
  if (w === 'minimizes' || w === 'minimizing' || w === 'minimum') return 'min';
  if (w === 'maximizes' || w === 'maximizing' || w === 'maximum') return 'max';
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 5 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && w.endsWith('es') && !w.endsWith('tes')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

function sentenceTokens(s: string): Set<string> {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'does', 'gets', 'can',
    'very', 'one', 'are', 'its', 'given', 'set', 'via', 'not', 'never', 'non', 'all', 'every',
    'among', 'given', 'though', 'within', 'behind', 'about', 'gives', 'uses', 'order', 'causes',
  ]);
  const words = s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return new Set(words.filter((w) => w.length >= 3 && !stop.has(w)).map(stemWord));
}

function overlapStats(a: Set<string>, b: Set<string>): { inter: number; overlap: number; jaccard: number } {
  if (a.size === 0 || b.size === 0) return { inter: 0, overlap: 0, jaccard: 0 };
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return {
    inter,
    overlap: inter / Math.min(a.size, b.size),
    jaccard: inter / (a.size + b.size - inter),
  };
}

const NEG_REGEX = /\b(not|never|no|without|cannot|doesn't|does not|won't|prevents)\b/i;

export function mergeNotesOffline(
  topic: string,
  sources: Array<{ name: string; text: string }>,
): MergedNoteResult {
  const active = sources
    .map((s) => ({
      name: s.name.trim() || 'Source',
      sentences: s.text
        .split(/\n+/)
        .flatMap((line) => line.split(/(?<=[.!?])\s+/))
        .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter((line) => line.length >= 16),
    }))
    .filter((s) => s.sentences.length > 0);

  const clusters: Array<{ text: string; tokens: Set<string>; sources: Set<string>; hasNeg: boolean }> = [];
  const contradictions: MergedNoteResult['contradictions'] = [];
  let duplicatesRemoved = 0;

  for (const src of active) {
    for (const sentence of src.sentences) {
      const tokens = sentenceTokens(sentence);
      const hasNeg = NEG_REGEX.test(sentence);

      // Check direct cross-source polarity contradictions first (e.g. "suffers from starvation" vs "does not suffer from starvation")
      let conflictIdx = -1;
      let conflictScore = 0;
      for (let i = 0; i < clusters.length; i++) {
        const c = clusters[i];
        if (c.hasNeg === hasNeg || c.sources.has(src.name)) continue;
        const st = overlapStats(tokens, c.tokens);
        if (st.inter >= 3 && st.overlap >= 0.4 && st.overlap > conflictScore) {
          conflictScore = st.overlap;
          conflictIdx = i;
        }
      }
      if (conflictIdx >= 0 && contradictions.length < 5) {
        const match = clusters[conflictIdx];
        contradictions.push({
          claimA: match.text,
          sourceA: Array.from(match.sources)[0],
          claimB: sentence,
          sourceB: src.name,
          resolutionNote:
            'One source negates a claim made in the other on the same terms—verify against your official textbook definition.',
        });
        match.sources.add(src.name);
        continue;
      }

      let bestIdx = -1;
      let bestScore = 0;
      for (let i = 0; i < clusters.length; i++) {
        const st = overlapStats(tokens, clusters[i].tokens);
        if (st.inter >= 3 && (st.overlap >= 0.45 || st.jaccard >= 0.28) && st.overlap > bestScore) {
          bestScore = st.overlap;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0) {
        const match = clusters[bestIdx];
        if (sentence.length > match.text.length && sentence.length < 220) {
          match.text = sentence;
        }
        match.sources.add(src.name);
        duplicatesRemoved += 1;
      } else {
        clusters.push({ text: sentence, tokens, sources: new Set([src.name]), hasNeg });
      }
    }
  }

  const unifiedPoints = clusters
    .map((c) => ({ point: c.text, sources: Array.from(c.sources) }))
    .sort((a, b) => b.sources.length - a.sources.length);

  const uniqueExtras = unifiedPoints
    .filter((u) => u.sources.length === 1)
    .map((u) => ({ source: u.sources[0], detail: u.point }));

  return {
    topic: topic.trim() || 'Merged Study Notes',
    duplicatesRemoved,
    unifiedPoints,
    contradictions,
    uniqueExtras,
    cleanSummary: `Combined ${active.length} sources into ${unifiedPoints.length} deduplicated points (${duplicatesRemoved} overlapping lines merged, ${contradictions.length} potential contradiction${contradictions.length === 1 ? '' : 's'} flagged).`,
  };
}

/* ================================================================== */
/* 10. Hackathon & Capstone Idea Stress-Tester                        */
/* ================================================================== */

export interface IdeaStressTestResult {
  projectName: string;
  totalScore: number;
  verdict: string;
  dimensions: Array<{
    name: string;
    score: number;
    maxScore: number;
    note: string;
  }>;
  sharpenedPitch: string;
  keepList: string[];
  cutList: string[];
  topRisk: string;
  mitigation: string;
  demoClickPath: string[];
  judgeQuestions: string[];
}

export const SAMPLE_RAW_IDEA = `Project: MessMate AI
Timeframe: 48-hour college hackathon (team of 3)
Idea: An all-in-one hostel mess & nutrition platform where students scan food trays with computer vision to estimate calories, rate daily meals, predict food waste using LSTM forecasting, run blockchain tokens for zero-waste rewards, manage vendor billing invoices, and chat with an AI dietician in 12 Indian languages.`;

export const OFFLINE_IDEA_STRESS_TEST: IdeaStressTestResult = {
  projectName: 'MessMate — Smart Hostel Waste & Meal Pulse',
  totalScore: 62,
  verdict: 'Real campus pain point, severely over-scoped for 48 hours—cut 4 side features to ship 1 unforgettable demo.',
  dimensions: [
    {
      name: 'Core user problem',
      score: 21,
      maxScore: 25,
      note: 'Hostel food waste and skipping bad mess meals is immediate, relatable, and quantifiable in kg/day.',
    },
    {
      name: 'Technical feasibility',
      score: 14,
      maxScore: 25,
      note: 'Mixed Indian thali calorie estimation from photos and LSTM training lack reliable labeled data inside 48 hours.',
    },
    {
      name: 'Time-box realism',
      score: 11,
      maxScore: 25,
      note: 'Six separate products (CV, LSTM, blockchain, billing, chat, ratings) guarantee half-finished screens on Demo Day.',
    },
    {
      name: 'Live demo clarity',
      score: 16,
      maxScore: 25,
      note: 'Without one primary screen, judges lose the story inside the first 60 seconds.',
    },
  ],
  sharpenedPitch:
    'College hostels throw away 15–25% of cooked food because mess committees guess headcount blindly. MessMate collects 2-second meal opt-in taps before cooking cutoffs and uses Gemini to translate feedback trends plus rain/exam calendar signals into exact next-day batch adjustments. In a 30-second live demo, a warden toggles tomorrow’s exam schedule and sees projected plates and kilograms of waste saved immediately.',
  keepList: [
    'One-tap student meal RSVP (Eating / Skipping / Light) with cutoff countdown',
    'Preloaded 14-day mess waste dataset for immediate chart rendering',
    'Warden “Next-Day Prep Card” recommending kg adjustment + top 3 complaint fixes',
    'Live simulated spike button (e.g., “Rainy Sunday + Midsem”) for judges to click',
  ],
  cutList: [
    'Blockchain reward tokens (adds zero user value; replace with a simple streak count)',
    'Thali computer-vision calorie estimator (high error rate on mixed gravies in live lighting)',
    'Vendor billing & ERP invoices (back-office scope invisible in a 3-minute pitch)',
    '12-language AI dietician chatbot (dilutes the crisp food-waste core problem)',
  ],
  topRisk: 'Cold-start: judges will ask why students would remember to tap “Skipping” before every meal.',
  mitigation: 'Pair a 1-tap evening nudge with a monthly mess-rebate ledger (skip 6 pre-announced meals → instant canteen credit).',
  demoClickPath: [
    '0:00 — Open Warden Prep Dashboard preloaded with tonight’s 420-student hostel data.',
    '0:25 — Click “Simulate Exam Eve” and watch predicted dinner headcount drop by 85 plates.',
    '0:50 — Run AI batch recommendation showing kg saved (rice, dal, rotis) + ₹ cost saved.',
    '1:15 — Switch to Student View and submit a 2-second skip tap to prove the counter updates live.',
  ],
  judgeQuestions: [
    'How accurate is your prediction without a semester of historical hostel weighing logs?',
    'What stops students from marking “Skipping” for a rebate and showing up at the mess anyway?',
    'Who pays for this—the student council, warden office, or third-party catering contractor?',
  ],
};

export function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
