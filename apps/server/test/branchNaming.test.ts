import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { branchConvention, generateBranchName } from '../src/workspace/branchNaming'
const intent = { strategy: 'semantic' as const, instructions: '', prompt: 'Fix login timeout' }
afterEach(() => vi.useRealTimers())
it('accepts complete semantic/custom names without stacking a fixed prefix', async () => {
  expect(await generateBranchName('Login', intent, async () => 'bugfix/login-timeout\n')).toEqual({
    name: 'bugfix/login-timeout',
    source: 'generated',
  })
  const analyze = vi.fn(async (_prompt: string) => 'ABC-123/login')
  expect(
    await generateBranchName('Login', { ...intent, strategy: 'custom', instructions: 'Use ABC-123/' }, analyze),
  ).toEqual({ name: 'ABC-123/login', source: 'generated' })
  expect(analyze.mock.calls[0]?.[0]).toContain('Use ABC-123/')
})
it('falls back deterministically for invalid output, errors and unavailable providers', async () => {
  for (const output of ['Here is fix/login', 'fix/../login', '```fix/login```', 'HEAD', 'fix/' + 'a'.repeat(170)]) {
    expect(await generateBranchName('Login', intent, async () => output)).toEqual({
      name: 'ramu/login',
      source: 'fallback',
    })
  }
  expect(
    await generateBranchName('Login', intent, async () => {
      throw new Error('limit')
    }),
  ).toEqual({ name: 'ramu/login', source: 'fallback' })
})
it('bounds model input and aborts a stuck analysis at the deadline', async () => {
  vi.useFakeTimers()
  let signal: AbortSignal | undefined
  let prompt = ''
  const result = generateBranchName(
    'Login',
    { ...intent, prompt: 'x'.repeat(100000), instructions: 'y'.repeat(100000), strategy: 'custom' },
    async (p, s) => {
      prompt = p
      signal = s
      return new Promise<string>(() => {})
    },
    50,
  )
  await vi.advanceTimersByTimeAsync(50)
  expect(await result).toEqual({ name: 'ramu/login', source: 'fallback' })
  expect(signal?.aborted).toBe(true)
  expect(prompt.length).toBeLessThan(9000)
})
it('cancels abandoned generation and skips an already cancelled request', async () => {
  const controller = new AbortController()
  let signal: AbortSignal | undefined
  const analyze = vi.fn(async (_prompt: string, active: AbortSignal) => {
    signal = active
    return new Promise<string>(() => {})
  })
  const pending = generateBranchName('Login', intent, analyze, 15000, controller.signal)
  controller.abort()
  expect(await pending).toEqual({ name: 'ramu/login', source: 'fallback' })
  expect(signal?.aborted).toBe(true)
  await generateBranchName('Login', intent, analyze, 15000, controller.signal)
  expect(analyze).toHaveBeenCalledTimes(1)
})
it('picks one of the listed types, and uses the fixed prefix when none fits or naming fails', async () => {
  const rules = { prefix: 'ana/', types: ['feat/', 'fix/'], convention: '' }
  const analyze = vi.fn(async (_prompt: string) => 'fix/login-timeout')
  const name = async (answer: () => Promise<string>, over = {}) =>
    (await generateBranchName('Login', intent, answer, 15_000, undefined, { ...rules, ...over })).name
  expect(await name(() => analyze(''))).toBe('fix/login-timeout')
  expect(await name(async () => 'wip/login-timeout')).toBe('ana/login-timeout')
  expect(await name(async () => 'login-timeout')).toBe('ana/login-timeout')
  expect(await name(async () => 'wip/login-timeout', { prefix: '' })).toBe('login-timeout')
  expect(await name(async () => 'not a name')).toBe('ana/login')
  // One request names and sorts it.
  analyze.mockClear()
  await generateBranchName('Login', intent, analyze, 15_000, undefined, rules)
  expect(analyze).toHaveBeenCalledTimes(1)
  expect(analyze.mock.calls[0]![0]).toContain('feat/, fix/')
})
it('follows the branch convention in the repository’s instructions', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ramu-convention-'))
  try {
    expect(await branchConvention(dir)).toBe('')
    writeFileSync(
      join(dir, 'AGENTS.md'),
      '# Shop\n\nCommit finished work on your branch.\nName branches SHOP-<ticket>-slug.\n',
    )
    writeFileSync(join(dir, '..', 'ramu-outside.md'), 'Name branches outside/x')
    symlinkSync(join(dir, '..', 'ramu-outside.md'), join(dir, 'CONTRIBUTING.md'))
    const convention = await branchConvention(dir)
    expect(convention).toBe('Name branches SHOP-<ticket>-slug.')
    const analyze = vi.fn(async (_prompt: string) => 'SHOP-12-login')
    const rules = { prefix: 'ramu/', types: ['feat/'], convention }
    expect((await generateBranchName('Login', intent, analyze, 15_000, undefined, rules)).name).toBe('SHOP-12-login')
    expect(analyze.mock.calls[0]![0]).toContain('SHOP-<ticket>-slug')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(join(dir, '..', 'ramu-outside.md'), { force: true })
  }
})
