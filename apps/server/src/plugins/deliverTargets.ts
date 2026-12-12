// Deliver targets: where a landed commit is deployed after Deliver lands it. Landing itself (push, pull request, merge
// queue) stays in the forge layer; a target only takes the landed commit to an environment. A plugin declares its
// target in its manifest and Ramu runs it through the plugin's CLI, signed in with the plugin's connector key, so no
// plugin code runs inside Ramu and no secret comes from ramu.json.
import type { PluginDeliverTarget } from '@ramu/shared/plugins'
import type { InstalledDeliverTarget } from './service'
import { runPluginCli } from './cli'

/** One deploy a target started, as its stage keeps it. */
export interface DeployRun {
  /** The target's own id for it (a deployment id), or the deployed address when it names none. */
  runId: string
  url: string | null
  logs: string | null
  output: string
}

/** What every deliver target implements, whatever runs it. */
export interface DeliverTarget {
  id: string
  label: string
  envs: string[]
  /** Deploys the checkout at `ref` to `env`; `onOutput` receives what it prints as it goes. */
  start(
    input: { ref: string; env: string; cwd: string; projectId: string | null; signal?: AbortSignal },
    onOutput: (text: string) => void,
  ): Promise<DeployRun>
  /** Whether the deployed address answers; absent when the target names no health check. */
  health?(url: string, signal?: AbortSignal): Promise<boolean>
  /** Undoes a deploy, returning what the target printed; absent when the target cannot. */
  rollback?(run: DeployRun & { env: string; cwd: string; projectId: string | null }): Promise<string>
}

/** `{ref}`, `{env}` and `{deployment}` in a target's arguments, filled. */
export function fillArgs(args: readonly string[], values: Record<string, string>): string[] {
  return args.map((arg) => arg.replace(/\{(ref|env|deployment)\}/g, (whole, name: string) => values[name] ?? whole))
}

const argsFor = (table: Record<string, string[]> | undefined, env: string) => table?.[env] ?? table?.['*'] ?? null

/** The first group a target's pattern finds in its output, or null. */
export function firstMatch(pattern: string | undefined, output: string): string | null {
  if (!pattern) return null
  try {
    const found = [...output.matchAll(new RegExp(pattern, 'g'))].at(-1)
    return found?.[1] ?? found?.[0] ?? null
  } catch {
    return null
  }
}

/** A target from a plugin manifest, run through the plugin's CLI with its connector's values. */
export function cliDeliverTarget(
  installed: InstalledDeliverTarget,
  environment: (connector: string, projectId: string | null) => Promise<Record<string, string> | null>,
  options: { run?: typeof runPluginCli; fetch?: typeof fetch } = {},
): DeliverTarget {
  const spec: PluginDeliverTarget = installed.target
  const run = options.run ?? runPluginCli
  const cliTarget = { plugin: installed.plugin, cli: installed.cli, connector: installed.cli.connector ?? null }
  const values = async (projectId: string | null) => {
    if (!cliTarget.connector) return null
    const found = await environment(cliTarget.connector, projectId)
    if (!found)
      throw new Error(
        `${spec.label} has no key saved for this project. Add it on the ${cliTarget.connector} connector in Customize → Connectors.`,
      )
    return found
  }
  return {
    id: spec.id,
    label: spec.label,
    envs: spec.envs,
    async start({ ref, env, cwd, projectId, signal }, onOutput) {
      const args = argsFor(spec.start, env)
      if (!args) throw new Error(`${spec.label} does not deploy to ${env}.`)
      const ran = await run(cliTarget, fillArgs(args, { ref, env }), cwd, await values(projectId), {
        ...(signal ? { signal } : {}),
        onOutput,
      })
      if (ran.timedOut) throw Object.assign(new Error(`${spec.label} did not finish in time.`), { output: ran.output })
      if (ran.exitCode !== 0)
        throw Object.assign(new Error(`${spec.label} exited with ${ran.exitCode}.`), { output: ran.output })
      const url = firstMatch(spec.url, ran.output)
      return {
        runId: firstMatch(spec.deployment, ran.output) ?? url ?? ref,
        url,
        logs: firstMatch(spec.logs, ran.output),
        output: ran.output,
      }
    },
    ...(spec.health
      ? {
          async health(url: string, signal?: AbortSignal) {
            const address = new URL(spec.health!.path, url)
            const response = await (options.fetch ?? fetch)(address, {
              redirect: 'manual',
              signal: signal ?? AbortSignal.timeout(20_000),
            })
            return response.status >= 200 && response.status < 400
          },
        }
      : {}),
    ...(spec.rollback
      ? {
          async rollback(deploy) {
            const args = argsFor(spec.rollback, deploy.env)
            if (!args) throw new Error(`${spec.label} cannot roll back ${deploy.env}.`)
            const ran = await run(
              cliTarget,
              fillArgs(args, { env: deploy.env, deployment: deploy.runId }),
              deploy.cwd,
              await values(deploy.projectId),
            )
            if (ran.exitCode !== 0)
              throw Object.assign(new Error(`Rolling back ${spec.label} exited with ${ran.exitCode}.`), {
                output: ran.output,
              })
            return ran.output
          },
        }
      : {}),
  }
}
