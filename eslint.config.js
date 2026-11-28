// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/** Browser and DOM globals that must never appear in packages/core (SPEC §0). */
const browserOnly = [
  'window',
  'document',
  'navigator',
  'location',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'fetch',
  'HTMLElement',
  'HTMLCanvasElement',
  'OffscreenCanvas',
  'Image',
  'ImageBitmap',
  'createImageBitmap',
  'requestAnimationFrame',
  'Worker',
  'Blob',
  'File',
  'FileReader',
].map((name) => ({ name, message: 'packages/core must stay free of DOM and browser APIs.' }));

export default tseslint.config(
  {
    ignores: [
      'packages/mcp/studio/**',
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      'reference/**',
      'samples/**',
      '**/test-results/**',
      '**/playwright-report/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['packages/core/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': ['error', ...browserOnly],
      'no-restricted-imports': [
        'error',
        {
          patterns: [{ group: ['node:*'], message: 'packages/core must run in the browser too.' }],
        },
      ],
    },
  },
  {
    files: ['packages/core/**/*.test.ts', 'packages/core/test/**/*.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    files: ['packages/render/**/*.ts', 'apps/studio/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    files: ['apps/studio/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  prettier,
);
