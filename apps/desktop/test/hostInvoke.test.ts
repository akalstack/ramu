import { describe, expect, it } from 'vitest'
import type { ComputerStatus } from '@ramu/shared/types'
import {
  activityChannel,
  isHostInvokeAllowed,
  isSettingsActionAllowed,
  routeInvoke,
  routeTaskCommand,
} from '../src/main/hostInvoke'

const hosts: Record<string, ComputerStatus> = {
  local: 'connected',
  studio: 'connected',
  laptop: 'offline',
  nas: 'paused',
  old: 'rejected',
  pending: 'connecting',
  stale: 'hostOutdated',
  newer: 'appOutdated',
}
const routing = (self = 'local') => ({
  self,
  exists: (id: string) => id in hosts,
  status: (id: string) => hosts[id]!,
})

describe('routeInvoke', () => {
  it("keeps the window path when no host is named or the window's own host is", () => {
    expect(routeInvoke(undefined, 'tasks.list', routing())).toEqual({ host: 'local', direct: false })
    expect(routeInvoke(null, 'settings.app.set', routing('studio'))).toEqual({ host: 'studio', direct: false })
    // Naming the own host is the same as naming none, so main-handled methods still work for it.
    expect(routeInvoke('studio', 'background.restart', routing('studio'))).toEqual({ host: 'studio', direct: false })
  })

  it('sends an allow-listed method to the named host directly', () => {
    expect(routeInvoke('studio', 'tasks.pin', routing())).toEqual({ host: 'studio', direct: true })
    expect(routeInvoke('local', 'agent.list', routing('studio'))).toEqual({ host: 'local', direct: true })
  })

  it('rejects an unknown host and malformed host values', () => {
    expect(() => routeInvoke('ghost', 'tasks.list', routing())).toThrow('That host is no longer saved')
    expect(() => routeInvoke('', 'tasks.list', routing())).toThrow('Invalid host')
    expect(() => routeInvoke(7, 'tasks.list', routing())).toThrow('Invalid host')
  })

  it('rejects an offline, connecting, paused or rejected host before it looks at the method', () => {
    expect(() => routeInvoke('laptop', 'tasks.list', routing())).toThrow('not reachable')
    expect(() => routeInvoke('pending', 'tasks.list', routing())).toThrow('not reachable')
    expect(() => routeInvoke('nas', 'tasks.list', routing())).toThrow('paused')
    expect(() => routeInvoke('old', 'tasks.list', routing())).toThrow('Forget it')
  })

  it('reaches a host on an older Ramu only to read and install its update', () => {
    for (const method of ['background.status', 'updates.status', 'updates.check', 'updates.apply'])
      expect(routeInvoke('stale', method, routing())).toEqual({ host: 'stale', direct: true })
    for (const method of ['tasks.list', 'agent.send', 'providers.update', 'settings.app.get'])
      expect(() => routeInvoke('stale', method, routing())).toThrow(
        'This host runs an older Ramu. Update this host to connect.',
      )
  })

  it('tells this device to update when the host runs a newer Ramu', () => {
    for (const method of ['tasks.list', 'updates.apply'])
      expect(() => routeInvoke('newer', method, routing())).toThrow('Update Ramu to connect')
  })

  it('refuses methods outside the allow-list on another host', () => {
    for (const method of [
      'background.restart',
      'app.relaunch',
      'updates.restart',
      'clipboard.write',
      'clipboard.readText',
      'computers.forget',
      'settings.permissions.clear',
      'providers.pickBinary',
      'repos.pick',
      'attachments.pick',
      'term.menu',
      'files.reveal',
      'tasks',
      'nonsense.method',
    ])
      expect(() => routeInvoke('studio', method, routing()), method).toThrow('not available on another host')
  })

  it('localises user-facing failures', () => {
    const text = (message: string) => `[${message}]`
    expect(() => routeInvoke('ghost', 'tasks.list', { ...routing(), text })).toThrow('[That host is no longer saved]')
  })
})

describe('isHostInvokeAllowed', () => {
  it('reads and frees another host’s storage and resources from its Resources page', () => {
    for (const method of [
      'storage.snapshot',
      'storage.measure',
      'storage.free',
      'resources.snapshot',
      'resources.host',
      'servers.list',
      'servers.stop',
    ])
      expect(isHostInvokeAllowed(method), method).toBe(true)
  })

  it("opens and works in another connected host's Ramu chat and topics, for the Ramu list's host groups", () => {
    for (const method of [
      'ramuChat.get',
      'ramuChat.topics',
      'ramuChat.topicFolders',
      'ramuChat.topicCreate',
      'ramuChat.topicArrange',
      'ramuChat.startThread',
      'channels.list',
    ]) {
      expect(isHostInvokeAllowed(method), method).toBe(true)
      expect(routeInvoke('studio', method, routing()), method).toEqual({ host: 'studio', direct: true })
    }
  })
  it("reaches another host's servers and resources, so its threads show Servers and Resources covers it", () => {
    for (const method of ['servers.list', 'servers.stop', 'resources.snapshot', 'resources.host'])
      expect(isHostInvokeAllowed(method)).toBe(true)
  })
  it("lists another host's issues and starts threads from them, for Work → Issues", () => {
    for (const method of ['issues.list', 'issues.brief', 'issues.attach'])
      expect(isHostInvokeAllowed(method)).toBe(true)
  })
  it('allows MCP connector status while keeping administration on its execution host', () => {
    expect(isHostInvokeAllowed('mcpConnectors.status')).toBe(true)
    for (const method of [
      'mcpConnectors.save',
      'mcpConnectors.check',
      'mcpConnectors.account',
      'mcpConnectors.approve',
      'mcpConnectors.disconnect',
      'mcpConnectors.remove',
      'mcpConnectors.checkCredentialStore',
    ])
      expect(isHostInvokeAllowed(method)).toBe(false)
  })
  it('allows server-only domains and blocks native ones', () => {
    for (const method of [
      'tasks.list',
      'agent.submit',
      'git.status',
      'files.read',
      'term.write',
      'projects.list',
      // Import reads a share from another connected host.
      'artifacts.openShare',
      // A project's Live card and CI setup run on the host that owns the project.
      'deploy.card',
      'deploy.setLiveAddress',
      'ci.setup',
      'toolSuggestions.get',
      'toolSuggestions.dismiss',
      'testDevices.status',
      'ship.project',
      'recordings.current',
      'recaps.get',
      'models.news',
      'rules.list',
      'onboarding.get',
    ])
      expect(isHostInvokeAllowed(method)).toBe(true)
    for (const method of [
      'repos.pick',
      'term.menu',
      'attachments.saveFrom',
      'background.stop',
      'computers.list',
      'pages.list',
    ])
      expect(isHostInvokeAllowed(method)).toBe(false)
    // Settings reads this device's role on each host; stopping or restarting that host's service stays there.
    expect(isHostInvokeAllowed('background.status')).toBe(true)
    expect(isHostInvokeAllowed('background.restart')).toBe(false)
    expect(isHostInvokeAllowed(42)).toBe(false)
  })
  it("keeps a host current from any device: its Ramu release and provider CLIs, but never this machine's restart", () => {
    for (const method of ['updates.status', 'updates.check', 'updates.apply', 'providers.updates', 'providers.update'])
      expect(isHostInvokeAllowed(method)).toBe(true)
    for (const method of ['updates.restart', 'updates.download']) expect(isHostInvokeAllowed(method)).toBe(false)
  })
})

describe('routeTaskCommand', () => {
  it('keeps the narrow thread command shape', () => {
    expect(routeTaskCommand('studio', 'tasks.pin', ['task', true], routing())).toEqual({
      host: 'studio',
      method: 'tasks.pin',
      args: ['task', true],
    })
    expect(() => routeTaskCommand('studio', 'tasks.pin', ['task', 'yes'], routing())).toThrow(
      'Invalid host thread action',
    )
    expect(() => routeTaskCommand('studio', 'agent.start', ['task'], routing())).toThrow('Invalid host thread action')
  })

  it('applies host checks even when the window belongs to the target host', () => {
    expect(routeTaskCommand('local', 'tasks.done', ['task', true], routing('local')).host).toBe('local')
    expect(() => routeTaskCommand('laptop', 'tasks.done', ['task', true], routing())).toThrow('not reachable')
    expect(() => routeTaskCommand('ghost', 'tasks.done', ['task', true], routing())).toThrow('no longer saved')
    expect(() => routeTaskCommand(undefined, 'tasks.done', ['task', true], routing())).toThrow('not connected')
  })
})

describe('push event host', () => {
  it('maps thread and project changes to the activity events that refresh overviews', () => {
    expect(activityChannel('tasks.rename')).toBe('workspace:changed')
    expect(activityChannel('projects.add')).toBe('workspace:changed')
    expect(activityChannel('routines.save')).toBe('background:changed')
    expect(activityChannel('git.status')).toBeNull()
  })
})

it('routes only the settings reads and writes required by a host workspace', () => {
  for (const method of [
    'providers.accountLogins',
    'settings.app.get',
    'settings.app.set',
    'settings.app.snapshot',
    'settings.app.patch',
    'settings.changeCard.get',
    'settings.changeCard.apply',
    'settings.changeCard.undo',
    'settings.changeCard.dismiss',
    'settings.models.get',
    'settings.models.set',
  ])
    expect(isHostInvokeAllowed(method)).toBe(true)
  expect(isHostInvokeAllowed('settings.permissions.clear')).toBe(false)
})

describe('isSettingsActionAllowed', () => {
  it('lets Settings manage rules, skills, plugins, built-in services, MCP and channels on the chosen host', () => {
    for (const operation of [
      'plugins.list',
      'plugins.addBuiltIn',
      'plugins.setCredential',
      'plugins.signIn',
      'plugins.stage',
      'plugins.setEnabled',
      'rules.list',
      'rules.save',
      'rules.history',
      'rules.restore',
      'rules.remove',
      'skills.list',
      'mcpConnectors.status',
      'channels.list',
      'channels.update',
    ])
      expect(isSettingsActionAllowed(operation)).toBe(true)
  })
  it('lets Settings manage GitHub connections and computer use, and nothing else under forge or computer', () => {
    for (const operation of [
      'forge.connections',
      'forge.saveConnection',
      'forge.checkConnection',
      'forge.setConnectionEnabled',
      'forge.removeConnection',
      'forge.selectAccount',
      'forge.livePullRequests',
      'forge.setLivePullRequests',
      'computer.status',
      'computer.setEnabled',
    ])
      expect(isSettingsActionAllowed(operation)).toBe(true)
    for (const operation of ['forge.createPullRequest', 'computer.grant', 'computer.input'])
      expect(isSettingsActionAllowed(operation)).toBe(false)
  })
  it('lets Settings → Providers and Models manage media keys and abilities on the chosen host', () => {
    for (const operation of [
      'abilities.mediaAccounts',
      'abilities.saveMediaKey',
      'abilities.removeMediaKey',
      'abilities.check',
      'abilities.checks',
      'abilities.mcpTools',
    ])
      expect(isSettingsActionAllowed(operation)).toBe(true)
    for (const operation of ['deploy.setLiveAddress', 'deploy.setProductionDatabase', 'abilities.again'])
      expect(isSettingsActionAllowed(operation)).toBe(false)
  })
  it('lets Settings read the chosen host’s resources for Agents running at once, and nothing else there', () => {
    expect(isSettingsActionAllowed('resources.host')).toBe(true)
    for (const operation of ['resources.snapshot', 'resources.stopIdle', 'resources.hostx'])
      expect(isSettingsActionAllowed(operation)).toBe(false)
  })
  it('lets Settings → Grants read the chosen host’s test devices, and nothing else there', () => {
    expect(isSettingsActionAllowed('testDevices.status')).toBe(true)
    for (const operation of ['testDevices.open', 'testDevices.setEnabled'])
      expect(isSettingsActionAllowed(operation)).toBe(false)
  })
  it('lets Settings → About read the chosen host’s usage sharing, but not count or report usage for it', () => {
    for (const operation of ['telemetry.status', 'telemetry.preview', 'diagnostics.export', 'diagnostics.clear'])
      expect(isSettingsActionAllowed(operation)).toBe(true)
    for (const operation of ['telemetry.count', 'telemetry.device', 'telemetry.statusx'])
      expect(isSettingsActionAllowed(operation)).toBe(false)
  })
  it('keeps thread, file and unlisted project actions out', () => {
    for (const operation of ['agent.start', 'files.write', 'projects.remove', 'settings.permissions.add', 'rulesx', 42])
      expect(isSettingsActionAllowed(operation)).toBe(false)
  })
})
