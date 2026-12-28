import type { BrowserProfileCatalog } from '@ramu/shared/types/browser'
import type { BrowserBridgeRequest, BrowserViewerOperation } from '@ramu/shared/browserBridge'
import { BrowserRuntime, LOCAL_DEVICE } from './browserRuntime'

/** What an agent does without using the page: asking about it, showing it, or waiting for the person. */
const LEAVES_PAGE = new Set<string>([
  'present',
  'pick',
  'pick-cancel',
  'downloads',
  'download-cancel',
  'diagnostics',
  'dialog',
])

/** What an agent may still do with a page it asked the person to act in: nothing that reads or changes the page. */
const WHILE_ASKED = new Set<string>(['present', 'downloads', 'download-cancel', 'upload-cancel', 'pick-cancel'])

/** Private messages from the local server, not renderer IPC. No caller can supply a different execution host. */
export async function executeBrowserBridge(
  runtime: BrowserRuntime,
  hostId: string,
  request: BrowserBridgeRequest,
  profiles?: () => BrowserProfileCatalog,
): Promise<unknown> {
  if (!request || typeof request.expiresAt !== 'number' || request.expiresAt <= Date.now())
    throw new Error('This browser request expired. Inspect the page before continuing.')
  const { threadId, runId, command } = request
  if (!threadId || !runId || threadId.length > 200 || runId.length > 200) throw new Error('Invalid browser owner')
  const owner = { hostId, threadId }
  // A paired device's view acts as that device, never as an agent run, so it must not adopt released tabs.
  if (command.kind === 'viewer') return executeViewer(runtime, owner, command.device, command.operation)
  const tabId = 'tabId' in command ? command.tabId : null
  if (tabId && !runtime.list(owner).some((tab) => tab.id === tabId))
    throw new Error('That tab belongs to another thread or is closed.')
  if (command.kind === 'asked') {
    runtime.holdForPerson(hostId, command.asks, command.done)
    return null
  }
  // Recording only watches, so it never takes up a tab the person handed back.
  if (command.kind === 'record-frame') {
    if (!Number.isSafeInteger(command.after) || command.after < 0) throw new Error('Invalid browser frame cursor.')
    return runtime.recordFrameForAgent(command.tabId, runId, owner, command.after)
  }
  if (tabId && !WHILE_ASKED.has(command.kind)) runtime.refuseWhileAsked(tabId)
  if (tabId && !LEAVES_PAGE.has(command.kind)) runtime.adoptReleased(tabId, runId, owner)
  // A tab set aside to save memory loads again before the agent uses it.
  if (tabId && command.kind !== 'close') await runtime.wake(tabId)
  switch (command.kind) {
    case 'download-prepare':
      return runtime.prepareDownload(command.tabId, runId, owner)
    case 'downloads':
      return runtime.listDownloads(owner, command.tabId)
    case 'download-read':
      return runtime.readDownload(command.tabId, runId, owner, command.downloadId, command.offset)
    case 'download-cancel':
      return runtime.cancelDownload(command.downloadId, owner)
    case 'upload-begin':
      return runtime.beginUpload(command.tabId, runId, owner, command.name, command.size)
    case 'upload-chunk':
      return runtime.uploadChunk(command.tabId, runId, owner, command.uploadId, command.offset, command.data)
    case 'upload-cancel':
      return runtime.cancelUpload(command.tabId, runId, owner, command.uploadId)
    case 'upload':
      return runtime.uploadForAgent(command.tabId, runId, owner, command.uploadId, command.snapshot, command.ref)
    case 'present':
      // Shown to the person, so it is theirs to use at once.
      runtime.agentRests(owner, runId, command.tabId)
      return runtime.list(owner).find((tab) => tab.id === command.tabId)
    case 'profiles':
      return profiles?.() ?? { profiles: [] }
    case 'list':
      return runtime.list(owner)
    case 'open': {
      const opened = await runtime.open({ ...owner, runId }, command.url, command.profileId)
      if (command.presentation !== 'foreground') return opened
      runtime.agentRests(owner, runId, opened.tab.id)
      return { ...opened, tab: runtime.list(owner).find((tab) => tab.id === opened.tab.id) ?? opened.tab }
    }
    case 'snapshot':
      return runtime.inspectForAgent(command.tabId, runId, owner, command)
    case 'click':
    case 'hover':
    case 'drag':
      return runtime.actForAgent(command.tabId, runId, owner, command)
    case 'select':
    case 'press':
    case 'scroll':
    case 'type':
      return runtime.actForAgent(command.tabId, runId, owner, command)
    case 'screenshot':
      return runtime.screenshotForAgent(command.tabId, runId, owner)
    case 'pick':
      if (typeof command.prompt !== 'string' || !Number.isFinite(command.waitMs))
        throw new Error('Invalid pick request.')
      return runtime.pickForAgent(command.tabId, runId, owner, command.prompt, command.waitMs)
    case 'pick-cancel':
      return runtime.cancelPickForAgent(command.tabId, runId, owner)
    case 'diagnostics':
      return runtime.diagnosticsForAgent(command.tabId, owner)
    case 'dialog':
      return runtime.dialogForAgent(command.tabId, owner)
    case 'handle-dialog':
      return runtime.handleDialogForAgent(
        command.tabId,
        runId,
        owner,
        command.dialogId,
        command.accept,
        command.promptText,
      )
    case 'wait':
      return runtime.waitForAgent(
        command.tabId,
        runId,
        owner,
        command.text,
        command.timeoutMs,
        command.urlIncludes,
        command.outline,
      )
    case 'navigate':
      return runtime.navigateForAgent(command.tabId, runId, owner, command.url)
    case 'back':
    case 'forward':
    case 'reload':
      return runtime.historyForAgent(command.tabId, runId, owner, command.kind)
    case 'resize':
      return runtime.resizeForAgent(command.tabId, runId, owner, command.viewport)
    case 'appearance':
      return runtime.appearanceForAgent(command.tabId, runId, owner, command.colorScheme)
    case 'close':
      return runtime.closeForAgent(command.tabId, runId, owner)
    case 'rest':
      runtime.agentRests(owner, runId)
      return null
    case 'end':
      runtime.endRun({ ...owner, runId })
      return null
  }
}

type Owner = { hostId: string; threadId: string }

/** What only a viewer with the page in front of it asks: a device that lost its connection is back. */
const WATCHES = new Set<string>(['frame', 'nextFrame', 'input'])
const USES = new Set<string>(['input', 'navigate', 'history', 'answerDialog', 'adjust'])

async function executeViewer(
  runtime: BrowserRuntime,
  owner: Owner,
  device: string,
  operation: BrowserViewerOperation,
): Promise<unknown> {
  if (!device || device.length > 200) throw new Error('Invalid browser device')
  if (operation.op === 'disconnect') {
    // The person at this computer uses the page itself, not a view of it over the service, so a view of theirs that
    // went quiet says nothing about them. An older service still reports it.
    if (device !== LOCAL_DEVICE) runtime.controllerDisconnected(device)
    return null
  }
  if (operation.op === 'list') return runtime.list(owner, device)
  if (operation.op === 'open')
    return runtime.open(owner, operation.url, operation.profileId, { kind: 'human', deviceId: device })
  const tabId = operation.tabId
  if (!runtime.list(owner).some((tab) => tab.id === tabId))
    throw new Error('That tab belongs to another thread or is closed.')
  // Looking at a tab that was set aside brings its page back first.
  if (operation.op !== 'close') await runtime.wake(tabId)
  if (WATCHES.has(operation.op)) runtime.controllerReturned(device)
  // Using a page nobody uses takes it, as on the computer itself; one an agent or another device uses stays with it.
  const took = USES.has(operation.op) ? runtime.claimForHuman(tabId, device, owner) : null
  switch (operation.op) {
    case 'dialog':
      return runtime.dialogForAgent(tabId, owner)
    case 'focus':
      return runtime.focusedFieldForHuman(tabId, device, owner)
    case 'probe':
      return runtime.fieldAtForViewer(tabId, device, operation.point, owner)
    case 'fit':
      return runtime.fitToViewer(tabId, device, operation.size, owner)
    case 'adjust':
      return runtime.adjustAsHuman(tabId, device, operation.change, owner)
    case 'nextFrame':
      if (!Number.isSafeInteger(operation.after) || operation.after < 0)
        throw new Error('Invalid browser frame cursor.')
      return runtime.nextFrameForViewer(tabId, owner, operation.after)
    case 'frame':
      return runtime.captureForViewer(tabId, owner)
    case 'read':
      return runtime.inspectForViewer(tabId, owner)
    case 'take':
      return runtime.takeControl(tabId, device)
    case 'release':
      return runtime.handBack(tabId, device, operation.runId)
    case 'input':
      return runtime.inputAsHuman(tabId, device, took ?? operation.generation, owner, operation.input)
    case 'navigate':
      runtime.requireHumanDevice(tabId, device, owner)
      return runtime.navigate(tabId, operation.url)
    case 'history':
      runtime.requireHumanDevice(tabId, device, owner)
      return runtime[operation.direction](tabId)
    case 'close':
      return runtime.closeForViewer(tabId, owner)
    case 'answerDialog':
      runtime.requireHumanDevice(tabId, device, owner)
      return runtime.handleDialogAsHuman(tabId, operation.dialogId, operation.accept, operation.text, device)
  }
}
