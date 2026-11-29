export interface ImpactQueryPayload {
  query: string;
  entryFiles?: string[];
  depth: number;
  maxTokens: number;
}

export interface ImpactSimulatorStoreState {
  queryText: string;
  entryFilesText: string;
  depth: number;
  maxTokens: number;
  setQueryText: (value: string) => void;
  setEntryFilesText: (value: string) => void;
  setDepth: (value: number) => void;
  setMaxTokens: (value: number) => void;
}
