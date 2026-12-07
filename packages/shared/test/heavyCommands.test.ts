import { describe, expect, it } from 'vitest'
import { automaticHeavyLimit, heavyCommand, longRunningCommand } from '../src/heavyCommands'

describe('heavyCommand', () => {
  it.each([
    ['pnpm install', 'install'],
    ['pnpm install --frozen-lockfile', 'install'],
    ['npm ci', 'install'],
    ['yarn', 'install'],
    ['pip install -r requirements.txt', 'install'],
    ['cd ios && pod install', 'install'],
    ['uv sync', 'install'],
    ['pnpm test', 'test'],
    ['pnpm --filter @ramu/web test', 'test'],
    ['pnpm -w run check', 'test'],
    ['npm run test:unit', 'test'],
    ['npx vitest run', 'test'],
    ['pnpm exec vitest run', 'test'],
    ['python -m pytest', 'test'],
    ['go test ./...', 'test'],
    ['cargo test', 'test'],
    ['CI=1 timeout 600 pnpm test 2>&1 | tail -20', 'test'],
    ['pnpm build', 'build'],
    ['pnpm -r build', 'build'],
    ['npx next build', 'build'],
    ['cargo build --release', 'build'],
    ['xcodebuild -scheme App build', 'build'],
    ['docker build .', 'build'],
    ['pnpm install && pnpm build', 'install'],
  ])('%s is %s', (command, kind) => {
    expect(heavyCommand(command)).toBe(kind)
  })

  it.each([
    'ls -la',
    'git status',
    'pnpm dev',
    'pnpm vitest --watch',
    'pnpm --filter @ramu/web exec vitest run src/a.test.ts',
    'npx vitest run -t "queue order"',
    'pytest tests/test_queue.py',
    'go test ./... -run TestQueue',
    'tsc --noEmit',
    'pnpm typecheck',
    'pnpm lint',
    'cat package.json | grep build',
    'echo pnpm install',
  ])('%s is light', (command) => {
    expect(heavyCommand(command)).toBeNull()
  })

  it('counts a project command marked heavy', () => {
    expect(heavyCommand('./scripts/e2e.sh', ['./scripts/e2e.sh'])).toBe('project')
    expect(heavyCommand('cd app &&   ./scripts/e2e.sh', ['./scripts/e2e.sh'])).toBe('project')
    expect(heavyCommand('./scripts/lint.sh', ['./scripts/e2e.sh'])).toBeNull()
  })
})

describe('automaticHeavyLimit', () => {
  it('is a quarter of the cores, at least one', () => {
    expect(automaticHeavyLimit(10)).toBe(2)
    expect(automaticHeavyLimit(16)).toBe(4)
    expect(automaticHeavyLimit(2)).toBe(1)
  })
})

describe('longRunningCommand', () => {
  it('names dev servers, bundlers and watchers, not builds or tests', () => {
    expect(longRunningCommand('pnpm dev')).toBe(true)
    expect(longRunningCommand('npx expo start --web --clear')).toBe(true)
    expect(longRunningCommand('vitest --watch')).toBe(true)
    expect(longRunningCommand('pnpm build')).toBe(false)
    expect(longRunningCommand('pnpm test')).toBe(false)
  })
})
