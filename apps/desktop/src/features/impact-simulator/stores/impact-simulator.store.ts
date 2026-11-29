import { create } from 'zustand';
import type { ImpactSimulatorStoreState } from '../types';

export const useImpactSimulatorStore = create<ImpactSimulatorStoreState>((set) => ({
  queryText: '',
  entryFilesText: '',
  depth: 2,
  maxTokens: 6000,
  setQueryText: (queryText) => set({ queryText }),
  setEntryFilesText: (entryFilesText) => set({ entryFilesText }),
  setDepth: (depth) => set({ depth }),
  setMaxTokens: (maxTokens) => set({ maxTokens }),
}));
