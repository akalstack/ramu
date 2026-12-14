import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { listenToHost, closeHostSockets } from '../../src/hostSocket'

it('keeps one connection while WhatsApp rotates codes and settings change', async () => {
  const repo = resolve(import.meta.dirname, '../../../..')
  const electron = createRequire(join(repo, 'apps/desktop/package.json'))('electron') as string
  const profile = mkdtempSync(join(tmpdir(), 'ramu-wa-long-'))
  const path = join(tmpdir(), `ramu-${process.getuid!()}-${createHash('sha256').update(profile).digest('hex').slice(0, 20)}.sock`)
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const key of Object.keys(env)) if (key.startsWith('RAMU_')) delete env[key]
  Object.assign(env, { ELECTRON_RUN_AS_NODE: '1', RAMU_USER_DATA: profile, RAMU_WORKTREES: join(profile, 'wt') })
  const host = spawn(electron, [join(repo, 'apps/desktop/out/main/daemon.js')], { env, stdio: 'ignore' })
  const t0 = Date.now()
  const log = (...a: unknown[]) => process.stdout.write(`${((Date.now() - t0) / 1000).toFixed(1)} ${a.join(' ')}\n`)
  try {
    for (let i = 0; i < 100 && !existsSync(path); i++) await new Promise((r) => setTimeout(r, 200))
    await new Promise((r) => setTimeout(r, 1000))
    const states: string[] = []
    const events: Record<string, number> = {}
    const { socket } = listenToHost(
      { kind: 'socket', path },
      { event: (c) => (events[c] = (events[c] ?? 0) + 1), state: (s) => (states.push(s), log('state', s)) },
      { clientId: 'long-check' },
    )
    await new Promise((r) => setTimeout(r, 1500))
    states.length = 0
    const call = (m: string, a: unknown[] = []) => socket.invoke(m, a) as Promise<any>
    const added = await call('channels.add', ['whatsapp'])
    const codes = new Set<string>()
    for (let i = 0; i < 115; i++) {
      await new Promise((r) => setTimeout(r, 1000))
      const channel = (await call('channels.list')).channels[0]
      if (channel.qr && !codes.has(channel.qr)) (codes.add(channel.qr), log('new code', codes.size, channel.state))
      if (i % 15 === 5) {
        const settings = await call('settings.app.get')
        await call('settings.app.set', [{ ...settings, newModelNotices: !settings.newModelNotices, inAppChat: !settings.inAppChat }])
        log('settings toggled')
      }
      if (i === 30) await call('projects.create', [{ name: 'wa-long' }]).then(() => log('project created'), (e) => log('project', e.message))
    }
    log('events', JSON.stringify(events), 'state changes', states.length)
    await call('channels.remove', [added.id])
    expect(states).toEqual([])
    expect(codes.size).toBeGreaterThan(2)
    expect(events['channels:changed']).toBeGreaterThan(2)
  } finally {
    closeHostSockets()
    host.kill()
    await new Promise((r) => setTimeout(r, 1500))
    rmSync(profile, { recursive: true, force: true })
  }
}, 200_000)
