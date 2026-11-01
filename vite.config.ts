import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { version } from './package.json' with { type: 'json' }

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
