import type { UnifiedConnector, UnifiedConnectorCode, VehicleScope } from './types.js';

const INDIA_LAT_MIN = 6.0;
const INDIA_LAT_MAX = 38.0;
const INDIA_LNG_MIN = 68.0;
const INDIA_LNG_MAX = 98.0;

export function isValidIndiaCoord(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= INDIA_LAT_MIN &&
    lat <= INDIA_LAT_MAX &&
    lng >= INDIA_LNG_MIN &&
    lng <= INDIA_LNG_MAX
  );
}

/** Reject obvious crowdsourced unit typos (e.g., Watts pasted into kW field like 1000000 kW) */
export function sanitizePowerKw(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n) || n <= 0 || n > 500) return null;
  return Math.round(n * 100) / 100;
}

export function normalizeWhitespace(s: string | null | undefined): string {
  if (!s) return '';
  return s.replace(/\s+/g, ' ').trim();
}

export function normalizeForMatch(s: string | null | undefined): string {
  if (!s) return '';
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(ev|charging|charge|station|point|charger|hub|india|pvt|ltd|limited|private|the|near|opp|opposite|road|rd|street|st|highway|nh)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenJaccard(a: string, b: string): number {
  const na = normalizeForMatch(a);
  const nb = normalizeForMatch(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const setA = new Set(na.split(' ').filter((t) => t.length >= 2));
  const setB = new Set(nb.split(' ').filter((t) => t.length >= 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : inter / union;
}

const OPERATOR_RULES: Array<[RegExp, string]> = [
  [/tata\s*power|ez\s*charge/i, 'Tata Power EZ Charge'],
  [/charge\s*zone|chargezone/i, 'ChargeZone'],
  [/jio[\s-]*bp|pulse/i, 'Jio-bp pulse'],
  [/statiq/i, 'Statiq'],
  [/zeon/i, 'Zeon Charging'],
  [/hpcl|hp\s*echarge/i, 'HPCL eCharge'],
  [/bpcl|bharat\s*petroleum|edrive/i, 'BPCL eDrive'],
  [/iocl|indianoil|indian\s*oil|e-?charge/i, 'IndianOil e-charge'],
  [/ather/i, 'Ather Grid'],
  [/bolt\.?\s*earth|\bbolt\b/i, 'Bolt.Earth'],
  [/chargemod/i, 'chargeMOD'],
  [/relux/i, 'Relux Electric'],
  [/bescom|ev\s*mithra/i, 'BESCOM EV Mithra'],
  [/electriva/i, 'Electriva'],
  [/kazam/i, 'Kazam'],
  [/magenta/i, 'Magenta ChargeGrid'],
  [/glida|fortum/i, 'GLIDA (Fortum)'],
  [/ujoy/i, 'UJOY'],
  [/ola\s*(electric|hypercharger)/i, 'Ola Electric'],
  [/mg\s*(motor|ehub)/i, 'MG eHUB'],
  [/ecoplug/i, 'Ecoplug'],
];

export function canonicalOperator(raw: string | null | undefined): string {
  const clean = normalizeWhitespace(raw);
  if (!clean) return 'Unknown operator';
  for (const [pattern, label] of OPERATOR_RULES) {
    if (pattern.test(clean)) return label;
  }
  return clean;
}

export function normalizeStateName(raw: string | null | undefined): string | null {
  const clean = normalizeWhitespace(raw);
  if (!clean) return null;
  const low = clean.toLowerCase();
  if (low === 'nct of delhi' || low === 'new delhi') return 'Delhi';
  if (low.includes('jammu') && low.includes('kashmir')) return 'Jammu & Kashmir';
  if (low.includes('andaman')) return 'Andaman & Nicobar Islands';
  if (low.includes('dadra') || low.includes('daman')) return 'Dadra & Nagar Haveli and Daman & Diu';
  if (low === 'orissa') return 'Odisha';
  if (low === 'uttaranchal') return 'Uttarakhand';
  if (low === 'pondicherry') return 'Puducherry';
  return clean;
}

export function parseInrPrice(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = raw.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:\/\s*kwh|per\s*kwh)/i);
  const fallbackMatch = !match ? raw.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)/i) : null;
  const hit = match?.[1] ?? fallbackMatch?.[1];
  if (!hit) return null;
  const val = Number(hit);
  return Number.isFinite(val) && val >= 0 && val <= 150 ? Math.round(val * 100) / 100 : null;
}

export function mapConnectorStandard(
  rawType: string | null | undefined,
  rawCurrent?: string | null,
): { code: UnifiedConnectorCode; currentType: 'AC' | 'DC' } {
  const t = (rawType ?? '').toLowerCase().trim();
  const c = (rawCurrent ?? '').toUpperCase().trim();
  if (t.includes('ccs') || t.includes('combo')) return { code: 'CCS2', currentType: 'DC' };
  if (t.includes('chademo')) return { code: 'CHADEMO', currentType: 'DC' };
  if (t.includes('gb/t') || t.includes('gb-t') || t.includes('gbt') || t.includes('bharat dc')) {
    return { code: 'GBT_DC', currentType: 'DC' };
  }
  if (t.includes('lev')) return { code: 'LEV_AC', currentType: 'AC' };
  if (t.includes('type 2') || t.includes('type2') || t.includes('mennekes')) {
    return { code: 'TYPE2_AC', currentType: c === 'DC' ? 'DC' : 'AC' };
  }
  if (t.includes('3-pin') || t.includes('15a') || t.includes('bs 546') || t.includes('bharat ac') || t.includes('socket') || t.includes('wall')) {
    return { code: 'IEC_60309_15A', currentType: 'AC' };
  }
  if (c === 'DC') return { code: 'CCS2', currentType: 'DC' };
  return { code: 'TYPE2_AC', currentType: 'AC' };
}

export function inferVehicleScope(
  operatorName: string,
  name: string,
  connectors: UnifiedConnector[],
  vehicleClasses?: string[],
): VehicleScope {
  if (vehicleClasses?.length) {
    const only2W = vehicleClasses.every((v) => v.includes('two') || v.includes('three'));
    if (only2W) return 'TWO_WHEELER_ONLY';
    const has4W = vehicleClasses.some((v) => v.includes('four') || v.includes('car') || v.includes('bus'));
    if (has4W) return 'CAR_OR_UNKNOWN';
  }
  const hasCarDc = connectors.some(
    (c) => c.connectorCode === 'CCS2' || c.connectorCode === 'CHADEMO' || c.connectorCode === 'GBT_DC',
  );
  if (hasCarDc) return 'CAR_OR_UNKNOWN';

  const hasType2 = connectors.some((c) => c.connectorCode === 'TYPE2_AC');
  if (hasType2) return 'CAR_OR_UNKNOWN';

  const opLow = `${operatorName} ${name}`.toLowerCase();
  const is2WBrand =
    opLow.includes('ather') ||
    opLow.includes('ola ') ||
    opLow.includes('bolt.earth') ||
    opLow.includes('bounce') ||
    opLow.includes('yulu');
  if (is2WBrand && connectors.every((c) => c.connectorCode === 'LEV_AC' || c.connectorCode === 'IEC_60309_15A')) {
    return 'TWO_WHEELER_ONLY';
  }
  if (connectors.length > 0 && connectors.every((c) => c.connectorCode === 'LEV_AC')) {
    return 'TWO_WHEELER_ONLY';
  }
  return 'CAR_OR_UNKNOWN';
}

export function summarizeConnectors(connectors: UnifiedConnector[]): {
  connectorCodes: UnifiedConnectorCode[];
  currentTypes: Array<'AC' | 'DC'>;
  totalConnectors: number;
  maxPowerKw: number | null;
} {
  const codeSet = new Set<UnifiedConnectorCode>();
  const currentSet = new Set<'AC' | 'DC'>();
  let totalConnectors = 0;
  let maxPowerKw: number | null = null;
  for (const c of connectors) {
    codeSet.add(c.connectorCode);
    currentSet.add(c.currentType);
    totalConnectors += Math.max(1, c.count || 1);
    if (c.powerKw !== null && Number.isFinite(c.powerKw) && c.powerKw > 0 && c.powerKw <= 500) {
      maxPowerKw = maxPowerKw === null ? c.powerKw : Math.max(maxPowerKw, c.powerKw);
    }
  }
  return {
    connectorCodes: Array.from(codeSet),
    currentTypes: Array.from(currentSet),
    totalConnectors: Math.max(1, totalConnectors || 1),
    maxPowerKw,
  };
}
