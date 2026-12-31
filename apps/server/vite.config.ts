import { resolve } from 'node:path'
import { defineConfig } from 'vite'

// Node 24 bundle: the desktop app runs this service on Electron's bundled Node 24, while the CLI runs it on Node 26. Third-party packages stay external (they carry native binaries); @ramu/* packages are inlined.
// Chunks sit beside the entry points so the build fingerprint (see src/build.ts) covers every file.
export default defineConfig({
  build: {
    ssr: true,
    target: 'node24',
    outDir: 'dist',
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'src/index.ts'),
        cli: resolve(__dirname, 'src/cli.ts'),
        // Runs on its own thread, so it is loaded by path.
        readWorker: resolve(__dirname, 'src/agent/readWorker.ts'),
        // Runs in a process of its own, loaded by path as well.
        speechWorker: resolve(__dirname, 'src/voice/speechWorker.ts'),
      },
      output: { format: 'es', entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
    },
  },
  ssr: { noExternal: [/^@ramu\//] },
})
