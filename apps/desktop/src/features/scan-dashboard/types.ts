import type { LlmMode } from '@repo-brain/contracts';

export interface ScanTriggerPayload {
  projectRoot: string;
  llmMode: LlmMode;
}

export interface ScanFormState {
  projectRootInput: string;
  llmMode: LlmMode;
  setProjectRootInput: (path: string) => void;
  setLlmMode: (mode: LlmMode) => void;
}
