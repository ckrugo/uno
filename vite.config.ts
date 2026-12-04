import { defineConfig } from 'vitest/config';

// `base` is set for GitHub Pages (served from /uno/); local dev uses '/'.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/uno/' : '/',
  test: {
    include: ['src/**/*.test.ts'],
  },
}));
