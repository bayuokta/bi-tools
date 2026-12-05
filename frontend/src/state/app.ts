import { create } from "zustand";
import { persist } from "zustand/middleware";

export type View =
  | "system"
  | "analysis"
  | "compare"
  | "partitions"
  | "tsd"
  | "lineage"
  | "backup"
  | "settings";

export type Theme = "dark" | "light";

interface AppState {
  view: View;
  theme: Theme;
  sidebarCollapsed: boolean;
  setView: (view: View) => void;
  setTheme: (theme: Theme) => void;
  toggleSidebar: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      view: "analysis",
      theme: "light",
      sidebarCollapsed: false,
      setView: (view) => set({ view }),
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
    }),
    {
      name: "bi-tools-react",
      partialize: (state) => ({
        theme: state.theme,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
    },
  ),
);
