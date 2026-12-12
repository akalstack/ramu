// Deploy stages after Deliver lands: `deliver.after` in ramu.json lists them in order, each a plugin's deliver target
// and an environment. A preview goes by itself; production waits for the person's click on the Delivering card unless
// the project set `approve: false`. Each stage's progress is noted on the card of every thread that landed in the
// commit, with the deployed address and the provider's log, and ends live (with Roll back) or failed (with Retry and
// Fix with agent, like the other Deliver steps).
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  stageNeedsApproval,
  type DeliveryNote,
  type DeployControl,
  type DeployPipelineView,
  type DeployStageConfig,
  type DeployState,
} from '@ramu/shared/ship'
import type { DeliverTarget, DeployRun } from '../plugins/deliverTargets'
import { git } from '../workspace/git'

export const DEPLOYS_STATE = 'delivery-deploys'
/** Threads landing in the same commit within this long share one pipeline. */
const JOIN_WINDOW = 60_000
const KEPT = 30
const HEALTH_TRIES = 6
const HEALTH_WAIT = 10_000
const NOTE_EVERY = 4_000
const OUTPUT_KEPT = 4_000

export interface DeployThread {
  taskId: string
  sessionId: string
  deliveryId?: string
  title: string
}

interface Stage extends DeployStageConfig {
  state: DeployState
  label?: string
  run?: DeployRun
  error?: string
  at: number
}

interface Pipeline {
  id: string
  repoId: string
  repo: string
  root: string
  projectId: string
  commit: string
  threads: DeployThread[]
  stages: Stage[]
  createdAt: number
}

export interface DeployHost {
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Notes a step on a thread's Delivering card. */
  note(thread: DeployThread, note: DeliveryNote): void
  changed(): void
  target(id: string): DeliverTarget | null
  /** Runs a build command the way the project's checks run. */
  build(cwd: string, command: string, signal?: AbortSignal): Promise<{ ok: boolean; output: string }>
  /** Tells the person a stage went live or failed. */
  notify(thread: DeployThread, title: string, body: string, url?: string): void
  /** Hands a failed stage to the thread's agent, as Fix with agent does for checks. */
  handBack(thread: DeployThread, text: string): void
  sleep?(ms: number): Promise<void>
  run?: typeof git
}

const tail = (text: string) => (text.length > OUTPUT_KEPT ? `…${text.slice(-OUTPUT_KEPT)}` : text)

export class DeployStages {
  private readonly running = new Map<string, AbortController>()

  constructor(private readonly host: DeployHost) {}

  private pipelines(): Pipeline[] {
    return this.host.getState<Pipeline[]>(DEPLOYS_STATE, [])
  }

  private save(pipeline: Pipeline) {
    const others = this.pipelines().filter((entry) => entry.id !== pipeline.id)
    this.host.setState(DEPLOYS_STATE, [...others, pipeline].slice(-KEPT))
    this.host.changed()
  }

  private noteStage(pipeline: Pipeline, index: number, extra: Partial<Extract<DeliveryNote, { step: 'deploy' }>> = {}) {
    const stage = pipeline.stages[index]!
    const note: DeliveryNote = {
      step: 'deploy',
      stage: index,
      target: stage.target,
      ...(stage.label ? { label: stage.label } : {}),
      env: stage.env,
      state: stage.state,
      ...(stage.run?.url ? { url: stage.run.url } : {}),
      ...(stage.run?.logs ? { logs: stage.run.logs } : {}),
      ...(stage.error ? { error: stage.error } : {}),
      ...extra,
    }
    for (const thread of pipeline.threads) this.host.note(thread, note)
  }

  /**
   * A thread landed: its repository's `deliver.after` stages run for the landed commit. Threads landing together in one
   * commit share the stages, and each of their cards follows them.
   */
  landed(input: {
    repoId: string
    repo: string
    root: string
    projectId: string
    commit: string
    stages: readonly DeployStageConfig[]
    thread: DeployThread
  }) {
    if (!input.stages.length) return
    const joining = this.pipelines().find(
      (entry) =>
        entry.repoId === input.repoId && entry.commit === input.commit && Date.now() - entry.createdAt < JOIN_WINDOW,
    )
    if (joining) {
      if (joining.threads.some((thread) => thread.taskId === input.thread.taskId)) return
      joining.threads.push(input.thread)
      this.save(joining)
      joining.stages.forEach((_stage, index) => this.noteStage({ ...joining, threads: [input.thread] }, index))
      return
    }
    const pipeline: Pipeline = {
      id: randomUUID(),
      repoId: input.repoId,
      repo: input.repo,
      root: input.root,
      projectId: input.projectId,
      commit: input.commit,
      threads: [input.thread],
      stages: input.stages.map((stage) => ({
        ...stage,
        state: 'waiting',
        at: Date.now(),
        ...(this.host.target(stage.target)?.label ? { label: this.host.target(stage.target)!.label } : {}),
      })),
      createdAt: Date.now(),
    }
    this.save(pipeline)
    // Every stage shows from the start, so the card says the whole plan before the first one runs.
    pipeline.stages.forEach((_stage, index) => this.noteStage(pipeline, index))
    void this.advance(pipeline.id)
  }

  /** Starts the next stage that can go: one that needs no approval runs, one that does asks the person. */
  private async advance(id: string): Promise<void> {
    const pipeline = this.pipelines().find((entry) => entry.id === id)
    if (!pipeline) return
    const index = pipeline.stages.findIndex((stage) => !['live', 'skipped', 'rolled-back'].includes(stage.state))
    if (index < 0) return
    const stage = pipeline.stages[index]!
    if (stage.state !== 'waiting') return
    if (stageNeedsApproval(stage)) {
      stage.state = 'approval'
      stage.at = Date.now()
      this.save(pipeline)
      this.noteStage(pipeline, index)
      for (const thread of pipeline.threads)
        this.host.notify(thread, 'Ready to deploy', `${pipeline.repo} is ready to deploy to ${stage.env}.`)
      return
    }
    await this.deploy(pipeline, index)
  }

  /** Where a stage runs: the repository itself when its checkout is at the landed commit, else a new worktree there. */
  private async checkout(pipeline: Pipeline): Promise<{ dir: string; done: () => Promise<void> }> {
    const run = this.host.run ?? git
    const head = await run(pipeline.root, ['rev-parse', 'HEAD']).catch(() => '')
    if (head.trim() === pipeline.commit) return { dir: pipeline.root, done: async () => {} }
    const parent = await mkdtemp(join(tmpdir(), 'ramu-deploy-'))
    const dir = join(parent, 'checkout')
    await run(pipeline.root, ['worktree', 'add', '--quiet', '--detach', dir, pipeline.commit])
    return {
      dir,
      done: async () => {
        await run(pipeline.root, ['worktree', 'remove', '--force', dir]).catch(() => {})
        await rm(parent, { recursive: true, force: true })
      },
    }
  }

  private async deploy(pipeline: Pipeline, index: number): Promise<void> {
    const stage = pipeline.stages[index]!
    const target = this.host.target(stage.target)
    const fail = (error: string, output?: string) => {
      stage.state = 'failed'
      stage.error = error
      this.save(pipeline)
      this.noteStage(pipeline, index, output ? { output: tail(output) } : {})
      for (const thread of pipeline.threads)
        this.host.notify(thread, 'Deploy failed', `Deploying ${pipeline.repo} to ${stage.env} failed: ${error}`)
    }
    if (!target)
      return fail(`No installed plugin has the ${stage.target} deliver target. Install it in Customize → Browse.`)
    if (!target.envs.includes(stage.env)) return fail(`${target.label} does not deploy to ${stage.env}.`)
    const control = new AbortController()
    this.running.set(`${pipeline.id}:${index}`, control)
    stage.state = 'deploying'
    stage.at = Date.now()
    delete stage.error
    delete stage.run
    stage.label = target.label
    this.save(pipeline)
    this.noteStage(pipeline, index)
    let checkout: { dir: string; done: () => Promise<void> } | null = null
    let output = ''
    let noted = Date.now()
    const progress = (text: string) => {
      output = tail(output + text)
      if (Date.now() - noted < NOTE_EVERY) return
      noted = Date.now()
      this.noteStage(pipeline, index, { output })
    }
    try {
      checkout = await this.checkout(pipeline)
      const cwd = stage.dir ? resolve(checkout.dir, stage.dir) : checkout.dir
      if (!cwd.startsWith(checkout.dir) || !existsSync(cwd))
        return fail(`${stage.dir} is not a folder in the repository.`)
      if (stage.build) {
        const built = await this.host.build(cwd, stage.build, control.signal)
        output = tail(built.output)
        if (!built.ok) return fail(`${stage.build} failed.`, built.output)
      }
      const run = await target.start(
        { ref: pipeline.commit, env: stage.env, cwd, projectId: pipeline.projectId, signal: control.signal },
        progress,
      )
      stage.run = { ...run, output: tail(run.output) }
      if (run.url && target.health) {
        stage.state = 'checking'
        this.save(pipeline)
        this.noteStage(pipeline, index, { output: stage.run.output })
        let healthy = false
        for (let attempt = 0; attempt < HEALTH_TRIES && !healthy; attempt++) {
          if (attempt) await (this.host.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(HEALTH_WAIT)
          healthy = await target.health(run.url, control.signal).catch(() => false)
        }
        if (!healthy) return fail(`${run.url} did not answer after the deploy.`, run.output)
      }
      stage.state = 'live'
      stage.at = Date.now()
      this.save(pipeline)
      this.noteStage(pipeline, index, { output: stage.run.output })
      for (const thread of pipeline.threads)
        this.host.notify(
          thread,
          'Live',
          `${pipeline.repo} is live on ${stage.env}${run.url ? ` at ${run.url}` : ''}.`,
          run.url ?? undefined,
        )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const printed = (error as { output?: string }).output
      return fail(message, printed ?? output)
    } finally {
      this.running.delete(`${pipeline.id}:${index}`)
      await checkout?.done().catch(() => {})
    }
    await this.advance(pipeline.id)
  }

  private async rollback(pipeline: Pipeline, index: number): Promise<void> {
    const stage = pipeline.stages[index]!
    const target = this.host.target(stage.target)
    if (!target?.rollback) throw new Error(`${stage.label ?? stage.target} cannot roll back here.`)
    if (!stage.run) throw new Error('Ramu has no record of what this stage deployed.')
    stage.state = 'rolling-back'
    this.save(pipeline)
    this.noteStage(pipeline, index)
    let checkout: { dir: string; done: () => Promise<void> } | null = null
    try {
      checkout = await this.checkout(pipeline)
      const cwd = stage.dir ? resolve(checkout.dir, stage.dir) : checkout.dir
      const output = await target.rollback({ ...stage.run, env: stage.env, cwd, projectId: pipeline.projectId })
      stage.state = 'rolled-back'
      this.save(pipeline)
      this.noteStage(pipeline, index, { output: tail(output) })
    } catch (error) {
      stage.state = 'live'
      stage.error = `Rolling back failed: ${error instanceof Error ? error.message : String(error)}`
      this.save(pipeline)
      this.noteStage(pipeline, index, { output: tail((error as { output?: string }).output ?? '') })
      throw error
    } finally {
      await checkout?.done().catch(() => {})
    }
  }

  /** The pipeline a thread's card controls: the newest one it landed in. */
  private pipelineOf(taskId: string): Pipeline | null {
    return (
      this.pipelines()
        .filter((entry) => entry.threads.some((thread) => thread.taskId === taskId))
        .at(-1) ?? null
    )
  }

  /** The person's controls on a stage, from the Delivering card. Each checks the stage's state now. */
  async control(taskId: string, index: number, control: DeployControl): Promise<void> {
    const pipeline = this.pipelineOf(taskId)
    const stage = pipeline?.stages[index]
    if (!pipeline || !stage) throw new Error('This delivery has no such deploy stage.')
    switch (control) {
      case 'approve':
        if (stage.state !== 'approval') throw new Error('This stage is not waiting for your approval.')
        return void this.deploy(pipeline, index)
      case 'retry':
        if (stage.state !== 'failed' && stage.state !== 'rolled-back') throw new Error('This stage did not fail.')
        return void this.deploy(pipeline, index)
      case 'rollback':
        if (stage.state !== 'live') throw new Error('Only a live stage can be rolled back.')
        return this.rollback(pipeline, index)
      case 'skip':
        if (stage.state !== 'approval' && stage.state !== 'failed') throw new Error('This stage cannot be skipped now.')
        stage.state = 'skipped'
        this.save(pipeline)
        this.noteStage(pipeline, index)
        return this.advance(pipeline.id)
      case 'fix': {
        if (stage.state !== 'failed') throw new Error('This stage did not fail.')
        const thread = pipeline.threads.find((entry) => entry.taskId === taskId)!
        this.host.handBack(
          thread,
          `Ramu landed this thread as ${pipeline.commit.slice(0, 7)}, then deploying it to ${stage.env} with ${
            stage.label ?? stage.target
          } failed: ${stage.error ?? 'no reason given'}.\nThe end of its output:\n${stage.run?.output ?? ''}\nFix the cause on this thread's branch and deliver again; the deploy stages run again once it lands. If the failure is not in the code (a missing key, the provider down), tell the person in one line.`,
        )
        return
      }
    }
  }

  /** Stages that were deploying when the host stopped did not finish; they fail so Retry is offered. */
  start() {
    for (const pipeline of this.pipelines()) {
      const index = pipeline.stages.findIndex((stage) =>
        ['deploying', 'checking', 'rolling-back'].includes(stage.state),
      )
      if (index < 0) continue
      const stage = pipeline.stages[index]!
      stage.state = stage.state === 'rolling-back' ? 'live' : 'failed'
      stage.error = 'Ramu restarted before this finished. Try it again.'
      this.save(pipeline)
      this.noteStage(pipeline, index)
    }
  }

  /** Pipelines with a stage under way or waiting on the person, and those that finished within the hour. */
  views(): DeployPipelineView[] {
    const recent = Date.now() - 60 * 60_000
    return this.pipelines()
      .filter(
        (pipeline) =>
          pipeline.createdAt > recent ||
          pipeline.stages.some((stage) => ['approval', 'deploying', 'checking', 'waiting'].includes(stage.state)),
      )
      .map((pipeline) => ({
        id: pipeline.id,
        projectId: pipeline.projectId,
        repo: pipeline.repo,
        commit: pipeline.commit,
        threads: pipeline.threads.map((thread) => ({ taskId: thread.taskId, title: thread.title })),
        stages: pipeline.stages.map((stage) => ({
          target: stage.target,
          label: stage.label ?? stage.target,
          env: stage.env,
          state: stage.state,
          ...(stage.run?.url ? { url: stage.run.url } : {}),
          ...(stage.run?.logs ? { logs: stage.run.logs } : {}),
          at: stage.at,
        })),
      }))
  }

  /** Stops what is deploying, when the host shuts down. */
  stop() {
    for (const control of this.running.values()) control.abort()
  }
}
