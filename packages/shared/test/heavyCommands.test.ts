import { describe, expect, it } from 'vitest'
import {
  appLaunch,
  appLaunchLimit,
  automaticHeavyLimit,
  commandForms,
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
    expect(heavyCommand('./scripts/e2e.sh', { project: ['./scripts/e2e.sh'] })).toBe('project')
    expect(heavyCommand('cd app &&   ./scripts/e2e.sh', { project: ['./scripts/e2e.sh'] })).toBe('project')
    expect(heavyCommand('./scripts/lint.sh', { project: ['./scripts/e2e.sh'] })).toBeNull()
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

describe('commands as agents write them', () => {
  it.each([
    // Redirections and pipes.
    ['make test 2>&1 | tail -22', 'build'],
    ['make test > log 2>&1', 'build'],
    ['make check >/dev/null 2>&1', 'build'],
    ['make build &> build.log', 'build'],
    ['make build 2> >(grep error)', 'build'],
    // The shell's own words.
    ['for i in 1 2; do swift test; done', 'test'],
    ['for p in web api; do pnpm --filter $p test 2>&1 | tail -3; done', 'test'],
    ['if true; then swift build; fi', 'build'],
    ['if ! make check; then echo failed; fi', 'build'],
    ['while ! make build; do sleep 5; done', 'build'],
    ['{ time make build; } 2>&1 | tail -4', 'build'],
    ['(cd app && make build) & (cd api && cargo test) & wait', 'build'],
    ['git pull & pnpm test', 'test'],
    ['check() { make test; }; check', 'build'],
    ['case $1 in full) make test ;; esac', 'build'],
    // Variables, substitutions and shells in shells.
    ['T="make test"; $T 2>&1 | tail', 'build'],
    ['export RUN="swift test"\n${RUN} --parallel', 'test'],
    ['out=$(make build 2>&1); echo "$out" | tail', 'build'],
    ['echo "`make build`"', 'build'],
    ["zsh -lc 'cd app && make test 2>&1 | tail'", 'build'],
    ['env CI=1 bash -c "bash -c \'pnpm test\'"', 'test'],
    ['eval "make test"', 'build'],
    ['make \\\n  build', 'build'],
    // Arguments and wrappers.
    ['make build UNIVERSAL=1', 'build'],
    ['make test ONLY=queue', 'build'],
    ['make -C apps/mac -j8 test', 'build'],
    ['/usr/bin/make test-all', 'build'],
    ['flock /tmp/screen.lock make test', 'build'],
    ['xcrun swift build -c release', 'build'],
    ['uv run pytest', 'test'],
    ['python3 -B -m pytest', 'test'],
    ['./node_modules/.bin/vitest run', 'test'],
    // Native build tools.
    ['ninja -C out/release', 'build'],
    ['autoninja -C out/arm64 -j 4 chrome', 'build'],
    ['cmake --build build --parallel', 'build'],
    ['bazel test //...', 'test'],
    ['bazelisk build //app', 'build'],
    ['meson compile -C build', 'build'],
    ['just build', 'build'],
    ['just test-all', 'build'],
    ['task test', 'build'],
    // The same rules reach a tool through whatever runs it.
    ['bundle exec rake test 2>&1 | tail', 'test'],
    ['npx --yes -p vitest@5 vitest@5 run', 'test'],
    ['poetry run pytest > log', 'test'],
    // Other stacks.
    ['for m in a b; do dotnet test $m; done', 'test'],
    ['dotnet publish -c Release', 'build'],
    ['mvn -q clean install', 'build'],
    ['./gradlew clean :app:assembleDebug --no-daemon', 'build'],
    ['php artisan test', 'test'],
    ['php vendor/bin/phpunit --testdox', 'test'],
    ['cargo +nightly test', 'test'],
    ['(cd svc && go build ./...)', 'build'],
    ['docker compose up -d --build 2>&1 | tail', 'build'],
    // Work that is neither a build nor a test.
    ['ffmpeg -y -i in.mov -c:v libx264 out.mp4 2>/dev/null', 'work'],
    ['pg_restore -d app dump.bin', 'work'],
    ['ollama run some-model "hello"', 'work'],
    ['time hyperfine ./tool', 'work'],
  ])('%s is heavy (%s)', (command, kind) => {
    expect(heavyCommand(command)).toBe(kind)
  })

  it.each([
    'cat Makefile',
    'grep -n "make test" README.md',
    "rg 'swift test|cargo build' docs",
    'echo "run make build first"; git status',
    'git commit -m "Fix the build; make test passes" && git push',
    'ssh builder "make build"',
    "python3 - <<'EOF'\nimport os\nos.system('make build')\nEOF",
    'sleep 60; tail -5 build.log',
    'make clean',
    'make help',
    'make dev',
    'make -n build',
    'make test DRY_RUN=1',
    'ffmpeg -i in.mov -frames:v 1 out.png',
    'ffmpeg -version',
    'docker ps',
    'docker compose logs api',
    'gradle tasks',
    'bundle exec rspec spec/user_spec.rb',
    'ninja -t clean',
    'ninja -n',
    'meson setup build',
    'just',
    'just --list',
    'xcodebuild -version',
    'swift build --show-bin-path',
    'cargo test -- --list',
    'swift test --help | grep filter',
    'python3 -m unittest tests.test_queue',
    'python3 -m http.server',
    'for f in a b; do npx vitest run test/$f.test.ts; done',
    'npx vitest run $(git diff --name-only -- test)',
    'npx vitest run test/queue.test.ts > log 2>&1',
    'pnpm dev > dev.log 2>&1 &',
    'cargo watch -x test',
    'tail -f test > build',
  ])('%s is light', (command) => {
    expect(heavyCommand(command)).toBeNull()
  })
})

describe('a project’s own heavy commands', () => {
  const heavy = (command: string, ...project: string[]) => heavyCommand(command, { project })

  it('count by how they start, with redirections, wrappers and arguments', () => {
    for (const command of [
      'scripts/bench.sh',
      './scripts/bench.sh full > log 2>&1',
      'cd app && bash scripts/bench.sh 2>&1 | tail',
      '(time scripts/bench.sh)',
      'for i in 1 2; do CI=1 timeout 600 scripts/bench.sh $i; done',
    ])
      expect(heavy(command, './scripts/bench.sh'), command).toBe('project')
    expect(heavy('cat scripts/bench.sh', 'scripts/bench.sh')).toBeNull()
    expect(heavy('scripts/bench.sh.old', 'scripts/bench.sh')).toBeNull()
    expect(heavy('scripts/bench.sh --help', 'scripts/bench.sh')).toBeNull()
  })

  it('may be patterns', () => {
    expect(heavy('scripts/engine/build.sh arm64', 'scripts/engine/*.sh')).toBe('project')
    expect(heavy('python3 -B scripts/checks/run.py', 'python3 -B scripts/checks/*')).toBe('project')
    expect(heavy('scripts/other.sh', 'scripts/engine/*.sh')).toBeNull()
    expect(heavy('anything', '*')).toBe('project')
  })

  it('of several commands count when all of them run', () => {
    expect(heavy('cd app; ./prepare; ./verify-all 2>&1', './prepare && ./verify-all')).toBe('project')
    expect(heavy('./prepare', './prepare && ./verify-all')).toBeNull()
  })

  it('stay light for one test file', () => {
    expect(heavy('npm test -- test/queue.test.js', 'npm test')).toBeNull()
    expect(heavy('./run-tests test/queue.test.js', './run-tests')).toBeNull()
  })
})

describe('commandForms', () => {
  const forms = (line: string, root?: string) => commandForms(line, root).map(({ form }) => form)

  it('are the same each time a command is run, whatever it is given', () => {
    for (const [first, second, form] of [
      [
        'python3 -B tools/run.py nightly --key a1',
        'TOKEN=x python3 ./tools/run.py nightly > l 2>&1',
        'python3 tools/run.py nightly',
      ],
      ['ffmpeg -i a.mov /tmp/x1/out.mp4', 'ffmpeg -y -i b.mov c.mp4', 'ffmpeg *.mov *.mp4'],
      ['mysql app < dump-2026-01-02.sql', 'mysql app < other.sql', 'mysql app *.sql'],
      ['zorkify 4711 2026-12-23 deadbeef01', 'zorkify 12 2027-01-01 cafebabe99', 'zorkify'],
      ['npx prettier@4 --write .', 'npx prettier --write .', 'prettier'],
      ['docker compose exec db import', 'docker compose exec -T other import', 'docker compose exec'],
      ['./bench one https://a.test/x', 'timeout 60 ./bench one', 'bench one'],
    ] as const) {
      expect(forms(first), first).toEqual([form])
      expect(forms(second), second).toEqual([form])
    }
  })

  it('name a script as the project’s folder sees it', () => {
    for (const line of ['python3 tools/a.py', 'cd tools && python3 a.py', 'python3 /work/app/tools/a.py'])
      expect(forms(line, '/work/app'), line).toEqual(['python3 tools/a.py'])
  })

  it('leave out what says nothing lasting, or never waits', () => {
    for (const command of [
      'git status',
      'grep -r x .',
      'python3 -c "print(1)"',
      "node - <<'E'\nx\nE",
      'npx vitest run test/a.test.ts',
      'pnpm dev',
      '$TOOL run',
      '(( 110 ))',
    ])
      expect(forms(command), command).toEqual([])
  })
})

it('remembers a file given to a database, not a query written on the line', () => {
  const forms = (line: string) => commandForms(line, '/work/app').map(({ form }) => form)
  expect(forms('psql app -f seed/2026-12.sql')).toEqual(['psql app *.sql'])
  expect(forms('sqlite3 app.db < import.sql')).toEqual(['sqlite3 *.db *.sql'])
  expect(forms('psql app -c "select 1"; sqlite3 app.db "select 1"')).toEqual([])
})

it('shows a command as it was written, runner included', () => {
  expect(heavyPart('cd app && CI=1 npx vitest run > log')).toBe('npx vitest run')
})

it('takes a still picture for quick, and a video for work', () => {
  expect(heavyCommand('ffmpeg -y -i a.png -i b.png -filter_complex hstack out.png')).toBeNull()
  expect(heavyCommand('ffmpeg -y -i a.mov -c:v libx264 out.mp4')).toBe('work')
})
