import { defineConfig } from 'vitest/config'
import { savedScreenScript } from '@estiva-app/platform/saved-screen'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

/**
 * The three values baked in at build time. deploy.yml's `publish` job sets
 * them for production; the image only wraps what that build wrote (PER-16).
 *
 * Build-time on purpose: the relay URL *is* the workspace, not a runtime
 * choice, and Ship has no backend to read it from. A bundle pointed at a
 * different relay is a different application, not a misconfigured one.
 *
 * - `RELAY_URL` must default to exactly `http://localhost:3000`. The smoke
 *   test intercepts that origin and asserts the profile menu names it.
 * - An empty `ID_BASE` means sign-in is not offered at all — a deliberate
 *   fail-closed default, never "use production".
 * - `CLIENT_ID` is what Estiva ID knows this app as.
 * - `RELEASE` is the commit the bundle is built from, for its error reports
 *   (PROD-4): CI's `GITHUB_SHA`, or this checkout's HEAD.
 */
export const BUILD_DEFINES = {
  __RELAY_URL__: JSON.stringify(process.env.RELAY_URL ?? 'http://localhost:3000'),
  __ID_BASE__: JSON.stringify(process.env.ID_BASE ?? ''),
  __CLIENT_ID__: JSON.stringify(process.env.CLIENT_ID ?? 'estiva-ship'),
  __RELEASE__: JSON.stringify(release()),
}

function release(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

/**
 * `/version.json` names the commit this bundle is built from, so a check after
 * a deploy (`/land`, the smoke test) knows it is looking at the new build and
 * not the old one. deploy/nginx.conf serves it uncached.
 */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({ app: 'ship', commit: release() })}\n`,
      })
    },
  }
}

/** The script that shows a screen as it was last seen, before the app has loaded (`src/lib/savedScreen.ts`). */
function savedScreenInPage(): Plugin {
  return {
    name: 'saved-screen',
    transformIndexHtml: () => [{ tag: 'script', children: savedScreenScript('ship'), injectTo: 'body' }],
  }
}

// `react` is deduped because @estiva-app/ui declares it a peer: two copies in
// one tree is the "invalid hook call" crash, which appears at runtime and not
// at build time. The package itself needs no `fs.allow` entry — it installs
// from npm into node_modules, where it used to be a `file:` link to a sibling
// directory that existed on one machine.

// The dev server takes :5191, the port it had beside the old app's :5190;
// the scripts and docs that name it did not move when REW-9 deleted that app.
//
// `outDir` is <repo>/dist/ship because that is where the image looks:
// `COPY dist/ship /usr/share/nginx/html`. It was the old app's esbuild output
// first; the cutover (REW-8) kept the name so nginx, deploy/ and update.sh
// were untouched by the switch.
//
// `emptyOutDir` is said out loud rather than left to Vite's default: a stale
// file left in dist/ship would go into the image.
export default defineConfig({
  plugins: [react(), versionFile(), savedScreenInPage()],
  define: BUILD_DEFINES,
  build: {
    outDir: 'dist/ship',
    emptyOutDir: true,
    // Served beside the bundle so Sentry turns a report's frames into readable
    // code (PROD-4). The repo is public, so they show nothing new.
    sourcemap: true,
    // The signed-out page is a page of its own: it starts none of the app (LEAFO-12).
    rollupOptions: { input: { main: 'index.html', signedOut: 'signed-out.html' } },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
    dedupe: ['react', 'react-dom'],
  },
  /**
   * Two projects, split by extension, as Peek's PER-14. Setting up jsdom was
   * the largest single cost in the suite (PER-16), and a `.test.ts` file mostly
   * has no DOM to test, so it runs under node. A `.test.ts` file that does need
   * the DOM says so with a `// @vitest-environment jsdom` header.
   *
   * Both read `src/` only: `scripts/*.test.ts` are standalone `tsx` scripts
   * (`npm run test:scripts`), not Vitest suites, and share the extension.
   */
  test: {
    globals: true,
    setupFiles: './src/test-setup.ts',
    /**
     * A run on a box other sessions are testing on gets a fraction of a core
     * per worker: at load ~40 the defaults failed 11 screen tests that pass
     * alone, waiting on findBy/vi.waitFor's 1 s (raised in test-setup.ts).
     * These timeouts leave room for that wait, and locally a run takes 4
     * workers, not every core, so two sessions testing at once do not starve
     * each other (2164b3d5). CI has its runner to itself.
     */
    testTimeout: 30_000,
    hookTimeout: 30_000,
    maxWorkers: process.env.CI ? undefined : 4,
    projects: [
      {
        extends: true,
        test: { name: 'dom', environment: 'jsdom', include: ['src/**/*.test.tsx'] },
      },
      {
        extends: true,
        test: { name: 'node', environment: 'node', include: ['src/**/*.test.ts'] },
      },
    ],
  },
})
