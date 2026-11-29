import { describe, expect, it } from 'vitest';
import { matchesGlobPattern } from './glob-matcher';

describe('matchesGlobPattern', () => {
  it('matches recursive directory globs and normalized Windows slashes', () => {
    expect(matchesGlobPattern('src/legacy/auth/login.ts', 'src/legacy/**')).toBe(true);
    expect(matchesGlobPattern('src\\legacy\\old.ts', './src/legacy/**')).toBe(true);
    expect(matchesGlobPattern('src/modern/auth/login.ts', 'src/legacy/**')).toBe(false);
  });

  it('matches filename wildcards across nested directories', () => {
    expect(matchesGlobPattern('packages/api/src/user.legacy.ts', '*.legacy.ts')).toBe(true);
    expect(matchesGlobPattern('packages/api/src/user.ts', '*.legacy.ts')).toBe(false);
    expect(matchesGlobPattern('src/a/v1/handler.ts', 'src/*/v?/handler.ts')).toBe(true);
  });

  it('returns false on empty patterns', () => {
    expect(matchesGlobPattern('src/index.ts', '   ')).toBe(false);
  });
});
