import { commandForms, heavyCommand, type HeavyKind } from '@ramu/shared/heavyCommands'
import { projectHeavyCommands } from '../workspace/projectConfig'
import { scriptReader } from './calledScripts'

/** A command as an agent runs it: in which thread, from which checkout, and in which folder when that is known. */
export interface AskedCommand {
  command: string
  taskId: string
  /** The checkout the session works in. */
  root: string
  cwd?: string
}

/** What a host remembers of a command it measured: when it was last heavy, and how many light runs came since. */
export interface LearnedCommand {
  at: number
  lights: number
}

export type LearnedCommands = Record<string, Record<string, LearnedCommand>>

export interface RecognitionHost {
  projectOf(taskId: string): string | null
  /** The thread's scratch folder, where agents write scripts of their own. */
  scratchOf(taskId: string): string | null
  load(): LearnedCommands
  save(learned: LearnedCommands): void
}

/** This many light runs in a row, and a command measured as heavy once is no longer. */
export const LIGHT_RUNS_TO_FORGET = 3
/** A command not seen heavy for this long is measured afresh. */
const KEPT_MS = 30 * 86_400_000
const KEPT_PER_PROJECT = 100

/**
 * Says which commands are heavy, the same way for every provider and for background commands: by name, by the project's
 * `ramu.json`, by what a called script runs, and by what was measured when the project's threads ran it before. The
 * agent's own description of a call is not read: it is free text, and in practice as often names a quick look at test
 * code as a test run.
 */
export class HeavyRecognition {
  private readonly learned: LearnedCommands

  constructor(
    private readonly host: RecognitionHost,
    private readonly now: () => number = Date.now,
  ) {
    this.learned = host.load()
  }

  kindOf(asked: AskedCommand): HeavyKind | null {
    return this.named(asked) ?? (this.remembered(asked).length ? 'project' : null)
  }

  /** Heavy by what the command says and calls, without what was measured. */
  private named({ command, taskId, root, cwd }: AskedCommand): HeavyKind | null {
    const scratch = this.host.scratchOf(taskId)
    return heavyCommand(command, {
      project: projectHeavyCommands(root),
      cwd: cwd ?? root,
      scripts: scriptReader(scratch ? [root, scratch] : [root]),
    })
  }

  private remembered({ command, taskId }: AskedCommand): string[] {
    const known = this.learned[this.host.projectOf(taskId) ?? '']
    if (!known) return []
    const forms = commandForms(command)
    return Object.keys(known).filter(
      (key) => this.now() - known[key]!.at < KEPT_MS && key.split(' && ').every((form) => forms.includes(form)),
    )
  }

  /**
   * A command that ran to its end, or is still running, was measured. Heavy is remembered at once; light only counts
   * against what was remembered. A line of several unknown commands is remembered as a whole, since the measurement
   * does not say which of them it was.
   */
  measured(asked: AskedCommand, heavy: boolean): void {
    const project = this.host.projectOf(asked.taskId)
    if (!project || (!heavy && !this.learned[project])) return
    if (heavy) {
      if (this.named(asked)) return
      const keys = this.remembered(asked)
      const forms = commandForms(asked.command)
      if (!keys.length && forms.length) keys.push(forms.sort().join(' && '))
      if (!keys.length) return
      const known = (this.learned[project] ??= {})
      for (const key of keys) {
        // Written last, so the oldest is the first to go.
        delete known[key]
        known[key] = { at: this.now(), lights: 0 }
      }
      for (const key of Object.keys(known).slice(0, -KEPT_PER_PROJECT)) delete known[key]
    } else {
      const keys = this.remembered(asked)
      if (!keys.length) return
      const known = this.learned[project]!
      for (const key of keys) if ((known[key]!.lights += 1) >= LIGHT_RUNS_TO_FORGET) delete known[key]
      if (!Object.keys(known).length) delete this.learned[project]
    }
    this.host.save(this.learned)
  }
}
