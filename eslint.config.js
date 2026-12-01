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
    // The classic hooks rules plus the React Compiler's: a component that breaks
    // the rules of React is skipped by the compiler, so these flag it.
    ...reactHooks.configs.flat.recommended,
    files: ['client/**/*.{ts,tsx}'],
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      'react-hooks/exhaustive-deps': 'error',
      // Advice only, not something the compiler bails out on. Every effect it
      // flags here loads data or syncs with the DOM, Clerk or the router.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // SQLite rows come back untyped, and the routes and seed still read them as
    // any. A warning here, not an error, until the row layer is typed; the lint
    // script's --max-warnings caps the count so it can only go down.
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
