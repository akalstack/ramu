import { assertAdminister } from '../administer'
import { z } from 'zod'
import { BROWSER_INPUT_KEY, BROWSER_ZOOM_LEVELS } from '@ramu/shared/browserBridge'
import type { MethodTable, RegisterHandlers } from '../types'
import { unknownBrowserError } from '@ramu/shared/browserViewerProblem'
import { id } from '../schemas'
import { saveBrowserDownload } from '../../browser/download'
import { readBrowserUpload } from '../../browser/upload'
import { DesktopBrowserViewer, type BrowserViewerBackend } from '../../browser/desktopViewer'
import { IMPORT_SOURCE_IDS } from '../../browser/chromiumBrowsers'

const NO_TRANSFERS =
  'The desktop browser cannot send or receive files from a phone yet. Use the browser on the computer for file transfers.'

const tab = z.string().uuid()
const importSource = z.enum(IMPORT_SOURCE_IDS)
const importText = z.string().min(1).max(200)
const share = z.number().min(0).max(1)
const screenSize = z.object({
  width: z.number().int().min(240).max(1920),
  height: z.number().int().min(160).max(1920),
})
const layout = z.object({
  layout: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  width: z.number().positive().max(20000),
  height: z.number().positive().max(20000),
})
const input = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('click'),
    x: share,
    y: share,
    button: z.enum(['left', 'right', 'middle']),
    clickCount: z.union([z.literal(1), z.literal(2)]),
    on: layout.optional(),
    touch: z.literal(true).optional(),
    fit: screenSize.optional(),
  }),
  z.object({
    kind: z.literal('scroll'),
    x: z.number().min(-2000).max(2000),
    y: z.number().min(-2000).max(2000),
    at: z.object({ x: share, y: share }).optional(),
    on: layout.optional(),
    touch: z.literal(true).optional(),
  }),
  z.object({
    kind: z.literal('drag'),
    x: share,
    y: share,
    toX: share,
    toY: share,
    on: layout.optional(),
  }),
  z.object({ kind: z.literal('text'), text: z.string().min(1).max(2000) }),
  z
    .object({
      kind: z.literal('key'),
      key: z.string().regex(BROWSER_INPUT_KEY),
      modifiers: z
        .array(z.enum(['Alt', 'Control', 'Meta', 'Shift', 'Primary']))
        .max(4)
        .optional(),
    })
    .refine(
      (input) => input.key.length > 1 || input.modifiers?.some((modifier) => modifier !== 'Shift'),
      'A letter is typed as text; as a key it needs a shortcut modifier.',
    ),
])
/** The same failure is written once in this time: a viewer asks for frames several times a second. */
const LOGGED_AGAIN_MS = 60_000

/** Writes a failure the viewer can only call "could not do that" to the service log, so its cause is not lost. */
function loggingUnknown(table: MethodTable): MethodTable {
  const written = new Map<string, number>()
  const note = (method: string, error: unknown): never => {
    const cause = unknownBrowserError(error instanceof Error ? error.message : String(error))
    if (!cause) throw error
    const line = `${method} failed: ${cause}`
    const now = Date.now()
    for (const [known, at] of written) if (now - at >= LOGGED_AGAIN_MS) written.delete(known)
    if (!written.has(line)) {
      written.set(line, now)
      console.warn(line)
    }
    throw error
  }
  return Object.fromEntries(
    Object.entries(table).map(([method, handler]) => [
      method,
      {
        ...handler,
        run: (...args: Parameters<typeof handler.run>) => {
          try {
            const result = handler.run(...args)
            return result instanceof Promise ? result.catch((error: unknown) => note(method, error)) : result
          } catch (error) {
            return note(method, error)
          }
        },
      },
    ]),
  )
}

export const registerHostBrowserHandlers: RegisterHandlers = ({
  hostBrowser,
  browser,
  host,
  workspace,
  agents,
  loadPreferences,
  savePreferences,
}) => {
  const ready = () => {
    if (!hostBrowser) throw new Error('Update this host for remote browser viewing.')
    return hostBrowser
  }
  // Paired devices view whichever browser the agent uses: the host-managed Chromium, or the attached desktop's.
  const desktop = browser ? new DesktopBrowserViewer(browser) : undefined
  // A page the background browser holds stays viewable there after the app opens again.
  const viewer = (taskId?: string, tabId?: string): BrowserViewerBackend => {
    if (hostBrowser?.selected() || (taskId && tabId && hostBrowser?.hasTab(taskId, tabId))) return ready()
    if (desktop && browser?.isReady()) return desktop
    return ready()
  }
  // File transfers need the host-managed browser's storage; the desktop's stay on the computer.
  const transfers = (taskId: string) => {
    if (!hostBrowser?.selected() && !hostBrowser?.threadTabs(taskId)) throw new Error(NO_TRANSFERS)
    return ready()
  }
  const admin = () => {
    assertAdminister(host)
    return ready()
  }
  // Importing reads another browser's saved sign-ins, which the OS guards with a keychain prompt on this host.
  const atHost = () => {
    if (!host.callerIsLocal?.()) throw new Error('Importing asks for the keychain on the host itself. Import there.')
    return admin()
  }
  const device = () => {
    const identity = host.browserDevice?.()
    if (!identity) throw new Error('Pair this device before requesting browser viewing.')
    if (identity !== 'local' && !host.browserGrantEligible?.(identity))
      throw new Error('Pair an owner device to use this host browser.')
    return identity
  }
  // A repository's own panel has a browser before its first thread, as it has terminals, so its context counts too.
  const thread = (threadId: string) => {
    workspace.projectIdOf(threadId)
    return threadId
  }
  return loggingUnknown({
    'hostBrowser.status': {
      args: z.tuple([]),
      run: () => {
        const status = hostBrowser?.status() ?? {
          available: false,
          reason: 'Update this host for remote browser viewing.',
        }
        // viewable: a paired device can see and control the browser the agent uses, whichever one that is.
        const viewable = !!hostBrowser?.selected() || (!!browser?.isReady() && !hostBrowser?.selected())
        return { ...status, viewable }
      },
    },
    'hostBrowser.profiles': { args: z.tuple([]), run: () => (device(), ready().catalog()) },
    'hostBrowser.profileCreate': {
      args: z.tuple([z.string().min(1).max(80)]),
      run: (name) => admin().createProfile(name),
    },
    'hostBrowser.profileRename': {
      args: z.tuple([id, z.string().min(1).max(80)]),
      run: (id, name) => admin().renameProfile(id, name),
    },
    'hostBrowser.profileReview': {
      args: z.tuple([id, z.boolean()]),
      run: (id, remove) => admin().reviewProfile(id, remove),
    },
    'hostBrowser.profileConfirm': {
      args: z.tuple([z.string().uuid()]),
      run: (token) =>
        admin().confirmProfile(token, async (id) => {
          const preferences = loadPreferences()
          if (preferences.agentBrowser?.defaultProfileId === id)
            savePreferences({
              ...preferences,
              agentBrowser: { ...preferences.agentBrowser, defaultProfileId: 'default' },
            })
        }),
    },
    'hostBrowser.importSources': { args: z.tuple([]), run: () => atHost().importSources() },
    'hostBrowser.importProfiles': {
      args: z.tuple([importSource]),
      run: (source) => atHost().importProfiles(source),
    },
    'hostBrowser.importInspect': {
      args: z.tuple([importSource, importText]),
      run: (source, profileId) => atHost().importInspect(source, profileId),
    },
    'hostBrowser.importRun': {
      // The importer checks these itself, so a refusal names what is wrong.
      args: z.tuple([z.unknown(), z.unknown(), z.unknown()]),
      run: (token, domains, target) => atHost().importRun(token, domains, target),
    },
    'hostBrowser.importCheck': {
      args: z.tuple([z.unknown(), z.unknown(), id]),
      run: (token, domains, profileId) => atHost().importCheck(token, domains, profileId),
    },
    'hostBrowser.importWebsites': { args: z.tuple([id]), run: (profileId) => atHost().importWebsites(profileId) },
    'hostBrowser.importRemove': { args: z.tuple([id]), run: (profileId) => atHost().importRemove(profileId) },
    'hostBrowser.importCancel': { args: z.tuple([importText]), run: (token) => atHost().importCancel(token) },
    'hostBrowser.importKeep': { args: z.tuple([importText]), run: (profileId) => atHost().importKeep(profileId) },
    'hostBrowser.importDiscard': { args: z.tuple([importText]), run: (profileId) => atHost().importDiscard(profileId) },
    'hostBrowser.setup': { args: z.tuple([]), run: () => admin().setup() },
    // Frees the running Chromium; the next tab starts it again.
    'hostBrowser.stop': { args: z.tuple([]), run: () => admin().close() },
    'hostBrowser.setEngine': {
      args: z.tuple([z.enum(['auto', 'chromium'])]),
      run: (engine: 'auto' | 'chromium') => admin().setEngine(engine),
    },
    'hostBrowser.grants': { args: z.tuple([]), run: () => admin().grantsList() },
    'hostBrowser.grant': {
      args: z.tuple([id, id]),
      run: (deviceId: string, taskId: string) => {
        if (!host.browserGrantEligible?.(deviceId))
          throw new Error('Choose a paired owner device. Viewer pairing grants no browser access.')
        return admin().grant(deviceId, thread(taskId))
      },
    },
    'hostBrowser.revoke': {
      args: z.tuple([id, id]),
      run: (deviceId: string, taskId: string) => admin().revoke(deviceId, thread(taskId)),
    },
    'hostBrowser.list': {
      args: z.tuple([id]),
      run: async (taskId: string) => {
        const who = device()
        const id = thread(taskId)
        if (hostBrowser?.selected()) return hostBrowser.list(who, id)
        const native = await viewer().list(who, id)
        return hostBrowser?.threadTabs(id) ? [...native, ...hostBrowser.list(who, id)] : native
      },
    },
    'hostBrowser.open': {
      args: z.tuple([
        id,
        z.string().url().max(4000),
        z
          .string()
          .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
          .optional(),
      ]),
      run: async (taskId: string, url: string, profileId?: string) => {
        const who = device()
        const id = thread(taskId)
        if (hostBrowser?.selected()) await hostBrowser.prepareForViewer()
        return viewer().open(who, id, url, profileId)
      },
    },
    'hostBrowser.close': {
      args: z.tuple([id, tab]),
      run: (taskId: string, tabId: string) => viewer(taskId, tabId).closeTab(device(), thread(taskId), tabId),
    },
    'hostBrowser.history': {
      args: z.tuple([id, tab, z.enum(['back', 'forward', 'reload'])]),
      run: (taskId, tabId, direction) => viewer(taskId, tabId).history(device(), thread(taskId), tabId, direction),
    },
    'hostBrowser.dialog': {
      args: z.tuple([id, tab]),
      run: (taskId, tabId) => viewer(taskId, tabId).dialog(device(), thread(taskId), tabId),
    },
    'hostBrowser.answerDialog': {
      args: z.tuple([id, tab, tab, z.boolean(), z.string().max(20000).optional()]),
      run: (taskId, tabId, dialogId, accept, text) =>
        viewer(taskId, tabId).answerDialog(device(), thread(taskId), tabId, dialogId, accept, text),
    },
    'hostBrowser.frame': {
      args: z.tuple([id, tab]),
      run: (taskId: string, tabId: string) => viewer(taskId, tabId).frame(device(), thread(taskId), tabId),
    },
    'hostBrowser.nextFrame': {
      args: z.tuple([id, tab, z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)]),
      run: async (taskId, tabId, after) => {
        const who = device()
        const frame = await viewer(taskId, tabId).nextFrame(who, thread(taskId), tabId, after)
        if (device() !== who) throw new Error('The browser viewer disconnected.')
        thread(taskId)
        return frame
      },
    },
    'hostBrowser.read': {
      args: z.tuple([id, tab]),
      run: (taskId: string, tabId: string) => viewer(taskId, tabId).read(device(), thread(taskId), tabId),
    },
    'hostBrowser.upload': {
      args: z.tuple([
        id,
        tab,
        z.number().int().nonnegative(),
        z.number().int().positive(),
        z.number().int().min(1).max(200),
        z.string().min(1).max(4000),
        z.number().int().min(0).max(100).default(0),
      ]),
      run: async (taskId, tabId, generation, snapshot, ref, path, rootIndex) => {
        const identity = device()
        thread(taskId)
        transfers(taskId).list(identity, taskId)
        const scope = workspace.agentScope(taskId)
        const file = await readBrowserUpload(scope, path, rootIndex)
        if (JSON.stringify(workspace.agentScope(taskId)) !== JSON.stringify(scope))
          throw new Error('The upload workspace changed. Review it again.')
        return transfers(taskId).upload(identity, taskId, tabId, generation, snapshot, ref, {
          name: file.name,
          data: file.data.toString('base64'),
        })
      },
    },
    'hostBrowser.downloads': {
      args: z.tuple([id]),
      run: (taskId: string) =>
        hostBrowser?.selected() || hostBrowser?.threadTabs(taskId) ? ready().downloads(device(), thread(taskId)) : [],
    },
    'hostBrowser.allowDownload': {
      args: z.tuple([id, tab]),
      run: (taskId, tabId) => transfers(taskId).allowDownload(device(), thread(taskId), tabId),
    },
    'hostBrowser.cancelDownload': {
      args: z.tuple([id, tab]),
      run: (taskId, downloadId) => transfers(taskId).cancelDownload(device(), thread(taskId), downloadId),
    },
    'hostBrowser.saveDownload': {
      args: z.tuple([id, tab, z.string().min(1).max(4000), z.number().int().min(0).max(100).default(0)]),
      run: (taskId, downloadId, path, rootIndex) => {
        const identity = device()
        thread(taskId)
        transfers(taskId)
        const scope = workspace.agentScope(taskId)
        const active = () => {
          ready().downloads(identity, taskId)
          const latest = workspace.agentScope(taskId)
          if (JSON.stringify(latest) !== JSON.stringify(scope))
            throw new Error('The workspace changed during the download.')
        }
        return saveBrowserDownload(
          scope,
          path,
          rootIndex,
          (offset) => Promise.resolve(ready().readDownload(identity, taskId, downloadId, offset)),
          active,
        )
      },
    },
    'hostBrowser.take': {
      args: z.tuple([id, tab]),
      run: (taskId: string, tabId: string) => viewer(taskId, tabId).take(device(), thread(taskId), tabId),
    },
    'hostBrowser.release': {
      args: z.tuple([id, tab]),
      run: (taskId: string, tabId: string) => {
        const active = agents
          .list(thread(taskId))
          .findLast((session) => !session.parentId && ['running', 'starting', 'needs-input'].includes(session.state))
        return viewer(taskId, tabId).release(device(), taskId, tabId, active?.id)
      },
    },
    'hostBrowser.input': {
      args: z.tuple([id, tab, z.number().int().nonnegative(), input]),
      run: (taskId, tabId, generation, action) =>
        viewer(taskId, tabId).input(device(), thread(taskId), tabId, generation, action),
    },
    'hostBrowser.navigate': {
      args: z.tuple([id, tab, z.string().url().max(4000)]),
      run: (taskId: string, tabId: string, url: string) =>
        viewer(taskId, tabId).navigate(device(), thread(taskId), tabId, url),
    },
    'hostBrowser.adjust': {
      args: z.tuple([
        id,
        tab,
        z
          .object({
            hardReload: z.literal(true).optional(),
            zoom: z
              .number()
              .refine((value) => (BROWSER_ZOOM_LEVELS as readonly number[]).includes(value))
              .optional(),
            colorScheme: z.enum(['system', 'light', 'dark']).optional(),
            clearCache: z.literal(true).optional(),
          })
          .strict()
          .refine((change) => Object.keys(change).length === 1, 'Change one display setting at a time.'),
      ]),
      run: (taskId, tabId, change) => viewer(taskId, tabId).adjust(device(), thread(taskId), tabId, change),
    },
    'hostBrowser.focus': {
      args: z.tuple([id, tab]),
      run: (taskId, tabId) => viewer(taskId, tabId).focus(device(), thread(taskId), tabId),
    },
    'hostBrowser.probe': {
      args: z.tuple([id, tab, z.object({ x: share, y: share, on: layout.optional() })]),
      run: (taskId, tabId, point) => viewer(taskId, tabId).probe(device(), thread(taskId), tabId, point),
    },
    'hostBrowser.fit': {
      args: z.tuple([id, tab, screenSize.nullable()]),
      run: (taskId, tabId, size) => viewer(taskId, tabId).fit(device(), thread(taskId), tabId, size),
    },
    'hostBrowser.disconnect': {
      args: z.tuple([]),
      run: async () => {
        const who = device()
        if (!hostBrowser?.selected()) hostBrowser?.disconnect(who)
        await viewer().disconnect(who)
      },
    },
  })
}
