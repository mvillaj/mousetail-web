import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { clearCache } from '../lib/api';

// Without Vitest globals, Testing Library can't register automatic cleanup.
afterEach(cleanup);
// The api module remembers answers for the session; each test is a new one.
afterEach(() => clearCache());
