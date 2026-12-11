import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  testEnvironment: "node",
  testMatch: [
    "**/src/test/**/*.test.ts",
    "**/src/services/__tests__/**/*.test.ts",
    "**/src/routes/__tests__/**/*.test.ts",
  ],
  setupFilesAfterEnv: ["<rootDir>/src/test/setup.ts"],
  testTimeout: 180000,
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/**/*.d.ts",
    "!src/**/*.test.ts",
    "!src/test/**",
    "!src/tests/**",
    "!src/e2e/**",
  ],
  coverageProvider: "v8",
  coverageReporters: ["text", "json-summary", "json", "lcov", "clover"],
  coverageThreshold: {
    // Jest excludes separately gated paths from its global group. This path covers
    // every collected file, including those checked by the two directory gates.
    global: {},
    "./src/": { statements: 81, branches: 81, functions: 81, lines: 81 },
    "./src/services/": { statements: 90, branches: 90 },
    "./src/controllers/": { statements: 90, branches: 90 },
  },
};

export = config;
