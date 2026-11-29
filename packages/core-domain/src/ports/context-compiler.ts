import type { ContextPackInput } from '../entities/knowledge.js';

export interface CompileOutput {
  outputDir: string;
  generatedFiles: string[];
  compiledAt: string;
}

export interface IContextCompiler {
  compile(input: ContextPackInput): Promise<CompileOutput>;
}
