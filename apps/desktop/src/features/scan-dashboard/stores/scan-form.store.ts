import { create } from 'zustand';
import type { ScanFormState } from '../types';

export const useScanFormStore = create<ScanFormState>((set) => ({
  projectRootInput: '',
  llmMode: 'deterministic-only',
  setProjectRootInput: (projectRootInput) => set({ projectRootInput }),
  setLlmMode: (llmMode) => set({ llmMode }),
}));
