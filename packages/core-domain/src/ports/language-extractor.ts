import type { CodeEdge, SymbolNode } from '../entities/graph.js';

export interface AstExtractionResult {
  language: string;
  roleTag: string;
  symbols: SymbolNode[];
  edges: CodeEdge[];
  imports: string[];
}

export interface ILanguageExtractor {
  readonly id: string;
  supportsFile(filePath: string): boolean;
  extract(filePath: string, content: string): Promise<AstExtractionResult>;
}
