import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { heavyCommand } from '@ramu/shared/heavyCommands'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { scriptReader } from '../src/background/calledScripts'

let base: string
let root: string
let scratch: string
const write = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}
const kind = (command: string, cwd = root) => heavyCommand(command, { cwd, scripts: scriptReader([root, scratch]) })

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-called-')))
  root = join(base, 'project')
  scratch = join(base, 'scratch')
  mkdirSync(root)
  mkdirSync(scratch)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

it('looks into a Makefile target, its needs, its variables and the script it calls', () => {
  write(
    join(root, 'Makefile'),
    [
      'TOOL := swift',
      'RUN = $(TOOL) build',
      '.PHONY: help demo app bench idle',
      'help: ## Show help',
      '\t@grep -E "swift build" $(MAKEFILE_LIST)',
      'app: # the app',
      '\t@$(RUN) $(if $(FAST),--fast)',
      'bench: app',
      '\t./measure',
      'demo:',
      '\tpython3 demo.py',
      'engine:',
      '\t-scripts/engine.sh',
      'format:',
      '\tscripts/engine.sh --format',
    ].join('\n'),
  )
  write(join(root, 'scripts/engine.sh'), '#!/bin/sh\nset -e\nlimited autoninja -C out app\n')
  expect(kind('make app 2>&1 | tail')).toBe('build')
  expect(kind('make bench')).toBe('build')
  expect(kind('make engine')).toBe('build')
  expect(kind(`make -C ${root} app`, scratch)).toBe('build')
  for (const light of ['make demo', 'make help', 'make missing', 'make format']) expect(kind(light), light).toBeNull()
})

it('looks into shell scripts of the project and of the scratch folder, and nowhere else', () => {
  write(join(root, 'scripts/ship.sh'), '#!/bin/bash\n# make build\ncd "$(dirname "$0")/.."\nmake build > log 2>&1\n')
  write(join(root, 'scripts/say.sh'), '#!/bin/bash\necho "make build"\ngit status\n')
  write(join(root, 'scripts/pick.sh'), 'case "$1" in\n  full) make build ;;\nesac\nls\n')
  write(join(root, 'tool'), '#!/usr/bin/env bash\ncargo test\n')
  write(join(root, 'tool.py'), '#!/usr/bin/env python3\nmake_build()\n')
  write(join(scratch, 'b.sh'), 'swift build 2>&1 | tail\n')
  write(join(base, 'elsewhere.sh'), 'swift build\n')
  symlinkSync(join(base, 'elsewhere.sh'), join(root, 'scripts/link.sh'))
  expect(kind('scripts/ship.sh')).toBe('build')
  expect(kind('cd scripts && bash ./ship.sh')).toBe('build')
  expect(kind('source scripts/ship.sh')).toBe('build')
  expect(kind('./tool')).toBe('test')
  expect(kind(`S=${scratch}; $S/b.sh`)).toBe('build')
  for (const light of [
    'cat scripts/ship.sh',
    'bash -n scripts/ship.sh',
    'scripts/say.sh',
    'scripts/pick.sh',
    './tool.py',
    'scripts/missing.sh',
    'scripts/link.sh',
    `${base}/elsewhere.sh`,
    '../elsewhere.sh',
  ])
    expect(kind(light), light).toBeNull()
})

it('looks into package scripts, except one that starts a server', () => {
  write(
    join(root, 'package.json'),
    JSON.stringify({
      scripts: { all: 'vite build && node report.mjs', lint: 'eslint .', preview: 'vite build && vite serve' },
    }),
  )
  mkdirSync(join(root, 'src'))
  expect(kind('pnpm run all')).toBe('build')
  expect(kind('npm run all', join(root, 'src'))).toBe('build')
  for (const light of ['pnpm lint', 'pnpm preview', 'pnpm --filter web all', 'pnpm unknown'])
    expect(kind(light), light).toBeNull()
  write(join(root, 'package.json'), '{ not json')
  expect(kind('pnpm run all')).toBeNull()
})

it('reads a script again once it changed, and leaves out one that is too large', () => {
  const path = join(root, 'job.sh')
  write(path, 'ls\n')
  expect(kind('./job.sh')).toBeNull()
  write(path, 'make build\n')
  utimesSync(path, new Date(), new Date(Date.now() + 5000))
  expect(kind('./job.sh')).toBe('build')
  write(path, `make build\n${'# x\n'.repeat(50_000)}`)
  expect(kind('./job.sh')).toBeNull()
})

it('ends on scripts that call each other', () => {
  write(join(root, 'a.sh'), './b.sh\n./a.sh\n')
  write(join(root, 'b.sh'), './a.sh\n./b.sh\n')
  write(join(root, 'Makefile'), 'x: y\n\t$(MAKE) x\ny: x\n')
  expect(kind('./a.sh')).toBeNull()
  expect(kind('make x')).toBeNull()
})

it('reads other task runners and composer scripts the same way', () => {
  write(
    join(root, 'justfile'),
    'tool := "cargo"\n\npack target: prepare\n    {{tool}} build --release\n\nprepare:\n    ls\n\nhello:\n    echo cargo build\n',
  )
  write(
    join(root, 'Taskfile.yml'),
    [
      "version: '3'",
      'tasks:',
      '  pack:',
      '    deps: [assets]',
      '    cmds:',
      '      - echo packing',
      '  assets:',
      '    desc: Makes the assets',
      '    cmds:',
      '      - cmd: dotnet publish {{.ARGS}}',
      '  web:pack: pnpm build',
      '  say:',
      '    cmds: [echo hello]',
    ].join('\n'),
  )
  write(join(root, 'composer.json'), JSON.stringify({ scripts: { all: ['@lint', 'phpunit'], lint: 'phpcs' } }))
  mkdirSync(join(root, 'src'))
  for (const command of ['just pack x', 'cd src && just pack', 'task pack', 'task web:pack'])
    expect(kind(command), command).toBe('build')
  expect(kind('composer run all')).toBe('test')
  for (const light of ['just hello', 'just prepare', 'task say', 'composer lint']) expect(kind(light), light).toBeNull()
})

it('reads what programs in other languages call', () => {
  write(join(root, 'ci.py'), 'import subprocess\nsubprocess.run(["dotnet", "test", "-v"], check=True)\n')
  write(
    join(root, 'ci.mjs'),
    "import { spawnSync } from 'node:child_process'\nspawnSync('cargo', ['build', '--release'])\n",
  )
  write(join(root, 'ci.rb'), '#!/usr/bin/env ruby\nsystem("cd app && bundle exec rake test")\n')
  write(join(root, 'quiet.py'), '# subprocess.run(["make", "build"])\nprint("make build")\nrun(["git", "status"])\n')
  expect(kind('python3 -B ci.py --all')).toBe('test')
  expect(kind('node ci.mjs')).toBe('build')
  expect(kind('./ci.rb')).toBe('test')
  expect(kind('python3 quiet.py')).toBeNull()
})
