import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { RPC_RESULTS } from '@ramu/shared/rpcResults.generated'
import { isHostInvokeAllowed, isSettingsActionAllowed } from '../src/main/hostInvoke'

/**
 * Methods that another host is never asked for. A new method is either allowed by `isHostInvokeAllowed` (or Settings'
 * `isSettingsActionAllowed`) or belongs here: leaving it out fails on screen as "That action is not available on
 * another host".
 */
const THIS_WINDOW_DOMAINS = new Set([
  'app',
  'artifactApps',
  'browser',
  'clipboard',
  'computers',
  'live',
  'terminalCommand',
])
const THIS_WINDOW_METHODS = new Set([
  // Native dialogs and menus of this machine.
  'attachments.pick',
  'attachments.reveal',
  'attachments.saveFrom',
  'attachments.saveImage',
  'files.reveal',
  'repos.pick',
  'term.menu',
  // Asked of this window's own host only.
  'diagnostics.nativeEvent',
  'firstRun.finish',
  'firstRun.get',
  'firstRun.mark',
  'preferences.layers.get',
  'preferences.layers.set',
  'telemetry.count',
  'telemetry.device',
  'theme.candidates',
  'theme.generate',
  'theme.startThread',
])
/**
 * Changing which plugins and connectors a host runs. `invokeOn` refuses these, though the Plugins & connectors screen
 * and a tool suggestion card still send them to the host they show; Settings reaches connectors its own way.
 */
const ADMINISTRATION = new Set([
  'mcpConnectors.check',
  'mcpConnectors.import',
  'mcpConnectors.remove',
  'mcpConnectors.removeCredential',
  'mcpConnectors.save',
  'mcpConnectors.setCredential',
  'mcpConnectors.setScope',
  'mcpConnectors.share',
  'mcpConnectors.signIn',
  'mcpConnectors.turnOn',
  'plugins.cancel',
  'plugins.confirm',
  'plugins.dev',
  'plugins.languages',
  'plugins.list',
  'plugins.review',
  'plugins.reviewUpdate',
  'plugins.setAutoUpdate',
  'plugins.setEnabled',
  'plugins.setProjectEnabled',
  'plugins.themes',
  'plugins.turnOn',
  'plugins.uninstall',
])
const methods = Object.keys(RPC_RESULTS.methods)
const staysHere = (method: string) =>
  THIS_WINDOW_DOMAINS.has(method.split('.')[0]!) || THIS_WINDOW_METHODS.has(method) || ADMINISTRATION.has(method)

/** Calls through a host's invoker that the screen only makes when that host is this one. */
const OWN_HOST_ONLY = new Set([
  // "Reveal in Finder" is offered for this computer's folders only.
  'sidebar/explorer/HostFolderTree.tsx files.reveal',
  'workspace/useOpenFileLink.ts files.reveal',
  // Linking a host is offered on this window's own threads only.
  'views/agent/components/PermissionRequestCard.tsx computers.list',
  'views/agent/components/PermissionRequestCard.tsx network.agentHosts',
  // Called with this window's own host id.
  'settings/access/InviteBackDialog.tsx network.pair',
  'settings/access/InviteBackDialog.tsx network.status',
])

const web = join(__dirname, '../../web/src')
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(dir, entry.name)] : [],
  )

/** Which argument names the method, for the functions that take a host. */
const HOST_ARGUMENT: Record<string, number> = { invokeOn: 1, invokeUncachedOn: 1, invokeOnce: 2 }

/**
 * Every method written at a call that can reach another host: `invokeOn` and its kin, `host.invoke`, and the `invoke`
 * taken from `useHost()`. A method passed through a variable is left to the list above.
 */
function hostRoutedCalls(path: string): string[] {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const fromUseHost = (node: ts.Node): string[] => {
    if (!ts.isVariableStatement(node)) return []
    return node.declarationList.declarations.flatMap(({ name, initializer }) =>
      initializer?.getText() === 'useHost()' && ts.isObjectBindingPattern(name)
        ? name.elements
            .filter((element) => (element.propertyName ?? element.name).getText() === 'invoke')
            .map((element) => element.name.getText())
        : [],
    )
  }
  const visit = (node: ts.Node, bound: ReadonlySet<string>) => {
    const inside = ts.isBlock(node) ? new Set([...bound, ...node.statements.flatMap(fromUseHost)]) : bound
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText()
      const name = callee.split('.').at(-1)!
      const at = HOST_ARGUMENT[name] ?? (inside.has(callee) || /\bhost\.invoke$/.test(callee) ? 0 : undefined)
      const method = at === undefined ? undefined : node.arguments[at]
      if (method && ts.isStringLiteralLike(method)) found.push(method.text)
    }
    ts.forEachChild(node, (child) => visit(child, inside))
  }
  visit(file, new Set())
  return found
}

describe('calls that name a host', () => {
  it('lets every method reach another host unless it is listed as staying with this window', () => {
    expect(
      methods.filter(
        (method) => !isHostInvokeAllowed(method) && !isSettingsActionAllowed(method) && !staysHere(method),
      ),
    ).toEqual([])
    const listed = [...THIS_WINDOW_METHODS, ...ADMINISTRATION]
    expect(listed.filter((method) => !methods.includes(method) || isHostInvokeAllowed(method))).toEqual([])
  })

  it('allows every method the web app sends to a chosen host', () => {
    const calls = sources(web).flatMap((path) =>
      hostRoutedCalls(path).map((method) => ({ at: relative(web, path), method })),
    )
    // The scan sees each way of calling: `host.invoke`, the hook's `invoke`, and `invokeOn`.
    for (const method of ['chats.start', 'autonomy.undo', 'providers.accountEmails'])
      expect(calls.map((call) => call.method)).toContain(method)
    expect(
      calls
        .filter(({ at, method }) => !isHostInvokeAllowed(method) && !ADMINISTRATION.has(method))
        .filter(({ at, method }) => !OWN_HOST_ONLY.has(`${at} ${method}`))
        .map(({ at, method }) => `${at} ${method}`),
    ).toEqual([])
  })
})
