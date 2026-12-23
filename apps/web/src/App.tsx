import { lazy, useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { useAuthStore } from './lib/auth-store';
import { AuthPage } from './pages/AuthPage';
import { GaragePage } from './pages/GaragePage';
import { LiveJourneyPage } from './pages/LiveJourneyPage';
import { PlannerPage } from './pages/PlannerPage';

const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ExploreStationsPage = lazy(() => import('./pages/ExploreStationsPage').then((m) => ({ default: m.ExploreStationsPage })));
const VehiclesPage = lazy(() => import('./pages/VehiclesPage').then((m) => ({ default: m.VehiclesPage })));
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const SimulatorPage = lazy(() => import('./pages/SimulatorPage').then((m) => ({ default: m.SimulatorPage })));
const RangePredictorPage = lazy(() => import('./pages/RangePredictorPage').then((m) => ({ default: m.RangePredictorPage })));

export function App() {
  const bootstrap = useAuthStore((s) => s.bootstrap);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<PlannerPage />} />
          <Route path="planner" element={<PlannerPage />} />
          <Route path="overview" element={<DashboardPage />} />
          <Route path="live" element={<LiveJourneyPage />} />
          <Route path="simulator" element={<SimulatorPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
          <Route path="explore" element={<ExploreStationsPage />} />
          <Route path="vehicles" element={<VehiclesPage />} />
          <Route path="range" element={<RangePredictorPage />} />
          <Route path="garage" element={<GaragePage />} />
          <Route path="auth" element={<AuthPage />} />
          <Route path="admin" element={<AdminPage />} />
          <Route path="*" element={<div className="mx-auto max-w-lg p-10 text-center"><h1 className="text-2xl font-bold">Page not found</h1><p className="mt-3">Return to the planner to continue your journey.</p><Link className="cp-action mt-4" to="/">Open trip planner</Link></div>} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
