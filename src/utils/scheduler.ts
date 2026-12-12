import type {
  CourseSprint,
  ScheduleBlock,
  ScheduleDay,
  SchedulePlan,
  SprintStats,
  StudyModule,
} from '../types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function toLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseLocalNoon(isoDate: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  }
  const [, y, m, d] = match;
  return new Date(Number(y), Number(m) - 1, Number(d), 12, 0, 0);
}

export function addDays(isoDate: string, offset: number): string {
  const base = parseLocalNoon(isoDate);
  return toLocalDateString(new Date(base.getTime() + offset * MS_PER_DAY));
}

export function getDaysUntil(examDate: string, fromDate: string = toLocalDateString()): number {
  const diff = parseLocalNoon(examDate).getTime() - parseLocalNoon(fromDate).getTime();
  return Math.round(diff / MS_PER_DAY);
}

export function formatShortDate(isoDate: string): string {
  const d = parseLocalNoon(isoDate);
  return d.toLocaleDateString('en-IN', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function formatFullDate(isoDate: string): string {
  const d = parseLocalNoon(isoDate);
  return d.toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}.0` : rounded.toFixed(1);
}

export function formatDurationCompact(minutes: number): string {
  if (minutes <= 0) return '0 min';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function getModuleReadiness(mod: StudyModule): number {
  if (mod.completed) {
    return mod.masteryScore !== null ? Math.max(80, mod.masteryScore) : 92;
  }
  if (mod.masteryScore !== null) {
    return Math.min(95, mod.masteryScore);
  }
  if (mod.minutesSpent > 0 && mod.estimatedHours > 0) {
    const ratio = mod.minutesSpent / (mod.estimatedHours * 60);
    return Math.min(40, Math.round(ratio * 45));
  }
  return 0;
}

export function computeSprintStats(sprint: CourseSprint): SprintStats {
  const modules = sprint.modules;
  const totalModules = modules.length;
  const completedModules = modules.filter((m) => m.completed).length;

  const totalHours = modules.reduce((acc, m) => acc + m.estimatedHours, 0);
  const remainingHours = modules
    .filter((m) => !m.completed)
    .reduce((acc, m) => acc + m.estimatedHours, 0);
  const loggedMinutes = modules.reduce((acc, m) => acc + m.minutesSpent, 0);

  let weightedReadiness = 0;
  if (totalHours > 0) {
    const sum = modules.reduce((acc, m) => acc + getModuleReadiness(m) * m.estimatedHours, 0);
    weightedReadiness = Math.round(sum / totalHours);
  }

  const quizzed = modules.filter((m) => m.masteryScore !== null);
  const avgQuizScore =
    quizzed.length > 0
      ? Math.round(quizzed.reduce((acc, m) => acc + (m.masteryScore ?? 0), 0) / quizzed.length)
      : null;

  const remainingSorted = [...modules]
    .filter((m) => !m.completed)
    .sort((a, b) => compareOverconfidenceFirst(a, b) || b.priority - a.priority);

  const nextPriorityModule =
    remainingSorted[0] ??
    [...modules].sort((a, b) => (a.masteryScore ?? 100) - (b.masteryScore ?? 100))[0] ??
    null;

  return {
    totalModules,
    completedModules,
    totalHours,
    remainingHours,
    loggedHours: Math.round((loggedMinutes / 60) * 10) / 10,
    readinessPercent: weightedReadiness,
    avgQuizScore,
    quizzedCount: quizzed.length,
    daysRemaining: getDaysUntil(sprint.examDate),
    nextPriorityModule,
  };
}

function roundHalf(n: number): number {
  return Math.max(0.5, Math.round(n * 2) / 2);
}

export function compareOverconfidenceFirst(a: StudyModule, b: StudyModule): number {
  const aRed = a.calibration?.status === 'overconfident' ? 1 : 0;
  const bRed = b.calibration?.status === 'overconfident' ? 1 : 0;
  if (aRed !== bRed) return bRed - aRed;
  if (aRed === 1 && bRed === 1) {
    const gapDiff = (b.calibration?.illusionScore ?? 0) - (a.calibration?.illusionScore ?? 0);
    if (gapDiff !== 0) return gapDiff;
  }
  return 0;
}

export function buildSchedulePlan(sprint: CourseSprint, startOffsetDays = 0): SchedulePlan {
  const today = toLocalDateString();
  const safeOffset = Math.max(0, Math.min(7, Math.round(startOffsetDays)));
  const startDate = addDays(today, safeOffset);
  const rawDaysRemaining = getDaysUntil(sprint.examDate, startDate);
  const spanDays = Math.max(1, Math.min(35, rawDaysRemaining > 0 ? rawDaysRemaining : 1));
  const dailyCap = Math.max(0.5, roundHalf(sprint.dailyHours));

  const remainingModules = sprint.modules
    .map((m, idx) => ({ m, idx }))
    .filter(({ m }) => !m.completed)
    .sort((a, b) => {
      const redOrder = compareOverconfidenceFirst(a.m, b.m);
      if (redOrder !== 0) return redOrder;
      if (sprint.focusMode === 'balanced') {
        const diffPriority = b.m.priority - a.m.priority;
        if (Math.abs(diffPriority) >= 8) return diffPriority;
        return a.idx - b.idx;
      }
      return b.m.priority - a.m.priority || a.idx - b.idx;
    })
    .map(({ m }) => m);

  const holidaySet = new Set(sprint.holidays ?? []);
  const activeDayCount = Array.from({ length: spanDays }, (_, i) => addDays(startDate, i)).filter(
    (d) => !holidaySet.has(d),
  ).length;
  const effectiveDays = Math.max(1, activeDayCount);

  const totalRemainingHours = remainingModules.reduce((acc, m) => acc + m.estimatedHours, 0);
  const totalCapacityHours = effectiveDays * dailyCap;

  // Reserve 1 revision day when span >= 4 active days and study fits (or 2 when >= 11 active days)
  let revisionDaysCount = 0;
  if (effectiveDays >= 11 && totalRemainingHours <= (effectiveDays - 2) * dailyCap) {
    revisionDaysCount = 2;
  } else if (effectiveDays >= 3 && totalRemainingHours <= (effectiveDays - 1) * dailyCap) {
    revisionDaysCount = 1;
  }

  const nonHolidayIndices: number[] = [];
  const days: ScheduleDay[] = Array.from({ length: spanDays }, (_, i) => {
    const date = addDays(startDate, i);
    const isHoliday = holidaySet.has(date) && spanDays > 1;
    if (!isHoliday) nonHolidayIndices.push(i);
    return {
      date,
      dayNumber: i + 1 + safeOffset,
      isToday: date === today,
      isRevisionDay: false,
      isHoliday,
      totalHours: 0,
      capacityHours: isHoliday ? 0 : dailyCap,
      blocks: [],
    };
  });

  const revisionIndexSet = new Set(
    revisionDaysCount > 0 ? nonHolidayIndices.slice(-revisionDaysCount) : [],
  );
  for (const rIdx of revisionIndexSet) {
    days[rIdx].isRevisionDay = true;
  }
  const studyDayCount = spanDays;

  // First slice modules across non-holiday, non-revision study days
  const moduleChunkCounts = new Map<string, number>();
  const pendingBlocks: Array<{ dayIdx: number; block: ScheduleBlock }> = [];
  let cursorDay = 0;
  let unscheduledHours = 0;

  for (const mod of remainingModules) {
    let left = roundHalf(mod.estimatedHours);
    while (left > 0.01 && cursorDay < studyDayCount) {
      const day = days[cursorDay];
      if (day.isHoliday || day.isRevisionDay) {
        cursorDay += 1;
        continue;
      }
      const available = Math.round((day.capacityHours - day.totalHours) * 2) / 2;
      if (available < 0.5) {
        cursorDay += 1;
        continue;
      }
      const maxSlice = dailyCap >= 3 ? Math.min(2.5, available) : available;
      const chunk = roundHalf(Math.min(left, maxSlice));
      const nextCount = (moduleChunkCounts.get(mod.id) ?? 0) + 1;
      moduleChunkCounts.set(mod.id, nextCount);

      const block: ScheduleBlock = {
        id: `${mod.id}-d${cursorDay}-p${nextCount}`,
        moduleId: mod.id,
        moduleTitle: mod.title,
        unit: mod.unit,
        difficulty: mod.difficulty,
        priority: mod.priority,
        hours: chunk,
        kind: 'study',
        sessionType: mod.sessionType,
        partLabel: undefined,
        completed: mod.completed,
        masteryScore: mod.masteryScore,
      };

      day.blocks.push(block);
      day.totalHours = Math.round((day.totalHours + chunk) * 2) / 2;
      pendingBlocks.push({ dayIdx: cursorDay, block });
      left = Math.round((left - chunk) * 2) / 2;

      if (day.totalHours >= day.capacityHours) {
        cursorDay += 1;
      }
    }

    if (left > 0.01) {
      unscheduledHours = Math.round((unscheduledHours + left) * 2) / 2;
    }
  }

  // Assign "Part x of y" tags only for split modules
  const partSeen = new Map<string, number>();
  for (const { block } of pendingBlocks) {
    const totalParts = moduleChunkCounts.get(block.moduleId) ?? 1;
    if (totalParts > 1) {
      const idx = (partSeen.get(block.moduleId) ?? 0) + 1;
      partSeen.set(block.moduleId, idx);
      block.partLabel = `Part ${idx} of ${totalParts}`;
    }
  }

  // Populate revision days with lowest-mastery and highest-priority modules
  if (revisionDaysCount > 0 && sprint.modules.length > 0) {
    const revisionPool = [...sprint.modules].sort((a, b) => {
      const redOrder = compareOverconfidenceFirst(a, b);
      if (redOrder !== 0) return redOrder;
      const scoreA = a.masteryScore ?? 55;
      const scoreB = b.masteryScore ?? 55;
      return scoreA - scoreB || b.priority - a.priority;
    });

    let poolIdx = 0;
    for (const d of revisionIndexSet) {
      const day = days[d];
      let remainingCap = Math.min(day.capacityHours, Math.max(1.5, dailyCap * 0.85));
      remainingCap = roundHalf(remainingCap);
      let addedToday = 0;

      while (remainingCap >= 0.5 && addedToday < 4 && poolIdx < revisionPool.length * 2) {
        const mod = revisionPool[poolIdx % revisionPool.length];
        poolIdx += 1;
        if (day.blocks.some((b) => b.moduleId === mod.id)) continue;
        const slot = roundHalf(Math.min(1.0, remainingCap));
        day.blocks.push({
          id: `rev-${mod.id}-d${d}`,
          moduleId: mod.id,
          moduleTitle: mod.title,
          unit: mod.unit,
          difficulty: mod.difficulty,
          priority: mod.priority,
          hours: slot,
          kind: 'revision',
          sessionType: 'Revision',
          completed: mod.completed,
          masteryScore: mod.masteryScore,
        });
        day.totalHours = Math.round((day.totalHours + slot) * 2) / 2;
        remainingCap = Math.round((remainingCap - slot) * 2) / 2;
        addedToday += 1;
      }
    }
  }

  const isOverloaded = unscheduledHours > 0;
  const recommendedDailyHours =
    totalRemainingHours > 0 ? roundHalf(Math.ceil((totalRemainingHours / spanDays) * 2) / 2) : dailyCap;

  return {
    days,
    daysRemaining: rawDaysRemaining,
    totalCapacityHours,
    totalRemainingHours,
    unscheduledHours,
    isOverloaded,
    recommendedDailyHours,
    revisionDaysCount,
  };
}
