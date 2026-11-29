import type { AstExtractionResult, ILanguageExtractor } from '@repo-brain/core-domain';

export class LanguageExtractorRegistry {
  private readonly extractors: ILanguageExtractor[] = [];

  constructor(initialExtractors: ILanguageExtractor[] = []) {
    for (const extractor of initialExtractors) {
      this.register(extractor);
    }
  }

  register(extractor: ILanguageExtractor): void {
    const existingIdx = this.extractors.findIndex((e) => e.id === extractor.id);
    if (existingIdx >= 0) {
      this.extractors[existingIdx] = extractor;
    } else {
      this.extractors.push(extractor);
    }
  }

  getAll(): ILanguageExtractor[] {
    return [...this.extractors];
  }

  resolveForFile(filePath: string): ILanguageExtractor | undefined {
    return this.extractors.find((extractor) => extractor.supportsFile(filePath));
  }

  async extractFile(filePath: string, content: string): Promise<AstExtractionResult | null> {
    const extractor = this.resolveForFile(filePath);
    if (!extractor) return null;
    return extractor.extract(filePath, content);
  }
}
