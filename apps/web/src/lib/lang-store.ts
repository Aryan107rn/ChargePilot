import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AppLang = 'en' | 'hi';

interface LangState {
  lang: AppLang;
  setLang: (lang: AppLang) => void;
  toggleLang: () => void;
}

export const useLangStore = create<LangState>()(
  persist(
    (set, get) => ({
      lang: 'en',
      setLang: (lang) => set({ lang }),
      toggleLang: () => set({ lang: get().lang === 'en' ? 'hi' : 'en' }),
    }),
    { name: 'chargepilot-lang' },
  ),
);
