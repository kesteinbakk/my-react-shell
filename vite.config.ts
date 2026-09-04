import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { version } from './package.json' with { type: 'json' }

/**
 * The commit this bundle was built from, inlined so the running app can say which
 * build it is. The package version alone cannot: it changes a few times a year,
 * while a deploy happens several times a day.
 *
 * `'unknown'` is the deliberate value for "this build has no commit identity" — a
 * tarball build, a checkout with no git. The footer then compares versions only.
 */
function buildCommit(): string {
  const fromVercel = process.env.VERCEL_GIT_COMMIT_SHA
  if (fromVercel !== undefined && fromVercel !== '') return fromVercel.slice(0, 7)
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return 'unknown'
  }
}

// Build config for this repo's own dev harness — the `src/routes/**` theme and
// wiring smoke-test app. my-shell is a scaffold, not a package: nothing is
// installed from here, so there is no library build and no shipped `dist/`.
//
// The harness emits to `dist-harness/` (Vite empties its outDir on every build);
// the name simply keeps the harness output clearly labelled as the app build.
export default defineConfig({
  // Read in src/lib/appVersion.ts; declared in src/vite-env.d.ts.
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(buildCommit()),
  },
  plugins: [
    // tanstackRouter() MUST come before react().
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist-harness',
  },
})
