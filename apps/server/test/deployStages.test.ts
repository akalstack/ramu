import { describe, expect, it, vi } from 'vitest'
import type { DeliveryNote } from '@ramu/shared/ship'
import { DeployStages, type DeployHost, type DeployThread } from '../src/background/deployStages'
import { cliDeliverTarget, firstMatch, fillArgs, type DeliverTarget } from '../src/plugins/deliverTargets'

const COMMIT = 'a'.repeat(40)

function setup(target: Partial<DeliverTarget> = {}) {
  const state = new Map<string, unknown>()
  const notes: { thread: string; note: Extract<DeliveryNote, { step: 'deploy' }> }[] = []
  const notices: { title: string; url?: string }[] = []
  const handed: string[] = []
  const start = vi.fn<DeliverTarget['start']>(async ({ env }) => ({
    runId: `dpl_${env}`,
    url: `https://${env}.example.app`,
    logs: `https://vercel.com/logs/${env}`,
    output: `Deployed ${env}`,
  }))
  const rollback = vi.fn<NonNullable<DeliverTarget['rollback']>>(async () => 'Rolled back')
  const vercel: DeliverTarget = {
    id: 'vercel',
    label: 'Vercel',
    envs: ['preview', 'production'],
    start,
    rollback,
    ...target,
  }
  const host: DeployHost = {
    getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    note: (thread, note) =>
      notes.push({ thread: thread.taskId, note: note as Extract<DeliveryNote, { step: 'deploy' }> }),
    changed: () => {},
    target: (id) => (id === 'vercel' ? vercel : null),
    build: async () => ({ ok: true, output: 'built' }),
    notify: (_thread, title, _body, url) => void notices.push({ title, ...(url ? { url } : {}) }),
    handBack: (_thread, text) => void handed.push(text),
    sleep: async () => {},
    // The repository's checkout is at the landed commit, so stages run in it.
    run: (async () => COMMIT) as never,
  }
  const stages = new DeployStages(host)
  const thread: DeployThread = { taskId: 't1', sessionId: 's1', deliveryId: 'd1', title: 'Fix the header' }
  const land = (after: { target: string; env: string; approve?: boolean }[], who = thread) =>
    stages.landed({
      repoId: 'r1',
      repo: 'site',
      root: process.cwd(),
      projectId: 'p1',
      commit: COMMIT,
      stages: after,
      thread: who,
    })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
  const latest = (stage: number) => notes.filter((entry) => entry.note.stage === stage).at(-1)?.note
  return { stages, land, settle, latest, notes, notices, handed, start, rollback, state }
}

const PREVIEW_THEN_PRODUCTION = [
  { target: 'vercel', env: 'preview' },
  { target: 'vercel', env: 'production' },
]

describe('deploy stages after landing', () => {
  it('deploys a preview by itself and waits for approval before production', async () => {
    const t = setup()
    t.land(PREVIEW_THEN_PRODUCTION)
    await t.settle()
    expect(t.latest(0)).toMatchObject({ state: 'live', url: 'https://preview.example.app', label: 'Vercel' })
    expect(t.latest(1)).toMatchObject({ state: 'approval', env: 'production' })
    expect(t.start).toHaveBeenCalledTimes(1)
    expect(t.notices.map((notice) => notice.title)).toEqual(['Live', 'Ready to deploy'])

    await t.stages.control('t1', 1, 'approve')
    await t.settle()
    expect(t.latest(1)).toMatchObject({ state: 'live', url: 'https://production.example.app' })
    expect(t.start).toHaveBeenLastCalledWith(
      expect.objectContaining({ ref: COMMIT, env: 'production' }),
      expect.any(Function),
    )
  })

  it('deploys production without asking when the project set approve: false, and asks for a preview set approve: true', async () => {
    const t = setup()
    t.land([
      { target: 'vercel', env: 'production', approve: false },
      { target: 'vercel', env: 'preview', approve: true },
    ])
    await t.settle()
    expect(t.latest(0)?.state).toBe('live')
    expect(t.latest(1)?.state).toBe('approval')
  })

  it('never approves production by retrying, and refuses controls that do not fit the stage', async () => {
    const t = setup()
    t.land(PREVIEW_THEN_PRODUCTION)
    await t.settle()
    await expect(t.stages.control('t1', 1, 'retry')).rejects.toThrow(/did not fail/)
    await expect(t.stages.control('t1', 0, 'approve')).rejects.toThrow(/not waiting/)
    await expect(t.stages.control('t1', 1, 'rollback')).rejects.toThrow(/live/)
    expect(t.start).toHaveBeenCalledTimes(1)
  })

  it('fails with the output, retries, and hands the failure to the agent', async () => {
    let fail = true
    const t = setup({
      start: async () => {
        if (fail) throw Object.assign(new Error('Vercel exited with 1.'), { output: 'Error: build failed' })
        return { runId: 'dpl_2', url: 'https://preview.example.app', logs: null, output: 'ok' }
      },
    })
    t.land([{ target: 'vercel', env: 'preview' }])
    await t.settle()
    expect(t.latest(0)).toMatchObject({
      state: 'failed',
      error: 'Vercel exited with 1.',
      output: 'Error: build failed',
    })
    expect(t.notices.at(-1)?.title).toBe('Deploy failed')
    await t.stages.control('t1', 0, 'fix')
    expect(t.handed[0]).toMatch(/deploying it to preview with Vercel failed: Vercel exited with 1/)
    fail = false
    await t.stages.control('t1', 0, 'retry')
    await t.settle()
    expect(t.latest(0)).toMatchObject({ state: 'live', url: 'https://preview.example.app' })
  })

  it('rolls back a live stage with what it deployed', async () => {
    const t = setup()
    t.land([{ target: 'vercel', env: 'preview' }])
    await t.settle()
    await t.stages.control('t1', 0, 'rollback')
    expect(t.rollback).toHaveBeenCalledWith(expect.objectContaining({ runId: 'dpl_preview', env: 'preview' }))
    expect(t.latest(0)?.state).toBe('rolled-back')
  })

  it('checks the deployed address before calling it live', async () => {
    const health = vi.fn<NonNullable<DeliverTarget['health']>>().mockResolvedValueOnce(false).mockResolvedValue(true)
    const t = setup({ health })
    t.land([{ target: 'vercel', env: 'preview' }])
    await t.settle()
    expect(health).toHaveBeenCalledTimes(2)
    expect(t.notes.map((entry) => entry.note.state)).toEqual(['waiting', 'deploying', 'checking', 'live'])
  })

  it('skips a stage waiting for approval and goes on to the next', async () => {
    const t = setup()
    t.land([
      { target: 'vercel', env: 'production' },
      { target: 'vercel', env: 'preview' },
    ])
    await t.settle()
    await t.stages.control('t1', 0, 'skip')
    await t.settle()
    expect(t.latest(0)?.state).toBe('skipped')
    expect(t.latest(1)?.state).toBe('live')
  })

  it('shares one pipeline between threads landing in the same commit', async () => {
    const t = setup()
    t.land([{ target: 'vercel', env: 'production' }])
    t.land([{ target: 'vercel', env: 'production' }], {
      taskId: 't2',
      sessionId: 's2',
      deliveryId: 'd2',
      title: 'Other',
    })
    await t.settle()
    expect(t.stages.views()).toHaveLength(1)
    expect(t.stages.views()[0]!.threads.map((thread) => thread.taskId)).toEqual(['t1', 't2'])
    expect(t.notes.filter((entry) => entry.thread === 't2').at(-1)?.note.state).toBe('approval')
  })

  it('fails a stage whose target is not installed, naming where to get it', async () => {
    const t = setup()
    t.land([{ target: 'cloudflare', env: 'production', approve: false }])
    await t.settle()
    expect(t.latest(0)).toMatchObject({ state: 'failed' })
    expect(t.latest(0)?.error).toMatch(/Customize → Browse/)
  })

  it('fails a stage that was deploying when the host stopped, so Retry is offered', async () => {
    const t = setup({ start: () => new Promise(() => {}) })
    t.land([{ target: 'vercel', env: 'preview' }])
    await t.settle()
    expect(t.latest(0)?.state).toBe('deploying')
    const again = new DeployStages({
      getState: (key, fallback) => (t.state.has(key) ? (structuredClone(t.state.get(key)) as never) : fallback),
      setState: (key, value) => void t.state.set(key, value),
      note: (thread, note) => t.notes.push({ thread: thread.taskId, note: note as never }),
      changed: () => {},
      target: () => null,
      build: async () => ({ ok: true, output: '' }),
      notify: () => {},
      handBack: () => {},
    })
    again.start()
    expect(t.latest(0)).toMatchObject({ state: 'failed', error: expect.stringMatching(/restarted/) })
  })
})

describe('CLI deliver targets', () => {
  it('fills placeholders and reads the address and deployment from the output', () => {
    expect(fillArgs(['deploy', '--meta', 'sha={ref}', '--target={env}'], { ref: 'abc', env: 'preview' })).toEqual([
      'deploy',
      '--meta',
      'sha=abc',
      '--target=preview',
    ])
    expect(
      firstMatch(
        '(https://\\S+\\.vercel\\.app)',
        'Inspect: x\nPreview: https://a-1.vercel.app\nProduction: https://a.vercel.app',
      ),
    ).toBe('https://a.vercel.app')
  })

  it('runs the plugin CLI with the connector key and refuses without one', async () => {
    const run = vi.fn(async () => ({
      exitCode: 0,
      timedOut: false,
      output: 'Deployment ID: dpl_9\nhttps://site.pages.dev',
    }))
    const environment = vi.fn(async () => ({ CLOUDFLARE_API_TOKEN: 'secret' }))
    const target = cliDeliverTarget(
      {
        plugin: 'cloudflare',
        folder: '/tmp/cloudflare',
        cli: { binaries: ['wrangler'], npx: 'wrangler', connector: 'cloudflare', reads: [] },
        target: {
          id: 'cloudflare',
          label: 'Cloudflare',
          envs: ['production'],
          start: { '*': ['deploy', '--tag', '{ref}'] },
          url: '(https://\\S+)',
          deployment: 'Deployment ID: (\\S+)',
          rollback: { '*': ['rollback', '{deployment}', '-y'] },
        },
      },
      environment,
      { run },
    )
    const deployed = await target.start({ ref: COMMIT, env: 'production', cwd: '/repo', projectId: 'p1' }, () => {})
    expect(deployed).toMatchObject({ runId: 'dpl_9', url: 'https://site.pages.dev' })
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ connector: 'cloudflare' }),
      ['deploy', '--tag', COMMIT],
      '/repo',
      { CLOUDFLARE_API_TOKEN: 'secret' },
      expect.anything(),
    )
    await target.rollback!({ ...deployed, env: 'production', cwd: '/repo', projectId: 'p1' })
    expect(run).toHaveBeenLastCalledWith(expect.anything(), ['rollback', 'dpl_9', '-y'], '/repo', expect.anything())
    environment.mockResolvedValueOnce(null as never)
    await expect(
      target.start({ ref: COMMIT, env: 'production', cwd: '/repo', projectId: 'p1' }, () => {}),
    ).rejects.toThrow(/no key saved/)
  })
})
