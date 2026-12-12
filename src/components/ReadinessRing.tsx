interface ReadinessRingProps {
  percent: number;
  label?: string;
}

export function ReadinessRing({ percent, label }: ReadinessRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const size = 148;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const statusText =
    label ??
    (clamped >= 80 ? 'Exam ready' : clamped >= 45 ? 'Building momentum' : clamped > 0 ? 'Early sprint' : 'Not started');

  const strokeClass =
    clamped >= 80 ? 'stroke-[#047857]' : clamped >= 45 ? 'stroke-[#1D4ED8]' : 'stroke-[#1D4ED8]';

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex h-[148px] w-[148px] items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={`Overall readiness ${clamped} percent, ${statusText}`}
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#EAECF0"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-3xl font-medium tracking-tight text-[#101828] tabular-nums">
            {clamped}%
          </span>
          <span className="mt-0.5 text-xs text-[#667085]">{statusText}</span>
        </div>
      </div>
    </div>
  );
}

interface ProgressBarProps {
  percent: number;
  label: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger';
  height?: number;
}

export function ProgressBar({ percent, label, tone = 'primary', height = 8 }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const fillColor =
    tone === 'success'
      ? '#047857'
      : tone === 'warning'
        ? '#B45309'
        : tone === 'danger'
          ? '#B91C1C'
          : '#1D4ED8';
  const rx = Math.round(height / 2);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      className="w-full overflow-hidden rounded-full bg-[#EAECF0]"
    >
      <svg width="100%" height={height} className="block" preserveAspectRatio="none">
        <rect
          x="0"
          y="0"
          width={`${clamped}%`}
          height={height}
          rx={rx}
          fill={fillColor}
        />
      </svg>
    </div>
  );
}
