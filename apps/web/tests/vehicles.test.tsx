import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { IndiaVehicleCatalog } from '@chargepilot/shared';
import data from '../../api/src/db/data/india-ev-catalog-2026.json';
import { AddVehicleSidebar, matchesVehicle, VariantDetails } from '../src/components/AddVehicleSidebar';

const catalog = data as IndiaVehicleCatalog;
const nexon = catalog.vehicles.find((m) => m.model === 'Tata Nexon EV')!;
const comet = catalog.vehicles.find((m) => m.model === 'MG Comet EV')!;

describe('Vehicle picker', () => {
  it('supports company, model, pack, plug and accent-insensitive search', () => {
    expect(matchesVehicle(nexon, 'Tata 30 kWh')).toBe(true);
    expect(matchesVehicle(nexon, 'Nexon CCS2')).toBe(true);
    expect(matchesVehicle(comet, 'CCS2')).toBe(false);
    expect(matchesVehicle(comet, 'Type 2')).toBe(true);
    expect(catalog.vehicles.some((v) => matchesVehicle(v, 'citroen ec3'))).toBe(true);
  });

  it('renders the selected model, sources and variant-specific specs in the company browser', () => {
    const html = renderToStaticMarkup(<AddVehicleSidebar vehicles={[comet, nexon]} datasetVersion={catalog.dataset_version}
      selectedVariantId="india-2026:ev-in-009" plannerVariants={[]} databaseVariants={[]}
      onSelectVariant={() => {}} onClose={() => {}} />);
    for (const text of ['All companies', 'MG', 'Tata', 'Choose your variant', '30 kWh', '45 kWh', '489 km',
      '7.2 kW', '60 kW', 'CCS2', 'Type 2', 'Use this EV', nexon.image_url, nexon.image_source]) {
      expect(html).toContain(text);
    }
  });

  it('distinguishes AC-only vehicles from missing information', () => {
    const html = renderToStaticMarkup(<VariantDetails model={comet} variant={comet.variants[0]!} />);
    expect(html).toContain('Not supported');
    expect(html).toContain('3.3 kW');
    expect(html).not.toContain('CCS2');
  });
});
