import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { evaluateWhyReason } from '../../data/antiIllusionData';
import {
  buildOffline48HourPlan,
  buildOfflineMockExam,
  computeOfflineSkipImpact,
} from '../../data/suiteDemoData';
import type {
  CourseSprint,
  Difficulty,
  ExamForecastEntry,
  Mock48HourPlan,
  MockExamQuestion,
  QuizMissDetail,
  SkipImpactResult,
  SprintStats,
} from '../../types';
import {
  analyzeSkipImpactWithGemini,
  ApiClientError,
  generateMockExamWithGemini,
  generateMockPlanWithGemini,
} from '../../utils/api';
import { formatFullDate, formatHours, toLocalDateString } from '../../utils/scheduler';
import { ProgressBar } from '../ReadinessRing';

interface MockExamViewProps {
  sprint: CourseSprint;
  forecastsCount?: number;
  onRecordMisses: (items: Array<{ moduleId: string; miss: QuizMissDetail }>) => void;
  onSaveForecast?: (entry: Omit<ExamForecastEntry, 'id'>) => void;
  onOpenForecastHistory?: () => void;
}

const DIFFICULTIES: Difficulty[] = ['Easy', 'Medium', 'Hard'];

function heatmapCellClass(accuracy: number | null): string {
  if (accuracy === null) return 'bg-[#F8FAFC] text-[#98A2B3]';
  if (accuracy >= 80) return 'bg-[#ECFDF3] text-[#047857] font-semibold';
  if (accuracy >= 50) return 'bg-[#FFFAEB] text-[#B45309] font-semibold';
  return 'bg-[#FEF2F2] text-[#B91C1C] font-semibold';
}

export function MockExamView({
  sprint,
  forecastsCount = 0,
  onRecordMisses,
  onSaveForecast,
  onOpenForecastHistory,
}: MockExamViewProps) {
  const [questions, setQuestions] = useState<MockExamQuestion[]>([]);
  const [source, setSource] = useState<'gemini' | 'offline' | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [predictedPercent, setPredictedPercent] = useState(70);
  const [forecastLocked, setForecastLocked] = useState(false);
  const [whyStrict, setWhyStrict] = useState(true);

  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [mcqReasons, setMcqReasons] = useState<Record<string, string>>({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [shortGrades, setShortGrades] = useState<Record<string, boolean>>({});
  const [revealedShorts, setRevealedShorts] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);

  const [hoursBudget, setHoursBudget] = useState(12);
  const [plan, setPlan] = useState<Mock48HourPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const resetAttempt = (nextQs: MockExamQuestion[], nextSource: 'gemini' | 'offline') => {
    setQuestions(nextQs);
    setSource(nextSource);
    setMcqAnswers({});
    setMcqReasons({});
    setShortAnswers({});
    setShortGrades({});
    setRevealedShorts({});
    setForecastLocked(false);
    setSubmitted(false);
    setPlan(null);
    setPlanError(null);
    setErrorMsg(null);
  };

  const handleGenerateLive = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await generateMockExamWithGemini({
        courseTitle: sprint.courseTitle,
        modules: sprint.modules.map((m) => ({
          id: m.id,
          title: m.title,
          priority: m.priority,
          masteryScore: m.masteryScore,
          difficulty: m.difficulty,
        })),
      });
      resetAttempt(res.questions, 'gemini');
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Could not generate a live mock exam right now. Retry or load the instant offline mock.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleLoadOffline = () => {
    resetAttempt(buildOfflineMockExam(sprint), 'offline');
  };

  const getQuestionStatus = (q: MockExamQuestion): 'solid' | 'lucky_guess' | 'missed' => {
    if (q.type === 'mcq') {
      const optionRight = mcqAnswers[q.id] === q.correctIndex;
      if (!optionRight) return 'missed';
      if (!whyStrict) return 'solid';
      return evaluateWhyReason({
        optionCorrect: true,
        reason: mcqReasons[q.id] ?? '',
        correctOptionText: q.options[q.correctIndex] ?? '',
        explanation: q.explanation,
      }).status;
    }
    return shortGrades[q.id] ? 'solid' : 'missed';
  };

  const isCorrect = (q: MockExamQuestion): boolean => getQuestionStatus(q) === 'solid';

  const answeredCount = questions.reduce((acc, q) => {
    if (q.type === 'mcq') return acc + (mcqAnswers[q.id] !== undefined ? 1 : 0);
    return acc + (shortGrades[q.id] !== undefined ? 1 : 0);
  }, 0);

  const breakdown = useMemo(() => {
    const byModule = new Map<
      string,
      {
        moduleTitle: string;
        correct: number;
        total: number;
        cells: Record<Difficulty, { correct: number; total: number }>;
      }
    >();

    for (const q of questions) {
      const key = q.moduleTitle;
      const entry = byModule.get(key) ?? {
        moduleTitle: q.moduleTitle,
        correct: 0,
        total: 0,
        cells: {
          Easy: { correct: 0, total: 0 },
          Medium: { correct: 0, total: 0 },
          Hard: { correct: 0, total: 0 },
        },
      };
      let ok = false;
      if (q.type === 'mcq') {
        const rightOpt = mcqAnswers[q.id] === q.correctIndex;
        ok = rightOpt
          ? !whyStrict ||
            evaluateWhyReason({
              optionCorrect: true,
              reason: mcqReasons[q.id] ?? '',
              correctOptionText: q.options[q.correctIndex] ?? '',
              explanation: q.explanation,
            }).status === 'solid'
          : false;
      } else {
        ok = Boolean(shortGrades[q.id]);
      }
      entry.total += 1;
      if (ok) entry.correct += 1;
      const diff: Difficulty = DIFFICULTIES.includes(q.difficulty) ? q.difficulty : 'Medium';
      entry.cells[diff].total += 1;
      if (ok) entry.cells[diff].correct += 1;
      byModule.set(key, entry);
    }

    return Array.from(byModule.values())
      .map((row) => ({
        ...row,
        accuracy: row.total > 0 ? Math.round((row.correct / row.total) * 100) : 0,
      }))
      .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);
  }, [questions, mcqAnswers, mcqReasons, shortGrades, whyStrict]);

  const totalCorrect = questions.filter((q) => getQuestionStatus(q) === 'solid').length;
  const luckyGuessCount = questions.filter((q) => getQuestionStatus(q) === 'lucky_guess').length;
  const rawOptionHits = totalCorrect + luckyGuessCount;
  const totalPct = questions.length > 0 ? Math.round((totalCorrect / questions.length) * 100) : 0;
  const forecastDelta = predictedPercent - totalPct;

  const handleSubmitMock = () => {
    setSubmitted(true);
    setForecastLocked(true);
    const misses: Array<{ moduleId: string; miss: QuizMissDetail }> = [];
    for (const q of questions) {
      const status = getQuestionStatus(q);
      if (status === 'solid') continue;
      const matchedMod =
        sprint.modules.find((m) => m.id === q.moduleId) ??
        sprint.modules.find((m) => m.title.toLowerCase() === q.moduleTitle.toLowerCase()) ??
        sprint.modules[0];
      if (!matchedMod) continue;
      const pickedIdx = mcqAnswers[q.id];
      const userAttempt =
        q.type === 'mcq'
          ? status === 'lucky_guess'
            ? `Lucky guess (${q.options[q.correctIndex] ?? ''}) — why: ${mcqReasons[q.id]?.trim() || 'none given'}`
            : pickedIdx !== undefined
              ? (q.options[pickedIdx] ?? 'Unanswered')
              : 'Unanswered'
          : (shortAnswers[q.id]?.trim() || 'Marked missed during self-check');
      misses.push({
        moduleId: matchedMod.id,
        miss: {
          questionId: q.id,
          prompt: q.prompt,
          correctSummary: q.type === 'mcq' ? (q.options[q.correctIndex] ?? q.explanation) : q.modelAnswer,
          explanation: q.explanation,
          userAttempt,
        },
      });
    }
    if (misses.length > 0) {
      onRecordMisses(misses);
    }
    if (onSaveForecast && questions.length > 0) {
      onSaveForecast({
        courseCode: sprint.courseCode,
        label: `${sprint.courseCode} ${source === 'gemini' ? 'Live' : 'Offline'} ${questions.length}-Q Mock`,
        predictedPercent,
        actualPercent: totalPct,
        errorDelta: predictedPercent - totalPct,
        luckyGuesses: luckyGuessCount,
        date: toLocalDateString(),
        source: 'mock',
      });
    }
  };

  const handleBuildLivePlan = async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      const next = await generateMockPlanWithGemini({
        courseTitle: sprint.courseTitle,
        hoursBudget,
        results: breakdown.map((b) => ({
          moduleTitle: b.moduleTitle,
          correct: b.correct,
          total: b.total,
          accuracy: b.accuracy,
        })),
      });
      setPlan(next);
    } catch (err) {
      setPlanError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to generate the live 48-hour plan. Use the instant offline plan instead.',
      );
    } finally {
      setPlanLoading(false);
    }
  };

  const handleBuildOfflinePlan = () => {
    setPlanError(null);
    setPlan(
      buildOffline48HourPlan(
        breakdown.map((b) => ({ moduleTitle: b.moduleTitle, accuracy: b.accuracy, total: b.total })),
        hoursBudget,
      ),
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              10-question weighted mock exam &amp; weakness heatmap
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#475467]">
              Samples high-priority and low-mastery modules from {sprint.courseCode}, plots your Topic × Difficulty accuracy matrix, sends misses to your Mistake Notebook, and outputs a Last 48-Hour Focus Plan.
            </p>
          </div>
          {questions.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQuestions([]);
                setSubmitted(false);
                setPlan(null);
              }}
              className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset paper
            </button>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={handleGenerateLive}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Authoring 10-question mock…
              </>
            ) : (
              <>
                Generate live 10-Q mock
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleLoadOffline}
            className="inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border border-[#D0D5DD] bg-white px-4 py-2.5 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
          >
            Load instant offline mock
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>

      {questions.length > 0 && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAECF0] px-6 py-4">
            <p className="text-xs font-medium text-[#667085] tabular-nums">
              {source === 'gemini' ? 'Generated with Gemini' : 'Offline course paper'} · {questions.length} questions · {answeredCount} completed
            </p>
            {submitted ? (
              <p className="font-mono text-sm font-semibold text-[#101828] tabular-nums">
                Solid: {totalCorrect}/{questions.length} ({totalPct}%)
                {luckyGuessCount > 0 ? ` · ${luckyGuessCount} lucky guess${luckyGuessCount === 1 ? '' : 'es'}` : ''}
              </p>
            ) : (
              onOpenForecastHistory && (
                <button
                  type="button"
                  onClick={onOpenForecastHistory}
                  className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline tabular-nums"
                >
                  Forecast history ({forecastsCount})
                </button>
              )
            )}
          </header>

          {!submitted && (
            <div className="flex flex-col gap-4 border-b border-[#EAECF0] bg-[#F8FAFC] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-3">
                  <label htmlFor="mock-forecast-slider" className="text-xs font-semibold text-[#101828]">
                    Exam forecast — predict your score before grading:
                  </label>
                  <span className="font-mono text-sm font-semibold text-[#1D4ED8] tabular-nums">
                    {predictedPercent}%
                  </span>
                </div>
                <input
                  id="mock-forecast-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={forecastLocked}
                  value={predictedPercent}
                  onChange={(e) => setPredictedPercent(Number(e.target.value))}
                  className="w-full max-w-sm accent-[#1D4ED8] disabled:opacity-60"
                />
                <label className="mt-1 flex cursor-pointer items-center gap-2 text-xs text-[#475467]">
                  <input
                    type="checkbox"
                    checked={whyStrict}
                    onChange={(e) => setWhyStrict(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[#D0D5DD] accent-[#1D4ED8]"
                  />
                  Catch lucky guesses (require a 1-line “why” on MCQs)
                </label>
              </div>
              <button
                type="button"
                onClick={() => setForecastLocked((prev) => !prev)}
                className={`inline-flex min-h-[38px] shrink-0 cursor-pointer items-center rounded-lg border px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                  forecastLocked
                    ? 'border-[#047857] bg-[#ECFDF3] text-[#047857]'
                    : 'border-[#D0D5DD] bg-white text-[#344054] hover:bg-slate-50'
                }`}
              >
                {forecastLocked ? `Forecast locked (${predictedPercent}%) · Edit` : 'Lock forecast'}
              </button>
            </div>
          )}

          <ol className="divide-y divide-[#EAECF0]">
            {questions.map((q, idx) => {
              const userMcq = mcqAnswers[q.id];
              const shortGrade = shortGrades[q.id];
              const ok = isCorrect(q);
              const qStatus = getQuestionStatus(q);
              const isLucky = qStatus === 'lucky_guess';
              return (
                <li key={q.id} className="p-6">
                  <p className="text-xs font-medium text-[#667085] tabular-nums">
                    Q{idx + 1} · {q.moduleTitle} ·{' '}
                    <span
                      className={
                        q.difficulty === 'Hard'
                          ? 'text-[#B91C1C]'
                          : q.difficulty === 'Medium'
                            ? 'text-[#B45309]'
                            : 'text-[#047857]'
                      }
                    >
                      {q.difficulty}
                    </span>{' '}
                    · {q.type === 'mcq' ? 'MCQ' : 'Short application'}
                  </p>
                  <p className="mt-2 text-[15px] font-medium leading-relaxed text-[#101828]">{q.prompt}</p>

                  {q.type === 'mcq' ? (
                    <div className="mt-3.5 grid gap-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = userMcq === optIdx;
                        const isAnswer = optIdx === q.correctIndex;
                        let cls = 'border-[#D0D5DD] bg-white text-[#344054] hover:border-[#98A2B3]';
                        if (submitted) {
                          if (isAnswer && isLucky) cls = 'border-[#D97706] bg-[#FFFAEB] text-[#92400E] font-medium';
                          else if (isAnswer) cls = 'border-[#047857] bg-[#ECFDF3] text-[#065F46] font-medium';
                          else if (selected) cls = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
                        } else if (selected) {
                          cls = 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A] font-medium';
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={submitted}
                            onClick={() => setMcqAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                            className={`flex min-h-[42px] w-full cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors disabled:cursor-default ${cls}`}
                          >
                            <span className="font-mono text-xs pt-0.5 shrink-0">
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <span className="flex-1">{opt}</span>
                          </button>
                        );
                      })}
                      {whyStrict && (userMcq !== undefined || submitted) && (
                        <input
                          type="text"
                          disabled={submitted}
                          value={mcqReasons[q.id] ?? ''}
                          onChange={(e) =>
                            setMcqReasons((prev) => ({ ...prev, [q.id]: e.target.value }))
                          }
                          aria-label={`One-line reason for question ${idx + 1}`}
                          placeholder="Your 1-line why (blank or wrong = counted as lucky guess)…"
                          className="mt-1 min-h-[38px] w-full rounded-lg border border-[#D0D5DD] bg-[#F8FAFC] px-3 py-1.5 text-xs text-[#101828] placeholder:text-[#667085] focus:bg-white focus-visible:outline-2 focus-visible:outline-[#1D4ED8] disabled:opacity-80"
                        />
                      )}
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <textarea
                        rows={2}
                        disabled={submitted}
                        value={shortAnswers[q.id] ?? ''}
                        onChange={(e) => setShortAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                        placeholder="Jot your steps, precondition, or final bound, then check against the key points below…"
                        className="w-full rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8] disabled:bg-[#F9FAFB]"
                      />
                      {!submitted && !shortAnswers[q.id]?.trim() && shortGrade === undefined && !revealedShorts[q.id] && (
                        <button
                          type="button"
                          onClick={() => setRevealedShorts((prev) => ({ ...prev, [q.id]: true }))}
                          className="cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
                        >
                          Reveal model answer to self-check
                        </button>
                      )}
                      {(shortAnswers[q.id]?.trim() || shortGrade !== undefined || revealedShorts[q.id] || submitted) && (
                        <div className="rounded-lg bg-[#F8FAFC] p-3.5 text-xs leading-relaxed text-[#344054]">
                          <p className="font-semibold text-[#101828]">Model answer</p>
                          <p className="mt-1">{q.modelAnswer}</p>
                          {q.expectedPoints.length > 0 && (
                            <p className="mt-1.5 text-[#667085]">
                              Key points: {q.expectedPoints.join(' · ')}
                            </p>
                          )}
                          {!submitted && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setShortGrades((prev) => ({ ...prev, [q.id]: true }))}
                                className={`min-h-[34px] cursor-pointer rounded-md border px-3 py-1 font-medium ${
                                  shortGrade === true
                                    ? 'border-[#047857] bg-[#ECFDF3] text-[#047857]'
                                    : 'border-[#D0D5DD] bg-white text-[#344054]'
                                }`}
                              >
                                Got it right
                              </button>
                              <button
                                type="button"
                                onClick={() => setShortGrades((prev) => ({ ...prev, [q.id]: false }))}
                                className={`min-h-[34px] cursor-pointer rounded-md border px-3 py-1 font-medium ${
                                  shortGrade === false
                                    ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                                    : 'border-[#D0D5DD] bg-white text-[#344054]'
                                }`}
                              >
                                Missed / partial
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {submitted && (
                    <div className="mt-3 flex items-start gap-2 text-[13px] leading-relaxed text-[#344054]">
                      {ok ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" />
                      ) : isLucky ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
                      ) : (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                      )}
                      <span>
                        {isLucky && (
                          <strong className="mr-1.5 font-semibold text-[#B45309]">
                            Lucky guess (0 pts — weak or missing “why”):
                          </strong>
                        )}
                        {q.explanation}
                      </span>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>

          {!submitted && (
            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECF0] px-6 py-4">
              <p className="text-xs text-[#667085] tabular-nums">
                {answeredCount} of {questions.length} answered / self-checked (unanswered count as missed).
              </p>
              <button
                type="button"
                onClick={handleSubmitMock}
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF]"
              >
                Grade mock &amp; show heatmap
                <ArrowRight className="h-4 w-4" />
              </button>
            </footer>
          )}
        </section>
      )}

      {submitted && breakdown.length > 0 && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
          <div className="grid gap-3 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4 sm:grid-cols-4 sm:items-center">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#667085]">Predicted</p>
              <p className="mt-0.5 font-mono text-xl font-semibold text-[#1D4ED8] tabular-nums">
                {predictedPercent}%
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#667085]">Actual solid</p>
              <p className="mt-0.5 font-mono text-xl font-semibold text-[#101828] tabular-nums">
                {totalPct}%
              </p>
              {whyStrict && luckyGuessCount > 0 && (
                <p className="text-[11px] text-[#B45309] tabular-nums">
                  Raw picks {rawOptionHits}/{questions.length} · {luckyGuessCount} lucky
                </p>
              )}
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-[#667085]">Forecast gap</p>
              <p
                className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                  Math.abs(forecastDelta) <= 8
                    ? 'text-[#047857]'
                    : forecastDelta > 8
                      ? 'text-[#B91C1C]'
                      : 'text-[#B45309]'
                }`}
              >
                {forecastDelta > 0
                  ? `+${forecastDelta} pts overconfident`
                  : forecastDelta < 0
                    ? `${forecastDelta} pts underconfident`
                    : 'Exact match (0 pts)'}
              </p>
            </div>
            <div className="sm:text-right">
              {onOpenForecastHistory && (
                <button
                  type="button"
                  onClick={onOpenForecastHistory}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
                >
                  View forecast trend
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-medium text-[#667085]">Topic × difficulty weakness heatmap</p>
              <p className="mt-1 font-mono text-3xl font-medium text-[#101828] tabular-nums">
                {totalPct}% ({totalCorrect}/{questions.length})
              </p>
            </div>
            <div className="w-full sm:w-64">
              <ProgressBar
                percent={totalPct}
                label="Mock exam score"
                tone={totalPct >= 80 ? 'success' : totalPct >= 50 ? 'warning' : 'danger'}
                height={8}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#EAECF0] text-xs font-medium text-[#667085]">
                  <th className="py-2.5 pr-4">Module</th>
                  <th className="px-3 py-2.5 text-center">Easy</th>
                  <th className="px-3 py-2.5 text-center">Medium</th>
                  <th className="px-3 py-2.5 text-center">Hard</th>
                  <th className="py-2.5 pl-4 text-right">Overall</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {breakdown.map((row) => (
                  <tr key={row.moduleTitle}>
                    <td className="py-3 pr-4 font-medium text-[#101828]">{row.moduleTitle}</td>
                    {DIFFICULTIES.map((d) => {
                      const cell = row.cells[d];
                      const pct = cell.total > 0 ? Math.round((cell.correct / cell.total) * 100) : null;
                      return (
                        <td key={d} className="px-2 py-2 text-center">
                          <span
                            className={`inline-block w-20 rounded-md px-2 py-1 font-mono text-xs tabular-nums ${heatmapCellClass(pct)}`}
                          >
                            {pct === null ? '—' : `${pct}% (${cell.correct}/${cell.total})`}
                          </span>
                        </td>
                      );
                    })}
                    <td className="py-3 pl-4 text-right font-mono text-xs font-semibold text-[#101828] tabular-nums">
                      {row.accuracy}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="border-t border-[#EAECF0] pt-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-[#101828]">Last 48-hour focus plan</h3>
                <p className="mt-0.5 text-xs text-[#667085]">
                  Allocate your remaining pre-exam hours strictly toward the weakest heatmap rows.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="flex items-center gap-2 text-xs text-[#475467]">
                  Hours left
                  <input
                    type="number"
                    min={2}
                    max={36}
                    step={1}
                    value={hoursBudget}
                    onChange={(e) => setHoursBudget(Math.max(2, Math.min(36, Number(e.target.value) || 8)))}
                    className="min-h-[38px] w-16 rounded-lg border border-[#D0D5DD] px-2.5 py-1 font-mono text-sm text-[#101828] tabular-nums"
                  />
                </label>
                <button
                  type="button"
                  disabled={planLoading}
                  onClick={handleBuildLivePlan}
                  className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap"
                >
                  {planLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Generate with Gemini
                </button>
                <button
                  type="button"
                  onClick={handleBuildOfflinePlan}
                  className="min-h-[38px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
                >
                  Instant plan
                </button>
              </div>
            </div>

            {planError && (
              <p role="alert" className="mt-3 text-xs font-medium text-[#B91C1C]">
                {planError}
              </p>
            )}

            {plan && (
              <div className="mt-5 space-y-4">
                <p className="text-sm text-[#344054]">{plan.summary}</p>
                <ul className="divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
                  {plan.slots.map((slot, i) => (
                    <li key={i} className="flex flex-col gap-1.5 p-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#667085] tabular-nums">
                          {slot.window} ·{' '}
                          <span
                            className={
                              slot.priority === 'High'
                                ? 'text-[#B91C1C]'
                                : slot.priority === 'Medium'
                                  ? 'text-[#B45309]'
                                  : 'text-[#047857]'
                            }
                          >
                            {slot.priority}
                          </span>
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-[#101828]">{slot.moduleTitle}</p>
                        <p className="mt-1 text-[13px] text-[#475467]">{slot.focus}</p>
                      </div>
                      <span className="font-mono text-xs font-medium text-[#101828] shrink-0 tabular-nums">
                        {formatHours(slot.hours)} hrs
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="rounded-lg bg-[#F8FAFC] px-4 py-3 text-[13px] text-[#344054]">
                  <span className="font-semibold text-[#101828]">Exam-day rule:</span> {plan.examDayTip}
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

interface SkipSimulatorViewProps {
  sprint: CourseSprint;
  stats: SprintStats;
  onOpenSchedule: () => void;
}

function riskToneClass(risk: SkipImpactResult['riskLevel']): { box: string; text: string } {
  if (risk === 'Critical' || risk === 'High') {
    return { box: 'border-[#FECACA] bg-[#FEF2F2]', text: 'text-[#B91C1C]' };
  }
  if (risk === 'Medium') {
    return { box: 'border-[#FDE68A] bg-[#FFFAEB]', text: 'text-[#B45309]' };
  }
  return { box: 'border-[#A7F3D0] bg-[#ECFDF3]', text: 'text-[#047857]' };
}

export function SkipSimulatorView({ sprint, stats, onOpenSchedule }: SkipSimulatorViewProps) {
  const remainingModules = useMemo(() => sprint.modules.filter((m) => !m.completed), [sprint.modules]);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    remainingModules.length > 0 ? [remainingModules[remainingModules.length - 1].id] : [],
  );
  const [result, setResult] = useState<SkipImpactResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedModules = useMemo(
    () => remainingModules.filter((m) => selectedIds.includes(m.id)),
    [remainingModules, selectedIds],
  );
  const previewHours = selectedModules.reduce((sum, m) => sum + m.estimatedHours, 0);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setResult(null);
  };

  const handleAnalyzeLive = async () => {
    if (selectedModules.length === 0) {
      setErrorMsg('Select at least one remaining module to simulate skipping.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await analyzeSkipImpactWithGemini({
        deadline: sprint.examDate,
        currentReadiness: stats.readinessPercent,
        remainingHours: stats.remainingHours,
        selectedModules: selectedModules.map((m) => ({
          title: m.title,
          estimatedHours: m.estimatedHours,
          priority: m.priority,
          difficulty: m.difficulty,
          masteryScore: m.masteryScore,
        })),
        allRemainingModules: remainingModules.map((m) => ({
          title: m.title,
          estimatedHours: m.estimatedHours,
          priority: m.priority,
          difficulty: m.difficulty,
          masteryScore: m.masteryScore,
        })),
      });
      setResult(res);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : 'Live skip-impact request failed. Retry or run the instant offline calculation.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleAnalyzeOffline = () => {
    if (selectedModules.length === 0) {
      setErrorMsg('Select at least one remaining module to simulate skipping.');
      return;
    }
    setErrorMsg(null);
    setResult(
      computeOfflineSkipImpact({
        currentReadiness: stats.readinessPercent,
        selectedModules,
        allRemainingModules: remainingModules,
      }),
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
          “What if I skip this?” impact simulator
        </h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
          Check the modules you are thinking of dropping before {formatFullDate(sprint.examDate)} to see the honest readiness drop, hours freed, and a smarter partial-credit alternative. Nothing is deleted from your sprint.
        </p>

        {remainingModules.length === 0 ? (
          <p className="mt-5 rounded-lg bg-[#ECFDF3] px-4 py-3 text-sm text-[#065F46]">
            Every module in {sprint.courseCode} is already marked complete—nothing needs to be skipped.
          </p>
        ) : (
          <>
            <ul className="mt-5 divide-y divide-[#EAECF0] rounded-lg border border-[#EAECF0]">
              {remainingModules.map((mod) => {
                const checked = selectedIds.includes(mod.id);
                return (
                  <li key={mod.id}>
                    <button
                      type="button"
                      onClick={() => toggleId(mod.id)}
                      aria-pressed={checked}
                      className={`flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors ${
                        checked ? 'bg-[#EFF6FF]' : 'bg-white hover:bg-[#F9FAFB]'
                      }`}
                    >
                      <span
                        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border ${
                          checked ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white' : 'border-[#98A2B3] bg-white'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[#101828]">{mod.title}</p>
                        <p className="text-xs text-[#667085] tabular-nums">
                          {mod.unit} · Priority {mod.priority}/100 · {mod.difficulty}
                          {mod.masteryScore !== null ? ` · Mastery ${mod.masteryScore}%` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-xs font-medium text-[#344054] shrink-0 tabular-nums">
                        {formatHours(mod.estimatedHours)} hrs
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[#475467] tabular-nums">
                Selected: <span className="font-semibold text-[#101828]">{selectedModules.length}</span> module(s) · Frees{' '}
                <span className="font-mono font-semibold text-[#101828]">{formatHours(previewHours)} hrs</span> out of{' '}
                {formatHours(stats.remainingHours)} hrs remaining
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={loading || selectedModules.length === 0}
                  onClick={handleAnalyzeLive}
                  className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-55 whitespace-nowrap"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Analyze with Gemini
                </button>
                <button
                  type="button"
                  disabled={loading || selectedModules.length === 0}
                  onClick={handleAnalyzeOffline}
                  className="min-h-[42px] cursor-pointer rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 disabled:opacity-55 whitespace-nowrap"
                >
                  Instant offline calc
                </button>
              </div>
            </div>
          </>
        )}

        {errorMsg && (
          <p role="alert" className="mt-4 text-xs font-medium text-[#B91C1C]">
            {errorMsg}
          </p>
        )}
      </section>

      {result && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8 space-y-6">
          <div className={`flex flex-col gap-2 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between ${riskToneClass(result.riskLevel).box}`}>
            <div>
              <p className={`text-xs font-semibold uppercase tracking-wide ${riskToneClass(result.riskLevel).text}`}>
                Risk level: {result.riskLevel} · {result.source === 'gemini' ? 'Gemini assessment' : 'Offline estimate'}
              </p>
              <p className="mt-1 text-sm text-[#101828]">{result.riskExplanation}</p>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-5 border-b border-[#EAECF0] pb-6 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-[#667085]">Projected readiness</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-[#101828] tabular-nums">
                {result.newReadiness}%
              </dd>
              <div className="mt-2">
                <ProgressBar
                  percent={result.newReadiness}
                  label="Projected readiness after skipping"
                  tone={result.riskLevel === 'Low' ? 'success' : result.riskLevel === 'Medium' ? 'warning' : 'danger'}
                  height={6}
                />
              </div>
            </div>
            <div>
              <dt className="text-xs text-[#667085]">Readiness drop</dt>
              <dd className={`mt-1 font-mono text-2xl font-medium tabular-nums ${riskToneClass(result.riskLevel).text}`}>
                −{result.readinessDrop} pts
              </dd>
              <p className="mt-1 text-xs text-[#667085] tabular-nums">From current {stats.readinessPercent}%</p>
            </div>
            <div>
              <dt className="text-xs text-[#667085]">Study hours freed</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-[#1D4ED8] tabular-nums">
                +{formatHours(result.hoursFreed)} hrs
              </dd>
              <button
                type="button"
                onClick={onOpenSchedule}
                className="mt-1 cursor-pointer text-xs font-medium text-[#1D4ED8] hover:underline"
              >
                Adjust hours in Schedule
              </button>
            </div>
          </dl>

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-[#101828]">Direct recommendation</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#344054]">{result.recommendation}</p>
              {result.affectedHighPriorityTopics.length > 0 && (
                <div className="mt-4">
                  <p className="text-xs font-medium text-[#667085]">High-priority topics affected</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-[#344054]">
                    {result.affectedHighPriorityTopics.map((topic, i) => (
                      <li key={i}>{topic}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="rounded-lg bg-[#F8FAFC] p-5">
              <p className="text-xs font-medium text-[#1D4ED8]">Smarter alternative</p>
              <h3 className="mt-1 text-sm font-semibold text-[#101828]">{result.smarterAlternative.action}</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-[#344054]">
                {result.smarterAlternative.suggestedTimeAllocation}
              </p>
              {result.smarterAlternative.modulesToKeepLight.length > 0 && (
                <p className="mt-3 text-xs text-[#475467]">
                  <span className="font-semibold text-[#101828]">Keep light:</span>{' '}
                  {result.smarterAlternative.modulesToKeepLight.join(' · ')}
                </p>
              )}
            </div>
          </div>

          <p className="border-t border-[#EAECF0] pt-4 text-sm text-[#475467]">{result.motivationalNote}</p>
        </section>
      )}
    </div>
  );
}

export { ConflictResolverView as OverlapResolverView } from './ConflictResolverView';
