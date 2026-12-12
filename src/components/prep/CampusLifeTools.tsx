import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  buildOfflineGroupSync,
  matchPeersComplementary,
  OFFLINE_HACK_SCOPER,
  OFFLINE_LAB_INTEGRATOR,
  OFFLINE_LAB_REPORT,
  OFFLINE_PITCH_COACH,
  OFFLINE_SKILL_BRIDGE,
  OFFLINE_STRESS_RESET,
  SAMPLE_HACK_IDEA,
  SAMPLE_LAB_MANUAL,
  SAMPLE_PEER_MEMBERS,
  SAMPLE_PITCH_DRAFT,
  SAMPLE_STRESS_DUMP,
  type GroupSyncResult,
  type HackScoperResult,
  type LabIntegratorResult,
  type LabReportResult,
  type PeerMember,
  type PitchCoachResult,
  type SkillBridgeResult,
  type StressResetResult,
} from '../../data/suiteDemoData';
import type { CourseSprint, Difficulty } from '../../types';
import { ApiClientError, runStudentToolWithGemini } from '../../utils/api';
import { formatHours, toLocalDateString } from '../../utils/scheduler';

/* ------------------------------------------------------------------ */
/* 1. Lab / Assignment Integrator                                     */
/* ------------------------------------------------------------------ */

interface LabIntegratorViewProps {
  sprint: CourseSprint;
  onAddLabModules: (
    items: Array<{ title: string; unit: string; estimatedHours: number; difficulty: Difficulty; summary: string }>,
  ) => void;
}

export function LabIntegratorView({ sprint, onAddLabModules }: LabIntegratorViewProps) {
  const [labText, setLabText] = useState(SAMPLE_LAB_MANUAL);
  const [result, setResult] = useState<LabIntegratorResult>(OFFLINE_LAB_INTEGRATOR);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [added, setAdded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleMap = async () => {
    if (!labText.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<LabIntegratorResult>('lab-integrator', {
        courseTitle: sprint.courseTitle,
        modules: sprint.modules.map((m) => m.title),
        labText: labText.trim(),
      });
      setResult(res.data);
      setCheckedSteps({});
      setAdded(false);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Live lab mapping failed. Retry or use the offline demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleInsertAll = () => {
    onAddLabModules(
      result.experiments.map((exp) => ({
        title: exp.title,
        unit: 'Lab',
        estimatedHours: Math.max(0.5, Math.min(4, Math.round(exp.estimatedHours * 2) / 2 || 1.5)),
        difficulty: (['Easy', 'Medium', 'Hard'].includes(exp.difficulty) ? exp.difficulty : 'Medium') as Difficulty,
        summary: `${exp.objective} Theory link: ${exp.dependsOnTheory.join(', ')}.`,
      })),
    );
    setAdded(true);
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          Lab &amp; assignment integrator
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Paste your practical manual or assignment list to tie each lab directly to its theory chapters in {sprint.courseCode}, generate pre-lab checklists, and add them into your sprint schedule.
        </p>

        <textarea
          rows={4}
          value={labText}
          onChange={(e) => setLabText(e.target.value)}
          className="mt-4 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828]"
        />

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading || !labText.trim()}
            onClick={handleMap}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Map to theory
          </button>
          <button
            type="button"
            onClick={() => {
              setLabText(SAMPLE_LAB_MANUAL);
              setResult(OFFLINE_LAB_INTEGRATOR);
              setAdded(false);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load offline demo
          </button>
        </div>
        {errorMsg && <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#344054]">{result.summary}</p>
          <button
            type="button"
            disabled={added || result.experiments.length === 0}
            onClick={handleInsertAll}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#047857] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#065F46] disabled:opacity-60 whitespace-nowrap"
          >
            {added ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {added ? 'Added to sprint schedule' : `Add ${result.experiments.length} labs to sprint`}
          </button>
        </div>

        <div className="divide-y divide-[#EAECF0] border-t border-[#EAECF0]">
          {result.experiments.map((exp, idx) => (
            <div key={idx} className="py-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#101828]">{exp.title}</h3>
                <span className="font-mono text-xs text-[#667085] tabular-nums">
                  {formatHours(exp.estimatedHours)} hrs · {exp.difficulty}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#1D4ED8]">
                Depends on: {exp.dependsOnTheory.join(' · ')}
              </p>
              <p className="mt-1.5 text-[13.5px] text-[#344054]">{exp.objective}</p>
              <ul className="mt-3 space-y-1.5">
                {exp.preLabChecklist.map((item, ci) => {
                  const key = `${idx}-${ci}`;
                  const done = Boolean(checkedSteps[key]);
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        onClick={() => setCheckedSteps((prev) => ({ ...prev, [key]: !prev[key] }))}
                        className="flex cursor-pointer items-start gap-2 text-left text-xs text-[#344054]"
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            done ? 'border-[#047857] bg-[#047857] text-white' : 'border-[#98A2B3] bg-white'
                          }`}
                        >
                          {done && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                        </span>
                        <span className={done ? 'line-through text-[#667085]' : ''}>{item}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. LabReport Helper (integrity-first)                              */
/* ------------------------------------------------------------------ */

interface TrialRow {
  id: string;
  label: string;
  expected: string;
  measured: string;
}

const INITIAL_TRIALS: TrialRow[] = [
  { id: 't1', label: 'Trial 1 (2 V)', expected: '10.0', measured: '9.8' },
  { id: 't2', label: 'Trial 2 (4 V)', expected: '20.0', measured: '19.7' },
  { id: 't3', label: 'Trial 3 (6 V)', expected: '30.0', measured: '30.4' },
  { id: 't4', label: 'Trial 4 (8 V)', expected: '40.0', measured: '49.2' },
  { id: 't5', label: 'Trial 5 (10 V)', expected: '50.0', measured: '49.6' },
];

export function LabReportView() {
  const [title, setTitle] = useState('Verification of Ohm’s Law (200 Ω Resistor, Current in mA)');
  const [aim, setAim] = useState('Measure circuit current across 2 V–10 V supply steps and compare against V / R.');
  const [rows, setRows] = useState<TrialRow[]>(INITIAL_TRIALS);
  const [result, setResult] = useState<LabReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const stats = useMemo(() => {
    const parsed = rows
      .map((r) => {
        const exp = Number(r.expected);
        const meas = Number(r.measured);
        if (!Number.isFinite(exp) || !Number.isFinite(meas) || r.expected.trim() === '' || r.measured.trim() === '') {
          return { id: r.id, valid: false as const };
        }
        const diff = meas - exp;
        const relErr = exp !== 0 ? (Math.abs(diff) / Math.abs(exp)) * 100 : 0;
        return { id: r.id, valid: true as const, exp, meas, diff, relErr };
      });
    const valid = parsed.filter((p) => p.valid);
    if (valid.length === 0) {
      return { count: 0, meanMeasured: 0, meanRelErr: 0, sdDiff: 0, outlierIds: new Set<string>() };
    }
    const meanMeasured = valid.reduce((s, p) => s + p.meas, 0) / valid.length;
    const meanRelErr = valid.reduce((s, p) => s + p.relErr, 0) / valid.length;
    const meanDiff = valid.reduce((s, p) => s + p.diff, 0) / valid.length;
    const variance =
      valid.length > 1
        ? valid.reduce((s, p) => s + (p.diff - meanDiff) ** 2, 0) / (valid.length - 1)
        : 0;
    const sdDiff = Math.sqrt(variance);
    const outlierIds = new Set<string>();
    for (const p of valid) {
      if ((sdDiff > 0 && Math.abs(p.diff - meanDiff) > 1.5 * sdDiff) || p.relErr > 18) {
        outlierIds.add(p.id);
      }
    }
    return { count: valid.length, meanMeasured, meanRelErr, sdDiff, outlierIds };
  }, [rows]);

  const handleAnalyze = async () => {
    if (stats.count < 2) {
      setErrorMsg('Enter at least 2 real numeric trials before analyzing.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    const readings = rows.map((r) => ({
      trial: r.label,
      expected: Number(r.expected),
      measured: Number(r.measured),
      flaggedOutlier: stats.outlierIds.has(r.id),
    }));
    const statsSummary = `n=${stats.count}, meanMeasured=${stats.meanMeasured.toFixed(2)}, meanRelError=${stats.meanRelErr.toFixed(1)}%, residualSD=${stats.sdDiff.toFixed(2)}, flaggedOutliers=${stats.outlierIds.size}`;
    try {
      const res = await runStudentToolWithGemini<LabReportResult>('lab-report', {
        title: title.trim(),
        aim: aim.trim(),
        readings,
        statsSummary,
      });
      setResult(res.data);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to analyze readings right now. Try the offline demo report.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyConclusion = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.conclusionDraft);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore iframe clipboard block
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
            LabReport companion — honest observation checker
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
            Enter the readings from your lab bench to flag statistical outliers locally, list systematic and random error sources, and draft an honest scientific conclusion.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF3] px-4 py-3 text-xs text-[#065F46]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <span className="font-semibold">Academic integrity guardrail:</span> Never fabricates lab data. This tool analyzes only the numbers you enter and flags anomalies for re-measurement instead of altering readings.
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Experiment title"
            className="min-h-[40px] rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
          />
          <input
            type="text"
            value={aim}
            onChange={(e) => setAim(e.target.value)}
            placeholder="Brief aim / setup note"
            className="min-h-[40px] rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
          />
        </div>

        <div className="overflow-x-auto rounded-lg border border-[#EAECF0]">
          <table className="w-full min-w-[500px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#EAECF0] bg-[#F8FAFC] text-xs font-medium text-[#475467]">
                <th className="px-3 py-2.5">Trial</th>
                <th className="px-3 py-2.5">Expected</th>
                <th className="px-3 py-2.5">Measured</th>
                <th className="px-3 py-2.5">Check</th>
                <th className="w-12 px-2 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {rows.map((r) => {
                const isOutlier = stats.outlierIds.has(r.id);
                const exp = Number(r.expected);
                const meas = Number(r.measured);
                const rel = Number.isFinite(exp) && Number.isFinite(meas) && exp !== 0
                  ? `${((Math.abs(meas - exp) / Math.abs(exp)) * 100).toFixed(1)}% err`
                  : '—';
                return (
                  <tr key={r.id} className={isOutlier ? 'bg-[#FEF2F2]/60' : ''}>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={r.label}
                        onChange={(e) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, label: e.target.value } : x)))}
                        className="w-full rounded border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs text-[#101828]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="any"
                        value={r.expected}
                        onChange={(e) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, expected: e.target.value } : x)))}
                        className="w-24 rounded border border-[#D0D5DD] bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-[#101828]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="any"
                        value={r.measured}
                        onChange={(e) => setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, measured: e.target.value } : x)))}
                        className="w-24 rounded border border-[#D0D5DD] bg-white px-2.5 py-1 font-mono text-xs tabular-nums text-[#101828]"
                      />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">
                      {isOutlier ? (
                        <span className="font-semibold text-[#B91C1C]">Outlier · {rel}</span>
                      ) : (
                        <span className="text-[#475467]">{rel}</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button
                        type="button"
                        aria-label={`Remove ${r.label}`}
                        onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                        className="cursor-pointer rounded p-1 text-[#98A2B3] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              setRows((prev) => [
                ...prev,
                { id: `t-${Date.now()}`, label: `Trial ${prev.length + 1}`, expected: '', measured: '' },
              ])
            }
            className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
          >
            <Plus className="h-3.5 w-3.5" />
            Add trial row
          </button>
          <p className="font-mono text-xs text-[#475467] tabular-nums">
            Mean: {stats.meanMeasured.toFixed(2)} · Avg error: {stats.meanRelErr.toFixed(1)}% · Residual SD: {stats.sdDiff.toFixed(2)} · Outliers: {stats.outlierIds.size}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={handleAnalyze}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Analyze my real readings
          </button>
          <button
            type="button"
            onClick={() => {
              setResult(OFFLINE_LAB_REPORT);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load offline demo
          </button>
        </div>

        {errorMsg && <p role="alert" className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
      </section>

      {result && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
          <p className="text-xs font-medium text-[#047857]">{result.integrityNote}</p>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Hypothesis</h3>
            <p className="mt-1 text-sm text-[#101828]">{result.hypothesis}</p>
          </div>
          {result.anomalyNotes.length > 0 && (
            <div className="rounded-lg bg-[#FFFAEB] p-4 text-[13px] text-[#92400E]">
              <p className="font-semibold">Anomaly notes</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {result.anomalyNotes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3 className="text-sm font-semibold text-[#101828]">Sources of error</h3>
            <div className="mt-2 overflow-x-auto rounded-lg border border-[#EAECF0]">
              <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EAECF0] bg-[#F8FAFC] text-[#475467]">
                    <th className="px-3.5 py-2.5">Source</th>
                    <th className="px-3.5 py-2.5">Type</th>
                    <th className="px-3.5 py-2.5">How to reduce</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECF0]">
                  {result.errorSources.map((es, i) => (
                    <tr key={i}>
                      <td className="px-3.5 py-2.5 font-medium text-[#101828]">{es.source}</td>
                      <td className="px-3.5 py-2.5 text-[#475467]">{es.type}</td>
                      <td className="px-3.5 py-2.5 text-[#344054]">{es.mitigation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="rounded-lg bg-[#F8FAFC] p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#101828]">Conclusion draft</h3>
              <button
                type="button"
                onClick={handleCopyConclusion}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy draft'}
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#344054]">{result.conclusionDraft}</p>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Still add from your bench</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[13px] text-[#475467]">
              {result.missingChecks.map((m, i) => (
                <li key={i}>{m}</li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. DayScholar Time-Pocket Optimizer                                */
/* ------------------------------------------------------------------ */

interface TimePocketViewProps {
  sprint: CourseSprint;
  onLogMinutes: (moduleId: string, minutes: number) => void;
  onOpenModule: (moduleId: string, cramMode?: boolean) => void;
  onOpenRealityCheck: (moduleId: string) => void;
}

const CONTEXTS = ['Between classes', 'Bus / Metro', 'Waiting for lab', 'Before bed'] as const;

export function TimePocketView({
  sprint,
  onLogMinutes,
  onOpenModule,
  onOpenRealityCheck,
}: TimePocketViewProps) {
  const [pocket, setPocket] = useState<15 | 30 | 45>(15);
  const [context, setContext] = useState<(typeof CONTEXTS)[number]>('Between classes');
  const [secondsLeft, setSecondsLeft] = useState(15 * 60);
  const [running, setRunning] = useState(false);
  const [wonMsg, setWonMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [running]);

  const tasks = useMemo(() => {
    const open = [...sprint.modules]
      .sort((a, b) => Number(a.completed) - Number(b.completed) || b.priority - a.priority);
    const m1 = open[0];
    const m2 = open[1] ?? open[0];
    const m3 = open[2] ?? open[0];
    if (!m1) return [];

    if (pocket === 15) {
      return [
        {
          mod: m1,
          title: `Scan 60-second cram sheet + formulas for ${m1.title}`,
          why: `Fits comfortably ${context.toLowerCase()} with zero desk setup.`,
          actionLabel: 'Open cram sheet',
          onGo: () => onOpenModule(m1.id, true),
        },
        {
          mod: m2,
          title: `Run Claim & Prove on ${m2.title}`,
          why: '3 quick unseen questions expose blind spots in ~10 minutes.',
          actionLabel: 'Reality check',
          onGo: () => onOpenRealityCheck(m2.id),
        },
        {
          mod: m3,
          title: `Recall key terms aloud: ${m3.keyTerms.slice(0, 3).join(', ') || m3.title}`,
          why: 'Low-friction active retrieval with zero notebook needed.',
          actionLabel: 'Open guide',
          onGo: () => onOpenModule(m3.id, false),
        },
      ];
    }
    if (pocket === 30) {
      return [
        {
          mod: m1,
          title: `Read core intuition + finish 5-Q recall quiz on ${m1.title}`,
          why: 'Closes one full study-and-test loop inside half an hour.',
          actionLabel: 'Start in Studio',
          onGo: () => onOpenModule(m1.id, false),
        },
        {
          mod: m2,
          title: `Complete Prove + Teach-a-Junior on ${m2.title}`,
          why: 'Checks edge-case understanding before moving on.',
          actionLabel: 'Open Reality check',
          onGo: () => onOpenRealityCheck(m2.id),
        },
        {
          mod: m3,
          title: `Write down formulas for ${m3.title} from memory`,
          why: 'Locks high-weightage exam lines with quick verification.',
          actionLabel: 'Check formulas',
          onGo: () => onOpenModule(m3.id, true),
        },
      ];
    }
    return [
      {
        mod: m1,
        title: `Deep block: study ${m1.title} + solve 2 worked traces + quiz`,
        why: 'Uses a full free period to make real headway on your top priority.',
        actionLabel: 'Open Study Studio',
        onGo: () => onOpenModule(m1.id, false),
      },
      {
        mod: m2,
        title: `Reality check & retest schedule for ${m2.title}`,
        why: 'Prevents fake confidence before the schedule locks.',
        actionLabel: 'Claim & prove',
        onGo: () => onOpenRealityCheck(m2.id),
      },
      {
        mod: m3,
        title: `Wrap last 10 min with 60s cram review of ${m3.title}`,
        why: 'Interleaving a second topic strengthens retention.',
        actionLabel: 'Open cram sheet',
        onGo: () => onOpenModule(m3.id, true),
      },
    ];
  }, [sprint.modules, pocket, context, onOpenModule, onOpenRealityCheck]);

  const clock = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;

  return (
    <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          DayScholar time-pocket optimizer
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Pick the gap you have right now. Get 3 zero-guilt bite-sized actions pulled straight from {sprint.courseCode}—no need to wait for a mythical 3-hour study block.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="inline-flex rounded-lg bg-[#F2F4F7] p-1">
          {([15, 30, 45] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setPocket(m);
                setRunning(false);
                setSecondsLeft(m * 60);
                setWonMsg(null);
              }}
              className={`min-h-[36px] cursor-pointer rounded-md px-3.5 py-1 font-mono text-xs font-medium ${
                pocket === m ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467]'
              }`}
            >
              {m} min
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CONTEXTS.map((ctx) => (
            <button
              key={ctx}
              type="button"
              onClick={() => setContext(ctx)}
              className={`min-h-[34px] cursor-pointer rounded-lg border px-3 py-1 text-xs font-medium ${
                context === ctx
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'border-[#D0D5DD] bg-white text-[#475467]'
              }`}
            >
              {ctx}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-[#F8FAFC] p-4">
        <p className="font-mono text-2xl font-medium text-[#101828] tabular-nums">{clock}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#101828] px-3.5 py-1.5 text-xs font-medium text-white"
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Pause' : 'Start pocket'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRunning(false);
              setSecondsLeft(pocket * 60);
            }}
            aria-label="Reset timer"
            className="inline-flex h-[38px] w-[38px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white text-[#475467]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {tasks[0] && (
            <button
              type="button"
              onClick={() => {
                onLogMinutes(tasks[0].mod.id, pocket);
                setRunning(false);
                setWonMsg(`Logged +${pocket} min to "${tasks[0].mod.title}".`);
              }}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#065F46]"
            >
              <Check className="h-3.5 w-3.5" />
              Mark pocket won (+{pocket} min)
            </button>
          )}
        </div>
      </div>

      {wonMsg && <p className="text-xs font-medium text-[#047857]">{wonMsg}</p>}

      <ul className="divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
        {tasks.map((t, i) => (
          <li key={i} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#667085]">Option {i + 1} · {t.mod.unit}</p>
              <p className="mt-0.5 text-sm font-semibold text-[#101828]">{t.title}</p>
              <p className="mt-0.5 text-xs text-[#475467]">{t.why}</p>
            </div>
            <button
              type="button"
              onClick={t.onGo}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#1D4ED8] hover:border-[#1D4ED8] whitespace-nowrap"
            >
              {t.actionLabel}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 4. GroupSync Study + PeerTeach Match                               */
/* ------------------------------------------------------------------ */

export function GroupPeerView({ sprint }: { sprint: CourseSprint }) {
  const [mode, setMode] = useState<'sync' | 'peer'>('sync');

  // GroupSync state
  const [membersInput, setMembersInput] = useState('Aarav, Diya, Karthik');
  const [targetDate, setTargetDate] = useState(sprint.examDate || toLocalDateString());
  const [topicsText, setTopicsText] = useState(
    sprint.modules.filter((m) => !m.completed).slice(0, 6).map((m) => m.title).join('\n'),
  );
  const [syncResult, setSyncResult] = useState<GroupSyncResult>(() =>
    buildOfflineGroupSync(['Aarav', 'Diya', 'Karthik'], sprint.modules.slice(0, 6).map((m) => m.title).join('\n')),
  );
  const [syncChecks, setSyncChecks] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // PeerTeach state
  const [peers, setPeers] = useState<PeerMember[]>(SAMPLE_PEER_MEMBERS);
  const [newName, setNewName] = useState('');
  const [s1, setS1] = useState('');
  const [s2, setS2] = useState('');
  const [k1, setK1] = useState('');
  const [k2, setK2] = useState('');
  const [copiedPairIdx, setCopiedPairIdx] = useState<number | null>(null);

  const peerMatches = useMemo(() => matchPeersComplementary(peers), [peers]);

  const handleLiveSplit = async () => {
    const members = membersInput.split(',').map((s) => s.trim()).filter(Boolean);
    if (members.length < 2 || !topicsText.trim()) {
      setErrorMsg('Enter at least 2 group member names and a list of topics.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<GroupSyncResult>('group-sync', {
        members,
        targetDate,
        topicsText: topicsText.trim(),
      });
      setSyncResult(res.data);
      setSyncChecks({});
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to split with Gemini. Use the instant fair split instead.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAddPeer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setPeers((prev) => [
      ...prev,
      { id: `p-${Date.now()}`, name: newName.trim(), strong: [s1.trim(), s2.trim()], stuck: [k1.trim(), k2.trim()] },
    ]);
    setNewName('');
    setS1('');
    setS2('');
    setK1('');
    setK2('');
  };

  const copyBuddyCard = async (idx: number) => {
    const p = peerMatches.pairs[idx];
    if (!p) return;
    const text = `Study Buddy Match: ${p.a} ↔ ${p.b}\n- ${p.a} teaches: ${p.aTeachesB.join(', ') || 'strongest topic'}\n- ${p.b} teaches: ${p.bTeachesA.join(', ') || 'strongest topic'}\n10-min agenda:\n${p.agenda.map((a) => `• ${a}`).join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPairIdx(idx);
      window.setTimeout(() => setCopiedPairIdx(null), 2000);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              GroupSync Study &amp; PeerTeach Match
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Divide syllabus topics fairly with teach-back quizzes, or pair classmates who are strong where their partner is stuck.
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-[#F2F4F7] p-1">
            <button
              type="button"
              onClick={() => setMode('sync')}
              className={`min-h-[36px] cursor-pointer rounded-md px-3.5 py-1 text-xs font-medium ${
                mode === 'sync' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467]'
              }`}
            >
              GroupSync splitter
            </button>
            <button
              type="button"
              onClick={() => setMode('peer')}
              className={`min-h-[36px] cursor-pointer rounded-md px-3.5 py-1 text-xs font-medium ${
                mode === 'peer' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467]'
              }`}
            >
              PeerTeach match
            </button>
          </div>
        </div>

        {mode === 'sync' ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <div>
                <label htmlFor="gs-members" className="block text-xs font-medium text-[#475467]">
                  Group members (comma-separated)
                </label>
                <input
                  id="gs-members"
                  type="text"
                  value={membersInput}
                  onChange={(e) => setMembersInput(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
                />
              </div>
              <div>
                <label htmlFor="gs-date" className="block text-xs font-medium text-[#475467]">
                  Check-in date
                </label>
                <input
                  id="gs-date"
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 font-mono text-sm text-[#101828]"
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="gs-topics" className="text-xs font-medium text-[#475467]">
                  Topics to distribute (one per line)
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setTopicsText(sprint.modules.filter((m) => !m.completed).map((m) => m.title).join('\n'))
                  }
                  className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                >
                  Pull open topics from {sprint.courseCode}
                </button>
              </div>
              <textarea
                id="gs-topics"
                rows={4}
                value={topicsText}
                onChange={(e) => setTopicsText(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
              />
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={loading}
                onClick={handleLiveSplit}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Split with Gemini
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setSyncResult(buildOfflineGroupSync(membersInput.split(','), topicsText));
                  setSyncChecks({});
                }}
                className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054]"
              >
                Instant fair split
              </button>
            </div>
            {errorMsg && <p role="alert" className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-lg border border-[#EAECF0]">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EAECF0] bg-[#F8FAFC] text-[#475467]">
                    <th className="px-3.5 py-2.5">Student</th>
                    <th className="px-3.5 py-2.5">Strong topics (can teach)</th>
                    <th className="px-3.5 py-2.5">Stuck topics (needs help)</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECF0]">
                  {peers.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3.5 py-2.5 font-semibold text-[#101828]">{m.name}</td>
                      <td className="px-3.5 py-2.5 text-[#047857]">{m.strong.filter(Boolean).join(', ')}</td>
                      <td className="px-3.5 py-2.5 text-[#B45309]">{m.stuck.filter(Boolean).join(', ')}</td>
                      <td className="px-2 py-2.5 text-right">
                        <button
                          type="button"
                          aria-label={`Remove ${m.name}`}
                          onClick={() => setPeers((prev) => prev.filter((x) => x.id !== m.id))}
                          className="cursor-pointer text-[#98A2B3] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form onSubmit={handleAddPeer} className="grid gap-2 sm:grid-cols-6">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Name"
                className="min-h-[36px] rounded-lg border border-[#D0D5DD] px-2.5 text-xs"
              />
              <input
                type="text"
                value={s1}
                onChange={(e) => setS1(e.target.value)}
                placeholder="Strong 1"
                className="min-h-[36px] rounded-lg border border-[#D0D5DD] px-2.5 text-xs"
              />
              <input
                type="text"
                value={s2}
                onChange={(e) => setS2(e.target.value)}
                placeholder="Strong 2"
                className="min-h-[36px] rounded-lg border border-[#D0D5DD] px-2.5 text-xs"
              />
              <input
                type="text"
                value={k1}
                onChange={(e) => setK1(e.target.value)}
                placeholder="Stuck 1"
                className="min-h-[36px] rounded-lg border border-[#D0D5DD] px-2.5 text-xs"
              />
              <input
                type="text"
                value={k2}
                onChange={(e) => setK2(e.target.value)}
                placeholder="Stuck 2"
                className="min-h-[36px] rounded-lg border border-[#D0D5DD] px-2.5 text-xs"
              />
              <button
                type="submit"
                className="min-h-[36px] cursor-pointer rounded-lg bg-[#1D4ED8] px-3 text-xs font-medium text-white hover:bg-[#1E40AF]"
              >
                Add student
              </button>
            </form>
          </div>
        )}
      </section>

      {mode === 'sync' ? (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
          <p className="text-sm text-[#344054]">{syncResult.balanceNote}</p>
          <div className="grid gap-4 md:grid-cols-3">
            {syncResult.assignments.map((a, idx) => (
              <div key={idx} className="rounded-lg border border-[#E4E7EC] p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#101828]">{a.member}</h3>
                  <span className="font-mono text-xs text-[#667085] tabular-nums">{formatHours(a.estimatedHours)}h</span>
                </div>
                <p className="text-xs font-medium text-[#1D4ED8]">{a.topics.join(' · ') || 'Review lead'}</p>
                <ul className="space-y-1.5 border-t border-[#EAECF0] pt-2.5">
                  {a.checklist.map((item, ci) => {
                    const key = `${idx}-${ci}`;
                    const done = Boolean(syncChecks[key]);
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          onClick={() => setSyncChecks((prev) => ({ ...prev, [key]: !prev[key] }))}
                          className="flex cursor-pointer items-start gap-2 text-left text-xs text-[#344054]"
                        >
                          <span className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${done ? 'border-[#047857] bg-[#047857] text-white' : 'border-[#98A2B3]'}`}>
                            {done && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                          </span>
                          <span className={done ? 'line-through text-[#667085]' : ''}>{item}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          <div className="border-t border-[#EAECF0] pt-5">
            <h3 className="text-sm font-semibold text-[#101828]">Shared teach-back quiz</h3>
            <ul className="mt-2.5 divide-y divide-[#EAECF0]">
              {syncResult.sharedQuiz.map((q, i) => (
                <li key={i} className="py-3 text-sm">
                  <p className="font-medium text-[#101828]">{q.question}</p>
                  <p className="mt-0.5 text-xs text-[#667085]">
                    Led by {q.ownerMember} · Listen for: {q.expectedPoint}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : (
        <section className="grid gap-4 md:grid-cols-2">
          {peerMatches.pairs.map((p, idx) => (
            <article key={idx} className="rounded-xl border border-[#E4E7EC] bg-white p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-medium text-[#047857] tabular-nums">Complementary pair · fit {p.score}</p>
                  <h3 className="mt-0.5 text-base font-semibold text-[#101828]">
                    {p.a} ↔ {p.b}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => copyBuddyCard(idx)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#D0D5DD] px-2.5 py-1.5 text-xs font-medium text-[#344054] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
                >
                  {copiedPairIdx === idx ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPairIdx === idx ? 'Copied' : 'Copy card'}
                </button>
              </div>
              <p className="text-xs text-[#344054]">
                <span className="font-semibold">{p.a} teaches:</span> {p.aTeachesB.join(', ') || 'core review'} ·{' '}
                <span className="font-semibold">{p.b} teaches:</span> {p.bTeachesA.join(', ') || 'core review'}
              </p>
              <ol className="space-y-1.5 border-t border-[#EAECF0] pt-3 text-xs leading-relaxed text-[#475467]">
                {p.agenda.map((step, si) => (
                  <li key={si}>{step}</li>
                ))}
              </ol>
            </article>
          ))}
          {peerMatches.unpaired.length > 0 && (
            <p className="text-xs text-[#667085] md:col-span-2">
              Rotate into a trio: {peerMatches.unpaired.join(', ')}.
            </p>
          )}
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. SyllabusGap Radar & Skill-to-Project Bridge                     */
/* ------------------------------------------------------------------ */

const ROLES = [
  'Backend Engineer Intern',
  'ML / Data Science Intern',
  'Systems / Embedded Engineer',
  'Full-Stack Developer',
];

export function SkillBridgeView({ sprint }: { sprint: CourseSprint }) {
  const [targetRole, setTargetRole] = useState(ROLES[0]);
  const [result, setResult] = useState<SkillBridgeResult>(OFFLINE_SKILL_BRIDGE);
  const [doneSteps, setDoneSteps] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAnalyze = async () => {
    if (!targetRole.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<SkillBridgeResult>('skill-bridge', {
        courseTitle: sprint.courseTitle,
        targetRole: targetRole.trim(),
        modules: sprint.modules.map((m) => m.title),
      });
      setResult(res.data);
      setDoneSteps({});
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to analyze skill bridge right now. Try the offline demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          SyllabusGap Radar &amp; skill-to-project bridge
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Connect {sprint.courseCode} chapters straight to real internship skills, flag missing practical prerequisites, and get 3 scoped weekend mini-projects with Fri/Sat/Sun milestones.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setTargetRole(r)}
              className={`min-h-[34px] cursor-pointer rounded-lg border px-3 py-1 text-xs font-medium ${
                targetRole === r ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]' : 'border-[#D0D5DD] text-[#344054]'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={targetRole}
            onChange={(e) => setTargetRole(e.target.value)}
            aria-label="Target internship or role"
            className="min-h-[42px] flex-1 rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828]"
          />
          <button
            type="button"
            disabled={loading}
            onClick={handleAnalyze}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Analyze skill gaps
          </button>
          <button
            type="button"
            onClick={() => {
              setResult(OFFLINE_SKILL_BRIDGE);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] whitespace-nowrap"
          >
            Sample demo
          </button>
        </div>
        {errorMsg && <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <p className="text-sm leading-relaxed text-[#344054]">{result.gapSummary}</p>
        <div className="overflow-x-auto rounded-lg border border-[#EAECF0]">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EAECF0] bg-[#F8FAFC] text-[#475467]">
                <th className="px-4 py-2.5">Syllabus topic</th>
                <th className="px-4 py-2.5">Real-world skill</th>
                <th className="px-4 py-2.5">Signal</th>
                <th className="px-4 py-2.5">Missing gap</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAECF0]">
              {result.syllabusMappings.map((m, i) => (
                <tr key={i}>
                  <td className="px-4 py-3 font-medium text-[#101828]">{m.topic}</td>
                  <td className="px-4 py-3 text-[#344054]">{m.realWorldSkill}</td>
                  <td className="px-4 py-3 font-medium text-[#1D4ED8] whitespace-nowrap">{m.statusHint}</td>
                  <td className="px-4 py-3 text-[#475467]">{m.missingPrereq}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {result.projects.map((proj, pIdx) => (
            <article key={pIdx} className="flex flex-col rounded-lg border border-[#E4E7EC] p-5 space-y-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#047857]">{proj.difficulty}</p>
                <h3 className="mt-0.5 text-sm font-semibold text-[#101828]">{proj.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#475467]">{proj.pitch}</p>
              </div>
              <p className="text-[11.5px] text-[#667085]">
                <span className="font-medium text-[#344054]">Skills:</span> {proj.skillsPracticed.join(' · ')}
              </p>
              <ul className="space-y-2 border-t border-[#EAECF0] pt-3">
                {proj.weekendMilestones.map((ms, mIdx) => {
                  const key = `${pIdx}-${mIdx}`;
                  const done = Boolean(doneSteps[key]);
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        onClick={() => setDoneSteps((prev) => ({ ...prev, [key]: !prev[key] }))}
                        className="flex cursor-pointer items-start gap-2 text-left text-xs text-[#344054]"
                      >
                        <span className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${done ? 'border-[#047857] bg-[#047857] text-white' : 'border-[#98A2B3]'}`}>
                          {done && <Check className="h-2.5 w-2.5 stroke-[2.5]" />}
                        </span>
                        <span className={done ? 'line-through text-[#667085]' : ''}>{ms}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 6. CampusHack & Project Scoper                                     */
/* ------------------------------------------------------------------ */

export function CampusHackView() {
  const [idea, setIdea] = useState(SAMPLE_HACK_IDEA);
  const [teamSize, setTeamSize] = useState<1 | 2 | 3 | 4>(3);
  const [hours, setHours] = useState<24 | 36 | 48 | 72>(48);
  const [result, setResult] = useState<HackScoperResult>(OFFLINE_HACK_SCOPER);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleScope = async () => {
    if (!idea.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<HackScoperResult>('hack-scoper', {
        idea: idea.trim(),
        teamSize,
        hours,
      });
      setResult(res.data);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to scope project right now. Try the offline demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
            CampusHack &amp; project scoper
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-[#475467]">
            Turn an ambitious mini-project or hackathon idea into a ruthless ship-vs-cut MVP list, role assignments, time-boxed milestones, and a stage demo script.
          </p>
        </div>

        <textarea
          rows={3}
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          className="w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2.5 text-sm leading-relaxed text-[#101828]"
        />

        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2 text-xs text-[#475467]">
            <span>Team</span>
            <div className="inline-flex rounded-lg bg-[#F2F4F7] p-0.5">
              {([1, 2, 3, 4] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTeamSize(n)}
                  className={`cursor-pointer rounded px-2.5 py-1 font-mono font-medium ${
                    teamSize === n ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#667085]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#475467]">
            <span>Window</span>
            <div className="inline-flex rounded-lg bg-[#F2F4F7] p-0.5">
              {([24, 36, 48, 72] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHours(h)}
                  className={`cursor-pointer rounded px-2.5 py-1 font-mono font-medium ${
                    hours === h ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#667085]'
                  }`}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loading || !idea.trim()}
            onClick={handleScope}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Cut scope &amp; build plan
          </button>
          <button
            type="button"
            onClick={() => {
              setIdea(SAMPLE_HACK_IDEA);
              setResult(OFFLINE_HACK_SCOPER);
              setErrorMsg(null);
            }}
            className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054]"
          >
            Load offline demo
          </button>
        </div>
        {errorMsg && <p role="alert" className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <div>
          <h3 className="text-lg font-bold text-[#101828]">{result.projectName}</h3>
          <p className="mt-1 text-sm text-[#344054]">{result.sharpenedPitch}</p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF3]/45 p-5">
            <h4 className="text-sm font-semibold text-[#065F46]">Ship in MVP</h4>
            <ul className="mt-3 divide-y divide-[#D1FAE5] text-xs">
              {result.mvpFeatures.map((f, i) => (
                <li key={i} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div>
                    <p className="font-medium text-[#101828]">{f.feature}</p>
                    <p className="text-[#065F46]">{f.ownerRole}</p>
                  </div>
                  <span className="font-mono font-medium text-[#065F46] shrink-0 tabular-nums">{f.hours}h</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/45 p-5">
            <h4 className="text-sm font-semibold text-[#991B1B]">Cut ruthlessly (after demo)</h4>
            <ul className="mt-3 divide-y divide-[#FEE2E2] text-xs">
              {result.cutToLater.map((c, i) => (
                <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                  <p className="font-medium text-[#101828] line-through decoration-[#991B1B]/50">{c.feature}</p>
                  <p className="mt-0.5 text-[#7F1D1D]">{c.whyCut}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {result.roleSplits.map((r, i) => (
            <div key={i} className="rounded-lg bg-[#F8FAFC] p-4">
              <h4 className="text-xs font-semibold text-[#101828]">{r.role}</h4>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#475467]">
                {r.primaryDeliverables.map((d, di) => (
                  <li key={di}>{d}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="grid gap-6 md:grid-cols-2 border-t border-[#EAECF0] pt-5">
          <div>
            <h4 className="text-sm font-semibold text-[#101828]">Milestones</h4>
            <ul className="mt-2.5 space-y-2 text-xs text-[#344054]">
              {result.milestones.map((m, i) => (
                <li key={i}>
                  <span className="font-mono font-semibold text-[#1D4ED8]">{m.window}:</span> {m.goal}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-sm font-semibold text-[#101828]">Live demo script</h4>
            <ol className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#344054]">
              {result.demoScript.map((beat, i) => (
                <li key={i}>{beat}</li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 7. Presentation & Pitch Rehearsal Coach                            */
/* ------------------------------------------------------------------ */

export function PitchCoachView() {
  const [targetMinutes, setTargetMinutes] = useState<3 | 5>(3);
  const [audience, setAudience] = useState('Hackathon judges & faculty panel');
  const [draft, setDraft] = useState(SAMPLE_PITCH_DRAFT);
  const [result, setResult] = useState<PitchCoachResult>(OFFLINE_PITCH_COACH);
  const [openQa, setOpenQa] = useState<Record<number, boolean>>({ 0: true });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const wordCount = draft.trim() ? draft.trim().split(/\s+/).length : 0;
  const budgetWords = targetMinutes * 130;
  const estMinutes = wordCount / 130;
  const overBudget = wordCount > budgetWords;

  const handleTighten = async () => {
    if (!draft.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<PitchCoachResult>('pitch-coach', {
        targetMinutes,
        audience: audience.trim(),
        draft: draft.trim(),
      });
      setResult(res.data);
      setOpenQa({ 0: true });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to tighten script right now. Try the offline demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCopyScript = async () => {
    const text = result.sections.map((s) => `[${s.label} · ${s.seconds}s]\n${s.script}`).join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard block
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Presentation &amp; pitch rehearsal coach
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-[#475467]">
              Fit your talk to a strict 3-minute or 5-minute clock (~130 words/min), strip buzzwords into plain English, and rehearse tough panel Q&amp;A.
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-[#F2F4F7] p-1">
            {([3, 5] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setTargetMinutes(m)}
                className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 font-mono text-xs font-medium ${
                  targetMinutes === m ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467]'
                }`}
              >
                {m} min (~{m * 130}w)
              </button>
            ))}
          </div>
        </div>

        <input
          type="text"
          value={audience}
          onChange={(e) => setAudience(e.target.value)}
          placeholder="Audience (e.g., Seminar professor, SIH jury)"
          className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828]"
        />
        <textarea
          rows={5}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <span className={overBudget ? 'font-semibold text-[#B91C1C]' : 'text-[#475467]'}>
            {wordCount} / ~{budgetWords} words · Est. {estMinutes.toFixed(1)} min at 130 wpm
            {overBudget ? ' (over clock — trim needed)' : ''}
          </span>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={loading || !draft.trim()}
              onClick={handleTighten}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Tighten script
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(SAMPLE_PITCH_DRAFT);
                setResult(OFFLINE_PITCH_COACH);
                setErrorMsg(null);
              }}
              className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054]"
            >
              Load offline demo
            </button>
          </div>
        </div>
        {errorMsg && <p role="alert" className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <p className="rounded-lg bg-[#EFF6FF] p-4 text-sm text-[#1E3A8A]">{result.verdict}</p>

        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#101828]">Tightened timed script</h3>
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy script'}
            </button>
          </div>
          <div className="mt-3 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
            {result.sections.map((s, i) => (
              <div key={i} className="p-4">
                <p className="text-xs font-semibold text-[#1D4ED8] tabular-nums">
                  {s.label} · {s.seconds} sec
                </p>
                <p className="mt-1 text-sm leading-relaxed text-[#101828]">{s.script}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-[#101828]">Fluff removed</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-[#475467]">
              {result.fluffCut.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#101828]">Jargon → plain English</h3>
            <div className="mt-2 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0] text-xs">
              {result.jargonFlags.map((j, i) => (
                <div key={i} className="px-3.5 py-2.5">
                  <span className="line-through text-[#667085]">{j.term}</span>
                  <span className="mx-1.5 text-[#98A2B3]">→</span>
                  <span className="font-medium text-[#101828]">{j.plainEnglish}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#101828]">Tough Q&amp;A prep</h3>
          <div className="mt-2.5 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
            {result.toughQa.map((qa, i) => {
              const open = Boolean(openQa[i]);
              return (
                <div key={i}>
                  <button
                    type="button"
                    onClick={() => setOpenQa((prev) => ({ ...prev, [i]: !prev[i] }))}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-[#101828] hover:bg-[#F9FAFB]"
                  >
                    <span>{qa.question}</span>
                    {open ? <ChevronUp className="h-4 w-4 shrink-0 text-[#667085]" /> : <ChevronDown className="h-4 w-4 shrink-0 text-[#667085]" />}
                  </button>
                  {open && <p className="px-4 pb-3.5 text-[13.5px] leading-relaxed text-[#344054]">{qa.strongAnswer}</p>}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 8. Deadline & Exam Stress De-Escalator                             */
/* ------------------------------------------------------------------ */

const ENERGIES = ['Drained', 'Low', 'Steady'] as const;

export function StressResetView() {
  const [dump, setDump] = useState(SAMPLE_STRESS_DUMP);
  const [energy, setEnergy] = useState<(typeof ENERGIES)[number]>('Low');
  const [result, setResult] = useState<StressResetResult>(OFFLINE_STRESS_RESET);
  const [doneQueue, setDoneQueue] = useState<Record<number, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState(OFFLINE_STRESS_RESET.singleNextAction.minutes * 60);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [running]);

  const handleReset = async () => {
    if (!dump.trim()) return;
    setLoading(true);
    setErrorMsg(null);
    setRunning(false);
    try {
      const res = await runStudentToolWithGemini<StressResetResult>('stress-reset', {
        dump: dump.trim(),
        energy,
      });
      setResult(res.data);
      setDoneQueue({});
      setSecondsLeft(Math.max(5, res.data.singleNextAction.minutes) * 60);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError ? err.message : 'Unable to reach Gemini right now. Use the instant calm demo.',
      );
    } finally {
      setLoading(false);
    }
  };

  const clock = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
            Deadline &amp; exam stress de-escalator
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-[#475467]">
            Dump everything piling up on your mind. Shrink the pile down to <span className="font-medium text-[#101828]">one calm small action right now</span> and a realistic, non-guilty 48-hour queue.
          </p>
        </div>

        <textarea
          rows={4}
          value={dump}
          onChange={(e) => setDump(e.target.value)}
          className="w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-[#475467]">
            <span>Energy right now</span>
            <div className="inline-flex rounded-lg bg-[#F2F4F7] p-0.5">
              {ENERGIES.map((en) => (
                <button
                  key={en}
                  type="button"
                  onClick={() => setEnergy(en)}
                  className={`cursor-pointer rounded px-3 py-1 font-medium ${
                    energy === en ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#667085]'
                  }`}
                >
                  {en}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={loading || !dump.trim()}
              onClick={handleReset}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Reset to one calm step
            </button>
            <button
              type="button"
              onClick={() => {
                setDump(SAMPLE_STRESS_DUMP);
                setResult(OFFLINE_STRESS_RESET);
                setDoneQueue({});
                setRunning(false);
                setSecondsLeft(OFFLINE_STRESS_RESET.singleNextAction.minutes * 60);
                setErrorMsg(null);
              }}
              className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054]"
            >
              Instant calm demo
            </button>
          </div>
        </div>
        {errorMsg && <p role="alert" className="text-xs font-medium text-[#B91C1C]">{errorMsg}</p>}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
        <p className="text-[15px] leading-relaxed text-[#344054]">{result.calmingLine}</p>

        <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF]/60 p-5 sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
            Just do this one thing · {result.singleNextAction.minutes} min
          </p>
          <h3 className="mt-1 text-lg font-bold text-[#101828]">{result.singleNextAction.title}</h3>
          <p className="mt-2 text-sm text-[#1E3A8A]">
            <span className="font-semibold">60-second first step:</span> {result.singleNextAction.firstPhysicalStep}
          </p>
          <p className="mt-1 text-xs text-[#475467]">{result.singleNextAction.whyFirst}</p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setRunning((r) => !r)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 font-mono text-xs font-medium text-white hover:bg-[#1E40AF] tabular-nums"
            >
              {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {running ? `Pause ${clock}` : `Start ${clock}`}
            </button>
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setSecondsLeft(Math.max(5, result.singleNextAction.minutes) * 60);
              }}
              className="cursor-pointer text-xs font-medium text-[#475467] hover:text-[#101828]"
            >
              Reset clock
            </button>
          </div>
        </div>

        <div>
          <h4 className="text-sm font-semibold text-[#101828]">Ordered 48-hour queue</h4>
          <ul className="mt-3 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
            {result.queue48h.map((item, i) => {
              const done = Boolean(doneQueue[i]);
              return (
                <li key={i} className="p-4">
                  <button
                    type="button"
                    onClick={() => setDoneQueue((prev) => ({ ...prev, [i]: !prev[i] }))}
                    className="flex w-full cursor-pointer items-start gap-3 text-left"
                  >
                    <span className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border ${done ? 'border-[#047857] bg-[#047857] text-white' : 'border-[#98A2B3]'}`}>
                      {done && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[#667085] tabular-nums">
                        <span className={/defer/i.test(item.bucket) ? 'font-medium text-[#667085]' : /today/i.test(item.bucket) ? 'font-medium text-[#1D4ED8]' : 'font-medium text-[#047857]'}>
                          {item.bucket}
                        </span>{' '}
                        · {item.window} · {item.minutes} min
                      </p>
                      <p className={`mt-0.5 text-sm font-medium ${done ? 'line-through text-[#667085]' : 'text-[#101828]'}`}>
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#475467]">{item.note}</p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="rounded-lg bg-[#F8FAFC] px-4 py-3 text-xs leading-relaxed text-[#475467]">
          <span className="font-semibold text-[#101828]">Permission to park:</span> {result.permissionToPause}
        </p>
      </section>
    </div>
  );
}
