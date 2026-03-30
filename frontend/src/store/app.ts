import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  language: 'he' | 'en';
  theme: 'light' | 'dark' | 'system';
  sidebarOpen: boolean;
  setLanguage: (lang: 'he' | 'en') => void;
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  toggleSidebar: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      language: 'he',
      theme: 'light',
      sidebarOpen: true,
      setLanguage: (language) => {
        document.documentElement.lang = language;
        document.documentElement.dir = language === 'he' ? 'rtl' : 'ltr';
        set({ language });
      },
      setTheme: (theme) => {
        if (theme === 'dark') document.documentElement.classList.add('dark');
        else document.documentElement.classList.remove('dark');
        set({ theme });
      },
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
    }),
    { name: 'app-settings' }
  )
);
