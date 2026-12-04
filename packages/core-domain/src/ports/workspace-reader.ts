export interface WorkspaceFileEntry {
  relativePath: string;
  absolutePath: string;
}

export interface AstCacheSnapshot<TBundle = unknown> {
  version: string;
  entries: Record<string, { contentHash: string; bundle: TBundle }>;
}

export interface IWorkspaceReader {
  exists(targetPath: string): Promise<boolean>;
  listFiles(rootDir: string, excludeDirs: string[]): Promise<WorkspaceFileEntry[]>;
  listFeaturedFiles?(rootDir: string, excludeDirs: string[]): Promise<string[]>;
  readAstCache?(rootDir: string): Promise<AstCacheSnapshot | null>;
  writeAstCache?(rootDir: string, snapshot: AstCacheSnapshot): Promise<void>;
  readFile(rootDir: string, relativePath: string): Promise<string>;
  hashContent(content: string): string;
  readPathAliases?(rootDir: string): Promise<Record<string, string[]>>;
  detectVerificationProfiles(
    rootDir: string,
  ): Promise<
    Array<{
      scopeGlob: string;
      moduleName: string;
      commands: { lint?: string; typecheck?: string; test?: string; build?: string };
    }>
  >;
}
