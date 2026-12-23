import { useState } from 'react';
import { ChevronDown, ChevronUp, Mountain, Zap } from 'lucide-react';
import type { ElevationSampleDTO, SocTrajectoryPointDTO } from '@chargepilot/shared';

interface RouteProfileStripProps {
  trajectory: SocTrajectoryPointDTO[];
  elevationProfile: ElevationSampleDTO[];
  totalDistanceKm: number;
  enrouteMinSocPct: number;
  leftOffsetClass?: string;
}

export function RouteProfileStrip({
  trajectory,
  elevationProfile,
  totalDistanceKm,
  enrouteMinSocPct,
  leftOffsetClass = 'lg:left-[404px]',
}: RouteProfileStripProps) {
  const [expanded, setExpanded] = useState(false);
  const [hoverX, setHoverX] = useState<number | null>(null);

  if (trajectory.length < 2 || totalDistanceKm <= 0) return null;

  const width = 680;
  const height = 104;
  const padL = 34;
  const padR = 14;
  const padT = 12;
  const padB = 20;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const toX = (km: number) => padL + (Math.max(0, Math.min(totalDistanceKm, km)) / totalDistanceKm) * innerW;
  const toSocY = (soc: number) => padT + innerH - (Math.max(0, Math.min(100, soc)) / 100) * innerH;

  const maxElev = Math.max(200, ...elevationProfile.map((e) => e.elevationM));
  const minElev = Math.min(0, ...elevationProfile.map((e) => e.elevationM));
  const elevSpan = Math.max(50, maxElev - minElev);
  const toElevY = (m: number) => padT + innerH - ((m - minElev) / elevSpan) * (innerH * 0.65);

  const socPath = trajectory
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(pt.distanceKm).toFixed(1)} ${toSocY(pt.socPct).toFixed(1)}`)
    .join(' ');
  const socArea = `${socPath} L ${toX(trajectory[trajectory.length - 1]!.distanceKm).toFixed(1)} ${(padT + innerH).toFixed(1)} L ${toX(trajectory[0]!.distanceKm).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`;

  const hasElev = elevationProfile.length >= 2 && maxElev - minElev > 15;
  const elevPath = hasElev
    ? elevationProfile
        .map((e, i) => `${i === 0 ? 'M' : 'L'} ${toX(e.distanceKm).toFixed(1)} ${toElevY(e.elevationM).toFixed(1)}`)
        .join(' ')
    : '';

  const reserveY = toSocY(enrouteMinSocPct);

  return (
    <div
      className={`cp-glass absolute bottom-3 right-3 z-20 hidden rounded-2xl transition-all sm:block left-3 ${leftOffsetClass}`}
      style={{ maxWidth: '760px' }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2 text-[11px] font-medium text-[var(--cp-text)]"
      >
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <Zap className="h-3.5 w-3.5 text-[var(--cp-accent)]" />
            Battery SOC Profile
          </span>
          {hasElev && (
            <span className="inline-flex items-center gap-1 text-[var(--cp-text-muted)]">
              <Mountain className="h-3.5 w-3.5" />
              Elevation ({Math.round(minElev)}–{Math.round(maxElev)} m)
            </span>
          )}
        </span>
        {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
      </button>

      {expanded && (
        <div className="px-3 pb-2.5">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[104px] w-full"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * width;
              setHoverX(Math.max(padL, Math.min(width - padR, relX)));
            }}
            onMouseLeave={() => setHoverX(null)}
          >
            <defs>
              <linearGradient id="cpAbSocGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--cp-accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--cp-accent)" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {/* Horizontal guides */}
            {[0, 50, 100].map((v) => (
              <g key={v}>
                <line
                  x1={padL}
                  y1={toSocY(v)}
                  x2={width - padR}
                  y2={toSocY(v)}
                  stroke="var(--cp-border)"
                  strokeWidth="1"
                />
                <text x={padL - 6} y={toSocY(v) + 3.5} textAnchor="end" fontSize="9" fill="var(--cp-text-subtle)">
                  {v}%
                </text>
              </g>
            ))}

            {/* Safety reserve line */}
            <line
              x1={padL}
              y1={reserveY}
              x2={width - padR}
              y2={reserveY}
              stroke="#ef4444"
              strokeWidth="1"
              strokeDasharray="3 4"
              opacity="0.7"
            />

            {/* Optional elevation profile backdrop */}
            {hasElev && (
              <path
                d={elevPath}
                fill="none"
                stroke="#64748b"
                strokeWidth="1.4"
                strokeDasharray="2 3"
                opacity="0.65"
              />
            )}

            {/* Sawtooth SOC fill + stroke */}
            <path d={socArea} fill="url(#cpAbSocGrad)" />
            <path d={socPath} fill="none" stroke="var(--cp-accent)" strokeWidth="2.3" strokeLinejoin="round" />

            {/* Stop dots */}
            {trajectory.map((pt, i) => (
              <circle
                key={`${pt.label}-${i}`}
                cx={toX(pt.distanceKm)}
                cy={toSocY(pt.socPct)}
                r={pt.event === 'START' || pt.event === 'DESTINATION' ? 3.8 : 3}
                fill={
                  pt.event === 'DESTINATION'
                    ? '#ef4444'
                    : pt.event === 'START'
                      ? '#22c55e'
                      : 'var(--cp-accent)'
                }
              />
            ))}

            {/* Distance ticks */}
            {[0, 0.25, 0.5, 0.75, 1].map((f) => {
              const km = Math.round(totalDistanceKm * f);
              return (
                <text
                  key={f}
                  x={toX(km)}
                  y={height - 4}
                  textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}
                  fontSize="9"
                  fill="var(--cp-text-subtle)"
                >
                  {km} km
                </text>
              );
            })}

            {hoverX !== null && (
              <line
                x1={hoverX}
                y1={padT}
                x2={hoverX}
                y2={padT + innerH}
                stroke="var(--cp-accent-border)"
                strokeWidth="1.2"
                strokeDasharray="2 2"
              />
            )}
          </svg>
        </div>
      )}
    </div>
  );
}
