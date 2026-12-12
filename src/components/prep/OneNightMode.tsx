import { useMemo, useState } from 'react';
import { ArrowRight, Coffee, RotateCcw } from 'lucide-react';
import { buildOneNightPlan } from '../../data/examToolsData';
import type { OneNightBucket, OneNightItem } from '../../data/examToolsData';
import type { CourseSprint } from '../../types';
import { formatDurationCompact, formatHours } from '../../utils/scheduler';
import { ProgressBar } from '../ReadinessRing';

interface OneNightModeProps {
  sprint: CourseSprint;
  onOpenModule: (moduleId: string, cramMode?: boolean) => void;
}

function formatOffset(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function OneNightMode({ sprint, onOpenModule }: OneNightModeProps) {
  const [hoursLeft, setHoursLeft] = useState(6.5);
  const [cadence, setCadence] = useState<'50-10' | '35-5'>('50-10');
  const [overrides, setOverrides] = useState<Record<string, OneNightBucket>>({});

  const plan = useMemo(
    () => buildOneNightPlan(sprint, hoursLeft, cadence, overrides),
    [sprint, hoursLeft, cadence, overrides],
  );

  const hasOverrides = Object.keys(overrides).length > 0;
  const totalPlannedMin = plan.totalActiveMinutes + plan.totalBreakMinutes;
  const budgetMin = Math.round(hoursLeft * 60);
  const overByMin = Math.max(0, totalPlannedMin - budgetMin);
  const gainPct = Math.max(0, plan.projectedCoveragePct - plan.baselineCoveragePct);

  const setBucket = (moduleId: string, bucket: OneNightBucket) => {
    setOverrides((prev) => ({ ...prev, [moduleId]: bucket }));
  };

  const renderBucketRow = (item: OneNightItem) => (
    <li key={item.module.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onOpenModule(item.module.id, item.bucket === 'skim')}
          className="cursor-pointer text-left text-[15px] font-medium text-[#101828] hover:text-[#1D4ED8]"
        >
          {item.module.title}
        </button>
        <p className="mt-0.5 text-xs text-[#667085] tabular-nums">
          {item.module.unit}
          <span aria-hidden="true" className="mx-1.5">·</span>
          Weight ~{item.weightSharePct}%
          <span aria-hidden="true" className="mx-1.5">·</span>
          Now {item.readiness}% ready
          {item.allocatedHours > 0 && (
            <>
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="font-mono text-[#101828]">{formatDurationCompact(item.allocatedHours * 60)} tonight</span>
            </>
          )}
        </p>
        <p className="mt-1 text-[13px] text-[#475467]">{item.reason}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <div className="inline-flex rounded-lg bg-[#F2F4F7] p-0.5" role="group" aria-label={`Set mode for ${item.module.title}`}>
          {(['study', 'skim', 'skip'] as OneNightBucket[]).map((b) => {
            const active = item.bucket === b;
            return (
              <button
                key={b}
                type="button"
                onClick={() => setBucket(item.module.id, b)}
                className={`min-h-[32px] cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                  active ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#667085] hover:text-[#101828]'
                }`}
              >
                {b}
              </button>
            );
          })}
        </div>
        {item.bucket !== 'skip' && (
          <button
            type="button"
            onClick={() => onOpenModule(item.module.id, item.bucket === 'skim')}
            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] whitespace-nowrap"
          >
            {item.bucket === 'skim' ? '60s cram' : 'Study'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="space-y-6">
      {/* Control panel */}
      <section className="rounded-xl border border-[#E4E7EC] bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#101828]">
              “I have one night” triage planner
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#475467]">
              Set the exact hours left before <span className="font-medium text-[#101828]">{sprint.courseCode}</span>. Topics are ranked by expected marks gained per hour using your current mastery and priority weights—swap any topic between Study, Skim, or Skip to simulate trade-offs.
            </p>
          </div>
          {hasOverrides && (
            <button
              type="button"
              onClick={() => setOverrides({})}
              className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[#D0D5DD] px-3 py-1.5 text-xs font-medium text-[#344054] hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset auto-pick
            </button>
          )}
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="panic-hours-slider" className="text-[13px] font-medium text-[#344054]">
                Hours left until exam
              </label>
              <span className="font-mono text-lg font-medium text-[#1D4ED8] tabular-nums">
                {formatHours(hoursLeft)} hrs
              </span>
            </div>
            <div className="mt-3">
              <input
                id="panic-hours-slider"
                type="range"
                min="2"
                max="16"
                step="0.5"
                value={hoursLeft}
                onChange={(e) => setHoursLeft(Number(e.target.value))}
                className="sprint-slider w-full"
              />
              <div className="mt-1.5 flex justify-between font-mono text-[11px] text-[#667085] tabular-nums">
                <span>2h</span>
                <span>5h</span>
                <span>8h</span>
                <span>12h</span>
                <span>16h</span>
              </div>
            </div>
          </div>

          <div>
            <span className="block text-[13px] font-medium text-[#344054]">Break cadence</span>
            <div className="mt-1.5 inline-flex rounded-lg bg-[#F2F4F7] p-1" role="group" aria-label="Break cadence">
              <button
                type="button"
                onClick={() => setCadence('50-10')}
                className={`min-h-[36px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                  cadence === '50-10' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                50m / 10m break
              </button>
              <button
                type="button"
                onClick={() => setCadence('35-5')}
                className={`min-h-[36px] cursor-pointer rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap ${
                  cadence === '35-5' ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                }`}
              >
                35m / 5m break
              </button>
            </div>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-6 border-t border-[#EAECF0] pt-5 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-[#667085]">Active focus</dt>
            <dd className="mt-1 font-mono text-lg font-medium text-[#101828] tabular-nums">
              {formatDurationCompact(plan.totalActiveMinutes)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#667085]">Short breaks</dt>
            <dd className="mt-1 font-mono text-lg font-medium text-[#101828] tabular-nums">
              {formatDurationCompact(plan.totalBreakMinutes)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#667085]">Study · Skim · Skip</dt>
            <dd className="mt-1 font-mono text-lg font-medium text-[#101828] tabular-nums">
              {plan.studyItems.length} · {plan.skimItems.length} · {plan.skipItems.length}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#667085]">Projected weight ready</dt>
            <dd className="mt-1 font-mono text-lg font-medium text-[#047857] tabular-nums">
              {plan.projectedCoveragePct}%
              {gainPct > 0 && <span className="ml-1 text-xs font-normal">(+{gainPct}%)</span>}
            </dd>
          </div>
        </dl>

        <div className="mt-4">
          <ProgressBar
            percent={plan.projectedCoveragePct}
            label="Projected exam-weight readiness"
            tone={overByMin > 0 ? 'warning' : 'success'}
            height={8}
          />
          {overByMin > 0 && (
            <p className="mt-2 text-xs font-medium text-[#B45309] tabular-nums">
              Your manual picks exceed {formatHours(hoursLeft)} hrs by {formatDurationCompact(overByMin)}. Move a topic to Skim/Skip or add hours.
            </p>
          )}
        </div>
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-[1.45fr_0.95fr]">
        {/* Left: Study / Skim / Skip triage bands */}
        <section className="rounded-xl border border-[#E4E7EC] bg-white divide-y divide-[#EAECF0]">
          <div className="p-6">
            <h3 className="text-sm font-semibold text-[#047857] tabular-nums">
              Study deeply ({plan.studyItems.length}) — highest marks per hour
            </h3>
            {plan.studyItems.length === 0 ? (
              <p className="mt-2 text-sm text-[#667085]">No full-depth blocks assigned for this window.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[#F2F4F7]">{plan.studyItems.map(renderBucketRow)}</ul>
            )}
          </div>

          <div className="p-6">
            <h3 className="text-sm font-semibold text-[#B45309] tabular-nums">
              Skim with 60s cram sheet ({plan.skimItems.length}) — fast partial-credit floor
            </h3>
            {plan.skimItems.length === 0 ? (
              <p className="mt-2 text-sm text-[#667085]">No skim topics right now.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[#F2F4F7]">{plan.skimItems.map(renderBucketRow)}</ul>
            )}
          </div>

          <div className="p-6">
            <h3 className="text-sm font-semibold text-[#667085] tabular-nums">
              Skip for tonight ({plan.skipItems.length}) — already strong or lowest ROI
            </h3>
            {plan.skipItems.length === 0 ? (
              <p className="mt-2 text-sm text-[#667085]">Every topic fits inside tonight’s window.</p>
            ) : (
              <ul className="mt-2 divide-y divide-[#F2F4F7]">{plan.skipItems.map(renderBucketRow)}</ul>
            )}
          </div>
        </section>

        {/* Right: Timed run-sheet with interleaved breaks */}
        <aside className="rounded-xl border border-[#E4E7EC] bg-white p-6">
          <h3 className="text-base font-semibold text-[#101828]">Tonight’s run-sheet</h3>
          <p className="mt-0.5 text-xs text-[#667085] tabular-nums">
            Relative timer blocks with {cadence === '50-10' ? '10-minute' : '5-minute'} resets built in
          </p>

          {plan.slots.length === 0 ? (
            <p className="mt-6 text-sm text-[#667085]">Move at least one topic to Study or Skim to build blocks.</p>
          ) : (
            <ol className="mt-4 divide-y divide-[#F2F4F7]">
              {plan.slots.map((slot) => (
                <li key={slot.id} className="flex items-start gap-3.5 py-3">
                  <span className="w-[88px] shrink-0 pt-0.5 font-mono text-[11.5px] text-[#667085] tabular-nums">
                    {formatOffset(slot.startMinute)}–{formatOffset(slot.endMinute)}
                  </span>
                  {slot.kind === 'break' ? (
                    <div className="min-w-0 flex-1 text-[#475467]">
                      <p className="flex items-center gap-1.5 text-xs font-medium">
                        <Coffee className="h-3.5 w-3.5 shrink-0 text-[#667085]" />
                        {slot.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#667085]">{slot.subtitle}</p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => slot.moduleId && onOpenModule(slot.moduleId, slot.kind === 'skim')}
                      className="min-w-0 flex-1 cursor-pointer text-left hover:text-[#1D4ED8]"
                    >
                      <p className="text-sm font-medium text-inherit">{slot.title}</p>
                      <p className="mt-0.5 text-xs text-[#667085]">{slot.subtitle}</p>
                    </button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
