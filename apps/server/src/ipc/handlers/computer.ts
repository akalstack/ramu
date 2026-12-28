import { isTestDevice } from '@ramu/shared/computerStatus'
import { TEST_DEVICE_ORIENTATIONS, type TestDeviceOrientation } from '@ramu/shared/testDevices'
import { assertAdminister } from '../administer'
import { z } from 'zod'
import type { AppPreferences } from '@ramu/shared/types'
import { MAX_COMPUTER_TEXT, type ComputerAction } from '@ramu/shared/computerBridge'
import { testDeviceScreen, threadOfScreen } from '@ramu/shared/computerStatus'
import { MAIN_DISPLAY } from '../../computer/macos'
import { ComputerRouter } from '../../computer/router'
import { ThreadScreens } from '../../computer/screens'
import { installOcu, ocuUpdateStatus, ocuPermissions, setupOcu } from '../../computer/ocu'
import { LockedUse } from '../../computer/lockedUse'
import { forViewer } from '../../computer/screenErrors'
import { id } from '../schemas'
import type { RegisterHandlers } from '../types'

/** How long a viewer's request waits for a changed screen. */
const FRAME_WAIT_MS = 1500

const coord = z.number().int().min(0).max(100000)
const side = z.number().positive().max(20000)
const picture = z.object({ width: side, height: side }).optional()
const action = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('click'),
    x: coord,
    y: coord,
    button: z.enum(['left', 'right', 'middle']).optional(),
    clickCount: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    longPressMs: z.number().int().min(200).max(5000).optional(),
    picture,
  }),
  z.object({ kind: z.literal('type'), text: z.string().min(1).max(MAX_COMPUTER_TEXT) }),
  z.object({
    kind: z.literal('key'),
    key: z.string().min(1).max(40),
    modifiers: z
      .array(z.enum(['Alt', 'Control', 'Meta', 'Shift']))
      .max(4)
      .optional(),
  }),
  z.object({
    kind: z.literal('scroll'),
    x: coord,
    y: coord,
    dx: z.number().int().min(-10000).max(10000),
    dy: z.number().int().min(-10000).max(10000),
    picture,
  }),
  z.object({ kind: z.literal('drag'), fromX: coord, fromY: coord, toX: coord, toY: coord, picture }),
  z.object({ kind: z.literal('move'), x: coord, y: coord }),
])

/** Computer use on this host. Setup and grants stay on the owning host; viewing devices need an explicit viewer grant. */
const lockedUse = new LockedUse()

export const registerComputerHandlers: RegisterHandlers = ({
  testDevices,
  computer,
  testDeviceScreens,
  computerVideo: video,
  computerUpdates: updates,
  awake,
  host,
  workspace,
  simlockUpdates,
  agents,
  admission,
  loadPreferences,
  savePreferences,
  settingsChanges,
}) => {
  let installingApps = false
  let settingUp = false
  /** The Test devices page saves at once, as the person's own change to those settings. */
  const saveTestDevicePreferences = (change: Partial<AppPreferences['testDevices']>) => {
    const preferences = loadPreferences()
    savePreferences({ ...preferences, testDevices: { ...preferences.testDevices, ...change } })
    settingsChanges?.personChanged(Object.keys(change).map((key) => `testDevices.${key}`))
    host.send('settings:changed', loadPreferences())
  }
  const ready = () => {
    if (!computer) throw new Error('Update this host for computer use.')
    return computer
  }
  const admin = () => {
    assertAdminister(host)
    return ready()
  }
  const pairUpdates = () => {
    assertAdminister(host)
    if (!simlockUpdates) throw new Error('Test devices are unavailable on this host.')
    return simlockUpdates
  }
  // Installing, and working through a locked screen, add macOS sign-in components: macOS asks for the administrator
  // password and permissions on this host, so someone has to be at it.
  const atHost = () => {
    if (!host.callerIsLocal?.()) throw new Error('macOS asks for this on the host itself. Start it there.')
    return admin()
  }
  // A paired owner already administers threads and terminals. Per-thread computer choices use that same identity.
  const owner = () => {
    if (!host.canAdministerIntegrations?.()) {
      const id = host.browserDevice?.()
      if (!id || !host.browserGrantEligible?.(id)) throw new Error('Pair an owner device to use this computer.')
    }
    return ready()
  }
  const device = () => host.browserDevice?.() ?? 'local'
  /** Any name of a thread's screen, once its thread exists. */
  const thread = (screen: string) => {
    workspace.getTask(threadOfScreen(screen))
    return screen
  }
  const screens = () => new ThreadScreens(ready(), testDeviceScreens ?? ready())
  const viewer = (screen: string) => {
    ready()
    const who = device()
    // The host itself, or a paired owner device: the call already passed this device's Computer use permission.
    if (who !== 'local' && !host.browserGrantEligible?.(who))
      throw new Error('This device was not granted access to this computer.')
    const session = screens().session(thread(screen))
    if (!session) throw new Error('No computer is granted to this thread.')
    session.seen(who)
    return session
  }
  const summary = (name: string) => {
    const session = screens().session(name)
    if (!session) return null
    const { controller: owner, quiet, generation, paused } = session.state
    // An agent that stopped using the screen leaves it free for the person.
    const controller = quiet ? { kind: 'none' as const } : owner
    return {
      screen: screens().find(name).screen,
      target: session.target,
      controller,
      generation,
      paused,
      runtime: session.runtime,
      os: process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux',
      interruption: session.interruption,
      handoffRequest: session.handoffRequest,
      detectsLocalInput: session.detectsLocalInput,
      controlledHere: controller.kind === 'human' && controller.deviceId === device(),
      ...(session.state.released && controller.kind === 'none' ? { released: true } : {}),
      ...(isTestDevice(session.runtime.id) ? { touch: true as const } : {}),
    }
  }
  return {
    'testDevices.status': {
      args: z.tuple([]),
      run: async () => {
        if (!testDevices) throw new Error('Test devices are unavailable on this host.')
        const status = await testDevices.status()
        return simlockUpdates ? { ...status, update: simlockUpdates.status() } : status
      },
    },
    'testDevices.setEnabled': {
      args: z.tuple([z.boolean()]),
      run: async (enabled: boolean) => {
        workspace.setAppState('test-devices:enabled', enabled)
        if (!enabled) {
          await testDevices?.stopAll()
          admission?.pump()
        } else simlockUpdates?.start()
        testDevices?.statusChanged()
      },
    },
    /** Gives a thread's device back, or ends its wait for one; its agent may not open another in this run. */
    'testDevices.stop': {
      args: z.tuple([z.string().min(1).max(200)]),
      run: async (taskId: string) => {
        testDeviceScreens?.revoke(taskId)
        await testDevices?.releaseThread(taskId)
        admission?.pump()
      },
    },
    'testDevices.place': {
      args: z.tuple([z.string().min(1).max(200)]),
      run: async (taskId: string) => testDevices?.placeOf(taskId) ?? { state: 'none' as const },
    },
    'testDevices.setPreferences': {
      args: z.tuple([
        z
          .object({
            iosModel: z.string().trim().min(1).max(120).nullable(),
            androidModel: z.string().trim().min(1).max(120).nullable(),
            keepWarm: z.boolean(),
            maxRunning: z.number().int().min(1).max(16).nullable(),
            slim: z.boolean(),
          })
          .partial()
          .strict(),
      ]),
      run: (change: Partial<AppPreferences['testDevices']>) => {
        testDevices?.statusChanged()
        return saveTestDevicePreferences(change)
      },
    },
    // Runs npm on the host and starts a daemon there; viewers cannot call it, and a full-access device such as a paired
    // phone can, as it can open a terminal there.
    'testDevices.saveStartingPoint': {
      args: z.tuple([z.string().min(1).max(200)]),
      run: async (taskId: string) => {
        if (!testDevices) throw new Error('Test devices are unavailable on this host.')
        await testDevices.saveStartingPoint(taskId)
        testDevices.statusChanged()
      },
    },
    'testDevices.removeStartingPoint': {
      args: z.tuple([z.string().min(1).max(200), z.enum(['ios', 'android'])]),
      run: async (projectId: string, platform: 'ios' | 'android') => {
        if (!testDevices) throw new Error('Test devices are unavailable on this host.')
        await testDevices.removeStartingPoint(projectId, platform)
        testDevices.statusChanged()
      },
    },
    'testDevices.setUp': {
      args: z.tuple([]),
      run: async () => {
        if (!testDevices) throw new Error('Test devices are unavailable on this host.')
        if (settingUp) throw new Error('Setup is already running.')
        settingUp = true
        try {
          await testDevices.setUp()
        } finally {
          settingUp = false
          testDevices.statusChanged()
        }
      },
    },
    'testDevices.update': { args: z.tuple([]), run: () => pairUpdates().update(true) },
    'testDevices.setAutoUpdate': {
      args: z.tuple([z.boolean()]),
      run: (enabled: boolean) => {
        const updates = pairUpdates()
        workspace.setAppState('test-devices:autoUpdate', enabled)
        if (enabled) updates.start(0)
        testDevices?.statusChanged()
      },
    },
    'testDevices.rollBack': { args: z.tuple([]), run: () => pairUpdates().rollBack() },
    'computer.status': {
      args: z.tuple([]),
      run: async () => ({
        appPermissions: await ocuPermissions(),
        runtime: computer ? computer.status() : ({ available: false, reason: 'unsupported' } as const),
        apps: computer?.backend instanceof ComputerRouter ? computer.backend.appStatus() : null,
        // The host's own Keep awake setting decides whether it can sleep while an agent works on it.
        keepAwake: awake.status().active,
        globalPointer: workspace.getAppState<boolean>('computer:globalPointer', false) === true,
        appVersion: ocuUpdateStatus().installedVersion ?? undefined,
        appUpdate: updates?.status() ?? ocuUpdateStatus(),
      }),
    },
    // Lets drags in an app move windows and select text by using the real pointer. Off unless the owner turns it on.
    'computer.setGlobalPointer': {
      args: z.tuple([z.boolean()]),
      run: (value: boolean) => {
        admin()
        workspace.setAppState('computer:globalPointer', value)
      },
    },
    // Working through a locked screen installs macOS sign-in components, so it is started on the host itself; any device
    // that may change settings can turn it off, and a paired owner device sees whether it is on.
    'computer.lockedUse': { args: z.tuple([]), run: () => (owner(), lockedUse.status()) },
    'computer.lockedUseEnable': { args: z.tuple([]), run: () => (atHost(), lockedUse.enable()) },
    'computer.lockedUseDisable': { args: z.tuple([]), run: () => (admin(), lockedUse.disable()) },
    'computer.installApps': {
      args: z.tuple([]),
      run: async () => {
        const update = updates?.status()
        if (updates && (update?.updateAvailable || update?.waitingVersion) && update.automatic !== undefined) {
          // macOS shows its prompts on the host itself; any other update asks for nothing there.
          if (update.approval) atHost()
          else admin()
          await updates.update(true)
          if ((await ocuPermissions())?.allGranted === false && host.callerIsLocal?.()) await setupOcu()
          return { version: ocuUpdateStatus().installedVersion ?? update.supportedVersion }
        }
        atHost()
        if (installingApps) throw new Error('Open Computer Use installation is already running.')
        if (workspace.listTaskBasics().some((task) => computer?.session(task.id)))
          throw new Error('Stop computer use in every thread before updating.')
        if (process.env.RAMU_OCU_PATH)
          throw new Error('This host uses a custom Open Computer Use path. Update it on the owning host.')
        installingApps = true
        try {
          if (computer?.backend instanceof ComputerRouter) await computer.backend.closeApps()
          const version = await installOcu()
          await setupOcu()
          return { version }
        } finally {
          installingApps = false
          // Closing the old release also stopped Ramu keeping it ready for the lock screen.
          computer?.backend.warm?.()
        }
      },
    },
    'computer.setAppAutoUpdate': {
      args: z.tuple([z.boolean()]),
      run: (enabled: boolean) => {
        admin()
        workspace.setAppState('computer:appAutoUpdate', enabled)
        if (enabled) updates?.start(0)
        host.send('settings:changed', loadPreferences())
      },
    },
    'computer.rollBackApps': {
      args: z.tuple([]),
      run: async () => {
        admin()
        if (!updates) throw new Error('Update this host for computer use.')
        await updates.rollBack()
        return { version: ocuUpdateStatus().installedVersion ?? '' }
      },
    },
    'computer.openSetup': {
      args: z.tuple([]),
      run: async () => {
        atHost()
        await setupOcu()
      },
    },
    'computer.resetDefaults': {
      args: z.tuple([]),
      run: async () => {
        const service = admin()
        workspace.setAppState('computer:globalPointer', false)
        workspace.setAppState('computer:appAutoUpdate', true)
        for (const task of workspace.listTaskBasics()) service.revoke(task.id)
        const locked = await lockedUse.status()
        if (locked.enabled) await lockedUse.disable()
      },
    },
    'computer.apps': {
      args: z.tuple([]),
      run: async () => {
        const service = owner()
        return service.backend instanceof ComputerRouter ? service.backend.listApps() : []
      },
    },
    'computer.grant': {
      args: z.tuple([
        id,
        z.object({
          observe: z.boolean(),
          input: z.boolean(),
          app: z.string().min(1).max(200).optional(),
        }),
      ]),
      run: async (threadId: string, scope: { observe: boolean; input: boolean; app?: string }) => {
        const service = owner()
        if (installingApps || updates?.swapping) throw new Error('Wait for the Open Computer Use update to finish.')
        const backend = service.backend
        let target = MAIN_DISPLAY
        if (scope.app !== undefined) {
          if (!(backend instanceof ComputerRouter)) throw new Error('This host cannot limit access to one app.')
          const status = backend.appStatus()
          if (!status.available) throw new Error(status.detail ?? 'App control is not available on this computer.')
          // Only an app that is running or recently used can be granted, never an arbitrary string.
          const known = await backend.listApps()
          if (!known.includes(scope.app)) throw new Error(`${scope.app} is not a running or recently used app.`)
          target = { id: `app:${scope.app}`, kind: 'app', name: scope.app }
        } else {
          const status = backend.status()
          if (!status.available) throw new Error(status.detail ?? 'Computer use is not available on this computer.')
        }
        owner()
        if (installingApps || updates?.swapping) throw new Error('Computer access changed. Choose the target again.')
        if (!workspace.getAppState<boolean>('computer:used', false)) {
          workspace.setAppState('computer:used', true)
          backend.warm?.()
        }
        service.grant(thread(threadId), { target, observe: scope.observe, input: scope.input && scope.observe })
        return summary(threadId)
      },
    },
    'computer.revoke': {
      args: z.tuple([id]),
      run: (screen: string) => {
        owner()
        const { service, threadId } = screens().find(thread(screen))
        service.revoke(threadId)
        // Stop on a test device gives it back; otherwise it would stay booted with nothing left to show it.
        if (service === testDeviceScreens) void testDevices?.releaseThread(threadId)
      },
    },
    'computer.sessions': {
      args: z.tuple([]),
      run: () =>
        [...new Set([...owner().sessionThreads(), ...(testDeviceScreens?.sessionThreads() ?? [])])].flatMap(
          (threadId) => {
            try {
              thread(threadId)
              const computerToo = ready().session(threadId)
              const testDevice = computerToo ? summary(testDeviceScreen(threadId)) : null
              return [{ threadId, ...summary(threadId)!, ...(testDevice ? { testDevice } : {}) }]
            } catch {
              return []
            }
          },
        ),
    },
    'computer.session': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        screens().session(thread(threadId))?.seen(device())
        return summary(threadId)
      },
    },
    'computer.takeControl': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        viewer(threadId).takeControl(device())
        return summary(threadId)
      },
    },
    // A viewer can ask the device in control instead of taking control; that device answers.
    'computer.requestHandoff': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        viewer(threadId).requestHandoff(device())
        return summary(threadId)
      },
    },
    'computer.approveHandoff': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        const session = viewer(threadId)
        const requester = session.handoffRequest
        if (requester && requester !== 'local' && !host.browserGrantEligible?.(requester))
          throw new Error('That device is no longer allowed to control this computer.')
        session.approveHandoff(device())
        return summary(threadId)
      },
    },
    'computer.declineHandoff': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        viewer(threadId).declineHandoff(device())
        return summary(threadId)
      },
    },
    'computer.giveToAgent': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        const session = viewer(threadId)
        // A viewer that closes says this too. Only a person's control is theirs to give: whoever only watched changes
        // nothing for the agent at work.
        if (session.state.controller.kind !== 'human') return summary(threadId)
        // The run is the thread's live agent session, never a value the caller supplies. One that is not at work gets
        // nothing, or the screen would stay its with nobody using it.
        const run = agents
          .list(threadOfScreen(threadId))
          .findLast((entry) => ['starting', 'running', 'needs-input'].includes(entry.state))
        session.giveToAgent(device(), run?.id ?? null)
        return summary(threadId)
      },
    },
    'computer.stop': {
      args: z.tuple([id]),
      run: (threadId: string) => {
        const session = viewer(threadId)
        for (const run of agents.list(threadOfScreen(threadId))) session.stop(run.id)
        session.controllerDisconnected(device(), true)
        return summary(threadId)
      },
    },
    'computer.frame': {
      // `since` is the hash of the frame the viewer already shows. The host captures in the background while anyone
      // watches, and this request returns the moment the screen changes (or after a short wait with no image), so an
      // idle screen costs a few bytes. Every request is authorized on its own.
      args: z.union([z.tuple([id]), z.tuple([id, z.string().max(80)])]),
      run: async (threadId: string, since?: string) => {
        const session = viewer(threadId)
        const { capture, hash, ...meta } = await session
          .view(since, since ? FRAME_WAIT_MS : 0)
          .catch((error: unknown) => Promise.reject(forViewer(error, 'frame')))
        if (since === hash) return { ...meta, hash, unchanged: true as const }
        return { ...meta, hash, mimeType: capture.mimeType, data: capture.data }
      },
    },
    // Smooth video of the main display: the viewer's offer comes in, this host's answer goes back, and the stream is the
    // shared hardware H.264 encode. Other targets, and viewers that cannot decode it, use the image frames above.
    'computer.rtcOffer': {
      args: z.tuple([id, z.string().min(20).max(60_000)]),
      run: async (threadId: string, offer: string) => {
        if (!video) throw new Error('Update this host for video.')
        const session = viewer(threadId)
        // A test device streams its own screen from Simlock; the thread's device is the one it holds. The stream keeps
        // the device's own name, so it ends with the device rather than carrying on as the thread's computer.
        const { service, threadId: taskId, screen } = screens().find(threadId)
        if (service === testDeviceScreens && testDevices) {
          const answer = await video.answer(screen, device(), offer, testDevices.video(taskId))
          testDevices.useVideoScale(taskId, answer.scale)
          return answer
        }
        if (session.runtime.id !== 'local') throw new Error('Video is available for this computer. Use image frames.')
        if (session.target.kind === 'display') {
          const answer = await video.answer(threadId, device(), offer)
          // Input from this viewer is in the video's pixels; map them to screen points at the video's own scale.
          ready().backend.useScale?.(answer.scale)
          return answer
        }
        // An app's window streams while the Mac is unlocked. Behind the lock only Open Computer Use's snapshots see it.
        if (await ready().backend.locked?.()) throw new Error('This Mac is locked, so the app is shown as snapshots.')
        // Sized to the app's snapshots, so a point in the video is the same point for Open Computer Use's input.
        const { width, height } = await session.view()
        return video.answer(threadId, device(), offer, { kind: 'window', app: session.target.name, width, height })
      },
    },
    'computer.rtcKeyFrame': {
      args: z.tuple([id, z.string().uuid()]),
      run: (threadId: string, peerId: string) => {
        viewer(threadId)
        video?.keyFrame(peerId, device())
      },
    },
    'computer.rtcClose': {
      args: z.tuple([id, z.string().uuid()]),
      run: (_threadId: string, peerId: string) => video?.closeFor(peerId, device()),
    },
    'computer.input': {
      args: z.tuple([id, z.number().int().min(0), z.number(), action]),
      // The frame time stays in the call for clients that send it; input is no longer refused for an old picture.
      run: (threadId: string, generation: number, _capturedAt: number, input: ComputerAction) =>
        viewer(threadId).humanInput(device(), generation, input),
    },
    'computer.rotate': {
      args: z.tuple([id, z.number().int().min(0), z.enum(TEST_DEVICE_ORIENTATIONS)]),
      run: async (threadId: string, generation: number, orientation: TestDeviceOrientation) => {
        const session = viewer(threadId)
        if (!testDevices || !isTestDevice(session.runtime.id)) throw new Error('Only a test device can be turned.')
        await session.humanDoes(device(), generation, () => testDevices.rotate(threadOfScreen(threadId), orientation))
      },
    },
    'computer.focus': {
      args: z.tuple([id]),
      run: (threadId: string) => viewer(threadId).focusedField(device()),
    },
    'computer.disconnect': {
      args: z.tuple([id]),
      run: (threadId: string) => viewer(threadId).controllerDisconnected(device(), true),
    },
  }
}
