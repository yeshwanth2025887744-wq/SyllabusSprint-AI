import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { formatIllusionScore } from '../data/calibrationData';
import type { CourseSprint, Difficulty, FocusMode, SchedulePlan, SprintStats, StudyModule } from '../types';
import { formatFullDate, formatHours, formatShortDate, toLocalDateString } from '../utils/scheduler';
import { buildMentorSummary, buildScheduleMarkdown, exportScheduleIcs } from '../utils/storage';
import { ProgressBar } from './ReadinessRing';

interface ScheduleViewProps {
  sprint: CourseSprint | null;
  stats: SprintStats | null;
  schedule: SchedulePlan | null;
  baseSchedule: SchedulePlan | null;
  missedDayOffset: number;
  onShiftMissedDay: (nextOffset: number) => void;
  onUpdateSettings: (patch: {
    examDate?: string;
    dailyHours?: number;
    focusMode?: FocusMode;
    afterCollegeStartHour?: number;
    holidays?: string[];
  }) => void;
  onOpenModule: (moduleId: string) => void;
  onToggleComplete: (moduleId: string) => void;
  onGoToDecomposer: () => void;
}

function difficultyTextClass(d: Difficulty): string {
  if (d === 'Hard') return 'text-[#B91C1C] font-medium';
  if (d === 'Medium') return 'text-[#B45309] font-medium';
  return 'text-[#047857] font-medium';
}

export function ScheduleView({
  sprint,
  stats,
  schedule,
  baseSchedule,
  missedDayOffset,
  onShiftMissedDay,
  onUpdateSettings,
  onOpenModule,
  onToggleComplete,
  onGoToDecomposer,
}: ScheduleViewProps) {
  const [showOpenDays, setShowOpenDays] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [copiedMentor, setCopiedMentor] = useState(false);
  const today = toLocalDateString();

  const visibleDays = useMemo(() => {
    if (!schedule) return [];
    if (showOpenDays) return schedule.days;
    return schedule.days.filter((d) => d.blocks.length > 0 || d.isToday || d.isHoliday);
  }, [schedule, showOpenDays]);

  const moduleById = useMemo(() => {
    if (!sprint) return new Map<string, StudyModule>();
    return new Map(sprint.modules.map((m) => [m.id, m]));
  }, [sprint]);

  const recoverySummary = useMemo(() => {
    if (missedDayOffset <= 0 || !baseSchedule || !schedule) return null;
    const shiftedTitles = Array.from(
      new Set(
        baseSchedule.days
          .slice(0, missedDayOffset)
          .flatMap((d) => d.blocks.filter((b) => b.kind === 'study').map((b) => b.moduleTitle)),
      ),
    );
    const extraOverflow = Math.max(
      0,
      Math.round((schedule.unscheduledHours - baseSchedule.unscheduledHours) * 2) / 2,
    );
    const lostRevision = Math.max(0, baseSchedule.revisionDaysCount - schedule.revisionDaysCount);
    return { shiftedTitles, extraOverflow, lostRevision, nextStart: schedule.days[0]?.date };
  }, [missedDayOffset, baseSchedule, schedule]);

  if (!sprint || !stats || !schedule) {
    return (
      <section className="mx-auto max-w-2xl rounded-xl border border-[#E4E7EC] bg-white px-8 py-14 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-[#101828]">No schedule to display</h1>
        <p className="mx-auto mt-2.5 max-w-md text-[15px] text-[#475467]">
          Decompose a course syllabus first to build an automatic day-by-day study plan leading up to your exam.
        </p>
        <button
          type="button"
          onClick={onGoToDecomposer}
          className="mt-6 inline-flex min-h-[42px] cursor-pointer items-center justify-center rounded-lg bg-[#1D4ED8] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1E40AF]"
        >
          Create a sprint
        </button>
      </section>
    );
  }

  const openBufferCount = schedule.days.filter((d) => d.blocks.length === 0 && !d.isToday).length;
  const utilizationPct =
    schedule.totalCapacityHours > 0
      ? Math.min(100, Math.round((schedule.totalRemainingHours / schedule.totalCapacityHours) * 100))
      : 0;

  const handleCopyMarkdown = async () => {
    try {
      const md = buildScheduleMarkdown(sprint, schedule);
      await navigator.clipboard.writeText(md);
      setCopiedMd(true);
      window.setTimeout(() => setCopiedMd(false), 2200);
    } catch {
      // Fallback ignored cleanly if clipboard permission denied in iframe
    }
  };

  const handleCopyMentor = async () => {
    try {
      const summary = buildMentorSummary(
        sprint,
        stats.readinessPercent,
        stats.completedModules,
        stats.remainingHours,
        stats.loggedHours,
      );
      await navigator.clipboard.writeText(summary);
      setCopiedMentor(true);
      window.setTimeout(() => setCopiedMentor(false), 2200);
    } catch {
      // ignore iframe clipboard restriction
    }
  };

  const toggleHoliday = (date: string) => {
    const existing = sprint.holidays ?? [];
    const next = existing.includes(date) ? existing.filter((d) => d !== date) : [...existing, date];
    onUpdateSettings({ holidays: next });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-[13px] font-medium text-[#667085] tabular-nums">
            {sprint.courseCode} · Exam {formatFullDate(sprint.examDate)} · {formatHours(schedule.totalRemainingHours)} hrs remaining
          </p>
          <h1 className="text-balance-safe mt-1 text-2xl font-bold tracking-tight text-[#101828] sm:text-3xl">
            Day-by-day study schedule
          </h1>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          {stats.daysRemaining > missedDayOffset + 1 && (
            <button
              type="button"
              onClick={() => onShiftMissedDay(missedDayOffset + 1)}
              className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition-colors hover:border-[#1D4ED8] hover:text-[#1D4ED8] whitespace-nowrap"
            >
              Missed a day? Recover
            </button>
          )}
          <button
            type="button"
            onClick={() => exportScheduleIcs(sprint, schedule)}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#475467] hover:bg-white hover:text-[#101828] whitespace-nowrap"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Export .ics
          </button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#475467] hover:bg-white hover:text-[#101828] whitespace-nowrap"
          >
            {copiedMd ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedMd ? 'Copied' : 'Copy Markdown'}
          </button>
          <button
            type="button"
            onClick={handleCopyMentor}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#475467] hover:bg-white hover:text-[#101828] whitespace-nowrap"
          >
            {copiedMentor ? <Check className="h-3.5 w-3.5 text-[#047857]" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedMentor ? 'Summary copied' : 'Copy mentor summary'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#475467] hover:bg-white hover:text-[#101828] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print PDF
          </button>
        </div>
      </div>

      {/* Encouraging missed-day recovery summary */}
      {recoverySummary && (
        <section
          aria-live="polite"
          className="no-print flex flex-col gap-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-4 text-sm text-[#1E3A8A] sm:flex-row sm:items-start sm:justify-between sm:px-6"
        >
          <div className="min-w-0">
            <p className="font-semibold">
              No stress — schedule rebuilt starting {recoverySummary.nextStart ? formatShortDate(recoverySummary.nextStart) : 'tomorrow'}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed">
              Your daily cap stayed safely at {formatHours(sprint.dailyHours)} hrs/day.{' '}
              {recoverySummary.shiftedTitles.length > 0
                ? `Moved forward: ${recoverySummary.shiftedTitles.join(', ')}. `
                : 'No pending blocks needed to move. '}
              {recoverySummary.lostRevision > 0
                ? `Absorbed ${recoverySummary.lostRevision} revision buffer day${recoverySummary.lostRevision > 1 ? 's' : ''} so nothing was dropped.`
                : recoverySummary.extraOverflow > 0
                  ? `${formatHours(recoverySummary.extraOverflow)} hrs of lowest-priority work overflowed — bump daily time slightly below or switch to One-Night Mode.`
                  : 'All remaining chapters still fit cleanly with your revision buffer intact.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onShiftMissedDay(0)}
            className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-lg border border-[#93C5FD] bg-white px-3 py-1.5 text-xs font-medium text-[#1E3A8A] hover:bg-blue-50 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restore today
          </button>
        </section>
      )}

      {/* Live tuning bar */}
      <section className="no-print rounded-xl border border-[#E4E7EC] bg-white p-5 sm:p-6">
        <div className="grid gap-5 md:grid-cols-[175px_1fr_195px_145px] md:items-end">
          <div>
            <label htmlFor="sched-exam-date" className="block text-xs font-medium text-[#475467]">
              Exam date
            </label>
            <input
              id="sched-exam-date"
              type="date"
              min={today}
              value={sprint.examDate}
              onChange={(e) => {
                if (e.target.value) onUpdateSettings({ examDate: e.target.value });
              }}
              className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] px-3 py-2 font-mono text-sm text-[#101828] tabular-nums focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            />
          </div>

          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="sched-daily-hours" className="text-xs font-medium text-[#475467]">
                Daily study budget
              </label>
              <span className="font-mono text-sm font-medium text-[#1D4ED8] tabular-nums">
                {formatHours(sprint.dailyHours)} hrs/day
              </span>
            </div>
            <div className="mt-3 pb-1">
              <input
                id="sched-daily-hours"
                type="range"
                min="1"
                max="10"
                step="0.5"
                value={sprint.dailyHours}
                onChange={(e) => onUpdateSettings({ dailyHours: Number(e.target.value) })}
                className="sprint-slider w-full"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sched-focus-mode" className="block text-xs font-medium text-[#475467]">
              Ordering strategy
            </label>
            <select
              id="sched-focus-mode"
              value={sprint.focusMode}
              onChange={(e) => onUpdateSettings({ focusMode: e.target.value as FocusMode })}
              className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            >
              <option value="exam">End-sem prep (priority)</option>
              <option value="balanced">Balanced (unit + priority)</option>
              <option value="backlog">Rapid backlog clear</option>
            </select>
          </div>

          <div>
            <label htmlFor="sched-start-hour" className="block text-xs font-medium text-[#475467]">
              Study starts (.ics)
            </label>
            <select
              id="sched-start-hour"
              value={sprint.afterCollegeStartHour ?? 18}
              onChange={(e) => onUpdateSettings({ afterCollegeStartHour: Number(e.target.value) })}
              className="mt-1.5 min-h-[40px] w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
            >
              <option value={9}>09:00 AM</option>
              <option value={14}>02:00 PM</option>
              <option value={17}>05:00 PM</option>
              <option value={18}>06:00 PM</option>
              <option value={19}>07:00 PM</option>
            </select>
          </div>
        </div>

        <div className="mt-5 border-t border-[#EAECF0] pt-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {schedule.isOverloaded ? (
              <div className="flex items-start gap-2 text-[13px] text-[#991B1B]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="tabular-nums">
                  Over capacity by {formatHours(schedule.unscheduledHours)} hrs before {formatFullDate(sprint.examDate)}.
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-[13px] text-[#065F46]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="tabular-nums">
                  {stats.completedModules === stats.totalModules
                    ? 'All modules completed — ready for final recap.'
                    : `All remaining topics fit comfortably (${utilizationPct}% of total capacity${
                        schedule.revisionDaysCount > 0
                          ? `, ${schedule.revisionDaysCount} revision day${schedule.revisionDaysCount > 1 ? 's' : ''} reserved`
                          : ''
                      }).`}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {schedule.isOverloaded && schedule.recommendedDailyHours <= 10 && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ dailyHours: schedule.recommendedDailyHours })}
                  className="min-h-[36px] cursor-pointer rounded-lg bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap tabular-nums"
                >
                  Set {formatHours(schedule.recommendedDailyHours)} hrs/day
                </button>
              )}
              {openBufferCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowOpenDays((prev) => !prev)}
                  className="cursor-pointer text-xs font-medium text-[#475467] hover:text-[#101828] whitespace-nowrap tabular-nums"
                >
                  {showOpenDays
                    ? 'Hide open buffer days'
                    : `Show ${openBufferCount} open buffer day${openBufferCount === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          </div>

          <div className="mt-3">
            <ProgressBar
              percent={stats.readinessPercent}
              label="Course readiness progress"
              tone={schedule.isOverloaded ? 'warning' : stats.readinessPercent >= 80 ? 'success' : 'primary'}
              height={6}
            />
          </div>
        </div>
      </section>

      {/* Day-by-day timeline */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white divide-y divide-[#EAECF0]">
        {visibleDays.map((day) => (
          <div
            key={day.date}
            className="grid gap-4 p-5 sm:p-6 md:grid-cols-[210px_1fr] md:gap-8"
          >
            <div>
              <p className="text-xs font-medium text-[#667085] tabular-nums">
                Day {day.dayNumber}
                {day.isToday && ' · Today'}
                {day.isHoliday && ' · Day off'}
                {!day.isHoliday && day.isRevisionDay && ' · Revision buffer'}
              </p>
              <h2 className="mt-0.5 text-base font-semibold text-[#101828]">
                {formatShortDate(day.date)}
              </h2>
              <p className="mt-1 font-mono text-xs text-[#667085] tabular-nums">
                {day.isHoliday
                  ? '0 hrs (skipped)'
                  : `${formatHours(day.totalHours)} / ${formatHours(day.capacityHours)} hrs planned`}
              </p>
              <button
                type="button"
                onClick={() => toggleHoliday(day.date)}
                className="no-print mt-2 cursor-pointer text-xs font-medium text-[#475467] hover:text-[#1D4ED8] hover:underline"
              >
                {day.isHoliday ? 'Restore study day' : 'Mark day off'}
              </button>
            </div>

            {day.isHoliday ? (
              <p className="self-center text-sm text-[#667085]">
                Marked off (holiday / fest / travel) — blocks reflowed automatically to your other days.
              </p>
            ) : day.blocks.length === 0 ? (
              <p className="self-center text-sm text-[#667085]">
                Open buffer day for catch-up, lab submissions, or past question papers.
              </p>
            ) : (
              <ul className="divide-y divide-[#F2F4F7]">
                {day.blocks.map((block, idx) => (
                  <li
                    key={block.id}
                    className="flex items-start gap-3 py-3 first:pt-0 last:pb-0 sm:items-center"
                  >
                    {block.kind === 'study' ? (
                      <button
                        type="button"
                        onClick={() => onToggleComplete(block.moduleId)}
                        aria-label={`Mark ${block.moduleTitle} complete`}
                        className="mt-0.5 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-slate-100 sm:mt-0"
                      >
                        <span
                          className={`flex h-4.5 w-4.5 items-center justify-center rounded border ${
                            block.completed
                              ? 'border-[#047857] bg-[#047857] text-white'
                              : 'border-[#98A2B3] bg-white'
                          }`}
                        >
                          {block.completed && <Check className="h-3 w-3 stroke-[2.5]" />}
                        </span>
                      </button>
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center font-mono text-xs text-[#1D4ED8] tabular-nums">
                        R{idx + 1}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenModule(block.moduleId)}
                        className="cursor-pointer text-left text-[15px] font-medium text-[#101828] transition-colors hover:text-[#1D4ED8]"
                      >
                        {block.moduleTitle}
                      </button>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#667085] tabular-nums">
                        <span>{block.unit}</span>
                        <span aria-hidden="true">·</span>
                        <span className={block.kind === 'revision' ? 'font-medium text-[#1D4ED8]' : ''}>
                          {block.kind === 'revision' ? 'Active recall & cram recap' : block.sessionType}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={difficultyTextClass(block.difficulty)}>{block.difficulty}</span>
                        <span aria-hidden="true">·</span>
                        <span>Priority {block.priority}</span>
                        {block.partLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{block.partLabel}</span>
                          </>
                        )}
                        {moduleById.get(block.moduleId)?.calibration?.status === 'overconfident' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#991B1B]">
                              Overconfident · moved up (illusion{' '}
                              {formatIllusionScore(moduleById.get(block.moduleId)!.calibration!.illusionScore)})
                            </span>
                          </>
                        )}
                      </p>
                      {moduleById.get(block.moduleId)?.calibration?.status === 'overconfident' &&
                        moduleById.get(block.moduleId)?.priorityReason && (
                          <p className="mt-0.5 text-xs text-[#7F1D1D]">
                            {moduleById.get(block.moduleId)!.priorityReason}
                          </p>
                        )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono text-xs font-medium text-[#344054] tabular-nums whitespace-nowrap">
                        {formatHours(block.hours)} hrs
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenModule(block.moduleId)}
                        className="no-print hidden min-h-[36px] cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] sm:inline-flex whitespace-nowrap"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
