import type { PlannedStopDTO } from '@chargepilot/shared';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const formatInr = (amount: number) => rupees.format(amount);

export function formatSession(stop: PlannedStopDTO) {
  const { pricing } = stop;
  const energy = `${stop.energyToChargeKwh.toFixed(2)} kWh`;
  if (!pricing) return `${energy} · Replan for tariff`;
  const rate = formatInr(pricing.rateInrPerKwh);
  const fee = pricing.sessionFeeInr ? ` + ${formatInr(pricing.sessionFeeInr)} fee` : '';
  return `${energy} × ${rate}/kWh${pricing.usedFallbackRate ? ' (assumed)' : ''}${fee}`;
}
