import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  CODE_TRACE_PRESETS,
  OFFLINE_MICRO_LESSONS,
  SAMPLE_DOUBTS,
  SAMPLE_LECTURE_NOTES,
  SPACED_QUEUE_STORAGE_KEY,
  TEST_CASE_PRESETS,
  applySpacedRating,
  buildInitialSpacedQueue,
  cheatSheetToMarkdown,
  compactCheatSheetOffline,
  downloadTextFile,
  evaluateHypothesisOffline,
  type CheatSheetResult,
  type CodeTraceResult,
  type MicroLessonResult,
  type SpacedConceptCard,
  type TestCaseChallenge,
} from '../../data/rapidToolsData';
import type { CourseSprint, PrepTab } from '../../types';
import { ApiClientError, runStudentToolWithGemini } from '../../utils/api';
import { formatShortDate, getDaysUntil, toLocalDateString } from '../../utils/scheduler';

/* ================================================================== */
/* 1. TestCase-First Solver                                           */
/* ================================================================== */

export function TestCaseFirstView({ sprint }: { sprint: CourseSprint }) {
  const [topicInput, setTopicInput] = useState(TEST_CASE_PRESETS[0].topic);
  const [challenge, setChallenge] = useState<TestCaseChallenge>(TEST_CASE_PRESETS[0]);
  const [source, setSource] = useState<'sample' | 'gemini'>('sample');
  const [shownHints, setShownHints] = useState<Record<number, boolean>>({});
  const [hypothesis, setHypothesis] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [feedback, setFeedback] = useState<ReturnType<typeof evaluateHypothesisOffline> | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPreset = (preset: TestCaseChallenge) => {
    setTopicInput(preset.topic);
    setChallenge(preset);
    setSource('sample');
    setShownHints({});
    setHypothesis('');
    setRevealed(false);
    setFeedback(null);
    setErrorMsg(null);
  };

  const handleGenerate = async () => {
    const clean = topicInput.trim();
    if (!clean) {
      setErrorMsg('Enter an algorithm, formula, or OS/math rule to generate 3 edge cases.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<TestCaseChallenge>('testcase-first', {
        courseTitle: sprint.courseTitle,
        topic: clean,
      });
      if (res.data?.cases?.length >= 1) {
        setChallenge(res.data);
        setSource('gemini');
        setShownHints({});
        setHypothesis('');
        setRevealed(false);
        setFeedback(null);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to generate custom test cases right now. Pick one of the sample sets below.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCheckRule = () => {
    if (hypothesis.trim().length < 8) {
      setErrorMsg('Write a one-line hypothesis first so you test your instinct before seeing the rule.');
      return;
    }
    setErrorMsg(null);
    setFeedback(evaluateHypothesisOffline(challenge, hypothesis));
    setRevealed(true);
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              TestCase-First Solver
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Inspect a normal input, boundary input, and tricky edge case first—deduce the exact rule before unlocking the explanation.
            </p>
          </div>
          <span className="font-mono text-xs text-[#667085]">
            {source === 'gemini' ? 'Live Gemini set' : 'Sample preset'}
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="tcf-topic" className="sr-only">
            Topic to inspect
          </label>
          <input
            id="tcf-topic"
            type="text"
            value={topicInput}
            onChange={(e) => setTopicInput(e.target.value)}
            placeholder="e.g., Sliding window longest substring, AVL rotation triggers, TCP slow start"
            className="min-h-[42px] flex-1 rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm text-[#101828] placeholder:text-[#667085]"
          />
          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Generate 3 cases
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="font-medium text-[#667085]">Presets:</span>
          {TEST_CASE_PRESETS.map((preset) => (
            <button
              key={preset.topic}
              type="button"
              onClick={() => loadPreset(preset)}
              className={`cursor-pointer underline-offset-4 hover:underline ${
                challenge.topic === preset.topic && source === 'sample'
                  ? 'font-semibold text-[#1D4ED8] underline'
                  : 'text-[#344054]'
              }`}
            >
              {preset.topic}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Step 1: The 3 concrete cases */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
          Step 1 · Inspect the 3 cases
        </p>
        <h3 className="mt-1 text-base font-semibold text-[#101828]">{challenge.topic}</h3>
        <p className="mt-1 text-sm text-[#475467]">{challenge.promptQuestion}</p>

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {challenge.cases.map((item, idx) => {
            const toneClass =
              item.kind === 'Normal'
                ? 'text-[#047857]'
                : item.kind === 'Boundary'
                  ? 'text-[#B45309]'
                  : 'text-[#B91C1C]';
            return (
              <div
                key={`${item.kind}-${idx}`}
                className="flex flex-col justify-between rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`font-semibold ${toneClass}`}>{item.kind}</span>
                    <span className="font-mono text-[#667085] tabular-nums">Case {idx + 1}</span>
                  </div>
                  <p className="text-sm font-medium text-[#101828]">{item.label}</p>
                  <div className="rounded-md border border-[#E4E7EC] bg-white p-2.5 font-mono text-xs text-[#101828]">
                    <p className="text-[11px] text-[#667085]">Input</p>
                    <p className="mt-0.5 break-words">{item.input}</p>
                    <p className="mt-2 text-[11px] text-[#667085]">Expected output</p>
                    <p className="mt-0.5 font-semibold text-[#1D4ED8] break-words">
                      {item.expectedOutput}
                    </p>
                  </div>
                </div>

                <div className="mt-3 pt-2.5 border-t border-[#E4E7EC]">
                  {shownHints[idx] ? (
                    <p className="text-xs leading-relaxed text-[#475467]">{item.observationHint}</p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShownHints((prev) => ({ ...prev, [idx]: true }))}
                      className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      Show observation hint
                    </button>
                  )}
                  {revealed && (
                    <p className="mt-2 text-xs leading-relaxed text-[#991B1B]">
                      <span className="font-semibold">Trap: </span>
                      {item.whyNaiveFails}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step 2: Student hypothesis */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
          Step 2 · Deduce the rule in your own words
        </p>
        <label htmlFor="tcf-hypothesis" className="sr-only">
          Your deduced rule
        </label>
        <textarea
          id="tcf-hypothesis"
          rows={3}
          value={hypothesis}
          onChange={(e) => setHypothesis(e.target.value)}
          placeholder="Write the exact condition, update step, or restriction that satisfies all 3 cases…"
          className="mt-3 w-full rounded-lg border border-[#D0D5DD] bg-white p-3 text-sm text-[#101828] placeholder:text-[#667085]"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCheckRule}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF]"
          >
            <CheckCircle2 className="h-4 w-4" />
            Check my rule &amp; unlock explanation
          </button>
          {!revealed && (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              <Eye className="h-4 w-4" />
              Peek at full rule
            </button>
          )}
        </div>
      </div>

      {/* Step 3: Revealed rule */}
      {revealed && (
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
          {feedback && (
            <div className="border-b border-[#E4E7EC] pb-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p
                  className={`text-sm font-semibold ${
                    feedback.verdict === 'Spot on'
                      ? 'text-[#047857]'
                      : feedback.verdict === 'Partially right'
                        ? 'text-[#B45309]'
                        : 'text-[#B91C1C]'
                  }`}
                >
                  Hypothesis verdict: {feedback.verdict}
                </p>
                <span className="font-mono text-xs text-[#667085] tabular-nums">
                  {feedback.matched} / {feedback.total} rule signals matched
                </span>
              </div>
              <p className="mt-1 text-sm text-[#475467]">{feedback.note}</p>
            </div>
          )}

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Exact rule
            </p>
            <p className="mt-1.5 text-[15px] font-medium leading-relaxed text-[#101828]">
              {challenge.deducedRule}
            </p>
          </div>

          <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-4 py-3">
            <p className="text-xs font-semibold text-[#344054]">Core invariant</p>
            <p className="mt-0.5 font-mono text-xs text-[#1D4ED8]">{challenge.invariant}</p>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Why it works across all three cases
            </p>
            <p className="mt-1 text-sm leading-relaxed text-[#344054]">
              {challenge.fullExplanation}
            </p>
          </div>

          <div className="border-t border-[#E4E7EC] pt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Key exam checkpoints
            </p>
            <ul className="mt-2 space-y-1.5 text-sm text-[#344054]">
              {challenge.keyCheckpoints.map((cp) => (
                <li key={cp} className="flex items-start gap-2">
                  <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-[#047857]" />
                  <span>{cp}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

/* ================================================================== */
/* 2. Concept-vs-Code Trace Visualizer                                */
/* ================================================================== */

export function CodeTraceVisualizerView() {
  const [trace, setTrace] = useState<CodeTraceResult>(CODE_TRACE_PRESETS[0]);
  const [codeInput, setCodeInput] = useState(CODE_TRACE_PRESETS[0].codeLines.join('\n'));
  const [sampleInput, setSampleInput] = useState(CODE_TRACE_PRESETS[0].sampleInput);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const steps = trace.steps;
  const activeStep = steps[Math.min(stepIdx, Math.max(0, steps.length - 1))];

  useEffect(() => {
    if (!playing) return;
    if (stepIdx >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIdx((prev) => Math.min(prev + 1, steps.length - 1));
    }, 1250);
    return () => window.clearTimeout(timer);
  }, [playing, stepIdx, steps.length]);

  const selectPreset = (preset: CodeTraceResult) => {
    setTrace(preset);
    setCodeInput(preset.codeLines.join('\n'));
    setSampleInput(preset.sampleInput);
    setStepIdx(0);
    setPlaying(false);
    setErrorMsg(null);
  };

  const handleTraceCustom = async () => {
    if (!codeInput.trim()) {
      setErrorMsg('Paste a short algorithm, loop, or recursive function first.');
      return;
    }
    setLoading(true);
    setPlaying(false);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<CodeTraceResult>('code-trace', {
        code: codeInput.trim(),
        sampleInput: sampleInput.trim() || 'small representative input',
      });
      if (res.data?.steps?.length > 0 && res.data?.codeLines?.length > 0) {
        setTrace(res.data);
        setStepIdx(0);
        setShowEditor(false);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to run live code trace right now. Use one of the interactive walkthrough presets.',
      );
    } finally {
      setLoading(false);
    }
  };

  const outputHistory = useMemo(
    () => steps.slice(0, stepIdx + 1).map((s) => ({ step: s.step, text: s.output })),
    [steps, stepIdx],
  );

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Concept-vs-Code Trace Visualizer
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Step through loops and recursion line by line to watch variable changes, call-stack depth, and running invariants on a tiny input.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowEditor((prev) => !prev)}
            className="min-h-[38px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            {showEditor ? 'Hide custom code input' : 'Trace custom code'}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="font-medium text-[#667085]">Built-in traces:</span>
          {CODE_TRACE_PRESETS.map((preset) => (
            <button
              key={preset.title}
              type="button"
              onClick={() => selectPreset(preset)}
              className={`cursor-pointer underline-offset-4 hover:underline ${
                trace.title === preset.title
                  ? 'font-semibold text-[#1D4ED8] underline'
                  : 'text-[#344054]'
              }`}
            >
              {preset.title}
            </button>
          ))}
        </div>

        {showEditor && (
          <div className="mt-4 space-y-3 border-t border-[#E4E7EC] pt-4">
            <div>
              <label htmlFor="trace-code" className="mb-1 block text-xs font-medium text-[#344054]">
                Algorithm or function (keep under ~25 lines)
              </label>
              <textarea
                id="trace-code"
                rows={6}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                className="w-full rounded-lg border border-[#D0D5DD] bg-[#F9FAFB] p-3 font-mono text-xs text-[#101828]"
              />
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <input
                type="text"
                value={sampleInput}
                onChange={(e) => setSampleInput(e.target.value)}
                placeholder="Small sample input, e.g., arr = [3, 1, 4, 2]"
                aria-label="Sample input"
                className="min-h-[40px] flex-1 rounded-lg border border-[#D0D5DD] bg-white px-3 font-mono text-xs text-[#101828]"
              />
              <button
                type="button"
                onClick={handleTraceCustom}
                disabled={loading}
                className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                Trace with Gemini
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Interactive stepper & dual pane */}
      {activeStep && (
        <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-5">
          <div className="flex flex-col gap-3 border-b border-[#E4E7EC] pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#101828]">{trace.title}</h3>
              <p className="mt-0.5 font-mono text-xs text-[#475467]">
                Input: {trace.sampleInput} · {trace.complexity}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx((i) => Math.max(0, i - 1));
                }}
                disabled={stepIdx === 0}
                aria-label="Previous step"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB] disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (stepIdx >= steps.length - 1) setStepIdx(0);
                  setPlaying((p) => !p);
                }}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-xs font-medium text-white hover:bg-[#1E40AF]"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? 'Pause' : stepIdx >= steps.length - 1 ? 'Replay' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx((i) => Math.min(steps.length - 1, i + 1));
                }}
                disabled={stepIdx >= steps.length - 1}
                aria-label="Next step"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB] disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx(0);
                }}
                aria-label="Reset trace"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="trace-scrubber" className="shrink-0 font-mono text-xs font-medium text-[#344054] tabular-nums">
              Step {stepIdx + 1} / {steps.length}
            </label>
            <input
              id="trace-scrubber"
              type="range"
              min={0}
              max={Math.max(0, steps.length - 1)}
              value={stepIdx}
              onChange={(e) => {
                setPlaying(false);
                setStepIdx(Number(e.target.value));
              }}
              className="w-full accent-[#1D4ED8]"
            />
            <span className="shrink-0 font-mono text-xs text-[#667085] tabular-nums">
              Line {activeStep.line}
            </span>
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
            {/* Code frame */}
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-lg border border-[#E4E7EC] bg-[#0F172A] py-2 font-mono text-xs">
                {trace.codeLines.map((line, i) => {
                  const lineNo = i + 1;
                  const isCurrent = lineNo === activeStep.line;
                  return (
                    <div
                      key={`${lineNo}-${line}`}
                      className={`flex gap-3 px-3.5 py-1.5 whitespace-pre ${
                        isCurrent ? 'bg-[#1D4ED8]/35 text-white font-semibold' : 'text-[#CBD5E1]'
                      }`}
                    >
                      <span className={`w-5 shrink-0 text-right tabular-nums ${isCurrent ? 'text-[#93C5FD]' : 'text-[#64748B]'}`}>
                        {lineNo}
                      </span>
                      <span>{line}</span>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
                  What happens on step {activeStep.step}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-[#101828]">
                  {activeStep.explanation}
                </p>
                <p className="mt-2 text-xs text-[#475467]">{activeStep.highlightNote}</p>
              </div>
            </div>

            {/* Live variable table & stack */}
            <div className="space-y-4">
              <div className="overflow-hidden rounded-lg border border-[#E4E7EC]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E4E7EC] bg-[#F9FAFB] text-[#667085]">
                    <tr>
                      <th className="px-3.5 py-2 font-semibold">Variable</th>
                      <th className="px-3.5 py-2 font-semibold">Current value</th>
                      <th className="px-3.5 py-2 text-right font-semibold">Delta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E7EC] font-mono">
                    {activeStep.variables.map((v) => (
                      <tr key={v.name} className={v.changed ? 'bg-[#EFF6FF]' : 'bg-white'}>
                        <td className="px-3.5 py-2 font-medium text-[#101828]">{v.name}</td>
                        <td className={`px-3.5 py-2 tabular-nums ${v.changed ? 'font-semibold text-[#1D4ED8]' : 'text-[#344054]'}`}>
                          {v.value}
                        </td>
                        <td className="px-3.5 py-2 text-right text-[11px] text-[#667085] tabular-nums">
                          {v.changed ? (v.previousValue ? `${v.previousValue} → ${v.value}` : 'set') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-[#E4E7EC] bg-white p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                    Call stack ({activeStep.callStack.length})
                  </p>
                  <ul className="mt-2 space-y-1 font-mono text-xs text-[#344054]">
                    {[...activeStep.callStack].reverse().map((frame, i) => (
                      <li
                        key={`${frame}-${i}`}
                        className={`rounded px-2 py-1 ${i === 0 ? 'bg-[#EFF6FF] font-semibold text-[#1D4ED8]' : 'bg-[#F9FAFB]'}`}
                      >
                        {frame}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-[#E4E7EC] bg-white p-3.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                    Trace log
                  </p>
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto font-mono text-[11px] text-[#475467]">
                    {outputHistory.map((item) => (
                      <li key={item.step}>
                        <span className="text-[#98A2B3] tabular-nums">#{item.step} </span>
                        {item.text}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-[#E4E7EC] pt-3.5 text-xs text-[#475467]">
            <span>
              <strong className="font-semibold text-[#101828]">Takeaway:</strong> {trace.keyTakeaway}
            </span>
            <span className="font-mono font-medium text-[#047857]">{trace.finalOutput}</span>
          </div>
        </div>
      )}
    </section>
  );
}

/* ================================================================== */
/* 3. Doubt-to-Micro-Lesson Builder                                   */
/* ================================================================== */

export function DoubtMicroLessonView({ sprint }: { sprint: CourseSprint }) {
  const [doubt, setDoubt] = useState(SAMPLE_DOUBTS[0]);
  const [lesson, setLesson] = useState<MicroLessonResult>(OFFLINE_MICRO_LESSONS[SAMPLE_DOUBTS[0]]);
  const [source, setSource] = useState<'sample' | 'gemini'>('sample');
  const [picked, setPicked] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSample = (text: string) => {
    setDoubt(text);
    const preset = OFFLINE_MICRO_LESSONS[text] ?? OFFLINE_MICRO_LESSONS[SAMPLE_DOUBTS[0]];
    setLesson(preset);
    setSource('sample');
    setPicked(null);
    setErrorMsg(null);
  };

  const handleBuild = async () => {
    const clean = doubt.trim();
    if (!clean) {
      setErrorMsg('Type the exact line, step, or concept that tripped you up.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<MicroLessonResult>('micro-lesson', {
        courseTitle: sprint.courseTitle,
        doubt: clean,
      });
      if (res.data?.intuition && res.data?.checkQuestion) {
        setLesson(res.data);
        setSource('gemini');
        setPicked(null);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to generate a live micro-lesson right now. Explore one of the 3-minute presets below.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Doubt-to-Micro-Lesson Builder
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Stuck on one specific line or derivation step? Get a tight 3-minute fix: intuition, tiny worked example, and one check question.
            </p>
          </div>
          <span className="font-mono text-xs text-[#667085] tabular-nums">
            ~{lesson.estimatedMinutes} min · {source === 'gemini' ? 'Live Gemini' : 'Sample'}
          </span>
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <label htmlFor="doubt-input" className="sr-only">
            Single stuck point
          </label>
          <input
            id="doubt-input"
            type="text"
            value={doubt}
            onChange={(e) => setDoubt(e.target.value)}
            placeholder="Paste one confusing step, line of code, or “why does…” question"
            className="min-h-[42px] flex-1 rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-sm text-[#101828] placeholder:text-[#667085]"
          />
          <button
            type="button"
            onClick={handleBuild}
            disabled={loading}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Build 3-min lesson
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="font-medium text-[#667085]">Common doubts:</span>
          {SAMPLE_DOUBTS.map((item, idx) => (
            <button
              key={item}
              type="button"
              onClick={() => loadSample(item)}
              className={`cursor-pointer text-left underline-offset-4 hover:underline ${
                lesson.stuckPoint === item && source === 'sample'
                  ? 'font-semibold text-[#1D4ED8] underline'
                  : 'text-[#344054]'
              }`}
            >
              {idx + 1}. {item.length > 44 ? `${item.slice(0, 44)}…` : item}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <div className="divide-y divide-[#E4E7EC] rounded-xl border border-[#E4E7EC] bg-white">
        {/* Beat 1: Intuition */}
        <div className="p-6">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
              1 · Intuition
            </p>
            <span className="font-mono text-xs text-[#667085]">~60 sec</span>
          </div>
          <h3 className="mt-1.5 text-base font-semibold text-[#101828]">{lesson.intuitionTitle}</h3>
          <p className="mt-2 text-sm leading-relaxed text-[#344054]">{lesson.intuition}</p>
          <p className="mt-3 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] px-4 py-3 text-sm text-[#344054]">
            <strong className="font-semibold text-[#101828]">Everyday analogy: </strong>
            {lesson.analogy}
          </p>
        </div>

        {/* Beat 2: Worked example */}
        <div className="p-6">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
              2 · Quick worked example
            </p>
            <span className="font-mono text-xs text-[#667085]">~75 sec</span>
          </div>
          <h4 className="mt-1.5 text-sm font-semibold text-[#101828]">{lesson.quickExampleTitle}</h4>
          <ol className="mt-3 space-y-2 text-sm text-[#344054]">
            {lesson.quickExampleSteps.map((step, i) => (
              <li key={step} className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-xs font-semibold text-[#667085] tabular-nums">
                  0{i + 1}
                </span>
                <span className="leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* Beat 3: Single check question */}
        <div className="p-6">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
              3 · One-question lock-in
            </p>
            <span className="font-mono text-xs text-[#667085]">~45 sec</span>
          </div>
          <p className="mt-2 text-sm font-medium text-[#101828]">{lesson.checkQuestion.prompt}</p>
          <div className="mt-3 space-y-2">
            {lesson.checkQuestion.options.map((opt, idx) => {
              const isSelected = picked === idx;
              const isRight = idx === lesson.checkQuestion.correctIndex;
              let style = 'border-[#E4E7EC] bg-white text-[#344054] hover:bg-[#F9FAFB]';
              if (picked !== null) {
                if (isRight) style = 'border-[#059669] bg-[#ECFDF5] text-[#065F46] font-medium';
                else if (isSelected) style = 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]';
              }
              return (
                <button
                  key={`${idx}-${opt}`}
                  type="button"
                  onClick={() => setPicked(idx)}
                  className={`flex min-h-[42px] w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3.5 py-2 text-left text-sm transition-colors ${style}`}
                >
                  <span>
                    <span className="mr-2 font-mono text-xs opacity-70">
                      {String.fromCharCode(65 + idx)}.
                    </span>
                    {opt}
                  </span>
                  {picked !== null && isRight && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#059669]" />}
                  {picked !== null && isSelected && !isRight && <XCircle className="h-4 w-4 shrink-0 text-[#DC2626]" />}
                </button>
              );
            })}
          </div>
          {picked !== null && (
            <p className="mt-3 text-sm leading-relaxed text-[#344054]">
              <strong className={picked === lesson.checkQuestion.correctIndex ? 'text-[#047857]' : 'text-[#B91C1C]'}>
                {picked === lesson.checkQuestion.correctIndex ? 'Locked in: ' : 'Not quite: '}
              </strong>
              {lesson.checkQuestion.explanation}
            </p>
          )}
          <p className="mt-4 border-t border-[#E4E7EC] pt-3 text-xs text-[#475467]">
            <strong className="font-semibold text-[#101828]">One-line takeaway: </strong>
            {lesson.oneLineTakeaway}
          </p>
        </div>
      </div>
    </section>
  );
}

/* ================================================================== */
/* 4. Spaced-Revision Queue (concept-level SM-2 queue)                */
/* ================================================================== */

interface SpacedRevisionQueueViewProps {
  sprints: CourseSprint[];
  activeSprint: CourseSprint;
  onOpenMistakeModule: (sprintId: string, moduleId: string) => void;
  onSwitchPrepTab: (tab: PrepTab) => void;
}

export function SpacedRevisionQueueView({
  sprints,
  activeSprint,
  onOpenMistakeModule,
  onSwitchPrepTab,
}: SpacedRevisionQueueViewProps) {
  const [cards, setCards] = useState<SpacedConceptCard[]>(() => {
    try {
      const raw = window.localStorage.getItem(SPACED_QUEUE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SpacedConceptCard[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore corrupted storage
    }
    return buildInitialSpacedQueue(sprints);
  });

  const [filter, setFilter] = useState<'due' | 'upcoming' | 'all'>('due');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [newConcept, setNewConcept] = useState('');
  const [newCue, setNewCue] = useState('');

  useEffect(() => {
    try {
      window.localStorage.setItem(SPACED_QUEUE_STORAGE_KEY, JSON.stringify(cards));
    } catch {
      // ignore quota error
    }
  }, [cards]);

  const today = toLocalDateString();
  const dueCards = useMemo(
    () =>
      cards
        .filter((c) => c.nextReviewDate <= today)
        .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate)),
    [cards, today],
  );
  const upcomingCards = useMemo(
    () =>
      cards
        .filter((c) => c.nextReviewDate > today)
        .sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate)),
    [cards, today],
  );
  const visibleCards = filter === 'due' ? dueCards : filter === 'upcoming' ? upcomingCards : cards;
  const sharpCount = cards.filter((c) => c.lastRating === 'sharp').length;
  const avgInterval =
    cards.length > 0
      ? Math.round((cards.reduce((s, c) => s + c.intervalDays, 0) / cards.length) * 10) / 10
      : 0;

  const handleRate = (id: string, rating: 'forgot' | 'shaky' | 'sharp') => {
    setCards((prev) => prev.map((c) => (c.id === id ? applySpacedRating(c, rating, today) : c)));
    setRevealedIds((prev) => ({ ...prev, [id]: false }));
  };

  const handleAddCard = () => {
    const clean = newConcept.trim();
    if (!clean) return;
    const card: SpacedConceptCard = {
      id: `custom-${Date.now()}`,
      concept: clean,
      courseLabel: activeSprint.courseCode,
      recallCue:
        newCue.trim() ||
        `Explain ${clean} without notes, write its main condition/formula, and recall one edge case.`,
      intervalDays: 1,
      streak: 0,
      lastRating: 'new',
      nextReviewDate: today,
    };
    setCards((prev) => [card, ...prev]);
    setNewConcept('');
    setNewCue('');
    setFilter('due');
  };

  const handleSyncWeakModules = () => {
    const fresh = buildInitialSpacedQueue(sprints);
    setCards((prev) => {
      const existing = new Set(prev.map((c) => c.id));
      const added = fresh.filter((f) => !existing.has(f.id));
      return added.length > 0 ? [...added, ...prev] : prev;
    });
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
              Spaced-Revision Queue
            </h2>
            <p className="mt-1 text-sm text-[#475467]">
              Resurface shaky or almost-forgotten concepts at expanding intervals (1d → 3d → 6d → 13d) so you never re-cram from zero.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSyncWeakModules}
              className="min-h-[36px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              Sync shaky modules
            </button>
            <button
              type="button"
              onClick={() => onSwitchPrepTab('mistakes')}
              className="min-h-[36px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
            >
              Quiz mistake log
            </button>
          </div>
        </div>

        {/* Flat 4-metric hairline strip */}
        <div className="mt-5 grid grid-cols-2 divide-y divide-[#E4E7EC] rounded-lg border border-[#E4E7EC] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Due today</p>
            <p className={`mt-0.5 font-mono text-xl font-semibold tabular-nums ${dueCards.length > 0 ? 'text-[#B45309]' : 'text-[#047857]'}`}>
              {dueCards.length}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Upcoming</p>
            <p className="mt-0.5 font-mono text-xl font-semibold text-[#101828] tabular-nums">
              {upcomingCards.length}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Marked sharp</p>
            <p className="mt-0.5 font-mono text-xl font-semibold text-[#047857] tabular-nums">
              {sharpCount} / {cards.length}
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-xs text-[#667085]">Avg interval</p>
            <p className="mt-0.5 font-mono text-xl font-semibold text-[#101828] tabular-nums">
              {avgInterval}d
            </p>
          </div>
        </div>

        {/* Add concept inline */}
        <div className="mt-4 grid gap-2.5 sm:grid-cols-[1fr_1.2fr_auto]">
          <input
            type="text"
            value={newConcept}
            onChange={(e) => setNewConcept(e.target.value)}
            placeholder="Concept to resurface (e.g., Master Theorem Case 2)"
            aria-label="Concept name"
            className="min-h-[40px] rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828]"
          />
          <input
            type="text"
            value={newCue}
            onChange={(e) => setNewCue(e.target.value)}
            placeholder="Optional self-test cue"
            aria-label="Recall cue"
            className="min-h-[40px] rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828]"
          />
          <button
            type="button"
            onClick={handleAddCard}
            className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF]"
          >
            <Plus className="h-4 w-4" />
            Queue concept
          </button>
        </div>
      </div>

      {/* Filter bar + cards */}
      <div className="rounded-xl border border-[#E4E7EC] bg-white">
        <div className="flex items-center gap-6 border-b border-[#E4E7EC] px-6 text-sm">
          {([
            ['due', `Due now (${dueCards.length})`],
            ['upcoming', `Upcoming (${upcomingCards.length})`],
            ['all', `All concepts (${cards.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`cursor-pointer border-b-2 py-3 font-medium transition-colors ${
                filter === key
                  ? 'border-[#1D4ED8] text-[#1D4ED8]'
                  : 'border-transparent text-[#667085] hover:text-[#101828]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {visibleCards.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-[#101828]">
              {filter === 'due' ? 'All caught up for today.' : 'No cards in this bucket yet.'}
            </p>
            <p className="mt-1 text-xs text-[#667085]">
              {filter === 'due'
                ? 'Switch to Upcoming to inspect next comeback dates or queue another shaky topic above.'
                : 'Rate a due concept to move it forward onto an expanding interval.'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E4E7EC]">
            {visibleCards.map((card) => {
              const diff = getDaysUntil(card.nextReviewDate, today);
              const dueLabel =
                diff < 0
                  ? `Overdue ${Math.abs(diff)}d`
                  : diff === 0
                    ? 'Due today'
                    : diff === 1
                      ? 'Tomorrow'
                      : `${formatShortDate(card.nextReviewDate)} (${diff}d)`;
              const isOpen = !!revealedIds[card.id];
              return (
                <li key={card.id} className="p-5 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#101828]">{card.concept}</p>
                      <p className="mt-0.5 text-xs text-[#667085] tabular-nums">
                        {card.courseLabel} · Interval {card.intervalDays}d · Streak {card.streak} ·{' '}
                        <span className={diff <= 0 ? 'font-medium text-[#B45309]' : 'text-[#475467]'}>
                          {dueLabel}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {card.sprintId && card.moduleId && (
                        <button
                          type="button"
                          onClick={() => onOpenMistakeModule(card.sprintId!, card.moduleId!)}
                          className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                        >
                          Open study notes
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setCards((prev) => prev.filter((c) => c.id !== card.id))}
                        aria-label={`Remove ${card.concept}`}
                        className="cursor-pointer rounded p-1.5 text-[#667085] hover:bg-[#F9FAFB] hover:text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {!isOpen ? (
                    <button
                      type="button"
                      onClick={() => setRevealedIds((prev) => ({ ...prev, [card.id]: true }))}
                      className="mt-3 min-h-[36px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3.5 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
                    >
                      Test recall now
                    </button>
                  ) : (
                    <div className="mt-3 rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-4">
                      <p className="text-xs font-semibold text-[#667085]">Active recall check</p>
                      <p className="mt-1 text-sm text-[#101828]">{card.recallCue}</p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRate(card.id, 'forgot')}
                          className="min-h-[36px] cursor-pointer rounded-lg border border-[#FECACA] bg-white px-3 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                        >
                          Forgot · back in 1d
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRate(card.id, 'shaky')}
                          className="min-h-[36px] cursor-pointer rounded-lg border border-[#FDE68A] bg-white px-3 text-xs font-medium text-[#B45309] hover:bg-[#FFFBEB]"
                        >
                          Shaky · back in {Math.max(2, Math.round(card.intervalDays * 1.25))}d
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRate(card.id, 'sharp')}
                          className="min-h-[36px] cursor-pointer rounded-lg border border-[#A7F3D0] bg-white px-3 text-xs font-medium text-[#047857] hover:bg-[#ECFDF5]"
                        >
                          Sharp · back in{' '}
                          {card.streak === 0
                            ? 3
                            : card.streak === 1
                              ? 6
                              : Math.min(30, Math.round(card.intervalDays * 2.1))}
                          d
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ================================================================== */
/* 5. Lecture-to-CheatSheet Compactor                                 */
/* ================================================================== */

export function CheatSheetCompactorView({ sprint }: { sprint: CourseSprint }) {
  const [title, setTitle] = useState('Virtual Memory & Paging');
  const [notes, setNotes] = useState(SAMPLE_LECTURE_NOTES);
  const [sheet, setSheet] = useState<CheatSheetResult | null>(() =>
    compactCheatSheetOffline('Virtual Memory & Paging', SAMPLE_LECTURE_NOTES),
  );
  const [source, setSource] = useState<'offline' | 'gemini'>('offline');
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCompactLive = async () => {
    if (!notes.trim()) {
      setErrorMsg('Paste lecture notes or textbook excerpts first.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<CheatSheetResult>('cheatsheet-compact', {
        title: title.trim() || sprint.courseTitle,
        notes: notes.trim(),
      });
      setSheet(res.data);
      setSource('gemini');
      setChecked({});
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to reach Gemini right now. Click Compact offline instead.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCompactOffline = () => {
    if (!notes.trim()) {
      setErrorMsg('Paste lecture notes or textbook excerpts first.');
      return;
    }
    setErrorMsg(null);
    setSheet(compactCheatSheetOffline(title, notes));
    setSource('offline');
    setChecked({});
  };

  const handleCopy = async () => {
    if (!sheet) return;
    try {
      await navigator.clipboard.writeText(cheatSheetToMarkdown(sheet));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const checkedCount = sheet
    ? sheet.fiveMinChecklist.filter((_, i) => checked[i]).length
    : 0;

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#101828]">
            Lecture-to-CheatSheet Compactor
          </h2>
          <p className="mt-1 text-sm text-[#475467]">
            Condense lengthy lecture notes into a one-page reference sheet with definitions, exact formulas, exam traps, and a 5-minute scan checklist.
          </p>
        </div>

        <div>
          <label htmlFor="cs-title" className="mb-1 block text-xs font-medium text-[#344054]">
            Sheet heading
          </label>
          <input
            id="cs-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 text-sm text-[#101828]"
          />
        </div>

        <div>
          <label htmlFor="cs-notes" className="mb-1 block text-xs font-medium text-[#344054]">
            Raw lecture notes or textbook text
          </label>
          <textarea
            id="cs-notes"
            rows={6}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Paste lecture notes, lab handout bullets, or chapter highlights…"
            className="w-full rounded-lg border border-[#D0D5DD] bg-white p-3 text-sm leading-relaxed text-[#101828]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCompactLive}
            disabled={loading}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Compact with Gemini
          </button>
          <button
            type="button"
            onClick={handleCompactOffline}
            className="min-h-[40px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 text-sm font-medium text-[#344054] hover:bg-[#F9FAFB]"
          >
            Compact offline instantly
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {sheet && (
        <article className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E7EC] pb-4">
            <div>
              <h3 className="text-lg font-bold tracking-tight text-[#101828]">{sheet.title}</h3>
              <p className="mt-0.5 text-xs text-[#667085]">
                {sheet.subtitle} · {source === 'gemini' ? 'Live Gemini' : 'Instant offline'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Markdown'}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    `${sheet.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-cheatsheet.md`,
                    cheatSheetToMarkdown(sheet),
                  )
                }
                className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 text-xs font-medium text-[#344054] hover:bg-[#F9FAFB]"
              >
                <Download className="h-3.5 w-3.5" />
                Download .md
              </button>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                Core definitions
              </h4>
              <dl className="mt-3 divide-y divide-[#E4E7EC] border-t border-[#E4E7EC]">
                {sheet.definitions.map((def) => (
                  <div key={def.term} className="py-2.5">
                    <dt className="text-sm font-semibold text-[#101828]">{def.term}</dt>
                    <dd className="mt-0.5 text-xs leading-relaxed text-[#475467]">{def.meaning}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                Key formulas &amp; syntax
              </h4>
              <div className="mt-3 space-y-2.5">
                {sheet.formulasAndSyntax.map((f) => (
                  <div key={`${f.label}-${f.expression}`} className="rounded-lg border border-[#E4E7EC] bg-[#F9FAFB] p-3">
                    <p className="text-xs font-semibold text-[#344054]">{f.label}</p>
                    <p className="mt-1 font-mono text-xs font-medium text-[#1D4ED8] break-words">
                      {f.expression}
                    </p>
                    <p className="mt-1 text-[11px] text-[#667085]">{f.note}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-6 border-t border-[#E4E7EC] pt-5 md:grid-cols-2">
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#B91C1C]">
                Common pitfalls
              </h4>
              <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#344054]">
                {sheet.pitfalls.map((p) => (
                  <li key={p} className="flex items-start gap-2">
                    <span className="mt-1 font-mono text-[#B91C1C]">×</span>
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                  5-minute pre-exam scan checklist
                </h4>
                <span className="font-mono text-xs text-[#667085] tabular-nums">
                  {checkedCount} / {sheet.fiveMinChecklist.length}
                </span>
              </div>
              <ul className="mt-2.5 space-y-2">
                {sheet.fiveMinChecklist.map((item, i) => (
                  <li key={item}>
                    <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-[#344054]">
                      <input
                        type="checkbox"
                        checked={!!checked[i]}
                        onChange={() => setChecked((prev) => ({ ...prev, [i]: !prev[i] }))}
                        className="mt-0.5 h-3.5 w-3.5 accent-[#1D4ED8]"
                      />
                      <span className={checked[i] ? 'text-[#98A2B3] line-through' : ''}>{item}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </article>
      )}
    </section>
  );
}
