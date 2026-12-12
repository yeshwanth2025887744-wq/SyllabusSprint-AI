import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import type {
  ConflictAction,
  ConflictEdge,
  ConflictNodeMetrics,
  CourseSprint,
  OverlapResolverResult,
  OverlapSolverConfig,
} from '../../types';
import { ApiClientError, resolveOverlapsWithGemini } from '../../utils/api';
import {
  DEFAULT_SOLVER_CONFIG,
  runHybridConflictResolver,
  type SolverModuleInput,
} from '../../utils/conflictResolver';
import { formatHours } from '../../utils/scheduler';

interface ConflictResolverViewProps {
  sprints: CourseSprint[];
  onGoToDecomposer: () => void;
}

type ResultTab = 'queue' | 'graph' | 'clusters' | 'scoring';
type ScoreSort = 'topo' | 'score' | 'pagerank';

const COURSE_SVG_PALETTE = [
  { fill: '#EFF6FF', stroke: '#93C5FD', code: '#1D4ED8' },
  { fill: '#ECFDF3', stroke: '#6EE7B7', code: '#047857' },
  { fill: '#FFFAEB', stroke: '#FCD34D', code: '#B45309' },
  { fill: '#F5F3FF', stroke: '#C4B5FD', code: '#6D28D9' },
  { fill: '#F8FAFC', stroke: '#CBD5E1', code: '#334155' },
];

function sprintsToSolverModules(sprints: CourseSprint[]): SolverModuleInput[] {
  return sprints.flatMap((s) =>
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
}

function actionTextClass(action: ConflictAction): string {
  if (action === 'Deep Study') return 'text-[#1D4ED8] font-semibold';
  if (action === 'Application Only') return 'text-[#047857] font-medium';
  if (action === 'Light Revision') return 'text-[#B45309] font-medium';
  return 'text-[#667085] line-through';
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function buildFormulaString(node: ConflictNodeMetrics): string {
  const depFactor = (1 + 0.18 * node.dependencyCount).toFixed(2);
  return `${node.priority} × ${depFactor} × ${node.difficultyWeight.toFixed(2)} × ${node.deadlineBoost.toFixed(2)} − ${node.overlapPenalty} = ${node.compositeScore}`;
}

export function ConflictResolverView({ sprints, onGoToDecomposer }: ConflictResolverViewProps) {
  const [pickedIds, setPickedIds] = useState<string[]>(() => sprints.map((s) => s.id));
  const [config, setConfig] = useState<OverlapSolverConfig>(DEFAULT_SOLVER_CONFIG);
  const [budgetEnabled, setBudgetEnabled] = useState(false);
  const [budgetValue, setBudgetValue] = useState(20);
  const [activeTab, setActiveTab] = useState<ResultTab>('queue');
  const [scoreSort, setScoreSort] = useState<ScoreSort>('topo');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [liveCache, setLiveCache] = useState<{
    key: string;
    cache: NonNullable<OverlapResolverResult['solverCache']>;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedSprints = useMemo(
    () => sprints.filter((s) => pickedIds.includes(s.id)),
    [sprints, pickedIds],
  );
  const selectionKey = useMemo(
    () => selectedSprints.map((s) => s.id).sort().join('|'),
    [selectedSprints],
  );
  const solverModules = useMemo(() => sprintsToSolverModules(selectedSprints), [selectedSprints]);

  const rawRemainingHours = useMemo(() => {
    const open = solverModules.filter((m) => !m.completed);
    const list = open.length >= 2 ? open : solverModules;
    return Math.max(4, Math.ceil(list.reduce((sum, m) => sum + m.estimatedHours, 0)));
  }, [solverModules]);

  const effectiveConfig = useMemo<OverlapSolverConfig>(
    () => ({
      ...config,
      hoursBudget: budgetEnabled ? Math.min(budgetValue, rawRemainingHours) : null,
    }),
    [config, budgetEnabled, budgetValue, rawRemainingHours],
  );

  const activeLiveCache = liveCache && liveCache.key === selectionKey ? liveCache.cache : null;

  const result = useMemo<OverlapResolverResult | null>(() => {
    if (selectedSprints.length < 2 || solverModules.length < 2) return null;
    return runHybridConflictResolver({
      modules: solverModules,
      config: effectiveConfig,
      embeddings: activeLiveCache?.embeddings ?? null,
      aiEdges: activeLiveCache?.aiEdges,
      moduleConcepts: activeLiveCache?.moduleConcepts,
      aiSummary: activeLiveCache?.aiSummary,
      aiWarnings: activeLiveCache?.aiWarnings,
      source: activeLiveCache ? 'gemini' : 'offline',
    });
  }, [selectedSprints.length, solverModules, effectiveConfig, activeLiveCache]);

  const analysis = result?.analysis;

  const courseColorMap = useMemo(() => {
    const map = new Map<string, (typeof COURSE_SVG_PALETTE)[number]>();
    selectedSprints.forEach((s, idx) => {
      map.set(s.courseCode, COURSE_SVG_PALETTE[idx % COURSE_SVG_PALETTE.length]);
    });
    return map;
  }, [selectedSprints]);

  const sortedScoringNodes = useMemo(() => {
    if (!analysis) return [];
    const copy = [...analysis.nodes];
    if (scoreSort === 'score') {
      return copy.sort((a, b) => b.compositeScore - a.compositeScore);
    }
    if (scoreSort === 'pagerank') {
      return copy.sort((a, b) => b.pageRank - a.pageRank || b.compositeScore - a.compositeScore);
    }
    return copy;
  }, [analysis, scoreSort]);

  const graphLayout = useMemo(() => {
    if (!analysis) {
      return {
        connected: [] as ConflictNodeMetrics[],
        isolated: [] as ConflictNodeMetrics[],
        levels: [] as ConflictNodeMetrics[][],
        positions: new Map<string, { x: number; y: number }>(),
        width: 720,
        height: 260,
        nodeW: 204,
        nodeH: 66,
      };
    }
    const touched = new Set<string>();
    for (const e of analysis.edges) {
      touched.add(e.fromId);
      touched.add(e.toId);
    }
    const connected = analysis.nodes.filter((n) => touched.has(n.moduleId));
    const isolated = analysis.nodes.filter((n) => !touched.has(n.moduleId));
    const maxLevel = connected.reduce((m, n) => Math.max(m, n.topoLevel), 0);
    const levels: ConflictNodeMetrics[][] = Array.from({ length: connected.length > 0 ? maxLevel + 1 : 0 }, () => []);
    for (const n of connected) {
      levels[n.topoLevel].push(n);
    }
    for (const col of levels) {
      col.sort((a, b) => (b.isCritical ? 1 : 0) - (a.isCritical ? 1 : 0) || b.compositeScore - a.compositeScore);
    }

    const nodeW = 204;
    const nodeH = 66;
    const colGap = 112;
    const rowGap = 24;
    const padX = 24;
    const padY = 44;
    const maxRows = Math.max(1, ...levels.map((c) => c.length));
    const width = Math.max(680, padX * 2 + levels.length * nodeW + Math.max(0, levels.length - 1) * colGap);
    const height = Math.max(240, padY + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap + 26);

    const positions = new Map<string, { x: number; y: number }>();
    levels.forEach((col, cIdx) => {
      const colH = col.length * nodeH + Math.max(0, col.length - 1) * rowGap;
      const startY = padY + Math.round((height - padY - 26 - colH) / 2);
      const x = padX + cIdx * (nodeW + colGap);
      col.forEach((node, rIdx) => {
        positions.set(node.moduleId, { x, y: startY + rIdx * (nodeH + rowGap) });
      });
    });

    return { connected, isolated, levels, positions, width, height, nodeW, nodeH };
  }, [analysis]);

  const inspectedNode = useMemo(() => {
    if (!analysis) return null;
    if (selectedNodeId) {
      const hit = analysis.nodes.find((n) => n.moduleId === selectedNodeId);
      if (hit) return hit;
    }
    const firstConnected = graphLayout.connected[0];
    return firstConnected ?? analysis.nodes[0] ?? null;
  }, [analysis, selectedNodeId, graphLayout.connected]);

  const toggleSprint = (id: string) => {
    setPickedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setSelectedNodeId(null);
    setErrorMsg(null);
  };

  const handleResolveLive = async () => {
    if (selectedSprints.length < 2) {
      setErrorMsg('Select at least 2 saved courses to map cross-subject overlaps.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await resolveOverlapsWithGemini({
        config: effectiveConfig,
        subjects: selectedSprints.map((s) => ({
          subject: `${s.courseCode} · ${s.courseTitle}`,
          courseCode: s.courseCode,
          examDate: s.examDate,
          modules: s.modules.map((m) => ({
            id: m.id,
            title: m.title,
            unit: m.unit,
            summary: m.summary,
            keyTerms: m.keyTerms,
            estimatedHours: m.estimatedHours,
            priority: m.priority,
            difficulty: m.difficulty,
            completed: m.completed,
          })),
        })),
      });
      if (res.solverCache) {
        setLiveCache({ key: selectionKey, cache: res.solverCache });
      }
      setSelectedNodeId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Live hybrid AI & embedding analysis failed. Showing the deterministic offline graph plan below.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetSolver = () => {
    setConfig(DEFAULT_SOLVER_CONFIG);
    setBudgetEnabled(false);
    setBudgetValue(Math.max(6, Math.round(rawRemainingHours * 0.7)));
    setLiveCache(null);
    setErrorMsg(null);
  };

  const isEdgeCritical = (edge: ConflictEdge): boolean => {
    if (!analysis || edge.brokenForCycle) return false;
    const ids = analysis.criticalPathIds;
    for (let i = 0; i < ids.length - 1; i++) {
      if (ids[i] === edge.fromId && ids[i + 1] === edge.toId) return true;
    }
    return false;
  };

  const nodeMap = useMemo(
    () => new Map((analysis?.nodes ?? []).map((n) => [n.moduleId, n])),
    [analysis],
  );

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Multi-subject overlap &amp; conflict resolver
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Combines cross-subject cosine similarity, Union-Find clustering, greedy Set Cover, Tarjan cycle detection, PageRank hubs, Critical Path hours, and priority-weighted Kahn topological sorting so you learn shared theory once.
            </p>
          </div>
          {analysis && (
            <button
              type="button"
              onClick={handleResetSolver}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset defaults
            </button>
          )}
        </div>

        {sprints.length < 2 ? (
          <div className="mt-5 rounded-lg bg-[#F8FAFC] p-5 text-sm text-[#475467]">
            <p>Add at least two course sprints (or load the sample semester in Overview) to compare overlaps.</p>
            <button
              type="button"
              onClick={onGoToDecomposer}
              className="mt-3 inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
            >
              Add another course
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
              {sprints.map((s) => {
                const active = pickedIds.includes(s.id);
                const openCount = s.modules.filter((m) => !m.completed).length;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSprint(s.id)}
                    aria-pressed={active}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3.5 text-left transition-colors ${
                      active ? 'border-[#1D4ED8] bg-[#EFF6FF]' : 'border-[#E4E7EC] bg-white hover:bg-[#F9FAFB]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border ${
                        active ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white' : 'border-[#98A2B3] bg-white'
                      }`}
                    >
                      {active && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#101828]">{s.courseCode}</p>
                      <p className="truncate text-xs text-[#475467]">{s.courseTitle}</p>
                      <p className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                        {openCount} open · Exam {s.examDate.slice(5)}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={loading || selectedSprints.length < 2}
                onClick={handleResolveLive}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-55 whitespace-nowrap"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Running embeddings &amp; AI graph…
                  </>
                ) : (
                  'Run Gemini embeddings + graph scan'
                )}
              </button>
              <span className="text-xs text-[#667085]">
                {activeLiveCache
                  ? analysis?.similarityMethod === 'gemini-embedding'
                    ? 'Active source: Gemini semantic embeddings + classified edges (sliders re-solve live)'
                    : 'Active source: Gemini classified edges + graph solver (sliders re-solve live)'
                  : 'Active source: Instant offline TF-IDF & concept-bridge graph (re-solves live)'}
              </span>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs leading-relaxed text-[#991B1B]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Live deterministic solver controls */}
            <div className="mt-6 grid gap-5 border-t border-[#EAECF0] pt-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="solver-threshold" className="font-medium text-[#344054]">
                    Similarity threshold
                  </label>
                  <span className="font-mono font-semibold text-[#101828] tabular-nums">
                    {config.similarityThreshold.toFixed(2)}
                  </span>
                </div>
                <input
                  id="solver-threshold"
                  type="range"
                  min={0.45}
                  max={0.88}
                  step={0.02}
                  value={config.similarityThreshold}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, similarityThreshold: Number(e.target.value) }))
                  }
                  className="mt-2 w-full accent-[#1D4ED8]"
                />
                <p className="mt-0.5 text-[11px] text-[#667085]">Lower catches softer links</p>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="solver-penalty" className="font-medium text-[#344054]">
                    Overlap penalty
                  </label>
                  <span className="font-mono font-semibold text-[#101828] tabular-nums">
                    {config.overlapPenaltyWeight} pts
                  </span>
                </div>
                <input
                  id="solver-penalty"
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  value={config.overlapPenaltyWeight}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, overlapPenaltyWeight: Number(e.target.value) }))
                  }
                  className="mt-2 w-full accent-[#1D4ED8]"
                />
                <p className="mt-0.5 text-[11px] text-[#667085]">Demotes redundant copies</p>
              </div>

              <div>
                <label htmlFor="solver-diff-mode" className="block text-xs font-medium text-[#344054]">
                  Difficulty weighting
                </label>
                <select
                  id="solver-diff-mode"
                  value={config.difficultyMultiplier}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      difficultyMultiplier: e.target.value as OverlapSolverConfig['difficultyMultiplier'],
                    }))
                  }
                  className="mt-1.5 min-h-[38px] w-full rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs text-[#101828]"
                >
                  <option value="balanced">Balanced (0.9 / 1.0 / 1.2×)</option>
                  <option value="hard-first">Hard first (0.82 / 1.0 / 1.35×)</option>
                  <option value="quick-wins">Quick wins (1.25 / 1.0 / 0.85×)</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs">
                  <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[#344054]">
                    <input
                      type="checkbox"
                      checked={budgetEnabled}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setBudgetEnabled(next);
                        if (next) setBudgetValue(Math.max(4, Math.round(rawRemainingHours * 0.7)));
                      }}
                      className="h-3.5 w-3.5 accent-[#1D4ED8]"
                    />
                    Cap total hours
                  </label>
                  <span className="font-mono font-semibold text-[#101828] tabular-nums">
                    {budgetEnabled ? `${Math.min(budgetValue, rawRemainingHours)}h` : 'Off'}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Maximum study hours budget"
                  min={4}
                  max={rawRemainingHours}
                  step={1}
                  disabled={!budgetEnabled}
                  value={Math.min(budgetValue, rawRemainingHours)}
                  onChange={(e) => setBudgetValue(Number(e.target.value))}
                  className="mt-2 w-full accent-[#1D4ED8] disabled:opacity-35"
                />
                <p className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                  Raw syllabus load: {rawRemainingHours}h
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#475467]">
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={config.useEdfDeadlineBoost}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, useEdfDeadlineBoost: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[#1D4ED8]"
                />
                Apply Earliest Deadline First (EDF) boost inside prerequisite order
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(config.includeSampleCycle)}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeSampleCycle: e.target.checked }))
                  }
                  className="h-3.5 w-3.5 accent-[#1D4ED8]"
                />
                Simulate circular dependency (test Tarjan SCC cycle breaking)
              </label>
            </div>
          </>
        )}
      </section>

      {result && analysis && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white">
          {/* Flat 4-metric strip separated by hairlines */}
          <dl className="grid grid-cols-2 divide-y divide-[#EAECF0] border-b border-[#EAECF0] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-6 py-4">
              <dt className="text-xs text-[#667085]">Hours saved</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-[#047857] tabular-nums">
                {formatHours(result.timeSavedEstimate)}h
              </dd>
              <p className="mt-0.5 font-mono text-[11px] text-[#667085] tabular-nums">
                {formatHours(analysis.rawHours)}h → {formatHours(analysis.optimizedHours)}h
              </p>
            </div>
            <div className="px-6 py-4">
              <dt className="text-xs text-[#667085]">Overlap clusters</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-[#101828] tabular-nums">
                {analysis.clusterCount}
              </dd>
              <p className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                Set cover: {analysis.setCoverCoveredConcepts}/{analysis.setCoverTotalConcepts} shared ideas
              </p>
            </div>
            <div className="px-6 py-4">
              <dt className="text-xs text-[#667085]">Critical path</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-[#1D4ED8] tabular-nums">
                {formatHours(analysis.criticalPathHours)}h
              </dd>
              <p className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                {analysis.criticalPathIds.length} chained module{analysis.criticalPathIds.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="px-6 py-4">
              <dt className="text-xs text-[#667085]">Graph status</dt>
              <dd
                className={`mt-1 text-base font-semibold tabular-nums ${
                  analysis.brokenFeedbackArcs.length > 0 ? 'text-[#B45309]' : 'text-[#101828]'
                }`}
              >
                {analysis.brokenFeedbackArcs.length > 0
                  ? `${analysis.brokenFeedbackArcs.length} cycle broken`
                  : 'Valid DAG'}
              </dd>
              <p className="mt-0.5 text-[11px] text-[#667085] tabular-nums">
                {analysis.edges.filter((e) => !e.brokenForCycle).length} active directed edges
              </p>
            </div>
          </dl>

          <div className="space-y-4 border-b border-[#EAECF0] px-6 py-5">
            <p className="text-sm leading-relaxed text-[#344054]">{result.studyStrategySummary}</p>
            {result.warnings.length > 0 && (
              <ul className="space-y-1.5 rounded-lg bg-[#FFFAEB] px-4 py-3 text-xs leading-relaxed text-[#92400E]">
                {result.warnings.map((w, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-[#F2F4F7] p-1" role="tablist">
                {(
                  [
                    ['queue', `Unified queue (${analysis.nodes.length})`],
                    ['graph', 'Dependency graph'],
                    ['clusters', `Clusters & links (${result.overlaps.length})`],
                    ['scoring', 'Scoring formula'],
                  ] as const
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tabId}
                    onClick={() => setActiveTab(tabId)}
                    className={`min-h-[36px] cursor-pointer rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === tabId
                        ? 'bg-white text-[#101828] shadow-xs'
                        : 'text-[#475467] hover:text-[#101828]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Tab 1: Unified Priority Queue (Kahn's Topological Sort) */}
          {activeTab === 'queue' && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAECF0] text-xs font-medium text-[#667085]">
                    <th className="py-3 pr-2 pl-6">Order</th>
                    <th className="px-3 py-3">Module</th>
                    <th className="px-3 py-3">Depth</th>
                    <th className="px-3 py-3 text-right">Score</th>
                    <th className="px-3 py-3 text-right">Hours</th>
                    <th className="py-3 pr-6 pl-3">Resolution rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECF0]">
                  {analysis.nodes.map((node) => {
                    const tags: string[] = [node.courseCode, `Stage ${node.topoLevel + 1}`];
                    if (node.isCritical) tags.push('Critical path');
                    if (node.isHub) tags.push(`Hub (PR ${node.pageRank})`);
                    if (node.isSetCoverOwner) tags.push('Set cover anchor');
                    return (
                      <tr key={node.moduleId} className="align-top hover:bg-[#F9FAFB]">
                        <td className="py-3.5 pr-2 pl-6 font-mono text-xs text-[#667085] tabular-nums">
                          {String(node.topoOrder).padStart(2, '0')}
                        </td>
                        <td className="px-3 py-3.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedNodeId(node.moduleId);
                              setActiveTab('graph');
                            }}
                            className="cursor-pointer text-left font-medium text-[#101828] hover:text-[#1D4ED8] hover:underline"
                          >
                            {node.title}
                          </button>
                          <p className="mt-0.5 text-xs text-[#667085] tabular-nums">
                            {tags.join(' · ')}
                          </p>
                        </td>
                        <td className={`px-3 py-3.5 text-xs whitespace-nowrap ${actionTextClass(node.action)}`}>
                          {node.action}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs text-[#101828] tabular-nums whitespace-nowrap">
                          {node.compositeScore}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          {node.adjustedHours < node.baseHours ? (
                            <span>
                              <span className="text-[#98A2B3] line-through">{formatHours(node.baseHours)}h</span>{' '}
                              <span className="font-semibold text-[#047857]">
                                {node.adjustedHours === 0 ? '0h' : `${formatHours(node.adjustedHours)}h`}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[#101828]">{formatHours(node.baseHours)}h</span>
                          )}
                        </td>
                        <td className="py-3.5 pr-6 pl-3 text-xs leading-relaxed text-[#475467]">
                          {node.reason}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Tab 2: Layered Dependency DAG (pure SVG + node inspector) */}
          {activeTab === 'graph' && (
            <div className="space-y-5 p-6">
              {graphLayout.connected.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-[#475467]">
                    No cross-subject dependency edges meet the {config.similarityThreshold.toFixed(2)} cosine similarity threshold.
                  </p>
                  <button
                    type="button"
                    onClick={() => setConfig((prev) => ({ ...prev, similarityThreshold: 0.5 }))}
                    className="mt-3 inline-flex min-h-[38px] cursor-pointer items-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-1.5 text-xs font-medium text-[#101828] hover:bg-slate-50"
                  >
                    Lower threshold to 0.50
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#475467]">
                    <span>Click any module node to inspect its PageRank score, slack, and formula breakdown.</span>
                    <div className="flex flex-wrap items-center gap-4">
                      <span>Solid blue: critical path</span>
                      <span aria-hidden="true">·</span>
                      <span>Solid slate: dependency / overlap</span>
                      {analysis.brokenFeedbackArcs.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#B45309]">Dashed amber: broken cycle arc</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-[#EAECF0] bg-[#FAFBFD]">
                    <svg
                      viewBox={`0 0 ${graphLayout.width} ${graphLayout.height}`}
                      role="img"
                      aria-label="Layered topological dependency graph showing cross-subject prerequisites and critical path"
                      className="h-auto w-full min-w-[660px]"
                    >
                      <defs>
                        <marker id="arrow-slate" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                          <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
                        </marker>
                        <marker id="arrow-blue" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                          <path d="M 0 1 L 10 5 L 0 9 z" fill="#1D4ED8" />
                        </marker>
                        <marker id="arrow-amber" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                          <path d="M 0 1 L 10 5 L 0 9 z" fill="#D97706" />
                        </marker>
                      </defs>

                      {graphLayout.levels.map((_, colIdx) => {
                        const x = 24 + colIdx * (graphLayout.nodeW + 112);
                        return (
                          <text
                            key={`stage-${colIdx}`}
                            x={x + graphLayout.nodeW / 2}
                            y={24}
                            textAnchor="middle"
                            fill="#667085"
                            fontSize="11"
                            fontFamily="monospace"
                          >
                            Stage {colIdx + 1}
                          </text>
                        );
                      })}

                      {analysis.edges.map((edge) => {
                        const pFrom = graphLayout.positions.get(edge.fromId);
                        const pTo = graphLayout.positions.get(edge.toId);
                        if (!pFrom || !pTo) return null;
                        const critical = isEdgeCritical(edge);
                        const broken = Boolean(edge.brokenForCycle);

                        const x1 = broken ? pFrom.x : pFrom.x + graphLayout.nodeW;
                        const y1 = pFrom.y + graphLayout.nodeH / 2 + (broken ? 14 : 0);
                        const x2 = broken ? pTo.x + graphLayout.nodeW : pTo.x;
                        const y2 = pTo.y + graphLayout.nodeH / 2 + (broken ? 14 : 0);
                        const midX = Math.round((x1 + x2) / 2);
                        const midY = broken
                          ? Math.round(Math.max(y1, y2) + 34)
                          : Math.round((y1 + y2) / 2);
                        const pathD = broken
                          ? `M ${x1} ${y1} Q ${midX} ${midY} ${x2} ${y2}`
                          : `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;

                        const stroke = broken ? '#D97706' : critical ? '#1D4ED8' : '#94A3B8';
                        const marker = broken ? 'url(#arrow-amber)' : critical ? 'url(#arrow-blue)' : 'url(#arrow-slate)';
                        const labelY = broken ? midY - 6 : midY - 6;

                        return (
                          <g key={edge.id}>
                            <path
                              d={pathD}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={critical ? '2.25' : '1.5'}
                              strokeDasharray={broken ? '5 4' : undefined}
                              markerEnd={marker}
                            />
                            <rect
                              x={midX - 18}
                              y={labelY - 10}
                              width="36"
                              height="14"
                              rx="3"
                              fill="#FAFBFD"
                            />
                            <text
                              x={midX}
                              y={labelY}
                              textAnchor="middle"
                              fill={broken ? '#B45309' : critical ? '#1D4ED8' : '#475467'}
                              fontSize="10"
                              fontFamily="monospace"
                            >
                              {edge.similarity.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}

                      {graphLayout.connected.map((node) => {
                        const pos = graphLayout.positions.get(node.moduleId);
                        if (!pos) return null;
                        const pal = courseColorMap.get(node.courseCode) ?? COURSE_SVG_PALETTE[0];
                        const isSelected = inspectedNode?.moduleId === node.moduleId;
                        return (
                          <g
                            key={node.moduleId}
                            role="button"
                            tabIndex={0}
                            aria-label={`${node.title}, ${node.courseCode}, ${node.action}`}
                            onClick={() => setSelectedNodeId(node.moduleId)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedNodeId(node.moduleId);
                              }
                            }}
                            className="cursor-pointer"
                          >
                            <rect
                              x={pos.x}
                              y={pos.y}
                              width={graphLayout.nodeW}
                              height={graphLayout.nodeH}
                              rx="8"
                              fill={pal.fill}
                              stroke={isSelected ? '#101828' : node.isCritical ? '#1D4ED8' : pal.stroke}
                              strokeWidth={isSelected || node.isCritical ? '2.2' : '1.2'}
                            />
                            <text
                              x={pos.x + 12}
                              y={pos.y + 19}
                              fill={pal.code}
                              fontSize="10"
                              fontWeight="600"
                              fontFamily="monospace"
                            >
                              #{node.topoOrder} · {node.courseCode} · {formatHours(node.adjustedHours)}h
                            </text>
                            <text
                              x={pos.x + 12}
                              y={pos.y + 37}
                              fill="#101828"
                              fontSize="11.5"
                              fontWeight="600"
                            >
                              {truncateText(node.title, 26)}
                            </text>
                            <text
                              x={pos.x + 12}
                              y={pos.y + 53}
                              fill="#475467"
                              fontSize="10"
                            >
                              {node.action} · PR {node.pageRank}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {inspectedNode && (
                    <div className="border-t border-[#EAECF0] pt-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <p className="text-xs text-[#667085] tabular-nums">
                            {inspectedNode.subject} · Order #{inspectedNode.topoOrder} · {inspectedNode.action}
                            {inspectedNode.isCritical ? ' · Critical path' : ''}
                            {inspectedNode.isHub ? ' · Foundational hub' : ''}
                          </p>
                          <h3 className="mt-0.5 text-sm font-semibold text-[#101828]">{inspectedNode.title}</h3>
                        </div>
                        <p className="font-mono text-xs text-[#344054] tabular-nums">
                          Score: {buildFormulaString(inspectedNode)}
                        </p>
                      </div>
                      <p className="mt-2 text-xs text-[#475467] tabular-nums">
                        CPM window: {formatHours(inspectedNode.earliestStart)}h → {formatHours(inspectedNode.earliestFinish)}h · Slack {formatHours(inspectedNode.slack)}h · PageRank {inspectedNode.pageRank}/100 · Unlocks {inspectedNode.dependencyCount} module{inspectedNode.dependencyCount === 1 ? '' : 's'}
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#475467]">{inspectedNode.reason}</p>
                    </div>
                  )}

                  {graphLayout.isolated.length > 0 && (
                    <p className="border-t border-[#EAECF0] pt-3 text-xs leading-relaxed text-[#667085]">
                      Standalone modules with no edges ≥ {config.similarityThreshold.toFixed(2)} ({graphLayout.isolated.length}):{' '}
                      {graphLayout.isolated.map((n) => `${n.courseCode} ${n.title}`).join(' · ')}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {/* Tab 3: Union-Find Clusters, Set Cover Anchors & Pairwise Links */}
          {activeTab === 'clusters' && (
            <div className="divide-y divide-[#EAECF0] px-6">
              {analysis.clusters.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#667085]">
                  No overlapping clusters above {config.similarityThreshold.toFixed(2)}. Lower the similarity threshold or run the Gemini embeddings scan.
                </p>
              ) : (
                <>
                  {analysis.clusters.map((cluster, idx) => (
                    <div key={cluster.id} className="py-5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-xs text-[#1D4ED8] tabular-nums">
                          Cluster {idx + 1} · {cluster.memberIds.length} modules · Avg cosine {cluster.avgSimilarity.toFixed(2)}
                        </p>
                        <span className="font-mono text-xs font-semibold text-[#047857] tabular-nums">
                          Saves {formatHours(cluster.hoursSaved)}h
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-[#101828]">{cluster.label}</h3>
                      <p className="mt-1 text-xs text-[#475467]">
                        Deep study anchor (Set cover owner):{' '}
                        <span className="font-semibold text-[#101828]">
                          {cluster.ownerSubject} — {cluster.ownerTitle}
                        </span>
                      </p>
                      <ul className="mt-2.5 space-y-1 text-xs text-[#475467]">
                        {cluster.memberIds.map((id) => {
                          const m = nodeMap.get(id);
                          if (!m) return null;
                          return (
                            <li key={id} className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                              <span>
                                {m.courseCode} · {m.title}
                              </span>
                              <span className={actionTextClass(m.action)}>
                                {m.action} ({formatHours(m.adjustedHours)}h)
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}

                  <div className="py-5">
                    <h3 className="text-xs font-semibold text-[#101828]">
                      Directed conflict edges ({analysis.edges.length})
                    </h3>
                    <ul className="mt-3 divide-y divide-[#F2F4F7] text-xs">
                      {analysis.edges.map((edge) => {
                        const from = nodeMap.get(edge.fromId);
                        const to = nodeMap.get(edge.toId);
                        return (
                          <li key={edge.id} className="py-2.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <span className="font-medium text-[#101828]">
                                {from?.courseCode} {from?.title} → {to?.courseCode} {to?.title}
                              </span>
                              <span className="font-mono text-[#667085] tabular-nums">
                                {edge.similarity.toFixed(2)} · {edge.relationship} · {edge.source}
                                {edge.brokenForCycle ? ' · broken (cycle)' : ''}
                              </span>
                            </div>
                            <p className="mt-1 leading-relaxed text-[#475467]">{edge.rationale}</p>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Tab 4: Composite Scoring Formula Breakdown */}
          {activeTab === 'scoring' && (
            <div className="space-y-4 p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="font-mono text-xs text-[#344054]">
                  score = priority × (1 + 0.18 × deps) × difficultyWeight × edfBoost − overlapPenalty
                </p>
                <div className="flex items-center gap-2 text-xs">
                  <label htmlFor="score-sort-select" className="text-[#667085]">
                    Sort by
                  </label>
                  <select
                    id="score-sort-select"
                    value={scoreSort}
                    onChange={(e) => setScoreSort(e.target.value as ScoreSort)}
                    className="min-h-[34px] rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs text-[#101828]"
                  >
                    <option value="topo">Topological order</option>
                    <option value="score">Composite score</option>
                    <option value="pagerank">PageRank hub index</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#EAECF0] font-medium text-[#667085]">
                      <th className="py-2.5 pr-3">Module</th>
                      <th className="px-2 py-2.5 text-right">Priority</th>
                      <th className="px-2 py-2.5 text-right">Deps</th>
                      <th className="px-2 py-2.5 text-right">Diff ×</th>
                      <th className="px-2 py-2.5 text-right">EDF ×</th>
                      <th className="px-2 py-2.5 text-right">Penalty</th>
                      <th className="px-2 py-2.5 text-right">PageRank</th>
                      <th className="px-2 py-2.5 text-right">Slack</th>
                      <th className="py-2.5 pl-2 text-right">Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAECF0] font-mono">
                    {sortedScoringNodes.map((n) => (
                      <tr key={n.moduleId}>
                        <td className="py-2.5 pr-3 font-sans">
                          <span className="font-medium text-[#101828]">{n.title}</span>{' '}
                          <span className="text-[#667085]">· {n.courseCode}</span>
                        </td>
                        <td className="px-2 py-2.5 text-right text-[#344054]">{n.priority}</td>
                        <td className="px-2 py-2.5 text-right text-[#344054]">{n.dependencyCount}</td>
                        <td className="px-2 py-2.5 text-right text-[#344054]">{n.difficultyWeight.toFixed(2)}</td>
                        <td className="px-2 py-2.5 text-right text-[#344054]">{n.deadlineBoost.toFixed(2)}</td>
                        <td className={`px-2 py-2.5 text-right ${n.overlapPenalty > 0 ? 'text-[#B45309]' : 'text-[#98A2B3]'}`}>
                          {n.overlapPenalty > 0 ? `−${n.overlapPenalty}` : '0'}
                        </td>
                        <td className={`px-2 py-2.5 text-right ${n.isHub ? 'font-semibold text-[#1D4ED8]' : 'text-[#475467]'}`}>
                          {n.pageRank}
                        </td>
                        <td className="px-2 py-2.5 text-right text-[#475467]">{formatHours(n.slack)}h</td>
                        <td className="py-2.5 pl-2 text-right font-semibold text-[#101828]">{n.compositeScore}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
