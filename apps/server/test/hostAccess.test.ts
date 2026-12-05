import { expect, it } from 'vitest'
import { deviceMayInvoke, HOST_METHODS } from '../src/remote/access'

const host = { kind: 'host', role: 'owner' } as never
const phone = { role: 'owner' } as never

it('lets a paired host start, check and message its threads and list projects and models, and nothing else', () => {
  for (const method of HOST_METHODS) expect(deviceMayInvoke(host, method)).toBe(true)
  expect(deviceMayInvoke(host, 'hostThreads.models')).toBe(true)
  // Without it a linked host's checkpoints never arrive, so no thread could continue here.
  expect(deviceMayInvoke(host, 'hostThreads.checkpoint')).toBe(true)
  for (const method of [
    'agent.catalog',
    'settings.models.get',
    'providers.status',
    'files.read',
    'git.status',
    'term.create',
    'settings.app.set',
    'agent.events',
    'agent.start',
    'tasks.list',
    'threads.startInProject',
    'browser.activity',
    'network.status',
    'projects.list',
  ])
    expect(deviceMayInvoke(host, method)).toBe(false)
})

it('keeps the host-only calls away from phones and desktops', () => {
  expect(deviceMayInvoke(phone, 'hostThreads.start')).toBe(false)
  expect(deviceMayInvoke(undefined, 'hostThreads.status')).toBe(false)
  expect(deviceMayInvoke(phone, 'hostThreads.models')).toBe(false)
  expect(deviceMayInvoke(phone, 'projects.list')).toBe(true)
})
