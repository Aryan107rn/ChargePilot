import { describe, expect, it } from 'vitest';
import { evaluateConnectorCompatibility } from '../src/modules/charging-stations/compatibility.js';

describe('evaluateConnectorCompatibility', () => {
  it('marks MG Comet EV (Type 2 AC only) incompatible with CCS2-only fast charger', () => {
    const res = evaluateConnectorCompatibility(
      ['TYPE2_AC'],
      [{ connectorCode: 'CCS2', connectorMaxPowerKw: 60 }],
    );
    expect(res.compatible).toBe(false);
    expect(res.matchedCodes).toEqual([]);
    expect(res.maxCompatibleKw).toBeNull();
  });

  it('matches highest compatible connector power when multiple exist', () => {
    const res = evaluateConnectorCompatibility(
      ['CCS2', 'TYPE2_AC'],
      [
        { connectorCode: 'TYPE2_AC', connectorMaxPowerKw: 7.4 },
        { connectorCode: 'CCS2', connectorMaxPowerKw: 60 },
        { connectorCode: 'CCS2', connectorMaxPowerKw: 120 },
      ],
    );
    expect(res.compatible).toBe(true);
    expect(res.matchedCodes).toEqual(['TYPE2_AC', 'CCS2']);
    expect(res.maxCompatibleKw).toBe(120);
  });

  it('keeps maxCompatibleKw null when connector power is unknown', () => {
    const res = evaluateConnectorCompatibility(
      ['CCS2'],
      [{ connectorCode: 'CCS2', connectorMaxPowerKw: null }],
    );
    expect(res.compatible).toBe(true);
    expect(res.maxCompatibleKw).toBeNull();
  });
});
