/**
 * Loader preloaded into the adapter process: any reachable database module
 * aborts the process so the test can prove the adapter is a thin HTTP client.
 */
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^(better-sqlite3|drizzle-orm)/.test(specifier) || /db\/(database|load)/.test(specifier)) {
      console.error(`FORBIDDEN IMPORT: ${specifier}`);
      process.exit(97);
    }
    return nextResolve(specifier, context);
  },
});
