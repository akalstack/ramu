import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const serverSource = join(import.meta.dirname, '../../server/src')
const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../package.json'), 'utf8')) as {
  dependencies: Record<string, string>
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return path.endsWith('.ts') ? [path] : []
  })
}

/** `require.resolve('react-dom/client')` names the package `react-dom`; a scoped one keeps its scope. */
const packageOf = (specifier: string) =>
  specifier
    .split('/')
    .slice(0, specifier.startsWith('@') ? 2 : 1)
    .join('/')

// The bundled server reads these packages' files from disk at runtime, so the packaged app must ship them in
// node_modules; a package missing here works in development and fails only in the installed app.
test('every package the server resolves at runtime ships with the desktop app', () => {
  const resolved = new Set<string>()
  for (const file of sources(serverSource))
    for (const match of readFileSync(file, 'utf8').matchAll(/require\.resolve\(\s*'([^']+)'/g))
      resolved.add(packageOf(match[1]!))
  expect(resolved.size).toBeGreaterThan(0)
  expect([...resolved].filter((name) => !(name in manifest.dependencies))).toEqual([])
})
