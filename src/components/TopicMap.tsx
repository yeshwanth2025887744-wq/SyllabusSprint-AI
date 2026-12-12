import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleDashed,
} from 'lucide-react';
import { CALIBRATION_STATUS_META, formatIllusionScore } from '../data/calibrationData';
import type { CalibrationStatus, StudyModule } from '../types';
import { formatShortDate, toLocalDateString } from '../utils/scheduler';

type MapFilter = 'all' | CalibrationStatus;

interface TopicMapProps {
  modules: StudyModule[];
  selectedModuleId?: string | null;
  onSelectModule: (moduleId: string) => void;
  onTurnIntoProof?: (moduleId: string) => void;
  title?: string;
  subtitle?: string;
  compactHeaderAction?: React.ReactNode;
}

function StatusIcon({ status, className }: { status: CalibrationStatus; className?: string }) {
  if (status === 'overconfident') return <AlertCircle className={className} aria-hidden="true" />;
  if (status === 'shaky') return <AlertTriangle className={className} aria-hidden="true" />;
  if (status === 'proven') return <CheckCircle2 className={className} aria-hidden="true" />;
  return <CircleDashed className={className} aria-hidden="true" />;
}

const FILTER_ORDER: Array<{ id: MapFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'overconfident', label: 'Overconfident' },
  { id: 'shaky', label: 'Shaky' },
  { id: 'untested', label: 'Untested' },
  { id: 'proven', label: 'Proven' },
];

export function TopicMap({
  modules,
  selectedModuleId,
  onSelectModule,
  onTurnIntoProof,
  title = 'Knowledge illusion map',
  subtitle = 'Click any topic to claim your confidence and prove it on 3 unseen application questions.',
  compactHeaderAction,
}: TopicMapProps) {
  const [filter, setFilter] = useState<MapFilter>('all');

  const counts = useMemo(() => {
    const result: Record<CalibrationStatus, number> = {
      proven: 0,
      shaky: 0,
      overconfident: 0,
      untested: 0,
    };
    for (const mod of modules) {
      const status: CalibrationStatus = mod.calibration?.status ?? 'untested';
      result[status] += 1;
    }
    return result;
  }, [modules]);

  const visibleModules = useMemo(() => {
    const items = modules.filter((mod) => {
      if (filter === 'all') return true;
      return (mod.calibration?.status ?? 'untested') === filter;
    });

    const rank: Record<CalibrationStatus, number> = {
      overconfident: 0,
      shaky: 1,
      untested: 2,
      proven: 3,
    };

    return [...items].sort((a, b) => {
      const sa = a.calibration?.status ?? 'untested';
      const sb = b.calibration?.status ?? 'untested';
      if (rank[sa] !== rank[sb]) return rank[sa] - rank[sb];
      if (sa === 'overconfident' && sb === 'overconfident') {
        return (b.calibration?.illusionScore ?? 0) - (a.calibration?.illusionScore ?? 0);
      }
      return b.priority - a.priority;
    });
  }, [modules, filter]);

  return (
    <section className="rounded-xl border border-[#E4E7EC] bg-white p-5 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight text-[#101828]">{title}</h2>
          <p className="mt-0.5 text-[13.5px] text-[#475467]">{subtitle}</p>
        </div>
        {compactHeaderAction && <div className="shrink-0">{compactHeaderAction}</div>}
      </div>

      {/* Unboxed semantic legend + filter row */}
      <div className="mt-4 flex flex-col gap-3 border-b border-[#EAECF0] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] tabular-nums">
          <span className="inline-flex items-center gap-1 font-medium text-[#065F46]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.proven} Proven
          </span>
          <span aria-hidden="true" className="text-[#98A2B3]">·</span>
          <span className="inline-flex items-center gap-1 font-medium text-[#92400E]">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.shaky} Shaky
          </span>
          <span aria-hidden="true" className="text-[#98A2B3]">·</span>
          <span className="inline-flex items-center gap-1 font-medium text-[#991B1B]">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.overconfident} Overconfident
          </span>
          <span aria-hidden="true" className="text-[#98A2B3]">·</span>
          <span className="inline-flex items-center gap-1 text-[#475467]">
            <CircleDashed className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.untested} Untested
          </span>
        </p>

        <div className="overflow-x-auto">
          <div
            role="group"
            aria-label="Filter topic map by calibration state"
            className="inline-flex rounded-lg bg-[#F2F4F7] p-1"
          >
            {FILTER_ORDER.map((item) => {
              const active = filter === item.id;
              const count = item.id === 'all' ? modules.length : counts[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`min-h-[32px] cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active ? 'bg-white text-[#101828] shadow-2xs' : 'text-[#475467] hover:text-[#101828]'
                  }`}
                >
                  {item.label} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {visibleModules.length === 0 ? (
        <div className="py-8 text-center text-sm text-[#475467]">
          No topics in the {CALIBRATION_STATUS_META[filter as CalibrationStatus]?.label.toLowerCase()} state yet.{' '}
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="cursor-pointer font-medium text-[#1D4ED8] hover:underline"
          >
            Show all
          </button>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {visibleModules.map((mod) => {
            const cal = mod.calibration;
            const status: CalibrationStatus = cal?.status ?? 'untested';
            const meta = CALIBRATION_STATUS_META[status];
            const isSelected = selectedModuleId === mod.id;

            return (
              <div
                key={mod.id}
                className={`group flex min-h-[118px] flex-col justify-between rounded-lg border p-3.5 transition-colors ${meta.cardClass} ${isSelected ? meta.activeRingClass : ''}`}
              >
                <button
                  type="button"
                  onClick={() => onSelectModule(mod.id)}
                  className="flex flex-1 cursor-pointer flex-col justify-between text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1 text-[11.5px] font-semibold ${meta.textClass}`}>
                        <StatusIcon status={status} className="h-3.5 w-3.5 shrink-0" />
                        {meta.label}
                      </span>
                      <ArrowUpRight
                        className="h-3.5 w-3.5 shrink-0 text-[#667085] opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[13.5px] font-semibold leading-snug text-[#101828]">
                      {mod.title}
                    </p>
                  </div>

                  <div className="mt-3 w-full border-t border-black/6 pt-2">
                    {cal ? (
                      <>
                        <p className={`font-mono text-[11px] tabular-nums ${meta.mutedClass}`}>
                          Claim {cal.claimedConfidence}% · Proved {cal.demonstratedScore}% · Gap{' '}
                          <span className={`font-semibold ${meta.textClass}`}>
                            {formatIllusionScore(cal.illusionScore)}
                          </span>
                        </p>
                        {cal.nextRetestDate && (
                          <p
                            className={`mt-0.5 text-[11px] tabular-nums ${
                              cal.nextRetestDate <= toLocalDateString()
                                ? 'font-semibold text-[#991B1B]'
                                : meta.mutedClass
                            }`}
                          >
                            {cal.nextRetestDate <= toLocalDateString()
                              ? 'Retest due today'
                              : `Retest ${formatShortDate(cal.nextRetestDate)}`}
                            {cal.teachReport ? ' · Taught' : ''}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="text-[11.5px] text-[#667085] tabular-nums">
                        {mod.unit} · {meta.shortHint}
                      </p>
                    )}
                  </div>
                </button>

                {status === 'proven' && onTurnIntoProof && (
                  <button
                    type="button"
                    onClick={() => onTurnIntoProof(mod.id)}
                    className="mt-2 inline-flex cursor-pointer items-center gap-1 self-start text-[11.5px] font-semibold text-[#065F46] underline-offset-4 hover:underline"
                  >
                    Turn mastery into proof
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
