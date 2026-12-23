import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TravelStrategy } from '../src/components/planner/TravelStrategy';
import { RouteChoices } from '../src/components/planner/RouteChoices';
import { chooseRoute, type TripResponse } from '../src/lib/route-choices';
import { measureRoute } from '../src/lib/route-progress';

describe('Route comparison and live progress', () => {
  it('changes road, station list, costs and time comparisons together', () => {
    const route = (id: string) => ({ id, label: id, distanceKm: 180, provider: 'OSRM_OSM' });
    const plan = (stationName: string, minutes: number) => ({
      feasible: true, predictedArrivalSocPct: 20, totalJourneyTimeMin: minutes, totalChargeTimeMin: 20,
      totalChargingCostInr: minutes * 2, stops: [{ stationName, stationId: stationName, estimatedCostInr: minutes * 2 }],
    });
    const data = {
      selectedRouteId: 'A', alternativeRoutes: [route('A'), route('B')],
      strategies: { fastest: plan('West', 150), balanced: plan('West', 180), cheapest: plan('West', 210) },
      otherRouteChoices: [{ routeId: 'B', allCorridorStations: [{ id: 'East' }],
        strategies: { fastest: plan('East', 170), balanced: plan('East', 180), cheapest: plan('East', 190) } }],
    } as unknown as TripResponse;
    const fast = chooseRoute(data, 'B', 'FASTEST')!;
    expect(fast.selectedPlan.route.id).toBe('B');
    expect(fast.allCorridorStations?.[0]?.id).toBe('East');
    expect(fast.alternativeRoutePlans?.map((p) => p.deltaMinFromBest)).toEqual([0, 20]);
    const cheap = chooseRoute(data, 'B', 'CHEAPEST')!;
    expect(cheap.alternativeRoutePlans?.map((p) => p.deltaMinFromBest)).toEqual([20, 0]);
    const html = renderToStaticMarkup(<RouteChoices routes={cheap.alternativeRoutes}
      plans={cheap.alternativeRoutePlans!} selected="B" units="METRIC" onSelect={() => {}} />);
    for (const text of ['1. Choose your route', 'Compare 2 routes', 'West', 'East', '₹420.00', '₹380.00']) expect(html).toContain(text);
    for (const text of ['Fastest', 'Balanced', 'Cheapest']) expect(html).not.toContain(text);
  });

  it('offers the three charging strategies for only the chosen road, even after reload', () => {
    const road = { id: 'B', label: 'Via NH 48' };
    const plan = (cost: number) => ({ route: road, feasible: true, totalJourneyTimeMin: 120, totalChargingCostInr: cost });
    const cached = {
      selectedRouteId: 'B', selectedPlan: plan(350), alternativeRoutes: [{ id: 'A' }, road],
      strategies: { fastest: plan(410), balanced: plan(350), cheapest: plan(250) },
    } as unknown as TripResponse;
    const cheap = chooseRoute(cached, 'B', 'CHEAPEST')!;
    expect(cheap.selectedPlan.route.id).toBe('B');
    expect(cheap.selectedPlan.totalChargingCostInr).toBe(250);
    expect(chooseRoute(cached, 'A', 'CHEAPEST')).toBeNull();
    const html = renderToStaticMarkup(<TravelStrategy road={cheap.selectedPlan.route.label}
      strategies={cheap.strategies} mode="CHEAPEST" onChangeRoad={() => {}} onSelect={() => {}} />);
    for (const label of ['Via NH 48', 'Change route', '2. How would you like to travel?', 'Fastest', 'Balanced',
      'Cheapest', '₹410.00', '₹350.00', '₹250.00']) expect(html).toContain(label);
    expect(html).not.toContain('Choose your route');
  });

  it('measures position along a sparse highway by distance, including between vertices', () => {
    const road = measureRoute([[75, 20], [75.01, 20], [76, 20]], 100);
    expect(road.at(50)?.[0]).toBeCloseTo(75.5);
    expect(road.locate([75.7, 20]).along).toBeCloseTo(70);
    expect(road.locate([75.7, 21]).offset).toBeGreaterThan(100);
  });
});
