import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, sep } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// Same idea as T3 Code's reactCompilerCoverage test: compile every phone source file the way Metro does and fail on
// a component the compiler skips, so a rules-of-React slip cannot silently turn memoization off for it.
const mobileRoot = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(join(mobileRoot, 'package.json'))
const babel = require('@babel/core')

// Files with a component the compiler skips, and why (reasons without line numbers). Most are not bugs: a component
// that reads a Reanimated shared value's `.value` or a ref in render, suppresses a hooks lint rule, or uses a
// try/finally the compiler cannot lower is left as written, which is safe. The file is a ratchet: a new skip fails the
// test, and so does a skip that went away. Regenerate with RAMU_COMPILER_UPDATE=1 after checking the change.
const baselineFile = join(mobileRoot, 'test/reactCompilerBailouts.json')

// Metro's release flags for iOS; experiments.reactCompiler turns supportsReactCompiler on.
const metroCaller = {
  name: 'metro',
  bundler: 'metro',
  platform: 'ios',
  isDev: false,
  isServer: false,
  isNodeModule: false,
  supportsStaticESM: true,
  supportsReactCompiler: true,
}

const sourceFiles = readdirSync(join(mobileRoot, 'src'), { recursive: true })
  .map(String)
  .filter((file) => /\.tsx?$/.test(file) && !/\.(test\.tsx?|d\.ts)$/.test(file))
  .map((file) => `src/${file.split(sep).join('/')}`)
  .sort()

function compileLikeMetro(file, events, extra = {}) {
  return babel.transformFileSync(join(mobileRoot, file), {
    babelrc: false,
    configFile: false,
    cwd: mobileRoot,
    presets: [
      [
        require.resolve('babel-preset-expo'),
        { 'react-compiler': { logger: { logEvent: (_file, event) => events.push(event) } } },
      ],
    ],
    caller: metroCaller,
    code: false,
    ...extra,
  })
}

/** What the compiler made of a phone source file, and why it left parts of it alone. */
function compiled(file) {
  const events = []
  const { code } = compileLikeMetro(file, events, { code: true })
  const reasons = events
    .filter((event) => event.kind === 'CompileError' || event.kind === 'CompileSkip')
    .map((event) => {
      const options = event.detail?.options ?? event.detail
      return `${options?.category ?? event.kind}: ${options?.reason ?? event.reason ?? ''}`.trim()
    })
  return { file, code, bailouts: [...new Set(reasons)].sort() }
}
// Compiling the whole app takes most of a minute, so the tests about every file share one pass.
let pass
const everyFile = () => (pass ??= sourceFiles.map(compiled))

test('the phone app turns the React Compiler on for Metro', () => {
  const app = JSON.parse(readFileSync(join(mobileRoot, 'app.json'), 'utf8'))
  assert.equal(app.expo.experiments.reactCompiler, true)
  const pkg = JSON.parse(readFileSync(join(mobileRoot, 'package.json'), 'utf8'))
  assert.ok(pkg.devDependencies['babel-plugin-react-compiler'])
})

test('the compiler rewrites a component and the runtime it needs resolves', () => {
  const file = 'src/app/index.tsx'
  const { code } = compileLikeMetro(file, [], { code: true })
  assert.match(code, /react\/compiler-runtime/)
  require.resolve('react/compiler-runtime')
})

// A hook the compiler cannot recognise by name (`use`, or a method not called useX) is memoized like a pure call, so
// it runs on the first render only and the next render has fewer hooks: "Cannot read property 'next' of undefined".
test('the compiler never memoizes a hook call it did not recognise as a hook', () => {
  const memoized = everyFile().filter(({ code }) => /=\s*[\w$.]+\.use\(/.test(code))
  assert.deepEqual(
    memoized.map(({ file }) => file),
    [],
  )
})

test('no phone source file is newly skipped by the compiler', () => {
  const current = {}
  for (const { file, bailouts } of everyFile()) {
    if (bailouts.length) current[file] = bailouts
  }
  if (process.env.RAMU_COMPILER_UPDATE) {
    writeFileSync(baselineFile, `${JSON.stringify(current, null, 2)}\n`)
    return
  }
  const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'))
  assert.deepEqual(current, baseline)
})

test('the baseline lists only files that exist', () => {
  const baseline = JSON.parse(readFileSync(baselineFile, 'utf8'))
  assert.deepEqual(
    Object.keys(baseline).filter((file) => !sourceFiles.includes(file)),
    [],
  )
})
