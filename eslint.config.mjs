import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-electron/**',
      '**/.turbo/**',
      '**/coverage/**',
      '**/.repo-brain/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
    },
  },
  // Clean Architecture Guardrail: packages/core-domain must remain 100% framework/infra-free
  {
    files: ['packages/core-domain/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'drizzle-orm', message: 'core-domain cannot import Drizzle ORM.' },
            { name: 'better-sqlite3', message: 'core-domain cannot import SQLite driver.' },
            { name: 'fastify', message: 'core-domain cannot import Fastify.' },
            { name: 'react', message: 'core-domain cannot import React.' },
            { name: 'react-dom', message: 'core-domain cannot import React DOM.' },
            { name: 'electron', message: 'core-domain cannot import Electron.' },
            { name: 'web-tree-sitter', message: 'core-domain cannot import Tree-sitter.' },
            { name: 'ai', message: 'core-domain cannot import Vercel AI SDK.' },
            { name: 'pino', message: 'core-domain cannot import Pino logger.' },
            { name: 'simple-git', message: 'core-domain cannot import simple-git.' },
            { name: 'commander', message: 'core-domain cannot import commander.' },
            { name: 'zod', message: 'core-domain must stay zero-dependency.' },
          ],
          patterns: [
            { group: ['node:*'], message: 'core-domain cannot import Node built-in I/O modules.' },
            {
              group: [
                '@repo-brain/storage-sqlite',
                '@repo-brain/analyzer-*',
                '@repo-brain/llm-synthesizer',
                '@repo-brain/context-compiler',
                '@repo-brain/daemon',
                '@repo-brain/cli',
                '@repo-brain/desktop',
                '@fastify/*',
                '@ai-sdk/*',
                '@modelcontextprotocol/*',
                '@xyflow/*',
              ],
              message: 'Clean Architecture violation: core-domain cannot depend on outer layers.',
            },
          ],
        },
      ],
    },
  },
  // Contracts boundary: contracts only defines Zod schemas and DTOs
  {
    files: ['packages/contracts/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@repo-brain/*'],
              message: 'packages/contracts cannot depend on other @repo-brain packages.',
            },
          ],
        },
      ],
    },
  },
  // Desktop boundary: React UI must only talk to contracts and browser/UI packages
  {
    files: ['apps/desktop/src/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'better-sqlite3', message: 'Desktop UI cannot access SQLite directly.' },
            { name: 'drizzle-orm', message: 'Desktop UI cannot access Drizzle ORM.' },
            { name: 'fastify', message: 'Desktop UI cannot import Fastify.' },
          ],
          patterns: [
            {
              group: [
                '@repo-brain/daemon',
                '@repo-brain/storage-sqlite',
                '@repo-brain/analyzer-*',
                '@repo-brain/llm-synthesizer',
                '@repo-brain/context-compiler',
                '@repo-brain/core-domain',
              ],
              message: 'Desktop UI must communicate with Daemon via HTTP/WS and @repo-brain/contracts.',
            },
          ],
        },
      ],
    },
  },
  // shadcn/ui primitives intentionally export CVA variants alongside components
  {
    files: ['apps/desktop/src/component/ui/**/*.tsx'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
);
