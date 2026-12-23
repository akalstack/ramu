import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/output/**',
      '**/coverage/**',
      '**/.astro/**',
      '**/.wrangler/**',
      'apps/mobile/ios/**',
      'apps/mobile/android/**',
      'apps/mobile/src/assets/**',
      'apps/web/src/assets/**',
      'assets/**',
      'patches/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}', 'apps/site/**/*.{ts,tsx}', 'apps/mobile/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      // A component declared inside another's render is a new type each render: React remounts it, so an open dialog
      // or sheet in it closes and reopens and loses what was typed.
      'react-hooks/static-components': 'error',
    },
  },
  {
    // Mobile webview scripts run snippets inside a browser page.
    files: ['apps/mobile/scripts/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Provider, JSON-RPC and WebRTC payloads arrive untyped; these boundaries narrow them on use. Elsewhere avoid `any`.
    files: [
      'apps/desktop/src/**/*.ts',
      'apps/mobile/src/components/useComputerVideo.ts',
      'apps/mobile/src/runtime/{store,transport}.{ts,tsx}',
      'apps/server/src/{agent,providers,remote}/**/*.ts',
      'apps/server/src/index.ts',
      'apps/web/src/workspace/hostEvents.ts',
      'apps/web/src/settings/SettingsScope.tsx',
      'packages/client-runtime/src/**/*.ts',
      'packages/contracts/src/**/*.ts',
      'packages/shared/src/chat/agentContent.ts',
    ],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
  {
    // Request handlers share one event loop with every thread's stream, so a blocking fs or process call stalls them
    // all. Use the async API; a justified case says why with `eslint-disable-next-line no-restricted-syntax -- …`.
    files: [
      'apps/server/src/ipc/handlers/**/*.ts',
      'apps/server/src/ipc/{dispatcher,helpers,threadOps}.ts',
      'apps/server/src/interactive/**/*.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...['CallExpression[callee.name=/Sync$/]', 'CallExpression[callee.property.name=/Sync$/]'].map((selector) => ({
          selector,
          message: 'This blocks every thread while it runs. Use the async version (node:fs/promises, execFile).',
        })),
      ],
    },
  },
  {
    // Each of these costs the service tens of megabytes (Playwright also about 100 ms) at every start, and only a
    // browser, preview, export or recording needs them, so they load on first use.
    files: ['apps/server/src/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: ['playwright-core', 'mediabunny'].map((name) => ({
            name,
            allowTypeImports: true,
            message: `Load it where it is used: \`await import('${name}')\`.`,
          })),
        },
      ],
    },
  },
  {
    // The app's own dialogs open and close with one motion; the registry's vanish when their parent stops drawing them.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/components/dialog.tsx', 'apps/web/src/components/ui/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: ['dialog', 'alert-dialog'].map((name) => ({
            name: `@/components/ui/${name}`,
            message: 'Use @/components/dialog.',
          })),
        },
      ],
    },
  },
  {
    // Tests stub partial objects and private internals.
    files: ['**/test/**/*.{ts,tsx,mjs}'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: { globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
)
