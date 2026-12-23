import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  Gauge,
  ShieldAlert,
  Sparkles,
  Verified,
  Zap,
} from 'lucide-react';

const CORRIDOR_NODES = [
  { name: 'Nagpur', km: '0 km', note: 'Start · Vidarbha Hub' },
  { name: 'Amravati', km: '155 km', note: 'Expressway Interchange' },
  { name: 'Chh. Sambhajinagar', km: '420 km', note: 'Mid-corridor DC Hub' },
  { name: 'Sinnar / Nashik', km: '615 km', note: 'Pre-Ghat Top-up' },
  { name: 'Igatpuri / Kasara', km: '665 km', note: 'Steep Ghat Elevation' },
  { name: 'Mumbai', km: '790 km', note: 'Destination · EEH' },
];

export function LandingPage() {
  return (
    <div className="mx-auto max-w-[1320px] px-4 py-12 sm:px-6 lg:py-20">
      <section className="grid items-center gap-12 lg:grid-cols-[1.15fr_0.85fr]">
        <div>
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-lime-400/30 bg-lime-400/10 px-3.5 py-1 text-xs font-medium text-lime-300">
            <Sparkles className="h-3.5 w-3.5" />
            Phase 1 Foundation · Nagpur–Mumbai Corridor
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
            Your EV Journey.
            <br />
            <span className="text-lime-400">Intelligently Managed.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            ChargePilot models your exact Indian EV variant, physics-based energy consumption,
            elevation asymmetry, and compatible highway chargers—without guessing missing specs or
            fabricating live station status.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              to="/explore"
              className="inline-flex items-center gap-2 rounded-xl bg-lime-400 px-5 py-3 text-sm font-bold text-[#090E14] shadow-lg shadow-lime-400/20 transition hover:bg-lime-300"
            >
              <Compass className="h-4 w-4" />
              Explore Corridor Chargers
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/range"
              className="inline-flex items-center gap-2 rounded-xl border border-[#1E2A3A] bg-[#101722] px-5 py-3 text-sm font-semibold text-white transition hover:border-slate-500"
            >
              <Gauge className="h-4 w-4 text-lime-400" />
              Run Range Predictor
            </Link>
            <Link
              to="/vehicles"
              className="inline-flex items-center gap-2 rounded-xl border border-[#1E2A3A] bg-transparent px-5 py-3 text-sm font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              Inspect EV Database
            </Link>
          </div>
        </div>

        <div className="rounded-2xl border border-[#1E2A3A] bg-[#101722] p-6 shadow-2xl">
          <div className="mb-5 flex items-center justify-between border-b border-[#1E2A3A] pb-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-lime-400">
                Initial Corridor Focus
              </p>
              <h2 className="mt-1 text-lg font-bold text-white">Samruddhi Mahamarg & NH53</h2>
            </div>
            <span className="rounded-full border border-slate-700 bg-slate-800/70 px-3 py-1 font-mono text-xs text-slate-300">
              ~790 km
            </span>
          </div>

          <ol className="relative space-y-4 border-l border-[#1E2A3A] pl-5">
            {CORRIDOR_NODES.map((node, idx) => (
              <li key={node.name} className="relative">
                <span
                  className={`absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#101722] ${
                    idx === 0 || idx === CORRIDOR_NODES.length - 1
                      ? 'bg-lime-400'
                      : 'bg-slate-400'
                  }`}
                />
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{node.name}</span>
                  <span className="font-mono text-xs tabular-nums text-lime-300">{node.km}</span>
                </div>
                <p className="text-xs text-slate-400">{node.note}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mt-16 grid gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-[#1E2A3A] bg-[#101722] p-6">
          <Verified className="h-6 w-6 text-lime-400" />
          <h3 className="mt-4 text-base font-semibold text-white">Variant-Level Spec Provenance</h3>
          <p className="mt-2 text-sm text-slate-400">
            Certified MIDC/ARAI ranges are strictly separated from real-world tests and ChargePilot
            predictions. Missing aerodynamics or usable capacities stay explicitly unknown.
          </p>
        </div>

        <div className="rounded-2xl border border-[#1E2A3A] bg-[#101722] p-6">
          <Zap className="h-6 w-6 text-lime-400" />
          <h3 className="mt-4 text-base font-semibold text-white">Physics-Informed Consumption</h3>
          <p className="mt-2 text-sm text-slate-400">
            Computes rolling resistance, quadratic highway aero drag, summer AC load, rain, headwind,
            and asymmetric Kasara Ghat climb vs. capped regen—returning min/mid/max bands.
          </p>
        </div>

        <div className="rounded-2xl border border-[#1E2A3A] bg-[#101722] p-6">
          <ShieldAlert className="h-6 w-6 text-amber-400" />
          <h3 className="mt-4 text-base font-semibold text-white">Zero Fabricated Live Status</h3>
          <p className="mt-2 text-sm text-slate-400">
            Without a verified operator/OCPI feed, stations honestly display{' '}
            <span className="font-mono text-slate-200">UNKNOWN</span> status and{' '}
            <span className="font-mono text-amber-300">SIMULATED FIXTURE</span> tags when seeded for
            development.
          </p>
        </div>
      </section>
    </div>
  );
}
