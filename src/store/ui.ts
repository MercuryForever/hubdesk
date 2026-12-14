import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'light' | 'dark';

interface UIState {
  theme: Theme;
  vimMode: boolean;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  toggleTheme: () => void;
  setVimMode: (v: boolean) => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
}

export const useUI = create<UIState>()(
  persist(
    (set, get) => ({
      theme:
        typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light',
      vimMode: false,
      paletteOpen: false,
      shortcutsOpen: false,
      toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
      setVimMode: (vimMode) => set({ vimMode }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
    }),
    {
      name: 'workdesk-ui',
      partialize: (s) => ({ theme: s.theme, vimMode: s.vimMode }),
    },
  ),
);
