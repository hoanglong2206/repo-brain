import { create } from 'zustand';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastState {
  toasts: ToastItem[];
  pushToast: (item: Omit<ToastItem, 'id'>, durationMs?: number) => string;
  dismissToast: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  pushToast: (item, durationMs = 4200) => {
    const id = `toast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-4), { ...item, id }],
    }));
    if (durationMs > 0) {
      setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      }, durationMs);
    }
    return id;
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export const toast = {
  success: (title: string, description?: string) =>
    useToastStore.getState().pushToast({ tone: 'success', title, description }),
  error: (title: string, description?: string) =>
    useToastStore.getState().pushToast({ tone: 'error', title, description }, 5500),
  warning: (title: string, description?: string) =>
    useToastStore.getState().pushToast({ tone: 'warning', title, description }),
  info: (title: string, description?: string) =>
    useToastStore.getState().pushToast({ tone: 'info', title, description }),
};
