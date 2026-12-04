import type { ContextPackInput } from '../entities/knowledge.js';

export interface ContextPackArtifact {
  fileName: string;
  content: string;
}

export interface CompileOutput {
  outputDir: string;
  generatedFiles: string[];
  compiledAt: string;
}

export interface PreviewOutput {
  outputDir: string;
  files: ContextPackArtifact[];
  generatedAt: string;
}

export interface IContextCompiler {
  compile(input: ContextPackInput): Promise<CompileOutput>;
  preview(input: ContextPackInput): Promise<PreviewOutput>;
}
