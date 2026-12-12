import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RotateCcw,
  Users,
  XCircle,
} from 'lucide-react';
import {
  aggregateClassIllusionMap,
  decodeAnonymousShareCode,
  diffExplanations,
  encodeAnonymousShareCode,
  evaluateOfflineWhatIf,
  evaluateWhyReason,
  findBannedHits,
  getOfflineDisguisedSet,
  gradeOfflineNoJargon,
  IMPACT_CHOICE_LABELS,
  OFFLINE_DISGUISED_SETS,
  OFFLINE_NO_JARGON,
  OFFLINE_WHAT_IF,
  type DisguisedFormItem,
  type DisguisedQuestionSet,
  type ImpactChoice,
  type NoJargonChallenge,
  type NoJargonGrade,
  type WhatIfEvaluation,
  type WhatIfScenario,
  type WhyVerdict,
} from '../../data/antiIllusionData';
import type {
  AnonymousClassSubmission,
  CourseSprint,
  ExamForecastEntry,
  ExplanationSnapshot,
  QuizMissDetail,
} from '../../types';
import { ApiClientError, runStudentToolWithGemini } from '../../utils/api';
import { toLocalDateString } from '../../utils/scheduler';
import { ProgressBar } from '../ReadinessRing';

const LETTERS = ['A', 'B', 'C', 'D'];
const IMPACT_KEYS: ImpactChoice[] = ['slower', 'wrong', 'breaks_safety', 'unchanged'];

/* ================================================================== */
/* 1. Disguised question — Story · Diagram · Numerical                */
/* ================================================================== */

interface DisguisedQuestionViewProps {
  sprint: CourseSprint;
  onRecordMisses: (items: Array<{ moduleId: string; miss: QuizMissDetail }>) => void;
}

export function DisguisedQuestionView({ sprint, onRecordMisses }: DisguisedQuestionViewProps) {
  const defaultMod = sprint.modules[0];
  const [topicInput, setTopicInput] = useState(defaultMod?.title ?? 'AVL Trees & Balancing Rotations');
  const [activeSet, setActiveSet] = useState<DisguisedQuestionSet>(() =>
    getOfflineDisguisedSet(defaultMod?.title ?? 'AVL Trees'),
  );
  const [source, setSource] = useState<'gemini' | 'offline'>('offline');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [picks, setPicks] = useState<Record<number, number>>({});
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [verdicts, setVerdicts] = useState<Record<number, WhyVerdict>>({});
  const [verifyingIdx, setVerifyingIdx] = useState<number | null>(null);
  const [whyErrors, setWhyErrors] = useState<Record<number, string>>({});
  const [requireWhy, setRequireWhy] = useState(true);
  const [checked, setChecked] = useState(false);

  const loadSet = (nextSet: DisguisedQuestionSet, nextSource: 'gemini' | 'offline') => {
    setActiveSet(nextSet);
    setSource(nextSource);
    setPicks({});
    setReasons({});
    setVerdicts({});
    setVerifyingIdx(null);
    setWhyErrors({});
    setChecked(false);
    setErrorMsg(null);
  };

  const handleGenerateLive = async () => {
    const cleanTopic = topicInput.trim();
    if (!cleanTopic) return;
    setLoading(true);
    setErrorMsg(null);
    const matchedMod = sprint.modules.find(
      (m) => m.title.toLowerCase() === cleanTopic.toLowerCase(),
    );
    try {
      const res = await runStudentToolWithGemini<{
        concept?: string;
        corePrinciple?: string;
        items?: DisguisedFormItem[];
      }>('disguised-question', {
        courseTitle: sprint.courseTitle,
        topic: cleanTopic,
        summary: matchedMod?.summary ?? '',
      });
      const rawItems = Array.isArray(res.data.items) ? res.data.items.slice(0, 3) : [];
      if (rawItems.length < 3) {
        throw new Error('Incomplete set returned.');
      }
      const normalized = rawItems.map((item, idx) => {
        const fallbackForm: DisguisedFormItem['form'] =
          idx === 0 ? 'story' : idx === 1 ? 'diagram' : 'numerical';
        const form =
          item.form === 'story' || item.form === 'diagram' || item.form === 'numerical'
            ? item.form
            : fallbackForm;
        const opts = Array.isArray(item.options) && item.options.length >= 2
          ? item.options.slice(0, 4).map(String)
          : ['Option A', 'Option B', 'Option C', 'Option D'];
        const correctIndex = Math.max(0, Math.min(opts.length - 1, Math.round(Number(item.correctIndex) || 0)));
        return {
          form,
          label: String(item.label || `Form ${idx + 1} · ${form}`).trim(),
          contextTitle: String(item.contextTitle || cleanTopic).trim(),
          body: String(item.body || '').trim(),
          diagramLines: Array.isArray(item.diagramLines)
            ? item.diagramLines.map(String).filter((line) => line.length > 0)
            : [],
          prompt: String(item.prompt || '').trim(),
          options: opts,
          correctIndex,
          explanation: String(item.explanation || '').trim(),
          surfaceCue: String(item.surfaceCue || '').trim(),
        };
      }) as [DisguisedFormItem, DisguisedFormItem, DisguisedFormItem];

      loadSet(
        {
          concept: String(res.data.concept || cleanTopic).trim(),
          corePrinciple: String(res.data.corePrinciple || '').trim(),
          items: normalized,
        },
        'gemini',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Could not generate live disguises right now. Retry or pick one of the instant sample sets below.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCheckTransfer = () => {
    const nextVerdicts: Record<number, WhyVerdict> = {};
    const misses: Array<{ moduleId: string; miss: QuizMissDetail }> = [];
    const targetMod =
      sprint.modules.find((m) =>
        m.title.toLowerCase().includes(topicInput.trim().toLowerCase().slice(0, 12)),
      ) ?? sprint.modules[0];

    activeSet.items.forEach((item, idx) => {
      const picked = picks[idx];
      const optionCorrect = picked === item.correctIndex;
      const verdict: WhyVerdict = !optionCorrect
        ? { status: 'missed', note: 'Option selected was incorrect.', matchedHints: [] }
        : requireWhy
          ? evaluateWhyReason({
              optionCorrect: true,
              reason: reasons[idx] ?? '',
              correctOptionText: item.options[item.correctIndex] ?? '',
              explanation: item.explanation,
            })
          : { status: 'solid', note: 'Correct option selected.', matchedHints: [] };
      nextVerdicts[idx] = verdict;

      if (verdict.status !== 'solid' && targetMod) {
        misses.push({
          moduleId: targetMod.id,
          miss: {
            questionId: `disg-${item.form}-${Date.now().toString(36)}-${idx}`,
            prompt: `[${item.form.toUpperCase()} disguise] ${item.prompt}`,
            correctSummary: item.options[item.correctIndex] ?? '',
            explanation: item.explanation,
            userAttempt:
              verdict.status === 'lucky_guess'
                ? `Lucky guess (${item.options[item.correctIndex] ?? ''}) — why: ${reasons[idx]?.trim() || 'none'}`
                : picked !== undefined
                  ? (item.options[picked] ?? 'Unanswered')
                  : 'Unanswered',
          },
        });
      }
    });

    setVerdicts(nextVerdicts);
    setChecked(true);
    if (misses.length > 0) {
      onRecordMisses(misses);
    }
  };

  const handleVerifyReason = async (idx: number) => {
    const item = activeSet.items[idx];
    const reason = (reasons[idx] ?? '').trim();
    if (!item || !reason) return;
    setVerifyingIdx(idx);
    setWhyErrors((prev) => ({ ...prev, [idx]: '' }));
    try {
      const res = await runStudentToolWithGemini<{
        solid: boolean;
        verdict: string;
        missingPoint: string;
      }>('verify-why', {
        prompt: item.prompt,
        correctOption: item.options[item.correctIndex] ?? '',
        explanation: item.explanation,
        studentReason: reason,
      });
      const detail = res.data.missingPoint?.trim()
        ? `${res.data.verdict} Missing: ${res.data.missingPoint}`
        : res.data.verdict;
      setVerdicts((prev) => ({
        ...prev,
        [idx]: {
          status: res.data.solid ? 'solid' : 'lucky_guess',
          note: `AI reason check: ${detail}`,
          matchedHints: [],
        },
      }));
    } catch (err) {
      setWhyErrors((prev) => ({
        ...prev,
        [idx]:
          err instanceof ApiClientError
            ? err.message
            : 'Could not verify reason with AI right now.',
      }));
    } finally {
      setVerifyingIdx(null);
    }
  };

  const solidForms = activeSet.items.filter((_, i) => verdicts[i]?.status === 'solid');
  const luckyCount = activeSet.items.filter((_, i) => verdicts[i]?.status === 'lucky_guess').length;
  const failedForms = activeSet.items
    .filter((_, i) => verdicts[i]?.status !== 'solid')
    .map((item) => item.form);
  const allPicked = activeSet.items.every((_, i) => picks[i] !== undefined);

  const transferSummary = useMemo(() => {
    if (!checked) return null;
    if (solidForms.length === 3) {
      return {
        tone: 'emerald' as const,
        heading: 'True conceptual transfer (3/3 solid)',
        detail:
          'You recognized and justified the exact same idea whether disguised as a story, a diagram, or a numerical.',
      };
    }
    const solvedNumerical = verdicts[2]?.status === 'solid';
    if (solvedNumerical && failedForms.some((f) => f === 'story' || f === 'diagram')) {
      return {
        tone: 'crimson' as const,
        heading: `Likely pattern-memorised (${solidForms.length}/3 solid)`,
        detail: `You solved the familiar numerical form, but transfer broke on ${failedForms.join(' & ')}. Re-read the core principle below instead of grinding identical formulas.`,
      };
    }
    return {
      tone: 'amber' as const,
      heading: `Partial transfer (${solidForms.length}/3 solid${luckyCount > 0 ? ` · ${luckyCount} lucky guess${luckyCount === 1 ? '' : 'es'}` : ''})`,
      detail: `Revisit how the same rule shows up in ${failedForms.join(', ')}. Weak items were queued in your Mistake notebook.`,
    };
  }, [checked, solidForms.length, verdicts, failedForms, luckyCount]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          Disguised question lab (story · diagram · numerical)
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Tests the exact same principle in three unfamiliar coats. If you only crack the familiar textbook numerical, you probably memorised the surface pattern.
        </p>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="flex-1">
            <label htmlFor="disguised-topic-input" className="sr-only">
              Topic to disguise
            </label>
            <input
              id="disguised-topic-input"
              type="text"
              list="disguised-module-list"
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              placeholder="Enter any syllabus topic (e.g., AVL rotations, Dijkstra, Deadlock)…"
              className="min-h-[42px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            />
            <datalist id="disguised-module-list">
              {sprint.modules.map((m) => (
                <option key={m.id} value={m.title} />
              ))}
            </datalist>
          </div>
          <button
            type="button"
            disabled={loading || !topicInput.trim()}
            onClick={handleGenerateLive}
            className="inline-flex min-h-[42px] shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Building 3 disguises…
              </>
            ) : (
              <>
                Generate 3 disguises
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#667085]">Instant offline sets:</span>
            {OFFLINE_DISGUISED_SETS.map((entry, i) => {
              const label = i === 0 ? 'AVL Trees' : i === 1 ? 'Deadlocks' : 'Dijkstra';
              const active = source === 'offline' && activeSet.concept === entry.set.concept;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setTopicInput(entry.set.concept);
                    loadSet(entry.set, 'offline');
                  }}
                  className={`min-h-[32px] cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'border-[#E4E7EC] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#475467]">
            <input
              type="checkbox"
              checked={requireWhy}
              disabled={checked}
              onChange={(e) => setRequireWhy(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#1D4ED8]"
            />
            Require 1-line “why” (flags lucky guesses)
          </label>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {transferSummary && (
        <section
          aria-live="polite"
          className={`rounded-xl border p-5 sm:p-6 ${
            transferSummary.tone === 'emerald'
              ? 'border-[#A7F3D0] bg-[#ECFDF3] text-[#065F46]'
              : transferSummary.tone === 'crimson'
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]'
                : 'border-[#FDE68A] bg-[#FFFAEB] text-[#92400E]'
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 className="text-base font-semibold">{transferSummary.heading}</h3>
              <p className="mt-1 text-sm leading-relaxed opacity-95">{transferSummary.detail}</p>
              <p className="mt-2.5 text-xs leading-relaxed">
                <span className="font-semibold">Shared core principle:</span> {activeSet.corePrinciple}
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadSet(activeSet, source)}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 py-1.5 text-xs font-medium text-[#101828] hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Try again
            </button>
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            {activeSet.items.map((item, idx) => {
              const st = verdicts[idx]?.status;
              return (
                <div
                  key={item.form}
                  className="flex items-center justify-between rounded-lg bg-white/80 px-3 py-2 text-xs text-[#101828]"
                >
                  <span className="font-medium capitalize">{item.form}</span>
                  <span
                    className={`font-mono font-semibold ${
                      st === 'solid'
                        ? 'text-[#047857]'
                        : st === 'lucky_guess'
                          ? 'text-[#B45309]'
                          : 'text-[#B91C1C]'
                    }`}
                  >
                    {st === 'solid' ? 'Solid' : st === 'lucky_guess' ? 'Lucky guess' : 'Missed'}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-sm font-semibold text-[#101828]">{activeSet.concept}</p>
          <p className="text-xs text-[#667085]">
            {source === 'gemini' ? 'Generated with Gemini' : 'Sample set (works offline)'}
          </p>
        </div>

        {activeSet.items.map((item, idx) => {
          const picked = picks[idx];
          const verdict = verdicts[idx];
          const isSolid = checked && verdict?.status === 'solid';
          const isLucky = checked && verdict?.status === 'lucky_guess';
          const isRightOption = checked && picked === item.correctIndex;
          return (
            <article
              key={`${item.form}-${idx}`}
              className="rounded-xl border border-[#E4E7EC] bg-white p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-[#1D4ED8]">{item.label}</span>
                {item.surfaceCue && (
                  <span className="text-xs text-[#667085]">{item.surfaceCue}</span>
                )}
              </div>
              <h3 className="mt-1.5 text-base font-semibold text-[#101828]">{item.contextTitle}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#344054]">{item.body}</p>

              {item.diagramLines && item.diagramLines.length > 0 && (
                <pre className="mt-3 overflow-x-auto rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4 font-mono text-xs leading-relaxed text-[#101828]">
                  {item.diagramLines.join('\n')}
                </pre>
              )}

              <p className="mt-4 text-sm font-semibold text-[#101828]">{item.prompt}</p>

              <div className="mt-3 grid gap-2">
                {item.options.map((opt, optIdx) => {
                  const selected = picked === optIdx;
                  const isAnswer = optIdx === item.correctIndex;
                  let cls = 'border-[#E4E7EC] bg-white text-[#344054] hover:border-[#98A2B3]';
                  if (checked) {
                    if (isAnswer && isLucky) {
                      cls = 'border-[#D97706] bg-[#FFFAEB] text-[#92400E] font-medium';
                    } else if (isAnswer) {
                      cls = 'border-[#047857] bg-[#ECFDF3] text-[#065F46] font-medium';
                    } else if (selected) {
                      cls = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
                    }
                  } else if (selected) {
                    cls = 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A] font-medium';
                  }
                  return (
                    <button
                      key={optIdx}
                      type="button"
                      disabled={checked}
                      onClick={() => setPicks((prev) => ({ ...prev, [idx]: optIdx }))}
                      className={`flex min-h-[42px] w-full cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors disabled:cursor-default ${cls}`}
                    >
                      <span className="shrink-0 pt-0.5 font-mono text-xs opacity-75">
                        {LETTERS[optIdx] ?? optIdx + 1}.
                      </span>
                      <span className="flex-1">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {requireWhy && (
                <div className="mt-3">
                  <label htmlFor={`disg-why-${idx}`} className="sr-only">
                    One-line explanation for {item.form} question
                  </label>
                  <input
                    id={`disg-why-${idx}`}
                    type="text"
                    disabled={checked}
                    value={reasons[idx] ?? ''}
                    onChange={(e) => setReasons((prev) => ({ ...prev, [idx]: e.target.value }))}
                    placeholder="One-line “why” before checking (e.g., because the invariant breaks when…)…"
                    className="min-h-[38px] w-full rounded-lg border border-[#D0D5DD] bg-[#F8FAFC] px-3 py-1.5 text-xs text-[#101828] placeholder:text-[#667085] focus:bg-white focus-visible:outline-2 focus-visible:outline-[#1D4ED8] disabled:opacity-80"
                  />
                </div>
              )}

              {checked && verdict && (
                <div
                  className={`mt-4 rounded-lg p-3.5 text-[13px] leading-relaxed ${
                    isSolid
                      ? 'bg-[#ECFDF3] text-[#065F46]'
                      : isLucky
                        ? 'border border-[#FDE68A] bg-[#FFFAEB] text-[#92400E]'
                        : 'bg-[#FEF2F2] text-[#7F1D1D]'
                  }`}
                >
                  <p className="flex items-center gap-1.5 font-semibold">
                    {isSolid ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Solid transfer
                      </>
                    ) : isLucky ? (
                      <>
                        <AlertTriangle className="h-4 w-4" />
                        Lucky guess — right pick, unproven reason
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4" />
                        Missed — answer is {LETTERS[item.correctIndex]}
                      </>
                    )}
                  </p>
                  {isRightOption && requireWhy && (
                    <p className="mt-1 text-xs">{verdict.note}</p>
                  )}
                  <p className="mt-1 opacity-95">{item.explanation}</p>
                  {isRightOption && requireWhy && (reasons[idx] ?? '').trim().length > 0 && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingIdx === idx}
                        onClick={() => handleVerifyReason(idx)}
                        className="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] hover:bg-slate-50 disabled:opacity-55"
                      >
                        {verifyingIdx === idx ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Checking…
                          </>
                        ) : (
                          'Verify reason with AI'
                        )}
                      </button>
                      {whyErrors[idx] && (
                        <span className="text-xs text-[#991B1B]">{whyErrors[idx]}</span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {!checked && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E7EC] bg-white px-6 py-4">
            <p className="text-xs text-[#667085] tabular-nums">
              {Object.keys(picks).length} of 3 disguises answered.
            </p>
            <button
              type="button"
              disabled={!allPicked}
              onClick={handleCheckTransfer}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Check conceptual transfer
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ================================================================== */
/* 2. No-jargon test                                                  */
/* ================================================================== */

interface NoJargonTestViewProps {
  sprint: CourseSprint;
  onSaveExplanation: (entry: Omit<ExplanationSnapshot, 'id'>) => void;
}

export function NoJargonTestView({ sprint, onSaveExplanation }: NoJargonTestViewProps) {
  const [challenge, setChallenge] = useState<NoJargonChallenge>(OFFLINE_NO_JARGON[0]);
  const [customTopic, setCustomTopic] = useState('');
  const [genLoading, setGenLoading] = useState(false);
  const [gradeLoading, setGradeLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [grade, setGrade] = useState<NoJargonGrade | null>(null);
  const [showSample, setShowSample] = useState(false);

  const hits = useMemo(
    () => findBannedHits(draft, challenge.bannedWords),
    [draft, challenge.bannedWords],
  );
  const hitMap = useMemo(
    () => new Map(hits.map((h) => [h.word.toLowerCase(), h.count])),
    [hits],
  );
  const totalHitCount = hits.reduce((sum, h) => sum + h.count, 0);
  const wordCount = draft.trim() ? draft.trim().split(/\s+/).length : 0;

  const selectChallenge = (next: NoJargonChallenge) => {
    setChallenge(next);
    setDraft('');
    setGrade(null);
    setShowSample(false);
    setErrorMsg(null);
  };

  const handleGenerateBanned = async () => {
    const clean = customTopic.trim();
    if (!clean) return;
    setGenLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<{
        topic?: string;
        bannedWords?: string[];
        promptHint?: string;
        keyIdeas?: string[];
        samplePlainAnswer?: string;
      }>('no-jargon-prompt', {
        courseTitle: sprint.courseTitle,
        topic: clean,
      });
      const banned = Array.isArray(res.data.bannedWords)
        ? res.data.bannedWords
            .map((w) => String(w).trim().toLowerCase().split(/\s+/)[0])
            .filter(Boolean)
            .slice(0, 6)
        : [];
      const ideas = Array.isArray(res.data.keyIdeas)
        ? res.data.keyIdeas.map(String).filter(Boolean).slice(0, 4)
        : [];
      if (banned.length < 3) {
        throw new Error('Not enough banned words returned.');
      }
      selectChallenge({
        id: `nj-custom-${Date.now().toString(36)}`,
        topic: String(res.data.topic || clean).trim(),
        bannedWords: banned,
        promptHint: String(res.data.promptHint || 'Explain it in everyday speech with zero textbook crutches.').trim(),
        keyIdeas: ideas.map((label) => {
          const words = label
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length >= 4);
          const pattern = words.length > 0 ? words.join('|') : label.toLowerCase();
          return { label, patterns: new RegExp(`\\b(${pattern})`, 'i') };
        }),
        samplePlainAnswer: String(res.data.samplePlainAnswer || '').trim(),
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Could not build banned words right now. Try one of the preset topics below.',
      );
    } finally {
      setGenLoading(false);
    }
  };

  const persistSnapshot = (result: NoJargonGrade) => {
    if (wordCount < 6) return;
    onSaveExplanation({
      courseCode: sprint.courseCode,
      topicTitle: challenge.topic,
      text: draft.trim(),
      savedAt: toLocalDateString(),
      source: 'nojargon',
      note: `No-jargon check: ${result.score}/100 · ${totalHitCount} banned word${totalHitCount === 1 ? '' : 's'}`,
    });
  };

  const handleGradeOffline = () => {
    if (!draft.trim()) return;
    const result = gradeOfflineNoJargon(challenge, draft);
    setGrade(result);
    setErrorMsg(null);
    persistSnapshot(result);
  };

  const handleGradeGemini = async () => {
    if (!draft.trim()) return;
    setGradeLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<{
        score?: number;
        passed?: boolean;
        clarityVerdict?: string;
        ideasHit?: string[];
        ideasMissed?: string[];
        suggestion?: string;
      }>('no-jargon-grade', {
        topic: challenge.topic,
        bannedWords: challenge.bannedWords,
        keyIdeas: challenge.keyIdeas.map((k) => k.label),
        studentText: draft.trim(),
      });
      const rawScore = Math.max(0, Math.min(100, Math.round(Number(res.data.score) || 50)));
      const penalizedScore = hits.length > 0 ? Math.min(rawScore, Math.max(10, 60 - hits.length * 12)) : rawScore;
      const result: NoJargonGrade = {
        score: penalizedScore,
        passed: hits.length === 0 && Boolean(res.data.passed) && penalizedScore >= 65,
        clarityVerdict: String(res.data.clarityVerdict || '').trim(),
        ideasHit: Array.isArray(res.data.ideasHit) ? res.data.ideasHit.map(String) : [],
        ideasMissed: Array.isArray(res.data.ideasMissed) ? res.data.ideasMissed.map(String) : [],
        suggestion: String(res.data.suggestion || '').trim(),
        source: 'gemini',
      };
      setGrade(result);
      persistSnapshot(result);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Live AI grading is unavailable right now. Use “Instant offline check” instead.',
      );
    } finally {
      setGradeLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          No-jargon test
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Explain the concept in plain speech without touching the banned textbook words below. Banned terms light up live as you type, and completed drafts save to <span className="font-medium text-[#101828]">Past vs. present</span>.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {OFFLINE_NO_JARGON.map((item) => {
            const active = challenge.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectChallenge(item)}
                className={`min-h-[34px] cursor-pointer rounded-md border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#E4E7EC] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
              >
                {item.topic}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Or enter any custom topic (e.g., Virtual memory paging, Red-Black trees)…"
            aria-label="Custom no-jargon topic"
            className="min-h-[40px] flex-1 rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          />
          <button
            type="button"
            disabled={genLoading || !customTopic.trim()}
            onClick={handleGenerateBanned}
            className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-slate-50 disabled:opacity-55 whitespace-nowrap"
          >
            {genLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Picking banned words…
              </>
            ) : (
              'Generate banned words'
            )}
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#667085]">Explain in plain English</p>
            <h3 className="mt-0.5 text-xl font-semibold text-[#101828]">{challenge.topic}</h3>
            <p className="mt-1 text-sm text-[#475467]">{challenge.promptHint}</p>
          </div>
          <span
            className={`font-mono text-xs font-semibold tabular-nums ${
              totalHitCount > 0 ? 'text-[#B91C1C]' : 'text-[#047857]'
            }`}
          >
            {totalHitCount > 0
              ? `${totalHitCount} banned hit${totalHitCount === 1 ? '' : 's'}`
              : '0 banned hits'}
          </span>
        </div>

        <div className="mt-4">
          <p className="text-xs font-medium text-[#475467]">Forbidden words (including plural / -ed / -ing):</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {challenge.bannedWords.map((word) => {
              const count = hitMap.get(word.toLowerCase()) ?? 0;
              return (
                <span
                  key={word}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-medium tabular-nums ${
                    count > 0
                      ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] line-through'
                      : 'border-[#E4E7EC] bg-[#F8FAFC] text-[#344054]'
                  }`}
                >
                  <span>{word}</span>
                  {count > 0 && <span className="no-underline">×{count}</span>}
                </span>
              );
            })}
          </div>
        </div>

        <div className="mt-5">
          <label htmlFor="no-jargon-textarea" className="sr-only">
            Your plain-English explanation
          </label>
          <textarea
            id="no-jargon-textarea"
            rows={5}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Explain ${challenge.topic} without using ${challenge.bannedWords.slice(0, 3).join(', ')}…`}
            className={`w-full rounded-lg border px-3.5 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8] ${
              totalHitCount > 0 ? 'border-[#FCA5A5] bg-[#FEF2F2]/30' : 'border-[#D0D5DD] bg-white'
            }`}
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#667085] tabular-nums">
            <span>{wordCount} word{wordCount === 1 ? '' : 's'} (aim for 25–60 words)</span>
            {hits.length > 0 && (
              <span className="font-medium text-[#B91C1C]">
                Replace: {hits.map((h) => `“${h.word}” (${h.count})`).join(', ')}
              </span>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={gradeLoading || wordCount < 4}
            onClick={handleGradeGemini}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {gradeLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Grading clarity…
              </>
            ) : (
              'Grade with Gemini'
            )}
          </button>
          <button
            type="button"
            disabled={gradeLoading || wordCount < 4}
            onClick={handleGradeOffline}
            className="inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Instant offline check
          </button>
          {challenge.samplePlainAnswer && (
            <button
              type="button"
              onClick={() => setShowSample((prev) => !prev)}
              className="ml-auto inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 text-xs font-medium text-[#475467] hover:text-[#101828]"
            >
              {showSample ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showSample ? 'Hide reference analogy' : 'Peek reference analogy'}
            </button>
          )}
        </div>

        {showSample && challenge.samplePlainAnswer && (
          <div className="mt-4 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4 text-sm leading-relaxed text-[#344054]">
            <p className="text-xs font-semibold text-[#101828]">Zero-jargon reference</p>
            <p className="mt-1">{challenge.samplePlainAnswer}</p>
          </div>
        )}

        {grade && (
          <div
            aria-live="polite"
            className={`mt-6 rounded-xl border p-5 ${
              grade.passed
                ? 'border-[#A7F3D0] bg-[#ECFDF3] text-[#065F46]'
                : 'border-[#FDE68A] bg-[#FFFAEB] text-[#92400E]'
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold">
                {grade.passed ? 'Passed — genuine plain-English clarity' : 'Needs another plain-English pass'}
              </p>
              <span className="font-mono text-lg font-semibold tabular-nums">
                {grade.score}/100 · {grade.source === 'gemini' ? 'Gemini' : 'Offline check'}
              </span>
            </div>
            <p className="mt-1.5 text-sm leading-relaxed">{grade.clarityVerdict}</p>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide opacity-80">Ideas landed</p>
                {grade.ideasHit.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-xs">
                    {grade.ideasHit.map((idea) => (
                      <li key={idea} className="flex items-start gap-1.5">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{idea}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs opacity-75">None detected clearly yet.</p>
                )}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide opacity-80">Still missing</p>
                {grade.ideasMissed.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-xs">
                    {grade.ideasMissed.map((idea) => (
                      <li key={idea} className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{idea}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs opacity-75">You covered every core point.</p>
                )}
              </div>
            </div>

            {grade.suggestion && (
              <p className="mt-3 border-t border-black/10 pt-3 text-xs">
                <span className="font-semibold">Next tweak:</span> {grade.suggestion}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/* ================================================================== */
/* 3. What if? single-condition mutation predictor                    */
/* ================================================================== */

interface WhatIfViewProps {
  sprint: CourseSprint;
}

export function WhatIfView({ sprint }: WhatIfViewProps) {
  const [scenario, setScenario] = useState<WhatIfScenario>(OFFLINE_WHAT_IF[0]);
  const [customTopic, setCustomTopic] = useState('');
  const [genLoading, setGenLoading] = useState(false);
  const [evalLoading, setEvalLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chosenImpact, setChosenImpact] = useState<ImpactChoice | null>(null);
  const [prediction, setPrediction] = useState('');
  const [evaluation, setEvaluation] = useState<WhatIfEvaluation | null>(null);
  const [missedNuance, setMissedNuance] = useState('');

  const selectScenario = (next: WhatIfScenario) => {
    setScenario(next);
    setChosenImpact(null);
    setPrediction('');
    setEvaluation(null);
    setMissedNuance('');
    setErrorMsg(null);
  };

  const handleGenerateTwist = async () => {
    const clean = customTopic.trim();
    if (!clean) return;
    setGenLoading(true);
    setErrorMsg(null);
    const matchedMod = sprint.modules.find(
      (m) => m.title.toLowerCase() === clean.toLowerCase(),
    );
    try {
      const res = await runStudentToolWithGemini<Partial<WhatIfScenario>>('what-if-twist', {
        courseTitle: sprint.courseTitle,
        topic: clean,
        summary: matchedMod?.summary ?? '',
      });
      const impact: ImpactChoice = IMPACT_KEYS.includes(res.data.correctImpact as ImpactChoice)
        ? (res.data.correctImpact as ImpactChoice)
        : 'slower';
      selectScenario({
        id: `wi-custom-${Date.now().toString(36)}`,
        topic: String(res.data.topic || clean).trim(),
        baseSetup: String(res.data.baseSetup || '').trim(),
        mutation: String(res.data.mutation || `What if a core assumption in ${clean} fails?`).trim(),
        correctImpact: impact,
        beforeMetric: String(res.data.beforeMetric || 'Standard behavior').trim(),
        afterMetric: String(res.data.afterMetric || 'Altered behavior').trim(),
        whatHappens: String(res.data.whatHappens || '').trim(),
        whyItBreaks: String(res.data.whyItBreaks || '').trim(),
        howToFix: String(res.data.howToFix || '').trim(),
        expectedKeywords: Array.isArray(res.data.expectedKeywords)
          ? res.data.expectedKeywords.map(String)
          : [],
      });
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Could not generate a live twist right now. Pick any built-in scenario below.',
      );
    } finally {
      setGenLoading(false);
    }
  };

  const handleCheckOffline = () => {
    if (!chosenImpact || !prediction.trim()) return;
    setEvaluation(evaluateOfflineWhatIf(scenario, chosenImpact, prediction));
    setMissedNuance('');
    setErrorMsg(null);
  };

  const handleCheckGemini = async () => {
    if (!chosenImpact || !prediction.trim()) return;
    setEvalLoading(true);
    setErrorMsg(null);
    try {
      const res = await runStudentToolWithGemini<{
        impactRight?: boolean;
        predictionStatus?: 'sharp' | 'partial' | 'missed';
        feedback?: string;
        missedNuance?: string;
      }>('what-if-eval', {
        topic: scenario.topic,
        mutation: scenario.mutation,
        expectedOutcome: `${scenario.whatHappens} ${scenario.whyItBreaks}`,
        correctImpact: scenario.correctImpact,
        chosenImpact,
        prediction: prediction.trim(),
      });
      const status =
        res.data.predictionStatus === 'sharp' ||
        res.data.predictionStatus === 'partial' ||
        res.data.predictionStatus === 'missed'
          ? res.data.predictionStatus
          : chosenImpact === scenario.correctImpact
            ? 'partial'
            : 'missed';
      setEvaluation({
        impactRight: chosenImpact === scenario.correctImpact,
        predictionStatus: status,
        matchedIdeas: [],
        feedback: String(res.data.feedback || '').trim(),
        source: 'gemini',
      });
      setMissedNuance(String(res.data.missedNuance || '').trim());
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Live AI evaluator unavailable right now. Click “Lock & check offline” instead.',
      );
    } finally {
      setEvalLoading(false);
    }
  };

  const canReveal = chosenImpact !== null && prediction.trim().length >= 5;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          What if? assumption breaker
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Flip one assumption and commit to a prediction before unlocking the answer. Viva examiners love these twists because rote definitions cannot predict what breaks.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          {OFFLINE_WHAT_IF.map((item) => {
            const active = scenario.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectScenario(item)}
                className={`min-h-[34px] cursor-pointer rounded-md border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'border-[#E4E7EC] bg-white text-[#344054] hover:bg-[#F9FAFB]'
                }`}
              >
                {item.topic}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            list="whatif-module-list"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="Generate a fresh twist for any module (e.g., Banker’s algorithm, BFS, B+ Trees)…"
            aria-label="Topic for custom What if scenario"
            className="min-h-[40px] flex-1 rounded-lg border border-[#D0D5DD] px-3.5 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          />
          <datalist id="whatif-module-list">
            {sprint.modules.map((m) => (
              <option key={m.id} value={m.title} />
            ))}
          </datalist>
          <button
            type="button"
            disabled={genLoading || !customTopic.trim()}
            onClick={handleGenerateTwist}
            className="inline-flex min-h-[40px] shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-slate-50 disabled:opacity-55 whitespace-nowrap"
          >
            {genLoading ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Creating twist…
              </>
            ) : (
              'New AI twist'
            )}
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <p className="font-mono text-xs font-medium text-[#667085]">{scenario.topic}</p>
        <p className="mt-1.5 text-sm text-[#475467]">
          <span className="font-medium text-[#101828]">Normal setup:</span> {scenario.baseSetup}
        </p>
        <div className="mt-4 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/60 p-4">
          <p className="text-base font-semibold leading-snug text-[#101828]">{scenario.mutation}</p>
        </div>

        <fieldset className="mt-5" disabled={evaluation !== null}>
          <legend className="text-xs font-semibold text-[#344054]">
            1. Pick what happens first
          </legend>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {IMPACT_KEYS.map((key) => {
              const selected = chosenImpact === key;
              const isTrue = key === scenario.correctImpact;
              let cls = 'border-[#E4E7EC] bg-white text-[#344054] hover:border-[#98A2B3]';
              if (evaluation) {
                if (isTrue) cls = 'border-[#047857] bg-[#ECFDF3] text-[#065F46] font-medium';
                else if (selected) cls = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
              } else if (selected) {
                cls = 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A] font-medium';
              }
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChosenImpact(key)}
                  className={`min-h-[44px] cursor-pointer rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors disabled:cursor-default ${cls}`}
                >
                  {IMPACT_CHOICE_LABELS[key]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-5">
          <label htmlFor="whatif-prediction" className="block text-xs font-semibold text-[#344054]">
            2. Predict the exact mechanism before unlocking
          </label>
          <textarea
            id="whatif-prediction"
            rows={3}
            disabled={evaluation !== null}
            value={prediction}
            onChange={(e) => setPrediction(e.target.value)}
            placeholder="Write 1–2 sentences predicting the shape, complexity, or failure mode…"
            className="mt-2 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-2.5 text-sm text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8] disabled:bg-[#F9FAFB]"
          />
        </div>

        {!evaluation ? (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!canReveal || evalLoading}
              onClick={handleCheckOffline}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock &amp; check offline
            </button>
            <button
              type="button"
              disabled={!canReveal || evalLoading}
              onClick={handleCheckGemini}
              className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {evalLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Evaluating…
                </>
              ) : (
                'Evaluate with Gemini'
              )}
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            <div
              aria-live="polite"
              className={`rounded-xl border p-4 text-sm ${
                evaluation.predictionStatus === 'sharp'
                  ? 'border-[#A7F3D0] bg-[#ECFDF3] text-[#065F46]'
                  : evaluation.predictionStatus === 'partial'
                    ? 'border-[#FDE68A] bg-[#FFFAEB] text-[#92400E]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#7F1D1D]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  {evaluation.predictionStatus === 'sharp'
                    ? 'Sharp prediction'
                    : evaluation.predictionStatus === 'partial'
                      ? 'Partially right'
                      : 'Caught a blind spot'}
                </p>
                <button
                  type="button"
                  onClick={() => selectScenario(scenario)}
                  className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-md border border-black/15 bg-white px-2.5 py-1 text-xs font-medium text-[#101828]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Retry
                </button>
              </div>
              <p className="mt-1 leading-relaxed">{evaluation.feedback}</p>
              {missedNuance && (
                <p className="mt-1.5 text-xs opacity-95">
                  <span className="font-semibold">Nuance to remember:</span> {missedNuance}
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#667085]">Before mutation</p>
                <p className="mt-1 font-mono text-sm font-medium text-[#101828]">{scenario.beforeMetric}</p>
              </div>
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/60 p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#991B1B]">After mutation</p>
                <p className="mt-1 font-mono text-sm font-medium text-[#7F1D1D]">{scenario.afterMetric}</p>
              </div>
            </div>

            <dl className="grid gap-4 border-t border-[#EAECF0] pt-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-[#101828]">What happens</dt>
                <dd className="mt-1 leading-relaxed text-[#475467]">{scenario.whatHappens}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#101828]">Invariant broken</dt>
                <dd className="mt-1 leading-relaxed text-[#475467]">{scenario.whyItBreaks}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-[#101828]">How to fix it</dt>
                <dd className="mt-1 leading-relaxed text-[#475467]">{scenario.howToFix}</dd>
              </div>
            </dl>
          </div>
        )}
      </section>
    </div>
  );
}

/* ================================================================== */
/* 4. Past you vs. present you                                        */
/* ================================================================== */

interface PastVsPresentViewProps {
  sprint: CourseSprint;
  history: ExplanationSnapshot[];
  onSaveExplanation: (entry: Omit<ExplanationSnapshot, 'id'>) => void;
}

interface AiComparisonResult {
  verdict: string;
  improved: string[];
  faded: string[];
  stillFuzzy: string[];
  nextPrompt: string;
}

export function PastVsPresentView({
  sprint,
  history,
  onSaveExplanation,
}: PastVsPresentViewProps) {
  const topicOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const snap of history) {
      if (!seen.has(snap.topicTitle)) {
        seen.add(snap.topicTitle);
        list.push(snap.topicTitle);
      }
    }
    for (const mod of sprint.modules) {
      if (!seen.has(mod.title)) {
        seen.add(mod.title);
        list.push(mod.title);
      }
    }
    return list;
  }, [history, sprint.modules]);

  const [selectedTopic, setSelectedTopic] = useState<string>(
    topicOptions[0] ?? 'AVL Trees & Balancing Rotations',
  );
  const [freshDraft, setFreshDraft] = useState('');
  const [peekEarlier, setPeekEarlier] = useState(false);
  const [compared, setCompared] = useState(false);
  const [selectedPastId, setSelectedPastId] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiComparisonResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const topicSnapshots = useMemo(
    () =>
      history
        .filter((h) => h.topicTitle.toLowerCase() === selectedTopic.toLowerCase())
        .sort((a, b) => a.savedAt.localeCompare(b.savedAt) || a.id.localeCompare(b.id)),
    [history, selectedTopic],
  );

  const latestSnap = topicSnapshots.length > 0 ? topicSnapshots[topicSnapshots.length - 1] : null;
  const earlierCandidates = compared && topicSnapshots.length >= 2
    ? topicSnapshots.slice(0, -1)
    : topicSnapshots;
  const pastSnap =
    earlierCandidates.find((s) => s.id === selectedPastId) ??
    earlierCandidates[0] ??
    null;

  const matchedModule = sprint.modules.find(
    (m) => m.title.toLowerCase() === selectedTopic.toLowerCase(),
  );

  const diff = useMemo(() => {
    if (!compared || !pastSnap || !latestSnap || pastSnap.id === latestSnap.id) return null;
    return diffExplanations(pastSnap.text, latestSnap.text, matchedModule?.keyTerms ?? []);
  }, [compared, pastSnap, latestSnap, matchedModule]);

  const handleTopicChange = (nextTopic: string) => {
    setSelectedTopic(nextTopic);
    setFreshDraft('');
    setPeekEarlier(false);
    setCompared(false);
    setSelectedPastId(null);
    setAiResult(null);
    setAiError(null);
  };

  const handleSaveAndCompare = () => {
    const clean = freshDraft.trim();
    if (clean.length < 12) return;
    if (topicSnapshots.length > 0 && !selectedPastId) {
      setSelectedPastId(topicSnapshots[topicSnapshots.length - 1].id);
    }
    onSaveExplanation({
      courseCode: sprint.courseCode,
      topicTitle: selectedTopic,
      text: clean,
      savedAt: toLocalDateString(),
      source: 'evolution',
    });
    setCompared(true);
    setAiResult(null);
    setAiError(null);
  };

  const handleCompareWithAi = async () => {
    if (!pastSnap || !latestSnap) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await runStudentToolWithGemini<AiComparisonResult>('compare-explanations', {
        topic: selectedTopic,
        pastText: pastSnap.text,
        presentText: latestSnap.text,
      });
      setAiResult({
        verdict: String(res.data.verdict || '').trim(),
        improved: Array.isArray(res.data.improved) ? res.data.improved.map(String) : [],
        faded: Array.isArray(res.data.faded) ? res.data.faded.map(String) : [],
        stillFuzzy: Array.isArray(res.data.stillFuzzy) ? res.data.stillFuzzy.map(String) : [],
        nextPrompt: String(res.data.nextPrompt || '').trim(),
      });
    } catch (err) {
      setAiError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not run AI diff right now. The keyword diff above is already up to date.',
      );
    } finally {
      setAiLoading(false);
    }
  };

  const wordDelta = diff ? diff.presentWords - diff.pastWords : 0;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Past you vs. present you
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Explain a topic fresh from memory while your earlier draft stays tucked away. Once you save, compare both side by side to spot what sharpened and what faded.
            </p>
          </div>
          <div className="w-full sm:w-72">
            <label htmlFor="evolution-topic-select" className="mb-1 block text-xs font-medium text-[#475467]">
              Topic ({topicSnapshots.length} saved snapshot{topicSnapshots.length === 1 ? '' : 's'})
            </label>
            <select
              id="evolution-topic-select"
              value={selectedTopic}
              onChange={(e) => handleTopicChange(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828]"
            >
              {topicOptions.map((topic) => {
                const count = history.filter(
                  (h) => h.topicTitle.toLowerCase() === topic.toLowerCase(),
                ).length;
                return (
                  <option key={topic} value={topic}>
                    {topic} {count > 0 ? `(${count})` : ''}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        {!compared && pastSnap && (
          <div className="mt-5 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#475467]">
                Earlier draft saved on <span className="font-mono text-[#101828]">{pastSnap.savedAt}</span> — hidden to keep your recall honest.
              </p>
              <button
                type="button"
                onClick={() => setPeekEarlier((prev) => !prev)}
                className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                {peekEarlier ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {peekEarlier ? 'Hide earlier draft' : 'Peek earlier draft'}
              </button>
            </div>
            {peekEarlier && (
              <p className="mt-2.5 border-t border-[#E4E7EC] pt-2.5 text-sm leading-relaxed text-[#344054]">
                {pastSnap.text}
              </p>
            )}
          </div>
        )}

        <div className="mt-5">
          <label htmlFor="evolution-fresh-draft" className="block text-xs font-semibold text-[#344054]">
            Write today’s explanation of “{selectedTopic}” from memory
          </label>
          <textarea
            id="evolution-fresh-draft"
            rows={4}
            value={freshDraft}
            onChange={(e) => setFreshDraft(e.target.value)}
            placeholder="Cover the main rule, one edge case or condition, and why it matters…"
            className="mt-2 w-full rounded-lg border border-[#D0D5DD] px-3.5 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={freshDraft.trim().length < 12}
            onClick={handleSaveAndCompare}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {topicSnapshots.length > 0 ? 'Save & compare with past you' : 'Save first baseline snapshot'}
            <ArrowRight className="h-4 w-4" />
          </button>
          {topicSnapshots.length >= 2 && !compared && (
            <button
              type="button"
              onClick={() => setCompared(true)}
              className="inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50"
            >
              Compare saved snapshots ({topicSnapshots.length})
            </button>
          )}
        </div>
      </section>

      {compared && pastSnap && latestSnap && pastSnap.id !== latestSnap.id && diff && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#101828]">Side-by-side evolution</h3>
              <p className="mt-0.5 font-mono text-xs text-[#667085] tabular-nums">
                Words: {diff.pastWords} → {diff.presentWords} ({wordDelta >= 0 ? `+${wordDelta}` : wordDelta})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {earlierCandidates.length > 1 && (
                <select
                  aria-label="Choose earlier snapshot"
                  value={pastSnap.id}
                  onChange={(e) => {
                    setSelectedPastId(e.target.value);
                    setAiResult(null);
                  }}
                  className="min-h-[36px] rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs text-[#344054]"
                >
                  {earlierCandidates.map((snap, i) => (
                    <option key={snap.id} value={snap.id}>
                      Draft #{i + 1} · {snap.savedAt}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={aiLoading}
                onClick={handleCompareWithAi}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 disabled:opacity-55"
              >
                {aiLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Comparing…
                  </>
                ) : (
                  'Compare with Gemini'
                )}
              </button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#344054]">Past you</span>
                <span className="font-mono text-[#667085]">{pastSnap.savedAt}</span>
              </div>
              {pastSnap.note && (
                <p className="mt-1 text-[11px] text-[#667085]">{pastSnap.note}</p>
              )}
              <p className="mt-2.5 text-sm leading-relaxed text-[#344054]">{pastSnap.text}</p>
            </div>

            <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/40 p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1D4ED8]">Present you</span>
                <span className="font-mono text-[#475467]">{latestSnap.savedAt}</span>
              </div>
              {latestSnap.note && (
                <p className="mt-1 text-[11px] text-[#475467]">{latestSnap.note}</p>
              )}
              <p className="mt-2.5 text-sm leading-relaxed text-[#101828]">{latestSnap.text}</p>
            </div>
          </div>

          <div className="grid gap-4 border-t border-[#EAECF0] pt-4 sm:grid-cols-3">
            <div>
              <p className="text-xs font-semibold text-[#047857]">Gained ({diff.gainedTerms.length})</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {diff.gainedTerms.length > 0 ? (
                  diff.gainedTerms.map((t) => (
                    <span
                      key={t}
                      className="rounded-md border border-[#A7F3D0] bg-[#ECFDF3] px-2 py-0.5 text-xs text-[#065F46]"
                    >
                      + {t}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#667085]">No new key terms detected.</span>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-[#344054]">Kept ({diff.keptTerms.length})</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {diff.keptTerms.length > 0 ? (
                  diff.keptTerms.map((t) => (
                    <span
                      key={t}
                      className="rounded-md border border-[#E4E7EC] bg-[#F8FAFC] px-2 py-0.5 text-xs text-[#344054]"
                    >
                      {t}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#667085]">Fresh phrasing throughout.</span>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs font-semibold text-[#B45309]">Faded ({diff.fadedTerms.length})</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {diff.fadedTerms.length > 0 ? (
                  diff.fadedTerms.map((t) => (
                    <span
                      key={t}
                      className="rounded-md border border-[#FDE68A] bg-[#FFFAEB] px-2 py-0.5 text-xs text-[#92400E]"
                    >
                      − {t}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#667085]">Nothing key dropped.</span>
                )}
              </div>
            </div>
          </div>

          {aiError && (
            <p className="text-xs text-[#991B1B]">{aiError}</p>
          )}

          {aiResult && (
            <div className="rounded-xl border border-[#E4E7EC] bg-[#F8FAFC] p-5 space-y-3">
              <p className="text-sm font-semibold text-[#101828]">{aiResult.verdict}</p>
              <div className="grid gap-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="font-semibold text-[#047857]">Improved</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[#344054]">
                    {aiResult.improved.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-[#B45309]">Faded</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[#344054]">
                    {aiResult.faded.length > 0 ? (
                      aiResult.faded.map((b) => <li key={b}>{b}</li>)
                    ) : (
                      <li>No major loss.</li>
                    )}
                  </ul>
                </div>
                <div>
                  <p className="font-semibold text-[#B91C1C]">Still fuzzy</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-[#344054]">
                    {aiResult.stillFuzzy.length > 0 ? (
                      aiResult.stillFuzzy.map((b) => <li key={b}>{b}</li>)
                    ) : (
                      <li>Solid overall.</li>
                    )}
                  </ul>
                </div>
              </div>
              {aiResult.nextPrompt && (
                <p className="border-t border-[#E4E7EC] pt-2.5 text-xs text-[#475467]">
                  <span className="font-semibold text-[#101828]">Next check question:</span> {aiResult.nextPrompt}
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ================================================================== */
/* 5. Class illusion map (anonymous cohort view)                      */
/* ================================================================== */

interface ClassIllusionMapViewProps {
  sprint: CourseSprint;
  submissions: AnonymousClassSubmission[];
  onAddSubmission: (submission: AnonymousClassSubmission) => void;
  onResetSamples: () => void;
  onOpenRealityCheck: () => void;
}

export function ClassIllusionMapView({
  sprint,
  submissions,
  onAddSubmission,
  onResetSamples,
  onOpenRealityCheck,
}: ClassIllusionMapViewProps) {
  const [mode, setMode] = useState<'teacher' | 'share'>('teacher');
  const courseCodes = useMemo(() => {
    const set = new Set<string>(['CS201', sprint.courseCode]);
    for (const s of submissions) set.add(s.courseCode);
    return Array.from(set);
  }, [submissions, sprint.courseCode]);

  const [courseFilter, setCourseFilter] = useState<string>(
    submissions.some((s) => s.courseCode === sprint.courseCode) ? sprint.courseCode : 'ALL',
  );
  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const calibratedEntries = useMemo(
    () =>
      sprint.modules
        .filter((m) => m.calibration)
        .map((m) => ({
          topic: m.title,
          claimed: m.calibration!.claimedConfidence,
          proved: m.calibration!.demonstratedScore,
        })),
    [sprint.modules],
  );

  const myShareCode = useMemo(() => {
    if (calibratedEntries.length === 0) return '';
    return encodeAnonymousShareCode({
      courseCode: sprint.courseCode,
      entries: calibratedEntries,
    });
  }, [sprint.courseCode, calibratedEntries]);

  const rows = useMemo(
    () => aggregateClassIllusionMap(submissions, courseFilter),
    [submissions, courseFilter],
  );

  const filteredSubmissions = useMemo(
    () =>
      courseFilter === 'ALL'
        ? submissions
        : submissions.filter((s) => s.courseCode.toLowerCase() === courseFilter.toLowerCase()),
    [submissions, courseFilter],
  );
  const sampleCount = filteredSubmissions.filter((s) => s.isSample).length;
  const topBlindSpot = rows[0] && rows[0].illusionGap >= 15 ? rows[0] : null;

  const handleSubmitMine = () => {
    if (calibratedEntries.length === 0) return;
    onAddSubmission({
      id: `anon-self-${Date.now().toString(36)}`,
      courseCode: sprint.courseCode,
      submittedAt: toLocalDateString(),
      isSample: false,
      entries: calibratedEntries,
    });
    setCourseFilter(sprint.courseCode);
    setMode('teacher');
    setImportStatus(`Added your ${calibratedEntries.length} calibrated ${sprint.courseCode} topics anonymously (no name or ID stored).`);
  };

  const handleCopyCode = async () => {
    if (!myShareCode) return;
    try {
      await navigator.clipboard.writeText(myShareCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  };

  const handleImportCodes = () => {
    const lines = importText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let added = 0;
    for (const line of lines) {
      const decoded = decodeAnonymousShareCode(line);
      if (decoded) {
        onAddSubmission(decoded);
        added += 1;
      }
    }
    if (added > 0) {
      setImportText('');
      setImportStatus(`Merged ${added} anonymous classmate response${added === 1 ? '' : 's'} into the class map.`);
      setMode('teacher');
    } else {
      setImportStatus('No valid SS1: share codes found. Paste one complete code per line.');
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Class illusion map
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Aggregates anonymous Claim vs. Prove scores so an instructor can spot immediately which topics the whole batch feels confident about—yet gets wrong.
            </p>
          </div>
          <div className="inline-flex shrink-0 rounded-lg border border-[#D0D5DD] bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => setMode('teacher')}
              className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                mode === 'teacher' ? 'bg-white text-[#101828] shadow-xs' : 'text-[#475467]'
              }`}
            >
              Teacher cohort view
            </button>
            <button
              type="button"
              onClick={() => setMode('share')}
              className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                mode === 'share' ? 'bg-white text-[#101828] shadow-xs' : 'text-[#475467]'
              }`}
            >
              Share / import codes
            </button>
          </div>
        </div>

        {importStatus && (
          <p className="mt-4 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs font-medium text-[#1E3A8A]">
            {importStatus}
          </p>
        )}
      </section>

      {mode === 'teacher' ? (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#475467] tabular-nums">
              <Users className="h-4 w-4 text-[#667085]" />
              <span>
                <strong className="font-semibold text-[#101828]">{filteredSubmissions.length}</strong> anonymous responses
                {sampleCount > 0 ? ` (${sampleCount} pre-seeded sample cohort)` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <label htmlFor="class-course-filter" className="sr-only">
                Filter course code
              </label>
              <select
                id="class-course-filter"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="min-h-[36px] rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#101828]"
              >
                <option value="ALL">All courses</option>
                {courseCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  onResetSamples();
                  setImportStatus('Reset class map to the 6 sample CS201 anonymous submissions.');
                }}
                className="min-h-[36px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#475467] hover:bg-slate-50"
              >
                Reset sample cohort
              </button>
            </div>
          </div>

          {topBlindSpot && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 sm:p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#991B1B]">
                Re-teach first in next lecture
              </p>
              <p className="mt-1 text-base font-semibold text-[#101828]">{topBlindSpot.topic}</p>
              <p className="mt-1 text-sm text-[#7F1D1D] tabular-nums">
                Class feels <strong>{topBlindSpot.avgClaimed}%</strong> sure, yet proves only{' '}
                <strong>{topBlindSpot.avgProved}%</strong> (illusion gap{' '}
                <strong>+{topBlindSpot.illusionGap} pts</strong> · {topBlindSpot.overconfidentStudents}/{topBlindSpot.count} students flagged overconfident).
              </p>
            </div>
          )}

          {rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-[#667085]">
              No anonymous submissions for {courseFilter} yet. Switch to “Share / import codes” to contribute yours.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EAECF0] text-xs font-medium text-[#667085]">
                    <th className="py-2.5 pr-4">Topic (sorted by blind spot)</th>
                    <th className="px-3 py-2.5 text-right">n</th>
                    <th className="px-3 py-2.5 text-right">Avg claimed</th>
                    <th className="px-3 py-2.5 text-right">Avg proved</th>
                    <th className="px-3 py-2.5 text-right">Illusion gap</th>
                    <th className="w-36 px-3 py-2.5">Proved bar</th>
                    <th className="py-2.5 pl-3 text-right">Red flags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAECF0]">
                  {rows.map((row) => {
                    const gapSign = row.illusionGap > 0 ? `+${row.illusionGap}` : String(row.illusionGap);
                    const tone =
                      row.status === 'overconfident'
                        ? 'danger'
                        : row.status === 'proven'
                          ? 'success'
                          : 'warning';
                    return (
                      <tr key={row.topic}>
                        <td className="py-3.5 pr-4 font-medium text-[#101828]">{row.topic}</td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs text-[#667085] tabular-nums">
                          {row.count}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs text-[#344054] tabular-nums">
                          {row.avgClaimed}%
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-semibold text-[#101828] tabular-nums">
                          {row.avgProved}%
                        </td>
                        <td
                          className={`px-3 py-3.5 text-right font-mono text-xs font-semibold tabular-nums ${
                            row.status === 'overconfident'
                              ? 'text-[#B91C1C]'
                              : row.status === 'proven'
                                ? 'text-[#047857]'
                                : 'text-[#B45309]'
                          }`}
                        >
                          {gapSign} pts
                        </td>
                        <td className="px-3 py-3.5">
                          <ProgressBar percent={row.avgProved} label={`${row.topic} proved`} tone={tone} height={6} />
                        </td>
                        <td className="py-3.5 pl-3 text-right font-mono text-xs text-[#475467] tabular-nums">
                          {row.overconfidentStudents}/{row.count}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#101828]">
              Share your {sprint.courseCode} results anonymously
            </h3>
            <p className="text-sm text-[#475467]">
              Only topic titles, Claim %, and Prove % leave your sprint—no name, roll number, email, or notes are ever included.
            </p>

            {calibratedEntries.length === 0 ? (
              <div className="rounded-lg bg-[#F8FAFC] p-4 text-sm text-[#475467]">
                <p>No calibrated topics in {sprint.courseCode} yet. Run one Reality check first.</p>
                <button
                  type="button"
                  onClick={onOpenRealityCheck}
                  className="mt-3 inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF]"
                >
                  Open Reality check
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                <p className="font-mono text-xs text-[#667085] tabular-nums">
                  Ready to include {calibratedEntries.length} calibrated topic{calibratedEntries.length === 1 ? '' : 's'}.
                </p>
                <button
                  type="button"
                  onClick={handleSubmitMine}
                  className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
                >
                  Submit my {sprint.courseCode} results anonymously
                </button>

                <div className="border-t border-[#EAECF0] pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="my-anon-code" className="text-xs font-medium text-[#344054]">
                      Or copy share code for your teacher / WhatsApp group
                    </label>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="inline-flex min-h-[30px] cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Copy code'}
                    </button>
                  </div>
                  <textarea
                    id="my-anon-code"
                    readOnly
                    rows={3}
                    value={myShareCode}
                    onFocus={(e) => e.currentTarget.select()}
                    className="mt-2 w-full rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-2.5 font-mono text-[11px] text-[#344054]"
                  />
                </div>
              </>
            )}
          </section>

          <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#101828]">
              Import classmate anonymous codes
            </h3>
            <p className="text-sm text-[#475467]">
              Paste one or more <span className="font-mono text-xs text-[#101828]">SS1:…</span> codes (one per line) to merge student reality checks straight into the teacher table locally in this browser.
            </p>
            <textarea
              rows={6}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'SS1:eyJ2IjoxLCJjIjoiQ1MyMDEi…\nSS1:eyJ2IjoxLCJjIjoiQ1MyMDEi…'}
              aria-label="Paste anonymous SS1 share codes"
              className="w-full rounded-lg border border-[#D0D5DD] p-3 font-mono text-xs text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            />
            <button
              type="button"
              disabled={!importText.trim()}
              onClick={handleImportCodes}
              className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#101828] px-5 py-2 text-sm font-medium text-white hover:bg-[#1D2939] disabled:opacity-45"
            >
              Merge into class map
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

/* ================================================================== */
/* 6. Exam forecast calibration tracker                               */
/* ================================================================== */

interface ExamForecastViewProps {
  sprint: CourseSprint;
  forecasts: ExamForecastEntry[];
  onAddForecast: (entry: Omit<ExamForecastEntry, 'id'>) => void;
  onStartMock: () => void;
}

export function ExamForecastView({
  sprint,
  forecasts,
  onAddForecast,
  onStartMock,
}: ExamForecastViewProps) {
  const [label, setLabel] = useState('');
  const [predicted, setPredicted] = useState(75);
  const [actual, setActual] = useState(68);
  const [date, setDate] = useState(() => toLocalDateString());

  const chronological = useMemo(
    () => [...forecasts].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)),
    [forecasts],
  );

  const avgAbsGap = useMemo(() => {
    if (chronological.length === 0) return 0;
    const sum = chronological.reduce((acc, e) => acc + Math.abs(e.predictedPercent - e.actualPercent), 0);
    return Math.round(sum / chronological.length);
  }, [chronological]);

  const meanBias = useMemo(() => {
    if (chronological.length === 0) return 0;
    const sum = chronological.reduce((acc, e) => acc + (e.predictedPercent - e.actualPercent), 0);
    return Math.round(sum / chronological.length);
  }, [chronological]);

  const trendVerdict = useMemo(() => {
    if (chronological.length < 2) {
      return { text: 'Log 2+ tests to track trend', tone: 'text-[#667085]' };
    }
    const mid = Math.floor(chronological.length / 2);
    const early = chronological.slice(0, mid);
    const recent = chronological.slice(mid);
    const earlyErr =
      early.reduce((s, e) => s + Math.abs(e.predictedPercent - e.actualPercent), 0) / early.length;
    const recentErr =
      recent.reduce((s, e) => s + Math.abs(e.predictedPercent - e.actualPercent), 0) / recent.length;
    const diff = Math.round(earlyErr - recentErr);
    if (diff >= 3) {
      return { text: `Sharpening (−${diff} pts gap)`, tone: 'text-[#047857]' };
    }
    if (diff <= -3) {
      return { text: `Gap widening (+${Math.abs(diff)} pts)`, tone: 'text-[#B91C1C]' };
    }
    return {
      text: meanBias > 8 ? 'Steady · leans overconfident' : meanBias < -8 ? 'Steady · leans cautious' : 'Steady & well-calibrated',
      tone: Math.abs(meanBias) <= 8 ? 'text-[#047857]' : 'text-[#B45309]',
    };
  }, [chronological, meanBias]);

  const handleLogManual = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim() || `${sprint.courseCode} Practice Test`;
    const pred = Math.max(0, Math.min(100, Math.round(predicted)));
    const act = Math.max(0, Math.min(100, Math.round(actual)));
    onAddForecast({
      courseCode: sprint.courseCode,
      label: cleanLabel,
      predictedPercent: pred,
      actualPercent: act,
      errorDelta: pred - act,
      date: date || toLocalDateString(),
      source: 'manual',
    });
    setLabel('');
  };

  // Pure SVG coordinate mapping (no inline CSS styles)
  const chartW = 640;
  const chartH = 230;
  const padL = 42;
  const padR = 24;
  const padT = 18;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const points = chronological.map((entry, idx) => {
    const x =
      chronological.length === 1
        ? padL + plotW / 2
        : padL + (idx / (chronological.length - 1)) * plotW;
    const yPred = padT + ((100 - entry.predictedPercent) / 100) * plotH;
    const yAct = padT + ((100 - entry.actualPercent) / 100) * plotH;
    return { entry, x: Math.round(x), yPred: Math.round(yPred), yAct: Math.round(yAct) };
  });

  const predPolyline = points.map((p) => `${p.x},${p.yPred}`).join(' ');
  const actPolyline = points.map((p) => `${p.x},${p.yAct}`).join(' ');

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Exam forecast calibration
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Before grading every mock test, lock in your predicted marks. Track whether the gap between what you expect and what you actually score is shrinking.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartMock}
            className="inline-flex min-h-[42px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap"
          >
            Take predicted 10-Q mock
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
            <p className="text-xs text-[#667085]">Logged forecasts</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#101828] tabular-nums">
              {chronological.length}
            </p>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
            <p className="text-xs text-[#667085]">Average forecast gap</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#101828] tabular-nums">
              ±{avgAbsGap} pts
            </p>
          </div>
          <div className="rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
            <p className="text-xs text-[#667085]">Self-judgement trend</p>
            <p className={`mt-1.5 text-sm font-semibold tabular-nums ${trendVerdict.tone}`}>
              {trendVerdict.text}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#101828]">Predicted vs. actual marks (%)</h3>
          <div className="flex items-center gap-4 text-xs text-[#475467]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#1D4ED8]" />
              Predicted
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#047857]" />
              Actual
            </span>
          </div>
        </div>

        {points.length > 0 ? (
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              role="img"
              aria-label="Line chart comparing predicted exam percentage against actual exam percentage over time"
              className="h-auto w-full min-w-[460px]"
            >
              {[0, 25, 50, 75, 100].map((tick) => {
                const y = Math.round(padT + ((100 - tick) / 100) * plotH);
                return (
                  <g key={tick}>
                    <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="#EAECF0" strokeWidth="1" />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#667085"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {points.map((p) => (
                <line
                  key={`gap-${p.entry.id}`}
                  x1={p.x}
                  y1={p.yPred}
                  x2={p.x}
                  y2={p.yAct}
                  stroke={Math.abs(p.entry.errorDelta) > 10 ? '#DC2626' : '#98A2B3'}
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
              ))}

              {points.length >= 2 && (
                <>
                  <polyline
                    fill="none"
                    stroke="#1D4ED8"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    points={predPolyline}
                  />
                  <polyline
                    fill="none"
                    stroke="#047857"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    points={actPolyline}
                  />
                </>
              )}

              {points.map((p) => (
                <g key={p.entry.id}>
                  <circle cx={p.x} cy={p.yPred} r="5" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="1.5" />
                  <circle cx={p.x} cy={p.yAct} r="5" fill="#047857" stroke="#FFFFFF" strokeWidth="1.5" />
                  <text
                    x={p.x}
                    y={chartH - 12}
                    textAnchor="middle"
                    fill="#475467"
                    fontSize="10"
                    fontFamily="monospace"
                  >
                    {p.entry.date.slice(5)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-[#667085]">
            No forecasts logged yet. Complete a mock exam or add an offline test score below.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-5">
        <h3 className="text-sm font-semibold text-[#101828]">Log an external quiz or mid-sem forecast</h3>
        <form onSubmit={handleLogManual} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.6fr_0.8fr_0.8fr_0.9fr_auto] lg:items-end">
          <div>
            <label htmlFor="fc-label" className="mb-1 block text-xs font-medium text-[#475467]">
              Test label
            </label>
            <input
              id="fc-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={`${sprint.courseCode} Internal Quiz 2`}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828]"
            />
          </div>
          <div>
            <label htmlFor="fc-pred" className="mb-1 block text-xs font-medium text-[#475467]">
              Predicted %
            </label>
            <input
              id="fc-pred"
              type="number"
              min={0}
              max={100}
              value={predicted}
              onChange={(e) => setPredicted(Number(e.target.value))}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 font-mono text-sm text-[#101828]"
            />
          </div>
          <div>
            <label htmlFor="fc-act" className="mb-1 block text-xs font-medium text-[#475467]">
              Actual %
            </label>
            <input
              id="fc-act"
              type="number"
              min={0}
              max={100}
              value={actual}
              onChange={(e) => setActual(Number(e.target.value))}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 font-mono text-sm text-[#101828]"
            />
          </div>
          <div>
            <label htmlFor="fc-date" className="mb-1 block text-xs font-medium text-[#475467]">
              Date
            </label>
            <input
              id="fc-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 font-mono text-xs text-[#101828]"
            />
          </div>
          <button
            type="submit"
            className="min-h-[40px] cursor-pointer rounded-lg bg-[#101828] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D2939] whitespace-nowrap"
          >
            Add entry
          </button>
        </form>

        {chronological.length > 0 && (
          <div className="overflow-x-auto border-t border-[#EAECF0] pt-4">
            <table className="w-full min-w-[560px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#EAECF0] text-xs font-medium text-[#667085]">
                  <th className="py-2 pr-4">Test</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Predicted</th>
                  <th className="px-3 py-2 text-right">Actual</th>
                  <th className="px-3 py-2 text-right">Gap</th>
                  <th className="py-2 pl-3 text-right">Lucky guesses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {[...chronological].reverse().map((row) => {
                  const delta = row.predictedPercent - row.actualPercent;
                  return (
                    <tr key={row.id}>
                      <td className="py-3 pr-4 font-medium text-[#101828]">{row.label}</td>
                      <td className="px-3 py-3 font-mono text-xs text-[#667085] tabular-nums">{row.date}</td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-[#1D4ED8] tabular-nums">
                        {row.predictedPercent}%
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs font-semibold text-[#047857] tabular-nums">
                        {row.actualPercent}%
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                          Math.abs(delta) <= 8
                            ? 'text-[#047857]'
                            : delta > 8
                              ? 'text-[#B91C1C]'
                              : 'text-[#B45309]'
                        }`}
                      >
                        {delta > 0 ? `+${delta}` : delta} pts
                      </td>
                      <td className="py-3 pl-3 text-right font-mono text-xs text-[#475467] tabular-nums">
                        {typeof row.luckyGuesses === 'number' ? row.luckyGuesses : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
