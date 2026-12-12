import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MinusCircle,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { evaluateWhyReason, type WhyVerdict } from '../data/antiIllusionData';
import type { QuizMissDetail, QuizQuestion } from '../types';
import { ApiClientError, runStudentToolWithGemini } from '../utils/api';
import { ProgressBar } from './ReadinessRing';

interface RecallQuizProps {
  questions: QuizQuestion[];
  previousBest: number | null;
  isRegenerating: boolean;
  onComplete: (scorePercent: number, misses: QuizMissDetail[]) => void;
  onRegenerateQuiz: () => void;
  onNextModule?: () => void;
}

interface AnswerRecord {
  questionId: string;
  selectedIndex?: number;
  writtenAnswer?: string;
  whyReason?: string;
  whyNote?: string;
  points: number; // 0, 0.5, or 1
  label: 'Correct' | 'Lucky guess' | 'Partial' | 'Missed';
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export function RecallQuiz({
  questions,
  previousBest,
  isRegenerating,
  onComplete,
  onRegenerateQuiz,
  onNextModule,
}: RecallQuizProps) {
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [whyReason, setWhyReason] = useState('');
  const [whyVerdict, setWhyVerdict] = useState<WhyVerdict | null>(null);
  const [verifyingWhy, setVerifyingWhy] = useState(false);
  const [whyAiError, setWhyAiError] = useState<string | null>(null);
  const [writtenAnswer, setWrittenAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [records, setRecords] = useState<AnswerRecord[]>([]);
  const [finished, setFinished] = useState(false);

  const current = questions[currentIdx];

  const matchedTerms = useMemo(() => {
    if (!current || current.type !== 'short' || !revealed) return [];
    const lower = writtenAnswer.toLowerCase();
    return current.expectedPoints.filter((pt) => {
      const tokens = pt
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      return tokens.length > 0 && tokens.some((tok) => lower.includes(tok));
    });
  }, [current, revealed, writtenAnswer]);

  const earnedPoints = records.reduce((sum, r) => sum + r.points, 0);
  const finalPercent = questions.length > 0 ? Math.round((earnedPoints / questions.length) * 100) : 0;

  if (questions.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-[#475467]">
        No quiz questions are available for this module yet. Try regenerating the study guide.
      </div>
    );
  }

  const resetQuestionState = () => {
    setSelectedOption(null);
    setWhyReason('');
    setWhyVerdict(null);
    setVerifyingWhy(false);
    setWhyAiError(null);
    setWrittenAnswer('');
    setRevealed(false);
  };

  const handleRestart = () => {
    setCurrentIdx(0);
    resetQuestionState();
    setRecords([]);
    setFinished(false);
  };

  const advanceWithRecord = (nextRecord: AnswerRecord) => {
    const updated = [...records, nextRecord];
    setRecords(updated);
    if (currentIdx + 1 >= questions.length) {
      const total = updated.reduce((sum, r) => sum + r.points, 0);
      const pct = Math.round((total / questions.length) * 100);
      const misses: QuizMissDetail[] = [];
      updated.forEach((rec, i) => {
        if (rec.points < 1) {
          const q = questions[i];
          if (!q) return;
          const pickedText =
            q.type === 'mcq' && typeof rec.selectedIndex === 'number'
              ? (q.options[rec.selectedIndex] ?? '')
              : '';
          misses.push({
            questionId: q.id,
            prompt: q.prompt,
            correctSummary: q.type === 'mcq' ? (q.options[q.correctIndex] ?? '') : q.modelAnswer,
            explanation: q.explanation,
            userAttempt:
              q.type === 'mcq'
                ? rec.label === 'Lucky guess'
                  ? `Lucky guess (${pickedText}) — why: ${rec.whyReason || 'none given'}`
                  : pickedText
                : (rec.writtenAnswer || (rec.label === 'Partial' ? 'Partially recalled' : 'Missed short check')),
          });
        }
      });
      setFinished(true);
      onComplete(pct, misses);
    } else {
      setCurrentIdx((prev) => prev + 1);
      resetQuestionState();
    }
  };

  const handleCheckMcq = () => {
    if (selectedOption === null || !current || current.type !== 'mcq') return;
    const verdict = evaluateWhyReason({
      optionCorrect: selectedOption === current.correctIndex,
      reason: whyReason,
      correctOptionText: current.options[current.correctIndex] ?? '',
      explanation: current.explanation,
    });
    setWhyVerdict(verdict);
    setWhyAiError(null);
    setRevealed(true);
  };

  const handleVerifyWhyWithAi = async () => {
    if (!current || current.type !== 'mcq' || selectedOption !== current.correctIndex) return;
    if (!whyReason.trim()) {
      setWhyAiError('Add a short one-line reason first before verifying with AI.');
      return;
    }
    setVerifyingWhy(true);
    setWhyAiError(null);
    try {
      const res = await runStudentToolWithGemini<{
        solid: boolean;
        verdict: string;
        missingPoint: string;
      }>('verify-why', {
        prompt: current.prompt,
        correctOption: current.options[current.correctIndex] ?? '',
        explanation: current.explanation,
        studentReason: whyReason.trim(),
      });
      const detail = res.data.missingPoint?.trim()
        ? `${res.data.verdict} Missing: ${res.data.missingPoint}`
        : res.data.verdict;
      setWhyVerdict({
        status: res.data.solid ? 'solid' : 'lucky_guess',
        note: `AI reason check: ${detail}`,
        matchedHints: [],
      });
    } catch (err) {
      setWhyAiError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not verify your reason right now. Keeping the instant offline verdict.',
      );
    } finally {
      setVerifyingWhy(false);
    }
  };

  const handleContinueMcq = () => {
    if (selectedOption === null || !current) return;
    const status = whyVerdict?.status ?? (selectedOption === current.correctIndex ? 'solid' : 'missed');
    const isSolid = status === 'solid';
    const isLucky = status === 'lucky_guess';
    advanceWithRecord({
      questionId: current.id,
      selectedIndex: selectedOption,
      whyReason: whyReason.trim(),
      whyNote: whyVerdict?.note,
      points: isSolid ? 1 : 0,
      label: isSolid ? 'Correct' : isLucky ? 'Lucky guess' : 'Missed',
    });
  };

  const handleSelfGradeShort = (points: 0 | 0.5 | 1) => {
    if (!current) return;
    advanceWithRecord({
      questionId: current.id,
      writtenAnswer: writtenAnswer.trim(),
      points,
      label: points === 1 ? 'Correct' : points === 0.5 ? 'Partial' : 'Missed',
    });
  };

  if (finished) {
    const solidCount = records.filter((r) => r.label === 'Correct').length;
    const luckyCount = records.filter((r) => r.label === 'Lucky guess').length;
    const missedOrPartialCount = records.filter((r) => r.label === 'Missed' || r.label === 'Partial').length;
    const tone = finalPercent >= 80 ? 'success' : finalPercent >= 50 ? 'warning' : 'primary';
    const verdict =
      finalPercent >= 80
        ? 'Strong, explained recall — module marked complete.'
        : luckyCount > 0
          ? `Caught ${luckyCount} lucky guess${luckyCount === 1 ? '' : 'es'} — right option picked without solid reasoning. Review them below so they hold up in the exam.`
          : finalPercent >= 60
            ? 'Solid progress — review the missed explanations below.'
            : 'Worth a quick 60-second cram sheet scan and a second pass.';

    return (
      <div className="space-y-7">
        <div className="rounded-lg bg-[#F8FAFC] p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[13px] font-medium text-[#475467]">Active recall complete</p>
              <p className="mt-1 font-mono text-3xl font-medium tracking-tight text-[#101828] tabular-nums">
                {finalPercent}%{' '}
                <span className="text-base font-normal text-[#667085]">
                  ({Number.isInteger(earnedPoints) ? earnedPoints : earnedPoints.toFixed(1)} / {questions.length})
                </span>
              </p>
              <p className="mt-1.5 text-sm text-[#475467]">{verdict}</p>
              <div className="mt-2.5 flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
                <span className="text-[#047857] font-medium">Solid: {solidCount}</span>
                <span className={luckyCount > 0 ? 'text-[#B45309] font-medium' : 'text-[#667085]'}>
                  Lucky guesses: {luckyCount}
                </span>
                <span className={missedOrPartialCount > 0 ? 'text-[#B91C1C] font-medium' : 'text-[#667085]'}>
                  Missed / partial: {missedOrPartialCount}
                </span>
              </div>
              {records.some((r) => r.points < 1) && (
                <p className="mt-1.5 text-xs font-medium text-[#1D4ED8] tabular-nums">
                  {records.filter((r) => r.points < 1).length} question
                  {records.filter((r) => r.points < 1).length === 1 ? '' : 's'} (including lucky guesses) queued in Exam Prep → Mistake notebook (1 · 3 · 7d review).
                </p>
              )}
            </div>
            {previousBest !== null && (
              <p className="font-mono text-xs text-[#667085] tabular-nums">
                Previous best: {previousBest}%
              </p>
            )}
          </div>
          <div className="mt-4">
            <ProgressBar percent={finalPercent} label="Quiz score" tone={tone} height={8} />
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {onNextModule && (
              <button
                type="button"
                onClick={onNextModule}
                className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap"
              >
                Next priority topic
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retake quiz
            </button>
            <button
              type="button"
              disabled={isRegenerating}
              onClick={onRegenerateQuiz}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-[#475467] hover:bg-white hover:text-[#101828] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRegenerating ? 'animate-spin' : ''}`} />
              Fresh questions
            </button>
          </div>
        </div>

        <div>
          <h3 className="text-base font-semibold text-[#101828]">Answer review</h3>
          <ol className="mt-3 divide-y divide-[#EAECF0]">
            {questions.map((q, idx) => {
              const rec = records[idx];
              const isGood = rec?.label === 'Correct';
              const isLucky = rec?.label === 'Lucky guess';
              const isPartial = rec?.label === 'Partial';
              return (
                <li key={q.id} className="py-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium leading-snug text-[#101828]">
                      <span className="mr-1.5 font-mono text-xs text-[#667085]">0{idx + 1}.</span>
                      {q.prompt}
                    </p>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap ${
                        isGood
                          ? 'text-[#047857]'
                          : isLucky || isPartial
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                      }`}
                    >
                      {isGood ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : isLucky ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : isPartial ? (
                        <MinusCircle className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )}
                      {rec?.label ?? 'Unscored'}
                    </span>
                  </div>
                  {q.type === 'mcq' ? (
                    <>
                      <p className="mt-1.5 text-[13px] text-[#344054]">
                        Answer: <span className="font-medium">{q.options[q.correctIndex]}</span>
                      </p>
                      <p className="mt-1 text-xs text-[#475467]">
                        Why: <span className="italic">{rec?.whyReason ? `“${rec.whyReason}”` : 'No one-line reason entered'}</span>
                      </p>
                    </>
                  ) : (
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[#344054]">
                      Model answer: {q.modelAnswer}
                    </p>
                  )}
                  {q.explanation && (
                    <p className="mt-1 text-[13px] leading-relaxed text-[#667085]">{q.explanation}</p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    );
  }

  const progressPct = Math.round(((currentIdx + (revealed ? 1 : 0.2)) / questions.length) * 100);
  const mcqRightOption = current.type === 'mcq' && revealed && selectedOption === current.correctIndex;
  const mcqSolid = mcqRightOption && whyVerdict?.status === 'solid';
  const mcqLucky = mcqRightOption && whyVerdict?.status === 'lucky_guess';

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#667085] tabular-nums">
          <span className="font-medium text-[#344054]">
            Question {currentIdx + 1} of {questions.length}
            <span aria-hidden="true" className="mx-1.5">·</span>
            {current.type === 'mcq' ? 'Multiple choice + explain why' : 'Short conceptual check'}
          </span>
          <span>
            Solid score: {Number.isInteger(earnedPoints) ? earnedPoints : earnedPoints.toFixed(1)}/{currentIdx}
            {previousBest !== null && ` · Best: ${previousBest}%`}
          </span>
        </div>
        <ProgressBar percent={progressPct} label="Quiz progress" height={6} />
      </div>

      <div>
        <h3 className="text-[17px] font-semibold leading-snug text-[#101828]">{current.prompt}</h3>

        {current.type === 'mcq' ? (
          <div className="mt-4 space-y-2.5" role="radiogroup" aria-label={current.prompt}>
            {current.options.map((option, idx) => {
              const isSelected = selectedOption === idx;
              const isRight = idx === current.correctIndex;
              let stateClass =
                'border-[#E4E7EC] bg-white text-[#101828] hover:border-[#98A2B3] hover:bg-[#F9FAFB]';
              if (!revealed && isSelected) {
                stateClass = 'border-[#1D4ED8] bg-[#EFF6FF]/70 text-[#101828]';
              } else if (revealed && isRight) {
                stateClass = mcqLucky
                  ? 'border-[#D97706] bg-[#FFFAEB] text-[#92400E]'
                  : 'border-[#047857] bg-[#ECFDF3] text-[#065F46]';
              } else if (revealed && isSelected && !isRight) {
                stateClass = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
              } else if (revealed) {
                stateClass = 'border-[#EAECF0] bg-white text-[#667085]';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={revealed}
                  onClick={() => setSelectedOption(idx)}
                  className={`flex min-h-[48px] w-full cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${stateClass}`}
                >
                  <span className="font-mono text-xs font-medium opacity-75 shrink-0">
                    {OPTION_LETTERS[idx] ?? idx + 1}.
                  </span>
                  <span className="flex-1 leading-snug">{option}</span>
                  {revealed && isRight && (
                    mcqLucky ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#047857]" />
                    )
                  )}
                  {revealed && isSelected && !isRight && <XCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" />}
                </button>
              );
            })}

            {selectedOption !== null && !revealed && (
              <div className="mt-3 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-3.5">
                <label
                  htmlFor="mcq-why-input"
                  className="block text-xs font-medium text-[#344054]"
                >
                  Explain your “why” in one line{' '}
                  <span className="font-normal text-[#667085]">
                    (a right pick with a blank, vague, or wrong reason counts as a lucky guess)
                  </span>
                </label>
                <input
                  id="mcq-why-input"
                  type="text"
                  value={whyReason}
                  onChange={(e) => setWhyReason(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCheckMcq();
                    }
                  }}
                  placeholder="Because…"
                  className="mt-2 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4">
            <label htmlFor="short-recall-input" className="sr-only">
              Write your short conceptual answer
            </label>
            <textarea
              id="short-recall-input"
              rows={4}
              disabled={revealed}
              value={writtenAnswer}
              onChange={(e) => setWrittenAnswer(e.target.value)}
              placeholder="Write 2–3 sentences from memory before revealing the model answer…"
              className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-3 text-sm leading-relaxed text-[#101828] placeholder:text-[#667085] disabled:bg-[#F9FAFB] disabled:text-[#475467] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            />
          </div>
        )}
      </div>

      {revealed && (
        <div
          aria-live="polite"
          className={`rounded-lg p-4 text-sm leading-relaxed ${
            current.type === 'mcq'
              ? mcqSolid
                ? 'bg-[#ECFDF3] text-[#065F46]'
                : mcqLucky
                  ? 'border border-[#FDE68A] bg-[#FFFAEB] text-[#92400E]'
                  : 'bg-[#FEF2F2] text-[#7F1D1D]'
              : 'bg-[#F8FAFC] text-[#344054]'
          }`}
        >
          {current.type === 'mcq' ? (
            <>
              <p className="flex items-center gap-1.5 font-semibold">
                {mcqSolid ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Correct &amp; explained
                  </>
                ) : mcqLucky ? (
                  <>
                    <AlertTriangle className="h-4 w-4" />
                    Lucky guess — right option, unproven “why” (0 pts)
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4" />
                    Not quite — answer is {OPTION_LETTERS[current.correctIndex]}. {current.options[current.correctIndex]}
                  </>
                )}
              </p>
              {whyVerdict && mcqRightOption && (
                <p className="mt-1 text-xs font-medium opacity-95">{whyVerdict.note}</p>
              )}
              <p className="mt-1.5 text-[13.5px] opacity-95">{current.explanation}</p>
              {mcqRightOption && (
                <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-black/10 pt-2.5">
                  <button
                    type="button"
                    disabled={verifyingWhy || !whyReason.trim()}
                    onClick={handleVerifyWhyWithAi}
                    className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-md border border-[#D0D5DD] bg-white px-3 py-1 text-xs font-medium text-[#344054] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {verifyingWhy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Checking reasoning…
                      </>
                    ) : (
                      'Verify reason with AI'
                    )}
                  </button>
                  {whyReason.trim() && (
                    <span className="text-xs opacity-80">Your why: “{whyReason.trim()}”</span>
                  )}
                </div>
              )}
              {whyAiError && (
                <p className="mt-2 text-xs text-[#991B1B]">{whyAiError}</p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold text-[#101828]">Model answer</p>
              <p className="mt-1.5 text-[14px] text-[#344054]">{current.modelAnswer}</p>
              {current.expectedPoints.length > 0 && (
                <p className="mt-2.5 text-xs text-[#475467] tabular-nums">
                  Key concepts to hit ({writtenAnswer.trim() ? `${matchedTerms.length}/${current.expectedPoints.length} detected` : `${current.expectedPoints.length}`}):{' '}
                  <span className="font-medium text-[#101828]">{current.expectedPoints.join(' · ')}</span>
                </p>
              )}
              {current.explanation && (
                <p className="mt-2 border-t border-[#E4E7EC] pt-2 text-xs text-[#667085]">
                  Examiner note: {current.explanation}
                </p>
              )}
            </>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        {!revealed ? (
          current.type === 'mcq' ? (
            <button
              type="button"
              disabled={selectedOption === null}
              onClick={handleCheckMcq}
              className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Check answer
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF]"
            >
              Reveal model answer
            </button>
          )
        ) : current.type === 'mcq' ? (
          <button
            type="button"
            onClick={handleContinueMcq}
            className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#101828] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D2939]"
          >
            {currentIdx + 1 >= questions.length ? 'Finish & save mastery' : 'Next question'}
            <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-[#475467]">Rate your recall:</span>
            <button
              type="button"
              onClick={() => handleSelfGradeShort(1)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#047857] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#065F46] whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Got it
            </button>
            <button
              type="button"
              onClick={() => handleSelfGradeShort(0.5)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
            >
              Partially right
            </button>
            <button
              type="button"
              onClick={() => handleSelfGradeShort(0)}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-red-50 whitespace-nowrap"
            >
              Missed it
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
