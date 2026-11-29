import type { CodeEdge, DbEntity, FileNode, SymbolNode } from '../entities/graph.js';
import type { BusinessFlow, ExemplarItem } from '../entities/knowledge.js';

export type LlmMode = 'deterministic-only' | 'ollama-local' | 'cloud';

export interface LlmSynthesisInput {
  projectRoot: string;
  mode: LlmMode;
  files: FileNode[];
  symbols: SymbolNode[];
  edges: CodeEdge[];
  dbEntities: DbEntity[];
  /** Optional list of changed file paths for selective module/domain synthesis. */
  scopedFilePaths?: string[];
}

export interface LlmSynthesisResult {
  flows: BusinessFlow[];
  exemplars: ExemplarItem[];
  architectureSummary: string;
  domainGlossary: Record<string, string>;
  cacheHit: boolean;
  llmInvoked: boolean;
}

export interface ILlmSynthesizer {
  synthesize(input: LlmSynthesisInput): Promise<LlmSynthesisResult>;
}
