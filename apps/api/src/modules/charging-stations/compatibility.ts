import type { ConnectorCode } from '@chargepilot/shared';

/**
 * Pure vehicle-to-station connector compatibility helper.
 * Returns matching connector codes and whether the station can supply DC fast charging to the vehicle.
 */
export function evaluateConnectorCompatibility(
  vehicleConnectorCodes: ConnectorCode[],
  stationConnectors: Array<{ connectorCode: ConnectorCode; connectorMaxPowerKw: number | null }>,
): { compatible: boolean; matchedCodes: ConnectorCode[]; maxCompatibleKw: number | null } {
  const vehicleSet = new Set(vehicleConnectorCodes);
  const matchedCodes: ConnectorCode[] = [];
  let maxKw: number | null = null;

  for (const sc of stationConnectors) {
    if (!vehicleSet.has(sc.connectorCode)) continue;
    if (!matchedCodes.includes(sc.connectorCode)) {
      matchedCodes.push(sc.connectorCode);
    }
    if (sc.connectorMaxPowerKw !== null) {
      maxKw = maxKw === null ? sc.connectorMaxPowerKw : Math.max(maxKw, sc.connectorMaxPowerKw);
    }
  }

  return {
    compatible: matchedCodes.length > 0,
    matchedCodes,
    maxCompatibleKw: maxKw,
  };
}
