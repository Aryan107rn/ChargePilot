export interface TrafficEstimate {
  factor: number;
  label: string;
  source: string;
  isFallback: boolean;
}

/**
 * Pluggable traffic adapter boundary.
 * Until a licensed traffic key (e.g., Mappls) is configured, honestly returns
 * an IST time-of-day highway congestion heuristic clearly labeled as fallback.
 */
export function estimateTrafficFactor(departureDate = new Date()): TrafficEstimate {
  // Convert to IST (UTC+5:30)
  const istHour = (departureDate.getUTCHours() + 5 + (departureDate.getUTCMinutes() + 30) / 60) % 24;
  if ((istHour >= 8 && istHour <= 11) || (istHour >= 17 && istHour <= 21)) {
    return {
      factor: 1.12,
      label: 'Peak city approach congestion (IST heuristic)',
      source: 'Time-of-day heuristic (no live traffic API connected)',
      isFallback: true,
    };
  }
  return {
    factor: 1.04,
    label: 'Normal highway flow (IST heuristic)',
    source: 'Time-of-day heuristic (no live traffic API connected)',
    isFallback: true,
  };
}
