import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { SPACED_INTERVAL_DAYS, buildOfflineRephrase } from '../../data/examToolsData';
import type { CourseSprint, MistakeItem, RephrasedQuestion } from '../../types';
import { ApiClientError, rephraseMistakeWithGemini } from '../../utils/api';
import { formatShortDate, getDaysUntil, toLocalDateString } from '../../utils/scheduler';

interface MistakeNotebookProps {
  sprints: CourseSprint[];
  activeSprint: CourseSprint;
  mistakes: MistakeItem[];
  resolvedCount: number;
  onCacheQuestion: (mistakeId: string, q: RephrasedQuestion) => void;
  onRecordReview: (mistakeId: string, correct: boolean) => void;
  onDeleteMistake: (mistakeId: string) => void;
  onOpenModule: (sprintId: string, moduleId: string) => void;
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

function dueText(nextReviewDate: string, today: string): { label: string; isDue: boolean } {
  const diff = getDaysUntil(nextReviewDate, today);
  if (diff <= 0) {
    return { label: diff === 0 ? 'Due today' : `Overdue ${Math.abs(diff)}d`, isDue: true };
  }
  if (diff === 1) return { label: 'Due tomorrow', isDue: false };
  return { label: `Due ${formatShortDate(nextReviewDate)} (in ${diff}d)`, isDue: false };
}

export function MistakeNotebook({
  sprints,
  activeSprint,
  mistakes,
  resolvedCount,
  onCacheQuestion,
  onRecordReview,
  onDeleteMistake,
  onOpenModule,
}: MistakeNotebookProps) {
  const [scope, setScope] = useState<'all' | 'course'>('all');
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [errorInfo, setErrorInfo] = useState<{ id: string; message: string } | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);

  const today = toLocalDateString();

  const visibleMistakes = useMemo(() => {
    const filtered = scope === 'course' ? mistakes.filter((m) => m.sprintId === activeSprint.id) : mistakes;
    return [...filtered].sort((a, b) => a.nextReviewDate.localeCompare(b.nextReviewDate));
  }, [mistakes, scope, activeSprint.id]);

  const dueCount = visibleMistakes.filter((m) => m.nextReviewDate <= today).length;
  const upcomingCount = visibleMistakes.length - dueCount;
  const activeCard = mistakes.find((m) => m.id === reviewingId) ?? null;

  const startReview = async (item: MistakeItem, forceFresh = false) => {
    setReviewingId(item.id);
    setSelectedIdx(null);
    setChecked(false);
    setErrorInfo(null);

    if (item.cachedFreshQuestion && !forceFresh) {
      return;
    }

    const course = sprints.find((s) => s.id === item.sprintId);
    setLoadingId(item.id);
    try {
      const fresh = await rephraseMistakeWithGemini({
        courseTitle: course?.courseTitle ?? activeSprint.courseTitle,
        moduleTitle: item.moduleTitle,
        originalPrompt: item.originalPrompt,
        correctSummary: item.correctSummary,
        explanation: item.explanation,
        userAttempt: item.userAttempt,
        intervalDays: SPACED_INTERVAL_DAYS[item.stageIndex],
      });
      onCacheQuestion(item.id, fresh);
    } catch (err) {
      setErrorInfo({
        id: item.id,
        message:
          err instanceof ApiClientError
            ? err.message
            : 'Could not generate a freshly worded question. Retry or use the original card.',
      });
    } finally {
      setLoadingId((curr) => (curr === item.id ? null : curr));
    }
  };

  const handleUseOriginalOffline = (item: MistakeItem) => {
    const offline = buildOfflineRephrase(item);
    onCacheQuestion(item.id, offline);
    setErrorInfo(null);
    setSelectedIdx(null);
    setChecked(false);
  };

  const handleFinishCard = () => {
    if (!activeCard || !activeCard.cachedFreshQuestion || selectedIdx === null) return;
    const isCorrect = selectedIdx === activeCard.cachedFreshQuestion.correctIndex;
    onRecordReview(activeCard.id, isCorrect);
    setReviewingId(null);
    setSelectedIdx(null);
    setChecked(false);
  };

  return (
    <div className="space-y-6">
      {/* Header & spaced-revision summary */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Mistake notebook · 1 · 3 · 7-day spaced revision
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
              Every missed or partial answer from active-recall quizzes lands here automatically. Each review serves a freshly worded question on the same concept. Answer correctly <span className="font-medium text-[#101828]">twice in a row</span> to graduate and clear it.
            </p>
          </div>
          <div className="inline-flex self-start rounded-lg bg-[#F2F4F7] p-1" role="group" aria-label="Scope filter">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                scope === 'all' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
              }`}
            >
              All courses ({mistakes.length})
            </button>
            <button
              type="button"
              onClick={() => setScope('course')}
              className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                scope === 'course' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
              }`}
            >
              {activeSprint.courseCode} only
            </button>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-3 gap-6 border-t border-[#EAECF0] pt-5">
          <div>
            <dt className="text-xs text-[#667085]">Due for review</dt>
            <dd className={`mt-1 font-mono text-xl font-medium tabular-nums ${dueCount > 0 ? 'text-[#B45309]' : 'text-[#101828]'}`}>
              {dueCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#667085]">Scheduled ahead</dt>
            <dd className="mt-1 font-mono text-xl font-medium text-[#101828] tabular-nums">{upcomingCount}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#667085]">Cleared (2× streak)</dt>
            <dd className="mt-1 font-mono text-xl font-medium text-[#047857] tabular-nums">{resolvedCount}</dd>
          </div>
        </dl>
      </section>

      {/* Active fresh-question review stage */}
      {activeCard && (
        <section className="rounded-xl border border-[#1D4ED8]/35 bg-white p-6 sm:p-8" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAECF0] pb-4">
            <div>
              <p className="text-xs font-medium text-[#1D4ED8] tabular-nums">
                {activeCard.courseCode} · {activeCard.moduleTitle} · Day {SPACED_INTERVAL_DAYS[activeCard.stageIndex]} interval · Streak {activeCard.consecutiveCorrect}/2
              </p>
              <h3 className="mt-0.5 text-base font-semibold text-[#101828]">
                {activeCard.cachedFreshQuestion?.source === 'gemini'
                  ? 'Freshly worded recall check'
                  : 'Spaced revision check'}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {activeCard.cachedFreshQuestion && loadingId !== activeCard.id && (
                <button
                  type="button"
                  onClick={() => startReview(activeCard, true)}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#D0D5DD] px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reword
                </button>
              )}
              <button
                type="button"
                onClick={() => setReviewingId(null)}
                className="min-h-[36px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-[#667085] hover:text-[#101828]"
              >
                Close
              </button>
            </div>
          </div>

          {loadingId === activeCard.id ? (
            <div className="flex items-center gap-2.5 py-8 text-sm text-[#475467]">
              <Loader2 className="h-4 w-4 animate-spin text-[#1D4ED8]" />
              Writing a fresh transfer question testing the same concept…
            </div>
          ) : errorInfo?.id === activeCard.id ? (
            <div role="alert" className="mt-5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-medium">Could not rephrase question with Gemini</p>
                  <p className="mt-1 text-[13px] text-[#7F1D1D]">{errorInfo.message}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => startReview(activeCard, true)}
                      className="min-h-[36px] cursor-pointer rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] hover:bg-red-50"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUseOriginalOffline(activeCard)}
                      className="min-h-[36px] cursor-pointer rounded-md bg-[#101828] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D2939]"
                    >
                      Review original card
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : activeCard.cachedFreshQuestion ? (
            <div className="mt-5 space-y-5">
              <p className="text-[16px] font-medium leading-snug text-[#101828]">
                {activeCard.cachedFreshQuestion.prompt}
              </p>

              <div className="space-y-2.5" role="radiogroup" aria-label="Spaced review options">
                {activeCard.cachedFreshQuestion.options.map((opt, idx) => {
                  const isSel = selectedIdx === idx;
                  const isRight = idx === activeCard.cachedFreshQuestion!.correctIndex;
                  let cls = 'border-[#E4E7EC] bg-white text-[#101828] hover:border-[#98A2B3]';
                  if (!checked && isSel) cls = 'border-[#1D4ED8] bg-[#EFF6FF]/70';
                  else if (checked && isRight) cls = 'border-[#047857] bg-[#ECFDF3] text-[#065F46]';
                  else if (checked && isSel && !isRight) cls = 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]';
                  else if (checked) cls = 'border-[#EAECF0] text-[#667085]';

                  return (
                    <button
                      key={idx}
                      type="button"
                      role="radio"
                      aria-checked={isSel}
                      disabled={checked}
                      onClick={() => setSelectedIdx(idx)}
                      className={`flex min-h-[46px] w-full cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors disabled:cursor-default ${cls}`}
                    >
                      <span className="font-mono text-xs opacity-75">{OPTION_LETTERS[idx] ?? idx + 1}.</span>
                      <span className="flex-1">{opt}</span>
                      {checked && isRight && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#047857]" />}
                      {checked && isSel && !isRight && <XCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" />}
                    </button>
                  );
                })}
              </div>

              {checked && (
                <div
                  className={`rounded-lg p-4 text-sm leading-relaxed ${
                    selectedIdx === activeCard.cachedFreshQuestion.correctIndex
                      ? 'bg-[#ECFDF3] text-[#065F46]'
                      : 'bg-[#FEF2F2] text-[#7F1D1D]'
                  }`}
                >
                  <p className="font-semibold">
                    {selectedIdx === activeCard.cachedFreshQuestion.correctIndex
                      ? activeCard.consecutiveCorrect + 1 >= 2
                        ? 'Correct — 2 in a row! Ready to clear this mistake.'
                        : `Correct — streak is now 1/2. Next review shifts to Day ${SPACED_INTERVAL_DAYS[Math.min(2, activeCard.stageIndex + 1)]}.`
                      : 'Not quite — streak resets to 0/2 and returns tomorrow (Day 1).'}
                  </p>
                  <p className="mt-1.5 text-[13.5px]">{activeCard.cachedFreshQuestion.explanation}</p>
                </div>
              )}

              <div>
                {!checked ? (
                  <button
                    type="button"
                    disabled={selectedIdx === null}
                    onClick={() => setChecked(true)}
                    className="min-h-[42px] cursor-pointer rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Check answer
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinishCard}
                    className="min-h-[42px] cursor-pointer rounded-lg bg-[#101828] px-5 py-2 text-sm font-medium text-white hover:bg-[#1D2939]"
                  >
                    {selectedIdx === activeCard.cachedFreshQuestion.correctIndex &&
                    activeCard.consecutiveCorrect + 1 >= 2
                      ? 'Graduate & remove card'
                      : 'Save schedule update'}
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* List of saved mistakes */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white">
        {visibleMistakes.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-[15px] font-medium text-[#101828]">Your mistake notebook is spotless</p>
            <p className="mt-1.5 text-sm text-[#667085]">
              Any wrong or partial quiz answer in Study Studio will be queued here on a 1 → 3 → 7-day cycle.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#EAECF0]">
            {visibleMistakes.map((item) => {
              const due = dueText(item.nextReviewDate, today);
              const interval = SPACED_INTERVAL_DAYS[item.stageIndex];
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:px-6"
                >
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-[#667085] tabular-nums">
                      <span className="font-medium text-[#101828]">{item.courseCode}</span>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onOpenModule(item.sprintId, item.moduleId)}
                        className="cursor-pointer hover:text-[#1D4ED8] hover:underline"
                      >
                        {item.moduleTitle}
                      </button>
                      <span aria-hidden="true">·</span>
                      <span>Day {interval} stage</span>
                      <span aria-hidden="true">·</span>
                      <span>Streak {item.consecutiveCorrect}/2</span>
                      <span aria-hidden="true">·</span>
                      <span className={due.isDue ? 'font-medium text-[#B45309]' : ''}>{due.label}</span>
                    </p>
                    <p className="mt-1.5 text-[15px] font-medium leading-snug text-[#101828]">
                      {item.originalPrompt}
                    </p>
                    {item.userAttempt && (
                      <p className="mt-1 text-xs text-[#667085]">
                        Earlier slip: <span className="text-[#475467]">{item.userAttempt}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startReview(item, false)}
                      className={`min-h-[40px] cursor-pointer rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        due.isDue
                          ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                          : 'border border-[#D0D5DD] bg-white text-[#344054] hover:bg-slate-50'
                      }`}
                    >
                      {due.isDue ? 'Review with fresh Q' : 'Practice early'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMistake(item.id)}
                      aria-label={`Dismiss mistake for ${item.moduleTitle}`}
                      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#98A2B3] hover:bg-red-50 hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
