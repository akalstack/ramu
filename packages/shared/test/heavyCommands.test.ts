import { describe, expect, it } from 'vitest'
import {
  appLaunch,
  appLaunchLimit,
  automaticHeavyLimit,
  commandsHeld,
  heavyCommand,
  heavyPart,
  longRunningCommand,
  remoteWait,
  remoteWork,
} from '../src/heavyCommands'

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
    ['env -u ENABLE_PROMPT_CACHING_1H pnpm --filter @ramu/server test', 'test'],
    ['env -u A -u B CI=1 pnpm check', 'test'],
    ['nice -n 10 npx vitest run', 'test'],
    ['timeout -s KILL 600 node --test test/*.test.mjs', 'test'],
    ['pnpm build', 'build'],
    ['pnpm -r build', 'build'],
    ['npx next build', 'build'],
    ['cargo build --release', 'build'],
    ['xcodebuild -scheme App build', 'build'],
    ['docker build .', 'build'],
    ['pnpm install && pnpm build', 'install'],
    ['vitest run', 'test'],
    ['npx --yes vitest run', 'test'],
    ['node --test test/*.test.mjs', 'test'],
    ['node --test --test-timeout=60000 test/*.test.mjs && pnpm test:desktop-smoke', 'app'],
    ['pnpm test:desktop-smoke', 'app'],
    // A perf run starts the desktop app and streams threads through it.
    ['pnpm perf:check', 'app'],
    ['node --no-warnings scripts/perf/perf.mjs --attempts 2', 'app'],
    ['node scripts/smoke/desktop-smoke.mjs', 'app'],
    ['node /tmp/ramu-reveal-shots/launch.mjs', 'app'],
    ['cd /tmp/ramu-reveal-qa && node screenshot-panel.mjs --dark', 'app'],
    ['npx electron .', 'app'],
    ['./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron apps/desktop', 'app'],
    ['npx playwright test', 'app'],
    ['pnpm exec playwright test tests/panel.spec.ts', 'app'],
    ['pnpm e2e', 'app'],
    ['RAMU_HEAVY=app node check.mjs', 'app'],
    ['pnpm build && RAMU_HEAVY=app node check.mjs', 'app'],
    ['pnpm exec vitest run "src/**/*.test.ts"', 'test'],
    ['turbo run build', 'build'],
    ['turbo run test --filter=web', 'test'],
    ['cargo nextest run', 'test'],
    ['xcodebuild test -scheme App', 'test'],
    ['./gradlew assembleDebug', 'build'],
    ['gradle connectedAndroidTest', 'test'],
    ['npx electron-builder --mac', 'build'],
    ['pnpm exec electron-vite build', 'build'],
    ['cd apps/web && pnpm build', 'build'],
    ['cd apps/server && pnpm test 2>&1 | tail -40', 'test'],
    ['(cd apps/web && pnpm test)', 'test'],
    ['bash -lc "cd app && pnpm install"', 'install'],
    ["sh -c 'cargo build'", 'build'],
    ['corepack pnpm install', 'install'],
    ['bundle exec rspec', 'test'],
    ['dotnet build', 'build'],
    ['flutter test', 'test'],
    ['cmake --build build', 'build'],
    ['npx expo run:ios', 'build'],
    ['pnpm typecheck', 'build'],
    ['cd /repo && pnpm run type-check 2>&1 | tail -20', 'build'],
    ['pnpm -r typecheck', 'build'],
    ['pnpm --filter "{apps/**}[origin/main]" --filter "{packages/**}[origin/main]" typecheck', 'build'],
    ['pnpm --filter "./apps/*" typecheck', 'build'],
    ['turbo run typecheck', 'build'],
    ['pnpm check:quick', 'test'],
    ['npm run typecheck', 'build'],
    ['yarn typecheck', 'build'],
    ['bun run typecheck', 'build'],
    ['npx tsc -b', 'build'],
    ['npx vue-tsc --build', 'build'],
    ['cargo check', 'build'],
    ['cargo check --workspace --all-targets 2>&1 | tail', 'build'],
    ['cargo clippy -- -D warnings', 'build'],
    ['mypy', 'build'],
    ['mypy src', 'build'],
    ['python -m mypy .', 'build'],
    ['pyright', 'build'],
    ['npx basedpyright', 'build'],
    ['go vet ./...', 'build'],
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
    'pnpm --filter @ramu/web typecheck',
    'pnpm -F=web run typecheck',
    'pnpm --dir apps/web typecheck',
    'npm run typecheck -w apps/web',
    'turbo run typecheck --filter=web',
    'pnpm typecheck --watch',
    'pnpm lint',
    'cat package.json | grep build',
    'echo pnpm install',
    'node --test test/queue.test.mjs',
    'node scripts/report.mjs',
    'node --test --test-name-pattern="queue order"',
    'cd apps/web && pnpm dev',
    'bash -c "git status"',
    'cargo check -p core',
    'cargo clippy --package=core',
    'mypy src/app.py',
    'pyright app/models.py',
    'mypy --version',
    'go vet ./internal/queue',
    'npx tsc --noEmit -p apps/web',
    'npx playwright install',
  ])('%s is light', (command) => {
    expect(heavyCommand(command)).toBeNull()
  })

  it('counts a project command marked heavy', () => {
    expect(heavyCommand('./scripts/e2e.sh', ['./scripts/e2e.sh'])).toBe('project')
    expect(heavyCommand('cd app &&   ./scripts/e2e.sh', ['./scripts/e2e.sh'])).toBe('project')
    expect(heavyCommand('./scripts/lint.sh', ['./scripts/e2e.sh'])).toBeNull()
  })
})

describe('commandsHeld', () => {
  it('names the providers whose commands cannot wait for room', () => {
    expect(commandsHeld('claude-code', 'full')).toBe(true)
    expect(commandsHeld('opencode', 'auto')).toBe(true)
    expect(commandsHeld('antigravity', 'full')).toBe(true)
    expect(commandsHeld('codex', 'full')).toBe(true)
    expect(commandsHeld('codex', 'edits')).toBe(true)
    // Codex on Auto asks only when it chooses to, and Cursor never asks.
    expect(commandsHeld('codex', 'auto')).toBe(false)
    expect(commandsHeld('cursor', 'full')).toBe(false)
  })
})

describe('app launches', () => {
  it('have a line of their own, one at a time below 32 GB', () => {
    expect(appLaunch('pnpm test:desktop-smoke')).toBe(true)
    expect(appLaunch('pnpm test')).toBe(false)
    expect(appLaunch('node scripts/report.mjs')).toBe(false)
    expect(appLaunchLimit(16 * 1024 ** 3)).toBe(1)
    expect(appLaunchLimit(32 * 1024 ** 3)).toBe(2)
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

describe('remote work', () => {
  it('does not hold a cloud build, a CI run, a deploy or an upload in the heavy line', () => {
    for (const command of [
      'eas build --platform ios --profile production',
      'npx eas build -p android',
      'gh workflow run release.yml',
      'gh run watch 123 --exit-status',
      'vercel deploy --prod',
      'wrangler deploy',
      'fastlane pilot upload',
      'xcrun notarytool submit app.zip --wait',
      'xcrun altool --upload-app -f app.ipa',
    ]) {
      expect(heavyCommand(command), command).toBeNull()
      expect(remoteWork(command), command).not.toBeNull()
    }
  })

  it('keeps a local build heavy', () => {
    expect(heavyCommand('eas build --local --platform ios')).toBe('build')
    expect(remoteWork('eas build --local --platform ios')).toBeNull()
    expect(heavyCommand('./gradlew assembleRelease')).toBe('build')
    expect(heavyCommand('xcodebuild -scheme App archive')).toBe('build')
  })

  it('names what the line waits on', () => {
    expect(remoteWait('gh run watch 123')).toBe('ci')
    expect(remoteWait('cd apps/mobile && eas build -p ios')).toBe('eas')
    expect(remoteWait('sleep 30; gh pr checks 12 --watch')).toBe('ci')
    expect(remoteWait('vercel deploy')).toBe('deploy')
    expect(remoteWait('xcrun notarytool submit a.zip --wait')).toBe('upload')
  })

  it('is no remote wait when the line also works here', () => {
    expect(remoteWait('pnpm build && vercel deploy --prebuilt')).toBeNull()
    expect(remoteWait('node scripts/prepare.mjs && gh workflow run ci.yml')).toBeNull()
    expect(remoteWait('gh run list')).toBeNull()
    expect(remoteWait('git status')).toBeNull()
  })
})

describe('text that only mentions a heavy command', () => {
  it('does not wait', () => {
    for (const command of [
      'ps -axo pid,command | grep -iE "gradle|ninja|xcodebuild|electron"',
      "git log --oneline -i --grep='test\\|slow\\|vitest' | head",
      'git commit -m "Fix the queue; pnpm test passes"',
      "cat > notes.md <<'EOF'\npnpm install\nEOF\ngit status",
      "# don't run it: pnpm build\ngit status",
      'npx vitest run test/commandQueue 2>&1',
      'pnpm test claudeOptions',
    ])
      expect(heavyCommand(command), command).toBeNull()
  })

  it('still sees what a shell, a substitution or a later line runs', () => {
    for (const command of [
      "bash <<'EOF'\npnpm test\nEOF",
      'out="$(pnpm test 2>&1)"',
      'cat > a <<EOF\nhello\nEOF\npnpm test',
      "echo 'a|b'; # it's fine\npnpm test",
      'npx vitest run --reporter dot',
      'npx vitest run test/ 2>&1',
    ])
      expect(heavyCommand(command), command).toBe('test')
  })

  it('names a script by the part that made it heavy', () => {
    expect(heavyPart('set -e\nexport PATH="$N:$PATH"\ncd app && env -u CI pnpm test > /tmp/x.log 2>&1')).toBe(
      'pnpm test',
    )
    expect(heavyPart('git status')).toBeNull()
  })
})
