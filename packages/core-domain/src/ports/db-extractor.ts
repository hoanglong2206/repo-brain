import type { DbEntity } from '../entities/graph.js';

export interface IDbExtractor {
  supportsFile(filePath: string): boolean;
  extract(filePath: string, content: string): Promise<DbEntity[]>;
}
