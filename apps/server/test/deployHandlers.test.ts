import { expect, it, vi } from 'vitest'
import type { LiveCard } from '@ramu/shared/types/deploy'
import { registerDeployHandlers } from '../src/ipc/handlers/deploy'
import { LiveCards } from '../src/workspace/deploy/liveCards'

const setup = (local: boolean, extra: Record<string, unknown> = {}) => {
  const migrations = { plan: vi.fn(), save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }
  const uptime = { status: vi.fn(), setEnabled: vi.fn(), setAddress: vi.fn(() => ({ address: 'https://shop.id' })) }
  const methods = registerDeployHandlers({
    host: { canAdministerIntegrations: () => local },
    migrations,
    uptime,
    workspace: {
      listProjects: () => [{ id: 'p1', name: 'Shop' }],
      listRepositories: () => [
        { id: 'r1', name: 'shop', root: '/tmp/shop' },
        { id: 'r2', name: 'notes', root: '/tmp/notes' },
      ],
    },
    ...extra,
  } as never)
  return { methods, migrations, uptime }
}

it('saves the production database address only on the host itself', async () => {
  const { methods, migrations } = setup(false)
  expect(() => methods['deploy.setProductionDatabase']!.run('p1', 'postgres://u:p@db/x')).toThrow(
    'Change settings over an encrypted connection',
  )
  expect(migrations.save).not.toHaveBeenCalled()
  const host = setup(true)
  await host.methods['deploy.setProductionDatabase']!.run('p1', 'postgres://u:p@db/x')
  expect(host.migrations.save).toHaveBeenCalledWith('p1', 'postgres://u:p@db/x')
  await host.methods['deploy.setProductionDatabase']!.run('p1', null)
  expect(host.migrations.remove).toHaveBeenCalledWith('p1')
})

it('bounds every input and refuses an unknown project', () => {
  const { methods, uptime } = setup(true)
  const args = (method: string, value: unknown[]) => methods[method]!.args.safeParse(value).success
  expect(args('deploy.setLiveAddress', ['p1', 'https://shop.id'])).toBe(true)
  expect(args('deploy.setLiveAddress', ['p1', null])).toBe(true)
  expect(args('deploy.setLiveAddress', ['p1', 'ftp://shop.id'])).toBe(false)
  expect(args('deploy.setLiveAddress', ['p1', `https://${'x'.repeat(2000)}.id`])).toBe(false)
  expect(args('deploy.setProductionDatabase', ['p1', 'not an address'])).toBe(false)
  expect(() => methods['deploy.setLiveAddress']!.run('other', 'https://shop.id')).toThrow('not on this host')
  expect(methods['deploy.setLiveAddress']!.run('p1', 'https://shop.id')).toEqual({ address: 'https://shop.id' })
  expect(uptime.setAddress).toHaveBeenCalledWith('p1', 'https://shop.id')
})

it('builds the Live card from host state, reading the Git host’s checks once a minute', async () => {
  const checks = {
    repoId: 'r1',
    name: 'shop',
    branch: 'main',
    commit: 'a'.repeat(40),
    checks: [{ name: 'Vercel', state: 'success' as const, url: 'https://vercel.com/me/shop/1' }],
  }
  const read = vi.fn(async (repository: { id: string }) => (repository.id === 'r1' ? checks : null))
  const status = (projectId: string) => ({
    enabled: true,
    address: projectId === 'p1' ? 'https://shop.id' : null,
    source: 'saved' as const,
    url: null,
    last: null,
    downSince: projectId === 'p1' ? 5 : null,
    gap: null,
    incident: projectId === 'p1' ? { taskId: 't1', openedAt: 5, fixAskedAt: null } : null,
    deployedAt: null,
  })
  const created: unknown[] = []
  let routineId: string | null = null
  const cards = new LiveCards(
    {
      projects: () => [
        { id: 'p1', name: 'Shop' },
        { id: 'p2', name: 'Notes' },
      ],
      repositories: () => [
        { id: 'r1', name: 'shop', root: '/tmp/shop' },
        { id: 'r2', name: 'notes', root: '/tmp/notes' },
      ],
      uptime: {
        status,
        dailyRoutine: (projectId: string) => (projectId === 'p1' ? routineId : null),
        setDailyRoutine: (_projectId: string, id: string | null) => void (routineId = id),
        fix: vi.fn(),
      } as never,
      taskTitle: (taskId) => (taskId === 't1' ? 'Down: shop.id' : null),
      routine: (id) => (id === 'r-daily' ? { nextRunAt: 99 } : null),
      autoDeploy: async () => true,
      createDailyCheck: (input) => {
        created.push(input)
        return 'r-daily'
      },
    },
    read as never,
  )
  const { methods } = setup(false, { liveCards: cards })
  const listed = (await methods['deploy.cards']!.run()) as LiveCard[]
  // Notes has nothing live, so Work lists only the shop.
  expect(listed.map((card) => card.projectId)).toEqual(['p1'])
  expect(listed[0]).toMatchObject({
    projectName: 'Shop',
    incidentTitle: 'Down: shop.id',
    deploys: [checks],
    autoDeploy: true,
  })
  await methods['deploy.cards']!.run()
  expect(read).toHaveBeenCalledTimes(2)
  // The card itself asks the Git host again.
  await methods['deploy.card']!.run('p1')
  expect(read).toHaveBeenCalledTimes(4)
  expect(() => methods['deploy.card']!.run('other')).toThrow('not on this host')

  const daily = (await methods['deploy.checkDaily']!.run('p1')) as LiveCard
  expect(daily.dailyCheck).toEqual({ routineId: 'r-daily', nextRunAt: 99 })
  expect(created).toEqual([
    expect.objectContaining({ projectId: 'p1', prompt: expect.stringContaining('https://shop.id') }),
  ])
  await methods['deploy.checkDaily']!.run('p1')
  expect(created).toHaveLength(1)
  await expect(cards.checkDaily('p2')).rejects.toThrow('Save the live address first')
})

it('reads every Live card once for callers asking together, and again after a change to one', async () => {
  let release = () => {}
  const autoDeploy = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        release = () => resolve(false)
      }),
  )
  const status = () => ({
    enabled: true,
    address: 'https://shop.id',
    source: 'saved' as const,
    url: null,
    last: null,
    downSince: null,
    gap: null,
    incident: null,
    deployedAt: null,
  })
  const uptime = { status, dailyRoutine: () => null, setEnabled: vi.fn() }
  const cards = new LiveCards(
    {
      projects: () => [{ id: 'p1', name: 'Shop' }],
      repositories: () => [],
      uptime: uptime as never,
      taskTitle: () => null,
      routine: () => null,
      autoDeploy,
      createDailyCheck: () => 'r',
    },
    vi.fn(async () => null) as never,
  )
  const { methods } = setup(false, { liveCards: cards, uptime })
  const together = [1, 2, 3, 4, 5].map(() => methods['deploy.cards']!.run() as Promise<LiveCard[]>)
  await vi.waitFor(() => expect(autoDeploy).toHaveBeenCalledTimes(1))
  release()
  const answers = await Promise.all(together)
  expect(new Set(answers).size).toBe(1)
  expect(answers[0]!.map((card) => card.projectId)).toEqual(['p1'])
  // Asked again right after, the same reading answers.
  expect(await methods['deploy.cards']!.run()).toBe(answers[0])
  expect(autoDeploy).toHaveBeenCalledTimes(1)
  await methods['deploy.setUptime']!.run('p1', false)
  const after = methods['deploy.cards']!.run() as Promise<LiveCard[]>
  await vi.waitFor(() => expect(autoDeploy).toHaveBeenCalledTimes(2))
  release()
  await after
})
