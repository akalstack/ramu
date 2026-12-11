import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const src = new URL('../src/', import.meta.url)
const shared = new URL('../../../packages/shared/src/', import.meta.url)
const loaded = new Map()

/** A module as the app bundles it: TypeScript with extensionless imports, which Node cannot load alone. */
function load(url) {
  const path = [url, new URL(`${url.href}.ts`), new URL(`${url.href}/index.ts`)].find(
    (candidate) => candidate.href.endsWith('.ts') && existsSync(candidate),
  )
  if (!path) throw Error(`No module at ${url.href}`)
  if (loaded.has(path.href)) return loaded.get(path.href)
  const module = { exports: {} }
  loaded.set(path.href, module.exports)
  // Run in this realm, so arrays and objects it returns compare equal to the test's own.
  new Function(
    'exports',
    'require',
    ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  )(module.exports, (id) =>
    id.startsWith('.')
      ? load(new URL(id, path))
      : id.startsWith('@ramu/shared/')
        ? load(new URL(id.slice('@ramu/shared/'.length), shared))
        : require(id),
  )
  return module.exports
}

/** Loads `apps/mobile/src/<path>` with its imports, relative and `@ramu/shared` alike. */
export const appModule = (path) => load(new URL(path, src))

/** Loads `packages/shared/src/<path>`, the same module the app's own imports of it get. */
export const sharedModule = (path) => load(new URL(path, shared))
