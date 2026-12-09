// IDs and host requirements retained for projects created by older releases. New projects choose a stack in their agent thread.

export const STACK_IDS = [
  'static',
  'vite-vanilla',
  'node',
  'nextjs',
  'vite-react',
  'vite-vue',
  'nuxt',
  'astro',
  'expo',
  'node-api',
  'django',
  'fastapi',
  'rails',
  'go',
  'rust',
  'swift',
  'tauri',
  'electron',
  'flutter',
] as const
export type StackId = (typeof STACK_IDS)[number]

/** A new project's folder name: letters, digits, dots, dashes and underscores, starting with a letter or digit. */
export const PROJECT_NAME = /^[A-Za-z0-9][\w.-]{0,99}$/

/** Metadata retained to read existing project configs and deploy behavior. New projects choose their own stack. */
export interface Stack {
  id: StackId
  name: string
  prerequisites?: string
  installed?: boolean
}

const RUST = 'Rust, installed with rustup (https://rustup.rs)'

export const STACKS: Record<StackId, Stack> = {
  static: {
    id: 'static',
    name: 'Static site',
  },
  'vite-vanilla': {
    id: 'vite-vanilla',
    name: 'Vite (no framework)',
  },
  node: {
    id: 'node',
    name: 'Node (no framework)',
  },
  nextjs: {
    id: 'nextjs',
    name: 'Next.js',
  },
  'vite-react': {
    id: 'vite-react',
    name: 'Vite + React',
  },
  'vite-vue': {
    id: 'vite-vue',
    name: 'Vite + Vue',
  },
  nuxt: {
    id: 'nuxt',
    name: 'Nuxt',
  },
  astro: {
    id: 'astro',
    name: 'Astro',
  },
  expo: {
    id: 'expo',
    installed: true,
    name: 'React Native (Expo)',
  },
  'node-api': {
    id: 'node-api',
    name: 'Node API',
  },
  django: {
    id: 'django',
    name: 'Django',
  },
  fastapi: {
    id: 'fastapi',
    name: 'FastAPI',
  },
  rails: {
    id: 'rails',
    name: 'Rails',
  },
  go: {
    id: 'go',
    name: 'Go',
  },
  rust: {
    id: 'rust',
    name: 'Rust',
    prerequisites: RUST,
  },
  swift: {
    id: 'swift',
    name: 'Swift',
    prerequisites: 'Swift, from Xcode or swift.org (https://www.swift.org/install/)',
  },
  tauri: {
    id: 'tauri',
    name: 'Tauri',
    prerequisites: `${RUST} and Tauri's system prerequisites (https://v2.tauri.app/start/prerequisites/)`,
    installed: true,
  },
  electron: {
    id: 'electron',
    name: 'Electron',
    installed: true,
  },
  flutter: {
    id: 'flutter',
    name: 'Flutter',
    prerequisites: 'the Flutter SDK (https://docs.flutter.dev/get-started/install)',
    installed: true,
  },
}

/** A command list as one line, for a card or a goal's verification command. Arguments with spaces are quoted. */
export function commandLine(argv: readonly string[]): string {
  return argv.map((arg) => (/^[\w@%+=:,./[\]-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)).join(' ')
}
