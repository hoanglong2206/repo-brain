import type { TechnologyProfile } from '../entities/technology-profile.js';

export interface IProjectProfiler {
  analyzeProject(
    projectRoot: string,
    excludeDirs: string[],
    preWalkedPaths?: string[],
  ): Promise<TechnologyProfile>;
}
