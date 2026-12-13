import { describe, expect, it } from 'vitest'
import type { RunningService } from '../src/background/runningService'
import { controlService, type ControlDeps } from '../src/cli/serviceControl'

const old: RunningService = { socketPath: '/var/folders/T/ramu.sock', pid: 4242, version: '1.1.0-rc.2', answers: false }

function harness(options: {
  running: RunningService | null
  bundled?: string | null
  /** A version some other starter (the open app) brings up on its own after this many checks. */
  comesBack?: { version: string; after: number } | null
}) {
  const lines: string[] = []
  const events: string[] = []
  let now = 0,
    up: string | null = options.running?.answers ? options.running.version : null,
    checks = 0,
    stopped = false
  const deps: ControlDeps = {
    find: async () => options.running,
    stop: async (service, action) => {
      events.push(`${action} ${service.pid}`)
      stopped = true
      up = null
    },
    start:
      options.bundled === null || options.bundled === undefined
        ? null
        : (socketPath) => {
            events.push(`start ${socketPath}`)
            up = options.bundled!
          },
    answering: async () => {
      checks++
      if (!up && stopped && options.comesBack && checks > options.comesBack.after) up = options.comesBack.version
      return up ? { version: up } : null
    },
    defaultSocket: '/var/folders/T/default.sock',
    say: (line) => lines.push(line),
    sleep: async (ms) => void (now += ms),
    now: () => now,
    notRunning: 'Ramu is not running.',
  }
  return { deps, lines, events }
}

describe('ramu restart', () => {
  it("moves an older service that refuses this command onto the app's bundled version, and says so", async () => {
    const { deps, lines, events } = harness({ running: old, bundled: '1.1.0-rc.3' })
    await controlService('restart', deps)
    expect(events).toEqual(['restart 4242', `start ${old.socketPath}`])
    expect(lines).toEqual(['restarting  1.1.0-rc.2', 'restarted  1.1.0-rc.2 -> 1.1.0-rc.3'])
  })

  it('leaves the start to the open app when it brought the service back first', async () => {
    const { deps, events, lines } = harness({
      running: old,
      bundled: '1.1.0-rc.3',
      comesBack: { version: '1.1.0-rc.3', after: 0 },
    })
    await controlService('restart', deps)
    expect(events).toEqual(['restart 4242'])
    expect(lines.at(-1)).toBe('restarted  1.1.0-rc.2 -> 1.1.0-rc.3')
  })

  it('starts the bundled service when none was running', async () => {
    const { deps, lines, events } = harness({ running: null, bundled: '1.1.0-rc.3' })
    await controlService('restart', deps)
    expect(events).toEqual(['start /var/folders/T/default.sock'])
    expect(lines).toEqual(['started  1.1.0-rc.3'])
  })

  it('reports a command installed apart from the app when nothing starts the service again', async () => {
    const { deps } = harness({ running: old })
    await expect(controlService('restart', deps, { start: 1000, comeBack: 1000 })).rejects.toThrow(/Nothing started it/)
  })

  it('reports what came back for a command installed apart from the app', async () => {
    const { deps, lines } = harness({ running: old, comesBack: { version: '1.1.0-rc.3', after: 2 } })
    await controlService('restart', deps)
    expect(lines.at(-1)).toBe('restarted  1.1.0-rc.2 -> 1.1.0-rc.3')
  })

  it('says the service is not running when there is nothing to restart or start', async () => {
    const { deps } = harness({ running: null })
    await expect(controlService('restart', deps)).rejects.toThrow('Ramu is not running.')
  })
})

describe('ramu stop', () => {
  it('stops a service of any release and waits for it', async () => {
    const { deps, lines, events } = harness({ running: old, bundled: '1.1.0-rc.3' })
    await controlService('stop', deps)
    expect(events).toEqual(['stop 4242'])
    expect(lines).toEqual(['stopping', 'stopped'])
  })

  it('says the service is not running when none is', async () => {
    const { deps } = harness({ running: null, bundled: '1.1.0-rc.3' })
    await expect(controlService('stop', deps)).rejects.toThrow('Ramu is not running.')
  })
})
