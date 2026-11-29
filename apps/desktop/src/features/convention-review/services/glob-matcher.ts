function normalizeGlobPath(value: string): string {
  return value.trim().replaceAll('\\', '/').replace(/^\.\//, '');
}

/** Match a repository file path against a simple glob (`*`, `**`, `?`). */
export function matchesGlobPattern(filePath: string, globPattern: string): boolean {
  const pattern = normalizeGlobPath(globPattern);
  if (!pattern) {
    return false;
  }

  const target = normalizeGlobPath(filePath);
  let regexSource = '';
  let index = 0;

  while (index < pattern.length) {
    const char = pattern[index]!;
    const next = pattern[index + 1];

    if (char === '*' && next === '*') {
      if (pattern[index + 2] === '/') {
        regexSource += '(?:.*/)?';
        index += 3;
        continue;
      }
      regexSource += '.*';
      index += 2;
      continue;
    }

    if (char === '*') {
      regexSource += '[^/]*';
      index += 1;
      continue;
    }

    if (char === '?') {
      regexSource += '[^/]';
      index += 1;
      continue;
    }

    regexSource += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    index += 1;
  }

  const anchored = pattern.includes('/') ? `^${regexSource}$` : `(?:^|.*/)${regexSource}$`;
  return new RegExp(anchored, 'i').test(target);
}
