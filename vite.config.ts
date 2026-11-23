import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  plugins: [react()],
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
    ignorePatterns: ['node_modules/**', 'dist/**', 'drizzle/**', 'package-lock.json'],
    singleQuote: true,
    semi: true,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
