import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { defineConfig, type PluginOption } from 'vite-plus';

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string };

export default defineConfig({
  plugins: [
    react() as PluginOption,
    {
      name: 'blueprint-version-meta',
      transformIndexHtml(html) {
        return html.replace(
          '<head>',
          `<head>\n    <meta name="blueprint-version" content="${version}" />`,
        );
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4321',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist/ui',
    emptyOutDir: true,
  },
  lint: {
    ignorePatterns: ['node_modules/**', 'dist/**', 'drizzle/**'],
  },
  fmt: {
    ignorePatterns: [
      'node_modules/**',
      'dist/**',
      'drizzle/**',
      'docs/**',
      'package-lock.json',
      // Generated from src/surface/source.ts and checked by `npm run generate:check`.
      'src/generated/**',
      // release-please rewrites this file on every release.
      'CHANGELOG.md',
    ],
    singleQuote: true,
    semi: true,
  },
  test: {
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/**/*.test.{ts,tsx}'],
          exclude: ['tests/browser/**'],
        },
      },
      {
        test: {
          name: 'browser',
          include: ['tests/browser/**/*.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 60_000,
          fileParallelism: false,
        },
      },
    ],
  },
});
