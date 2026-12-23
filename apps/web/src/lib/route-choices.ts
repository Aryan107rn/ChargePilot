import { summarizeRoutes, type OptimizationMode, type OptimizedPlanDTO } from '@chargepilot/shared';
import type { PlanResponseCache } from './journey-store';

type RouteChoice = Pick<PlanResponseCache, 'allCorridorStations' | 'stationSourceNote' | 'usedReferenceHubs' | 'hasCorridorGapFillOption'> & {
  routeId: string;
  strategies: Record<keyof PlanResponseCache['strategies'], Omit<OptimizedPlanDTO, 'route'>>;
};
export type TripResponse = PlanResponseCache & { otherRouteChoices?: RouteChoice[] };

// Keep the full comparison in memory. Only the chosen route's station list goes into local storage.
export function chooseRoute(data: TripResponse, id: string, mode: OptimizationMode): PlanResponseCache | null {
  const { otherRouteChoices = [], ...base } = data;
  const key = mode === 'FASTEST' ? 'fastest' : mode === 'CHEAPEST' ? 'cheapest' : 'balanced';
  // After a reload the current road still has all three strategies. Keep the
  // original comparison until full data for the other roads is available.
  if (!otherRouteChoices.length && id === base.selectedPlan?.route.id) {
    return { ...base, selectedPlan: base.strategies[key] };
  }
  const plans = base.alternativeRoutes.map((route) => {
    const choice = otherRouteChoices.find((c) => c.routeId === route.id);
    if (!choice && route.id !== base.selectedRouteId) return null;
    const source = choice ?? base;
    const strategies = {
      fastest: { ...source.strategies.fastest, route },
      balanced: { ...source.strategies.balanced, route },
      cheapest: { ...source.strategies.cheapest, route },
    };
    return { ...source, selectedRouteId: route.id, strategies, selectedPlan: strategies[key] };
  });
  const selected = plans.find((entry) => entry?.selectedRouteId === id);
  if (!selected || plans.some((entry) => !entry)) return null;
  return {
    ...base, ...selected,
    alternativeRoutePlans: summarizeRoutes(plans.map((entry) => entry!.selectedPlan)),
  };
}
