import { expect, it } from 'vitest'
import { projectStart } from '../src/navigation/projectStart'

const on = (host: string, own: { reachable?: false } = {}) => ({
  host,
  project: { id: `${host}-p`, name: 'garden', ...own },
})
const from = {
  own: 'local',
  connected: (host: string) => host !== 'away',
  latest: ({ host }: { host: string }) => ({ away: 9, attic: 5, shed: 3, local: 1 })[host] ?? 0,
}

it('starts on this computer when it has the project, else where its latest thread is', () => {
  expect(projectStart([on('attic'), on('local')], from)?.host).toBe('local')
  expect(projectStart([on('shed'), on('attic')], from)?.host).toBe('attic')
})

it('prefers a host that can start it now, and still answers when none can', () => {
  expect(projectStart([on('away'), on('shed')], from)?.host).toBe('shed')
  expect(projectStart([on('away')], from)?.host).toBe('away')
  expect(projectStart([on('local', { reachable: false }), on('shed')], from)?.host).toBe('shed')
})
