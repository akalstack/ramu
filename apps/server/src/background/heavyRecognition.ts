import { commandForms, heavyCommand, projectCommand, type HeavyKind } from '@ramu/shared/heavyCommands'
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

/**
 * What a host remembers of a command it measured. A `heavy` one waits its turn; any other is known by name as heavy, and
 * is remembered only for how often it turned out light here.
 */
export interface LearnedCommand {
  at: number
  heavy: boolean
  /** Light runs in a row since it was last heavy. */
  lights: number
}

/** By project, then by the command's form. */
export type LearnedCommands = Record<string, Record<string, LearnedCommand>>

export interface RecognitionHost {
  projectOf(taskId: string): string | null
  /** The thread's scratch folder, where agents write scripts of their own. */
  scratchOf(taskId: string): string | null
  load(): LearnedCommands
  save(learned: LearnedCommands): void
}

/** This many light runs in a row, and a command measured as heavy is no longer. */
export const LIGHT_RUNS_TO_FORGET = 3
/**
 * This many, and a command that is heavy by name no longer waits in this project. It takes more than forgetting does,
 * since a build with nothing to do and one that stops at the first mistake are light as well.
 */
export const LIGHT_RUNS_TO_TRUST = 8
/** What was not measured again for this long is measured afresh. */
const KEPT_MS = 30 * 86_400_000
const KEPT_PER_PROJECT = 200

/**
 * Says which commands are heavy, the same way for every provider and for background commands. What the project's threads
 * were measured to use on this host decides; until a command has run, its name, the project's `ramu.json` and what a
 * called script runs give a first answer. The agent's own description of a call is not read: it is free text, and in
 * practice as often names a quick look at test code as a test run.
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
    const kind = this.expected(asked)
    if (kind) return this.provenLight(asked, kind) ? null : kind
    return this.heavyKeys(asked).length ? 'project' : null
  }

  /** What the command says and calls, without what was measured. */
  private expected({ command, taskId, root, cwd }: AskedCommand): HeavyKind | null {
    const scratch = this.host.scratchOf(taskId)
    const { marked, stack } = projectHeavyCommands(root)
    return heavyCommand(command, {
      project: [...marked, ...stack],
      cwd: cwd ?? root,
      scripts: scriptReader(scratch ? [root, scratch] : [root]),
    })
  }

  private known(taskId: string): Record<string, LearnedCommand> {
    return this.learned[this.host.projectOf(taskId) ?? ''] ?? {}
  }

  private fresh(entry: LearnedCommand | undefined): entry is LearnedCommand {
    return !!entry && this.now() - entry.at < KEPT_MS
  }

  private forms({ command, root, cwd }: AskedCommand): string[] {
    return commandForms(cwd && cwd !== root ? `cd '${cwd}'\n${command}` : command, root)
      .map(({ form }) => form)
      .sort()
  }

  /** What is remembered as heavy and all part of this line. */
  private heavyKeys(asked: AskedCommand): string[] {
    const known = this.known(asked.taskId)
    if (!Object.keys(known).length) return []
    const forms = this.forms(asked)
    return Object.keys(known).filter(
      (key) => known[key]!.heavy && this.fresh(known[key]) && key.split(' && ').every((form) => forms.includes(form)),
    )
  }

  /** Heavy by name, but light each time it ran here. What someone marked as heavy stays so, and so do app launches. */
  private provenLight(asked: AskedCommand, kind: HeavyKind): boolean {
    if (kind === 'app') return false
    const known = this.known(asked.taskId)
    if (!Object.keys(known).length) return false
    const forms = this.forms(asked)
    if (!forms.length) return false
    const light = (form: string) => {
      const entry = known[form]
      return this.fresh(entry) && !entry.heavy && entry.lights >= LIGHT_RUNS_TO_TRUST
    }
    return forms.every(light) && !projectCommand(asked.command, projectHeavyCommands(asked.root).marked)
  }

  /**
   * A command that ran to its end, or is still running, was measured. Heavy counts at once; light only after several
   * runs in a row. A line of several unknown commands is remembered as a whole, since the measurement does not say which
   * of them it was.
   */
  measured(asked: AskedCommand, heavy: boolean): void {
    const project = this.host.projectOf(asked.taskId)
    if (!project) return
    const byName = this.expected(asked)
    const forms = this.forms(asked)
    if (byName === 'app' || !forms.length) return
    const known = (this.learned[project] ??= {})
    const before = JSON.stringify(known)
    if (byName) {
      for (const form of forms) {
        const entry = known[form]
        // Written last, so the oldest is the first to go.
        delete known[form]
        if (!heavy) known[form] = { at: this.now(), heavy: false, lights: (this.fresh(entry) ? entry.lights : 0) + 1 }
      }
    } else if (heavy) {
      const keys = this.heavyKeys(asked)
      for (const key of keys.length ? keys : [forms.join(' && ')]) {
        delete known[key]
        known[key] = { at: this.now(), heavy: true, lights: 0 }
      }
    } else
      for (const key of this.heavyKeys(asked)) if ((known[key]!.lights += 1) >= LIGHT_RUNS_TO_FORGET) delete known[key]
    for (const key of Object.keys(known).slice(0, -KEPT_PER_PROJECT)) delete known[key]
    const after = JSON.stringify(known)
    if (after === '{}') delete this.learned[project]
    if (after !== before) this.host.save(this.learned)
  }
}
