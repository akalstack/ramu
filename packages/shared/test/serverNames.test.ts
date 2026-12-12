import { expect, it } from 'vitest'
import { commandName, packageScript, pageTitle, programName, serverName } from '../src/servers'

it('names what a shell line runs, past the setup and wrappers before it', () => {
  const cases: [string, string | null][] = [
    ['cd /tmp/qa-rows && node shot.mjs --out a.png', 'node shot.mjs'],
    ['cd app; PORT=3000 npx vite', 'vite'],
    ['env -u FOO NODE_ENV=dev node server.js', 'node server.js'],
    ["sh -c 'cd web && pnpm exec vite --port 5173'", 'vite'],
    ['bash -lc "nohup python3 -m http.server 8213 &"', 'python -m http.server'],
    ['timeout 30 next dev', 'next dev'],
    ['timeout --signal=KILL 30s npx next dev -p 3000', 'next dev'],
    ['nohup node dist/index.js > log 2>&1', 'node index.js'],
    ['npm run dev | tee dev.log', 'npm run dev'],
    ['pnpm dev', 'pnpm dev'],
    ['mkdir -p out && cd out && python -m http.server', 'python -m http.server'],
    ['cd /tmp', null],
  ]
  for (const [line, name] of cases) expect(commandName(line), line).toBe(name)
})

it('names a process from its arguments, a package’s bin by the command it is', () => {
  expect(programName(['/usr/local/bin/node', '/repo/node_modules/vite/bin/vite.js', '--port', '5173'])).toBe('vite')
  expect(programName(['node', '/repo/node_modules/next/dist/bin/next', 'dev'])).toBe('next dev')
  expect(programName(['node', '/repo/node_modules/.bin/astro', 'dev'])).toBe('astro dev')
  expect(programName(['node', '--inspect', '-r', 'ts-node/register', 'src/main.ts'])).toBe('node main.ts')
  expect(programName(['/opt/homebrew/bin/python3.12', '-m', 'http.server', '8213'])).toBe('python -m http.server')
  expect(programName(['deno', 'run', '-A', 'serve.ts'])).toBe('deno serve.ts')
  expect(programName(['/usr/sbin/httpd', '-D', 'FOREGROUND'])).toBe('httpd')
  expect(programName(['node'])).toBe('node')
  expect(programName([])).toBeNull()
})

it('names the package script that started a server, but not the one Ramu itself was started from', () => {
  const environment =
    'PATH=/bin npm_package_name=@ramu/web npm_lifecycle_event=dev npm_package_json=/w/web/package.json'
  expect(packageScript(environment)).toBe('web · dev')
  expect(packageScript(environment.replaceAll(' ', '\0'))).toBe('web · dev')
  expect(
    packageScript(environment, {
      npm_package_name: '@ramu/web',
      npm_lifecycle_event: 'dev',
      npm_package_json: '/w/web/package.json',
    }),
  ).toBeNull()
  expect(packageScript('PATH=/bin npm_package_name=web')).toBeNull()
})

it('reads a page’s title as one short line', () => {
  expect(pageTitle('<html><head><title>\n  Vite &amp; React &#8212; Dev\n</title></head>')).toBe('Vite & React — Dev')
  expect(pageTitle('<title></title>')).toBeNull()
  expect(pageTitle('{"ok":true}')).toBeNull()
})

it('falls back to the owner’s command, then the process, when the host sent no name', () => {
  const owner = { kind: 'command' as const, id: 'c1', name: 'cd /tmp/qa-rows && node shot.mjs' }
  expect(serverName({ owner, process: 'node' })).toBe('node shot.mjs')
  expect(serverName({ owner, process: 'node', name: 'My app' })).toBe('My app')
  expect(serverName({ owner: { kind: 'agent', id: 'a', name: 'Agent' }, process: 'node' })).toBe('node')
})
