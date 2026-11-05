import { defineConfig } from 'vitest/config'

/**
 * Test config, deliberately separate from `vite.config.ts`: the app's config loads
 * the TanStack Router plugin, which scans `src/routes` and regenerates the route
 * tree — not something a test run should trigger.
 *
 * Environments are chosen per file, not globally:
 *
 *  - The `convex-test` suites (`convex/*.test.ts` that run Convex functions) declare
 *    `// @vitest-environment edge-runtime` on their first line, which is the runtime
 *    `convex-test` is built for.
 *  - The structural suites (`convex/gates.test.ts`, `convex/signInInvariants.test.ts`)
 *    read source files with `node:fs`, so they carry no header and run in the `node`
 *    default below.
 *
 * `src/test/setup.ts` turns on the kit's strict mode, so a screen a test renders fails on
 * kit misuse instead of warning.
 *
 * Nothing here renders a component, so there is no DOM environment. A frontend suite
 * that needs one adds it as a dependency and declares it in its own header.
 */
export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    include: ['convex/**/*.test.ts', 'src/**/*.test.{ts,tsx}'],
    server: {
      deps: {
        // `convex-test` must be processed by Vite rather than loaded as an external
        // dependency: it relies on the `import.meta.glob` module map handed to it.
        inline: ['convex-test'],
      },
    },
  },
})
