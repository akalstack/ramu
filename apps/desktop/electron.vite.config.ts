import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import babel from '@rolldown/plugin-babel'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Logger } from 'babel-plugin-react-compiler'

// Electron-based terminals may export this flag; the desktop app needs GUI mode.
// Background runners set it explicitly in their own child environments.
delete process.env.ELECTRON_RUN_AS_NODE

const web = resolve(__dirname, '../web')

// RAMU_COMPILER_LOG=1 prints every component the React Compiler skips, with the reason.
const compilerLogger: Logger | undefined = process.env.RAMU_COMPILER_LOG
  ? {
      logEvent: (file, event) => {
        if (event.kind !== 'CompileError' && event.kind !== 'CompileSkip') return
        const reason = event.kind === 'CompileSkip' ? event.reason : event.detail.reason
        console.warn(`[compiler] skip ${file?.replace(web, '')}:${event.fnLoc?.start.line ?? '?'} ${reason}`)
      },
    }
  : undefined

// Minified, the app's own code is about half its size. Function and class names survive, so the stacks that crash
// reports carry (and count by hash) still name the code that failed.
const minify = { compress: { keepNames: { function: true, class: true } }, mangle: { keepNames: true } }

// The CSS target below is older than the Chromium the app ships, for one reason given there. These rewrites for older
// browsers stay off (lightningcss `Features`): `light-dark()` would stop following a colour scheme set from code.
const KEEP_CSS = 4 /* DirSelector */ | 262144 /* VendorPrefixes */ | 1048576 /* LightDark */

export default defineConfig({
  main: {
    build: {
      minify: 'oxc',
      // The workspace server also ships inside the app (daemon.js) so a packaged install needs nothing else, and so does
      // its command line (cli.js), which Settings can put on the PATH; the two share their chunks.
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          daemon: resolve(__dirname, '../server/src/index.ts'),
          cli: resolve(__dirname, '../server/src/cli.ts'),
          // Runs on its own thread, so the server loads it by path from beside its own code.
          readWorker: resolve(__dirname, '../server/src/agent/readWorker.ts'),
        },
        // Packages in this app's `dependencies` stay external and ship in node_modules; everything else is bundled. So
        // only a package that needs its own files at runtime (native addons, binaries, .wasm, or modules that artifact
        // compilation resolves) belongs there; plain JavaScript packages go in devDependencies to keep the download small.
        // Playwright ships its own runtime files; keep it as a packaged production dependency.
        // QuickJS loads its .wasm file from beside its own module, so it stays a packaged dependency too.
        // Baileys (WhatsApp channels) is loaded only when one is used, and probes optional image and audio packages
        // that must not be bundled, so it is a packaged dependency as well.
        // ws probes these optional native accelerators inside try/catch. Leave resolution to Node
        // so Vite's development-only missing-peer stubs cannot throw before ws can fall back.
        external: [
          'playwright-core',
          'quickjs-emscripten-core',
          '@jitl/quickjs-wasmfile-release-sync',
          'bufferutil',
          'utf-8-validate',
        ],
        output: { entryFileNames: '[name].js', minify },
      },
    },
  },
  preload: {
    build: {
      minify: 'oxc',
      rollupOptions: {
        input: resolve(__dirname, 'src/preload/index.ts'),
        // Sandboxed preload scripts cannot be ES modules.
        output: { format: 'cjs', entryFileNames: '[name].cjs', minify },
      },
    },
  },
  renderer: {
    resolve: {
      alias: [
        { find: '@', replacement: resolve(web, 'src') },
        // The class merge that knows the theme's own sizes; `cn/config` still reaches the package.
        { find: /^cn$/, replacement: resolve(web, 'src/lib/cn.ts') },
      ],
    },
    root: web,
    // A second dev server on another port would share this one's dependency cache and invalidate it, which the
    // window then reports as 504 "Outdated Optimize Dep". Fail instead, so only one dev server runs per checkout.
    server: { strictPort: true },
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      emptyOutDir: true,
      minify: 'oxc',
      // From chrome115 on, the CSS minifier folds `animation-timeline` into the `animation` shorthand, which Chromium
      // rejects, so every scroll fade silently stops (scripts/check-built-styles.mjs guards this).
      cssTarget: 'chrome114',
      // The window loads its code from disk, so the web's 500 kB chunk advice does not apply; this still flags a jump.
      chunkSizeWarningLimit: 8_000,
      rollupOptions: {
        input: { index: resolve(web, 'index.html'), themeEditor: resolve(web, 'theme-editor.html') },
        output: { minify },
      },
    },
    worker: { rollupOptions: { output: { minify } } },
    css: { lightningcss: { exclude: KEEP_CSS } },
    plugins: [react(), babel({ presets: [reactCompilerPreset({ logger: compilerLogger })] }), tailwindcss()],
  },
})
