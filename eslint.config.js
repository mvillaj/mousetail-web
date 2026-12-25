// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      'coverage/',
      'playwright-report/',
      'test-results/',
      '.claude/',
      '.github/skills/',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    // Node: the API, the shared package, scripts and the Playwright suite.
    files: ['server/**', 'packages/**', 'scripts/**', 'e2e/**', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['client/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    // The compiler skips components that break the rules of React, so flag them.
    ...reactHooks.configs.flat.recommended,
    files: ['client/**/*.{ts,tsx}'],
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      'react-hooks/exhaustive-deps': 'error',
      // Advice only, not a compiler bail-out; every flagged effect loads data or syncs with the DOM, Clerk or the router.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // Untyped SQLite rows are still read as any; a warning until typed, capped by --max-warnings.
    files: ['server/src/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'warn' },
  },
  {
    rules: {
      // A leading underscore marks a parameter that has to exist for its position.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
  // Last, so formatting is Prettier's job alone.
  prettier,
);
