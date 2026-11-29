export interface WorkspaceFileEntry {
  relativePath: string;
  absolutePath: string;
}

export interface IWorkspaceReader {
  exists(targetPath: string): Promise<boolean>;
  listFiles(rootDir: string, excludeDirs: string[]): Promise<WorkspaceFileEntry[]>;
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
