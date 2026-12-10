import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(viteConfig, defineConfig({
  test: {
    environment: 'jsdom',
    include: ['tests/vitest/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/vitest/setup.ts'],
    coverage: {
      provider: 'istanbul',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['**/*.d.ts'],
      reporter: ['text', 'json-summary', 'json'],
      thresholds: { statements: 85, branches: 85, functions: 85, lines: 85 },
    },
  },
}))
