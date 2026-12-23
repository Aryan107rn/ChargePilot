import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuthStore } from '../lib/auth-store';

interface PendingReport {
  id: string;
  stationName: string;
  reportType: string;
  severity: number;
  comment: string | null;
  reporterName: string;
  createdAt: string;
}

export function AdminPage() {
  const user = useAuthStore((s) => s.user);
  const qc = useQueryClient();

  const healthQuery = useQuery({
    queryKey: ['admin-health'],
    queryFn: () =>
      apiFetch<{
        status: string;
        database: { ok: boolean; postgisVersion?: string };
        integrations: Record<string, string>;
      }>('/admin/health'),
    enabled: Boolean(user),
  });

  const reportsQuery = useQuery({
    queryKey: ['admin-reports'],
    queryFn: () => apiFetch<{ reports: PendingReport[] }>('/admin/reports?status=PENDING'),
    enabled: Boolean(user),
  });

  const moderateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'APPROVED' | 'REJECTED' }) =>
      apiFetch(`/admin/reports/${id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ moderationStatus: status }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-reports'] }),
  });

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--cp-text)]">
        <ShieldCheck className="h-6 w-6 text-[var(--cp-accent)]" />
        Admin Verification & System Health
      </h1>

      {healthQuery.data && (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5 text-xs">
            <h2 className="font-semibold uppercase tracking-wider text-[var(--cp-text-muted)]">Database</h2>
            <p className="mt-2 font-mono text-sm text-[var(--cp-accent)]">
              {healthQuery.data.database.ok ? 'Connected' : 'Unreachable'}
            </p>
            {healthQuery.data.database.postgisVersion && (
              <p className="mt-1 text-[var(--cp-text-muted)]">
                PostGIS {healthQuery.data.database.postgisVersion}
              </p>
            )}
          </div>
          <div className="rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5 text-xs">
            <h2 className="font-semibold uppercase tracking-wider text-[var(--cp-text-muted)]">
              External Integrations Status
            </h2>
            <dl className="mt-2 space-y-1">
              {Object.entries(healthQuery.data.integrations).map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <dt className="text-[var(--cp-text-muted)]">{k}</dt>
                  <dd className="font-mono text-amber-300">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}

      <section className="mt-8 rounded-2xl border border-[var(--cp-border)] bg-[var(--cp-panel)] p-5">
        <h2 className="text-sm font-bold text-[var(--cp-text)]">Pending Station Reports</h2>
        <div className="mt-4 space-y-2.5">
          {(reportsQuery.data?.reports ?? []).length === 0 ? (
            <p className="text-xs text-[var(--cp-text-muted)]">No pending reports to moderate.</p>
          ) : (
            (reportsQuery.data?.reports ?? []).map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-3.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-[var(--cp-text)]">{r.stationName}</p>
                  <p className="text-[var(--cp-text-muted)]">
                    {r.reportType} · by {r.reporterName}
                  </p>
                  {r.comment && <p className="mt-1 text-[var(--cp-text-muted)]">{r.comment}</p>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => moderateMutation.mutate({ id: r.id, status: 'APPROVED' })}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30"
                  >
                    <Check className="h-3.5 w-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => moderateMutation.mutate({ id: r.id, status: 'REJECTED' })}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-500/20 px-3 py-1.5 font-semibold text-rose-300 hover:bg-rose-500/30"
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
