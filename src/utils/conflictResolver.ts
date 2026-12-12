import type {
  AiProposedConflictEdge,
  ConflictAction,
  ConflictCluster,
  ConflictEdge,
  ConflictNodeMetrics,
  ConflictRelation,
  Difficulty,
  OverlapAlgorithmAnalysis,
  OverlapResolverResult,
  OverlapSolverConfig,
} from '../types';

export interface SolverModuleInput {
  id: string;
  title: string;
  subject: string;
  courseCode: string;
  examDate: string;
  unit?: string;
  summary?: string;
  keyTerms?: string[];
  estimatedHours: number;
  priority: number;
  difficulty: Difficulty;
  completed?: boolean;
  unitIndex: number;
}

export interface CandidateSimilarityPair {
  aId: string;
  bId: string;
  aTitle: string;
  bTitle: string;
  aSubject: string;
  bSubject: string;
  similarity: number;
  source: 'embedding' | 'lexical';
  sharedConcept: string;
  suggestedRelation: ConflictRelation;
}

export const DEFAULT_SOLVER_CONFIG: OverlapSolverConfig = {
  similarityThreshold: 0.62,
  overlapPenaltyWeight: 22,
  difficultyMultiplier: 'balanced',
  useEdfDeadlineBoost: true,
  hoursBudget: null,
  includeSampleCycle: false,
};

const STOP_WORDS = new Set([
  'and', 'the', 'for', 'with', 'from', 'into', 'using', 'based', 'basic', 'basics',
  'intro', 'introduction', 'overview', 'unit', 'module', 'chapter', 'part', 'theory',
  'concept', 'concepts', 'methods', 'method', 'system', 'systems', 'analysis', 'design',
  'problem', 'problems', 'solving', 'applications', 'application', 'focused', 'revision',
  'core', 'rules', 'worked', 'exam', 'questions', 'study', 'model', 'models', 'type', 'types',
]);

interface ConceptBridge {
  id: string;
  label: string;
  pattern: RegExp;
  relation: ConflictRelation;
  foundationHint: RegExp;
  similarityFloor: number;
  rationale: (fromCode: string, toCode: string) => string;
}

const DOMAIN_BRIDGES: ConceptBridge[] = [
  {
    id: 'graph-cycles',
    label: 'Directed Graph Cycles & Dependency Traversal',
    pattern: /\b(bfs|dfs|topological|shortest path|dijkstra|bellman|graph|deadlock|banker|rag|allocation graph|cycle|routing|link state)\b/i,
    relation: 'Foundation',
    foundationHint: /\b(bfs|dfs|graph|topological|shortest path|data struct|dsa|cs201)\b/i,
    similarityFloor: 0.84,
    rationale: (f, t) =>
      `Master directed graph traversal and cycle proofs once in ${f}, then treat dependency graphs in ${t} as a direct application.`,
  },
  {
    id: 'priority-scheduling',
    label: 'Priority Queues & Greedy Job Selection',
    pattern: /\b(heap|priority queue|cpu scheduling|sjf|srtf|round robin|scheduler|scheduling|huffman|packet schedul|qos)\b/i,
    relation: 'Shared Technique',
    foundationHint: /\b(heap|priority queue|greedy|data struct|dsa|cs201)\b/i,
    similarityFloor: 0.79,
    rationale: (f, t) =>
      `Reuse min-heap extract-min mechanics from ${f} directly for ready-queue and greedy scheduling problems in ${t}.`,
  },
  {
    id: 'matrix-eigen',
    label: 'Linear Algebra, Matrices & Eigenvalues',
    pattern: /\b(eigen\w*|rank|svd|diagonaliz\w*|gram-schmidt|cayley-hamilton|matrix algebra|matrix chain|mcm|pca|state space|markov|lti|spectral|vector space)\b/i,
    relation: 'Prerequisite',
    foundationHint: /\b(eigen|rank|linear algebra|matrix algebra|math|ma101)\b/i,
    similarityFloor: 0.81,
    rationale: (f, t) =>
      `Lock down matrix dimensions, rank, and spectral behavior in ${f} before tackling applied matrix tasks in ${t}.`,
  },
  {
    id: 'hashing-caching',
    label: 'Fast Lookup Tables, Hashing & Caching',
    pattern: /\b(hashing|hash table|load factor|collision|probing|paging|tlb|cache|virtual memory|page table|translation|indexing)\b/i,
    relation: 'Shared Technique',
    foundationHint: /\b(hashing|hash table|collision|dsa|cs201)\b/i,
    similarityFloor: 0.74,
    rationale: (f, t) =>
      `Connect O(1) lookup, collision handling, and hit-rate intuition from ${f} straight to page-table and TLB latency in ${t}.`,
  },
  {
    id: 'transforms-recurrences',
    label: 'Algebraic Transforms & Recurrence Solving',
    pattern: /\b(laplace|fourier|z-transform|recurrence|master theorem|asymptotic|generating function|divide and conquer|differential equation|ode)\b/i,
    relation: 'Shared Technique',
    foundationHint: /\b(laplace|fourier|math|calculus|ma101|differential)\b/i,
    similarityFloor: 0.69,
    rationale: (f, t) =>
      `Both ${f} and ${t} map recursive/time-domain relations into closed-form algebra—reuse substitution fluency while separating formula sheets.`,
  },
  {
    id: 'balanced-trees-storage',
    label: 'Balanced Trees & Disk/File Indexing',
    pattern: /\b(avl|red-black|b-tree|b\+ tree|bst|binary search tree|file system|inode|database index|disk scheduling|directory)\b/i,
    relation: 'Foundation',
    foundationHint: /\b(avl|bst|red-black|tree|dsa|cs201)\b/i,
    similarityFloor: 0.76,
    rationale: (f, t) =>
      `Balanced search-tree height invariants from ${f} carry straight into multi-level indexing and storage lookups in ${t}.`,
  },
  {
    id: 'concurrency-flow',
    label: 'Synchronization, Queues & Flow Control',
    pattern: /\b(semaphore|mutex|monitor|synchroniz|producer|consumer|bounded buffer|sliding window|congestion control|flow control|queue|thread)\b/i,
    relation: 'Shared Technique',
    foundationHint: /\b(queue|stack|semaphore|mutex|os|cs301)\b/i,
    similarityFloor: 0.72,
    rationale: (f, t) =>
      `Share the bounded-buffer and signaling mental model learned in ${f} instead of re-deriving protocol stalls in ${t}.`,
  },
  {
    id: 'calculus-optimization',
    label: 'Gradients, Extrema & Constrained Optimization',
    pattern: /\b(gradient|partial derivative|jacobian|hessian|lagrange|maxima|minima|taylor|integral|dynamic programming|knapsack|optimiz)\b/i,
    relation: 'Prerequisite',
    foundationHint: /\b(calculus|derivative|gradient|lagrange|taylor|ma101|math)\b/i,
    similarityFloor: 0.65,
    rationale: (f, t) =>
      `Solidify optimality conditions from ${f} first so multi-stage optimization choices in ${t} feel structured.`,
  },
];

function roundHalf(n: number): number {
  return Math.max(0.5, Math.round(n * 2) / 2);
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function stemToken(raw: string): string {
  const t = raw.toLowerCase();
  if (t.length <= 3) return t;
  return t.replace(/(ations|ation|ments|ment|ings|ing|ities|ity|ies|ied|ers|ed|es|s)$/i, (m) =>
    m === 'ies' || m === 'ied' ? 'y' : '',
  );
}

function tokenizeModule(mod: SolverModuleInput): string[] {
  const blob = `${mod.title} ${mod.title} ${(mod.keyTerms ?? []).join(' ')} ${mod.summary ?? ''}`;
  return blob
    .toLowerCase()
    .replace(/[^a-z0-9+\-\s]/g, ' ')
    .split(/\s+/)
    .map(stemToken)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom <= 1e-12) return 0;
  return clamp(dot / denom, 0, 1);
}

function buildTfIdfCosine(modules: SolverModuleInput[]): (aIdx: number, bIdx: number) => number {
  const docs = modules.map(tokenizeModule);
  const df = new Map<string, number>();
  for (const tokens of docs) {
    for (const uniq of new Set(tokens)) {
      df.set(uniq, (df.get(uniq) ?? 0) + 1);
    }
  }
  const n = Math.max(1, docs.length);
  const maps = docs.map((tokens) => {
    const tf = new Map<string, number>();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    const vec = new Map<string, number>();
    let normSq = 0;
    for (const [tok, count] of tf.entries()) {
      const idf = Math.log((n + 1) / ((df.get(tok) ?? 0) + 1)) + 1;
      const w = (count / Math.max(1, tokens.length)) * idf;
      vec.set(tok, w);
      normSq += w * w;
    }
    return { vec, norm: Math.sqrt(normSq) };
  });

  return (aIdx: number, bIdx: number): number => {
    const da = maps[aIdx];
    const db = maps[bIdx];
    if (!da || !db || da.norm === 0 || db.norm === 0) return 0;
    let dot = 0;
    for (const [tok, wa] of da.vec.entries()) {
      const wb = db.vec.get(tok);
      if (wb !== undefined) dot += wa * wb;
    }
    return clamp(dot / (da.norm * db.norm), 0, 1);
  };
}

function extractBridgeTags(mod: SolverModuleInput): ConceptBridge[] {
  const blob = `${mod.title} ${mod.subject} ${(mod.keyTerms ?? []).join(' ')} ${mod.summary ?? ''}`;
  return DOMAIN_BRIDGES.filter((b) => b.pattern.test(blob));
}

function orientPair(
  a: SolverModuleInput,
  b: SolverModuleInput,
  bridge: ConceptBridge | null,
  relation: ConflictRelation,
  useEdf: boolean,
): [SolverModuleInput, SolverModuleInput] {
  const blobA = `${a.title} ${a.subject} ${a.courseCode}`;
  const blobB = `${b.title} ${b.subject} ${b.courseCode}`;
  if (bridge) {
    const aFound = bridge.foundationHint.test(blobA);
    const bFound = bridge.foundationHint.test(blobB);
    if (aFound && !bFound) return [a, b];
    if (bFound && !aFound) return [b, a];
  }
  const mathOrDsa = (s: string) => /\b(ma1|math|linear algebra|calculus|discrete|cs201|data struct|dsa|algorithm)\b/i.test(s);
  const aBase = mathOrDsa(`${a.courseCode} ${a.subject}`) ? 1 : 0;
  const bBase = mathOrDsa(`${b.courseCode} ${b.subject}`) ? 1 : 0;
  if (aBase !== bBase && (relation === 'Foundation' || relation === 'Prerequisite')) {
    return aBase > bBase ? [a, b] : [b, a];
  }
  if (useEdf && a.examDate && b.examDate && a.examDate !== b.examDate) {
    return a.examDate < b.examDate ? [a, b] : [b, a];
  }
  if (a.priority !== b.priority) return a.priority > b.priority ? [a, b] : [b, a];
  if (a.unitIndex !== b.unitIndex) return a.unitIndex < b.unitIndex ? [a, b] : [b, a];
  return a.id < b.id ? [a, b] : [b, a];
}

export function computeCrossSubjectCandidates(
  modules: SolverModuleInput[],
  embeddings: Record<string, number[]> | null,
  minScore = 0.45,
): CandidateSimilarityPair[] {
  const tfidfCos = buildTfIdfCosine(modules);
  const modBridges = modules.map(extractBridgeTags);
  const hasEmbeddings =
    embeddings !== null &&
    modules.filter((m) => Array.isArray(embeddings[m.id]) && embeddings[m.id].length > 0).length >= 2;

  const pairs: CandidateSimilarityPair[] = [];
  for (let i = 0; i < modules.length; i++) {
    for (let j = i + 1; j < modules.length; j++) {
      const a = modules[i];
      const b = modules[j];
      if (a.courseCode.toLowerCase() === b.courseCode.toLowerCase() && a.subject === b.subject) {
        continue;
      }
      const lex = tfidfCos(i, j);
      const sharedBridges = modBridges[i].filter((bi) => modBridges[j].some((bj) => bj.id === bi.id));
      const topBridge = sharedBridges.sort((x, y) => y.similarityFloor - x.similarityFloor)[0] ?? null;

      let similarity: number;
      let source: 'embedding' | 'lexical';
      if (hasEmbeddings && embeddings?.[a.id] && embeddings?.[b.id]) {
        const embSim = cosineSimilarity(embeddings[a.id], embeddings[b.id]);
        similarity = Math.round(clamp(topBridge ? Math.max(embSim, embSim * 0.82 + 0.14) : embSim, 0, 0.99) * 100) / 100;
        source = 'embedding';
      } else {
        // Calibrate sparse short-title TF-IDF cosine alongside domain concept bridges onto [0, 0.96]
        const calibratedLex = lex > 0 ? clamp(0.32 + lex * 0.95, 0, 0.93) : 0;
        const bridgeSim = topBridge ? clamp(topBridge.similarityFloor + lex * 0.14, 0, 0.95) : 0;
        similarity = Math.round(Math.max(calibratedLex, bridgeSim) * 100) / 100;
        source = 'lexical';
      }

      if (similarity < minScore) continue;

      const sharedTokens = tokenizeModule(a).filter((t) => tokenizeModule(b).includes(t));
      const label =
        topBridge?.label ??
        (sharedTokens.length > 0
          ? `Shared theme: ${Array.from(new Set(sharedTokens)).slice(0, 3).join(', ')}`
          : `Semantic overlap: ${a.courseCode} ↔ ${b.courseCode}`);

      pairs.push({
        aId: a.id,
        bId: b.id,
        aTitle: a.title,
        bTitle: b.title,
        aSubject: a.subject,
        bSubject: b.subject,
        similarity,
        source,
        sharedConcept: label,
        suggestedRelation: topBridge?.relation ?? (similarity >= 0.78 ? 'Foundation' : 'Shared Technique'),
      });
    }
  }

  return pairs.sort((x, y) => y.similarity - x.similarity);
}

/* ---------------- Disjoint Set Union (Union-Find) ---------------- */

class DisjointSetUnion {
  private parent = new Map<string, string>();
  private rank = new Map<string, number>();

  constructor(ids: string[]) {
    for (const id of ids) {
      this.parent.set(id, id);
      this.rank.set(id, 0);
    }
  }

  find(x: string): string {
    const p = this.parent.get(x) ?? x;
    if (p !== x) {
      const root = this.find(p);
      this.parent.set(x, root);
      return root;
    }
    return p;
  }

  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    const rankA = this.rank.get(ra) ?? 0;
    const rankB = this.rank.get(rb) ?? 0;
    if (rankA < rankB) {
      this.parent.set(ra, rb);
    } else if (rankA > rankB) {
      this.parent.set(rb, ra);
    } else {
      this.parent.set(rb, ra);
      this.rank.set(ra, rankA + 1);
    }
  }
}

/* ---------------- Tarjan Strongly Connected Components ---------------- */

function findStronglyConnectedComponents(
  nodeIds: string[],
  adj: Map<string, string[]>,
): string[][] {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const strongConnect = (v: string) => {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp: string[] = [];
      while (stack.length > 0) {
        const w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      if (comp.length >= 2) {
        cycles.push(comp);
      }
    }
  };

  for (const id of nodeIds) {
    if (!indices.has(id)) {
      strongConnect(id);
    }
  }
  return cycles;
}

/* ---------------- Iterative PageRank (foundational hub score) ---------------- */

function computeHubPageRank(nodeIds: string[], activeEdges: ConflictEdge[]): Map<string, number> {
  const n = nodeIds.length;
  const rank = new Map<string, number>();
  if (n === 0) return rank;

  // Reverse direction (dependent -> prerequisite) so foundational prerequisites earn highest centrality.
  const outLinks = new Map<string, string[]>();
  const inLinks = new Map<string, string[]>();
  for (const id of nodeIds) {
    outLinks.set(id, []);
    inLinks.set(id, []);
    rank.set(id, 1 / n);
  }
  for (const e of activeEdges) {
    outLinks.get(e.toId)?.push(e.fromId);
    inLinks.get(e.fromId)?.push(e.toId);
  }

  const d = 0.85;
  for (let iter = 0; iter < 24; iter++) {
    let danglingSum = 0;
    for (const id of nodeIds) {
      if ((outLinks.get(id)?.length ?? 0) === 0) {
        danglingSum += rank.get(id) ?? 0;
      }
    }
    const next = new Map<string, number>();
    for (const id of nodeIds) {
      let incoming = 0;
      for (const src of inLinks.get(id) ?? []) {
        const deg = outLinks.get(src)?.length ?? 1;
        incoming += (rank.get(src) ?? 0) / deg;
      }
      next.set(id, (1 - d) / n + d * (incoming + danglingSum / n));
    }
    for (const [k, v] of next.entries()) rank.set(k, v);
  }

  const vals = Array.from(rank.values());
  const maxVal = Math.max(...vals, 1e-9);
  const minVal = Math.min(...vals);
  const span = maxVal - minVal;
  const normalized = new Map<string, number>();
  for (const [k, v] of rank.entries()) {
    const score = span < 1e-6 ? 50 : Math.round(25 + ((v - minVal) / span) * 75);
    normalized.set(k, score);
  }
  return normalized;
}

function difficultyWeightFor(
  diff: Difficulty,
  mode: OverlapSolverConfig['difficultyMultiplier'],
): number {
  if (mode === 'hard-first') {
    return diff === 'Hard' ? 1.35 : diff === 'Medium' ? 1.0 : 0.82;
  }
  if (mode === 'quick-wins') {
    return diff === 'Easy' ? 1.25 : diff === 'Medium' ? 1.0 : 0.85;
  }
  return diff === 'Hard' ? 1.2 : diff === 'Medium' ? 1.0 : 0.9;
}

function daysUntilDate(dateStr: string): number {
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const parsed = new Date(`${dateStr}T00:00:00`).getTime();
  if (Number.isNaN(parsed)) return 14;
  return Math.max(0, Math.round((parsed - todayMid) / 86400000));
}

function relationStrength(rel: ConflictRelation): number {
  if (rel === 'Prerequisite') return 4;
  if (rel === 'Foundation') return 3;
  if (rel === 'Application') return 2;
  return 1;
}

export function runHybridConflictResolver(params: {
  modules: SolverModuleInput[];
  config?: Partial<OverlapSolverConfig>;
  embeddings?: Record<string, number[]> | null;
  aiEdges?: AiProposedConflictEdge[];
  moduleConcepts?: Record<string, string[]>;
  aiSummary?: string;
  aiWarnings?: string[];
  source: 'gemini' | 'offline';
}): OverlapResolverResult {
  const cfg: OverlapSolverConfig = {
    ...DEFAULT_SOLVER_CONFIG,
    ...(params.config ?? {}),
    similarityThreshold: clamp(params.config?.similarityThreshold ?? DEFAULT_SOLVER_CONFIG.similarityThreshold, 0.4, 0.92),
    overlapPenaltyWeight: clamp(params.config?.overlapPenaltyWeight ?? DEFAULT_SOLVER_CONFIG.overlapPenaltyWeight, 0, 45),
  };

  const activeModules = params.modules.filter((m) => !m.completed);
  const working = activeModules.length >= 2 ? activeModules : params.modules;
  const modMap = new Map(working.map((m) => [m.id, m]));
  const nodeIds = working.map((m) => m.id);

  const embeddings = params.embeddings ?? null;
  const usingEmbeddings =
    embeddings !== null &&
    working.filter((m) => Array.isArray(embeddings[m.id]) && embeddings[m.id].length > 0).length >= 2;

  // 1. Build candidate cross-subject similarity edges
  const candidates = computeCrossSubjectCandidates(working, embeddings, cfg.similarityThreshold);
  const edgeMap = new Map<string, ConflictEdge>();

  const pairKey = (u: string, v: string) => (u < v ? `${u}::${v}` : `${v}::${u}`);

  for (const cand of candidates) {
    const a = modMap.get(cand.aId);
    const b = modMap.get(cand.bId);
    if (!a || !b) continue;
    const bridge = DOMAIN_BRIDGES.find((br) => br.label === cand.sharedConcept) ?? null;
    const [from, to] = orientPair(a, b, bridge, cand.suggestedRelation, cfg.useEdfDeadlineBoost);
    const rationale = bridge
      ? bridge.rationale(from.courseCode, to.courseCode)
      : `High ${cand.source === 'embedding' ? 'semantic embedding' : 'lexical'} similarity (${cand.similarity.toFixed(2)}) between ${from.courseCode} and ${to.courseCode}; build the core mental model in ${from.courseCode} first.`;
    edgeMap.set(pairKey(from.id, to.id), {
      id: `e-${from.id}-${to.id}`,
      fromId: from.id,
      toId: to.id,
      concept: cand.sharedConcept,
      relationship: cand.suggestedRelation,
      similarity: cand.similarity,
      source: cand.source,
      rationale,
    });
  }

  // Merge Gemini-classified edges (respecting Gemini's explicit orientation & label)
  const validRel = new Set<ConflictRelation>(['Foundation', 'Application', 'Shared Technique', 'Prerequisite']);
  for (const ae of params.aiEdges ?? []) {
    if (!modMap.has(ae.fromId) || !modMap.has(ae.toId) || ae.fromId === ae.toId) continue;
    const embSim =
      usingEmbeddings && embeddings?.[ae.fromId] && embeddings?.[ae.toId]
        ? cosineSimilarity(embeddings[ae.fromId], embeddings[ae.toId])
        : null;
    const conf = clamp(Number(ae.confidence) || 0.78, 0.4, 0.99);
    const sim = Math.round((embSim !== null ? embSim * 0.65 + conf * 0.35 : conf) * 100) / 100;
    if (sim < cfg.similarityThreshold - 0.06) continue;
    const rel = validRel.has(ae.relationship) ? ae.relationship : 'Shared Technique';
    edgeMap.set(pairKey(ae.fromId, ae.toId), {
      id: `e-ai-${ae.fromId}-${ae.toId}`,
      fromId: ae.fromId,
      toId: ae.toId,
      concept: ae.concept.trim() || 'Shared cross-subject concept',
      relationship: rel,
      similarity: sim,
      source: 'gemini',
      rationale: ae.rationale.trim() || 'Identified by cross-subject concept classification.',
    });
  }

  // Cap edges per node to keep the study DAG clean & realistic
  const perNodeCount = new Map<string, number>();
  const allEdges: ConflictEdge[] = [];
  for (const edge of Array.from(edgeMap.values()).sort((x, y) => y.similarity - x.similarity)) {
    const cf = perNodeCount.get(edge.fromId) ?? 0;
    const ct = perNodeCount.get(edge.toId) ?? 0;
    if (cf >= 3 || ct >= 3) continue;
    allEdges.push({ ...edge });
    perNodeCount.set(edge.fromId, cf + 1);
    perNodeCount.set(edge.toId, ct + 1);
    if (allEdges.length >= 16) break;
  }

  // Optional demonstration cycle so students/judges can inspect Tarjan's SCC + Minimum Feedback Arc Set live
  if (cfg.includeSampleCycle && allEdges.length >= 1) {
    const first = allEdges[0];
    allEdges.push({
      id: `e-demo-cycle-${first.toId}-${first.fromId}`,
      fromId: first.toId,
      toId: first.fromId,
      concept: `Simulated feedback link (${first.concept})`,
      relationship: 'Shared Technique',
      similarity: Math.max(0.5, Math.round((first.similarity - 0.14) * 100) / 100),
      source: 'lexical',
      rationale: 'Injected reciprocal dependency to verify Tarjan SCC detection and greedy feedback-arc breaking.',
    });
  }

  // 2. Tarjan SCC detection + Greedy Minimum Feedback Arc Set cycle breaking
  const buildAdj = (edges: ConflictEdge[]) => {
    const adj = new Map<string, string[]>();
    for (const id of nodeIds) adj.set(id, []);
    for (const e of edges) {
      if (!e.brokenForCycle) adj.get(e.fromId)?.push(e.toId);
    }
    return adj;
  };

  const initialSccs = findStronglyConnectedComponents(nodeIds, buildAdj(allEdges));
  const brokenFeedbackArcs: OverlapAlgorithmAnalysis['brokenFeedbackArcs'] = [];

  for (let guard = 0; guard < allEdges.length; guard++) {
    const sccs = findStronglyConnectedComponents(nodeIds, buildAdj(allEdges));
    if (sccs.length === 0) break;
    const compSet = new Set(sccs[0]);
    const internal = allEdges.filter(
      (e) => !e.brokenForCycle && compSet.has(e.fromId) && compSet.has(e.toId),
    );
    if (internal.length === 0) break;
    // Break the weakest edge inside the SCC (lowest relation weight, then lowest similarity)
    internal.sort(
      (a, b) => relationStrength(a.relationship) - relationStrength(b.relationship) || a.similarity - b.similarity,
    );
    const victim = internal[0];
    victim.brokenForCycle = true;
    brokenFeedbackArcs.push({
      fromTitle: modMap.get(victim.fromId)?.title ?? victim.fromId,
      toTitle: modMap.get(victim.toId)?.title ?? victim.toId,
      concept: victim.concept,
      similarity: victim.similarity,
    });
  }

  const dagEdges = allEdges.filter((e) => !e.brokenForCycle);

  // 3. Degrees & PageRank foundational hub scores
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  const outEdges = new Map<string, ConflictEdge[]>();
  const inEdges = new Map<string, ConflictEdge[]>();
  for (const id of nodeIds) {
    inDeg.set(id, 0);
    outDeg.set(id, 0);
    outEdges.set(id, []);
    inEdges.set(id, []);
  }
  for (const e of dagEdges) {
    outDeg.set(e.fromId, (outDeg.get(e.fromId) ?? 0) + 1);
    inDeg.set(e.toId, (inDeg.get(e.toId) ?? 0) + 1);
    outEdges.get(e.fromId)?.push(e);
    inEdges.get(e.toId)?.push(e);
  }
  const pageRankMap = computeHubPageRank(nodeIds, dagEdges);

  // 4. Union-Find clustering across overlapping modules
  const dsu = new DisjointSetUnion(nodeIds);
  for (const e of allEdges) {
    dsu.union(e.fromId, e.toId);
  }
  const groupBuckets = new Map<string, string[]>();
  for (const id of nodeIds) {
    const root = dsu.find(id);
    const list = groupBuckets.get(root) ?? [];
    list.push(id);
    groupBuckets.set(root, list);
  }

  // 5. Base composite scores (before overlap penalty) to elect cluster owners
  const deadlineBoostMap = new Map<string, number>();
  const diffWeightMap = new Map<string, number>();
  const baseScoreMap = new Map<string, number>();
  for (const m of working) {
    const dw = difficultyWeightFor(m.difficulty, cfg.difficultyMultiplier);
    const days = daysUntilDate(m.examDate);
    const boost = cfg.useEdfDeadlineBoost ? Math.round((1 + clamp((21 - days) / 45, 0, 0.42)) * 100) / 100 : 1;
    const depCount = outDeg.get(m.id) ?? 0;
    const base = m.priority * (1 + 0.18 * depCount) * dw * boost;
    diffWeightMap.set(m.id, dw);
    deadlineBoostMap.set(m.id, boost);
    baseScoreMap.set(m.id, base);
  }

  // 6. Concept extraction + Greedy Approximate Set Cover across shared concepts
  const modConceptSets = new Map<string, Set<string>>();
  for (const m of working) {
    const set = new Set<string>();
    for (const c of params.moduleConcepts?.[m.id] ?? []) {
      const clean = c.trim();
      if (clean) set.add(clean);
    }
    for (const br of extractBridgeTags(m)) set.add(br.label);
    modConceptSets.set(m.id, set);
  }
  for (const e of dagEdges) {
    modConceptSets.get(e.fromId)?.add(e.concept);
    modConceptSets.get(e.toId)?.add(e.concept);
  }

  // Only count concepts spanning >= 2 modules in the Set Cover universe
  const conceptFreq = new Map<string, number>();
  for (const set of modConceptSets.values()) {
    for (const c of set) conceptFreq.set(c, (conceptFreq.get(c) ?? 0) + 1);
  }
  const sharedUniverse = new Set(
    Array.from(conceptFreq.entries())
      .filter(([, count]) => count >= 2)
      .map(([c]) => c),
  );
  const uncovered = new Set(sharedUniverse);
  const setCoverOwnerIds = new Set<string>();

  while (uncovered.size > 0) {
    let bestId: string | null = null;
    let bestRatio = -1;
    for (const m of working) {
      if (setCoverOwnerIds.has(m.id)) continue;
      const set = modConceptSets.get(m.id)!;
      let gain = 0;
      for (const c of set) if (uncovered.has(c)) gain += 1;
      if (gain === 0) continue;
      const prereqBonus = (inDeg.get(m.id) ?? 0) === 0 ? 1.25 : 1;
      const scoreFactor = (baseScoreMap.get(m.id) ?? 70) / 80;
      const ratio = (gain * scoreFactor * prereqBonus) / Math.max(0.5, m.estimatedHours);
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestId = m.id;
      }
    }
    if (!bestId) break;
    setCoverOwnerIds.add(bestId);
    for (const c of modConceptSets.get(bestId)!) uncovered.delete(c);
  }

  // Elect single Deep Study anchor per Union-Find cluster (prefer zero incoming edge + set cover + highest base score)
  const clusterOwnerMap = new Map<string, string>();
  const nodeClusterId = new Map<string, string>();
  const rawClusters: Array<{ id: string; memberIds: string[]; ownerId: string; edges: ConflictEdge[] }> = [];
  let cIdx = 1;
  for (const members of groupBuckets.values()) {
    if (members.length < 2) continue;
    const memberSet = new Set(members);
    const cEdges = allEdges.filter((e) => memberSet.has(e.fromId) && memberSet.has(e.toId));
    const ranked = [...members].sort((a, b) => {
      const aRoot = (inDeg.get(a) ?? 0) === 0 ? 1 : 0;
      const bRoot = (inDeg.get(b) ?? 0) === 0 ? 1 : 0;
      if (aRoot !== bRoot) return bRoot - aRoot;
      const aCover = setCoverOwnerIds.has(a) ? 1 : 0;
      const bCover = setCoverOwnerIds.has(b) ? 1 : 0;
      if (aCover !== bCover) return bCover - aCover;
      return (baseScoreMap.get(b) ?? 0) - (baseScoreMap.get(a) ?? 0);
    });
    const ownerId = ranked[0];
    setCoverOwnerIds.add(ownerId);
    const cid = `cluster-${cIdx++}`;
    clusterOwnerMap.set(cid, ownerId);
    for (const id of members) nodeClusterId.set(id, cid);
    rawClusters.push({ id: cid, memberIds: members, ownerId, edges: cEdges });
  }

  // 7. Apply overlap penalty & initial depth assignments
  const penaltyMap = new Map<string, number>();
  const compositeMap = new Map<string, number>();
  const actionMap = new Map<string, ConflictAction>();
  const hoursMap = new Map<string, number>();
  const reasonMap = new Map<string, string>();

  for (const m of working) {
    const cid = nodeClusterId.get(m.id) ?? null;
    const incoming = inEdges.get(m.id) ?? [];
    const isSourceFoundation = incoming.length === 0 && (outDeg.get(m.id) ?? 0) > 0;
    const isOwner = cid === null || clusterOwnerMap.get(cid) === m.id || isSourceFoundation;
    const maxSim = incoming.length > 0
      ? Math.max(...incoming.map((e) => e.similarity))
      : cid
        ? Math.max(
            0,
            ...allEdges
              .filter((e) => e.fromId === m.id || e.toId === m.id)
              .map((e) => e.similarity),
          )
        : 0;

    const penalty = isOwner ? 0 : Math.round(cfg.overlapPenaltyWeight * maxSim);
    const score = Math.round((baseScoreMap.get(m.id) ?? m.priority) - penalty);
    penaltyMap.set(m.id, penalty);
    compositeMap.set(m.id, score);

    if (!isOwner && incoming.length > 0) {
      const primary = [...incoming].sort((a, b) => b.similarity - a.similarity)[0];
      const ownerMod = modMap.get(primary.fromId);
      const isApp = primary.relationship === 'Foundation' || primary.relationship === 'Prerequisite';
      const action: ConflictAction = isApp ? 'Application Only' : 'Light Revision';
      const factor = isApp ? 0.6 : 0.55;
      actionMap.set(m.id, action);
      hoursMap.set(m.id, roundHalf(m.estimatedHours * factor));
      reasonMap.set(
        m.id,
        `${primary.relationship} (${primary.similarity.toFixed(2)}) covered by ${ownerMod?.courseCode ?? 'earlier course'}: “${ownerMod?.title ?? primary.fromId}”. Focus on ${isApp ? 'exam applications & edge cases' : 'quick revision & formula contrast'}.`,
      );
    } else if (!isOwner && cid) {
      const ownerMod = modMap.get(clusterOwnerMap.get(cid)!);
      actionMap.set(m.id, 'Light Revision');
      hoursMap.set(m.id, roundHalf(m.estimatedHours * 0.6));
      reasonMap.set(
        m.id,
        `Shares cluster concept (${maxSim.toFixed(2)}) with anchor “${ownerMod?.title ?? ''}” (${ownerMod?.courseCode ?? ''}); demoted to avoid redundant deep study.`,
      );
    } else {
      const depCount = outDeg.get(m.id) ?? 0;
      actionMap.set(m.id, 'Deep Study');
      hoursMap.set(m.id, roundHalf(m.estimatedHours));
      reasonMap.set(
        m.id,
        depCount > 0
          ? `Foundational anchor unlocking ${depCount} cross-subject module${depCount === 1 ? '' : 's'} (priority ${m.priority}/100).`
          : `Standalone primary depth (priority ${m.priority}/100${cfg.useEdfDeadlineBoost && (deadlineBoostMap.get(m.id) ?? 1) > 1.1 ? `, deadline boost ×${deadlineBoostMap.get(m.id)}` : ''}).`,
      );
    }
  }

  // 8. Kahn's Topological Sort (priority max-selection tie-breaker + DAG stage levels)
  const remIn = new Map(inDeg);
  const ready = nodeIds.filter((id) => (remIn.get(id) ?? 0) === 0);
  const topoOrderIds: string[] = [];
  const topoLevel = new Map<string, number>();
  for (const id of ready) topoLevel.set(id, 0);

  while (ready.length > 0) {
    ready.sort((a, b) => (compositeMap.get(b) ?? 0) - (compositeMap.get(a) ?? 0) || a.localeCompare(b));
    const current = ready.shift()!;
    topoOrderIds.push(current);
    const curLevel = topoLevel.get(current) ?? 0;
    for (const e of outEdges.get(current) ?? []) {
      topoLevel.set(e.toId, Math.max(topoLevel.get(e.toId) ?? 0, curLevel + 1));
      const nextDeg = (remIn.get(e.toId) ?? 1) - 1;
      remIn.set(e.toId, nextDeg);
      if (nextDeg === 0) ready.push(e.toId);
    }
  }
  // Safety append if anything remained (should never trigger after cycle breaking)
  for (const id of nodeIds) {
    if (!topoOrderIds.includes(id)) {
      topoOrderIds.push(id);
      topoLevel.set(id, 0);
    }
  }

  // 9. Optional time-budget constraint satisfaction (greedy demotion of lowest-score leaf modules)
  const rawHours = Math.round(working.reduce((s, m) => s + m.estimatedHours, 0) * 10) / 10;
  const totalAdjusted = () => Math.round(working.reduce((s, m) => s + (hoursMap.get(m.id) ?? 0), 0) * 10) / 10;
  const budgetWarnings: string[] = [];

  if (cfg.hoursBudget !== null && cfg.hoursBudget > 0 && totalAdjusted() > cfg.hoursBudget) {
    const byLowest = [...working].sort((a, b) => {
      const aUnlock = (outDeg.get(a.id) ?? 0) > 0 ? 1 : 0;
      const bUnlock = (outDeg.get(b.id) ?? 0) > 0 ? 1 : 0;
      if (aUnlock !== bUnlock) return aUnlock - bUnlock;
      return (compositeMap.get(a.id) ?? 0) - (compositeMap.get(b.id) ?? 0);
    });
    for (const m of byLowest) {
      if (totalAdjusted() <= cfg.hoursBudget) break;
      const curAction = actionMap.get(m.id)!;
      if (curAction === 'Deep Study') {
        const nextH = roundHalf(m.estimatedHours * 0.5);
        actionMap.set(m.id, 'Light Revision');
        hoursMap.set(m.id, nextH);
        reasonMap.set(m.id, `Compressed to Light Revision (${nextH}h) to stay inside your ${cfg.hoursBudget}h budget.`);
      }
    }
    for (const m of byLowest) {
      if (totalAdjusted() <= cfg.hoursBudget) break;
      if ((outDeg.get(m.id) ?? 0) > 0) continue;
      if (actionMap.get(m.id) !== 'Skip if short on time') {
        actionMap.set(m.id, 'Skip if short on time');
        hoursMap.set(m.id, 0);
        reasonMap.set(m.id, `Lowest composite score (${compositeMap.get(m.id)}); deferred to keep higher-leverage anchors inside ${cfg.hoursBudget}h.`);
      }
    }
    if (totalAdjusted() > cfg.hoursBudget) {
      budgetWarnings.push(
        `Even after compressing overlaps and deferring optional leaves, core prerequisite modules need ${totalAdjusted()}h (above your ${cfg.hoursBudget}h cap).`,
      );
    }
  }

  // 10. Critical Path Method (CPM) on the DAG weighted by adjustedHours
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of topoOrderIds) {
    const preds = inEdges.get(id) ?? [];
    const start = preds.length === 0 ? 0 : Math.max(...preds.map((e) => ef.get(e.fromId) ?? 0));
    const dur = hoursMap.get(id) ?? 0;
    es.set(id, Math.round(start * 10) / 10);
    ef.set(id, Math.round((start + dur) * 10) / 10);
  }
  const projectEnd = Math.max(0, ...Array.from(ef.values()));
  const lf = new Map<string, number>();
  const ls = new Map<string, number>();
  for (const id of [...topoOrderIds].reverse()) {
    const succs = outEdges.get(id) ?? [];
    const finish = succs.length === 0 ? projectEnd : Math.min(...succs.map((e) => ls.get(e.toId) ?? projectEnd));
    const dur = hoursMap.get(id) ?? 0;
    lf.set(id, Math.round(finish * 10) / 10);
    ls.set(id, Math.round((finish - dur) * 10) / 10);
  }

  // Trace the longest connected chain for visual critical-path highlighting
  const chainEndId = topoOrderIds.reduce<string | null>((best, id) => {
    const hasLink = (inDeg.get(id) ?? 0) > 0 || (outDeg.get(id) ?? 0) > 0;
    if (!hasLink) return best;
    if (!best) return id;
    return (ef.get(id) ?? 0) > (ef.get(best) ?? 0) ? id : best;
  }, null);

  const criticalPathIds: string[] = [];
  if (chainEndId) {
    let cursor: string = chainEndId;
    const seen = new Set<string>();
    while (!seen.has(cursor)) {
      seen.add(cursor);
      criticalPathIds.unshift(cursor);
      const preds: ReadonlyArray<{ fromId: string }> = inEdges.get(cursor) ?? [];
      if (preds.length === 0) break;
      const bestPred = preds.reduce((a, b) =>
        (ef.get(a.fromId) ?? 0) >= (ef.get(b.fromId) ?? 0) ? a : b,
      );
      cursor = bestPred.fromId;
    }
  }
  const criticalSet = new Set(criticalPathIds);
  const criticalPathHours = chainEndId ? Math.round((ef.get(chainEndId) ?? 0) * 10) / 10 : 0;

  // Identify top PageRank hubs (modules with >= 1 dependent)
  const hubModuleIds = [...working]
    .filter((m) => (outDeg.get(m.id) ?? 0) >= 1)
    .sort((a, b) => (pageRankMap.get(b.id) ?? 0) - (pageRankMap.get(a.id) ?? 0))
    .slice(0, 3)
    .map((m) => m.id);
  const hubSet = new Set(hubModuleIds);

  // Assemble finalized cluster records
  const clusters: ConflictCluster[] = rawClusters
    .map((rc) => {
      const owner = modMap.get(rc.ownerId)!;
      const avgSim =
        rc.edges.length > 0
          ? Math.round((rc.edges.reduce((s, e) => s + e.similarity, 0) / rc.edges.length) * 100) / 100
          : cfg.similarityThreshold;
      const hoursSaved =
        Math.round(
          rc.memberIds.reduce((s, id) => {
            const base = modMap.get(id)?.estimatedHours ?? 0;
            const adj = hoursMap.get(id) ?? base;
            return s + Math.max(0, base - adj);
          }, 0) * 10,
        ) / 10;
      const topEdge = [...rc.edges].sort((a, b) => b.similarity - a.similarity)[0];
      const tags = Array.from(new Set(rc.edges.map((e) => e.concept))).slice(0, 4);
      return {
        id: rc.id,
        label: topEdge?.concept ?? `Shared cluster around ${owner.title}`,
        conceptTags: tags,
        ownerModuleId: owner.id,
        ownerTitle: owner.title,
        ownerSubject: owner.courseCode,
        memberIds: rc.memberIds,
        avgSimilarity: avgSim,
        hoursSaved,
      };
    })
    .sort((a, b) => b.hoursSaved - a.hoursSaved || b.avgSimilarity - a.avgSimilarity);

  const nodes: ConflictNodeMetrics[] = topoOrderIds.map((id, idx) => {
    const m = modMap.get(id)!;
    const slack = Math.max(0, Math.round(((ls.get(id) ?? 0) - (es.get(id) ?? 0)) * 10) / 10);
    return {
      moduleId: m.id,
      title: m.title,
      subject: m.subject,
      courseCode: m.courseCode,
      examDate: m.examDate,
      difficulty: m.difficulty,
      priority: m.priority,
      baseHours: m.estimatedHours,
      adjustedHours: hoursMap.get(id) ?? m.estimatedHours,
      action: actionMap.get(id) ?? 'Deep Study',
      topoOrder: idx + 1,
      topoLevel: topoLevel.get(id) ?? 0,
      dependencyCount: outDeg.get(id) ?? 0,
      inDegree: inDeg.get(id) ?? 0,
      outDegree: outDeg.get(id) ?? 0,
      difficultyWeight: diffWeightMap.get(id) ?? 1,
      deadlineBoost: deadlineBoostMap.get(id) ?? 1,
      overlapPenalty: penaltyMap.get(id) ?? 0,
      compositeScore: compositeMap.get(id) ?? m.priority,
      pageRank: pageRankMap.get(id) ?? 50,
      clusterId: nodeClusterId.get(id) ?? null,
      isSetCoverOwner: setCoverOwnerIds.has(id) && (nodeClusterId.get(id) !== undefined),
      isHub: hubSet.has(id),
      earliestStart: es.get(id) ?? 0,
      earliestFinish: ef.get(id) ?? m.estimatedHours,
      slack,
      isCritical: criticalSet.has(id),
      coveredConcepts: Array.from(modConceptSets.get(id) ?? []).slice(0, 5),
      reason: reasonMap.get(id) ?? '',
    };
  });

  const optimizedHours = totalAdjusted();
  const timeSavedEstimate = Math.round(Math.max(0, rawHours - optimizedHours) * 10) / 10;

  const overlaps: OverlapResolverResult['overlaps'] = dagEdges.map((e) => {
    const from = modMap.get(e.fromId)!;
    const to = modMap.get(e.toId)!;
    return {
      concept: e.concept,
      subjectsInvolved: [from.courseCode, to.courseCode],
      modules: [from.title, to.title],
      relationship: e.relationship,
      recommendation: e.rationale,
      similarity: e.similarity,
      detectionSource: e.source,
    };
  });

  const warnings: string[] = [...(params.aiWarnings ?? []), ...budgetWarnings];
  if (brokenFeedbackArcs.length > 0) {
    warnings.unshift(
      `Tarjan SCC detected ${initialSccs.length} dependency cycle${initialSccs.length === 1 ? '' : 's'} and broke ${brokenFeedbackArcs.length} weakest feedback arc${brokenFeedbackArcs.length === 1 ? '' : 's'} (${brokenFeedbackArcs.map((a) => `${a.fromTitle} → ${a.toTitle}`).join('; ')}) into light cross-links so the order is acyclic.`,
    );
  }
  if (warnings.length === 0 && overlaps.length > 0) {
    const firstFrom = modMap.get(dagEdges[0].fromId);
    const firstTo = modMap.get(dagEdges[0].toId);
    if (firstFrom && firstTo) {
      warnings.push(
        `Complete “${firstFrom.title}” (${firstFrom.courseCode}) before “${firstTo.title}” (${firstTo.courseCode}) to honor the strongest prerequisite edge (${dagEdges[0].similarity.toFixed(2)}).`,
      );
    }
  }

  const subjectCount = new Set(working.map((m) => m.courseCode)).size;
  const fallbackSummary =
    overlaps.length > 0
      ? `Resolved ${working.length} modules across ${subjectCount} subjects using ${usingEmbeddings ? 'semantic embedding' : 'TF-IDF & domain'} cosine similarity (≥ ${cfg.similarityThreshold.toFixed(2)}), Union-Find clustering (${clusters.length} cluster${clusters.length === 1 ? '' : 's'}), Greedy Set Cover, and priority-weighted Kahn topological sort. Demoting redundant overlaps saves ${timeSavedEstimate}h (${rawHours}h → ${optimizedHours}h) while keeping your ${criticalPathHours}h critical chain ordered.`
      : `No cross-subject pairs crossed similarity threshold ${cfg.similarityThreshold.toFixed(2)} across ${working.length} modules. Lower the similarity slider or run live AI + embedding detection to uncover softer conceptual links.`;

  const analysis: OverlapAlgorithmAnalysis = {
    similarityMethod: usingEmbeddings ? 'gemini-embedding' : 'tfidf-hybrid',
    thresholdUsed: cfg.similarityThreshold,
    rawHours,
    optimizedHours,
    budgetHours: cfg.hoursBudget,
    clusterCount: clusters.length,
    sccCycles: initialSccs.map((comp) => comp.map((id) => modMap.get(id)?.title ?? id)),
    brokenFeedbackArcs,
    criticalPathIds,
    criticalPathHours,
    hubModuleIds,
    setCoverOwnerIds: Array.from(setCoverOwnerIds),
    setCoverTotalConcepts: sharedUniverse.size,
    setCoverCoveredConcepts: sharedUniverse.size - uncovered.size,
    nodes,
    edges: allEdges,
    clusters,
  };

  return {
    source: params.source,
    overlaps,
    unifiedPriorityQueue: nodes.map((n) => ({
      order: n.topoOrder,
      moduleId: n.moduleId,
      title: n.title,
      subject: n.subject,
      action: n.action,
      adjustedHours: n.adjustedHours,
      reason: n.reason,
    })),
    timeSavedEstimate,
    studyStrategySummary: params.aiSummary?.trim() ? params.aiSummary.trim() : fallbackSummary,
    warnings: warnings.slice(0, 6),
    analysis,
    solverCache:
      params.source === 'gemini'
        ? {
            embeddings,
            aiEdges: params.aiEdges ?? [],
            moduleConcepts: params.moduleConcepts ?? {},
            aiSummary: params.aiSummary ?? '',
            aiWarnings: params.aiWarnings ?? [],
          }
        : undefined,
  };
}
