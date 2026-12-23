import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CarFront } from 'lucide-react';
import type { AuthUserDTO } from '@chargepilot/shared';
import { ApiError, apiFetch } from '../lib/api';
import { useAuthStore } from '../lib/auth-store';

export function AuthPage() {
  const navigate = useNavigate();
  const saveVariant = useLocation().state?.saveVariant;
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register';
      const payload = mode === 'login' ? { email, password } : { email, password, fullName };
      const data = await apiFetch<{ user: AuthUserDTO; accessToken: string }>(path, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      queryClient.clear();
      setSession(data.user, data.accessToken);
      if (typeof saveVariant === 'string' && saveVariant.startsWith('india-2026:')) {
        try {
          await apiFetch('/garage/catalog', { method: 'POST', body: JSON.stringify({ variantId: saveVariant }) });
          navigate('/garage', { replace: true });
        } catch {
          navigate('/garage', { replace: true, state: { saveError: true } });
        }
        return;
      }
      const destination = params.get('returnTo');
      navigate(destination === '/vehicles' ? destination : '/garage');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach authentication server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-md flex-col justify-center px-4 py-16">
      <div className="cp-panel rounded-3xl p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl cp-btn-primary">
            <CarFront className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[var(--cp-text)]">
              {mode === 'login' ? 'Sign in to ChargePilot' : 'Create your account'}
            </h1>
            <p className="text-xs text-[var(--cp-text-muted)]">
              Save your cars once and choose which one to drive on each trip.
            </p>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition ${
              mode === 'login' ? 'cp-btn-primary' : 'text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition ${
              mode === 'register' ? 'cp-btn-primary' : 'text-[var(--cp-text-muted)] hover:text-[var(--cp-text)]'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--cp-text-muted)]">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-sm text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
                placeholder="Aarav Deshmukh"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--cp-text-muted)]">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-sm text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
              placeholder="driver@example.in"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--cp-text-muted)]">Password</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-[var(--cp-border)] bg-[var(--cp-canvas)] px-3 py-2 text-sm text-[var(--cp-text)] outline-none focus:border-[var(--cp-accent)]"
              placeholder={mode === 'register' ? 'Minimum 8 characters' : '••••••••'}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg cp-btn-primary py-2.5 text-sm font-bold transition hover:opacity-90 disabled:opacity-50"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
