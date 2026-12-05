import { create } from "zustand";

interface ToastState {
  message: string;
  show: (message: string) => void;
  clear: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  message: "",
  show: (message) => set({ message: String(message) }),
  clear: () => set({ message: "" }),
}));

export function toast(message: string): void {
  useToastStore.getState().show(message);
}
