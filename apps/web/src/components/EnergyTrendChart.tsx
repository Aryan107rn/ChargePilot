import { useState } from 'react';

export interface TrendPoint {
  label: string;
  baseline: number;
  actual: number;
}

interface EnergyTrendChartProps {
  points: TrendPoint[];
  unit?: string;
  baselineLabel?: string;
  actualLabel?: string;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0]!.x} ${coords[0]!.y}`;
  let d = `M ${coords[0]!.x.toFixed(1)} ${coords[0]!.y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i]!;
    const p1 = coords[i + 1]!;
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function EnergyTrendChart({
  points,
  unit = 'kWh',
  baselineLabel = 'MIDC ref',
  actualLabel = 'Highway est.',
}: EnergyTrendChartProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const width = 420;
  const height = 164;
  const padLeft = 42;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxVal = Math.max(
    1,
    ...points.flatMap((p) => [p.baseline, p.actual]),
  ) * 1.15;

  const toX = (i: number) =>
    points.length <= 1 ? padLeft : padLeft + (i / (points.length - 1)) * innerW;
  const toY = (v: number) => padTop + innerH - (v / maxVal) * innerH;

  const baselineCoords = points.map((p, i) => ({ x: toX(i), y: toY(p.baseline) }));
  const actualCoords = points.map((p, i) => ({ x: toX(i), y: toY(p.actual) }));
  const baselinePath = buildSmoothPath(baselineCoords);
  const actualPath = buildSmoothPath(actualCoords);

  const areaPath =
    actualCoords.length > 1
      ? `${actualPath} L ${actualCoords[actualCoords.length - 1]!.x} ${padTop + innerH} L ${actualCoords[0]!.x} ${padTop + innerH} Z`
      : '';

  const yTicks = [0, 0.33, 0.66, 1].map((t) => Math.round(maxVal * t));
  const activePoint = hoverIndex !== null ? points[hoverIndex] : null;
  const activeCoord = hoverIndex !== null ? actualCoords[hoverIndex] : null;

  return (
    <div className="relative flex flex-col">
      <div className="mb-2 flex items-center justify-end gap-4 text-[11px] text-[var(--cp-text-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--cp-text-subtle)]" />
          {baselineLabel}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--cp-accent)]" />
          {actualLabel}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        onMouseLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id="cpGoldArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--cp-accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--cp-accent)" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Y ticks */}
        {yTicks.map((tick) => {
          const y = toY(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="var(--cp-border)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--cp-text-subtle)"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Area fill under actual curve */}
        {areaPath && <path d={areaPath} fill="url(#cpGoldArea)" />}

        {/* Dashed reference curve */}
        <path
          d={baselinePath}
          fill="none"
          stroke="var(--cp-text-subtle)"
          strokeWidth="1.6"
          strokeDasharray="3 5"
          strokeLinecap="round"
        />

        {/* Animated gold solid curve */}
        <path
          d={actualPath}
          fill="none"
          stroke="var(--cp-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="cp-wire-draw"
          style={{ ['--dash-len' as string]: '700' }}
        />

        {/* X labels + invisible hover hit zones */}
        {points.map((p, i) => {
          const x = toX(i);
          const colW = points.length > 1 ? innerW / (points.length - 1) : innerW;
          return (
            <g key={p.label}>
              <text
                x={x}
                y={height - 6}
                textAnchor="middle"
                fontSize="10"
                fill={hoverIndex === i ? 'var(--cp-text)' : 'var(--cp-text-subtle)'}
              >
                {p.label}
              </text>
              <rect
                x={x - colW / 2}
                y={padTop}
                width={colW}
                height={innerH + 10}
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() => setHoverIndex(i)}
              />
            </g>
          );
        })}

        {/* Hover crosshair & marker */}
        {activeCoord && activePoint && (
          <g pointerEvents="none">
            <line
              x1={activeCoord.x}
              y1={padTop}
              x2={activeCoord.x}
              y2={padTop + innerH}
              stroke="var(--cp-accent-border)"
              strokeDasharray="2 3"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="5"
              fill="var(--cp-panel)"
              stroke="var(--cp-accent)"
              strokeWidth="2.2"
            />
          </g>
        )}
      </svg>

      {activePoint && (
        <div className="pointer-events-none absolute left-12 top-0 rounded-lg border border-[var(--cp-accent-border)] bg-[var(--cp-panel)] px-2.5 py-1.5 text-[11px] shadow-lg">
          <p className="font-semibold text-[var(--cp-text)]">{activePoint.label}</p>
          <p className="tabular-nums text-[var(--cp-accent)]">
            {actualLabel}: {activePoint.actual} {unit}
          </p>
          <p className="tabular-nums text-[var(--cp-text-muted)]">
            {baselineLabel}: {activePoint.baseline} {unit}
          </p>
        </div>
      )}
    </div>
  );
}
