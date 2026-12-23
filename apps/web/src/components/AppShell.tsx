import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  MapPin,
  ChartNoAxesColumn,
  Gauge,
  Info,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuthStore } from '../lib/auth-store';
import { useJourneyStore } from '../lib/journey-store';
import { useLangStore } from '../lib/lang-store';
import { useMapSurfaceStore } from '../lib/map-surface-store';
import { useThemeStore } from '../lib/theme-store';
import { ChargePilotLogo } from './ChargePilotLogo';

const RouteMap = lazy(() => import('./RouteMap').then((module) => ({ default: module.RouteMap })));

export function AppShell() {
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

  const isUnifiedMapRoute =
    pathname === '/' ||
    pathname.startsWith('/planner') ||
    pathname.startsWith('/live') ||
    pathname.startsWith('/vehicles');
  const isFullBleed = isUnifiedMapRoute || pathname.startsWith('/explore');

  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const selectedVariantLabel = useJourneyStore((s) => s.selectedVariantLabel);
  const lang = useLangStore((s) => s.lang);
  const toggleLang = useLangStore((s) => s.toggleLang);
  const mode = useThemeStore((s) => s.mode);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const surface = useMapSurfaceStore();

  const isAdmin =
    user?.role === 'ADMIN' || user?.role === 'DATA_VERIFIER' || user?.role === 'MODERATOR';

  const go = (to: string) => {
    setMenuOpen(false);
    navigate(to);
  };

  const navRowClass = (active: boolean) =>
    `flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[13px] transition ${
      active
        ? 'bg-[var(--cp-accent-soft)] font-semibold text-[var(--cp-accent)]'
        : 'font-medium text-[var(--cp-text)] hover:bg-[var(--cp-panel-subtle)]'
    }`;

  return (
    <div className="relative min-h-dvh w-full bg-[var(--cp-canvas)] text-[var(--cp-text)]">
      {isUnifiedMapRoute && (
        <div className="fixed inset-0 z-0">
          <Suspense fallback={<div className="cp-map-loading" role="status">Loading map…</div>}>
            <RouteMap
              coordinates={surface.coordinates}
              alternativeRoutes={surface.alternativeRoutes}
              alternativeRoutePlans={surface.alternativeRoutePlans}
              selectedRouteId={surface.selectedRouteId}
              stops={surface.stops}
              allStations={surface.allStations}
              startSocPct={surface.startSocPct}
              arrivalSocPct={surface.arrivalSocPct}
              showChargersLayer={surface.showChargersLayer}
              livePosition={surface.livePosition}
              followVehicle={surface.followVehicle}
              goBackRoute={surface.goBackRoute}
              moveForwardRoute={surface.moveForwardRoute}
              goBackSafe={surface.goBackSafe}
              moveForwardSafe={surface.moveForwardSafe}
              addPinMode={surface.addPinMode}
              panelOpen={surface.panelOpen}
              bottomInsetPx={surface.bottomInsetPx}
              focusCenter={surface.focusCenter}
              onSelectStation={surface.onSelectStation}
              onSelectRoute={surface.onSelectRoute}
              onMapClickAddPin={surface.onMapClickAddPin}
              heightClass="h-full"
            />
          </Suspense>
        </div>
      )}

      {(pathname === '/' || pathname === '/planner') && (
        <nav aria-label="Trip tools" className="cp-panel fixed right-28 top-3 z-20 hidden items-center gap-1 rounded-full px-2 py-1 lg:flex">
          <Link className="cp-action" to="/explore"><MapPin size={16} /> Find chargers</Link>
          <Link className="cp-action" to="/range"><Gauge size={16} /> Check range</Link>
          <Link className="cp-action" to="/analytics"><ChartNoAxesColumn size={16} /> Trip history</Link>
        </nav>
      )}

      {!menuOpen && (
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          title="Menu"
          className="cp-panel fixed right-3 top-3 z-40 flex h-9 w-9 items-center justify-center rounded-full text-[var(--cp-text)] transition hover:border-[var(--cp-accent-border)]"
        >
          <Menu className="h-4 w-4" />
        </button>
      )}

      {menuOpen && (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Close menu backdrop"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-transparent"
          />
          <aside
            aria-label="Menu"
            className="cp-panel fixed right-3 top-3 z-10 flex max-h-[calc(100dvh-2rem)] w-[min(292px,calc(100%-1.5rem))] flex-col overflow-y-auto rounded-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--cp-border)] px-4 py-3">
              <span className="flex items-center gap-2 text-base font-bold tracking-tight">
                <ChargePilotLogo size={26} /> ChargePilot
              </span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="rounded-full p-1 text-[var(--cp-text-muted)] transition hover:bg-[var(--cp-panel-subtle)] hover:text-[var(--cp-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="py-1">
              <button
                type="button"
                onClick={() => go(user ? '/garage' : '/auth')}
                className={navRowClass(pathname === '/auth' || pathname === '/garage')}
              >
                <span className="truncate">{user ? user.fullName : 'Account & Sign In'}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
              </button>

              <Link
                to="/"
                onClick={() => setMenuOpen(false)}
                className={navRowClass(pathname === '/' || pathname.startsWith('/planner'))}
              >
                <span>Plan Trip</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
              </Link>

              <Link
                to="/vehicles"
                onClick={() => setMenuOpen(false)}
                className={navRowClass(pathname.startsWith('/vehicles'))}
              >
                <span className="truncate">
                  {selectedVariantLabel ? `Vehicle · ${selectedVariantLabel}` : 'Vehicle'}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
              </Link>

              <Link
                to="/explore"
                onClick={() => setMenuOpen(false)}
                className={navRowClass(pathname.startsWith('/explore'))}
              >
                <span>Charging Stations</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
              </Link>

              <Link
                to="/live"
                onClick={() => setMenuOpen(false)}
                className={navRowClass(pathname.startsWith('/live'))}
              >
                <span>Drive · Live map</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
              </Link>

              {([
                ['/range', 'Check driving range'],
                ['/simulator', 'Compare trip scenarios'],
                ['/overview', 'Dashboard'],
              ] as const).map(([path, title]) => (
                <button key={path} type="button" onClick={() => go(path)} className={navRowClass(pathname === path)}>
                  {title}<ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
                </button>
              ))}

              <button
                type="button"
                onClick={toggleTheme}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-[var(--cp-text)] transition hover:bg-[var(--cp-panel-subtle)]"
              >
                <span>Appearance</span>
                <span className="text-[12px] text-[var(--cp-text-muted)]">
                  {mode === 'dark' ? 'Dark' : 'Light'}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleLang}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[13px] font-medium text-[var(--cp-text)] transition hover:bg-[var(--cp-panel-subtle)]"
              >
                <span>Place Names</span>
                <span className="text-[12px] font-medium text-[var(--cp-accent)]">
                  {lang === 'en' ? 'English' : 'हिन्दी'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => go('/analytics')}
                className={navRowClass(pathname.startsWith('/analytics'))}
              >
                <span>Drive History</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => go('/admin')}
                  className={navRowClass(pathname.startsWith('/admin'))}
                >
                  <span>Admin</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-45" />
                </button>
              )}

              {user && (
                <button
                  type="button"
                  onClick={() => {
                    void logout().finally(() => queryClient.clear());
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-[13px] font-medium text-[var(--cp-err)] transition hover:bg-[var(--cp-err-soft)]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--cp-border)] bg-[var(--cp-panel-subtle)]/55 px-4 py-2.5 text-[11px] text-[var(--cp-text-muted)]">
              <span className="tabular-nums">Station data sources</span>
              <Link
                to="/explore"
                onClick={() => setMenuOpen(false)}
                title="View station data sources"
                className="text-[var(--cp-text-subtle)] hover:text-[var(--cp-accent)]"
              >
                <Info className="h-3.5 w-3.5" />
              </Link>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <main
        className={
          isUnifiedMapRoute
            ? 'pointer-events-none relative z-10 min-h-dvh w-full'
            : isFullBleed
              ? 'relative z-10 min-h-dvh w-full bg-[var(--cp-canvas)]'
              : 'relative z-10 mx-auto min-h-dvh w-full max-w-[1380px] bg-[var(--cp-canvas)]'
        }
      >
        <Suspense fallback={<div className="cp-panel mx-auto mt-16 w-fit rounded-2xl px-6 py-4" role="status">Loading…</div>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
