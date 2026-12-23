import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IndiaVehicleCatalog, PlannerVehicle, VehicleVariantSummaryDTO } from '@chargepilot/shared';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import { AddVehicleSidebar } from '../components/AddVehicleSidebar';
import { useAuthStore } from '../lib/auth-store';
import { apiFetch } from '../lib/api';
import { useJourneyStore } from '../lib/journey-store';

export function VehiclesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const save = useMutation({
    mutationFn: (variantId: string) => apiFetch('/garage/catalog', { method: 'POST', body: JSON.stringify({ variantId }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['garage'] }),
  });
  const { selectedVariantId, setVehicle } = useJourneyStore();
  const catalog = useQuery({
    queryKey: ['india-2026-ev-catalog'],
    queryFn: () => apiFetch<IndiaVehicleCatalog>('/catalog/india-2026'),
    staleTime: 15 * 60_000,
  });
  const planner = useQuery({
    queryKey: ['planner-vehicles'],
    queryFn: () => apiFetch<{ vehicles: PlannerVehicle[] }>('/catalog/vehicles'),
  });
  const db = useQuery({
    queryKey: ['vehicles-db-check'],
    queryFn: () => apiFetch<{ variants: VehicleVariantSummaryDTO[] }>('/vehicles'),
    retry: false,
  });

  return (
    <main className="pointer-events-auto relative z-30 flex h-dvh items-center justify-center bg-[var(--cp-canvas)]/50 p-2 pt-14 sm:p-4 sm:pt-14">
      {catalog.data?.vehicles.length ? (
        <AddVehicleSidebar
          vehicles={catalog.data.vehicles}
          datasetVersion={catalog.data.dataset_version}
          selectedVariantId={selectedVariantId}
          plannerVariants={planner.data?.vehicles ?? []}
          databaseVariants={db.data?.variants ?? []}
          onClose={() => navigate('/')}
          onSaveVehicle={(id) => { if (user) save.mutate(id); else navigate('/auth?returnTo=/vehicles', { state: { saveVariant: id } }); }}
          savingVehicle={save.isPending}
          saveStatus={save.isSuccess ? 'Saved to your garage.' : save.error?.message}
          onSelectVariant={(id, label) => {
            const useVehicle = () => { setVehicle(id, label); navigate('/'); };
            if (user && id.startsWith('india-2026:')) save.mutate(id, { onSuccess: useVehicle });
            else useVehicle();
          }}
        />
      ) : (
        <div className="cp-panel space-y-4 rounded-3xl p-7 text-center text-sm">
          {catalog.isPending ? (
            <p role="status" className="flex items-center gap-2"><LoaderCircle className="animate-spin" /> Loading vehicles…</p>
          ) : (
            <>
              <p role="alert">Couldn’t load the vehicle catalog.</p>
              <button type="button" className="cp-action" onClick={() => catalog.refetch()}>Try again</button>
            </>
          )}
          <button type="button" onClick={() => navigate('/')} className="cp-action"><ArrowLeft size={15} /> Back to trip</button>
        </div>
      )}
    </main>
  );
}
