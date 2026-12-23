import type { PlannerVehicle } from '@chargepilot/shared';

// Keep saved profile IDs selectable, and group the current catalog by company.
export function VehicleOptions({ vehicles }: { vehicles: PlannerVehicle[] }) {
  const groups = new Map<string, PlannerVehicle[]>();
  for (const v of vehicles) {
    const group = v.variantId.startsWith('seed-') ? 'Earlier profiles' : v.manufacturer;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(v);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([company, items]) => (
    <optgroup key={company} label={company}>
      {items.sort((a, b) => a.label.localeCompare(b.label)).map((item) => (
        <option key={item.variantId} value={item.variantId}>{item.label}</option>
      ))}
    </optgroup>
  ));
}
