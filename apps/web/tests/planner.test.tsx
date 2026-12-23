import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OptimizedPlanDTO } from '@chargepilot/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { TripCost } from '../src/components/planner/TripCost';
import { PlannerPage } from '../src/pages/PlannerPage';

describe('Trip planner', () => {
  it('offers route entry, vehicle choice and sample trips on the first visit', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient()}>
          <PlannerPage />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    for (const label of ['From', 'To', 'Change vehicle', 'Starting battery', 'Plan my trip', 'Try a sample trip']) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain('Recent places');
  });

  const plan = {
    feasible: true,
    estimatedTollInr: 70,
    totalChargingCostInr: 287.25,
    stops: [
      { stationName: 'West', stopOrder: 1, energyToChargeKwh: 10, estimatedCostInr: 187.25,
        pricing: { rateInrPerKwh: 18.5, sessionFeeInr: 2.25, usedFallbackRate: false } },
      { stationName: 'East', stopOrder: 2, energyToChargeKwh: 5, estimatedCostInr: 100,
        pricing: { rateInrPerKwh: 20, sessionFeeInr: 0, usedFallbackRate: true } },
    ],
  } as OptimizedPlanDTO;

  it('separates station charges, fees, running totals and tolls', () => {
    const html = renderToStaticMarkup(<TripCost plan={plan} />);
    for (const label of ['1. West', '2. East', '₹2.25 fee', '₹187.25', '₹20.00', 'assumed', 'So far ₹287.25', '₹357.25']) {
      expect(html).toContain(label);
    }
  });

  it('distinguishes a direct trip with unknown tolls from an infeasible plan', () => {
    const direct = { ...plan, stops: [], totalChargingCostInr: 0, estimatedTollInr: null };
    const html = renderToStaticMarkup(<TripCost plan={direct} />);
    expect(html).toContain('No charging stops needed');
    expect(html).toContain('Unknown · excluded');
    expect(html).not.toContain('Charging + tolls');
    expect(renderToStaticMarkup(<TripCost plan={{ ...direct, feasible: false }} />)).toBe('');
  });
});
