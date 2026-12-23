import { create } from 'zustand';
import type { AuthUserDTO } from '@chargepilot/shared';
import { apiFetch, registerAccessTokenGetter, registerSessionRefresh } from './api';

interface AuthState {
  user: AuthUserDTO | null;
  accessToken: string | null;
  initialized: boolean;
  setSession: (user: AuthUserDTO, accessToken: string) => void;
  clearSession: () => void;
  bootstrap: () => Promise<void>;
  logout: () => Promise<void>;
}

let refreshing: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  accessToken: null,
  initialized: false,

  setSession: (user, accessToken) => set({ user, accessToken, initialized: true }),
  clearSession: () => set({ user: null, accessToken: null, initialized: true }),

  bootstrap: () => {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const data = await apiFetch<{ user: AuthUserDTO; accessToken: string }>('/auth/refresh', { method: 'POST' });
        set({ user: data.user, accessToken: data.accessToken, initialized: true });
      } catch {
        set({ user: null, accessToken: null, initialized: true });
      }
    })().finally(() => { refreshing = null; });
    return refreshing;
  },

  logout: async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      set({ user: null, accessToken: null });
    }
  },
}));

registerAccessTokenGetter(() => useAuthStore.getState().accessToken);

registerSessionRefresh(async () => {
  await useAuthStore.getState().bootstrap();
  return Boolean(useAuthStore.getState().accessToken);
});
