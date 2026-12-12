import type { CourseSprint, SchedulePlan, WorkspaceState } from '../types';
import { formatFullDate, formatHours, toLocalDateString } from './scheduler';

const STORAGE_KEY = 'syllabussprint_workspace_v1';

export function loadWorkspace(fallbackFactory: () => WorkspaceState): WorkspaceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallbackFactory();
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    if (
      parsed &&
      parsed.version === 1 &&
      Array.isArray(parsed.sprints) &&
      typeof parsed.activeSprintId === 'string'
    ) {
      const mistakes = Array.isArray(parsed.mistakes) ? parsed.mistakes : [];
      const resolvedMistakesCount =
        typeof parsed.resolvedMistakesCount === 'number' && Number.isFinite(parsed.resolvedMistakesCount)
          ? parsed.resolvedMistakesCount
          : 0;

      const streakDays =
        typeof parsed.streakDays === 'number' && Number.isFinite(parsed.streakDays)
          ? Math.max(0, Math.round(parsed.streakDays))
          : 1;
      const lastActiveDate =
        typeof parsed.lastActiveDate === 'string' ? parsed.lastActiveDate : toLocalDateString();
      const dailyCommitment =
        parsed.dailyCommitment &&
        typeof parsed.dailyCommitment.date === 'string' &&
        typeof parsed.dailyCommitment.text === 'string'
          ? parsed.dailyCommitment
          : undefined;
      const commuteMinutesSaved =
        typeof parsed.commuteMinutesSaved === 'number' && Number.isFinite(parsed.commuteMinutesSaved)
          ? Math.max(0, Math.round(parsed.commuteMinutesSaved))
          : 0;
      const explanationHistory = Array.isArray(parsed.explanationHistory)
        ? parsed.explanationHistory
        : undefined;
      const examForecasts = Array.isArray(parsed.examForecasts) ? parsed.examForecasts : undefined;
      const classSubmissions = Array.isArray(parsed.classSubmissions)
        ? parsed.classSubmissions
        : undefined;

      if (parsed.sprints.length === 0) {
        return {
          version: 1,
          sprints: [],
          activeSprintId: '',
          activeModuleId: null,
          mistakes,
          resolvedMistakesCount,
          streakDays,
          lastActiveDate,
          dailyCommitment,
          commuteMinutesSaved,
          explanationHistory,
          examForecasts,
          classSubmissions,
        };
      }
      const activeExists = parsed.sprints.some((s) => s.id === parsed.activeSprintId);
      const activeSprint = activeExists
        ? parsed.sprints.find((s) => s.id === parsed.activeSprintId)!
        : parsed.sprints[0];
      const modExists = activeSprint.modules.some((m) => m.id === parsed.activeModuleId);
      return {
        version: 1,
        sprints: parsed.sprints,
        activeSprintId: activeSprint.id,
        activeModuleId: modExists ? (parsed.activeModuleId ?? null) : (activeSprint.modules[0]?.id ?? null),
        mistakes,
        resolvedMistakesCount,
        streakDays,
        lastActiveDate,
        dailyCommitment,
        commuteMinutesSaved,
        explanationHistory,
        examForecasts,
        classSubmissions,
      };
    }
  } catch {
    // Corrupted localStorage falls back cleanly to demo workspace
  }
  return fallbackFactory();
}

export function saveWorkspace(state: WorkspaceState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota exceptions cleanly
  }
}

function triggerDownload(content: string, mimeType: string, filename: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportWorkspaceJson(state: WorkspaceState): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'SyllabusSprint AI',
    ...state,
  };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    'application/json',
    `syllabussprint-plan-${toLocalDateString()}.json`,
  );
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function formatIcsLocalDateTime(isoDate: string, startMinutes: number): string {
  const compact = isoDate.replace(/-/g, '');
  const hrs = Math.floor(startMinutes / 60);
  const mins = startMinutes % 60;
  return `${compact}T${String(hrs).padStart(2, '0')}${String(mins).padStart(2, '0')}00`;
}

export function exportScheduleIcs(sprint: CourseSprint, schedule: SchedulePlan): void {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SyllabusSprint AI//Study Schedule//EN',
    'CALSCALE:GREGORIAN',
  ];

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  const startHour = sprint.afterCollegeStartHour ?? 18;
  for (const day of schedule.days) {
    if (day.isHoliday || day.blocks.length === 0) continue;
    let cursorMinutes = startHour * 60;
    for (const block of day.blocks) {
      const safeStart = Math.min(23 * 60 + 25, cursorMinutes);
      const durationMinutes = Math.max(30, Math.round(block.hours * 60));
      const endMinutes = Math.min(23 * 60 + 55, Math.max(safeStart + 15, safeStart + durationMinutes));
      cursorMinutes = safeStart;
      const prefix = block.kind === 'revision' ? 'Revision' : sprint.courseCode;
      const summary = `${prefix}: ${block.moduleTitle}${block.partLabel ? ` (${block.partLabel})` : ''}`;
      const description = `${sprint.courseTitle} — ${block.unit} | ${block.sessionType} | ${block.difficulty} | Priority ${block.priority}/100`;

      lines.push(
        'BEGIN:VEVENT',
        `UID:${block.id}@syllabussprint.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${formatIcsLocalDateTime(day.date, cursorMinutes)}`,
        `DTEND:${formatIcsLocalDateTime(day.date, endMinutes)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${escapeIcsText(description)}`,
        'END:VEVENT',
      );
      cursorMinutes = endMinutes + 10;
    }
  }

  lines.push('END:VCALENDAR');
  const safeCode = sprint.courseCode.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sprint';
  triggerDownload(lines.join('\r\n'), 'text/calendar;charset=utf-8', `syllabussprint-${safeCode}.ics`);
}

export function buildScheduleMarkdown(sprint: CourseSprint, schedule: SchedulePlan): string {
  const lines: string[] = [
    `# ${sprint.courseCode} — ${sprint.courseTitle}`,
    `Exam date: ${formatFullDate(sprint.examDate)} | Pace: ${formatHours(sprint.dailyHours)} hrs/day | Remaining: ${formatHours(schedule.totalRemainingHours)} hrs`,
    '',
  ];

  for (const day of schedule.days) {
    if (day.blocks.length === 0) continue;
    const tag = day.isToday ? ' (Today)' : day.isRevisionDay ? ' (Revision buffer)' : '';
    lines.push(`## Day ${day.dayNumber} — ${day.date}${tag} (${formatHours(day.totalHours)} hrs)`);
    for (const b of day.blocks) {
      const check = b.completed ? 'x' : ' ';
      const part = b.partLabel ? ` — ${b.partLabel}` : '';
      lines.push(
        `- [${check}] **${b.moduleTitle}**${part} (${formatHours(b.hours)} hrs · ${b.unit} · ${b.sessionType} · Priority ${b.priority})`,
      );
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function buildMentorSummary(
  sprint: CourseSprint,
  readinessPercent: number,
  completedModules: number,
  remainingHours: number,
  loggedHours: number,
): string {
  const red = sprint.modules.filter((m) => m.calibration?.status === 'overconfident');
  const proven = sprint.modules.filter((m) => m.calibration?.status === 'proven');
  const lines = [
    `SyllabusSprint AI — Progress Snapshot (${toLocalDateString()})`,
    `Course: ${sprint.courseCode} — ${sprint.courseTitle}`,
    `Exam date: ${formatFullDate(sprint.examDate)} | Daily pace: ${formatHours(sprint.dailyHours)} hrs/day`,
    `Readiness: ${readinessPercent}% | Modules completed: ${completedModules}/${sprint.modules.length}`,
    `Study time logged: ${formatHours(loggedHours)} hrs | Remaining work: ${formatHours(remainingHours)} hrs`,
    `Calibration map: ${proven.length} proven · ${red.length} flagged overconfident (moved to top of queue)`,
  ];
  if (red.length > 0) {
    lines.push(`Priority blind spots: ${red.map((m) => `${m.title} (claimed ${m.calibration!.claimedConfidence}%, proved ${m.calibration!.demonstratedScore}%)`).join('; ')}`);
  }
  return lines.join('\n');
}
