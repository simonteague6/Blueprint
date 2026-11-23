import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolves from either src/ (tests) or dist/ (installed CLI) to the package root.
export const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const uiDir = path.join(packageRoot, 'dist', 'ui');
export const migrationsDir = path.join(packageRoot, 'drizzle');
