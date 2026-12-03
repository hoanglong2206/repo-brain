import { LanguageExtractorRegistry } from './registry.js';
import { TypeScriptLanguageExtractor } from './extractors/typescript-extractor.js';
import { JavaSpringLanguageExtractor } from './extractors/java-spring-extractor.js';
import { PythonLanguageExtractor } from './extractors/python-extractor.js';
import { GoLanguageExtractor } from './extractors/go-extractor.js';

export * from './registry.js';
export * from './tree-sitter-loader.js';
export * from './extractors/typescript-extractor.js';
export * from './extractors/java-spring-extractor.js';
export * from './extractors/python-extractor.js';
export * from './extractors/go-extractor.js';

export function createDefaultLanguageRegistry(): LanguageExtractorRegistry {
  return new LanguageExtractorRegistry([
    new TypeScriptLanguageExtractor(),
    new JavaSpringLanguageExtractor(),
    new PythonLanguageExtractor(),
    new GoLanguageExtractor(),
  ]);
}
