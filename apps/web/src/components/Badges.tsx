import type {
  ConfidenceLevel,
  ReliabilityConfidenceLevel,
  StationStatus,
  VerificationStatus,
} from '@chargepilot/shared';

export function StationStatusBadge({ status }: { status: StationStatus }) {
  const styles: Record<StationStatus, { color: string; bg: string; dot: string; label: string }> = {
    AVAILABLE: {
      color: 'var(--cp-ok)',
      bg: 'var(--cp-ok-soft)',
      dot: 'var(--cp-ok)',
      label: 'Available',
    },
    OCCUPIED: {
      color: 'var(--cp-warn)',
      bg: 'var(--cp-warn-soft)',
      dot: 'var(--cp-warn)',
      label: 'Charging',
    },
    UNAVAILABLE: {
      color: 'var(--cp-err)',
      bg: 'var(--cp-err-soft)',
      dot: 'var(--cp-err)',
      label: 'Unavailable',
    },
    MAINTENANCE: {
      color: 'var(--cp-err)',
      bg: 'var(--cp-err-soft)',
      dot: 'var(--cp-err)',
      label: 'Maintenance',
    },
    FAULTED: {
      color: 'var(--cp-err)',
      bg: 'var(--cp-err-soft)',
      dot: 'var(--cp-err)',
      label: 'Faulted',
    },
    UNKNOWN: {
      color: 'var(--cp-text-muted)',
      bg: 'var(--cp-panel-subtle)',
      dot: 'var(--cp-text-subtle)',
      label: 'Unknown',
    },
  };
  const s = styles[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--cp-border)] px-2.5 py-0.5 text-[11px] font-medium"
      style={{ color: s.color, backgroundColor: s.bg }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.dot }} />
      {s.label}
    </span>
  );
}

export function SimulatedBadge() {
  return (
    <span
      className="inline-flex items-center rounded-full border border-dashed px-2 py-0.5 text-[10px] font-medium"
      style={{
        color: 'var(--cp-warn)',
        backgroundColor: 'var(--cp-warn-soft)',
        borderColor: 'var(--cp-accent-border)',
      }}
    >
      Demo fixture
    </span>
  );
}

export function ConfidenceBadge({
  level,
}: {
  level: ConfidenceLevel | ReliabilityConfidenceLevel;
}) {
  const palette: Record<string, { color: string; bg: string }> = {
    HIGH: { color: 'var(--cp-ok)', bg: 'var(--cp-ok-soft)' },
    MEDIUM: { color: 'var(--cp-info)', bg: 'var(--cp-info-soft)' },
    LOW: { color: 'var(--cp-warn)', bg: 'var(--cp-warn-soft)' },
    UNKNOWN: { color: 'var(--cp-text-muted)', bg: 'var(--cp-panel-subtle)' },
    INSUFFICIENT_DATA: { color: 'var(--cp-text-muted)', bg: 'var(--cp-panel-subtle)' },
  };
  const p = palette[level] ?? palette.UNKNOWN!;
  const label = level.toLowerCase().replace(/_/g, ' ');
  return (
    <span
      className="inline-flex items-center rounded-md border border-[var(--cp-border)] px-2 py-0.5 text-[10px] font-medium capitalize"
      style={{ color: p.color, backgroundColor: p.bg }}
    >
      {label}
    </span>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const palette: Record<VerificationStatus, { color: string; bg: string }> = {
    VERIFIED: { color: 'var(--cp-ok)', bg: 'var(--cp-ok-soft)' },
    PENDING: { color: 'var(--cp-warn)', bg: 'var(--cp-warn-soft)' },
    REJECTED: { color: 'var(--cp-err)', bg: 'var(--cp-err-soft)' },
    OUTDATED: { color: 'var(--cp-text-muted)', bg: 'var(--cp-panel-subtle)' },
  };
  const p = palette[status];
  return (
    <span
      className="inline-flex items-center rounded-md border border-[var(--cp-border)] px-2 py-0.5 text-[10px] font-medium capitalize"
      style={{ color: p.color, backgroundColor: p.bg }}
    >
      {status.toLowerCase()}
    </span>
  );
}
