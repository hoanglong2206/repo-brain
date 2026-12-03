import type { CodeEdge, SymbolNode } from '../entities/graph.js';

export interface ImportBinding {
  specifier: string;
  importedNames: string[];
  isTypeOnly?: boolean;
}

export interface AstExtractionResult {
  language: string;
  roleTag: string;
  symbols: SymbolNode[];
  edges: CodeEdge[];
  imports: string[];
  importBindings?: ImportBinding[];
  reExports?: string[];
  referencedIdentifiers?: string[];
  tableHints?: string[];
  symbolTableHints?: Record<string, string[]>;
  patternTags?: string[];
}

export interface ILanguageExtractor {
  readonly id: string;
  supportsFile(filePath: string): boolean;
  extract(filePath: string, content: string): Promise<AstExtractionResult>;
}
