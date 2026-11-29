import { Parser } from 'web-tree-sitter';

let initialized = false;

/**
 * Lazily initializes the web-tree-sitter WASM runtime when custom Tree-sitter
 * language grammars (.wasm) are registered by plugins.
 */
export async function ensureTreeSitterReady(): Promise<typeof Parser> {
  if (!initialized) {
    await Parser.init();
    initialized = true;
  }
  return Parser;
}
