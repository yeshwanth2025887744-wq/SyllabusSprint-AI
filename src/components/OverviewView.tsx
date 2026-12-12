import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { CALIBRATION_STATUS_META, formatIllusionScore } from '../data/calibrationData';
import type { CourseSprint, Difficulty, PrepTab, SchedulePlan, SprintStats, StudyModule } from '../types';
import {
  compareOverconfidenceFirst,
  computeSprintStats,
  formatDurationCompact,
  formatFullDate,
  formatHours,
  formatShortDate,
  getDaysUntil,
  toLocalDateString,
} from '../utils/scheduler';
import { ProgressBar, ReadinessRing } from './ReadinessRing';
import { TopicMap } from './TopicMap';

interface OverviewViewProps {
  sprints: CourseSprint[];
  activeSprint: CourseSprint | null;
  stats: SprintStats | null;
  schedule: SchedulePlan | null;
  dueMistakesCount: number;
  streakDays: number;
  dailyCommitment?: { date: string; text: string };
  onSaveDailyCommitment: (text: string) => void;
  onSelectSprint: (sprintId: string) => void;
  onDeleteSprint: (sprintId: string) => void;
  onOpenModule: (moduleId: string) => void;
  onToggleComplete: (moduleId: string) => void;
  onAddQuickModule: (input: { title: string; unit: string; estimatedHours: number; difficulty: Difficulty }) => void;
  onDeleteModule: (moduleId: string) => void;
  onGoToDecomposer: () => void;
  onGoToSchedule: () => void;
  onOpenPrepTab: (tab: PrepTab) => void;
  onOpenRealityCheck: (moduleId?: string) => void;
  onTurnIntoProof?: (moduleId: string) => void;
  onLoadDemo: () => void;
  onExportJson: () => void;
  onResetWorkspace: () => void;
}

type ModuleFilter = 'all' | 'remaining' | 'completed';
type ModuleSort = 'priority' | 'unit' | 'difficulty' | 'hours';

const DIFFICULTY_RANK: Record<Difficulty, number> = { Hard: 3, Medium: 2, Easy: 1 };

function difficultyTextClass(d: Difficulty): string {
  if (d === 'Hard') return 'text-[#B91C1C] font-medium';
  if (d === 'Medium') return 'text-[#B45309] font-medium';
  return 'text-[#047857] font-medium';
}

function daysLabel(daysRemaining: number): string {
  if (daysRemaining < 0) return `${Math.abs(daysRemaining)}d past date`;
  if (daysRemaining === 0) return 'Exam today';
  if (daysRemaining === 1) return '1 day left';
  return `${daysRemaining} days left`;
}

export function OverviewView({
  sprints,
  activeSprint,
  stats,
  schedule,
  dueMistakesCount,
  streakDays,
  dailyCommitment,
  onSaveDailyCommitment,
  onSelectSprint,
  onDeleteSprint,
  onOpenModule,
  onToggleComplete,
  onAddQuickModule,
  onDeleteModule,
  onGoToDecomposer,
  onGoToSchedule,
  onOpenPrepTab,
  onOpenRealityCheck,
  onTurnIntoProof,
  onLoadDemo,
  onExportJson,
  onResetWorkspace,
}: OverviewViewProps) {
  const [filter, setFilter] = useState<ModuleFilter>('all');
  const [sortBy, setSortBy] = useState<ModuleSort>('priority');
  const [query, setQuery] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDeleteSprintId, setConfirmDeleteSprintId] = useState<string | null>(null);
  const [addingTopic, setAddingTopic] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newUnit, setNewUnit] = useState('Unit 4');
  const [newHours, setNewHours] = useState('1.5');
  const [newDifficulty, setNewDifficulty] = useState<Difficulty>('Medium');
  const todayStr = toLocalDateString();
  const [editingCommitment, setEditingCommitment] = useState(false);
  const [commitmentDraft, setCommitmentDraft] = useState(
    dailyCommitment?.date === todayStr ? dailyCommitment.text : '',
  );

  const filteredModules = useMemo(() => {
    if (!activeSprint) return [];
    const q = query.trim().toLowerCase();
    const list = activeSprint.modules
      .map((mod, idx) => ({ mod, idx }))
      .filter(({ mod }) => {
        if (filter === 'remaining' && mod.completed) return false;
        if (filter === 'completed' && !mod.completed) return false;
        if (!q) return true;
        return (
          mod.title.toLowerCase().includes(q) ||
          mod.unit.toLowerCase().includes(q) ||
          mod.summary.toLowerCase().includes(q) ||
          mod.keyTerms.some((t) => t.toLowerCase().includes(q))
        );
      });

    list.sort((a, b) => {
      if (sortBy === 'priority') {
        return (
          compareOverconfidenceFirst(a.mod, b.mod) ||
          b.mod.priority - a.mod.priority ||
          a.idx - b.idx
        );
      }
      if (sortBy === 'unit') return a.idx - b.idx;
      if (sortBy === 'difficulty') return DIFFICULTY_RANK[b.mod.difficulty] - DIFFICULTY_RANK[a.mod.difficulty] || b.mod.priority - a.mod.priority;
      return b.mod.estimatedHours - a.mod.estimatedHours || b.mod.priority - a.mod.priority;
    });

    return list.map(({ mod }) => mod);
  }, [activeSprint, filter, sortBy, query]);

  const moduleById = useMemo(() => {
    if (!activeSprint) return new Map<string, StudyModule>();
    return new Map(activeSprint.modules.map((m) => [m.id, m]));
  }, [activeSprint]);

  const queueDays = useMemo(() => {
    if (!schedule) return [];
    return schedule.days.filter((d) => d.blocks.length > 0).slice(0, 2);
  }, [schedule]);

  const retentionItems = useMemo(() => {
    if (!activeSprint) return [];
    return activeSprint.modules
      .filter((m) => m.calibration?.nextRetestDate || m.calibration || m.masteryScore !== null)
      .map((m) => {
        const retestDate = m.calibration?.nextRetestDate;
        const delta = retestDate ? getDaysUntil(retestDate) : null;
        const base = m.calibration?.demonstratedScore ?? m.masteryScore ?? 65;
        const estRetention =
          delta !== null && delta <= 0
            ? Math.max(35, Math.round(base * 0.68))
            : delta === 1
              ? Math.max(45, Math.round(base * 0.8))
              : m.calibration?.status === 'overconfident'
                ? Math.max(35, Math.min(60, base))
                : Math.min(96, Math.max(55, base));
        const urgency =
          delta !== null ? delta : m.calibration?.status === 'overconfident' ? 0 : m.calibration?.status === 'shaky' ? 2 : 6;
        return { mod: m, retestDate, delta, estRetention, urgency };
      })
      .sort((a, b) => a.urgency - b.urgency || a.estRetention - b.estRetention)
      .slice(0, 4);
  }, [activeSprint]);

  const handleQuickAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    const parsedHrs = Math.max(0.5, Math.min(6, Math.round(Number(newHours) * 2) / 2 || 1.5));
    onAddQuickModule({
      title: trimmed,
      unit: newUnit.trim() || 'Extra',
      estimatedHours: parsedHrs,
      difficulty: newDifficulty,
    });
    setNewTitle('');
    setAddingTopic(false);
  };

  if (!activeSprint || !stats || !schedule) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-[#E4E7EC] bg-white px-8 py-14 text-center">
        <h1 className="text-balance-safe text-2xl font-bold tracking-tight text-[#101828]">
          No active study sprint yet
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-[#475467]">
          Paste any course syllabus or lecture list to decompose it into prioritized micro-modules, or load the pre-built engineering semester courses to explore right away.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onGoToDecomposer}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap"
          >
            Decompose a syllabus
          </button>
          <button
            type="button"
            onClick={onLoadDemo}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg border border-[#D0D5DD] bg-white px-5 py-2.5 text-sm font-medium text-[#344054] transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            Load sample courses
          </button>
        </div>
      </section>
    );
  }

  const remainingCount = stats.totalModules - stats.completedModules;
  const overconfidentCount = activeSprint.modules.filter(
    (m) => m.calibration?.status === 'overconfident',
  ).length;
  const focusText =
    activeSprint.focusMode === 'exam'
      ? 'Exam prep'
      : activeSprint.focusMode === 'backlog'
        ? 'Rapid backlog'
        : 'Balanced';

  return (
    <div className="space-y-8">
      {/* Workspace utility toolbar (below top bar) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="active-sprint-select" className="sr-only">
            Select active course sprint
          </label>
          <select
            id="active-sprint-select"
            value={activeSprint.id}
            onChange={(e) => onSelectSprint(e.target.value)}
            className="min-h-[40px] max-w-[320px] truncate rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 text-sm font-medium text-[#101828] transition-colors hover:border-[#98A2B3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            {sprints.map((s) => (
              <option key={s.id} value={s.id}>
                {s.courseCode} — {s.courseTitle}
              </option>
            ))}
          </select>
          <p className="text-[13px] text-[#667085] tabular-nums">
            <span>{formatFullDate(activeSprint.examDate)}</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span className={stats.daysRemaining <= 3 ? 'font-medium text-[#B91C1C]' : ''}>
              {daysLabel(stats.daysRemaining)}
            </span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>{formatHours(activeSprint.dailyHours)} hrs/day</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>{focusText}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onLoadDemo}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475467] transition-colors hover:bg-white hover:text-[#101828] whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Load demo
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-[#475467] transition-colors hover:bg-white hover:text-[#101828] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          {confirmReset ? (
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-[#475467]">Clear all?</span>
              <button
                type="button"
                onClick={() => {
                  onResetWorkspace();
                  setConfirmReset(false);
                }}
                className="min-h-[36px] cursor-pointer rounded-md bg-[#B91C1C] px-2.5 py-1 font-medium text-white hover:bg-[#991B1B] whitespace-nowrap"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[36px] cursor-pointer rounded-md px-2 py-1 font-medium text-[#475467] hover:text-[#101828] whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex min-h-[40px] cursor-pointer items-center rounded-lg px-3 py-2 text-xs font-medium text-[#667085] transition-colors hover:bg-white hover:text-[#B91C1C] whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Dominant focal anchor: Readiness summary panel */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="grid items-center gap-8 lg:grid-cols-[1fr_240px]">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-[#667085]">
              {activeSprint.courseCode}
              <span aria-hidden="true" className="mx-1.5">·</span>
              {activeSprint.source === 'gemini'
                ? 'Generated with Gemini'
                : activeSprint.source === 'offline'
                  ? 'Offline draft plan'
                  : 'Sample engineering course'}
            </p>
            <h1 className="text-balance-safe mt-1.5 text-2xl font-bold tracking-tight text-[#101828] sm:text-3xl">
              {activeSprint.courseTitle}
            </h1>
            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-[#475467]">
              {remainingCount === 0
                ? 'Every module in this sprint is completed. Test your confidence on unseen questions to catch hidden blind spots before exam day.'
                : overconfidentCount > 0
                  ? `Find what you only think you know — ${overconfidentCount} overconfident topic${overconfidentCount === 1 ? '' : 's'} moved to the top of your plan, with ${remainingCount} module${remainingCount === 1 ? '' : 's'} (${formatHours(stats.remainingHours)} hrs) remaining.`
                  : `Find what you only think you know — ${remainingCount} module${remainingCount === 1 ? '' : 's'} (${formatHours(stats.remainingHours)} hrs) remaining. Claim confidence and prove it on unseen questions to sharpen priorities.`}
            </p>

            <div className="mt-6">
              <div className="mb-2 flex items-center justify-between text-[13px]">
                <span className="font-medium text-[#344054]">Overall syllabus readiness</span>
                <span className="font-mono text-[#101828] tabular-nums">{stats.readinessPercent}%</span>
              </div>
              <ProgressBar
                percent={stats.readinessPercent}
                label="Overall syllabus readiness"
                tone={stats.readinessPercent >= 80 ? 'success' : 'primary'}
                height={10}
              />
            </div>

            {/* Unboxed hairline-divided 4-column metric strip */}
            <dl className="mt-7 grid grid-cols-2 gap-6 border-t border-[#EAECF0] pt-6 sm:grid-cols-4">
              <div>
                <dt className="text-[13px] text-[#667085]">Modules done</dt>
                <dd className="mt-1 font-mono text-xl font-medium text-[#101828] tabular-nums">
                  {stats.completedModules} / {stats.totalModules}
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-[#667085]">Remaining work</dt>
                <dd className="mt-1 font-mono text-xl font-medium text-[#101828] tabular-nums">
                  {formatHours(stats.remainingHours)} hrs
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-[#667085]">Time logged</dt>
                <dd className="mt-1 font-mono text-xl font-medium text-[#101828] tabular-nums">
                  {formatHours(stats.loggedHours)} hrs
                </dd>
              </div>
              <div>
                <dt className="text-[13px] text-[#667085]">Avg recall quiz</dt>
                <dd className="mt-1 font-mono text-xl font-medium text-[#101828] tabular-nums">
                  {stats.avgQuizScore !== null ? `${stats.avgQuizScore}%` : '—'}
                </dd>
              </div>
            </dl>

            {/* Quiet unboxed quick links into focused Exam Prep tools */}
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#EAECF0] pt-4 text-[13px] font-medium">
              <button
                type="button"
                onClick={() => onOpenRealityCheck()}
                className={`cursor-pointer transition-colors hover:text-[#1D4ED8] whitespace-nowrap tabular-nums ${
                  overconfidentCount > 0 ? 'text-[#991B1B]' : 'text-[#1D4ED8]'
                }`}
              >
                {overconfidentCount > 0
                  ? `Reality check (${overconfidentCount} red)`
                  : 'Reality check'}
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('mock')}
                className="cursor-pointer text-[#344054] transition-colors hover:text-[#1D4ED8] whitespace-nowrap"
              >
                Mock exam
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('skip')}
                className="cursor-pointer text-[#344054] transition-colors hover:text-[#1D4ED8] whitespace-nowrap"
              >
                What if I skip?
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('overlap')}
                className="cursor-pointer text-[#344054] transition-colors hover:text-[#1D4ED8] whitespace-nowrap"
              >
                Subject overlaps
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('pyq')}
                className="cursor-pointer text-[#344054] transition-colors hover:text-[#1D4ED8] whitespace-nowrap"
              >
                Past papers
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('panic')}
                className="cursor-pointer text-[#344054] transition-colors hover:text-[#1D4ED8] whitespace-nowrap"
              >
                One-night mode
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('mistakes')}
                className={`cursor-pointer transition-colors hover:text-[#1D4ED8] whitespace-nowrap tabular-nums ${
                  dueMistakesCount > 0 ? 'text-[#B45309]' : 'text-[#344054]'
                }`}
              >
                {dueMistakesCount > 0
                  ? `Mistakes (${dueMistakesCount} due)`
                  : 'Mistakes'}
              </button>
              <button
                type="button"
                onClick={() => onOpenPrepTab('pockets')}
                className="cursor-pointer text-[#1D4ED8] transition-colors hover:underline whitespace-nowrap"
              >
                All 40 tools
              </button>
            </div>

            {/* Inline daily streak & 1-sentence commitment */}
            <div className="mt-4 flex flex-col gap-2 border-t border-[#EAECF0] pt-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
              {editingCommitment ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onSaveDailyCommitment(commitmentDraft.trim());
                    setEditingCommitment(false);
                  }}
                  className="flex flex-1 flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    value={commitmentDraft}
                    onChange={(e) => setCommitmentDraft(e.target.value)}
                    placeholder="One sentence for today (e.g., Finish AVL deletion rotations + 3 Prove checks)"
                    className="min-h-[34px] flex-1 min-w-[220px] rounded-md border border-[#D0D5DD] px-2.5 py-1 text-xs text-[#101828]"
                  />
                  <button
                    type="submit"
                    className="min-h-[34px] cursor-pointer rounded-md bg-[#1D4ED8] px-3 py-1 font-medium text-white"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCommitment(false)}
                    className="cursor-pointer px-2 py-1 text-[#667085] hover:text-[#101828]"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <p className="text-[#475467]">
                  <span className="font-mono font-semibold text-[#101828] tabular-nums">
                    {streakDays > 0 ? `${streakDays}-day streak` : 'Day 1 check-in'}
                  </span>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  {dailyCommitment?.date === todayStr && dailyCommitment.text ? (
                    <span className="text-[#101828]">Today: {dailyCommitment.text}</span>
                  ) : (
                    <span>Set one honest focus line for today.</span>
                  )}
                </p>
              )}
              {!editingCommitment && (
                <button
                  type="button"
                  onClick={() => {
                    setCommitmentDraft(dailyCommitment?.date === todayStr ? dailyCommitment.text : '');
                    setEditingCommitment(true);
                  }}
                  className="cursor-pointer self-start font-medium text-[#1D4ED8] hover:underline whitespace-nowrap sm:self-auto"
                >
                  {dailyCommitment?.date === todayStr && dailyCommitment.text ? 'Edit focus' : 'Set today’s focus'}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center gap-5 border-t border-[#EAECF0] pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
            <ReadinessRing percent={stats.readinessPercent} />
            {stats.nextPriorityModule && (
              <div className="w-full text-center">
                <button
                  type="button"
                  onClick={() => onOpenModule(stats.nextPriorityModule!.id)}
                  className="inline-flex min-h-[42px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  <span>{remainingCount === 0 ? 'Review top topic' : 'Continue studying'}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
                <p className="mt-2 truncate text-xs text-[#667085]" title={stats.nextPriorityModule.title}>
                  Next: {stats.nextPriorityModule.title}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Four-state Knowledge Illusion Topic Map */}
      <TopicMap
        modules={activeSprint.modules}
        onSelectModule={(moduleId) => onOpenRealityCheck(moduleId)}
        onTurnIntoProof={onTurnIntoProof}
        compactHeaderAction={
          <button
            type="button"
            onClick={() => onOpenRealityCheck()}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-1.5 text-xs font-medium text-[#101828] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap"
          >
            Claim &amp; prove
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        }
      />

      {/* Compact due-for-retest & 14-day retention strip */}
      {retentionItems.length > 0 && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#101828]">Upcoming retests &amp; retention</h2>
            <span className="text-xs text-[#667085]">Keep / spaced-recall horizon · click any topic to retest</span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {retentionItems.map(({ mod, retestDate, delta, estRetention }) => (
              <button
                key={mod.id}
                type="button"
                onClick={() => onOpenRealityCheck(mod.id)}
                className="cursor-pointer rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-3 text-left transition-colors hover:border-[#1D4ED8] hover:bg-white"
              >
                <p className="truncate text-xs font-semibold text-[#101828]">{mod.title}</p>
                <p className="mt-1 flex items-center justify-between text-[11.5px] tabular-nums">
                  <span
                    className={
                      delta !== null && delta <= 0
                        ? 'font-medium text-[#B91C1C]'
                        : 'text-[#667085]'
                    }
                  >
                    {retestDate
                      ? delta !== null && delta <= 0
                        ? 'Retest due today'
                        : `Retest ${formatShortDate(retestDate)}`
                      : mod.calibration?.status === 'overconfident'
                        ? 'Schedule 2d retest'
                        : 'Reviewed'}
                  </span>
                  <span className="font-mono font-medium text-[#344054]">{estRetention}% recall</span>
                </p>
                <div className="mt-1.5">
                  <ProgressBar
                    percent={estRetention}
                    label={`${mod.title} estimated retention`}
                    tone={estRetention >= 78 ? 'success' : estRetention >= 55 ? 'warning' : 'danger'}
                    height={4}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main split: Prioritized micro-modules + Today's schedule queue */}
      <div className="grid items-start gap-8 lg:grid-cols-[1.5fr_1fr]">
        {/* Left: Micro-modules matrix */}
        <section className="rounded-xl border border-[#E4E7EC] bg-white">
          <div className="border-b border-[#EAECF0] p-5 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
                  Prioritized micro-modules
                </h2>
                <p className="mt-0.5 text-[13px] text-[#667085] tabular-nums">
                  {stats.totalModules} topics · {formatHours(stats.totalHours)} estimated hrs total
                </p>
              </div>

              <div className="inline-flex self-start rounded-lg bg-[#F2F4F7] p-1" role="group" aria-label="Filter modules">
                {(['all', 'remaining', 'completed'] as ModuleFilter[]).map((key) => {
                  const active = filter === key;
                  const label =
                    key === 'all'
                      ? `All (${stats.totalModules})`
                      : key === 'remaining'
                        ? `To do (${remainingCount})`
                        : `Done (${stats.completedModules})`;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={`min-h-[34px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667085]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search topics, units, or key terms"
                  aria-label="Search modules"
                  className="min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white py-2 pr-3 pl-9 text-sm text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
                />
              </div>
              <label htmlFor="module-sort-select" className="sr-only">
                Sort modules
              </label>
              <select
                id="module-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as ModuleSort)}
                className="min-h-[40px] rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#344054] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
              >
                <option value="priority">Sort: Highest priority</option>
                <option value="unit">Sort: Syllabus order</option>
                <option value="difficulty">Sort: Hardest first</option>
                <option value="hours">Sort: Longest first</option>
              </select>
            </div>
          </div>

          {filteredModules.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-[#475467]">No modules match your current filter.</p>
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setQuery('');
                }}
                className="mt-3 cursor-pointer text-sm font-medium text-[#1D4ED8] hover:underline"
              >
                Show all topics
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[#EAECF0]">
              {filteredModules.map((mod: StudyModule) => (
                <li
                  key={mod.id}
                  className="group flex items-start gap-2.5 px-4 py-4 transition-colors hover:bg-[#F9FAFB] sm:items-center sm:px-6"
                >
                  <button
                    type="button"
                    onClick={() => onToggleComplete(mod.id)}
                    aria-label={mod.completed ? `Mark ${mod.title} incomplete` : `Mark ${mod.title} complete`}
                    aria-pressed={mod.completed}
                    className="mt-0.5 flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#667085] transition-colors hover:bg-slate-100 sm:mt-0 focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    <span
                      className={`flex h-5 w-5 items-center justify-center rounded-md border transition-colors ${
                        mod.completed
                          ? 'border-[#047857] bg-[#047857] text-white'
                          : 'border-[#98A2B3] bg-white group-hover:border-[#1D4ED8]'
                      }`}
                    >
                      {mod.completed && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onOpenModule(mod.id)}
                      className={`cursor-pointer text-left text-[15px] font-medium leading-snug transition-colors hover:text-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                        mod.completed ? 'text-[#667085] line-through decoration-[#98A2B3]' : 'text-[#101828]'
                      }`}
                    >
                      {mod.title}
                    </button>
                    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12.5px] text-[#667085] tabular-nums">
                      <span>{mod.unit}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatHours(mod.estimatedHours)} hrs</span>
                      <span aria-hidden="true">·</span>
                      <span className={difficultyTextClass(mod.difficulty)}>{mod.difficulty}</span>
                      <span aria-hidden="true">·</span>
                      <span>Priority {mod.priority}</span>
                      {mod.masteryScore !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={mod.masteryScore >= 80 ? 'font-medium text-[#047857]' : 'text-[#344054]'}>
                            Quiz {mod.masteryScore}%
                          </span>
                        </>
                      )}
                      {mod.pyqFrequency && mod.pyqFrequency > 0 ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#1D4ED8]">
                            PYQ {mod.pyqFrequency}× ({mod.pyqMarks ?? 0}m)
                          </span>
                        </>
                      ) : null}
                      {mod.calibration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => onOpenRealityCheck(mod.id)}
                            className={`cursor-pointer font-medium hover:underline ${CALIBRATION_STATUS_META[mod.calibration.status].textClass}`}
                          >
                            {CALIBRATION_STATUS_META[mod.calibration.status].label} ({formatIllusionScore(mod.calibration.illusionScore)})
                          </button>
                        </>
                      )}
                      {mod.minutesSpent > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatDurationCompact(mod.minutesSpent)} logged</span>
                        </>
                      )}
                    </p>
                    {mod.priorityReason && (
                      <p
                        className={`mt-1 text-xs ${
                          mod.calibration?.status === 'overconfident' ? 'font-medium text-[#991B1B]' : 'text-[#475467]'
                        }`}
                      >
                        {mod.priorityReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenModule(mod.id)}
                      className="inline-flex min-h-[40px] cursor-pointer items-center gap-1 rounded-lg px-3 py-2 text-xs font-medium text-[#1D4ED8] transition-colors hover:bg-[#EFF6FF] whitespace-nowrap shrink-0"
                    >
                      Study
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteModule(mod.id)}
                      aria-label={`Remove ${mod.title}`}
                      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg text-[#98A2B3] opacity-70 transition-colors hover:bg-red-50 hover:text-[#B91C1C] hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Inline quick-add module */}
          <div className="border-t border-[#EAECF0] px-5 py-4 sm:px-6">
            {addingTopic ? (
              <form onSubmit={handleQuickAddSubmit} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Topic title (e.g., Red-Black Tree Insertion)"
                    className="min-h-[40px] rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  />
                  <input
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="Unit"
                    className="min-h-[40px] rounded-lg border border-[#D0D5DD] px-3 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-xs text-[#475467]">
                      Hours
                      <input
                        type="number"
                        step="0.5"
                        min="0.5"
                        max="6"
                        value={newHours}
                        onChange={(e) => setNewHours(e.target.value)}
                        className="min-h-[38px] w-20 rounded-lg border border-[#D0D5DD] px-2.5 py-1.5 font-mono text-sm text-[#101828] tabular-nums"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-[#475467]">
                      Difficulty
                      <select
                        value={newDifficulty}
                        onChange={(e) => setNewDifficulty(e.target.value as Difficulty)}
                        className="min-h-[38px] rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-sm text-[#101828]"
                      >
                        <option value="Easy">Easy</option>
                        <option value="Medium">Medium</option>
                        <option value="Hard">Hard</option>
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setAddingTopic(false)}
                      className="min-h-[38px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-[#475467] hover:text-[#101828]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="min-h-[38px] cursor-pointer rounded-lg bg-[#1D4ED8] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF]"
                    >
                      Add module
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingTopic(true)}
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 text-sm font-medium text-[#475467] transition-colors hover:text-[#1D4ED8]"
              >
                <Plus className="h-4 w-4" />
                Add a topic or lab chapter
              </button>
            )}
          </div>
        </section>

        {/* Right: Up-next daily study blocks */}
        <aside className="rounded-xl border border-[#E4E7EC] bg-white">
          <div className="border-b border-[#EAECF0] p-5 sm:p-6">
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              Daily sprint queue
            </h2>
            <p className="mt-0.5 text-[13px] text-[#667085] tabular-nums">
              Auto-fitted to {formatHours(activeSprint.dailyHours)} hrs/day
              {schedule.revisionDaysCount > 0
                ? ` · ${schedule.revisionDaysCount} revision day${schedule.revisionDaysCount > 1 ? 's' : ''} reserved`
                : ''}
            </p>
          </div>

          {schedule.isOverloaded && (
            <div className="flex items-start gap-2.5 border-b border-[#EAECF0] bg-[#FEF3F2] px-5 py-3.5 text-[13px] text-[#991B1B] sm:px-6">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="tabular-nums">
                {formatHours(schedule.unscheduledHours)} hrs overflow past your exam date. Raise daily pace to{' '}
                <span className="font-medium">{formatHours(schedule.recommendedDailyHours)} hrs/day</span> in Schedule.
              </p>
            </div>
          )}

          {queueDays.length === 0 ? (
            <div className="px-6 py-10 text-center text-sm text-[#475467]">
              All scheduled blocks are clear. Great pace ahead of the exam.
            </div>
          ) : (
            <div className="divide-y divide-[#EAECF0]">
              {queueDays.map((day) => (
                <div key={day.date} className="p-5 sm:p-6">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#101828]">
                      {day.isToday ? `Today — ${formatShortDate(day.date)}` : formatShortDate(day.date)}
                    </h3>
                    <span className="font-mono text-xs text-[#667085] tabular-nums">
                      {formatHours(day.totalHours)} / {formatHours(day.capacityHours)} hrs
                    </span>
                  </div>
                  <ul className="mt-3 divide-y divide-[#F2F4F7]">
                    {day.blocks.map((block) => (
                      <li key={block.id} className="py-3 first:pt-1 last:pb-0">
                        <button
                          type="button"
                          onClick={() => onOpenModule(block.moduleId)}
                          className="flex w-full cursor-pointer items-start justify-between gap-3 text-left transition-colors hover:text-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-inherit">{block.moduleTitle}</p>
                            <p className="mt-0.5 text-xs text-[#667085] tabular-nums">
                              {block.unit}
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              {block.sessionType}
                              {block.partLabel && (
                                <>
                                  <span aria-hidden="true" className="mx-1.5">·</span>
                                  {block.partLabel}
                                </>
                              )}
                              {moduleById.get(block.moduleId)?.calibration?.status === 'overconfident' && (
                                <>
                                  <span aria-hidden="true" className="mx-1.5">·</span>
                                  <span className="font-medium text-[#991B1B]">
                                    Moved up (illusion {formatIllusionScore(moduleById.get(block.moduleId)!.calibration!.illusionScore)})
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                          <span className="font-mono text-xs font-medium text-[#344054] whitespace-nowrap shrink-0 tabular-nums">
                            {formatHours(block.hours)} hrs
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-[#EAECF0] px-5 py-4 sm:px-6">
            <button
              type="button"
              onClick={onGoToSchedule}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 text-sm font-medium text-[#1D4ED8] transition-colors hover:text-[#1E40AF]"
            >
              View full {schedule.days.length}-day schedule
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </aside>
      </div>

      {/* Cross-subject readiness comparison table */}
      {sprints.length > 1 && (
        <section className="rounded-xl border border-[#E4E7EC] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAECF0] px-5 py-4 sm:px-6">
            <h2 className="text-base font-semibold text-[#101828]">Readiness across courses</h2>
            <span className="text-xs text-[#667085] tabular-nums">{sprints.length} saved locally</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#EAECF0] text-xs font-medium text-[#667085]">
                  <th className="py-3 pr-4 pl-5 sm:pl-6">Course</th>
                  <th className="px-4 py-3">Exam date</th>
                  <th className="px-4 py-3 text-right">Modules</th>
                  <th className="px-4 py-3 text-right">Remaining</th>
                  <th className="w-48 px-4 py-3">Readiness</th>
                  <th className="py-3 pr-5 pl-4 text-right sm:pr-6">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAECF0]">
                {sprints.map((sprint) => {
                  const sStats = computeSprintStats(sprint);
                  const isActive = sprint.id === activeSprint.id;
                  const confirming = confirmDeleteSprintId === sprint.id;
                  return (
                    <tr key={sprint.id} className={isActive ? 'bg-[#F8FAFF]' : 'hover:bg-[#F9FAFB]'}>
                      <td className="py-3.5 pr-4 pl-5 sm:pl-6">
                        <button
                          type="button"
                          onClick={() => onSelectSprint(sprint.id)}
                          className="cursor-pointer text-left font-medium text-[#101828] hover:text-[#1D4ED8]"
                        >
                          {sprint.courseTitle}
                        </button>
                        <div className="text-xs text-[#667085]">
                          {sprint.courseCode}
                          {isActive && ' · Viewing'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[13px] text-[#475467] tabular-nums whitespace-nowrap">
                        {formatFullDate(sprint.examDate)} · {daysLabel(sStats.daysRemaining)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-[13px] text-[#344054] tabular-nums">
                        {sStats.completedModules}/{sStats.totalModules}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-[13px] text-[#344054] tabular-nums">
                        {formatHours(sStats.remainingHours)} hrs
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <ProgressBar
                            percent={sStats.readinessPercent}
                            label={`${sprint.courseTitle} readiness`}
                            tone={sStats.readinessPercent >= 80 ? 'success' : 'primary'}
                            height={6}
                          />
                          <span className="w-10 text-right font-mono text-xs text-[#101828] tabular-nums">
                            {sStats.readinessPercent}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 pr-5 pl-4 text-right sm:pr-6 whitespace-nowrap">
                        {confirming ? (
                          <span className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteSprint(sprint.id);
                                setConfirmDeleteSprintId(null);
                              }}
                              className="cursor-pointer font-medium text-[#B91C1C] hover:underline"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSprintId(null)}
                              className="cursor-pointer text-[#667085] hover:text-[#101828]"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-3 text-xs font-medium">
                            {!isActive && (
                              <button
                                type="button"
                                onClick={() => onSelectSprint(sprint.id)}
                                className="cursor-pointer text-[#1D4ED8] hover:underline"
                              >
                                Open
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSprintId(sprint.id)}
                              className="cursor-pointer text-[#667085] hover:text-[#B91C1C]"
                            >
                              Remove
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
