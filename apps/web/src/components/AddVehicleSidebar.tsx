import { useMemo, useState } from 'react';
import { ArrowLeft, CarFront, ChevronRight, ExternalLink, Search, X, Zap } from 'lucide-react';
import type { CatalogModel, CatalogVariant, PlannerVehicle, VehicleVariantSummaryDTO } from '@chargepilot/shared';
import { BrandLogo } from './BrandLogo';
import { VehicleImage } from './VehicleImage';

interface Props {
  vehicles: CatalogModel[];
  plannerVariants: PlannerVehicle[];
  databaseVariants: VehicleVariantSummaryDTO[];
  selectedVariantId: string;
  datasetVersion: string;
  onSelectVariant: (id: string, label: string) => void;
  onClose: () => void;
  onSaveVehicle?: (id: string) => void;
  savingVehicle?: boolean;
  saveStatus?: string;
}

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const kw = (power?: number | null) => power ? `${power} kW` : 'Unconfirmed';
const range = (v: CatalogVariant) => `${v.rangeKm}${v.rangeHighKm ? '–' + v.rangeHighKm : ''} km`;
const matchesId = (m: CatalogModel, id: string) =>
  m.legacyVariantIds?.includes(id) || m.variants.some((v) => v.variantId === id);

export function matchesVehicle(model: CatalogModel, query: string) {
  const keywords = [model.model, model.make, model.body_type, ...model.variants.flatMap((v) =>
    [v.name, ...v.connectorCodes, String(v.rangeKm), v.connectorCodes.includes('CCS2') ? 'fast charging' : ''])];
  const text = normalize(keywords.join(' '));
  return query.trim().split(/\s+/).every((word) => text.includes(normalize(word)));
}

function SpecRows({ values }: { values: Record<string, string | null> }) {
  return (
    <dl className="divide-y divide-[var(--cp-border)] text-[13px]">
      {Object.entries(values).map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 py-2">
          <dt className="shrink-0 text-[var(--cp-text-muted)]">{label}</dt>
          <dd className="text-right font-semibold tabular-nums">{value || 'Unconfirmed'}</dd>
        </div>
      ))}
    </dl>
  );
}

function Source({ url, children }: { url: string; children: string }) {
  return <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[var(--cp-accent)] hover:underline">
    {children} <ExternalLink size={12} />
  </a>;
}

export function VariantDetails({ model, variant: v, planner }: {
  model: CatalogModel; variant: CatalogVariant; planner?: PlannerVehicle;
}) {
  const dc = v.connectorCodes.includes('CCS2');
  const ac = v.connectorCodes.includes('TYPE2_AC');
  const acOnly = v.dcSupported === false;
  const dcUnavailable = acOnly ? 'Not supported' : 'Unconfirmed';
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {[
          [v.cycle ? `Range · ${v.cycle}` : 'Listed range', range(v)],
          ['Battery', v.batteryKwh ? `${v.batteryKwh} kWh` : 'Unconfirmed'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-2xl bg-[var(--cp-accent-soft)] p-3">
            <p className="text-xs text-[var(--cp-text-muted)]">{label}</p>
            <p className="mt-1 text-base font-bold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-[var(--cp-text-muted)]">
        {v.everydayRange && <span className="mb-1 block font-semibold text-[var(--cp-text)]">
          Tata everyday range (C75) · {v.everydayRange} km
        </span>}
        {v.testedRangeKm && `CarDekho test · ${v.testedRangeKm} km. `}Actual range varies with speed, weather and battery health.
      </p>
      <section>
        <h3 className="flex items-center gap-1.5 text-sm font-bold"><Zap size={16} /> Charging</h3>
        <SpecRows values={{
          'AC connector': ac ? 'Type 2' : null,
          'DC connector': dc ? 'CCS2' : dcUnavailable,
          [v.maxAcKw ? 'Max AC input' : 'AC charger']: kw(v.maxAcKw ?? v.acKw),
          [v.maxDcKw ? 'Max DC input' : 'DC charger']: dc ? kw(v.maxDcKw ?? v.dcKw) : dcUnavailable,
          'AC charging time': v.acTime,
          'DC charging time': dc ? v.dcTime : dcUnavailable,
        }} />
        <p className="mt-1 text-xs leading-relaxed text-[var(--cp-text-muted)]">
          Charger ratings describe the listed setup. The vehicle may draw less.
          {model.connector_reference && ' Connector information uses an international reference. Confirm the inlet on your local model.'}
        </p>
      </section>
      {planner && (
        <details className="rounded-xl bg-[var(--cp-panel-subtle)] p-3 text-xs">
          <summary className="cursor-pointer font-semibold">How ChargePilot estimates this trip</summary>
          <p className="mt-2 leading-relaxed">We estimate usable energy at 95% of the listed battery size.
            Charging estimates use up to {kw(planner.planningAcKw)} AC
            {dc && ` and ${kw(planner.planningDcKw)} DC`}, limited by the station. {dc && 'DC power tapers as the battery fills.'}</p>
        </details>
      )}
      <section>
        <h3 className="text-sm font-bold">Vehicle specifications</h3>
        <SpecRows values={{ Manufacturer: model.make, 'Body style': model.body_type, Powertrain: model.powertrain,
          Drivetrain: v.drive, ...v.specs }} />
      </section>
      <div className="space-y-2 text-xs text-[var(--cp-text-muted)]">
        <h3 className="font-semibold">Sources</h3>
        <div className="flex flex-wrap gap-3">
          <Source url={model.image_source}>CarDekho India · photo</Source>
          {v.sourceUrl !== model.manufacturer_url && <Source url={v.sourceUrl}>Specifications</Source>}
          {model.manufacturer_url && <Source url={model.manufacturer_url}>Manufacturer</Source>}
          {model.additional_source && model.additional_source !== v.sourceUrl && <Source url={model.additional_source}>Charging details</Source>}
          {model.connector_reference && <Source url={model.connector_reference}>EV Database</Source>}
        </div>
        <p>Photo shows the model. Trim and colour may differ.</p>
      </div>
    </>
  );
}

function ModelDetails({ model, plannerVariants, databaseVariants, selectedVariantId, onSelectVariant, onSaveVehicle, savingVehicle, saveStatus, back }:
  Pick<Props, 'plannerVariants' | 'databaseVariants' | 'selectedVariantId' | 'onSelectVariant' | 'onSaveVehicle' | 'savingVehicle' | 'saveStatus'> & {
    model: CatalogModel; back: () => void;
  }) {
  const current = plannerVariants.find((v) => v.variantId === selectedVariantId && v.modelId === model.id);
  const [id, setId] = useState(selectedVariantId);
  const v = model.variants.find((item) => item.variantId === id)
    ?? model.variants.find((item) => item.batteryKwh === current?.grossCapacityKwh)
    ?? model.variants[0]!;
  const profile = plannerVariants.find((item) => item.variantId === v.variantId);
  const canPlan = !!v.batteryKwh && !!v.connectorCodes.length;
  const legacy = plannerVariants.filter((item) => model.legacyVariantIds?.includes(item.variantId)
    && !model.variants.some((variant) => variant.batteryKwh === item.grossCapacityKwh));
  const saved = databaseVariants.filter((item) =>
    normalize(item.manufacturerName).startsWith(normalize(model.make)) &&
    normalize(model.model.replace(model.make, '')).replace(/ev$/, '') === normalize(item.modelName).replace(/ev$/, ''));
  return (
    <>
      <div className="cp-scroll min-h-0 flex-1 touch-pan-y space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-5">
        <button type="button" className="cp-action md:hidden" onClick={back}><ArrowLeft size={16} /> All models</button>
        <div>
          <p className="text-xs font-semibold text-[var(--cp-accent)]">{model.body_type} · Electric</p>
          <h2 className="text-[22px] font-bold tracking-tight">{model.model}</h2>
        </div>
        <VehicleImage eager src={model.image_url} model={model.model} className="h-44 w-full sm:h-52" />
        <div>
          <h3 className="mb-2 text-sm font-bold">{model.variants.length > 1 ? 'Choose your variant' : 'Battery & drive'}</h3>
          <div className="flex flex-wrap gap-2">
            {model.variants.map((item) => (
              <button key={item.variantId} type="button" onClick={() => setId(item.variantId)}
                aria-pressed={v === item} className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold ${v === item
                  ? 'border-[var(--cp-accent)] bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]'
                  : 'border-[var(--cp-border)] hover:border-[var(--cp-accent)]'}`}>
                {item.name}
              </button>
            ))}
          </div>
        </div>
        <VariantDetails key={v.variantId} model={model} variant={v} planner={profile} />
        {(saved.length > 0 || legacy.length > 0) && (
          <details className="space-y-2 border-t border-[var(--cp-border)] pt-3 text-xs">
            <summary className="cursor-pointer font-semibold">Other saved or earlier profiles</summary>
            {legacy.map((item) => (
              <button type="button" key={item.variantId} className="cp-action block" onClick={() => onSelectVariant(item.variantId, item.label)}>
                Use {item.label} · {item.certifiedRangeKm} km
              </button>
            ))}
            {saved.map((item) => (
              <button type="button" key={item.variantId} className="cp-action block"
                onClick={() => onSelectVariant(item.variantId, model.model + ' · ' + item.variantName)}>
                Use {item.modelYear} {item.variantName} · {item.connectorCodes.join(' / ')}
              </button>
            ))}
          </details>
        )}
      </div>
      <div className="shrink-0 space-y-2 border-t border-[var(--cp-border)] p-3">
        {saveStatus && <p role="status" className="text-center text-xs">{saveStatus}</p>}
        {onSaveVehicle && canPlan && <button type="button" disabled={savingVehicle} onClick={() => onSaveVehicle(v.variantId)} className="cp-action w-full justify-center">
          {savingVehicle ? 'Saving…' : 'Save to my garage'}
        </button>}
        {canPlan ? (
          <button type="button" disabled={savingVehicle} className="cp-btn-primary flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl p-2 text-sm font-bold"
            onClick={() => onSelectVariant(v.variantId, model.model + ' · ' + v.name)}>
            <CarFront aria-hidden="true" size={17} /> Use this EV · {v.batteryKwh} kWh
          </button>
        ) : <p className="p-2 text-sm">Trip planning unavailable until the battery and charging port are confirmed.</p>}
      </div>
    </>
  );
}

export function AddVehicleSidebar(props: Props) {
  const { vehicles, selectedVariantId, datasetVersion, onClose } = props;
  const [search, setSearch] = useState('');
  const [make, setMake] = useState('');
  const [picked, setPicked] = useState('');
  const makes = useMemo(() => [...new Set(vehicles.map((v) => v.make))].sort(), [vehicles]);
  const matches = useMemo(() => vehicles.filter((v) => matchesVehicle(v, search))
    .sort((a, b) => a.model.localeCompare(b.model)), [vehicles, search]);
  const visible = matches.filter((m) => !make || m.make === make);
  const active = visible.find((m) => m.id === picked) ?? visible.find((m) => matchesId(m, selectedVariantId)) ?? visible[0];
  const reset = () => { setSearch(''); setMake(''); setPicked(''); };
  return (
    <section aria-label="Choose vehicle" className="cp-panel pointer-events-auto flex h-full max-h-[960px] w-full max-w-[1160px] flex-col overflow-hidden rounded-3xl">
      <header className="flex shrink-0 items-center gap-3 border-b border-[var(--cp-border)] px-4 py-3">
        <button type="button" onClick={onClose} aria-label="Back to trip" className="cp-action"><ArrowLeft size={18} /></button>
        <div className="flex-1">
          <h1 className="text-lg font-bold tracking-tight">Choose your EV</h1>
          <p className="text-xs text-[var(--cp-text-muted)]">India · {makes.length} companies · {vehicles.length} models</p>
        </div>
        <span className="hidden text-xs text-[var(--cp-text-muted)] sm:block">Catalog updated {datasetVersion}</span>
        <button type="button" onClick={onClose} aria-label="Close catalog" className="cp-action"><X size={18} /></button>
      </header>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={`min-h-0 w-full flex-col md:flex md:w-[48%] lg:w-[56%] ${picked ? 'hidden' : 'flex'}`}>
          <label className="m-3 flex shrink-0 items-center gap-2 rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 focus-within:border-[var(--cp-accent)]">
            <Search size={17} className="text-[var(--cp-text-muted)]" />
            <input type="search" value={search} aria-label="Search vehicles"
              onChange={(e) => { setSearch(e.target.value); setPicked(''); setMake(''); }}
              placeholder="Search company, model or battery" className="h-11 min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <nav aria-label="Manufacturers" className="cp-scroll flex shrink-0 gap-1 overflow-auto overscroll-contain px-3 pb-2 lg:w-[195px] lg:flex-col lg:border-r lg:border-[var(--cp-border)]">
              {['', ...makes].map((company) => {
                const count = company ? matches.filter((v) => v.make === company).length : matches.length;
                if (company && !count) return null;
                return (
                  <button type="button" key={company} aria-pressed={make === company} onClick={() => { setMake(company); setPicked(''); }}
                    className={`flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-2.5 text-left text-[13px] font-semibold ${make === company
                      ? 'bg-[var(--cp-accent-soft)] text-[var(--cp-accent)]' : 'hover:bg-[var(--cp-panel-subtle)]'}`}>
                    {company && <BrandLogo make={company} className="h-5 w-6" />}
                    {company || 'All companies'}
                    <span className="ml-auto text-xs tabular-nums text-[var(--cp-text-muted)]">{count}</span>
                  </button>
                );
              })}
            </nav>
            <div className="cp-scroll min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-3 pb-4" key={make + search}>
              {!active && <div className="py-8 text-center text-sm">No matching EVs. <button type="button" className="cp-action" onClick={reset}>Clear filters</button></div>}
              {visible.map((model, i) => (
                <div key={model.id}>
                  {visible[i - 1]?.make !== model.make && (
                    <h2 className="mb-1 mt-2 px-1 text-xs font-bold text-[var(--cp-text-muted)]">{model.make}</h2>
                  )}
                  <button type="button" aria-pressed={active === model} onClick={() => setPicked(model.id)}
                    className={`mb-1.5 flex w-full items-center gap-3 rounded-2xl border p-2 text-left transition ${active === model
                      ? 'border-[var(--cp-accent)] bg-[var(--cp-accent-soft)]' : 'border-transparent hover:bg-[var(--cp-panel-subtle)]'}`}>
                    <VehicleImage model={model.model} src={model.image_url} className="aspect-[3/2] w-[27%] max-w-28" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold">{model.model}</span>
                      <span className="mt-1 block text-xs text-[var(--cp-text-muted)]">
                        {model.battery_capacity_kwh && model.battery_capacity_kwh + ' kWh · '}{model.claimed_range_km} km
                      </span>
                      {matchesId(model, selectedVariantId) && <span className="text-xs font-semibold text-[var(--cp-accent)]">Current EV</span>}
                    </span>
                    <ChevronRight size={16} className="text-[var(--cp-text-muted)]" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        {active && (
          <article className={`min-h-0 min-w-0 flex-1 flex-col border-[var(--cp-border)] md:flex md:border-l ${picked ? 'flex' : 'hidden'}`}>
            <ModelDetails key={active.id} {...props} model={active} back={() => setPicked('')} />
          </article>
        )}
      </div>
    </section>
  );
}
