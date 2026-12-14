import { expect, it, vi } from 'vitest'
import { registerDeployHandlers } from '../src/ipc/handlers/deploy'

const setup = (local: boolean) => {
  const migrations = { plan: vi.fn(), save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }
  const methods = registerDeployHandlers({
    host: { canAdministerIntegrations: () => local },
    migrations,
    workspace: { listProjects: () => [{ id: 'p1', name: 'Shop' }] },
  } as never)
  return { methods, migrations }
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
  const { methods } = setup(true)
  const args = (method: string, value: unknown[]) => methods[method]!.args.safeParse(value).success
  expect(args('deploy.setProductionDatabase', ['p1', 'not an address'])).toBe(false)
  expect(args('deploy.setProductionDatabase', ['p1', `postgres://${'x'.repeat(2000)}`])).toBe(false)
  expect(() => methods['deploy.migrations']!.run('other')).toThrow('not on this host')
})
