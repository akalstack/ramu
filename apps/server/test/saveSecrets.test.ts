import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { SecretInput } from '@ramu/shared/types'
import type { SecretReference } from '@ramu/shared/secrets'
import { registerAgentHandlers } from '../src/ipc/handlers/agent'
import type { HandlerContext } from '../src/ipc/types'
import { SecretFiles } from '../src/agent/secretFiles'

const directories: string[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function setup({ local = true } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'ramu-save-secrets-'))
  directories.push(directory)
  const files = new SecretFiles(join(directory, 'secret-files'))
  const tasks: Record<string, { status: string }> = { open: { status: 'active' }, old: { status: 'archived' } }
  const save = vi.fn(async () => {})
  const handlers = registerAgentHandlers({
    agents: { writeSecrets: (values: string[]) => files.writeAll(values) },
    workspace: {
      getTask: (id: string) => {
        const task = tasks[id]
        if (!task) throw new Error(`Unknown thread ${id}`)
        return task
      },
    },
    host: { canAdministerIntegrations: () => local },
    environment: { status: () => ({ state: 'available', values: { global: [{ key: 'OTHER', value: 'x' }] } }), save },
  } as unknown as HandlerContext)
  const handler = handlers['agent.saveSecrets']!
  const call = (...args: unknown[]) => {
    const [taskId, secrets] = handler.args.parse(args) as [string | null, SecretInput[]]
    return handler.run(taskId, secrets) as Promise<SecretReference[]>
  }
  const stored = () => readdirSync(files.directory)
  return { call, handler, save, stored }
}

it('stores each value in an owner-only file and returns only where it is', async () => {
  const s = setup()
  const saved = await s.call('open', [{ label: 'Vercel token', secret: '  tok_123\n' }])
  expect(saved).toEqual([{ label: 'Vercel token', file: expect.any(String) }])
  expect(JSON.stringify(saved)).not.toContain('tok_123')
  expect(readFileSync(saved[0]!.file, 'utf8')).toBe('tok_123')
  expect(statSync(saved[0]!.file).mode & 0o777).toBe(0o600)
  expect(s.save).not.toHaveBeenCalled()
})

it('works before the thread exists, and keeps a variable for new threads on this host', async () => {
  const s = setup()
  const saved = await s.call(null, [
    { label: 'Vercel token', secret: 'tok_1', keepAs: 'VERCEL_TOKEN' },
    { label: 'Team', secret: 'team_2' },
  ])
  expect(saved.map((entry) => entry.savedAs)).toEqual(['VERCEL_TOKEN', undefined])
  expect(s.save).toHaveBeenCalledWith({
    global: [
      { key: 'OTHER', value: 'x' },
      { key: 'VERCEL_TOKEN', value: 'tok_1' },
    ],
  })
})

it('refuses empty, oversized, unnamed, too many and reserved input before storing anything', () => {
  const s = setup()
  const bad = [
    ['open', []],
    ['open', [{ label: 'Token', secret: '   ' }]],
    ['open', [{ label: 'Token', secret: 'x'.repeat(64 * 1024 + 1) }]],
    ['open', [{ label: '', secret: 'value' }]],
    ['open', [{ label: 'x'.repeat(101), secret: 'value' }]],
    ['open', Array.from({ length: 11 }, () => ({ label: 'Token', secret: 'value' }))],
    ['open', [{ label: 'Token', secret: 'value', keepAs: 'RAMU_TOKEN' }]],
    ['open', [{ label: 'Token', secret: 'value', keepAs: 'not a name' }]],
    ['x'.repeat(101), [{ label: 'Token', secret: 'value' }]],
  ]
  for (const args of bad) expect(() => s.handler.args.parse(args), JSON.stringify(args).slice(0, 80)).toThrow()
})

it('refuses an unknown or archived thread, and a variable from another device, without leaving a file', async () => {
  const s = setup()
  await expect(s.call('missing', [{ label: 'Token', secret: 'value' }])).rejects.toThrow('Unknown thread')
  await expect(s.call('old', [{ label: 'Token', secret: 'value' }])).rejects.toThrow('archived')
  const remote = setup({ local: false })
  await expect(remote.call('open', [{ label: 'Token', secret: 'value', keepAs: 'TOKEN' }])).rejects.toThrow()
  expect(remote.stored()).toEqual([])
  expect(remote.save).not.toHaveBeenCalled()
})
