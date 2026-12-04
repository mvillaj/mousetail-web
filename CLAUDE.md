# Project Overview

Mousetail is an espresso shot logging application.

## Architecture

- Backend uses Express.
- Follow existing architectural patterns.

## Client hooks

Standalone hooks go in `client/src/hooks/`, one per file, named after the hook (`useOnline.ts`). A hook stays in the file whose context or private state it reads: `useAuth`, `useTheme`, `useMachines` and `useAi` sit with their Provider, and `useApi` sits with the API cache in `lib/api.ts`. Don't export a context or a module's internals just to move its hook.

## Testing

When adding or changing code, add or update the tests that apply to it in the same change. Use the existing suite for that layer:

- **Shared** (`packages/shared/src`): `node:test`, in `__tests__/` folders beside the code as `*.test.ts`. Run with `pnpm test:shared`.
- **Server** (`server/src`): `node:test`, in `__tests__/` folders beside the code as `*.test.ts`. Run with `pnpm test:server`.
- **Client** (`client/src`): Vitest and Testing Library, in `__tests__/` folders beside the code as `*.test.ts(x)`. Run with `pnpm test:client`.
- **End-to-end** (`e2e/`): Playwright, split into `signed-in/` and `signed-out/`. Run with `pnpm test:e2e`. Add or update a spec when a user-facing flow changes.
- Unit tests cover business logic.
- Playwright tests cover critical user journeys.
- Run relevant tests before completing a task.

Run the relevant suites before you call the work done. Skip tests only when nothing meaningful can be tested (copy, styling, config). If you skip them, say so.

## Lint and format

CI runs `pnpm lint` (ESLint) and `pnpm format:check` (Prettier). Run `pnpm format` and `pnpm lint` before you call the work done.