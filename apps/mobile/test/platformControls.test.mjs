import { posix } from 'node:path'
import { runsBy } from '../src/runtime/groupRuns.ts'
import * as hostConnection from '../src/runtime/hostConnection.ts'
import * as toolActivity from '../../../packages/shared/src/chat/toolActivity.ts'
import * as toolPictures from '../../../packages/shared/src/chat/toolPictures.ts'
import * as toolLog from '../../../packages/shared/src/chat/toolLog.ts'
import * as openFolds from '../../../packages/shared/src/chat/openFolds.ts'
import * as sharedReadText from '../../../packages/shared/src/chat/readText.ts'
import * as questions from '../../../packages/shared/src/chat/questions.ts'
import * as resolvedApprovals from '../../../packages/shared/src/chat/resolvedApprovals.ts'
import * as resolvedRequests from '../../../packages/shared/src/chat/resolvedRequests.ts'
import * as noticeRouting from '../../../packages/shared/src/chat/noticeRouting.ts'
import * as questionOptions from '../../../packages/shared/src/questionOptions.ts'
import * as rowSharing from '../src/runtime/shareRows.ts'
import * as threadCopyStorage from '../src/storage/threadCopies.ts'
import * as recentThreads from '../src/runtime/recentThreads.ts'
import * as sendJournal from '../src/runtime/sendJournal.ts'
import * as profileSave from '../src/runtime/profileSave.ts'
import * as agentTasksModule from '../../../packages/shared/src/chat/agentTasks.ts'
import * as sharedOutbox from '../../../packages/shared/src/outbox.ts'
import { appModule, sharedModule as realSharedModule } from './tsModule.mjs'
import * as newChatHosts from '../src/runtime/newChatHost.ts'
import * as turnsModule from '../src/runtime/turns.ts'
import * as workRow from '../../../packages/shared/src/chat/workRow.ts'
import * as helperPresentation from '../../../packages/shared/src/chat/helperPresentation.ts'
import * as terminalExit from '../../../packages/shared/src/terminalExit.ts'
import * as asideMarks from '../../../packages/shared/src/chat/asideMark.ts'
import * as threadDone from '../../../packages/shared/src/chat/threadDone.ts'
import * as shownSteps from '../../../packages/shared/src/chat/shownSteps.ts'
import * as turnHeadline from '../../../packages/shared/src/chat/turnHeadline.ts'
import * as turnPauses from '../../../packages/shared/src/chat/turnPauses.ts'
import * as pickedFiles from '../src/runtime/pickedFiles.ts'
import * as modelPick from '../src/runtime/modelPick.ts'
import * as hostWatches from '../src/runtime/hostWatches.ts'
import * as threadOpening from '../src/runtime/threadOpening.ts'
import * as threadsSync from '../src/runtime/threadsSync.ts'
import * as sideChat from '../src/runtime/sideChat.ts'
import * as scrollSurface from '../src/runtime/scrollSurface.ts'
import * as revealOffset from '../src/runtime/revealOffset.ts'
import * as fileFind from '../src/runtime/fileFind.ts'
import * as mobileTranscript from '../src/runtime/transcript.ts'
import * as chatViewport from '../src/runtime/chatViewport.ts'
import * as transcriptChanges from '../src/runtime/transcriptChanges.ts'
import * as phoneBehavior from '../src/runtime/busyMode.ts'
import * as sharedFields from '../../../packages/shared/src/sharedFields.ts'
import * as preferenceScopes from '../../../packages/shared/src/preferenceScopes.ts'
import * as chatPresentation from '../../../packages/shared/src/chat/presentation.ts'
import * as browserViewerState from '../src/runtime/browserViewerState.ts'
import * as browserBridge from '../../../packages/shared/src/browserBridge.ts'
import * as remoteKeyboard from '../src/runtime/remoteKeyboard.ts'
import * as computerGestures from '../src/runtime/computerGestures.ts'
import * as sharedViewerAccess from '../../../packages/shared/src/viewerAccess.ts'
import * as viewerAccess from '../src/runtime/viewerAccess.ts'
import * as routineModel from '../src/runtime/routineModel.ts'
import * as routineTriggers from '../../../packages/shared/src/routineTriggers.ts'
import * as routineStarts from '../../../packages/shared/src/routineStarts.ts'
import * as branchActions from '../src/runtime/branchActions.ts'
import * as navigation from '../src/runtime/navigation.ts'
import * as usageAcrossHosts from '../../../packages/shared/src/usageAcrossHosts.ts'
import * as places from '../src/runtime/places.ts'
import * as workThreads from '../../../packages/shared/src/workThreads.ts'
import * as startMark from '../../../packages/shared/src/startMark.ts'
import * as modelChoice from '../../../packages/shared/src/chat/modelChoice.ts'
import * as modelLabels from '../../../packages/shared/src/providers/modelLabel.ts'
import * as providerNames from '../../../packages/shared/src/providers/providers.ts'
import * as matchWords from '../../../packages/shared/src/search/matchWords.ts'
import { test } from 'node:test'
import { messageActionEntries, hasMoreMessageActions } from '../../../packages/shared/src/chat/messageActions.ts'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as settingsModel from '../src/runtime/settingsModel.ts'
import * as settingsCompatibility from '../../../packages/shared/src/settingsCompatibility.ts'
import * as taskRemoval from '../../../packages/shared/src/chat/taskRemoval.ts'
import * as servers from '../../../packages/shared/src/servers.ts'
import * as runningWork from '../../../packages/shared/src/chat/runningWork.ts'
import * as backgroundCommands from '../../../packages/shared/src/chat/backgroundCommands.ts'
import * as terminalOutput from '../../../packages/shared/src/workspace/terminalOutput.ts'
import * as mcpConnector from '../../../packages/shared/src/mcp.ts'
import * as customizeRules from '../src/runtime/customize.ts'
import * as terminalKeys from '../src/runtime/terminalKeys.ts'
import * as workspaceDefaults from '../../../packages/shared/src/workspaceDefaults.ts'
import * as workspaceChoices from '../src/runtime/workspaces.ts'
import * as explorerScopes from '../../../packages/shared/src/workspace/explorer.ts'
import * as explorerNavigation from '../src/runtime/explorerNavigation.ts'
import * as routingDraft from '../src/runtime/routingDraft.ts'
import * as otherHostTargets from '../src/runtime/otherHostTargets.ts'
import * as correlation from '../src/runtime/correlationId.ts'
import * as browserLinks from '../../../packages/shared/src/browserLinks.ts'
import * as explorerDrafts from '../src/runtime/composerDrafts.ts'
import * as routingChoices from '../src/runtime/routingChoices.ts'
import * as localCommitStorage from '../src/storage/localCommit.ts'
import * as fileContextKeys from '../../../packages/shared/src/chat/fileContext.ts'
import * as formatSizes from '../../../packages/shared/src/formatSize.ts'
import * as replyPreviews from '../../../packages/shared/src/chat/replyPreview.ts'
import * as composerTriggers from '../../../packages/shared/src/chat/composerTrigger.ts'
import * as agentDraftModel from '../../../packages/shared/src/workspace/agentDefaults.ts'
import * as controlStatus from '../../../packages/shared/src/control/status.ts'
import * as phoneScale from '../src/theme/scale.ts'
import * as hostSubscription from '../src/runtime/hostSubscription.ts'
// Done threads read the shared lifecycle rules, whose imports Node cannot resolve alone.
const threadGroups = appModule('runtime/threadGroups')
const offlineHosts = sharedModule('offlineHosts')
const transcriptFolds = appModule('runtime/openFolds')

const require = createRequire(import.meta.url)
const palette = new Proxy({}, { get: (_, key) => String(key) })
const theme = {
  ...phoneScale,
  useTheme: () => ({ c: palette, scheme: 'light', textSize: 'normal' }),
  TEXT_SCALE: { normal: 1 },
  ROW_FONT_LIMIT: 1.3,
  useRowHeight: (base) => base,
  font: phoneScale.typeScale,
}
const components = new Proxy({}, { get: (_, key) => String(key) })
const Toolbar = Object.assign(() => {}, {
  SearchBarSlot: 'NativeSearchSlot',
  Button: 'ToolbarButton',
  Menu: 'ToolbarMenu',
  MenuAction: 'ToolbarMenuAction',
  View: 'ToolbarView',
})
const Stack = { SearchBar: 'NativeSearch', Screen: 'StackScreen', Toolbar }

// Render the actual TSX at the native boundary, without needing a device for event regressions.
/** Selecting threads is off: rows and the Threads screen render as they do outside Select. */
const threadSelectionStub = {
  threadSelection: { start() {}, toggle() {}, keep() {}, clear() {} },
  useThreadSelection: () => ({ on: false, ids: new Set() }),
}

const english = (text, values = {}) =>
  text.replace(/\{(\w+)\}/g, (placeholder, key) => (key in values ? String(values[key]) : placeholder))

/** A mocked store reads the same through every hook the real one offers. */
const storeHooks = (mock) => {
  // One getter, as the real store's is: effects that depend on it run once.
  const latest = () => mock.useStore()
  return mock?.useStore
    ? {
        useStoreValue: (select) => select(mock.useStore()),
        useStoreFields: (select) => select(mock.useStore()),
        useLatestStore: () => latest,
        useAppLanguage: () => mock.useStore().language ?? 'en',
        ...mock,
      }
    : mock
}

/** The test's React for a row's open state; a context it stands in for with something else holds no such state. */
const openRowsReact = (react) => ({
  ...require('react'),
  ...react,
  useContext: (context) => {
    const value = react.useContext?.(context)
    return value instanceof openFolds.OpenMemory ? value : typeof value === 'string' ? value : null
  },
})

/** The shared rules a skill's helper settings and `@` suggestions read, used as they are. */
const helperModules = {
  '@ramu/shared/chat/modelChoice': modelChoice,
  get '@ramu/shared/chat/skillHelper'() {
    return load('../../../packages/shared/src/chat/skillHelper.ts', 'ios', {
      '@ramu/shared/chat/modelChoice': modelChoice,
      '@ramu/shared/chat/helperPresentation': helperPresentation,
    })
  },
  '@ramu/shared/providers/modelLabel': modelLabels,
  '@ramu/shared/providers/providers': providerNames,
  '@ramu/shared/search/matchWords': matchWords,
}
/** The offline line as its pages see it; its own test below draws the real one. */
/** Every host these screens name has answered or is away; one being connected to has its own tests. */
const unreachable = {
  HostUnreachable: 'HostUnreachable',
  OfflineNote: 'T',
  useHostConnecting: () => false,
}
const offlineLine = {
  OfflineHostsLine: 'OfflineHostsLine',
  OfflineMark: 'OfflineMark',
  useOfflineEmpty: ({ hosts, away, saved }) => {
    const offline = hosts.filter((host) => away.has(host.id)).map((host) => ({ ...host, saved: saved(host.id) }))
    const notice = offlineHosts.offlineNotice(offline, hosts.length, english)
    return notice?.kind === 'empty' ? { type: 'Nothing', key: null, props: { title: notice.title } } : null
  },
}
/** What the send hook has a list do at its end. */
const FOLLOW = { animated: false }

function load(file, os, given = {}, globals = {}) {
  const overrides = Object.fromEntries(
    Object.entries(given).map(([id, mock]) => [
      id,
      id.endsWith('runtime/store') || id === './store' ? storeHooks(mock) : mock,
    ]),
  )
  const module = { exports: {} }
  let startsOnTheirWay
  const native = {
    ...components,
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    View: 'View',
    ActivityIndicator: 'ActivityIndicator',
    ScrollView: 'ScrollView',
    KeyboardAvoidingView: 'KeyboardAvoidingView',
    Modal: 'Modal',
    Keyboard: { dismiss() {}, addListener: () => ({ remove() {} }) },
    Image: 'Image',
    Pressable: 'Pressable',
    Text: 'Text',
    TextInput: 'TextInput',
    Platform: { OS: os, select: (values) => values[os] ?? values.default },
    UIManager: { hasViewManagerConfig: () => false },
    StyleSheet: {
      create: (styles) => styles,
      flatten: (styles) => Object.assign({}, ...[styles].flat(Infinity).filter(Boolean)),
    },
  }
  const routerOf = () => overrides['expo-router'] ?? mocks['expo-router']
  // Nothing is on screen here, so what waits for a sheet to leave runs at once; a test that holds its own timers
  // releases it with them. test/presentation.test.mjs covers the waiting.
  const presentation = {
    afterDismissals: (run) => (globals.setTimeout ? void globals.setTimeout(run, 0) : run(), () => {}),
    whenUncovered: (run) => (run(), () => {}),
    presentSurface: () => ({ closing() {}, dismissed() {} }),
    closeSurfaces() {},
  }
  // A list's first rows, with no Show more; the hook has its own test below.
  const firstRows = { usePaged: (items, size = 50) => ({ shown: items.slice(0, size), more: null }) }
  // What a ⋯ button offers, readable from the button on iOS and from its sheet elsewhere.
  const headerActions = {
    menuOf: (actions) =>
      Array.from(actions, ({ label, symbol, onPress, danger, disabled }) => ({
        label,
        icon: symbol,
        onPress,
        ...(danger ? { destructive: true } : {}),
        ...(disabled ? { disabled } : {}),
      })),
    HeaderActionsSheet: 'HeaderActionsSheet',
  }
  const sourceKinds = {
    SOURCE_KINDS: { connector: { icon: 'Plug', label: 'Connector' }, skill: { icon: 'Sparkles', label: 'Skill' } },
  }
  const mocks = {
    './HeaderActions': headerActions,
    '../components/HeaderActions': headerActions,
    '../../../components/HeaderActions': headerActions,
    './ViewAll': { ViewAll: 'ViewAll' },
    './sourceKinds': sourceKinds,
    '../../../components/sourceKinds': sourceKinds,
    '@ramu/shared/control/status': controlStatus,
    // Drawn in test/browserViewerControl.test.mjs; a viewer hands it what to say.
    './ControlBar': { ControlBar: 'ControlBar', useControlNudge: () => [false, () => {}] },
    '../runtime/useDelayedStatus': { useDelayedStatus: (_key, value) => value },
    // Rows here are in no list to measure them.
    './useRowResize': { useRowResize() {} },
    './useAskOnScreen': { useAskOnScreen() {} },
    '../runtime/questionForm': {
      useQuestionOnCard: () => ({ open: false, setOpen() {} }),
      useQuestionCardAsked() {},
      openQuestionCard() {},
      answerInThread() {},
    },
    '../runtime/scrollSurface': scrollSurface,
    // What a closing sheet keeps is drawn by React in test/sheetSlot.test.mjs.
    './SheetSlot': {
      KEEP_CLOSED_SHEET_MS: 700,
      SheetSlot: ({ children }) => children,
      useSheetContent: (props) => props,
    },
    '../runtime/presentation': presentation,
    '../../../runtime/presentation': presentation,
    '../../../../runtime/presentation': presentation,
    '../runtime/usePresentation': { usePresentation: () => () => {} },
    '../runtime/revealOffset': revealOffset,
    '../runtime/fileFind': fileFind,
    '../../../runtime/revealOffset': revealOffset,
    '../runtime/turns': turnsModule,
    '@ramu/shared/chat/helperPresentation': helperPresentation,
    '@ramu/shared/workspace/fileLinks': realSharedModule('workspace/fileLinks'),
    '@ramu/shared/identities': realSharedModule('identities'),
    '@ramu/shared/projectFolder': realSharedModule('projectFolder'),
    '@ramu/shared/terminalExit': terminalExit,
    '@ramu/shared/chat/toolPictures': toolPictures,
    '@ramu/shared/chat/toolLog': toolLog,
    '@ramu/shared/chat/openFolds': openFolds,
    '@ramu/shared/chat/questions': questions,
    '@ramu/shared/chat/resolvedApprovals': resolvedApprovals,
    '@ramu/shared/chat/resolvedRequests': resolvedRequests,
    '@ramu/shared/chat/noticeRouting': noticeRouting,
    '@ramu/shared/questionOptions': questionOptions,
    '@ramu/shared/chat/answerRow': realSharedModule('chat/answerRow.ts'),
    '../runtime/useReadingScale': { useReadingScale: () => 1 },
    '../runtime/shareRows': rowSharing,
    '../runtime/useMinute': { useMinute: () => 0 },
    './OfflineHosts': offlineLine,
    './HostUnreachable': unreachable,
    '../components/HostUnreachable': unreachable,
    '../../components/HostUnreachable': unreachable,
    '../../../components/HostUnreachable': unreachable,
    '../components/OfflineHosts': offlineLine,
    '@ramu/shared/offlineHosts': offlineHosts,
    // Screens with no command to move; the hook and the button have their own tests below.
    '../runtime/useMoveCommand': { useMoveCommand: () => undefined },
    './usePaged': firstRows,
    '../components/usePaged': firstRows,
    './QuietLink': { QuietLink: function QuietLink() {} },
    './TranscriptRow': new Proxy({ useQuietRow: () => 32 }, { get: (own, key) => own[key] ?? String(key) }),
    '@ramu/shared/approvalCard': realSharedModule('approvalCard'),
    '@ramu/shared/providers/hostCatalogs': realSharedModule('providers/hostCatalogs'),
    '@ramu/shared/chat/workRow': workRow,
    '@ramu/shared/chat/asideMark': asideMarks,
    '@ramu/shared/chat/threadDone': threadDone,
    '@ramu/shared/chat/shownSteps': shownSteps,
    '@ramu/shared/chat/turnHeadline': turnHeadline,
    '@ramu/shared/chat/turnPauses': turnPauses,
    // A thread with no aside yet; the hook itself reads the host, which these screens' tests stand in for.
    '../../../runtime/useThreadAsides': { useThreadAsides: () => ({ asides: [], load: async () => [] }) },
    // These screens' tests look at what is drawn; test/sideSendScroll.test.mjs covers where a send takes the list.
    '../../../components/sendScroll': {
      FOLLOW_END_THRESHOLD: 0.02,
      useSendScroll: () => ({ toEnd() {}, boxShrinks: () => 0, follow: FOLLOW }),
    },
    '../runtime/threadGroups': threadGroups,
    '../runtime/threadSort': appModule('runtime/threadSort'),
    '../runtime/waitingOutbox': appModule('runtime/waitingOutbox'),
    '../runtime/useSendsLasting': { useSendsLasting: () => 0 },
    '@ramu/shared/chat/waitingSend': realSharedModule('chat/waitingSend'),
    '../runtime/rowGoal': appModule('runtime/rowGoal'),
    '../runtime/openFolds': transcriptFolds,
    '../../../runtime/openFolds': transcriptFolds,
    './openFolds': transcriptFolds,
    '../runtime/textClamp': appModule('runtime/textClamp'),
    '../runtime/messageField': appModule('runtime/messageField'),
    '../runtime/chipRow': appModule('runtime/chipRow'),
    '../runtime/threadProjects': appModule('runtime/threadProjects'),
    '../runtime/motionPhysics': appModule('runtime/motionPhysics'),
    '../runtime/frameSound': appModule('runtime/frameSound'),
    '../runtime/useRightSwipe': { BACK_EDGE: 24, useRightSwipe: () => 'row' },
    // A phone-width view: no gutter, content styles pass through.
    './ReadableColumn': {
      useReadableColumn: () => ({ gutter: 0, onLayout() {}, contentContainerStyle: (style) => style }),
      ReadableColumn: 'ReadableColumn',
      ReadableScrollView: 'ScrollView',
    },
    // A phone: no list beside the thread, so rows push the thread and headers stay native.
    './screenCovered': { ScreenCovered: 'ScreenCovered', useScreenCovered: () => false },
    '../runtime/pickedFiles': pickedFiles,
    '../runtime/modelPick': modelPick,
    '../runtime/newChatHost': newChatHosts,
    './paneContext': {
      useThreadPicker: () => null,
      useInDetailPane: () => false,
      // Opened from the thread list, so a thread's route carries no origin.
      useOpenThread: () => (id) => routerOf().useRouter().push({ pathname: '/chat/[id]', params: { id } }),
      ThreadOrigin: { Provider: 'ThreadOrigin' },
    },
    './transcript': mobileTranscript,
    './chatViewport': chatViewport,
    './transcriptChanges': transcriptChanges,
    'react-native': native,
    '@ramu/shared/i18n': {
      translate: (_language, text, params = {}) =>
        text.replace(/\{(\w+)\}/g, (_, key) => String(params[key] ?? `{${key}}`)),
    },
    'expo-router': {
      Stack,
      useLocalSearchParams: () => ({}),
      useRouter: () => ({ push() {}, canGoBack: () => true }),
      useFocusEffect() {},
    },
    'lucide-react-native': components,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    'react-native-screens/experimental': {},
    '../runtime/useDictation': {
      useVoiceSettings: () => [{}],
      useVoiceCapability: () => ({}),
      useMicControl: () => ({ kind: 'hidden' }),
      useDictation: () => ({ snapshot: { state: { phase: 'idle' } }, session: { cancel() {} } }),
    },
    '@ramu/shared/voice/dictation': { dictationBusy: () => false },
    '@ramu/shared/sharedFields': { sharedValue: () => undefined },
    '@ramu/shared/needsYou': { needsYouBlocker: () => null },
    '../runtime/busyMode': {
      BUSY_MODE_DEVICE_KEY: 'pref-device:queueWhileBusy',
      resolveBusyMode: () => ({ mode: 'steer', source: 'default' }),
    },
    '../runtime/computerUse': { useComputerUse: () => ({ screens: [], refresh() {} }) },
    './AttachmentTextSheet': { AttachmentTextSheet: 'AttachmentTextSheet' },
    // The system paste needs the native module; the composer's other behaviour does not.
    '../runtime/paste': { usePastedFiles() {} },
    '../runtime/hardwareKeys': { useHardwareSendKeys() {} },
    '../runtime/threadSelection': threadSelectionStub,
    './BulkThreadActions': { useBulkThreadActions: () => ({ writable: () => false }) },
    'expo-glass-effect': {
      isGlassEffectAPIAvailable: () => true,
      isLiquidGlassAvailable: () => true,
      GlassView: 'NativeGlass',
    },
    'expo-blur': { BlurView: 'BlurView' },
    '@react-native-menu/menu': { MenuView: 'MenuView' },
    // Sheets size their hosted content to the sheet; a fixed phone width keeps their trees plain to inspect.
    './hostedWidth': { useHostedWidth: () => ({ width: 390, onLayout() {} }) },
    // The theme's kept pictures live in the phone's files; these tests draw themes without any.
    './pictures': { subscribeThemePictures: () => () => {}, themePicturesVersion: () => 0, themePicture: () => null },
    // Pictures decode through expo-image when the build has it; the trees show the one wrapper either way.
    './SmoothImage': { SmoothImage: 'SmoothImage' },
    // A file screen's picture viewer and the folder it steps through have their own tests.
    './ImageViewer': { ImagePager: 'ImagePager' },
    '../runtime/useFolderPictures': {
      useFolderPictures: ({ path }) => ({ index: 0, paths: [path], images: [], retry() {} }),
    },
    ...overrides,
  }
  mocks['react-native'] = { ...native, ...mocks['react-native'] }
  mocks['expo-router'] = {
    Stack,
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ push() {}, canGoBack: () => true }),
    useFocusEffect() {},
    useRoute: () => ({ key: 'screen' }),
    useNavigation: () => ({ getState: () => ({ routes: [{ key: 'screen' }] }), isFocused: () => true }),
    useIsFocused: () => true,
    usePreventRemove: () => () => {},
    ...mocks['expo-router'],
  }
  const code = ts.transpileModule(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: {
      esModuleInterop: false,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText
  runInNewContext(code, {
    URL,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (callback) => setTimeout(callback, 0),
    cancelAnimationFrame: clearTimeout,
    ...globals,
    exports: module.exports,
    require: (id) => {
      // Copy translated at its call site reads English in tests unless a test supplies its own.
      if (id.endsWith('/i18n') && id in mocks && !mocks[id].useSay) return { ...mocks[id], useSay: () => english }
      if (id.endsWith('/i18n') && !(id in mocks)) return { useT: () => ({}), useSay: () => english, ago: () => '' }
      if (id in mocks) return mocks[id]
      // Loaded with the same React as the component, so a row's open state lives where the test keeps its states.
      if (id === './openRows')
        return load('components/openRows.ts', os, overrides.react ? { react: openRowsReact(overrides.react) } : {})
      if (id.endsWith('/hostSubscription')) return hostSubscription
      if (id.endsWith('/runtime/deletedFolder') && !(id in mocks))
        return load('runtime/deletedFolder.ts', os, {
          '@ramu/shared/types': { NO_PROJECT: 'no-project' },
          './feedback': { failed() {} },
          './mediaCopy': { unknownCall: (error) => /Unknown method/.test(error.message) },
          './toast': mocks['../runtime/toast'],
        })
      // Read through the card's own React and store, so its answer arrives as in the app.
      if (id.endsWith('/useEarlierRead')) return { useEarlierRead: () => {} }
      if (id.endsWith('/useHostCard'))
        return load('runtime/useHostCard.ts', os, { react: overrides.react, './store': mocks['../runtime/store'] })
      // Re-reading on a host's events has its own tests (hostChanges.test.mjs).
      if (id.endsWith('/useHostChanges')) return { useHostChanges() {} }
      // A list to pick from is the plain sheet or group until it is long; its search has a test of its own.
      if (id.endsWith('/PickSheet')) return { PickSheet: 'Sheet', PickGroup: 'SheetGroup' }
      // No host in these tests has a sealing key, so requests go as they are.
      if (id === './sealedHosts') return { holdSealKey() {} }
      if (id === './phoneSealed') return { phoneSealed: { fetch: (plain) => plain } }
      if (id === '@ramu/shared/sealed') return { onOwnNetwork: () => false }
      // The app's icon module wraps the icon library; tests draw the library's stand-ins for either.
      if (/^\.{1,2}\/(?:\.\.\/)*icons$/.test(id)) return mocks['lucide-react-native']
      // Opening a referenced file navigates; tests that follow a tap supply their own opener.
      if (id.endsWith('/runtime/openFile'))
        return {
          useOpenLink: () => async () => false,
          useOpenTerminalLink: () => async () => {},
          useOpenFile: () => ({
            open() {},
            async openLink() {
              return false
            },
          }),
        }
      // An access mode's mark is drawn as a stand-in icon named for its level.
      if (id.endsWith('/AccessLevel'))
        return { accessLevelIcon: (level) => mocks['lucide-react-native'][`AccessLevel${level}`] }
      // Logins name themselves only when a host answers; tests that need names supply them.
      if (id.endsWith('/useAccountLogins')) return { useAccountLogins: () => ({}) }
      // A single login on, as for most people: no login badge, unless a test gives one.
      if (id === './LoginBadge') return { LoginBadge: 'LoginBadge', useThreadLoginBadge: () => null }
      // Login names follow the shared rules with names hidden, until a test shows them.
      if (id.endsWith('/runtime/accountNames'))
        return {
          useAccountNamesShown: () => false,
          useShowAccountNames: () => false,
          setShowAccountNames() {},
          setAccountNamesShownIn() {},
          useAccountLabel: () => () => null,
        }
      if (id === '@ramu/shared/usageAcrossHosts') return usageAcrossHosts
      if (id === '@ramu/shared/usage/planLimits' || id === '@ramu/shared/providers/loginBadge')
        return realSharedModule(id.slice('@ramu/shared/'.length))
      if (id.endsWith('/runtime/places')) return places
      if (id === '@ramu/shared/workThreads') return workThreads
      if (id === '@ramu/shared/chat/threadFold') return sharedModule('chat/threadFold')
      // A list of done threads the phone holds in full; paging them has its own test.
      if (id.endsWith('/useDoneList'))
        return {
          useDoneList: ({ threads }) => ({
            part: { rows: threads, total: threads.length, exact: true, line: null },
            missing: [],
            more() {},
          }),
        }
      // Repeated reads have tests of their own; a screen here is read only when a test asks.
      if (id === '@ramu/shared/repeat') return { repeat: () => () => {} }
      // What a project's lists hold, and how they are searched, are rules both apps share, used as they are.
      if (/^@ramu\/shared\/chat\/(workList|workPages|workViews|workContents|bulkModelChange)$/.test(id))
        return sharedModule(id.slice(13))
      if (id === '@ramu/shared/donePages' || id === '@ramu/shared/doneThreads') return sharedModule(id.slice(13))
      // The question about a thread's routines is the shared one, as the app asks it.
      if (id === '@ramu/shared/chat/threadRoutines') return sharedModule('chat/threadRoutines')
      if (id === './threadRoutines') return load('components/threadRoutines.ts', os, given, globals)
      if (id === '@ramu/shared/chat/queueActions') return sharedModule('chat/queueActions')
      if (id === '@ramu/shared/chat/toolFailure') return sharedModule('chat/toolFailure')
      // An opened call's texts have tests of their own (toolLog.test.mjs); here they are stand-ins in its box.
      if (id === './ToolLog')
        return {
          ToolBlock: 'ToolBlock',
          ToolPart: 'ToolPart',
          ShowAll: 'ShowAll',
          ToolLogSheet: 'ToolLogSheet',
          toolLogParts: ({ failed }) => [{ type: 'LogPart', props: { failed } }],
        }
      if (
        [
          '@ramu/shared/workGroups',
          '@ramu/shared/chat/threadBoard',
          '@ramu/shared/resources',
          '@ramu/shared/providers/presetOrder',
        ].includes(id)
      )
        return sharedModule(id.slice('@ramu/shared/'.length))
      // A chat row's preview line as the app builds it; the text it previews is taken as already plain.
      if (id === '@ramu/shared/chat/lastMessagePreview')
        return load(
          '../../../packages/shared/src/chat/lastMessagePreview.ts',
          os,
          {
            '../secrets': { redactSecrets: (text) => text },
            './replyPreview': { replyPreview: (text) => text },
            './visibleMessage': { visibleMessage: (text) => text },
          },
          globals,
        )
      if (id === './chat/threadLifecycle')
        return load('../../../packages/shared/src/chat/threadLifecycle.ts', os, {}, globals)
      if (id === '@ramu/shared/startMark') return startMark
      if (id === '@ramu/shared/promptLink') return load('../../../packages/shared/src/promptLink.ts', os, {}, globals)
      if (id === '@ramu/shared/types')
        return {
          DEFAULT_AGENT_SETTINGS: {
            provider: 'claude-code',
            model: '',
            effort: null,
            access: 'full',
            autoFallback: true,
          },
        }
      if (id.endsWith('/useAgentDraft'))
        return {
          useAgentDraft: (_host, _project, _key, settings) => ({
            settings,
            choice: { version: 1 },
            verify: async () => settings,
            consume() {},
            change() {},
            useHostDefault() {},
            useProjectDefault() {},
          }),
        }
      if (id === '@ramu/shared/browserLiveViewer')
        return load('../../../packages/shared/src/browserLiveViewer.ts', os, {}, globals)
      if (id === '@ramu/shared/browserLinks') return browserLinks
      if (id === '@ramu/shared/browserBridge') return browserBridge
      if (id === '@ramu/shared/closedBrowserTabs')
        return load('../../../packages/shared/src/closedBrowserTabs.ts', os, {}, globals)
      if (id === '@ramu/shared/browserViewerProblem')
        return load('../../../packages/shared/src/browserViewerProblem.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/toolActivity') return toolActivity
      // Who sent a message is a plain rule on its origin, used as it is.
      if (id === '@ramu/shared/chat/messageSender')
        return load('../../../packages/shared/src/chat/messageSender.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/trayChip')
        return load('../../../packages/shared/src/chat/trayChip.ts', os, {}, globals)
      if (id === '@ramu/shared/countBadges') return load('../../../packages/shared/src/countBadges.ts', os, {}, globals)
      if (id.endsWith('/runtime/feedback')) return load('runtime/feedback.ts', os, overrides, globals)
      // Where a diff's changes are is plain arithmetic, used as it is.
      if (id === '@ramu/shared/review/diffOverview')
        return load('../../../packages/shared/src/review/diffOverview.ts', os, {}, globals)
      if (id.endsWith('/runtime/diffStrip')) return load('runtime/diffStrip.ts', os, {}, globals)
      // The message box's chips and a sent quote's link are plain text rules, used as they are.
      if (id.endsWith('/inlineQuotes')) return load('runtime/inlineQuotes.ts', os, overrides, globals)
      if (id.endsWith('/nativeMarkdownSource')) return load('runtime/nativeMarkdownSource.ts', os, {}, globals)
      // The toasts themselves have no React Native in them, so a screen that shows one needs no stand-in.
      if (id === './toast' || id.endsWith('/runtime/toast')) return load('runtime/toast.ts', os, {}, globals)
      if (id.endsWith('/attachmentPreviews')) return load('runtime/attachmentPreviews.ts', os, {}, globals)
      if (id.endsWith('/rowOverflow')) return load('runtime/rowOverflow.ts', os, {}, globals)
      // A settled group's headline and mark, worded by the stand-in summary below.
      if (id.endsWith('/runtime/toolGroupLine')) return load('runtime/toolGroupLine.ts', os, overrides, globals)
      if (id === '@ramu/shared/chat/agentTools')
        return load('../../../packages/shared/src/chat/agentTools.ts', os, {}, globals)
      // The wording has its own tests in the shared package; here a row only needs words to draw.
      if (id === '@ramu/shared/chat/toolSummary')
        return {
          summarizeTools: (tools) => `${tools.length} calls`,
          toolRowWords: (tool) => ({ verb: '', subject: tool.summary }),
        }
      if (id === './hostWatches') return hostWatches
      if (id === './sendJournal') return sendJournal
      if (id.endsWith('/messageUploads'))
        return {
          uploadsLeft: () => [],
          uploadSources: () => undefined,
          restoreUploads: (items) => items,
          forgetUploads() {},
          arrivedAs: () => undefined,
          arrivedIds: async (ids) => ids ?? [],
        }
      if (id === './uploadFile') return {}
      if (id === './profileSave') return profileSave
      if (id === '@ramu/shared/outbox') return sharedOutbox
      if (id.endsWith('runtime/unsentDraft')) return unsentDrafts
      if (id.endsWith('runtime/asideQuestion')) return asideQuestion
      if (id === '@ramu/shared/mapBounded') return { mapBounded: (items, _limit, run) => Promise.all(items.map(run)) }
      if (id === './hostName') return load('runtime/hostName.ts', os, {}, globals)
      if (id === '@ramu/shared/hostLabel') return load('../../../packages/shared/src/hostLabel.ts', os, {}, globals)
      if (id === '@ramu/shared/networkLabel')
        return load('../../../packages/shared/src/networkLabel.ts', os, {}, globals)
      if (id === '@ramu/shared/sync/streamSync')
        return load('../../../packages/shared/src/sync/streamSync.ts', os, {}, globals)
      if (id === '@ramu/shared/transcriptChanges')
        return load('../../../packages/shared/src/transcriptChanges.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/pendingChanges')
        return load('../../../packages/shared/src/chat/pendingChanges.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/missedRows')
        return load('../../../packages/shared/src/chat/missedRows.ts', os, { './readText': sharedReadText }, globals)
      if (id === '@ramu/shared/chat/earlierWork')
        return load('../../../packages/shared/src/chat/earlierWork.ts', os, { './readText': sharedReadText }, globals)
      if (id === '@ramu/shared/doneThreads') return load('../../../packages/shared/src/doneThreads.ts', os, {}, globals)
      if (id === '@ramu/shared/workspace/scratchpad')
        return load('../../../packages/shared/src/workspace/scratchpad.ts', os, {}, globals)
      // Which archived threads a list leaves out, and the Archived page's paging, are plain rules, used as they are.
      if (id === '@ramu/shared/archivedThreads')
        return load('../../../packages/shared/src/archivedThreads.ts', os, {}, globals)
      if (id === './archivedThreads' || id.endsWith('/runtime/archivedThreads'))
        return load('runtime/archivedThreads.ts', os, overrides, globals)
      if (id === '@ramu/shared/chat/threadSettings')
        return load('../../../packages/shared/src/chat/threadSettings.ts', os, {}, globals)
      if (id === './chatPatch') return load('runtime/chatPatch.ts', os)
      if (id === './chatSettings' || id.endsWith('/runtime/chatSettings'))
        return load('runtime/chatSettings.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/routeStale')
        return load('../../../packages/shared/src/chat/routeStale.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/messagePreview')
        return load('../../../packages/shared/src/chat/messagePreview.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/composerCommands')
        return load('../../../packages/shared/src/chat/composerCommands.ts', os, {}, globals)
      if (id === '@ramu/shared/screenViewerProblem')
        return load('../../../packages/shared/src/screenViewerProblem.ts', os, {}, globals)
      // The viewer's control button and next steps are plain rules, used as they are.
      if (id.endsWith('/runtime/screenViewer')) return load('runtime/screenViewer.ts', os, {}, globals)
      if (id === '@ramu/shared/repositoryIdentity')
        return load('../../../packages/shared/src/repositoryIdentity.ts', os, {}, globals)
      if (id === '@ramu/shared/workspace/projectOrder')
        return load('../../../packages/shared/src/workspace/projectOrder.ts', os, {}, globals)
      // The project menu's archive and remove rules and the Project settings link are plain, used as they are.
      if (id.endsWith('/projectActionRuns')) return load('components/projectActionRuns.ts', os, overrides, globals)
      if (id.endsWith('/runtime/projectSettingsModel'))
        return {
          projectSettingsHref: (project) => ({ pathname: '/project-settings', params: { project: project.id } }),
        }
      if (id.endsWith('/runtime/recentThreads')) return recentThreads
      if (id.endsWith('/runtime/threadGroups')) return threadGroups
      for (const plain of ['chatBoards', 'startedSummary', 'waitingOutbox'])
        if (id.endsWith(`/runtime/${plain}`)) return appModule(`runtime/${plain}`)
      if (id === '@ramu/shared/chat/chatDates') return sharedModule('chat/chatDates')
      if (id.endsWith('/startChat')) return appModule('runtime/startChat')
      if (id.endsWith('/startedHere')) return appModule('runtime/startedHere')
      // The page or list a test draws reads it as it stands.
      if (id.endsWith('/runtime/routingStarts'))
        return (startsOnTheirWay ??= load(
          'runtime/routingStarts.ts',
          os,
          { react: { useSyncExternalStore: (_subscribe, read) => read() }, './types': { STANDALONE: 'no-project' } },
          globals,
        ))
      if (id.endsWith('/runtime/eventRows')) return appModule('runtime/eventRows')
      if (id.endsWith('/runtime/threadSort')) return appModule('runtime/threadSort')
      if (id.endsWith('/runtime/rowGoal')) return appModule('runtime/rowGoal')
      if (id.endsWith('/runtime/threadProjects')) return appModule('runtime/threadProjects')
      if (id.endsWith('/runtime/threadsSync')) return threadsSync
      if (id === '../../../runtime/sideChat') return sideChat
      if (id === '@ramu/shared/chat/presentation') return chatPresentation
      if (id === '@ramu/shared/viewerAccess') return sharedViewerAccess
      if (id.endsWith('/browserViewerState')) return browserViewerState
      if (id.endsWith('/browserPresented')) return load('runtime/browserPresented.ts', os, overrides, globals)
      if (id.endsWith('/remoteKeyboard')) return remoteKeyboard
      if (id.endsWith('/computerGestures')) return computerGestures
      // A phone: no page stands beside a list.
      if (id.endsWith('/components/paneContext')) return { useInDetailPane: () => false }
      if (id.endsWith('/AgentPointer'))
        return {
          useAgentActs: () => ({ pointer: null, doing: null }),
          AgentPointerLayer: 'AgentPointerLayer',
          AgentOutline: 'AgentOutline',
        }
      if (id.endsWith('/TapMarks')) return { useTapMarks: () => ({ mark() {}, marks: null }) }
      if (id.endsWith('/ViewerChrome'))
        return new Proxy(
          { useViewerMenu: () => ({ anchor: { current: null }, at: null, open() {}, close() {} }) },
          { get: (target, key) => (key in target ? target[key] : String(key)) },
        )
      if (id.endsWith('/viewerAccess')) return viewerAccess
      if (id.endsWith('/navigation')) return navigation
      if (id.endsWith('/screenNames')) return appModule('runtime/screenNames')
      if (id.endsWith('/composerDrafts')) return explorerDrafts
      if (id.endsWith('/runtime/newChat')) return appModule('runtime/newChat')
      if (id === '../components/ChatsSection') return { useInAppChat: () => () => undefined }
      if (id.endsWith('/routingChoices')) return routingChoices
      if (id.endsWith('/explorerNavigation')) return explorerNavigation
      if (id === '@ramu/shared/workspace/gitMarks')
        return load('../../../packages/shared/src/workspace/gitMarks.ts', os, {}, globals)
      if (id.endsWith('/routingDraft')) return routingDraft
      if (id.endsWith('/otherHostTargets')) return otherHostTargets
      if (id.endsWith('/correlationId')) return correlation
      if (id === '@ramu/shared/chat/fileContext') return fileContextKeys
      if (id === '@ramu/shared/formatSize') return formatSizes
      if (id === '@ramu/shared/chat/replyPreview' || id === './replyPreview') return replyPreviews
      // A work row's icon, title and tag are the rules both apps share, used as they are.
      if (id === '@ramu/shared/chat/workRow') return sharedModule('chat/workRow')
      if (id === '@ramu/shared/chat/thoughtLine') return sharedModule('chat/thoughtLine')
      if (id === '@ramu/shared/chat/providerWait') return sharedModule('chat/providerWait')
      if (id === '@ramu/shared/chat/composerTrigger') return composerTriggers
      // Thread and pull request chips, and the pull request stages `#` names, are plain rules, used as they are.
      if (id === '@ramu/shared/chat/linkChips') return sharedModule('chat/linkChips')
      if (id === '@ramu/shared/workspace/followTargets') return sharedModule('workspace/followTargets')
      if (id === '@ramu/shared/workspace/terminalPlaces') return sharedModule('workspace/terminalPlaces')
      if (id === '@ramu/shared/routineWaits') return sharedModule('routineWaits')
      // What kind of file a name or type is a plain rule, used as it is; the media viewers are drawn on their own.
      if (id === '@ramu/shared/mediaFile') return sharedModule('mediaFile')
      if (id.endsWith('/FileMedia')) return { FileMedia: 'FileMedia' }
      if (id === '@ramu/shared/routineDestination') return sharedModule('routineDestination')
      if (id === '@ramu/shared/routineKind') return sharedModule('routineKind')
      if (id === '@ramu/shared/routinePlace') return sharedModule('routinePlace')
      if (id === '@ramu/shared/chat/chatTargets') return sharedModule('chat/chatTargets')
      if (id === '@ramu/shared/pullRequests') return sharedModule('pullRequests')
      if (id === '@ramu/shared/pullRequestThreadWrites') return sharedModule('pullRequestThreadWrites')
      // The send guard reads the draft with the real detection rules.
      if (id === '@ramu/shared/secrets' || id === '../secrets')
        return load('../../../packages/shared/src/secrets.ts', os, {}, globals)
      // The next-message route asks the host; the composer tests run without one.
      if (id.endsWith('/ProviderRouteChip'))
        return { ProviderRouteChip: 'ProviderRouteChip', useNextRoute: () => ({ chip: null, reload() {} }) }
      if (id.endsWith('/Screen'))
        return new Proxy(
          { useScrolledUnderBar: () => ({ scrolled: false, onScroll() {} }) },
          { get: (target, key) => (key in target ? target[key] : String(key)) },
        )
      if (id.endsWith('/theme')) return theme
      // Builds without the native Markdown view, as in Expo Go: messages keep the React Native renderer and its selection.
      if (id.endsWith('/NativeMarkdown'))
        return { nativeMarkdown: false, MessageSelectionMenuContext: require('react').createContext(null) }
      // A thread's status line and origin read from the real rules; bulk thread actions only run when a test taps them.
      if (id === '@ramu/shared/chat/threadStatus' || id === './threadStatus')
        return load('../../../packages/shared/src/chat/threadStatus.ts', os, {}, globals)
      if (id === './goalHold') return load('../../../packages/shared/src/chat/goalHold.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/threadLifecycle' || id === './threadLifecycle')
        return load('../../../packages/shared/src/chat/threadLifecycle.ts', os, {}, globals)
      if (id === '@ramu/shared/chat/routineRuns')
        return load('../../../packages/shared/src/chat/routineRuns.ts', os, {}, globals)
      if (id === '@ramu/shared/workspace/threadOrigin') return { threadOriginLabel: () => 'Started by another thread' }
      if (id.endsWith('/BulkThreadActions'))
        return { useBulkThreadActions: () => ({ archive: async () => {}, markDone: async () => {} }) }
      // Chats reads which hosts keep chats from the store's settings and chat apps' kinds from their hosts; the list's
      // own rules (`chatsRows`) are tested on their own.
      if (id === './ChatsSection')
        return {
          CHATS_FOLDED_KEY: 'pref-device:chatsFolded',
          ChatsHead: 'ChatsHead',
          ChatAppHead: 'ChatAppHead',
          chatAppFoldedKey: (group) => `pref-device:chat-app-folded:${group.key}`,
          ownGroupFoldedKey: (group) => `pref-device:project-group-folded:${group.id}`,
          StartChatRow: 'StartChatRow',
          useInAppChat: () => () => undefined,
          useChannelKinds: () => () => undefined,
          // Chats unknown, so New opens New thread at once; its menu is tested with ChatsSection itself.
          useNewWork: () => {
            const router = (overrides['expo-router'] ?? mocks['expo-router']).useRouter()
            return { label: 'New thread', press: () => router.push('/new'), sheet: null, chats: true }
          },
        }
      if (id === '@ramu/shared/chat/conversations') return sharedModule('chat/conversations')
      if (id === '@ramu/shared/chat/threadMenu') return sharedModule('chat/threadMenu')
      if (id === '@ramu/shared/chat/threadNoun') return sharedModule('chat/threadNoun')
      if (id.endsWith('/clearChatAction')) return load('components/clearChatAction.ts', os, overrides, globals)
      if (id.endsWith('/runtime/clearChat')) return load('runtime/clearChat.ts', os, {}, globals)
      // Uploads on their way outlive the composer, in the real registry.
      if (id.endsWith('/pendingUploads'))
        return load('runtime/pendingUploads.ts', os, mocks.react ? { react: mocks.react } : {}, globals)
      if (id === 'react' || id === 'react/jsx-runtime') return require(id)
      return components
    },
  })
  return module.exports
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return []
  const { children, footer, actions, below } = tree.props ?? {}
  // A transcript row takes its buttons and what always shows under it as props.
  const parts =
    tree.type === 'TranscriptRow'
      ? [children, actions, below]
      : [children, footer, tree.type === 'Row' && tree.props.action]
  return [tree, ...parts.flat(Infinity).flatMap(nodes)]
}
/** A chip the row above the composer takes, as the pill it is drawn as. */
const pillOf = (chip) => (chip ? { type: 'ActivityPill', props: chip } : null)
/** Draws a chip's own Stop, a component with state of its own. */
function drawnStop(hooks, element) {
  Object.assign(hooks.react, hookHarness().react)
  return hooks.render(() => element.type(element.props))
}
function find(tree, type) {
  return nodes(tree).find((node) => node.type === type)
}

for (const os of ['ios', 'android']) {
  test(`${os} mobile browser status reads its host and opens only deliberately selected public websites`, async () => {
    const hooks = hookHarness(),
      calls = [],
      opened = []
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Laptop' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (args[1] === 'hostBrowser.status') return { available: false }
        return {
          available: true,
          tabs: [
            { id: 'public', title: 'Public', url: 'https://www.example.com', controller: 'agent' },
            { id: 'local', title: 'Local', url: 'http://localhost:3000', controller: 'agent' },
          ],
          externalURLs: ['https://www.example.com'],
        }
      },
    }
    const { BrowserActivity } = load('components/BrowserActivity.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '@ramu/shared/browserLinks': browserLinks,
      '@ramu/shared/control/status': controlStatus,
      'react-native': {
        Linking: {
          openURL: async (url) => {
            opened.push(url)
          },
        },
      },
    })
    let open = false
    const render = () =>
      hooks.render(() =>
        BrowserActivity({
          chat: { computerId: 'a', taskId: 'thread', items: [] },
          open,
          onClose: () => {
            open = false
          },
        }),
      )
    const button = (title) =>
      nodes(render()).find(
        (node) => (node.type === 'Button' || node.type?.name === 'ContentAction') && node.props.title === title,
      )
    render()
    assert.equal(calls.length, 0)
    assert.equal(button('Browser'), undefined)
    open = true
    render()
    await settle()
    assert.deepEqual(calls, [
      ['a', 'hostBrowser.status'],
      ['a', 'browser.activity', 'thread'],
    ])
    const external = nodes(render()).filter(
      (node) => node.type === 'Button' && node.props.title === 'Open in system browser',
    )
    assert.equal(external.length, 1)
    assert.deepEqual(opened, [])
    external[0].props.onPress()
    await settle()
    assert.deepEqual(opened, ['https://www.example.com'])
    assert.ok(
      nodes(render()).some(
        (node) => node.props.children === 'Open this local or private address on the computer it belongs to.',
      ),
    )
    hooks.dispose()
  })
}

test('the phone opens its host browser directly inside the menu screen', async () => {
  const hooks = hookHarness()
  const store = {
    language: 'en',
    computers: [{ id: 'a', name: 'Laptop' }],
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (_host, method) =>
      method === 'hostBrowser.status'
        ? { engine: 'auto', available: false, viewable: true }
        : { available: true, tabs: [] },
  }
  const { BrowserActivity } = load('components/BrowserActivity.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '@ramu/shared/browserLinks': browserLinks,
    '@ramu/shared/control/status': controlStatus,
  })
  const render = () =>
    hooks.render(() =>
      BrowserActivity({ chat: { computerId: 'a', taskId: 'thread', items: [] }, open: true, onClose() {} }),
    )
  render()
  await settle()
  const tree = render()
  // The browser owns one full-screen surface, without a sheet header above its own chrome.
  assert.equal(find(tree, 'ViewerScreen').props.open, true)
  assert.ok(!nodes(tree).some((node) => node.type === 'Sheet'))
  assert.equal(find(tree, 'BrowserViewer').props.hostManaged, true)
  assert.ok(!nodes(tree).some((node) => node.type === 'Button' && node.props.title === 'View host browser'))
  hooks.dispose()
})

test('the Browser pill says a page is ready for the person until the browser viewer shows', async () => {
  const hooks = hookHarness()
  const listeners = []
  const store = {
    language: 'en',
    computers: [{ id: 'a', name: 'Laptop' }],
    isOnline: () => true,
    mayUse: () => true,
    subscribe: (_host, listener) => {
      listeners.push(listener)
      return () => {}
    },
    invoke: async (_host, method) =>
      method === 'hostBrowser.status'
        ? { engine: 'auto', available: false, viewable: false }
        : { available: true, tabs: [{ id: 'tab', title: 'Result', url: 'https://example.com', controller: null }] },
  }
  const presented = load('runtime/browserPresented.ts', 'ios', { react: hooks.react })
  const given = {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../runtime/threadActivity': { deviceToolKey: () => '' },
    '../runtime/browserPresented': presented,
  }
  const { useBrowserChip, useThreadBrowserTabs } = load('components/BrowserNotice.tsx', 'ios', given)
  const { BrowserActivity } = load('components/BrowserActivity.tsx', 'ios', {
    ...given,
    '@ramu/shared/browserLinks': browserLinks,
    '@ramu/shared/control/status': controlStatus,
  })
  const call = (id, name, input = '') => ({ kind: 'tool', id, status: 'completed', source: { name }, input })
  const chat = {
    computerId: 'a',
    taskId: 'thread',
    items: [
      { kind: 'user', id: 'ask' },
      call('open', 'mcp__ramu__browser_open'),
      call('show', 'mcp__ramu__browser_present'),
    ],
  }
  let open = false
  const render = () =>
    hooks.render(() => {
      const { tabs } = useThreadBrowserTabs(chat)
      const pill = pillOf(useBrowserChip(chat, tabs, () => (open = true)))
      return { props: { children: [pill, BrowserActivity({ chat, open, onClose() {} })] } }
    })
  const pill = () => find(render(), 'ActivityPill').props
  render()
  await settle()
  // The agent presented the page: the pill wears the amber badge, with no count beside it, and stands out, until the person opens the browser from it.
  assert.equal(pill().state, 'needs-you')
  assert.equal(pill().label, 'Browser')
  assert.equal(pill().emphasis, true)
  pill().onPress()
  render()
  await settle()
  open = false
  assert.notEqual(pill().state, 'needs-you')
  // A helper's presented page reaches the phone as the host's event, not in the thread's transcript.
  for (const listener of listeners) listener('hostBrowser:present', { id: 'tab', threadId: 'other' })
  assert.notEqual(pill().state, 'needs-you')
  for (const listener of listeners) listener('hostBrowser:present', { id: 'tab', threadId: 'thread' })
  assert.equal(pill().state, 'needs-you')
  open = true
  render()
  open = false
  assert.notEqual(pill().state, 'needs-you')
  // A page opened in the foreground asks the same; one from before the person's last message does not.
  chat.items = [
    ...chat.items,
    { kind: 'user', id: 'next' },
    call('front', 'browser_open', '{"presentation":"foreground"}'),
  ]
  assert.equal(pill().state, 'needs-you')
  chat.items = [
    ...chat.items,
    { kind: 'user', id: 'later' },
    call('quiet', 'browser_open', '{"url":"https://example.com"}'),
  ]
  assert.notEqual(pill().state, 'needs-you')
  hooks.dispose()
})

test('a destination clarification keeps the composer draft instead of acknowledging a send', async () => {
  const hooks = hookHarness()
  let cleared = 0,
    sent = 0
  const store = {
    selected: 'a',
    computers: [{ id: 'a', status: 'online' }],
    projects: [],
    chats: [],
    missingMethods: {},
    appPreferences: {},
    drafts: { 'a:new:none': 'Fix login' },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: () => {
      cleared++
      return true
    },
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': {
      composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const render = () =>
    hooks.render(() =>
      Composer({
        computerId: 'a',
        draftKey: 'a:new:none',
        running: false,
        model: { provider: 'claude-code', model: 'opus' },
        onModel() {},
        onSend: async () => {
          sent++
          return false
        },
      }),
    )
  const button = nodes(render()).find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
  button.props.onPress()
  await settle()
  assert.equal(sent, 1)
  // The box empties as the message goes; a destination still to choose puts the words back for review. Held back at
  // once, they wait until the box is drawn empty: put back sooner, nothing had changed to draw, and it stayed blank.
  assert.equal(cleared, 1)
  assert.equal(store.drafts['a:new:none'], '')
  render()
  await settle()
  assert.equal(store.drafts['a:new:none'], 'Fix login')
  assert.ok(JSON.stringify(nodes(render()).map((node) => node.props?.children)).includes('Fix login'))
  hooks.dispose()
})

test("the composer's model chip carries the thread's permissions, with no chip of their own", async () => {
  const hooks = hookHarness()
  const store = {
    selected: 'a',
    language: 'en',
    computers: [{ id: 'a', status: 'online' }],
    projects: [],
    chats: [],
    missingMethods: {},
    appPreferences: {},
    drafts: {},
    isOnline: () => true,
    mayUse: () => true,
    setDraft: () => {},
    clearComposerDraft: () => true,
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': {
      composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const render = () =>
    hooks.render(() =>
      Composer({
        computerId: 'a',
        draftKey: 'a:new:none',
        running: false,
        model: { provider: 'claude-code', model: 'opus', settings: { access: 'edits' } },
        onModel: () => {},
        onSend: async () => true,
      }),
    )
  const tree = nodes(render())
  const chip = tree.find((node) => node.type?.name === 'ModelChip')
  assert.equal(chip.props.access, true)
  assert.ok(!tree.some((node) => String(node.props?.spoken ?? '').startsWith('Permissions:')))
  // The controls row stays rendered directly (no resting fold wrapper hiding Attach, ModelChip, or Send).
  assert.ok(tree.some((node) => node.type === 'IconButton' && node.props?.label === 'Attach'))
  assert.ok(!tree.some((node) => node.type?.name === 'Collapsing' || node.props?.pointerEvents === 'none'))
  hooks.dispose()
})

/** The shared pattern rules in brief: trimmed, blanks dropped, at least one pattern and none absolute. */
const sharedRules = {
  normalizeRulePaths: (patterns) => [...new Set(patterns.map((line) => line.trim()).filter(Boolean))],
  rulePathsProblem: (paths) =>
    !paths.length
      ? { message: 'Add at least one file pattern, such as src/api/**.', values: {} }
      : paths.some((pattern) => pattern.startsWith('/'))
        ? { message: '{0} must be relative to the repository, not an absolute path.', values: { 0: paths[0] } }
        : null,
}

for (const os of ['ios', 'android']) {
  test(`${os} a rule set to apply when files match saves its patterns and explains a refused one`, async () => {
    const hooks = hookHarness()
    const calls = []
    const store = {
      language: 'en',
      computers: [{ id: 'remote', access: 'owner' }],
      projects: [],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => calls.push(args),
    }
    const { RuleEditor } = load('components/RulesSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '@ramu/shared/types': { RULE_BODY_LIMIT: 8000, RULE_NAME_LIMIT: 120 },
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['codex'], providerName: (id) => id },
      '@ramu/shared/rules': sharedRules,
    })
    const rule = {
      id: 'r',
      revision: 2,
      name: 'API',
      body: 'Validate inputs.',
      projectId: null,
      providers: [],
      activation: 'paths',
      paths: ['src/api/**'],
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
    }
    const render = () => hooks.render(() => RuleEditor({ hostId: 'remote', rule, onClose() {}, onSaved() {} }))
    const all = () => nodes(render())
    const patterns = () =>
      all().find((node) => node.type === 'TextField' && node.props.accessibilityLabel === 'File patterns')
    const save = () => all().find((node) => node.type === 'Button' && node.props.title === 'Save')
    assert.equal(all().find((node) => node.type === 'Segmented').props.value, 'paths')
    assert.equal(patterns().props.value, 'src/api/**')
    patterns().props.onChangeText('/etc/**')
    assert.equal(save().props.disabled, true)
    assert.ok(
      all().some((node) => node.props.children === '/etc/** must be relative to the repository, not an absolute path.'),
    )
    patterns().props.onChangeText(' src/api/** \n\n**/*.test.ts')
    assert.equal(save().props.disabled, false)
    save().props.onPress()
    await settle()
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0][2])).paths, ['src/api/**', '**/*.test.ts'])
    all()
      .find((node) => node.type === 'Segmented')
      .props.onChange('always')
    assert.equal(patterns(), undefined)
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} rule edits retain failed text, enforce explicit scopes and save one revision on the owning host`, async () => {
    const hooks = hookHarness()
    const calls = []
    let finish,
      fail = true,
      closed = 0
    const store = {
      language: 'en',
      computers: [{ id: 'remote', access: 'owner' }],
      projects: [{ id: 'remote:p', computerId: 'remote', name: 'Project' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        await new Promise((resolve) => {
          finish = resolve
        })
        if (fail) throw Error('Concurrent edit')
      },
    }
    const { RuleEditor } = load('components/RulesSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '@ramu/shared/types': { RULE_BODY_LIMIT: 8000, RULE_NAME_LIMIT: 120 },
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['codex'], providerName: (id) => id },
      '@ramu/shared/rules': sharedRules,
    })
    const render = () =>
      hooks.render(() =>
        RuleEditor({
          hostId: 'remote',
          rule: null,
          onClose: () => {
            closed++
          },
          onSaved() {},
        }),
      )
    const button = (title) =>
      nodes(render()).find(
        (node) => (node.type === 'Button' || node.type?.name === 'ContentAction') && node.props.title === title,
      )
    const input = (label) =>
      nodes(render()).find((node) => node.type === 'TextField' && node.props.accessibilityLabel === label)
    input('Rule name').props.onChangeText('Careful changes')
    input('Rule text').props.onChangeText('Preserve user edits.')
    assert.equal(button('Save').props.disabled, true)
    button('Project').props.onPress()
    const provider = () => nodes(render()).find((node) => node.type === 'ToggleRow' && node.props.title === 'codex')
    provider().props.onChange(true)
    assert.equal(button('Save').props.disabled, false)
    provider().props.onChange(false)
    assert.equal(button('Save').props.disabled, true) // Deselecting the last provider never means all providers.
    provider().props.onChange(true)
    const save = button('Save')
    save.props.onPress()
    save.props.onPress()
    assert.equal(calls.length, 1)
    assert.equal(calls[0][0], 'remote')
    assert.equal(calls[0][1], 'rules.save')
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0][2])), {
      name: 'Careful changes',
      body: 'Preserve user edits.',
      projectId: 'p',
      providers: ['codex'],
      activation: 'always',
      paths: [],
      enabled: true,
    })
    finish()
    await settle()
    assert.equal(closed, 0)
    assert.equal(input('Rule text').props.value, 'Preserve user edits.')
    assert.ok(nodes(render()).some((node) => node.props.children === 'Error: Concurrent edit'))
    fail = false
    button('Save').props.onPress()
    finish()
    await settle()
    assert.equal(closed, 1)
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} routing metadata saves on its owner, preserves failed edits and blocks repeated saves`, async () => {
    const hooks = hookHarness()
    const calls = []
    let finish,
      closed = 0,
      fail = true
    const store = {
      language: 'en',
      computers: [{ id: 'remote', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      refresh: async () => {},
      invoke: async (...args) => {
        calls.push(args)
        await new Promise((resolve) => {
          finish = resolve
        })
        if (fail) throw new Error('Host unavailable')
      },
    }
    const { ProjectRoutingSettings } = load('components/ProjectRoutingSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
    })
    const render = () =>
      hooks.render(() =>
        ProjectRoutingSettings({
          project: { id: 'remote:project', computerId: 'remote', name: 'Store', aliases: ['Shop'] },
          onClose: () => {
            closed++
          },
        }),
      )
    const input = () =>
      nodes(render()).find(
        (node) => node.type === 'TextField' && node.props.accessibilityLabel === 'Other names, separated by commas',
      )
    const save = () => nodes(render()).find((node) => node.type === 'Button' && node.props.title === 'Save')
    input().props.onChangeText('Storefront, Payments')
    const button = save()
    button.props.onPress()
    button.props.onPress()
    assert.equal(calls.length, 1)
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), [
      'remote',
      'projects.setRouting',
      'project',
      ['Storefront', 'Payments'],
      '',
    ])
    finish()
    await settle()
    assert.equal(closed, 0)
    assert.equal(input().props.value, 'Storefront, Payments')
    assert.ok(nodes(render()).some((node) => node.props.children === 'Error: Host unavailable'))
    fail = false
    save().props.onPress()
    finish()
    await settle()
    assert.equal(closed, 1)
    hooks.dispose()
  })
}

test('What Ramu can do on the phone turns a grant on in one step, through the host settings that offer Undo, with no browser switch', () => {
  const shared = (file, given = {}) => load(`../../../packages/shared/src/${file}`, 'ios', given)
  const grants = shared('grants.ts', {
    './accessLabels': shared('accessLabels.ts'),
  })
  const saved = []
  const { GrantSettings } = load('components/GrantSettings.tsx', 'ios', {
    react: { useState: (initial) => [initial, () => {}], useCallback: (run) => run, useEffect: () => {} },
    '../runtime/store': { useStore: () => ({ invoke: async () => null }) },
    '@ramu/shared/grants': grants,
    '@ramu/shared/types': {
      DEFAULT_APP_PREFERENCES: {
        threadsStartThreads: true,
        keepAwake: false,
        defaultAccess: 'full',
      },
    },
  })
  const values = { threadsStartThreads: false }
  const host = {
    computerId: 'a',
    state: { status: 'ready' },
    read: (path) => values[path],
    set: (path, value) => saved.push([path, value]),
  }
  const tree = GrantSettings({ host, locked: false })
  const toggles = nodes(tree).filter((node) => node.type === 'ToggleRow')
  assert.ok(!toggles.some((node) => node.props.title === 'Browser control'), 'the browser follows the access mode')
  const threads = toggles.find((node) => node.props.title === 'Let threads start threads')
  assert.equal(threads.props.value, false)
  threads.props.onChange(true)
  assert.deepEqual(saved, [['threadsStartThreads', true]])
})

test('a setting changed on the phone applies at once and Undo restores it', async () => {
  const hooks = hookHarness()
  const toast = load('runtime/toast.ts', 'ios')
  let value = true
  const snapshot = () => ({
    protocol: 1,
    settings: [{ path: 'threadsStartThreads', schema: { type: 'boolean' }, value, agentMayChange: false }],
  })
  const store = {
    computers: [{ id: 'a', status: 'online' }],
    appPreferences: {},
    drafts: {},
    setDraft(key, text) {
      this.drafts[key] = text
    },
    invoke: async (_id, method, edits) => {
      if (method === 'settings.app.patch') for (const edit of edits) value = edit.value
      return snapshot()
    },
  }
  const { useHostSettings } = load('runtime/useHostSettings.ts', 'ios', {
    react: hooks.react,
    './store': { useStore: () => store },
    './toast': toast,
    './settingsModel': settingsModel,
    ...scopeModules(),
    '@ramu/shared/settingsCatalog': {
      catalogEntryFor: (path) => (path === 'threadsStartThreads' ? { title: 'Let threads start threads' } : undefined),
    },
  })
  hooks.render(() => useHostSettings('a'))
  await settle()
  const host = hooks.render(() => useHostSettings('a'))
  host.set('threadsStartThreads', false)
  await settle()
  assert.equal(value, false)
  const shown = toast.currentToast()
  assert.equal(shown.message, 'Let threads start threads changed')
  assert.equal(shown.action.label, 'Undo')
  shown.action.run()
  await settle()
  assert.equal(value, true)
  hooks.dispose()
})

/** The shared scope rules and the phone's use of them, as the settings hook and rows load them. */
function scopeModules() {
  const scopes = load('../../../packages/shared/src/settingScopes.ts', 'ios', {
    '@ramu/shared/settingsCompatibility': settingsCompatibility,
  })
  return {
    '@ramu/shared/settingScopes': scopes,
    './settingScopeWrites': load('runtime/settingScopeWrites.ts', 'ios', { '@ramu/shared/settingScopes': scopes }),
  }
}

test('an every-host setting saves on every connected host, and waits in this phone for an offline one', async () => {
  const hooks = hookHarness()
  const toast = load('runtime/toast.ts', 'ios')
  const values = { a: true, b: true, c: true }
  const patched = []
  const snapshot = (id) => ({
    protocol: 1,
    settings: [{ path: 'threadsStartThreads', schema: { type: 'boolean' }, value: values[id], agentMayChange: false }],
  })
  const drafts = {}
  const store = {
    computers: [
      { id: 'a', name: 'Laptop', status: 'online' },
      { id: 'b', name: 'Home server', status: 'online' },
      { id: 'c', name: 'Mini', status: 'offline' },
    ],
    appPreferences: {},
    drafts,
    mayUse: () => true,
    setDraft: (key, value) => {
      drafts[key] = value
    },
    invoke: async (id, method, edits) => {
      if (method === 'settings.app.patch') {
        if (id === 'b' && values.refuseB) throw new Error('Setting changed elsewhere')
        patched.push(id)
        for (const edit of edits) values[id] = edit.value
      }
      return snapshot(id)
    },
  }
  const modules = scopeModules()
  const { useHostSettings } = load('runtime/useHostSettings.ts', 'ios', {
    react: hooks.react,
    './store': { useStore: () => store },
    './toast': toast,
    './settingsModel': settingsModel,
    ...modules,
    '@ramu/shared/settingsCatalog': { catalogEntryFor: () => undefined },
  })
  hooks.render(() => useHostSettings('a'))
  await settle()
  let host = hooks.render(() => useHostSettings('a'))
  host.set('threadsStartThreads', false)
  await settle()
  assert.deepEqual(patched.sort(), ['a', 'b'], 'both connected hosts take it')
  const queue = JSON.parse(drafts[modules['./settingScopeWrites'].SETTING_QUEUE_KEY])
  assert.deepEqual(
    queue.map(({ host, path, value }) => [host, path, value]),
    [['c', 'threadsStartThreads', false]],
  )
  host = hooks.render(() => useHostSettings('a'))
  const scopes = modules['@ramu/shared/settingScopes']
  const last = host.write('threadsStartThreads')
  assert.equal(
    scopes.writeStatus(scopes.writeOutcome(last.plan, last.hosts, last.failed), (text, v = {}) =>
      text.replace(/\{(\w+)\}/g, (_, k) => String(v[k])),
    ).text,
    'Saved on 2 of 3 · Mini offline, will apply when it’s back',
  )
  // A host that refuses goes back to what it had, and the line offers Retry.
  values.refuseB = true
  host.set('threadsStartThreads', true)
  await settle()
  host = hooks.render(() => useHostSettings('a'))
  assert.deepEqual(JSON.parse(JSON.stringify(host.write('threadsStartThreads').failed)), ['b'])
  assert.equal(host.spread('threadsStartThreads').differing.length, 1, 'Home server kept its own value')
  hooks.dispose()
})

test('an every-host page set to one host shows its own value and changes only that host', async () => {
  const hooks = hookHarness()
  const toast = load('runtime/toast.ts', 'ios')
  const values = { a: true, b: false, c: true }
  const patched = []
  const snapshot = (id) => ({
    protocol: 1,
    settings: [{ path: 'threadsStartThreads', schema: { type: 'boolean' }, value: values[id], agentMayChange: false }],
  })
  const drafts = {}
  const store = {
    computers: [
      { id: 'a', name: 'Laptop', status: 'online' },
      { id: 'b', name: 'Home server', status: 'online' },
      { id: 'c', name: 'Mini', status: 'offline' },
    ],
    appPreferences: {},
    drafts,
    mayUse: () => true,
    setDraft: (key, value) => {
      drafts[key] = value
    },
    invoke: async (id, method, edits) => {
      if (method === 'settings.app.patch') {
        patched.push(id)
        for (const edit of edits) values[id] = edit.value
      }
      return snapshot(id)
    },
  }
  const modules = scopeModules()
  const { useHostSettings } = load('runtime/useHostSettings.ts', 'ios', {
    react: hooks.react,
    './store': { useStore: () => store },
    './toast': toast,
    './settingsModel': settingsModel,
    ...modules,
    '@ramu/shared/settingsCatalog': { catalogEntryFor: () => undefined },
  })
  hooks.render(() => useHostSettings('b', true))
  await settle()
  let host = hooks.render(() => useHostSettings('b', true))
  assert.equal(host.read('threadsStartThreads'), false, 'Home server’s own value, not the one most hosts share')
  assert.equal(host.spread('threadsStartThreads').differing.length, 0, 'no Differs against the other hosts')
  host.set('threadsStartThreads', true)
  await settle()
  assert.deepEqual(patched, ['b'], 'only Home server takes it')
  assert.equal(values.a, true)
  assert.equal(drafts[modules['./settingScopeWrites'].SETTING_QUEUE_KEY], undefined, 'nothing waits for Mini')
  hooks.dispose()
})

test('an every-host page set to an offline host shows what it last reported and holds changes for it', async () => {
  const hooks = hookHarness()
  const toast = load('runtime/toast.ts', 'ios')
  const values = { a: true, c: true }
  const patched = []
  const snapshot = (id) => ({
    protocol: 1,
    settings: [{ path: 'threadsStartThreads', schema: { type: 'boolean' }, value: values[id], agentMayChange: false }],
  })
  const drafts = {}
  const computers = [
    { id: 'a', name: 'Laptop', status: 'online' },
    { id: 'c', name: 'Mini', status: 'online' },
  ]
  const store = {
    computers,
    appPreferences: {},
    drafts,
    mayUse: () => true,
    setDraft: (key, value) => {
      drafts[key] = value
    },
    invoke: async (id, method, edits) => {
      if (method === 'settings.app.patch') {
        patched.push(id)
        for (const edit of edits) values[id] = edit.value
      }
      return snapshot(id)
    },
  }
  const modules = scopeModules()
  const writes = modules['./settingScopeWrites']
  const { useHostSettings } = load('runtime/useHostSettings.ts', 'ios', {
    react: hooks.react,
    './store': { useStore: () => store },
    './toast': toast,
    './settingsModel': settingsModel,
    ...modules,
    '@ramu/shared/settingsCatalog': { catalogEntryFor: () => undefined },
  })
  // Read once while Mini is connected, then it goes offline.
  hooks.render(() => useHostSettings('c', true))
  await settle()
  assert.ok(drafts[writes.LAST_KNOWN_KEY], 'what Mini reported is kept on the phone')
  computers[1] = { ...computers[1], status: 'offline' }
  hooks.render(() => useHostSettings('c', true))
  await settle()
  let host = hooks.render(() => useHostSettings('c', true))
  assert.equal(host.state.status, 'ready', 'its last-known values show, not "not reachable"')
  assert.equal(typeof host.lastKnown.at, 'number')
  assert.equal(host.read('threadsStartThreads'), true)
  host.set('threadsStartThreads', false)
  await settle()
  host = hooks.render(() => useHostSettings('c', true))
  assert.deepEqual(patched, [], 'nothing is sent while Mini is away')
  assert.equal(host.read('threadsStartThreads'), false, 'the row shows the change it waits to apply')
  assert.equal(host.held('threadsStartThreads').value, false)
  assert.deepEqual(
    JSON.parse(drafts[writes.SETTING_QUEUE_KEY]).map(({ host, value, before }) => [host, value, before]),
    [['c', false, true]],
  )
  host.discard(['threadsStartThreads'])
  host = hooks.render(() => useHostSettings('c', true))
  assert.equal(host.held('threadsStartThreads'), undefined)
  assert.equal(host.read('threadsStartThreads'), true, 'back to what Mini last reported')
  hooks.dispose()
})

test('a held change applied when its host is back wins, and names a value changed there meanwhile', async () => {
  const modules = scopeModules()
  const writes = modules['./settingScopeWrites']
  const stored = writes.queueWrites(undefined, [
    { host: 'c', path: 'threadsStartThreads', value: false, at: 1, before: true },
    { host: 'c', path: 'memory', value: true, at: 1, before: false },
  ])
  const field = (path, value) => ({ path, value, schema: { type: 'boolean' }, agentMayChange: false })
  let patched = []
  const done = await writes.flushQueuedWrites(stored, 'c', {
    // Someone changed one setting at the host meanwhile; the other already holds the held value.
    snapshot: async () => ({ protocol: 1, settings: [field('threadsStartThreads', 'later'), field('memory', true)] }),
    patch: async (edits) => {
      patched = edits
      return { protocol: 1, settings: [] }
    },
  })
  assert.deepEqual(JSON.parse(JSON.stringify(patched.map(({ path, value }) => [path, value]))), [
    ['threadsStartThreads', false],
  ])
  assert.deepEqual(JSON.parse(JSON.stringify(done.conflicts.map(({ path }) => path))), ['threadsStartThreads'])
})

test('an every-host page remembers the one host it was set to for the session, and every host otherwise', () => {
  const hooks = hookHarness()
  const { usePageHost } = load('runtime/settingsPageHost.ts', 'ios', {
    react: hooks.react,
    '@ramu/shared/settingScopes': scopeModules()['@ramu/shared/settingScopes'],
  })
  const hosts = [{ id: 'a' }, { id: 'b' }]
  let [chosen, choose] = hooks.render(() => usePageHost('git', hosts))
  assert.equal(chosen, undefined, 'every host by default')
  choose('b')
  ;[chosen] = hooks.render(() => usePageHost('git', hosts))
  assert.equal(chosen, 'b')
  assert.equal(hooks.render(() => usePageHost('threads', hosts))[0], undefined, 'another page keeps every host')
  assert.equal(hooks.render(() => usePageHost('git', [{ id: 'a' }]))[0], undefined, 'one host left: every host')
  choose(undefined)
  assert.equal(hooks.render(() => usePageHost('git', hosts))[0], undefined)
  // A page about one machine has no such choice.
  hooks.render(() => usePageHost('system', hosts))[1]('b')
  assert.equal(hooks.render(() => usePageHost('system', hosts))[0], undefined)
  hooks.dispose()
})

for (const os of ['android', 'ios']) {
  test(`${os} native settings search filters, navigates and clears results`, () => {
    let query = ''
    let destination
    const { default: Menu } = load('app/settings/index.tsx', os, {
      react: {
        memo: (component) => component,
        useState: () => [
          query,
          (next) => {
            query = next
          },
        ],
      },
      'expo-router': {
        Stack,
        useRouter: () => ({
          push: (route) => {
            destination = route
          },
        }),
      },
      '../../runtime/store': { useStore: () => ({ language: 'en', selected: null, computers: [] }) },
      '../../runtime/settingsModel': settingsModel,
      // What needs the person has its own tests in the shared package; here nothing does.
      '../../components/SettingsChrome': {
        SettingsHeader: 'SettingsHeader',
        PhoneTag: 'PhoneTag',
        sectionIcon: () => 'Icon',
        useSettingsAttention: () => ({ attention: [], host: { state: { status: 'offline' } } }),
      },
      '../../i18n': { useT: () => ({ settings: 'Settings' }) },
    })
    const initial = Menu()
    assert.equal(find(Menu(), 'SettingsHeader').props.align, 'center')
    // Settings opens over the tabs from the Threads header, so its header goes back there.
    assert.equal(find(Menu(), 'SettingsHeader').props.back, undefined)
    const search = find(initial, 'NativeSearch')
    assert.ok(search, 'the OS owns search, instead of an elevated custom field')
    assert.equal(find(initial, 'NativeSearchSlot'), undefined)
    assert.equal(find(initial, 'TextInput'), undefined)
    search.props.onChangeText({ nativeEvent: { text: 'appearance' } })
    const result = nodes(Menu()).find((node) => node.type === 'GroupRow' && node.props.onPress)
    assert.ok(result)
    result.props.onPress()
    assert.equal(destination.params.section, 'appearance')
    search.props.onClose()
    assert.equal(query, '')
    search.props.onChangeText({ nativeEvent: { text: 'no such setting xyz' } })
    assert.ok(
      nodes(Menu()).some((node) => node.type === 'T' && String(node.props.children).includes('No settings match')),
    )
    search.props.onCancelButtonPress()
    assert.equal(query, '')
  })
}

test('the settings menu names a Needs you item for a section the phone keeps elsewhere and opens it there', () => {
  let destination
  const { default: Menu } = load('app/settings/index.tsx', 'ios', {
    react: { memo: (component) => component, useState: () => ['', () => {}] },
    'expo-router': {
      Stack,
      useRouter: () => ({
        push: (route) => {
          destination = route
        },
      }),
    },
    '../../runtime/store': { useStore: () => ({ language: 'en', selected: null, computers: [] }) },
    '../../runtime/settingsModel': settingsModel,
    '../../components/SettingsChrome': {
      SettingsHeader: 'SettingsHeader',
      PhoneTag: 'PhoneTag',
      sectionIcon: () => 'Icon',
      // What settingsAttention reports for a connector that is on but signed out.
      useSettingsAttention: () => ({
        attention: [
          {
            group: 'Tools',
            text: '{0} needs sign-in',
            values: { 0: 'Google' },
            action: 'Set up',
            section: 'connectors',
            target: 'Services',
          },
        ],
        host: { state: { status: 'offline' } },
      }),
    },
    '../../i18n': { useT: () => ({ settings: 'Settings' }) },
  })
  const row = nodes(Menu()).find((node) => node.type === 'GroupRow' && node.props.tone === 'need')
  assert.equal(row.props.title, 'Customize')
  row.props.onPress()
  assert.deepEqual(destination, { pathname: '/customize', params: { section: 'connectors' } })
})

test('Android pairing actions use filled buttons, while iOS keeps glass', () => {
  const android = load('components/Screen.tsx', 'android')
  const ios = load('components/Screen.tsx', 'ios')
  const action = { title: 'Pair', primary: true, disabled: true }
  const button = android.GlassButton(action)
  assert.equal(button.type, 'Button')
  assert.equal(button.props.kind, 'primary')
  assert.equal(button.props.disabled, true)
  assert.ok(find(ios.GlassButton(action), 'Glass'))
  assert.equal(android.Header({ title: 'Settings' }).props.options.headerTitleAlign, 'left')
})

test('Android top bars lay leading items in a row, and the main create action floats only on Android', () => {
  const { Header } = load('components/Screen.tsx', 'android')
  const left = Header({ title: 'Threads', left: 'tools' }).props.options.headerLeft()
  assert.equal(left.props.style.flexDirection, 'row')
  // Android's Back is the app's own, so holding it can list the earlier screens as iOS does.
  assert.equal(Header({ title: 'Files' }).props.options.headerBackVisible, false)
  const back = nodes(Header({ title: 'Files' }).props.options.headerLeft())
  assert.ok(back.some((node) => node.type?.name === 'AndroidBack'))
  const ui = {
    './ui': { T: 'T', tap() {} },
    './Glass': { Glass: 'Glass' },
    './Motion': { ENTER_EASING: 'ease', useReducedMotion: () => false },
    'react-native-reanimated': {
      default: { View: 'AnimatedView' },
      LinearTransition: { duration: () => 'layout' },
      useSharedValue: (value) => ({ value }),
      useAnimatedStyle: (style) => style(),
      withTiming: (value) => value,
    },
  }
  const android = load('components/FloatingActionButton.tsx', 'android', ui)
  const ios = load('components/FloatingActionButton.tsx', 'ios', ui)
  let pressed = 0
  const action = { icon: 'SquarePen', label: 'New thread', onPress: () => pressed++ }
  assert.equal(ios.FloatingActionButton(action), null)
  const button = find(android.FloatingActionButton(action), 'Pressable')
  assert.equal(button.props.accessibilityLabel, 'New thread')
  button.props.onPress()
  assert.equal(pressed, 1)
  // Icon only, as Material's FAB; the label is its accessible name.
  assert.ok(!nodes(button).some((node) => node.props?.children === 'New thread'))
  // A screen's own main action asks for it on iOS too, and can show the label beside the icon.
  const floating = ios.FloatingActionButton({ ...action, everywhere: true, extended: true })
  assert.ok(find(floating, 'Pressable'))
  assert.ok(nodes(floating).some((node) => node.props?.children === 'New thread'))
  // At work it says so with a spinner in the icon's place, and takes no second press.
  const busy = ios.FloatingActionButton({
    ...action,
    label: 'Copying… 40%',
    everywhere: true,
    extended: true,
    busy: true,
  })
  assert.equal(find(busy, 'Pressable').props.disabled, true)
  assert.deepEqual({ ...find(busy, 'Pressable').props.accessibilityState }, { disabled: true, busy: true })
  assert.ok(find(busy, 'Spinner'))
  assert.ok(!nodes(busy).some((node) => node.type === 'SquarePen'))
})

/** The open file's hook on a host that streams, with the copy it makes for sharing under the test's control. */
function openedMedia() {
  const hooks = hookHarness()
  const calls = { opened: [], shared: [], failed: [] }
  const copy = {}
  const { useOpenedMedia, shareLabel } = load(
    'components/MediaViewer.tsx',
    'ios',
    {
      react: hooks.react,
      '../i18n': { useSay: () => english },
      '../runtime/store': {
        useStore: () => ({ computers: [{ id: 'a', address: 'mac' }], invoke: async () => null }),
      },
      '../runtime/feedback': { failed: (error) => calls.failed.push(error) },
      '../runtime/mediaKeep': {
        keepMedia: ({ onProgress, signal }) => {
          Object.assign(copy, { onProgress, signal })
          return new Promise((resolve, reject) => Object.assign(copy, { resolve, reject }))
        },
        stillKept: () => true,
        shareMedia: async (uri, name) => calls.shared.push([uri, name]) > 0,
      },
      '../runtime/mediaSource': {
        openMedia: async (host, _request, { copy: whole }) => {
          calls.opened.push(whole)
          return whole ? { uri: await host.keep(), streamed: false } : { uri: 'http://mac/clip', streamed: true }
        },
      },
      './ModelViewer': {},
      './SmoothImage': {},
      './MediaPlayer': {},
      './PdfView': {},
      './ViewerChrome': {},
      './ui': {},
    },
    { AbortController, Error },
  )
  const request = { from: 'file', name: 'clip.mp4' }
  const render = () => hooks.render(() => useOpenedMedia('a', request, true))
  return { hooks, calls, copy, render, label: () => shareLabel(render().sharing, english) }
}

test('sharing a video that plays copies it once, says how far, and leaves it playing', async () => {
  const { hooks, calls, copy, render, label } = openedMedia()
  render()
  await settle()
  assert.equal(render().state.phase, 'ready')
  assert.equal(label(), 'Share or save')
  const first = render().share()
  await settle()
  assert.equal(label(), 'Opening…')
  copy.onProgress(40, 100)
  assert.equal(label(), 'Copying to this device… 40%')
  assert.equal(render().state.source.uri, 'http://mac/clip')
  await render().share()
  assert.deepEqual(calls.opened, [false, true])
  copy.resolve('file:///clip.mp4')
  await first
  assert.deepEqual(calls.shared, [['file:///clip.mp4', 'clip.mp4']])
  assert.equal(label(), 'Share or save')
  // The phone has it now: sharing again copies nothing.
  await render().share()
  assert.deepEqual(calls.opened, [false, true])
  assert.equal(calls.shared.length, 2)
  hooks.dispose()
})

test('a copy for sharing that fails says so in one line and keeps the file on screen', async () => {
  const { hooks, calls, copy, render, label } = openedMedia()
  render()
  await settle()
  const sharing = render().share()
  await settle()
  copy.reject(new Error('The connection was lost.'))
  await sharing
  assert.deepEqual(calls.failed, ['The connection was lost.'])
  assert.equal(render().state.phase, 'ready')
  assert.equal(label(), 'Share or save')
  hooks.dispose()
})

test('an opened file has one way to share it: floating over what plays or shows, else the button it already has', () => {
  const buttons = (kind, os = 'ios') => {
    const { FileMedia } = load('components/FileMedia.tsx', os, {
      '../i18n': { useSay: () => english },
      './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 80 },
      './MediaViewer': {
        MediaBody: 'MediaBody',
        shareLabel: () => 'Share or save',
        useOpenedMedia: () => ({ state: { phase: 'ready' }, sharing: null, retry() {}, share() {} }),
      },
    })
    const tree = FileMedia({ computerId: 'a', request: { from: 'file', name: 'x' }, kind })
    const floating = nodes(tree).filter((node) => node.type === 'FloatingActionButton')
    // What it floats over keeps room beneath, so nothing ends behind the button.
    assert.equal(find(tree, 'MediaBody').props.bottomRoom >= 80, floating.length > 0)
    return floating.length
  }
  for (const kind of ['video', 'audio', 'image', 'pdf']) assert.equal(buttons(kind), 1, kind)
  assert.equal(buttons('video', 'android'), 1)
  // Android hands documents to another app from the middle of the screen; a file nothing shows has its button there too.
  assert.equal(buttons('pdf', 'android'), 0)
  assert.equal(buttons(null), 0)
})

test('iOS composite titles use a bounded leading item in the native bar', () => {
  const { Header, Screen } = load('components/Screen.tsx', 'ios')
  const tree = Header({ title: 'A long thread title', subtitle: 'host · project' })
  const options = find(tree, 'StackScreen').props.options
  assert.equal(options.headerTransparent, false)
  assert.equal(options.header, undefined)
  const title = nodes(tree).find((node) => node.props?.children === 'A long thread title')
  const subtitle = nodes(tree).find((node) => node.props?.children === 'host · project')
  assert.equal(title.props.size, 13)
  assert.equal(title.props.numberOfLines, 2)
  assert.equal(subtitle.props.numberOfLines, 1)
  assert.equal(title.props.style.textAlign, 'left')
  assert.equal(subtitle.props.style.textAlign, 'left')
  // UIKit's own Back stays beside the title, so holding it lists the earlier screens by this screen's title.
  assert.equal(options.headerBackVisible, true)
  assert.equal(options.title, 'A long thread title')
  assert.ok(!nodes(tree).some((node) => node.type === 'ToolbarButton' && node.props.icon === 'chevron.left'))
  assert.equal(Screen({ children: 'body', scrollable: false }).props.style.paddingTop, undefined)
})

test('a screen rests its working animations under another screen, or with the tabs it is in', () => {
  const covered = (under, own) => {
    const { Screen } = load('components/Screen.tsx', 'ios', {
      './screenCovered': { ScreenCovered: 'ScreenCovered', useScreenCovered: () => under },
    })
    return find(Screen({ children: 'body', covered: own }), 'ScreenCovered').props.value
  }
  assert.equal(covered(false, undefined), false)
  assert.equal(covered(false, true), true)
  assert.equal(covered(true, undefined), true)
})

test('native chat toolbar actions receive taps and keep their supplied symbols', () => {
  let opened = false
  const screen = load('components/Screen.tsx', 'ios', {
    './ui': { tap() {}, T: 'T', Button: 'Button', IconButton: 'IconButton' },
  })
  const { jsx, jsxs } = require('react/jsx-runtime')
  const actions = jsxs(require('react').Fragment, {
    children: [
      jsx(screen.HeaderButton, {
        icon: 'GitBranch',
        label: 'Source Control',
        systemIcon: 'arrow.triangle.branch',
        onPress() {},
      }),
      jsx(screen.HeaderMenu, {
        label: 'Thread actions',
        actions: [
          {
            label: 'Browser',
            detail: 'Second line',
            onPress: () => {
              opened = true
            },
          },
        ],
        onPress() {},
      }),
    ],
  })
  const tree = screen.Header({ title: 'Thread', scrollEdge: true, right: actions })
  const native = nodes(tree).filter((node) => node.type === 'ToolbarButton')
  assert.equal(native.length, 1)
  assert.equal(native[0].props.accessibilityLabel, 'Source Control')
  const menu = find(tree, 'ToolbarMenu')
  assert.equal(menu.props.icon, 'ellipsis')
  assert.equal(find(menu, 'ToolbarMenuAction').props.subtitle, 'Second line')
  find(menu, 'ToolbarMenuAction').props.onPress()
  assert.equal(opened, true)
  const options = find(tree, 'StackScreen').props.options
  assert.equal(options.headerTransparent, false)
  assert.ok(nodes(tree).some((node) => node.props?.transparent === false))
  assert.ok(
    nodes(tree).some((node) => node.props?.transparent === false && node.props?.largeStyle?.backgroundColor === 'page'),
  )
  assert.equal(options.headerStyle.backgroundColor, 'page')
  assert.equal(options.scrollEdgeEffects.top, 'soft')
  // On a 400pt phone the title gets what the back button and both actions leave: 400 − 64 − 56 − 2 × 52.
  assert.ok(nodes(tree).some((node) => node.props?.style?.width === 176))
})

test('every header button names the icon the iOS bar draws, and the bar draws that one', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const { jsx } = require('react/jsx-runtime')
  let pressed = 0
  const tree = screen.Header({
    title: 'Threads',
    right: jsx(screen.HeaderButton, {
      icon: 'CirclePause',
      systemIcon: 'pause.circle',
      label: 'Pause project',
      onPress: () => pressed++,
    }),
  })
  const button = find(tree, 'ToolbarButton')
  assert.equal(button.props.icon, 'pause.circle')
  assert.equal(button.props.accessibilityLabel, 'Pause project')
  button.props.onPress()
  assert.equal(pressed, 1)
})

test('computer video does not evaluate WebRTC exports when its native module is absent', () => {
  let touched = false
  const video = load('components/useComputerVideo.ts', 'ios', {
    'react-native': { NativeModules: {} },
    'react-native-webrtc': {
      get RTCPeerConnection() {
        touched = true
        throw new Error('Missing native module')
      },
    },
  })
  assert.equal(video.webrtc(), null)
  assert.equal(video.webrtc(), null)
  assert.equal(touched, false)
})

test('a linked development build can use WebRTC and initialization failure falls back to image frames', () => {
  const hooks = hookHarness()
  const native = {
    RTCPeerConnection: class {
      constructor() {
        throw new Error('Video cannot start')
      }
    },
  }
  const video = load('components/useComputerVideo.ts', 'ios', {
    react: hooks.react,
    'react-native': { NativeModules: { WebRTCModule: {} } },
    'react-native-webrtc': native,
    '../runtime/store': {
      useStore: () => ({
        invoke: async () => {
          throw new Error('No video request expected')
        },
      }),
    },
  })
  assert.equal(video.webrtc(), native)
  const render = () => hooks.render(() => video.useComputerVideo('host', 'thread', true, true))
  render()
  assert.equal(render().status, 'failed')
  hooks.dispose()
})

test('computer video waits for its first frame, then keeps the video while a still device sends none', () => {
  const hooks = hookHarness()
  const peers = []
  const track = {
    muted: true,
    listeners: {},
    addEventListener(type, listener) {
      ;(this.listeners[type] ??= []).push(listener)
    },
    emit(type) {
      for (const listener of this.listeners[type] ?? []) listener()
    },
  }
  const native = {
    RTCPeerConnection: class {
      constructor() {
        peers.push(this)
        this.listeners = {}
        this.connectionState = 'new'
        this.iceGatheringState = 'complete'
      }
      addTransceiver() {}
      addEventListener(type, listener) {
        this.listeners[type] = listener
      }
      createOffer() {
        return new Promise(() => {})
      }
      close() {}
    },
    MediaStream: class {},
  }
  const video = load('components/useComputerVideo.ts', 'ios', {
    react: hooks.react,
    'react-native': { NativeModules: { WebRTCModule: {} } },
    'react-native-webrtc': native,
    '../runtime/store': { useStore: () => ({ invoke: () => new Promise(() => {}) }) },
  })
  const render = () => hooks.render(() => video.useComputerVideo('host', 'thread', true, true))
  render()
  peers[0].listeners.track({ streams: [{ toURL: () => 'stream-1' }], track })
  assert.equal(render().status, 'connecting')
  track.emit('unmute')
  assert.deepEqual([render().status, render().streamURL], ['live', 'stream-1'])
  // The device's picture stops changing: the last video frame stays rather than switching to screenshots.
  track.emit('mute')
  assert.equal(render().status, 'live')
  hooks.dispose()
})

test('Android complex panels use a full-screen keyboard-aware layout', () => {
  for (const os of ['android']) {
    const hooks = hookHarness()
    const ui = load('components/ui.tsx', os, {
      react: { ...hooks.react, createContext: require('react').createContext },
    })
    const sheet = ui.Sheet({
      open: true,
      title: 'Questions',
      presentation: 'screen',
      onClose() {},
      children: 'answer form',
    })
    const modal = sheet.type(sheet.props)
    assert.equal(modal.props.presentationStyle, 'fullScreen')
    assert.equal(modal.props.visible, true)
    const body = nodes(modal).find((node) => typeof node.type === 'function')
    const keyboard = hooks.render(() => body.type(body.props))
    assert.equal(keyboard.type, 'KeyboardAvoidingView')
    assert.equal(keyboard.props.behavior, 'padding')
    const scroll = find(keyboard, 'ScrollView')
    assert.equal(scroll.props.style.flex, 1)
    assert.equal(scroll.props.keyboardShouldPersistTaps, 'handled')
    assert.equal(nodes(keyboard).find((node) => node.type === ui.IconButton).props.label, 'Close')
  }
})

test('Android surfaces have no blanket shadow; iOS uses native Liquid Glass', () => {
  const android = load('components/Glass.tsx', 'android').Glass({ radius: 24 })
  const ios = load('components/Glass.tsx', 'ios').Glass({ radius: 24 })
  const style = Object.assign({}, ...android.props.style)
  assert.equal(style.elevation, 0)
  assert.equal(style.backgroundColor, 'raised2')
  assert.equal(ios.type, 'NativeGlass')
})

test('the message box sits on the home indicator and lifts with the keys, the same in every chat', () => {
  const ios = load('components/Keyboard.tsx', 'ios', {
    './Glass': { liquidGlass: true },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 83 }) },
    'react-native-keyboard-controller': { KeyboardProvider: 'KeyboardProvider' },
    'react-native-reanimated': { default: { View: 'AnimatedView' } },
  })
  const dock = ios.ComposerDock({ children: null }).props.style
  assert.equal(dock.paddingBottom, 83)
  assert.equal(dock.paddingHorizontal, undefined)
  // The home-indicator padding hides behind the keys, so the box is lifted that much less than the keyboard.
  const lift = ios.KeyboardLift({ keyboard: { height: 336 }, children: null }).props.lift
  assert.equal(lift, 336 - (83 - 8))
})
test('appearance overrides reach native controls and System releases the override', () => {
  let preference = 'dark'
  const nativeSchemes = []
  const saved = []
  const { ThemeProvider } = load('theme/index.tsx', 'ios', {
    react: {
      memo: (component) => component,
      createContext: () => ({ Provider: 'ThemeProvider' }),
      useState: (initial) => [
        initial === undefined
          ? undefined
          : typeof initial === 'function' && initial.name === 'readAppearance'
            ? preference
            : typeof initial === 'function'
              ? initial()
              : initial,
        (next) => {
          preference = next
        },
      ],
      useRef: (value) => ({ current: value }),
      useMemo: (compute) => compute(),
      useEffect: (effect) => effect(),
    },
    'react-native': {
      Platform: { select: (values) => values.ios },
      useColorScheme: () => 'light',
      Appearance: { setColorScheme: (scheme) => nativeSchemes.push(scheme) },
    },
    '@ramu/shared/theme': { DEFAULT_THEME: { id: 'default' } },
    '@ramu/shared/themePresets': { themePreset: () => undefined, THEME_PRESETS: [] },
    '../storage': {
      readAppearance: () => preference,
      readTextSize: () => 'normal',
      readSelectedThemeId: () => '',
      readThemeLibraryText: () => '[]',
      saveAppearance: (value) => saved.push(value),
    },
  })
  const dark = ThemeProvider({})
  assert.equal(dark.props.value.scheme, 'dark')
  assert.equal(nativeSchemes.at(-1), 'dark')
  dark.props.value.setAppearance('light')
  const light = ThemeProvider({})
  assert.equal(light.props.value.scheme, 'light')
  assert.equal(nativeSchemes.at(-1), 'light')
  light.props.value.setAppearance('system')
  assert.equal(ThemeProvider({}).props.value.scheme, 'light')
  assert.equal(nativeSchemes.at(-1), 'unspecified')
  assert.deepEqual(saved, ['light', 'system'])
})

for (const os of ['android', 'ios']) {
  test(`${os} thread search opens appropriately and filters without losing its query`, () => {
    const state = ['', [], { query: '', next: {} }, false, false, { query: '', pages: {} }]
    let cursor = 0
    let onEnter
    let focused = 0
    let blurred = 0
    let frameId = 0
    const frames = new Map()
    const flushFrames = () => {
      const pending = [...frames.values()]
      frames.clear()
      pending.forEach((callback) => callback())
    }
    const ref = { current: { focus: () => focused++, blur: () => blurred++ } }
    const { default: SearchScreen } = load(
      'app/search.tsx',
      os,
      {
        'expo-router': {
          Stack,
          useRouter: () => ({}),
          useFocusEffect: (effect) => {
            onEnter = effect
          },
        },
        react: {
          memo: (component) => component,
          useRef: () => ref,
          useCallback: (callback) => callback,
          useState: () => {
            const index = cursor++
            return [
              state[index],
              (value) => {
                state[index] = value
              },
            ]
          },
          useMemo: (compute) => compute(),
          useEffect: () => {},
        },
        '../runtime/store': {
          useStore: () => ({
            computers: [],
            projects: [],
            chats: [
              { id: 'a', title: 'Fix search', preview: '', lastActiveAt: 2 },
              { id: 'b', computerId: 'host', taskId: 'pair-task', title: 'Pair a host', preview: '', lastActiveAt: 1 },
            ],
          }),
        },
        '../i18n': {
          useT: () => ({ search: 'Search threads', recent: 'Recent', chats: 'Threads', inMessages: 'In messages' }),
          useSay: () => (text) => text,
        },
        '../components/Overlays': { useTabActions: () => null },
        // Pull requests, settings and places are found by `searchEverywhere`, tested on its own; here only where
        // their sections go.
        '../runtime/searchEverywhere': {
          fileSearchThread: () => undefined,
          foundFiles: () => [],
          findPullRequests: () => [],
          findSettings: () => [],
          findPlaces: (_places, query) =>
            query === 'usage' ? [{ key: 'usage', label: 'Usage and limits', pathname: '/usage' }] : [],
        },
        // Threads only the hosts hold are asked for by `useSearchPages`, tested on its own.
        '../runtime/archivedThreads': { archivedRows: () => [], nextArchivedCursor: () => null },
        '../runtime/searchPages': {
          useSearchPages: () => ({ pages: {}, more: false, loading: false, loadMore() {} }),
          doneRows: () => [],
          nextDoneCursor: () => null,
        },
        '../runtime/places': { SEARCH_PLACES: [] },
        '../runtime/settingsModel': { settingsHref: () => '/settings' },
        '../runtime/pullRequestCopy': { pullRequestCopy: { read: () => null } },
        '@ramu/shared/pullRequests': { mergedPullRequestRows: () => [] },
      },
      {
        requestAnimationFrame: (callback) => {
          frames.set(++frameId, callback)
          return frameId
        },
        cancelAnimationFrame: (id) => frames.delete(id),
      },
    )
    const render = () => {
      cursor = 0
      return SearchScreen()
    }
    // The rows the list would draw: threads, then message hits, each under its heading.
    const drawn = (tree) => {
      const list = find(tree, 'PageLegendList')
      return list.props.data.flatMap((item, index) => nodes(list.props.renderItem({ item, index })))
    }
    const initial = render()
    const search = find(initial, 'NativeSearch')
    assert.equal(
      search.props.autoFocus,
      os === 'android',
      'Android also uses native autofocus for the initial header mount',
    )
    assert.equal(drawn(initial).filter((node) => node.type === 'ChatRow').length, 2)
    search.props.onChangeText({ nativeEvent: { text: 'pair' } })
    state[1] = [{ query: 'pair', computerId: 'host', hit: { taskId: 'pair-task', seq: 1, sessionId: 's' } }]
    const results = drawn(render()).filter((node) => node.type === 'ChatRow')
    assert.equal(results.length, 1)
    assert.equal(results[0].props.chat.id, 'b')
    assert.equal(drawn(render()).filter((node) => node.type === 'Row').length, 1)
    assert.deepEqual(
      [...drawn(render()).filter((node) => node.type === 'Section')].map((node) => node.props.title),
      ['Threads', 'In messages'],
      'thread results come before the message hits, each under a heading',
    )
    // A host with more hits for this search offers the next page below them.
    const more = () => drawn(render()).find((node) => node.type === 'Button')
    assert.equal(more(), undefined)
    state[2] = { query: 'pair', next: { host: 'next' } }
    assert.equal(more().props.title, 'Show more messages')
    state[2] = { query: '', next: {} }
    search.props.onChangeText({ nativeEvent: { text: 'fix' } })
    assert.equal(
      drawn(render()).filter((node) => node.type === 'Row').length,
      0,
      'old message matches disappear immediately when the query changes',
    )
    search.props.onChangeText({ nativeEvent: { text: 'pair' } })
    const onLeave = onEnter()
    assert.equal(focused, 0, 'wait for the native header to attach')
    flushFrames()
    assert.equal(focused, 1, 'entering the tab opens the input')
    onLeave()
    onEnter()
    flushFrames()
    assert.equal(focused, 2, 'returning to the tab opens the input again')
    assert.equal(blurred, 1, 'leaving the tab releases input focus')
    const leaveImmediately = onEnter()
    leaveImmediately()
    flushFrames()
    assert.equal(focused, 2, 'a cancelled visit cannot open the keyboard on another tab')
    assert.equal(drawn(render()).filter((node) => node.type === 'ChatRow').length, 1, 'rerendering keeps the query')
    search.props.onCancelButtonPress()
    assert.equal(drawn(render()).filter((node) => node.type === 'ChatRow').length, 2)
    // A place found by name comes under Actions, after threads and messages, as in the desktop's ⌘K.
    search.props.onChangeText({ nativeEvent: { text: 'usage' } })
    assert.deepEqual(
      [...drawn(render()).filter((node) => node.type === 'Section')].map((node) => node.props.title),
      ['Actions'],
    )
  })
}

test('scroll-edge support uses the public native registry and safely falls back in Expo Go', () => {
  for (const [os, available, expected] of [
    ['ios', true, true],
    ['ios', false, false],
    ['android', true, false],
  ]) {
    let checked
    const screen = load('components/Screen.tsx', os, {
      'react-native': {
        Platform: { OS: os },
        UIManager: {
          hasViewManagerConfig: (name) => {
            checked = name
            return available
          },
        },
      },
    })
    assert.equal(screen.nativeScrollEdge, expected)
    assert.equal(checked, os === 'ios' ? 'RNSScrollViewMarker' : undefined)
  }
  const screen = load('components/Screen.tsx', 'ios', {
    'react-native': {
      Platform: { OS: 'ios' },
      UIManager: {
        hasViewManagerConfig: () => {
          throw Error('unavailable')
        },
      },
    },
  })
  assert.equal(screen.nativeScrollEdge, false)
})

test('new thread with Auto opens on the composer while its host is away, and stays there once it connects', () => {
  const hooks = hookHarness()
  let keyboard = 0
  let online = false
  const destinations = []
  const store = {
    chats: [],
    selected: 'a',
    language: 'en',
    computers: [{ id: 'a', name: 'Laptop', status: 'online' }],
    projects: [{ id: 'a:ramu', name: 'ramu', computerId: 'a', root: '/work/ramu', kind: 'repository' }],
    invoke: async () => ({}),
    subscribe: () => () => {},
    drafts: {},
    defaults: {},
    appPreferences: {},
    isOnline: () => online,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
  }
  const { default: NewChat } = load('app/new.tsx', 'ios', {
    '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
    react: hooks.react,
    'expo-router': {
      useRouter: () => ({ replace() {}, navigate: (path) => destinations.push(path) }),
      useLocalSearchParams: () => ({}),
    },
    '@ramu/shared/workspaceDefaults': workspaceDefaults,
    '@ramu/shared/workspace/explorer': explorerScopes,
    '../runtime/workspaces': workspaceChoices,
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
    '../runtime/store': { useStore: () => store },
    '../runtime/types': { STANDALONE: 'no-project' },
    '../i18n': { useT: () => ({ newChat: 'New thread' }) },
    '../components/Keyboard': {
      useKeyboardInset: () => keyboard,
      useKeyboardOpen: () => keyboard > 0,
      KeyboardPadding: 'KeyboardPadding',
    },
  })
  const render = () => hooks.render(() => NewChat())
  assert.equal(find(render(), 'Header').props.title, 'New thread')
  online = true
  render()
  assert.equal(find(render(), 'Header').props.title, 'New thread')
})

test('new thread switches projects and composer in one flow without losing the draft identity', () => {
  const hooks = hookHarness()
  let keyboard = 0
  const destinations = []
  const store = {
    chats: [],
    selected: 'a',
    language: 'en',
    computers: [{ id: 'a', name: 'Laptop', status: 'online' }],
    projects: [{ id: 'a:ramu', name: 'ramu', computerId: 'a', root: '/work/ramu', kind: 'repository' }],
    invoke: async () => ({}),
    subscribe: () => () => {},
    // A saved choice other than Auto: with Auto the screen opens on the composer instead of this picker.
    drafts: { 'a:new:routing-selection': JSON.stringify({ version: 1, auto: false, projectId: null }) },
    defaults: {},
    appPreferences: { a: {} },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
  }
  const { default: NewChat } = load('app/new.tsx', 'ios', {
    '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
    react: hooks.react,
    'expo-router': {
      useRouter: () => ({ replace: (path) => destinations.push(path), canGoBack: () => false, back() {} }),
      useLocalSearchParams: () => ({}),
    },
    '@ramu/shared/workspaceDefaults': workspaceDefaults,
    '@ramu/shared/workspace/explorer': explorerScopes,
    '../runtime/workspaces': workspaceChoices,
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
    '../runtime/store': { useStore: () => store },
    '../runtime/types': { STANDALONE: 'no-project' },
    '../i18n': { useT: () => ({ newChat: 'New thread' }) },
    '../components/Keyboard': {
      useKeyboardInset: () => keyboard,
      useKeyboardOpen: () => keyboard > 0,
      KeyboardPadding: 'KeyboardPadding',
    },
  })
  const render = () => hooks.render(() => NewChat())
  let tree = render()
  assert.equal(find(tree, 'Header').props.title, 'Choose a repository')
  const project = nodes(find(tree, 'PageScrollView')).find(
    (node) => node.type === 'Row' && nodes(node).some((child) => child.props?.children === 'ramu'),
  )
  project.props.onPress()
  tree = render()
  assert.equal(find(tree, 'Header').props.title, 'New thread')
  let composer = find(tree, 'Composer')
  const draftKey = composer.props.draftKey
  store.drafts[draftKey] = 'Keep this task'
  assert.equal(composer.props.autoFocus, true)
  const back = find(tree, 'Header').props.left
  assert.equal(back.props.label, 'Back to repositories')
  assert.equal(back.props.systemIcon, 'chevron.left')
  assert.equal(find(tree, 'Header').props.right.props.label, 'Close')
  back.props.onPress()
  tree = render()
  assert.equal(find(tree, 'Header').props.title, 'Choose a repository')
  assert.equal(nodes(tree).filter((node) => node.type === 'Sheet' && node.props.open).length, 0)
  nodes(find(tree, 'PageScrollView'))
    .find((node) => node.type === 'Row' && nodes(node).some((child) => child.props?.children === 'ramu'))
    .props.onPress()
  keyboard = 300
  tree = render()
  composer = find(tree, 'Composer')
  assert.equal(composer.props.draftKey, draftKey)
  assert.equal(store.drafts[draftKey], 'Keep this task')
  // With the keyboard up the project's icon and question stay at one size; only their place moves.
  assert.ok(nodes(tree).some((node) => node.type === 'ProjectIcon' && node.props.size === 48 && node.props.project))
  assert.ok(
    !nodes(tree).some((node) => typeof node.props?.children === 'string' && node.props.children.startsWith('Runs on ')),
  )
  keyboard = 0
  const close = find(render(), 'Header').props.right
  close.props.onPress()
  assert.deepEqual(destinations, ['/'])
  assert.equal(store.drafts[draftKey], 'Keep this task', 'closing New thread keeps its draft')
  hooks.dispose()
})

test('a new-thread form keeps its chosen host when the global selection changes', async () => {
  const values = []
  let cursor = 0
  let submitted
  const store = {
    chats: [],
    selected: 'a',
    computers: [
      { id: 'a', name: 'Laptop', status: 'online' },
      { id: 'b', name: 'Server', status: 'online' },
    ],
    projects: [],
    drafts: {},
    defaults: {},
    appPreferences: {
      a: { worktreeBranchNaming: 'custom', worktreeBranchInstructions: 'Use ABC-123/' },
      b: { worktreeBranchNaming: 'fixed' },
    },
    isOnline: () => true,
    mayUse: () => true,
    createChat: async (input) => {
      submitted = input
      return 'a:new-chat'
    },
  }
  const { default: NewChat } = load('app/new.tsx', 'android', {
    '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
    react: {
      memo: (component) => component,
      useRef: (current) => ({ current }),
      useState(initial) {
        const index = cursor++
        if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial
        return [
          values[index],
          (next) => {
            values[index] = typeof next === 'function' ? next(values[index]) : next
          },
        ]
      },
      useEffect() {},
    },
    'expo-router': {
      useRouter: () => ({ replace() {} }),
      useLocalSearchParams: () => ({ project: 'no-project' }),
    },
    '@ramu/shared/workspaceDefaults': workspaceDefaults,
    '@ramu/shared/workspace/explorer': explorerScopes,
    '../runtime/workspaces': workspaceChoices,
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
    '../runtime/store': { useStore: () => store },
    '../runtime/types': { STANDALONE: 'no-project' },
    '../i18n': { useT: () => ({ newChat: 'New thread' }) },
    '../components/Keyboard': {
      useKeyboardInset: () => 0,
      useKeyboardOpen: () => 0 > 0,
      KeyboardPadding: 'KeyboardPadding',
    },
  })
  NewChat()
  store.selected = 'b'
  cursor = 0
  const composer = find(NewChat(), 'Composer')
  assert.equal(composer.props.computerId, 'a')
  await composer.props.onSend('Run tests', 'send', [], [])
  assert.equal(submitted.computerId, 'a')
  assert.equal(submitted.projectId, 'no-project')
  assert.equal(submitted.branchNaming.strategy, 'custom')
  assert.equal(submitted.branchNaming.instructions, 'Use ABC-123/')
  assert.equal(submitted.branchNaming.prompt, 'Run tests')
})

test('what a row or a tab opened stays open when it is drawn anew, apart for each thing it shows', () => {
  const draw = (name) => {
    const hooks = hookHarness()
    const { useKeptState } = kept
    keptReact.useState = hooks.react.useState
    return (press) => {
      const [open, setOpen] = hooks.render(() => useKeptState(name, false))
      if (press) setOpen((value) => !value)
      return open
    }
  }
  const keptReact = {}
  const kept = load('runtime/keptState.ts', 'ios', { react: { useState: (...args) => keptReact.useState(...args) } })
  const first = draw('one')
  assert.equal(first(true), false)
  assert.equal(first(), true)
  assert.equal(draw('two')(), false)
  assert.equal(draw('one')(), true)
})

test('the find bar sits at the top of the transcript it searches, not a header height below it', async () => {
  const { ChatFindBar } = load('components/ChatFindBar.tsx', 'ios', {
    react: {
      createContext: () => ({}),
      useContext: () => null,
      useState: (value) => [value, () => {}],
      useEffect: () => {},
      useMemo: (make) => make(),
      useRef: (current) => ({ current }),
    },
    '../runtime/chatFind': { findInRows: () => [], matchKeys: () => [], nearestMatch: () => 0 },
    './Glass': { Glass: 'Glass' },
  })
  const bar = ChatFindBar({ rows: [], top: 8, onJump: () => {}, onClose: () => {} })
  assert.equal(bar.props.style.top, 8)
})

test('the approval sheet shows the full card of an approval the thread screen leaves out of its transcript', async () => {
  const { pendingApproval, approvalCommand } = await import('../src/runtime/approvals.ts')
  const { ApprovalSheet } = load('components/ApprovalSheet.tsx', 'ios', {
    react: {
      useRef: (current) => ({ current }),
      useEffect: () => {},
      useState: (initial) => [initial, () => {}],
      useCallback: (run) => run,
    },
    '../runtime/store': {
      useStore: () => ({ language: 'en', isOnline: () => true, computers: [{ id: 'a', name: 'Laptop' }] }),
    },
    './InputRequests': { useRequestLoad: () => ({}), RequestLoading: 'RequestLoading' },
    '../runtime/approvals': { pendingApproval, approvalCommand },
    './Transcript': {
      ApprovalsAboveComposer: { Provider: 'ApprovalsAboveComposer' },
      InlineRequests: { Provider: 'InlineRequests' },
      StepAside: { Provider: 'StepAside' },
      TranscriptItemView: 'TranscriptItemView',
    },
  })
  const item = {
    kind: 'permission',
    id: 'outward',
    command: 'curl',
    outward: { destination: 'example.com' },
    view: { question: { text: 'Send this?' } },
  }
  const sheet = ApprovalSheet({
    chat: { id: 'a:c', computerId: 'a', title: 'Upload', items: [item] },
    open: true,
    onClose: () => {},
  })
  const scope = find(sheet, 'ApprovalsAboveComposer')
  assert.equal(scope.props.value, false)
  assert.equal(find(scope, 'TranscriptItemView').props.item.id, 'outward')
})

test('an approval has the same answers in one row wherever it shows, and names a production deploy', () => {
  const { ApprovalAnswers, AskActions } = load('components/RequestCard.tsx', 'ios', {})
  const pressed = []
  const answers = (item, more = {}) => {
    const row = ApprovalAnswers({
      item,
      onAllow: () => pressed.push('allow'),
      onAlways: () => pressed.push('always'),
      onDeny: () => pressed.push('deny'),
      ...more,
    })
    assert.equal(row.type, AskActions)
    assert.equal(AskActions(row.props).props.value, true)
    return nodes(row).filter((node) => node.type === 'Button')
  }
  const all = answers({ inThread: true })
  assert.deepEqual(
    all.map((button) => button.props.title),
    ['Allow once', 'Always in this thread', 'Deny'],
  )
  for (const button of all) {
    assert.equal(button.props.size, undefined)
    button.props.onPress()
  }
  assert.deepEqual(pressed, ['allow', 'always', 'deny'])
  assert.deepEqual(
    answers({}).map((button) => button.props.title),
    ['Allow once', 'Deny'],
  )
  assert.equal(
    answers({ inThread: true, productionDeploy: true })[1].props.title,
    'Allow production deploys in this thread',
  )
  // What goes out has to be checked first; it can still be denied.
  assert.deepEqual(
    answers({}, { allowDisabled: true }).map((button) => !!button.props.disabled),
    [true, false],
  )
})

test('Needs you request cards retain their host and request identity and become read-only offline', async () => {
  const { pendingRequest } = await import('../src/runtime/threadActivity.ts')
  let online = true
  const read = []
  const { InputRequests } = load('components/InputRequests.tsx', 'ios', {
    react: {
      useState: (initial) => [initial, () => {}],
      useRef: (current) => ({ current }),
      useEffect: (run) => run(),
    },
    '../runtime/store': {
      useStore: () => ({
        language: 'en',
        isOnline: () => online,
        loadRequests: (chatId) => {
          read.push(chatId)
          return new Promise(() => {})
        },
      }),
    },
    '../runtime/threadActivity': { pendingRequest },
  })
  const chat = {
    computerId: 'remote',
    id: 'remote:c',
    sessionId: 's',
    items: [
      { kind: 'permission', id: 'approval', requestSource: { name: 'Child', sessionId: 'child', agentId: 'child' } },
      { kind: 'question', id: 'answered', answers: { x: 'yes' } },
    ],
  }
  const waiting = InputRequests({ chat })
  const card = find(waiting, 'TranscriptItemView')
  assert.equal(card.props.item.id, 'approval')
  assert.equal(card.props.chat.computerId, 'remote')
  assert.deepEqual(read, [])
  // A question the phone has not read, alone or beside one it has: this thread is read, so its form comes up here.
  const inputSummary = { count: 2, requests: [{ requestId: 'approval' }, { requestId: 'older' }] }
  InputRequests({ chat: { ...chat, inputSummary } })
  InputRequests({ chat: { ...chat, items: [] } })
  assert.deepEqual(read, ['remote:c', 'remote:c'])
  online = false
  assert.equal(find(InputRequests({ chat }), 'TranscriptItemView'), undefined)
})

for (const os of ['ios', 'android']) {
  test(`${os} new threads restore an existing workspace and keep browse, context and creation in that scope`, async () => {
    const values = []
    let cursor = 0
    let submitted
    const destinations = []
    const store = {
      chats: [],
      selected: 'a',
      computers: [{ id: 'a', name: 'Laptop', status: 'online' }],
      projects: [{ id: 'a:p', computerId: 'a', name: 'Project', kind: 'repo' }],
      drafts: {
        'a:new:a:p:workspace': JSON.stringify({ version: 1, mode: 'worktree', workspaceId: 'w', name: 'Login' }),
      },
      defaults: {},
      appPreferences: { a: { defaultCheckoutMode: 'current' } },
      isOnline: () => false,
      mayUse: () => true,
      setDraft: (key, text) => {
        store.drafts[key] = text
      },
      createChat: async (input) => {
        submitted = input
        return 'a:pending'
      },
    }
    const catalog = {
      rows: [
        { id: 'w', projectId: 'p', name: 'Login' },
        { id: 'wrong', projectId: 'other', name: 'Login' },
      ],
    }
    const { default: NewChat } = load('app/new.tsx', os, {
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
      react: {
        memo: (component) => component,
        useRef: (current) => ({ current }),
        useState(initial) {
          const index = cursor++
          if (!(index in values)) values[index] = typeof initial === 'function' ? initial() : initial
          return [
            values[index],
            (next) => {
              values[index] = typeof next === 'function' ? next(values[index]) : next
            },
          ]
        },
        useEffect() {},
      },
      'expo-router': {
        useRouter: () => ({ push: (path) => destinations.push(path), replace() {} }),
        useLocalSearchParams: () => ({ project: 'a:p' }),
      },
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/workspaces': workspaceChoices,
      '../runtime/useWorkspaces': { useWorkspaces: () => catalog },
      '../runtime/store': { useStore: () => store },
      '../runtime/types': { STANDALONE: 'no-project' },
      '../i18n': { useT: () => ({ browseFiles: 'Browse files' }) },
      '../components/Keyboard': {
        useKeyboardInset: () => 0,
        useKeyboardOpen: () => 0 > 0,
        KeyboardPadding: 'KeyboardPadding',
      },
    })
    const render = () => {
      cursor = 0
      return NewChat()
    }
    let tree = render()
    let composer = find(tree, 'Composer')
    assert.equal(composer.props.scope, 'worktree:w')
    assert.equal(composer.props.draftKey, 'a:new:a:p')
    assert.equal(
      nodes(tree).some((node) => node.key === 'wrong'),
      false,
    )
    // Files for the message come from + → Add a host file in this scope; the tray has no separate Browse files.
    assert.equal(
      nodes(composer.props.header).some((node) => node.props?.label === 'Browse files'),
      false,
    )
    await composer.props.onSend('Fix login', 'send', [], [])
    assert.equal(submitted.workspaceId, 'w')
    assert.equal(submitted.mode, 'worktree')
    assert.equal(submitted.computerId, 'a')
    // Changing checkout preserves the same unsent composer; its references now resolve in the explicitly chosen scope.
    nodes(tree)
      .find((node) => node.key === 'current')
      .props.onPress()
    composer = find(render(), 'Composer')
    assert.equal(composer.props.scope, 'project:p')
    assert.equal(composer.props.draftKey, 'a:new:a:p')
    assert.equal(JSON.parse(store.drafts['a:new:a:p:workspace']).mode, 'current')
    // Reopening restores the user's explicit choice rather than following a changed host default.
    values.length = 0
    store.appPreferences.a.defaultCheckoutMode = 'worktree'
    tree = render()
    await find(tree, 'Composer').props.onSend('Keep current', 'send', [], [])
    assert.equal(submitted.mode, 'current')
    assert.equal(submitted.workspaceId, undefined)
  })
}

/** Real: one copy for every component, as in the app. */
const routineList = load('../../../packages/shared/src/routineList.ts', 'ios', {
  './listView': load('../../../packages/shared/src/listView.ts', 'ios', {}),
  './routineKind': load('../../../packages/shared/src/routineKind.ts', 'ios', {}),
  './routineTriggers': routineTriggers,
})
const asideQuestion = load('runtime/asideQuestion.ts', 'ios', {})
const unsentDrafts = load('runtime/unsentDraft.ts', 'ios', { '@ramu/shared/chat/fileContext': fileContextKeys })

function hookHarness() {
  const states = [],
    setters = [],
    refs = [],
    effects = [],
    memos = []
  let stateIndex = 0,
    refIndex = 0,
    effectIndex = 0,
    memoIndex = 0
  const pending = []
  const memo = (compute, deps) => {
    const index = memoIndex++
    const previous = memos[index]
    if (previous && deps?.every((dep, i) => Object.is(dep, previous.deps?.[i]))) return previous.value
    const value = compute()
    memos[index] = { deps, value }
    return value
  }
  function effect(run, deps) {
    const index = effectIndex++
    const previous = effects[index]
    if (previous && deps?.every((dep, i) => Object.is(dep, previous.deps?.[i]))) return
    pending.push(() => {
      previous?.cleanup?.()
      effects[index] = { deps, cleanup: run() }
    })
  }
  return {
    react: {
      memo: (component) => component,
      useMemo: memo,
      useCallback: (callback, deps) => memo(() => callback, deps),

      useState(initial) {
        const index = stateIndex++
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
        setters[index] ??= (next) => {
          states[index] = typeof next === 'function' ? next(states[index]) : next
        }
        return [states[index], setters[index]]
      },
      useRef(initial) {
        const index = refIndex++
        return (refs[index] ??= { current: initial })
      },
      // Each render reads the store afresh, so a change shows on the next render.
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      useEffect: effect,
      useLayoutEffect: effect,
    },
    render(run) {
      stateIndex = refIndex = effectIndex = memoIndex = 0
      const tree = run()
      while (pending.length) pending.shift()()
      return tree
    },
    dispose() {
      for (const effect of effects) effect?.cleanup?.()
    },
  }
}
/** Each login card Plan usage lists; its windows are the readings of its row. */
const logins = (tree) => nodes(tree).filter((node) => node.type?.name === 'LoginCard')
/** Renders the sheet's plan limits in place, in the same render, so its hooks run with the sheet's. */
const withPlanLimits = (tree) => {
  if (!tree || typeof tree !== 'object') return tree
  if (tree.type?.name === 'PlanLimits') return withPlanLimits(tree.type(tree.props))
  const children = tree.props?.children
  if (children === undefined) return tree
  const expand = (child) => (Array.isArray(child) ? child.map(expand) : withPlanLimits(child))
  return { ...tree, props: { ...tree.props, children: expand(children) } }
}
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
  for (let i = 0; i < 8; i++) await Promise.resolve()
}
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

for (const os of ['ios', 'android']) {
  test(`${os} usage details follow account events and discard responses after host changes or dismissal`, async () => {
    const presentation = await import('../../../packages/shared/src/usage/presentation.ts')
    const providers = await import('../../../packages/shared/src/providers/providers.ts')
    const hooks = hookHarness()
    const listeners = new Map()
    const requests = []
    const store = {
      language: 'en',
      computers: [
        { id: 'a', name: 'Laptop' },
        { id: 'b', name: 'Server' },
      ],
      appPreferences: {},
      usage: {},
      isOnline: () => true,
      mayUse: () => true,
      invoke: (host, method) => {
        const request = { host, method, ...deferred() }
        requests.push(request)
        return request.promise
      },
      subscribe: (host, listener) => {
        listeners.set(host, listener)
        return () => listeners.delete(host)
      },
    }
    const { PlanUsageSheet } = load('components/PlanUsage.tsx', os, {
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      react: hooks.react,
      '@ramu/shared/usage/presentation': presentation,
      '@ramu/shared/providers/providers': providers,
      '../runtime/store': { useStore: () => store },
      '../runtime/types': { providerNames: { 'claude-code': 'Claude' } },
    })
    let props = { hosts: ['a'], open: true, onClose() {} }
    const render = () => hooks.render(() => withPlanLimits(PlanUsageSheet(props)))
    const readings = () => logins(render()).flatMap((node) => node.props.row.readings)
    render()
    assert.equal(requests[0].method, 'usage.accounts')
    listeners.get('a')('usage:changed')
    const row = (usedPercent, accountId = 'work') => ({
      provider: 'claude-code',
      accountId,
      window: 'weekly',
      usedPercent,
      updatedAt: Date.now(),
      status: 'ok',
    })
    requests[1].resolve([row(42)])
    await settle()
    requests[0].resolve([row(1)])
    await settle()
    assert.equal(readings()[0].usedPercent, 42, 'older account reads cannot replace a newer event reading')
    listeners.get('a')('usage:changed')
    listeners.get('a')('usage:changed')
    requests[3].resolve([row(43)])
    await settle()
    requests[2].reject(Error('Old connection failed'))
    await settle()
    assert.equal(readings()[0].usedPercent, 43)
    assert.equal(
      nodes(render()).some(
        (node) => typeof node.props?.children === 'string' && node.props.children.includes('Could not load accounts'),
      ),
      false,
    )

    // Opened for another login, every plan still shows; none is marked as the one it was opened for.
    props = { ...props, chosen: { provider: 'claude-code', accountId: 'personal' } }
    assert.equal(readings()[0].usedPercent, 43, 'every plan stays listed, not only the chosen one')
    assert.equal(logins(render())[0].props.row.chosen, false, 'a login it was not opened for is never marked')
    props = { ...props, chosen: undefined, hosts: ['b'] }
    render()
    assert.equal(listeners.has('a'), false)
    assert.equal(readings().length, 0)
    requests.at(-1).resolve([row(64)])
    await settle()
    assert.equal(readings()[0].usedPercent, 64)
    listeners.get('b')('usage:changed')
    const late = requests.at(-1)
    props = { ...props, open: false }
    render()
    late.resolve([row(99)])
    await settle()
    assert.equal(readings()[0].usedPercent, 64)
    assert.equal(listeners.size, 0, 'closing the sheet stops account event reads')
    hooks.dispose()
  })
}

test('usage refresh explains a failure, preserves data and opens the selected host settings', async () => {
  const presentation = await import('../../../packages/shared/src/usage/presentation.ts')
  const providers = await import('../../../packages/shared/src/providers/providers.ts')
  const hooks = hookHarness()
  const calls = [],
    destinations = []
  let closed = 0,
    selected
  const reading = { provider: 'claude-code', window: 'five_hour', usedPercent: 15, updatedAt: Date.now(), status: 'ok' }
  const store = {
    language: 'en',
    computers: [{ id: 'a', name: 'Laptop' }],
    appPreferences: {},
    usage: { a: [reading] },
    isOnline: () => true,
    mayUse: () => true,
    subscribe: () => () => {},
    select: (id) => {
      selected = id
    },
    invoke: async (host, method) => {
      calls.push([host, method])
      if (method === 'usage.refresh') throw Error('Refresh refused')
      return [reading]
    },
  }
  const { PlanUsageSheet } = load('components/PlanUsage.tsx', 'android', {
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    react: hooks.react,
    'expo-router': { useRouter: () => ({ push: (path) => destinations.push(path) }) },
    '@ramu/shared/usage/presentation': presentation,
    '@ramu/shared/providers/providers': providers,
    '../runtime/store': { useStore: () => store },
    '../runtime/types': { providerNames: { 'claude-code': 'Claude' } },
  })
  const render = () =>
    hooks.render(() =>
      withPlanLimits(
        PlanUsageSheet({
          hosts: ['a'],
          open: true,
          onClose: () => {
            closed++
          },
        }),
      ),
    )
  const action = (tree, label) => nodes(tree).find((node) => node.type === 'Chip' && node.props.label === label)
  render()
  await settle()
  action(render(), 'Refresh usage').props.onPress()
  await settle()
  const tree = render()
  assert.equal(logins(tree)[0].props.row.readings[0].usedPercent, 15)
  assert.deepEqual(calls, [
    ['a', 'usage.accounts'],
    ['a', 'usage.refresh'],
  ])
  assert.ok(
    nodes(tree).some(
      (node) => typeof node.props?.children === 'string' && node.props.children.includes('Refresh unavailable'),
    ),
  )
  nodes(tree)
    .find((node) => node.type === 'SheetOption' && node.props.title === 'Models & access settings')
    .props.onPress()
  assert.equal(selected, 'a')
  assert.equal(closed, 1)
  assert.deepEqual(destinations, ['/settings/providers'])
  assert.deepEqual(calls, [
    ['a', 'usage.accounts'],
    ['a', 'usage.refresh'],
  ])
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} Home Explorer browses the chosen existing workspace without creating a task`, async () => {
    const hooks = hookHarness()
    const calls = [],
      destinations = []
    const store = {
      drafts: {},
      rememberExplorer() {},
      projects: [{ id: 'remote:p', computerId: 'remote', name: 'Project' }],
      chats: [],
      computers: [{ id: 'remote', name: 'Server' }],
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      invoke: async (host, method, ...args) => {
        calls.push([host, method, ...args])
        if (method === 'files.explorerBindings')
          return [{ repoId: 'r', repoName: 'Repo', taskBranch: 'ramu/login', cwd: '/work/login', setupState: 'ready' }]
        if (method === 'files.browse')
          return { entries: [{ name: 'README.md', path: 'README.md', kind: 'file' }], truncated: false }
        if (method === 'git.status') return { entries: [{ path: 'README.md', unstaged: 'modified', staged: null }] }
        throw Error(`Unexpected ${method}`)
      },
    }
    const { default: Explorer } = load('app/explorer.tsx', os, {
      react: hooks.react,
      'expo-router': {
        useRouter: () => ({ push: (path) => destinations.push(path) }),
        useLocalSearchParams: () => ({}),
        useFocusEffect() {},
      },
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [{ id: 'w', projectId: 'p', name: 'Login' }] }) },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({ currentCheckout: 'Current checkout', existingWorkspace: 'Existing workspace' }) },
    })
    const render = () => hooks.render(() => Explorer())
    const list = find(render(), 'PageLegendList')
    const projectRow = list.props.renderItem({ item: list.props.data[0] })
    projectRow.props.onPress()
    const picker = find(render(), 'PageLegendList').props.ListEmptyComponent
    nodes(picker)
      .find((node) => node.key === 'w')
      .props.onPress()
    render()
    await settle()
    const files = find(render(), 'PageLegendList')
    // One repository opens at its root, with no step up above its files.
    assert.deepEqual(
      Array.from(files.props.data, (row) => row.entry?.path),
      ['README.md'],
    )
    const readme = find(files.props.renderItem({ item: files.props.data[0], index: 0 }), 'Row')
    // The file's Git change shows as Source Control's letter, and is read out with its name.
    assert.equal(readme.props.accessibilityLabel, 'README.md, Modified')
    readme.props.onPress()
    assert.deepEqual(JSON.parse(JSON.stringify(destinations)), [
      { pathname: '/file', params: { computer: 'remote', ctx: 'worktree:w', repoId: 'r', path: 'README.md' } },
    ])
    assert.deepEqual(calls, [
      ['remote', 'files.explorerBindings', 'worktree:w'],
      ['remote', 'git.status', 'worktree:w', 'r'],
      ['remote', 'files.browse', 'worktree:w', 'r', ''],
    ])
    assert.ok(nodes(files.props.ListHeaderComponent).some((node) => node.props?.children === '/work/login'))
    hooks.dispose()
  })
}

test('file suggestions qualify cached catalogs by host even when scope and repository IDs collide', async () => {
  const hooks = hookHarness()
  const calls = []
  const store = {
    appPreferences: {},
    chats: [],
    catalogs: {},
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (host, method) => {
      calls.push([host, method])
      if (method === 'files.all') return [{ repoId: 'r', path: `${host}.ts` }]
      if (method === 'skills.list') return []
      if (method === 'tasks.bindings') return [{ repoId: 'r', repoName: host }]
    },
  }
  const { useComposerSuggest } = load('components/ComposerSuggest.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
  })
  let props = { computerId: 'a', scope: 'project:p', text: '@', caret: 1 }
  const render = () => hooks.render(() => useComposerSuggest(props))
  render()
  await settle()
  assert.equal(render().choices.find((choice) => choice.kind === 'File').file.path, 'a.ts')
  props = { ...props, computerId: 'b' }
  assert.equal(
    render().choices.some((choice) => choice.kind === 'File'),
    false,
    'never exposes the old host catalog while the new host loads',
  )
  await settle()
  assert.equal(render().choices.find((choice) => choice.kind === 'File').file.path, 'b.ts')
  assert.equal(calls.filter(([host]) => host === 'b').length, 3)
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} new-thread skill discovery uses the selected checkout and late results cannot open another scope's picker`, async () => {
    const hooks = hookHarness()
    const requests = []
    let sent
    const store = {
      drafts: { 'host:new:p': 'Review this file' },
      selected: 'host',
      chats: [],
      missingMethods: {},
      appPreferences: {},
      isOnline: () => true,
      mayUse: () => true,
      clearComposerDraft: () => true,
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      invoke: (host, method, scope) => {
        const request = { host, method, scope, ...deferred() }
        requests.push(request)
        return request.promise
      },
    }
    const { Composer } = load(
      'components/Composer.tsx',
      os,
      {
        react: hooks.react,
        './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
        './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
        '@ramu/shared/chat/composerDraft': {
          composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
        },
        '../runtime/store': { useStore: () => store },
        '../i18n': { useT: () => ({}) },
        './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
      },
      // The menu's next step waits for the sheet to close; run it at once here.
      {
        setTimeout: (run) => {
          run()
          return 0
        },
        clearTimeout() {},
      },
    )
    let props = {
      computerId: 'host',
      scope: 'worktree:w',
      draftKey: 'host:new:p',
      running: false,
      model: { provider: 'claude-code', model: 'opus' },
      onModel() {},
      onSend: async (...args) => {
        sent = args
      },
    }
    const render = () => hooks.render(() => Composer(props))
    const action = (tree, text) => nodes(tree).find((node) => node.type === 'SheetOption' && node.props.title === text)
    render()
    assert.equal(action(render(), 'Add a host file'), undefined)
    assert.equal(action(render(), 'Enter a command'), undefined)
    action(render(), 'Use a skill').props.onPress()
    assert.equal(requests[0].scope, 'worktree:w')
    assert.equal(requests[0].method, 'skills.list')
    props = { ...props, scope: 'worktree:other' }
    render()
    requests[0].resolve([{ name: 'Old skill', description: 'Old', path: 'old.md' }])
    await settle()
    assert.equal(
      nodes(render()).some((node) => node.type === 'Sheet' && node.props.open && node.props.title === 'Host skills'),
      false,
    )
    action(render(), 'Use a skill').props.onPress()
    requests[1].resolve([{ name: 'New skill', description: 'New', path: 'new.md' }])
    await settle()
    action(render(), 'New skill').props.onPress()
    render()
    assert.match(store.drafts['host:new:p'], /Use the host skill at new.md/)
    assert.equal(sent, undefined, 'adding context never submits the message')
    nodes(render())
      .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
      .props.onPress()
    await settle()
    assert.match(sent[0], /Review this file[\s\S]*Use the host skill at new.md/)
    assert.equal(requests[1].scope, 'worktree:other')
    hooks.dispose()
  })
}

test('workspace catalogs discard late hosts, explain failures and clear disconnected scope', async () => {
  const hooks = hookHarness()
  const requests = [],
    listeners = new Map()
  let online = true
  const store = {
    isOnline: () => online,
    mayUse: () => true,
    invoke: (host, method) => {
      const request = { host, method, ...deferred() }
      requests.push(request)
      return request.promise
    },
    subscribe: (host, listener) => {
      listeners.set(host, listener)
      return () => listeners.delete(host)
    },
  }
  const { useWorkspaces } = load('runtime/useWorkspaces.ts', 'ios', {
    react: hooks.react,
    './store': { useStore: () => store },
  })
  let host = 'a'
  const render = () => hooks.render(() => useWorkspaces(host))
  render()
  host = 'b'
  render()
  requests[0].resolve([{ id: 'w', projectId: 'p', name: 'Wrong host' }])
  await settle()
  assert.equal(render().rows.length, 0)
  requests[1].reject(Error('Could not list workspaces'))
  await settle()
  assert.match(render().error, /Could not list workspaces/)
  render().refresh()
  render()
  requests[2].resolve([{ id: 'w', projectId: 'p', name: 'Correct host' }])
  await settle()
  assert.equal(render().rows[0].name, 'Correct host')
  assert.equal(listeners.has('a'), false)
  listeners.get('b')('workspace:changed')
  render()
  online = false
  render()
  requests.at(-1).resolve([{ id: 'w', name: 'Late data' }])
  await settle()
  assert.equal(render().rows.length, 0)
  assert.equal(listeners.size, 0)
  assert.ok(requests.every((request) => request.method === 'workspaces.list'))
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} Rename offers a suggestion that only fills the field, and Save is the one thing that stores a name`, async () => {
    const hooks = hookHarness()
    const calls = []
    const request = deferred()
    let online = true
    const store = {
      language: 'en',
      computers: [{ id: 'remote', status: 'online', access: 'owner' }],
      isOnline: () => online,
      mayUse: () => true,
      invoke: (...args) => {
        calls.push(args)
        return request.promise
      },
      refresh: async () => {},
    }
    const { ChatActionsSheet } = load('components/ChatActions.tsx', os, {
      react: hooks.react,
      '../runtime/identities': { useHostIdentities: () => null, projectIdentity: () => null },
      '../runtime/store': { useStore: () => store },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      './NameForm': { NameForm: 'NameForm' },
      '../runtime/renameDraft': { suggestName: (calls) => calls.suggest() },
      '../runtime/groupRuns': { runsBy },
    })
    let chat = {
      id: 'remote:task',
      computerId: 'remote',
      taskId: 'task',
      projectId: 'project',
      title: 'My chosen title',
      pinnedAt: null,
      status: 'idle',
      mode: 'current',
      settings: { provider: 'codex', model: 'chosen' },
      titleGenerationState: 'pending',
    }
    let rename = true
    const render = () => hooks.render(() => ChatActionsSheet({ chat, open: true, rename, onClose() {} }))
    const form = (tree) => nodes(tree).find((node) => node.type === 'NameForm')
    // The form opens with the sheet, once its effect has run.
    render()
    // While the host names the thread by itself there is nothing to suggest, but the field stays editable.
    assert.equal(form(render()).props.suggest, undefined)
    assert.equal(form(render()).props.disabled, false)
    chat = { ...chat, titleGenerationState: 'failed' }
    const { suggest, onSave } = form(render()).props
    request.resolve({ title: 'New title' })
    assert.equal((await suggest()).title, 'New title')
    // Asking only drafts a name: no rename, no save, nothing stored on the host.
    assert.deepEqual(
      calls.map((call) => call[1]),
      ['tasks.suggestTitle'],
    )
    assert.equal(typeof onSave, 'function')
    online = false
    assert.equal(form(render()).props.disabled, true)
    // The sheet lists the thread's actions in the shared menu's order, as the desktop does; naming is in Rename only.
    online = true
    rename = false
    chat = { ...chat, titleGenerationState: 'done' }
    hooks.dispose()
    const again = hookHarness()
    const { ChatActionsSheet: Sheet2 } = load('components/ChatActions.tsx', os, {
      react: again.react,
      '../runtime/identities': { useHostIdentities: () => null, projectIdentity: () => null },
      '../runtime/store': { useStore: () => store },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '../runtime/groupRuns': { runsBy },
    })
    assert.deepEqual(
      nodes(again.render(() => Sheet2({ chat, open: true, onClose() {} })))
        .filter((node) => node.type === 'SheetOption')
        .map((node) => node.props.title),
      [
        'Rename…',
        'Pin',
        'Copy link',
        'Copy conversation as text',
        'Pull requests…',
        'Schedule a message…',
        'Follow in project…',
        'Report a problem…',
        'Mark done',
        'Archive',
        'Delete…',
      ],
    )
    // A chat draws the same list as the desktop, from the shared model: no Mark done, pull requests or reports.
    const inApp = { ...chat, projectId: 'no-project', channel: { id: 'ramu-chat', name: 'Chat', inApp: true } }
    const { threadMenu, threadMenuFacts } = sharedModule('chat/threadMenu')
    assert.deepEqual(
      nodes(again.render(() => Sheet2({ chat: inApp, open: true, onClose() {} })))
        .filter((node) => node.type === 'SheetOption')
        .map((node) => node.props.title),
      // Spread into this test's realm: the shared module loads in its own.
      [
        ...threadMenu(threadMenuFacts(inApp, { viewOnly: false }))
          .flat()
          .map((item) => item.label),
      ],
    )
    again.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} file previews append to the source thread draft once and never start or submit work`, async () => {
    const hooks = hookHarness()
    const calls = [],
      destinations = []
    const store = {
      computers: [{ id: 'remote', status: 'online', name: 'Server' }],
      projects: [{ id: 'remote:p', computerId: 'remote' }],
      chats: [{ id: 'remote:chat', computerId: 'remote', taskId: 'task', projectId: 'remote:p' }],
      drafts: { 'remote:chat:task': '> Keep quote\n\nReview this', 'remote:chat:task:attachments': '[{"id":"image"}]' },
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (args[1] === 'files.explorerBindings') return [{ repoId: 'r', repoName: 'Repo', setupState: 'ready' }]
        if (args[1] === 'files.read') return { content: '# Read me' }
        throw Error(`Unexpected ${args[1]}`)
      },
      addExplorerFile(input) {
        const next = explorerDrafts.addExplorerFile(store, input)
        store.drafts = next.drafts
        return next.destination
      },
    }
    const labels = { addToMessage: 'Add to message', showInExplorer: 'Show in Explorer' }
    const { FileViewer } = load('components/FileViewer.tsx', os, {
      './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
      react: hooks.react,
      'expo-router': {
        useRouter: () => ({ dismissTo: (to) => destinations.push(to), push: (to) => destinations.push(to) }),
      },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => labels },
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
      '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
    })
    const render = () =>
      hooks.render(() => FileViewer({ computerId: 'remote', contextId: 'task', repoId: 'r', path: 'README.md' }))
    render()
    await settle()
    render()
    await settle()
    const button = nodes(render()).find(
      (node) => node.type === 'FloatingActionButton' && node.props.label === labels.addToMessage,
    )
    assert.equal(button.props.disabled, false)
    const adding = button.props.onPress()
    button.props.onPress()
    await adding
    assert.equal(store.drafts['remote:chat:task'], '> Keep quote\n\nReview this')
    assert.equal(store.drafts['remote:chat:task:attachments'], '[{"id":"image"}]')
    assert.deepEqual(JSON.parse(store.drafts['remote:chat:task:context']), [
      { repoId: 'r', path: 'README.md', source: 'mention', referenceOnly: true },
    ])
    assert.deepEqual(JSON.parse(JSON.stringify(destinations)), [
      { pathname: '/chat/[id]', params: { id: 'remote:chat' } },
    ])
    assert.deepEqual(
      calls.map((call) => call[1]),
      ['files.explorerBindings', 'files.read'],
    )
    hooks.dispose()
  })

  test(`${os} a Home file start preserves the ordinary draft and a failed save stays in the preview`, async () => {
    const hooks = hookHarness()
    const destinations = []
    let fail = true
    const store = {
      computers: [{ id: 'host', name: 'Laptop', status: 'online' }],
      projects: [{ id: 'host:p', computerId: 'host' }],
      chats: [],
      drafts: { 'host:new:host:p': 'Urgent unrelated draft' },
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (_host, method) =>
        method === 'files.explorerBindings'
          ? [{ repoId: 'r', repoName: 'Repo', setupState: 'ready' }]
          : { content: 'Contents' },
      addExplorerFile(input) {
        if (fail) throw Error('Storage full')
        const next = explorerDrafts.addExplorerFile(store, input)
        store.drafts = next.drafts
        return next.destination
      },
    }
    const labels = {
      newThreadWithFile: 'New thread with file',
      fileDraftFailed: 'Could not add; draft kept',
      showInExplorer: 'Show in Explorer',
    }
    const { FileViewer } = load('components/FileViewer.tsx', os, {
      './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
      react: hooks.react,
      'expo-router': {
        useRouter: () => ({
          push: (to) => destinations.push({ kind: 'push', to }),
          dismissTo: (to) => destinations.push({ kind: 'dismiss', to }),
        }),
      },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => labels },
      '../runtime/useWorkspaces': {
        useWorkspaces: () => ({ host: 'host', rows: [{ id: 'w', projectId: 'p', name: 'Feature' }] }),
      },
      '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
    })
    const render = () =>
      hooks.render(() => FileViewer({ computerId: 'host', contextId: 'worktree:w', repoId: 'r', path: 'README.md' }))
    render()
    await settle()
    render()
    await settle()
    const action = () =>
      nodes(render()).find(
        (node) => node.type === 'FloatingActionButton' && node.props.label === labels.newThreadWithFile,
      )
    await action().props.onPress()
    assert.equal(destinations.length, 0)
    assert.equal(store.drafts['host:new:host:p'], 'Urgent unrelated draft')
    assert.ok(nodes(render()).some((node) => node.props?.children === labels.fileDraftFailed))
    fail = false
    await action().props.onPress()
    assert.equal(destinations[0].kind, 'push', 'a Home start never reuses a differently scoped mounted New screen')
    assert.deepEqual(JSON.parse(JSON.stringify(destinations[0].to)), {
      pathname: '/new',
      params: { computer: 'host', project: 'host:p', draftContext: 'worktree:w' },
    })
    const key = explorerDrafts.newComposerKey('host', 'host:p', 'worktree:w')
    assert.equal(JSON.parse(store.drafts[`${key}:workspace`]).workspaceId, 'w')
    assert.equal(store.drafts['host:new:host:p'], 'Urgent unrelated draft')
    hooks.dispose()
  })
}

test('a file’s header offers what applies to it: Find beside ⋯, and Edit only where the file can be edited', async () => {
  const shown = async ({ mayUse = true, ...file }, props = {}) => {
    const hooks = hookHarness()
    const store = {
      computers: [{ id: 'a', status: 'online', ...(mayUse ? {} : { access: 'viewer' }) }],
      chats: [],
      projects: [],
      isOnline: () => true,
      mayUse: () => mayUse,
      watch: () => () => {},
      subscribe: () => () => {},
      invoke: async (_host, method) =>
        method === 'files.explorerBindings'
          ? [{ repoId: 'r', repoName: 'Repo', cwd: '/r', setupState: 'ready' }]
          : file,
    }
    const { FileViewer } = load('components/FileViewer.tsx', 'ios', {
      './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
      './FindBar': { FindBar: 'FindBar' },
      './Keyboard': { KeyboardPadding: 'KeyboardPadding' },
      '../components/Screen': {
        Header: 'Header',
        HeaderButton: 'HeaderButton',
        HeaderMenu: 'HeaderMenu',
        PageLegendList: 'PageLegendList',
        Screen: 'Screen',
        ActionError: 'ActionError',
      },
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({ showInExplorer: 'Show in Explorer', copyPath: 'Copy path' }) },
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
      '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
    })
    const render = () =>
      hooks.render(() =>
        FileViewer({ computerId: 'a', contextId: 'project:p', repoId: 'r', path: 'notes.txt', ...props }),
      )
    for (let turn = 0; turn < 3; turn++) {
      render()
      await settle()
    }
    const header = nodes(find(render(), 'Header').props.right)
    hooks.dispose()
    return {
      buttons: header.filter((node) => node.type === 'HeaderButton').map((node) => node.props.label),
      menu: Array.from(header.find((node) => node.type === 'HeaderMenu')?.props.actions ?? [], ({ label }) => label),
    }
  }
  const rest = ['Show in Explorer', 'Copy path']
  assert.deepEqual(await shown({ content: 'one', hash: 'h' }), { buttons: ['Find in file'], menu: ['Edit', ...rest] })
  // Only shown: this device may not write, or the host sent no version to save against.
  assert.deepEqual(await shown({ content: 'one', hash: 'h', mayUse: false }), { buttons: ['Find in file'], menu: rest })
  assert.deepEqual(await shown({ content: 'one' }), {
    buttons: ['Find in file'],
    menu: rest,
  })
  // Neither words to find nor text to change.
  assert.deepEqual(await shown({ content: 'x', hash: 'h' }, { path: 'clip.mp4' }), { buttons: [], menu: rest })
})

test('Find in an open file marks every match in it, and in an edit gives the text, cursor and keyboard back', async () => {
  const hooks = hookHarness()
  const calls = []
  const store = {
    computers: [{ id: 'a', status: 'online' }],
    chats: [],
    projects: [],
    isOnline: () => true,
    mayUse: () => true,
    watch: () => () => {},
    subscribe: () => () => {},
    invoke: async (_host, method) =>
      method === 'files.explorerBindings'
        ? [{ repoId: 'r', repoName: 'Repo', cwd: '/r', setupState: 'ready' }]
        : { content: '# One\none two\nthree One', hash: 'h' },
  }
  const { FileViewer } = load('components/FileViewer.tsx', 'ios', {
    './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
    './FindBar': { FindBar: 'FindBar' },
    './Keyboard': { KeyboardPadding: 'KeyboardPadding' },
    '../components/Screen': {
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      HeaderMenu: 'HeaderMenu',
      PageLegendList: 'PageLegendList',
      Screen: 'Screen',
      ActionError: 'ActionError',
    },
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({ showInExplorer: 'Show in Explorer', copyPath: 'Copy path' }) },
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
    '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
  })
  const render = () =>
    hooks.render(() => FileViewer({ computerId: 'a', contextId: 'project:p', repoId: 'r', path: 'README.md' }))
  const headerActions = () => nodes(find(render(), 'Header').props.right)
  const press = (label) =>
    headerActions()
      .find((node) => node.type === 'HeaderButton' && node.props.label === label)
      .props.onPress()
  const pick = (label) =>
    headerActions()
      .find((node) => node.type === 'HeaderMenu')
      .props.actions.find((action) => action.label === label)
      .onPress()
  const buttonNames = () =>
    headerActions()
      .filter((node) => node.type === 'HeaderButton')
      .map((node) => node.props.label)
  const bar = () => find(render(), 'FindBar')
  /** The marks of each line, as the list draws them. */
  const marks = () => {
    const list = find(render(), 'PageLegendList')
    return Array.from(list.props.data, (item, index) => {
      const line = list.props.renderItem({ item, index }).props
      return { columns: Array.from(line.matches ?? [], (match) => match.column), current: line.current }
    })
  }
  render()
  await settle()
  render()
  await settle()

  assert.deepEqual(
    Array.from(headerActions().find((node) => node.type === 'HeaderMenu').props.actions, (action) => action.label),
    ['Edit', 'Show in Explorer', 'Copy path'],
  )
  assert.deepEqual(buttonNames(), ['Find in file'])
  // A rendered document shows its source, where words can be marked.
  assert.ok(!nodes(render()).some((node) => node.type === 'PageLegendList'))
  press('Find in file')
  bar().props.onQuery('one')
  assert.equal(bar().props.count, 3)
  assert.deepEqual(marks(), [
    { columns: [2], current: 2 },
    { columns: [0], current: undefined },
    { columns: [6], current: undefined },
  ])
  bar().props.onStep(-1)
  assert.equal(bar().props.current, 2, 'up from the first goes round to the last')
  nodes(bar().props.children)
    .find((node) => node.props?.label === 'Match case')
    .props.onPress()
  assert.equal(bar().props.count, 1)
  assert.equal(bar().props.current, 0)
  bar().props.onQuery('One')
  assert.equal(bar().props.count, 2)
  bar().props.onClose()
  assert.ok(!nodes(render()).some((node) => node.type === 'FindBar'))
  assert.deepEqual(
    marks().map((line) => line.columns.length),
    [0, 0, 0],
  )

  pick('Edit')
  // While editing nothing hides behind a menu: Save is always one tap.
  assert.deepEqual(buttonNames(), ['Find in file', 'Cancel', 'Save'])
  assert.ok(!headerActions().some((node) => node.type === 'HeaderMenu'))
  const field = () => nodes(render()).find((node) => node.type === 'TextInput')
  field().props.ref.current = {
    focus: () => calls.push('focus'),
    setSelection: (start, end) => calls.push([start, end]),
  }
  assert.ok(!nodes(render()).some((node) => node.type === 'PageLegendList'))
  field().props.onChangeText('# One\none One\nunsaved One')
  field().props.onSelectionChange({ nativeEvent: { selection: { start: 7, end: 7 } } })
  press('Find in file')
  assert.equal(field().props.style.display, 'none', 'the field stays, with its undo')
  assert.equal(bar().props.count, 3, 'the text as edited, capitals still matched')
  assert.equal(bar().props.current, 1, 'from the cursor on')
  assert.deepEqual(marks()[1], { columns: [4], current: 4 })
  assert.ok(headerActions().some((node) => node.props?.label === 'Save'))
  bar().props.onClose()
  assert.equal(field().props.style.display, 'flex')
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), ['focus', [10, 13]])

  // With nothing found, the cursor is left alone.
  calls.length = 0
  press('Find in file')
  bar().props.onQuery('nowhere')
  bar().props.onClose()
  assert.equal(field().props.style.display, 'flex')
  assert.deepEqual(calls, ['focus'])
  hooks.dispose()
})

for (const host of ['new', 'older', 'viewer'])
  test(`a run’s Changes on ${host === 'viewer' ? 'a device that only reads' : `${host === 'new' ? 'a new' : 'an older'} host`}: the run is under the title, and a general comment names no file`, async () => {
    const hooks = hookHarness()
    const calls = []
    const file = { id: 'f1', repoId: 'r', repoName: 'Repo', path: 'CHANGELOG.md', status: 'modified' }
    const run = (id, more = {}) => ({ id, createdAt: 1, state: 'ready', comments: [], files: [file], ...more })
    const reviews = [run('two'), run('one', { state: 'failed' })]
    const store = {
      language: 'en',
      computers: [{ id: 'a', status: 'online', ...(host === 'viewer' ? { access: 'viewer' } : {}) }],
      chats: [],
      invoke: async (_host, method, ...args) => {
        if (method === 'reviews.list') return reviews
        if (method === 'reviews.get')
          return {
            ...reviews.find((each) => each.id === args[0]),
            files: [{ ...file, oldContent: 'a', newContent: 'b' }],
          }
        if (method === 'reviews.sendComments' && host === 'older' && !args[1].length)
          throw new Error('Select unsent comments first')
        calls.push([method, ...args])
      },
    }
    const { default: Changes } = load('app/chat/[id]/changes.tsx', 'ios', {
      react: hooks.react,
      'expo-router': { useLocalSearchParams: () => ({ id: 'a:t' }), useRouter: () => ({}) },
      '../../../runtime/store': {
        useStore: () => store,
        useChat: () => ({ id: 'a:t', taskId: 't', computerId: 'a', sessionId: 's', branch: 'main' }),
      },
      '../../../runtime/openFile': { useOpenFile: () => ({ open() {} }) },
      '../../../runtime/useHostChanges': { useHostChanges() {} },
      '../../../runtime/viewedFiles': { useViewedFiles: () => ({ viewedMarks: {}, markViewed() {} }) },
      '@ramu/shared/review/viewed': { changeViewed: () => false, changeViewedKey: () => '' },
      '@ramu/shared/review/runComment': sharedModule('review/runComment'),
      '@ramu/shared/chat/chatDates': { formatChatDate: () => 'Today 00.18' },
      '../../../runtime/diff': { changedFile: (path, repo) => ({ path, repo, additions: 1, deletions: 0, lines: [] }) },
      '../../../components/ReviewFiles': {
        reviewRows: (files) => files.map((each) => ({ file: each })),
        ReviewProgress: 'ReviewProgress',
        RunReviewBar: 'RunReviewBar',
        ReviewComposer: 'ReviewComposer',
        FileReview: 'FileReview',
        ReviewListRow: 'ReviewListRow',
        LineCounts: 'LineCounts',
        sendCommentsLabel: (count) => `Send ${count}`,
      },
      '../../../components/Screen': {
        Header: 'Header',
        HeaderMenu: 'HeaderMenu',
        PageLegendList: 'PageLegendList',
        Screen: 'Screen',
      },
    })
    const draw = async () => {
      for (let turn = 0; turn < 3; turn++) {
        hooks.render(() => Changes())
        await settle()
      }
      return hooks.render(() => Changes())
    }
    let tree = await draw()
    const header = () => find(tree, 'Header').props
    const line = () => nodes(header().subtitle).find((node) => node.type === 'T').props.children
    assert.match(String(line()), /2.* · Today 00\.18$/, 'a finished run says no state, and the branch is not here')
    const bar = find(tree, 'RunReviewBar').props
    assert.deepEqual([bar.files.length, bar.waiting], [1, 0])
    if (host === 'viewer') {
      assert.equal(header().right, undefined)
      assert.deepEqual([bar.onSend, bar.onComment], [undefined, undefined])
      hooks.dispose()
      return
    }
    assert.deepEqual(
      Array.from(header().right.props.actions, ({ label, destructive, disabled }) => [label, destructive, disabled]),
      [['Undo run', true, undefined]],
    )
    bar.onComment()
    tree = await draw()
    const composer = () => nodes(tree).find((node) => node.type === 'ReviewComposer').props
    composer().onChange('  Split this up ')
    tree = await draw()
    composer().onSubmit()
    tree = await draw()
    assert.equal(calls.length, 1)
    const [method, ...args] = JSON.parse(JSON.stringify(calls[0]))
    if (host === 'new') {
      assert.equal(method, 'reviews.sendComments')
      assert.deepEqual(args, ['two', [], 'Split this up'])
    } else {
      assert.equal(method, 'agent.submit')
      assert.equal(args[0], 's')
      assert.match(args[1], /^Split this up\n\n<ramu-context>\nThis is a general comment/)
    }
    assert.equal(composer().value, '')
    // Another run is picked from the line under the title; one that failed says so.
    header().onTitlePress()
    tree = await draw()
    nodes(tree)
      .filter((node) => node.type === 'SheetOption')[1]
      .props.onPress()
    tree = await draw()
    assert.match(String(line()), /failed$/)
    hooks.dispose()
  })

test('file previews discard late host reads and an absent standalone binding never allocates a folder', async () => {
  const hooks = hookHarness()
  const reads = []
  const pending = deferred()
  const store = {
    computers: [
      { id: 'a', status: 'online' },
      { id: 'b', status: 'online' },
    ],
    chats: [],
    projects: [],
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (host, method) => {
      reads.push([host, method])
      if (host === 'a') return pending.promise
      return []
    },
  }
  const { FileViewer } = load('components/FileViewer.tsx', 'ios', {
    './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({ fileScopeUnavailable: 'Scope unavailable' }) },
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
    '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
  })
  let props = { computerId: 'a', contextId: 'unstarted', repoId: 'r', path: 'README.md' }
  const render = () => hooks.render(() => FileViewer(props))
  render()
  props = { ...props, computerId: 'b' }
  render()
  await settle()
  pending.resolve([{ repoId: 'r', setupState: 'ready' }])
  await settle()
  const tree = render()
  assert.deepEqual(reads, [
    ['a', 'files.explorerBindings'],
    ['b', 'files.explorerBindings'],
  ])
  assert.ok(nodes(tree).some((node) => node.props?.children === 'Scope unavailable'))
  assert.ok(!nodes(tree).some((node) => node.type === 'FloatingActionButton'))
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} Show in Explorer opens the folder holding the file, and Back and the crumbs climb one folder at a time`, async () => {
    const hooks = hookHarness()
    const calls = [],
      navigations = [],
      scrolls = [],
      frames = new Map()
    let frameId = 0
    let prevent
    let params = { computer: 'a', ctx: 'project:p', repoId: 'r2', path: 'src/deep/README.md', revealId: 'one' }
    const directories = {
      '': [{ name: 'src', path: 'src', kind: 'dir' }],
      src: [{ name: 'deep', path: 'src/deep', kind: 'dir' }],
      'src/deep': [{ name: 'README.md', path: 'src/deep/README.md', kind: 'file' }],
    }
    const store = {
      drafts: {},
      rememberExplorer() {},
      projects: [],
      chats: [],
      computers: [
        { id: 'a', name: 'Laptop' },
        { id: 'b', name: 'Server' },
      ],
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      invoke: async (host, method, context, repoId, path) => {
        calls.push([host, method, context, repoId, path])
        if (method === 'files.explorerBindings')
          return [
            { repoId: 'r1', repoName: 'First', cwd: '/first', setupState: 'ready' },
            { repoId: 'r2', repoName: 'Second', cwd: '/second', setupState: 'ready' },
          ]
        if (method === 'files.browse')
          return {
            entries: repoId === 'r1' ? [{ name: 'README.md', path: 'README.md', kind: 'file' }] : directories[path],
            truncated: false,
          }
        if (method === 'git.status')
          return {
            entries: repoId === 'r2' ? [{ path: 'src/deep/README.md', unstaged: 'untracked', staged: null }] : [],
          }
        throw Error(`Unexpected ${method}`)
      },
    }
    const { default: Explorer } = load(
      'app/explorer.tsx',
      os,
      {
        react: hooks.react,
        'expo-router': {
          useLocalSearchParams: () => params,
          useRouter: () => ({ push: (to) => navigations.push(to) }),
          useFocusEffect() {},
          usePreventRemove: (on, callback) => {
            prevent = { on, callback }
            return () => {}
          },
        },
        '@ramu/shared/workspace/explorer': explorerScopes,
        '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
        '../runtime/store': { useStore: () => store },
        '../i18n': { useT: () => ({ refreshFiles: 'Refresh' }) },
      },
      {
        requestAnimationFrame: (callback) => {
          frames.set(++frameId, callback)
          return frameId
        },
        cancelAnimationFrame: (id) => frames.delete(id),
      },
    )
    const render = () => hooks.render(() => Explorer())
    const initial = find(render(), 'PageLegendList')
    initial.props.ref.current = { scrollToIndex: (value) => scrolls.push(value), scrollToOffset() {} }
    for (let attempt = 0; attempt < 6; attempt++) {
      await settle()
      render()
    }
    const shown = () => find(render(), 'PageLegendList').props.data
    const rowAt = (index) => {
      const list = find(render(), 'PageLegendList')
      return find(list.props.renderItem({ item: list.props.data[index], index }), 'Row')
    }
    const crumbs = () => find(render(), 'FolderCrumbs')
    // The file's folder is the one shown, with the step up to its parent first.
    assert.deepEqual(
      Array.from(shown(), (row) => (row.kind === 'parent' ? `up:${row.name}` : row.entry.path)),
      ['up:src', 'src/deep/README.md'],
    )
    assert.deepEqual(
      Array.from(crumbs().props.crumbs, (crumb) => crumb.name),
      ['Repositories', 'Second', 'src', 'deep'],
    )
    assert.equal(rowAt(1).props.accessibilityState.selected, true)
    // Untracked reads as added, as on the desktop; the folder above it carries the modified mark.
    assert.equal(rowAt(1).props.accessibilityLabel, 'README.md, Added')
    for (const callback of frames.values()) callback()
    frames.clear()
    assert.equal(scrolls.at(-1).index, 1)
    // Up goes one folder at a time: the parent row, then Back, then Back to the list of repositories.
    rowAt(0).props.onPress()
    await settle()
    assert.deepEqual(
      Array.from(shown(), (row) => (row.kind === 'parent' ? `up:${row.name}` : row.entry.path)),
      ['up:Second', 'src/deep'],
    )
    assert.equal(rowAt(1).props.accessibilityLabel, 'deep, Modified')
    render()
    assert.equal(prevent.on, true)
    prevent.callback({ data: { action: { type: 'GO_BACK' } } })
    await settle()
    assert.deepEqual(
      Array.from(shown(), (row) => (row.kind === 'parent' ? `up:${row.name}` : row.entry.path)),
      ['up:Repositories', 'src'],
    )
    prevent.callback({ data: { action: { type: 'POP', payload: { count: 1 } } } })
    await settle()
    assert.deepEqual(
      Array.from(shown(), (row) => row.kind),
      ['repo', 'repo'],
    )
    assert.equal(crumbs(), undefined)
    render()
    // At the top Back leaves the screen.
    assert.equal(prevent.on, false)
    // A repository opens as a folder; a crumb jumps straight back to the top.
    rowAt(1).props.onPress()
    await settle()
    rowAt(1).props.onPress()
    await settle()
    assert.deepEqual(
      Array.from(crumbs().props.crumbs, (crumb) => crumb.name),
      ['Repositories', 'Second', 'src'],
    )
    crumbs().props.onOpen(0)
    await settle()
    assert.deepEqual(
      Array.from(shown(), (row) => row.kind),
      ['repo', 'repo'],
    )
    rowAt(0).props.onPress()
    await settle()
    nodes(find(render(), 'Header').props.right)
      .find((node) => node.type === 'HeaderMenu')
      .props.actions.find((action) => action.label === 'Refresh')
      .onPress()
    for (let attempt = 0; attempt < 3; attempt++) {
      render()
      await settle()
    }
    assert.deepEqual(
      Array.from(shown(), (row) => (row.kind === 'parent' ? `up:${row.name}` : row.entry.path)),
      ['up:Repositories', 'README.md'],
      'a refresh lists the open folder again and stays in it',
    )
    // A stale row from another host cannot open anything in the newly selected scope.
    const stale = rowAt(1)
    params = { ...params, computer: 'b', revealId: 'two' }
    render()
    stale.props.onPress()
    assert.equal(navigations.length, 0)
    await settle()
    render()
    await settle()
    assert.ok(calls.some(([host]) => host === 'b'))
    assert.ok(calls.every(([, method]) => method.startsWith('files.') || method === 'git.status'))
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} Explorer makes new files and folders in the open folder and shows a search result in its folder`, async () => {
    const hooks = hookHarness()
    const calls = [],
      destinations = []
    const listing = {
      '': [{ name: 'src', path: 'src', kind: 'dir' }],
      src: [{ name: 'a.ts', path: 'src/a.ts', kind: 'file' }],
      'src/lib': [],
      'src/deep': [{ name: 'b.ts', path: 'src/deep/b.ts', kind: 'file' }],
    }
    const store = {
      drafts: {},
      rememberExplorer() {},
      projects: [],
      chats: [],
      computers: [{ id: 'a', name: 'Laptop' }],
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      invoke: async (host, method, context, repoId, path, kind) => {
        calls.push([method, path, kind])
        if (method === 'files.explorerBindings') return [{ repoId: 'r', repoName: 'Repo', setupState: 'ready' }]
        if (method === 'files.browse') return { entries: listing[path] ?? [], truncated: false }
        if (method === 'files.all') return [{ repoId: 'r', path: 'src/deep/b.ts' }]
        if (method === 'files.create') return undefined
        throw Error(`Unexpected ${method}`)
      },
    }
    const { default: Explorer } = load(
      'app/explorer.tsx',
      os,
      {
        react: hooks.react,
        'expo-router': {
          useLocalSearchParams: () => ({ computer: 'a', ctx: 'project:p' }),
          useRouter: () => ({ push: (to) => destinations.push(to) }),
          useFocusEffect() {},
        },
        '@ramu/shared/workspace/explorer': explorerScopes,
        '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
        '../runtime/store': { useStore: () => store },
        '../runtime/explorerActions': await import('../src/runtime/explorerActions.ts'),
      },
      { requestAnimationFrame: () => 0, cancelAnimationFrame() {} },
    )
    const render = () => hooks.render(() => Explorer())
    for (let attempt = 0; attempt < 4; attempt++) {
      render()
      await settle()
    }
    const rowAt = (index) => {
      const list = find(render(), 'PageLegendList')
      return find(list.props.renderItem({ item: list.props.data[index], index }), 'Row')
    }
    rowAt(0).props.onPress()
    await settle()
    const sheet = () => nodes(render()).find((node) => node.type === 'Sheet' && node.props.title?.startsWith('New'))
    const create = async (kind, name) => {
      nodes(find(render(), 'Header').props.right)
        .find((node) => node.type === 'HeaderButton' && node.props.label === 'New')
        .props.onPress()
      nodes(sheet())
        .find((node) => node.type === 'SheetOption' && node.props.title === kind)
        .props.onPress()
      find(sheet(), 'TextField').props.onChangeText(name)
      find(sheet(), 'Button').props.onPress()
      await settle()
      render()
      await settle()
    }
    const shown = () =>
      Array.from(find(render(), 'PageLegendList').props.data, (row) =>
        row.kind === 'parent' ? `up:${row.name}` : row.entry.path,
      )
    // A name the folder already has is refused here, before the host is asked.
    await create('New folder', 'a.ts')
    assert.equal(find(sheet(), 'TextField').props.error, 'a.ts already exists in this folder.')
    find(sheet(), 'TextField').props.onChangeText('lib')
    find(sheet(), 'Button').props.onPress()
    await settle()
    render()
    await settle()
    // A new folder goes in the open one and opens to be filled.
    assert.deepEqual(shown(), ['up:src'])
    rowAt(0).props.onPress()
    await settle()
    // A new file opens to be written.
    await create('New file', 'c.ts')
    assert.deepEqual(
      calls.filter(([method]) => method === 'files.create'),
      [
        ['files.create', 'src/lib', 'dir'],
        ['files.create', 'src/c.ts', 'file'],
      ],
    )
    assert.equal(destinations.at(-1).params.path, 'src/c.ts')
    // A search result can be shown in the folder that holds it.
    find(render(), 'BottomSearch').props.onChangeText('b.ts')
    render()
    await new Promise((resolve) => setTimeout(resolve, 350))
    await settle()
    const results = find(render(), 'PageLegendList')
    const result = results.props.renderItem({ item: results.props.data[0], index: 0 })
    nodes(result)
      .find((node) => node.type === 'IconButton' && node.props.label === 'Show in folder')
      .props.onPress()
    await settle()
    assert.deepEqual(shown(), ['up:src', 'src/deep/b.ts'])
    assert.equal(rowAt(1).props.accessibilityState.selected, true)
    hooks.dispose()
  })
}

test('a hardware keyboard sends from the message box: Enter sends, and Command-Enter moves on or reaches a working agent the other way', async () => {
  const hooks = hookHarness()
  let key,
    nexts = 0
  const sends = []
  const store = {
    selected: 'a',
    language: 'en',
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
    missingMethods: {},
    appPreferences: {},
    drafts: { 'a:chat:task': 'First' },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: () => true,
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': {
      composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
      atomTyping: () => null,
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
    '../runtime/hardwareKeys': {
      useHardwareSendKeys: (_input, onKey) => {
        key = onKey
      },
    },
  })
  let accept = true
  const props = {
    computerId: 'a',
    taskId: 'task',
    draftKey: 'a:chat:task',
    running: false,
    model: { provider: 'claude-code', model: 'opus' },
    onModel() {},
    onSend: async (text, mode) => {
      sends.push([text, mode])
      return accept ? undefined : false
    },
    onSendNext: () => nexts++,
  }
  const render = () => hooks.render(() => Composer(props))
  const press = async (which, draft) => {
    nodes(render())
      .find((node) => node.props?.multiline && node.props.onChangeText)
      .props.onChangeText(draft)
    render()
    key(which)
    await settle()
    render()
  }
  await press('send', 'First')
  assert.deepEqual(sends.pop(), ['First', 'send'])
  assert.equal(nexts, 0)
  // Command-Enter sends and opens the next thread waiting, as on the desktop.
  await press('alternate', 'Second')
  assert.deepEqual(sends.pop(), ['Second', 'send'])
  assert.equal(nexts, 1)
  // While the agent works, Command-Enter reaches it the other way from the default, and stays here.
  props.running = true
  await press('send', 'Default')
  const [, chosen] = sends.pop()
  await press('alternate', 'Other')
  const [, other] = sends.pop()
  assert.deepEqual(new Set([chosen, other]), new Set(['queue', 'steer']))
  assert.equal(nexts, 1)
  // An empty box sends nothing from the keyboard.
  await press('send', '')
  assert.equal(sends.length, 0)
  // A send held back (a destination still to choose) stays on this thread.
  props.running = false
  accept = false
  await press('alternate', 'Held')
  assert.deepEqual(sends.pop(), ['Held', 'send'])
  assert.equal(nexts, 1)
  hooks.dispose()
})

test('returning from Explorer updates only the mounted composer’s context, and a file added during a send stays for the next message', async () => {
  const hooks = hookHarness()
  const request = deferred()
  let focus,
    sent = 0
  const store = {
    selected: 'a',
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
    missingMethods: {},
    appPreferences: {},
    drafts: { 'a:chat:task': 'Keep my original request', 'a:chat:task:attachments': '[{"id":"image","name":"Photo"}]' },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: (key, expected) => {
      const next = explorerDrafts.consumeComposerDraft(store.drafts, key, expected)
      if (!next) return false
      store.drafts = next
      return true
    },
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    'expo-router': {
      useFocusEffect: (callback) => {
        focus = callback
      },
    },
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': {
      composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const props = {
    computerId: 'a',
    taskId: 'task',
    draftKey: 'a:chat:task',
    running: false,
    model: { provider: 'claude-code', model: 'opus' },
    onModel() {},
    onSend: async () => {
      sent++
      await request.promise
    },
  }
  const render = () => hooks.render(() => Composer(props))
  render()
  // The file viewer remains above this mounted screen; its addition updates the same device store.
  store.drafts = explorerDrafts.addExplorerFile(store, {
    computerId: 'a',
    contextId: 'task',
    repoId: 'r',
    path: 'first.ts',
  }).drafts
  render()
  focus()
  let tree = render()
  assert.equal(JSON.parse(store.drafts['a:chat:task:context'])[0].path, 'first.ts')
  assert.equal(store.drafts['a:chat:task'], 'Keep my original request')
  assert.equal(JSON.parse(store.drafts['a:chat:task:attachments'])[0].id, 'image')
  nodes(tree)
    .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
    .props.onPress()
  store.drafts = explorerDrafts.addExplorerFile(store, {
    computerId: 'a',
    contextId: 'task',
    repoId: 'r',
    path: 'later.ts',
  }).drafts
  request.resolve()
  await settle()
  render()
  focus()
  render()
  assert.equal(sent, 1)
  // What was sent left the box at once; the file Explorer added while it was on its way is the next message's.
  assert.equal(store.drafts['a:chat:task'], '')
  assert.deepEqual(
    JSON.parse(store.drafts['a:chat:task:context']).map((file) => file.path),
    ['later.ts'],
  )
  assert.equal(store.drafts['a:chat:task:attachments'], '[]')
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  const picker = ({ flow = 'effort', prefs, speeds = false, access = false, defaultEffort = 'medium' } = {}) => {
    const hooks = hookHarness()
    const model = (id, name, efforts, isDefault = false) => ({
      id,
      name,
      efforts,
      isDefault,
      defaultEffort: efforts.length ? defaultEffort : null,
    })
    const store = {
      selected: 'a',
      appPreferences: {},
      modelPrefs: { a: prefs },
      isOnline: () => true,
      catalogs: {
        a: [
          {
            provider: 'claude-code',
            models: [
              model('opus', 'Opus', ['low', 'medium', 'xhigh'], true),
              model('sonnet', 'Sonnet', ['low', 'medium']),
              model('haiku', 'Haiku', []),
            ],
          },
        ],
      },
    }
    const menus = []
    const { ModelChip } = load('components/Composer.tsx', os, {
      react: hooks.react,
      'react-native': {
        ActionSheetIOS: { showActionSheetWithOptions: (options, pick) => menus.push({ options, pick }) },
        Alert: { alert: (title, message, buttons) => menus.push({ title, message, buttons }) },
      },
      './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
      './Keyboard': { useKeyboardHeight: () => ({ height: keyboard }) },
      './AccountRows': { AccountRow: 'AccountRow', AccountRows: 'AccountRows' },
      '../runtime/store': { useStore: () => store },
      '../runtime/useModelFlow': { useModelFlow: () => ({ effective: { value: flow } }) },
      '../runtime/useAccountUsage': { useAccountUsage: () => [] },
      '../i18n': {
        useT: () => ({}),
        useSay:
          () =>
          (text, values = {}) =>
            text.replace(/\{(\w+)\}/g, (_all, key) => values[key]),
      },
      '../runtime/types': { providerNames: { 'claude-code': 'Claude Code' } },
      '@ramu/shared/providers/modelVisibility': { isModelListed: () => true },
      '@ramu/shared/providers/modelTags': { modelTags: () => ({}) },
      '@ramu/shared/providers/modelLabel': {
        modelLabel: ({ name }) => ({ name, route: null }),
        modelSearchText: ({ name }) => name,
        shortModelName: (name) => name,
      },
      '@ramu/shared/providers/routing': {
        choosesSpeed: () => speeds,
        loginReadings: () => [],
        peakFor: () => undefined,
        isOver: () => false,
        limitedLast: (rows) => rows,
      },
      '@ramu/shared/providers/providers': { effortName: (effort) => effort },
    })
    let keyboard = 0
    const applied = []
    const value = { provider: 'claude-code', model: 'opus', effort: 'xhigh', settings: { accountId: 'second' } }
    // The parts of the picker's own page, each drawn as the screen would draw it.
    const expand = (tree) =>
      nodes(tree).flatMap((node) =>
        ['ChoiceBar', 'StepRows', 'FastRow', 'AccessRow'].includes(node.type?.name)
          ? expand(node.type(node.props))
          : [node],
      )
    const render = () =>
      expand(hooks.render(() => ModelChip({ value, computerId: 'a', access, onChange: (next) => applied.push(next) })))
    const at = (type, match = () => true) => render().find((node) => node.type === type && match(node.props))
    return {
      applied,
      hooks,
      menus,
      value,
      render,
      at,
      type: (height) => (keyboard = height),
      open: () =>
        render()
          .find((node) => String(node.props?.accessibilityLabel).startsWith('Model:'))
          .props.onPress(),
      rows: () => render().filter((node) => node.props?.accessibilityRole === 'radio'),
      checked() {
        return this.rows().findIndex((row) => row.props.accessibilityState.checked)
      },
      efforts: () => Array.from(at('EffortRow')?.props.efforts ?? []),
      button: () => at('Button'),
      close: () => at('Sheet').props.onClose(),
      settled: () => new Promise((resolve) => setTimeout(resolve, os === 'ios' ? 480 : 10)),
    }
  }

  test(`${os} the composer's model picker also chooses the thread's permissions, saved with the model`, async () => {
    const view = picker({ access: true })
    const chip = view.render().find((node) => String(node.props?.accessibilityLabel).startsWith('Model:'))
    assert.match(chip.props.accessibilityLabel, /Permissions: Full access/, 'the chip reads out its permissions')
    view.open()
    // One row by the save button, not a section above the models.
    const row = () => view.render().find((node) => String(node.props?.accessibilityLabel).startsWith('Permissions:'))
    assert.equal(row().props.accessibilityLabel, 'Permissions: Full access')
    assert.ok(!view.rows().some((entry) => entry.props.accessibilityHint?.startsWith('Edits files on its own')))
    row().props.onPress()
    // The system menu lists the three, saying what each allows.
    const menu = view.menus.at(-1)
    if (os === 'ios') {
      // Copied out of the component's realm before comparing.
      assert.deepEqual([...menu.options.options], ['Allow edits', 'Auto', 'Full access', 'Cancel'])
      assert.match(menu.options.message, /Allow edits: Edits files on its own/)
      menu.pick(0)
    } else {
      assert.deepEqual([...menu.buttons.map((button) => button.text)], ['Allow edits', 'Auto', 'Full access'])
      menu.buttons[0].onPress()
    }
    assert.equal(row().props.accessibilityLabel, 'Permissions: Allow edits')
    view.button().props.onPress()
    view.close()
    await view.settled()
    assert.equal(view.applied.length, 1)
    assert.deepEqual([view.applied[0].model, view.applied[0].settings.access], ['opus', 'edits'])
    view.hooks.dispose()
  })

  test(`${os} a model picker elsewhere offers no permissions`, () => {
    const view = picker()
    view.open()
    assert.ok(!view.render().some((node) => String(node.props?.accessibilityLabel).startsWith('Permissions:')))
    view.hooks.dispose()
  })

  test(`${os} every tap in the model picker only selects, and its one button saves them as one change`, async () => {
    const view = picker()
    view.open()
    assert.equal(view.checked(), 0)
    assert.equal(view.button().props.title, 'In use now')
    assert.equal(view.button().props.disabled, true)

    view.rows()[1].props.onPress()
    assert.equal(view.checked(), 1, 'the tapped model is selected at once and keeps its place')
    assert.deepEqual(view.efforts(), ['low', 'medium'], 'its efforts are in the bar, its default chosen')
    assert.equal(view.at('EffortRow').props.value, 'medium')
    assert.equal(view.at('EffortRow').props.defaultEffort, 'medium')
    assert.equal(view.button().props.title, 'Use Sonnet medium')
    assert.equal(view.button().props.disabled, false)

    view.at('EffortRow').props.onChange('low')
    view.at('AccountRow').props.onPress()
    view.at('AccountRows').props.onPick('first')
    assert.equal(view.button().props.title, 'Use Sonnet low', 'the bar stays in sight on the accounts page')
    assert.equal(view.at('Sheet').props.open, true)
    assert.deepEqual(view.applied, [])

    const save = view.button().props.onPress
    save()
    // A second tap, and iOS reporting the sheet's closing late, change nothing.
    save()
    assert.equal(view.at('Sheet').props.open, false)
    assert.deepEqual(view.applied, [], 'it is saved once the picker has gone, so a confirmation can show')
    view.close()
    await view.settled()
    view.close()
    assert.equal(view.applied.length, 1)
    const [saved] = view.applied
    assert.deepEqual([saved.model, saved.effort, saved.settings.accountId], ['sonnet', 'low', 'first'])
    view.hooks.dispose()
  })

  test(`${os} a model without a default effort can still leave it to its provider`, () => {
    const view = picker({ defaultEffort: null })
    view.open()
    view.rows()[1].props.onPress()
    assert.deepEqual(view.efforts(), ['', 'low', 'medium'])
    assert.equal(view.at('EffortRow').props.value, '')
    assert.equal(view.button().props.title, 'Use Sonnet')
    view.at('EffortRow').props.onChange('low')
    view.at('EffortRow').props.onChange('')
    assert.equal(view.button().props.title, 'Use Sonnet')
    view.hooks.dispose()
  })

  test(`${os} closing the model picker cancels, and the next opening starts from what is in use`, async () => {
    const view = picker()
    view.open()
    view.rows()[1].props.onPress()
    view.close()
    await view.settled()
    assert.deepEqual(view.applied, [])
    view.open()
    assert.equal(view.checked(), 0)
    assert.equal(view.button().props.title, 'In use now')
    // Put back to what it was: nothing to save.
    view.rows()[1].props.onPress()
    view.rows()[0].props.onPress()
    view.at('EffortRow').props.onChange('xhigh')
    assert.equal(view.button().props.disabled, true)
    view.hooks.dispose()
  })

  test(`${os} a step only selects too, with the effort it sets, and is saved by the same button`, async () => {
    const step = (model, effort) => ({ id: `${model}-${effort}`, provider: 'claude-code', model, effort })
    const view = picker({
      flow: 'model',
      prefs: {
        defaultSetId: 'main',
        sets: [{ id: 'main', name: 'Main', steps: [step('sonnet', 'low'), step('opus', 'xhigh')] }],
      },
    })
    view.open()
    assert.equal(view.rows().length, 2, 'Steps shows the steps alone')
    assert.equal(view.checked(), 1)
    assert.ok(view.render().some((node) => node.props?.children === 'In use now'))
    assert.deepEqual(view.efforts(), [])
    view.rows()[0].props.onPress()
    assert.equal(view.checked(), 0)
    assert.equal(view.at('Sheet').props.open, true, 'a step no longer saves and closes by itself')
    assert.deepEqual(view.applied, [])
    assert.ok(view.render().some((node) => node.props?.children === 'Effort set by this step'))
    assert.equal(view.button().props.title, 'Use Sonnet low')
    // Models shows the same selection, whose effort can be changed there.
    view.at('Segmented').props.onChange('effort')
    assert.equal(view.rows().length, 3)
    assert.equal(view.checked(), 1)
    assert.deepEqual(view.efforts(), ['low', 'medium'])
    view.button().props.onPress()
    await view.settled()
    assert.deepEqual([view.applied.length, view.applied[0].model, view.applied[0].effort], [1, 'sonnet', 'low'])
    view.hooks.dispose()
  })

  test(`${os} Fast mode is selected and saved like everything else`, async () => {
    const view = picker({ speeds: true })
    view.open()
    const fast = () => view.render().find((node) => node.props?.accessibilityRole === 'switch')
    assert.equal(fast().props.accessibilityState.checked, false)
    // Under the list, so it never moves the models when it comes and goes.
    const drawn = view.render()
    const place = (role) => drawn.findLastIndex((node) => node.props?.accessibilityRole === role)
    assert.ok(place('switch') > place('radio'))
    fast().props.onPress()
    assert.equal(fast().props.accessibilityState.checked, true)
    assert.equal(view.button().props.title, 'Use Opus xhigh')
    // While searching, the keyboard leaves room for the list and the button alone.
    view.type(300)
    assert.equal(fast(), undefined)
    assert.deepEqual(view.efforts(), [])
    assert.equal(view.button().props.title, 'Use Opus xhigh')
    view.type(0)
    assert.equal(fast().props.accessibilityState.checked, true)
    assert.deepEqual(view.applied, [])
    view.button().props.onPress()
    await view.settled()
    assert.equal(view.applied[0].settings.serviceTier, 'fast')
    view.hooks.dispose()
  })
}

test('the account row shows only while the model’s provider has several logins', () => {
  const accounts = { 'claude-code': ['work', 'home'], codex: ['default'] }
  const { AccountRow } = load('components/AccountRows.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ appPreferences: { a: { providerBinaries: {} } } }) },
    '../runtime/useAccountUsage': { useAccountUsage: () => [] },
    '../runtime/useAccountLogins': { useAccountLogins: () => ({}) },
    '../runtime/accountNames': { useAccountLabel: () => (_provider, id) => id, useAccountNamesShown: () => true },
    '@ramu/shared/providers/loginUsage': realSharedModule('providers/loginUsage'),
    './AccountNamesToggle': { AccountNamesToggle: 'AccountNamesToggle' },
    '../i18n': { useSay: () => (text) => text },
    '@ramu/shared/providers/providers': {
      providerName: (provider) => provider,
      providerAccountOrder: (_config, provider) => accounts[provider],
    },
    '@ramu/shared/providers/loginBadge': {
      threadLogin: (_config, provider, id) => (accounts[provider].length > 1 ? (id ?? accounts[provider][0]) : null),
      loginBadge: (_config, _provider, id) => ({ letter: id[0].toUpperCase(), color: 0 }),
    },
  })
  const row = (provider) => AccountRow({ computerId: 'a', provider, model: 'opus', onPress() {} })
  assert.equal(row('claude-code').props.accessibilityLabel, 'Account: work')
  assert.equal(typeof row('claude-code').props.onPress, 'function')
  // The login's badge, the same one the composer's chip and the thread's details show.
  const badge = row('claude-code').props.children.find((child) => child?.type === 'LoginBadge')
  assert.deepEqual(badge.props.badge, { letter: 'W', color: 0 })
  // Another provider's logins never put a row under a model with a single one.
  assert.equal(row('codex'), null)
})

test('every phone login picker starts with any login and stores none for it', () => {
  const given = { config: {}, asked: [] }
  const choices = [
    { id: '', state: 'any', label: 'Any login, chosen by Ramu', note: 'What it does' },
    { id: 'default', state: 'ready', label: 'Main login', note: '60% left' },
    { id: 'old', state: 'off', label: 'Old', note: 'Off', disabled: true },
  ]
  const { LoginRow, LoginRows } = load('components/LoginPicker.tsx', 'ios', {
    react: { useState: (initial) => [initial, () => {}] },
    '../runtime/store': { useStore: () => ({ language: 'en', appPreferences: {}, catalogs: {} }) },
    '../runtime/useAccountLogins': { useAccountLogins: () => ({}) },
    '../runtime/useAccountUsage': { useAccountUsage: () => [] },
    '../runtime/accountNames': { useAccountLabel: () => (_provider, id) => id, useAccountNamesShown: () => true },
    './AccountNamesToggle': { AccountNamesToggle: 'AccountNamesToggle' },
    './LoginBadge': { LoginBadge: 'LoginBadge' },
    './SettingRowContent': { RowLabel: 'RowLabel' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    '../i18n': { useSay: () => (text) => text },
    '@ramu/shared/providers/providers': { providerName: () => 'Claude Code', providerAccountOrder: () => ['a', 'b'] },
    '@ramu/shared/providers/routing': { resolveStep: () => null },
    '@ramu/shared/providers/loginBadge': { loginBadge: () => ({ letter: 'M', color: 0 }) },
    '@ramu/shared/providers/loginChoices': {
      loginChoices: (input) => {
        given.asked.push(input.accountId)
        return given.config && { choices, selected: input.accountId ?? '' }
      },
    },
  })
  const picked = []
  const props = (accountId) => ({
    computerId: 'a',
    provider: 'claude-code',
    model: 'opus',
    accountId,
    onChange: (id) => picked.push(id),
  })
  const rows = LoginRows(props('default')).props.children
  assert.deepEqual(
    rows.map((row) => [row.props.title, row.props.selected, !!row.props.disabled]),
    [
      ['Any login, chosen by Ramu', false, false],
      ['Main login', true, false],
      ['Old', false, true],
    ],
  )
  rows[0].props.onPress()
  rows[1].props.onPress()
  assert.deepEqual(picked, [undefined], 'any login clears the choice, and the current one changes nothing')
  const [row] = LoginRow(props(undefined)).props.children
  assert.equal(row.props.accessibilityLabel, 'Login, Any login, chosen by Ramu')
  given.config = null
  assert.equal(LoginRow(props(undefined)), null, 'one login leaves nothing to choose')
})

test('each place’s eye toggle starts from Show account names, and changing that setting resets every place', async () => {
  const saved = {}
  const providers = await import('../../../packages/shared/src/providers/providers.ts')
  const names = load('runtime/accountNames.ts', 'ios', {
    '@ramu/shared/providers/accountLabel': load('../../../packages/shared/src/providers/accountLabel.ts', 'ios', {
      '@ramu/shared/providers/providers': providers,
    }),
    '../storage': {
      readAccountNames: (place) => saved[place],
      saveAccountNames: (place, shown) => {
        saved[place] = shown
      },
    },
    './store': { useStore: () => ({}) },
    '../i18n': { useSay: () => (text) => text },
  })
  assert.equal(names.accountNamesShownIn('usage'), true, 'names show by default')
  names.setAccountNamesShownIn('usage', false)
  assert.equal(names.accountNamesShownIn('usage'), false)
  assert.equal(names.accountNamesShownIn('picker'), true, 'one place’s toggle leaves the others alone')
  assert.equal(saved.usage, false, 'remembered on the phone')
  names.setShowAccountNames(false)
  assert.equal(names.accountNamesShownIn('picker'), false)
  assert.equal(names.accountNamesShownIn('mention'), false, 'inline mentions follow only the global setting')
  names.setAccountNamesShownIn('accounts', true)
  assert.equal(names.accountNamesShownIn('accounts'), true)
  names.setShowAccountNames(true)
  assert.deepEqual(
    ['usage', 'picker', 'accounts'].map((place) => names.accountNamesShownIn(place)),
    [true, true, true],
    'showing names again shows them in every place',
  )
})

test('the account list carries the picker’s eye toggle and names each login as the picker does', () => {
  const hooks = hookHarness()
  const { AccountRows } = load('components/AccountRows.tsx', 'ios', {
    react: hooks.react,
    './PickSheet': { PickGroup: 'PickGroup' },
    './PlanUsage': { PlanUsageSheet: 'PlanUsageSheet' },
    '../runtime/store': { useStore: () => ({ appPreferences: { a: { providerBinaries: {} } }, language: 'en' }) },
    '../runtime/useAccountLogins': { useAccountLogins: () => ({}) },
    '../runtime/useAccountUsage': { useAccountUsage: () => [] },
    '../runtime/accountNames': {
      useAccountLabel: () => (_provider, id) => (id === 'default' ? 'Main login' : 'Login 2'),
      useAccountNamesShown: () => true,
    },
    '@ramu/shared/providers/loginUsage': realSharedModule('providers/loginUsage'),
    './AccountNamesToggle': { AccountNamesToggle: 'AccountNamesToggle' },
    '../i18n': { useSay: () => (text, values) => text.replace('{0}', values?.['0'] ?? '') },
    '@ramu/shared/providers/providers': {
      providerName: () => 'Claude',
      providerAccountOrder: () => ['default', 'work'],
    },
    '@ramu/shared/providers/loginBadge': {
      threadLogin: () => 'default',
      loginBadge: (_config, _provider, id) => ({ letter: id[0].toUpperCase(), color: 0 }),
    },
  })
  let left = 0
  const render = () =>
    hooks.render(() =>
      AccountRows({ computerId: 'a', provider: 'claude-code', model: 'opus', onPick() {}, onLeave: () => left++ }),
    )
  const group = find(render(), 'PickGroup')
  assert.equal(group.props.right.type, 'AccountNamesToggle')
  assert.equal(group.props.right.props.place, 'picker')
  assert.deepEqual(
    group.props.children.map((option) => option.props.title),
    ['Main login', 'Login 2'],
  )
  // Each login has a mark of its own, not one shared person icon.
  assert.deepEqual(
    group.props.children.map((option) => option.props.leading.props.badge.letter),
    ['D', 'W'],
  )
  // The same Plan usage sheet as the ⋯ menu's, for the login in use; its links close the picker too.
  const usage = () => find(render(), 'PlanUsageSheet').props
  assert.equal(usage().open, false)
  nodes(render())
    .find((node) => node.props?.title === 'Plan usage')
    .props.onPress()
  assert.equal(usage().open, true)
  assert.deepEqual({ ...usage().chosen }, { provider: 'claude-code', accountId: 'default' })
  usage().onLeave()
  assert.equal(left, 1)
})

test('each account shows its room and reset over a thin bar, and the closed row the line alone', () => {
  const hooks = hookHarness()
  const reading = (accountId, over) => ({
    provider: 'claude-code',
    accountId,
    window: 'weekly',
    usedPercent: 58,
    status: 'ok',
    updatedAt: Date.now(),
    resetsAt: Date.now() + 3 * 86_400_000,
    ...over,
  })
  const readings = [
    reading('full', { usedPercent: 100, status: 'limited' }),
    reading('told', { usedPercent: 100, status: 'limited', source: 'notice' }),
    reading('work'),
  ]
  const { AccountRow, AccountRows } = load('components/AccountRows.tsx', 'ios', {
    react: hooks.react,
    './PickSheet': { PickGroup: 'PickGroup' },
    './PlanUsage': { PlanUsageSheet: 'PlanUsageSheet' },
    '../runtime/store': { useStore: () => ({ appPreferences: { a: { providerBinaries: {} } }, language: 'en' }) },
    '../runtime/useAccountLogins': { useAccountLogins: () => ({}) },
    '../runtime/useAccountUsage': { useAccountUsage: () => readings },
    '../runtime/accountNames': { useAccountLabel: () => (_provider, id) => id, useAccountNamesShown: () => true },
    './AccountNamesToggle': { AccountNamesToggle: 'AccountNamesToggle' },
    '../i18n': { useSay: () => (text) => text },
    '@ramu/shared/providers/loginUsage': realSharedModule('providers/loginUsage'),
    '@ramu/shared/providers/providers': {
      providerName: () => 'Claude',
      providerAccountOrder: () => ['full', 'told', 'work', 'key'],
    },
    '@ramu/shared/providers/loginBadge': { threadLogin: () => 'work', loginBadge: () => ({ letter: 'W', color: 0 }) },
  })
  const place = { computerId: 'a', provider: 'claude-code', model: 'opus' }
  const options = find(
    hooks.render(() => AccountRows({ ...place, onPick() {}, onLeave() {} })),
    'PickGroup',
  ).props.children
  // Those at their limit come last.
  assert.deepEqual(
    Array.from(options, (option) => option.props.title),
    ['work', 'key', 'full', 'told'],
  )
  const room = (title) => {
    const { foot } = options.find((option) => option.props.title === title).props
    return foot.type(foot.props)
  }
  const line = (node) => find(node, 'T').props
  assert.match(line(room('work')).children, /^42% weekly left · resets \w{3}\s/)
  assert.equal(line(room('work')).numberOfLines, undefined, 'the reset time wraps and is never cut')
  const hidden = nodes(room('work')).find((node) => node.props?.accessibilityElementsHidden)
  const bar = find(hidden, 'MarkedBar').props
  assert.deepEqual([bar.value, bar.accessibilityLabel], [42, undefined])
  assert.ok(bar.mark > 0 && bar.mark < 100, 'where an even use of the window would stand')
  assert.match(line(room('work')).accessibilityLabel, /^42% weekly left · resets .*, \d+% of the window passed$/)
  assert.equal(find(room('full'), 'MarkedBar').props.mark, null)
  assert.match(line(room('full')).children, /^Weekly limit reached · resets /)
  assert.equal(find(room('full'), 'MarkedBar').props.value, 0)
  assert.match(line(room('told')).children, /^Weekly limit reached · resets /)
  assert.equal(find(room('told'), 'MarkedBar'), undefined, 'no percentage was measured')
  assert.equal(room('key'), null)

  const closed = AccountRow({ ...place, onPress() {} })
  assert.match(closed.props.accessibilityLabel, /^Account: work, 42% weekly left · resets /)
  assert.ok(nodes(closed).some((node) => /^42% weekly left/.test(node.props?.children)))
  assert.equal(find(closed, 'MarkedBar'), undefined)
  hooks.dispose()
})

test('/secret is offered where the phone can send, and choosing it opens the sheet in place of the typed command', async () => {
  const hooks = hookHarness()
  const store = {
    appPreferences: {},
    chats: [],
    catalogs: {},
    isOnline: () => true,
    mayUse: () => true,
    invoke: async () => [],
  }
  const { useComposerSuggest } = load('components/ComposerSuggest.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
  })
  let opened = 0
  let props = { computerId: 'a', scope: 'task', text: '/sec', caret: 4, onSecret: () => opened++ }
  const render = () => hooks.render(() => useComposerSuggest(props))
  await settle()
  const suggest = render()
  const secret = suggest.choices.find((choice) => choice.label === '/secret')
  assert.ok(secret)
  assert.equal(suggest.choose(secret).text, '')
  assert.equal(opened, 1)
  props = { ...props, onSecret: undefined }
  assert.equal(
    render().choices.some((choice) => choice.label === '/secret'),
    false,
  )
  hooks.dispose()
})

test('/new in a project starts another project on its host, and in a thread another thread', () => {
  const started = (chat) => {
    const hooks = hookHarness()
    const opened = []
    const { useComposerSuggest } = load('components/ComposerSuggest.tsx', 'ios', {
      react: hooks.react,
      'expo-router': { useRouter: () => ({ push: (to) => opened.push(to), navigate() {} }) },
      '../runtime/store': {
        useStore: () => ({
          appPreferences: {},
          chats: [chat],
          drafts: {},
          catalogs: {},
          computers: [],
          language: 'en',
          isOnline: () => true,
          mayUse: () => true,
          invoke: async () => [],
        }),
      },
    })
    const { choices } = hooks.render(() =>
      useComposerSuggest({ computerId: 'a', chatId: 'a:1', scope: 'a:1', text: '/new', caret: 4 }),
    )
    const choice = choices.find((entry) => entry.id === 'new')
    choice.run()
    hooks.dispose()
    // Copied, since the screen's objects come from the loader's own realm.
    return JSON.parse(JSON.stringify([choice.description, opened]))
  }
  const thread = { id: 'a:1', computerId: 'a', taskId: '1', projectId: 'a:p', title: 'Fix login' }
  assert.deepEqual(started(thread), ['Start a new thread', ['/new']])
  assert.deepEqual(
    started({ ...thread, projectId: 'no-project', channel: { id: 'ramu', name: 'Chat', inApp: true } }),
    ['Start a new project', [{ pathname: '/new-chat', params: { host: 'a' } }]],
  )
})

test('@ and a few letters offer the host’s models, then its skills as helpers, then files', async () => {
  const hooks = hookHarness()
  const model = (provider, id, name, efforts = ['low', 'high'], extra = {}) => ({
    provider,
    id,
    name,
    efforts,
    isDefault: false,
    ...extra,
  })
  const store = {
    appPreferences: {},
    chats: [],
    catalogs: {
      a: [
        {
          provider: 'claude-code',
          models: [
            model('claude-code', 'claude-opus-5-5', 'Opus 5.5'),
            model('claude-code', 'claude-opus-4', 'Opus 4', ['high'], { isLegacy: true }),
          ],
        },
      ],
    },
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (_host, method) => {
      if (method === 'files.all') return [{ repoId: 'r', path: 'docs/opus-notes.md' }]
      if (method === 'skills.list')
        return [
          {
            name: 'opus-reviewer',
            description: 'Reviews',
            path: '/s/1',
            model: 'opus-5.5',
            effort: 'high',
            readOnly: true,
          },
          { name: 'opus-5.5', description: 'Shadowed by the model', path: '/s/2' },
          { name: 'opus-notes', description: 'Notes', path: '/s/3' },
        ]
      if (method === 'tasks.bindings') return [{ repoId: 'r', repoName: 'app' }]
      return []
    },
  }
  const { useComposerSuggest } = load('components/ComposerSuggest.tsx', 'ios', {
    ...helperModules,
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
  })
  let props = { computerId: 'a', scope: 'task', text: '@opus', caret: 5 }
  const render = () => hooks.render(() => useComposerSuggest(props))
  render()
  await settle()
  const choices = render().choices
  assert.deepEqual(
    JSON.parse(JSON.stringify(choices.map((choice) => [choice.kind, choice.label]))),
    [
      ['Model', '@opus-5.5'],
      ['Skill', '@opus-reviewer'],
      ['Skill', '@opus-notes'],
      ['File', 'app/docs/opus-notes.md'],
    ],
    'a legacy model and a skill named like a model are left out; a model handle wins',
  )
  assert.equal(choices[0].insertion, '@opus-5.5 ')
  assert.equal(choices[0].provider, 'claude-code')
  assert.equal(choices[1].description, 'Runs as a helper on Opus 5.5 · High · Only reads')
  assert.equal(choices[2].description, 'Runs as a helper on the thread’s model')
  props = { ...props, text: '@', caret: 1 }
  assert.deepEqual(
    JSON.parse(JSON.stringify(render().choices.map((choice) => choice.kind))),
    ['File'],
    '@ alone still lists files',
  )
  hooks.dispose()
})

test('@ lists the host’s other threads after files and # the project’s pull requests, each inserted as its link', async () => {
  const hooks = hookHarness()
  const calls = []
  const chat = (id, taskId, title, lastActiveAt, extra = {}) => ({
    id,
    taskId,
    computerId: 'a',
    projectId: 'a:p',
    title,
    lastActiveAt,
    status: 'idle',
    ...extra,
  })
  const pr = (number, state, title, projectId = 'p') => ({
    projectId,
    pullRequests: [
      {
        number,
        title,
        state,
        url: `https://github.com/acme/app/pull/${number}`,
        draft: false,
        checks: null,
        reviewDecision: 'review-required',
        mergeable: 'clean',
        openThreads: 0,
      },
    ],
  })
  const store = {
    appPreferences: {},
    catalogs: {},
    chats: [
      chat('a:here', 'here', 'Login here', 9),
      chat('a:old', 'old', 'Fix login', 1),
      chat('a:new', 'new', 'Login page', 5),
      chat('b:other', 'other', 'Login elsewhere', 7, { computerId: 'b' }),
    ],
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (_host, method, ...args) => {
      calls.push([method, ...args])
      if (method === 'files.all') return [{ repoId: 'r', path: 'login.ts' }]
      if (method === 'tasks.bindings') return [{ repoId: 'r', repoName: 'app' }]
      if (method === 'forge.allPullRequests')
        return [pr(4, 'merged', 'Old'), pr(7, 'open', 'Add login'), pr(9, 'open', 'Elsewhere', 'q')]
      return []
    },
  }
  const { useComposerSuggest } = load('components/ComposerSuggest.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
  })
  let props = { computerId: 'a', scope: 'here', chatId: 'a:here', text: 'see @login', caret: 10 }
  const render = () => hooks.render(() => useComposerSuggest(props))
  render()
  await settle()
  let suggest = render()
  assert.deepEqual(
    JSON.parse(JSON.stringify(suggest.choices.map((choice) => [choice.kind, choice.label]))),
    [
      ['File', 'app/login.ts'],
      ['Thread', 'Login page'],
      ['Thread', 'Fix login'],
    ],
    'the thread being written in and another host’s threads are left out',
  )
  assert.equal(suggest.choose(suggest.choices[1]).text, 'see [Login page](ramu-thread:new) ')
  props = { ...props, text: 'about #', caret: 7 }
  render()
  await settle()
  suggest = render()
  assert.deepEqual(
    calls.filter(([method]) => method === 'forge.allPullRequests'),
    [['forge.allPullRequests', true, false]],
  )
  assert.deepEqual(JSON.parse(JSON.stringify(suggest.choices.map((choice) => [choice.kind, choice.label]))), [
    ['Pull request', '#7 Add login'],
    ['Pull request', '#4 Old'],
  ])
  assert.equal(suggest.choose(suggest.choices[0]).text, 'about [#7 Add login](https://github.com/acme/app/pull/7) ')
  assert.deepEqual(JSON.parse(JSON.stringify(suggest.pullRequests.map((entry) => entry.number))), [7, 4])
  props = { ...props, text: 'about #8', caret: 8 }
  assert.equal(render().visible, false, 'a number no pull request starts with stays text')
  hooks.dispose()
})

test('a managed skill’s helper model, effort and read-only switch save to the host, an effort the new model lacks dropped', async () => {
  const { nextHelper, helperSummary } = load('components/ManagedSkills.tsx', 'ios', helperModules)
  const models = [
    { provider: 'claude-code', id: 'claude-opus-5-5', name: 'Opus 5.5', efforts: ['low', 'high', 'max'] },
    { provider: 'codex', id: 'gpt-5.5', name: 'GPT-5.5', efforts: ['low', 'high'] },
  ]
  const say = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values?.[key] ?? ''))
  const skill = { model: 'opus-5.5', effort: 'max', readOnly: true }
  assert.equal(helperSummary(skill, models, say), 'Opus 5.5 · Max · Read-only helper')
  assert.equal(helperSummary({}, models, say), '', 'a skill that follows the thread says nothing')
  const next = (change) => JSON.parse(JSON.stringify(nextHelper(skill, change, models)))
  assert.deepEqual(next({ model: 'gpt-5.5' }), { model: 'gpt-5.5', readOnly: true })
  assert.deepEqual(next({ model: null }), { effort: 'max', readOnly: true })
  assert.deepEqual(next({ effort: null, readOnly: false }), { model: 'opus-5.5' })
})

test('a credential in the draft waits for the person: saved securely, sent anyway, or sent while steering', async () => {
  const hooks = hookHarness()
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'
  const calls = []
  const store = {
    selected: 'a',
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
    missingMethods: {},
    appPreferences: {},
    drafts: { 'a:chat:task': `Push with ${token}` },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: () => true,
    invoke: async (...args) => {
      calls.push(args)
      return [{ label: 'GitHub token', file: '/data/secret-files/ab12' }]
    },
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useFocusEffect() {} },
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    // The reference a saved secret leaves is drawn as the real draft rules draw it.
    '@ramu/shared/chat/composerDraft': sharedModule('chat/composerDraft'),
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({ steer: 'Steer', queue: 'Queue' }) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const sent = []
  const props = {
    computerId: 'a',
    taskId: 'task',
    draftKey: 'a:chat:task',
    running: false,
    model: { provider: 'claude-code', model: 'opus' },
    onModel() {},
    onSend: async (text, mode) => {
      sent.push([text, mode])
    },
  }
  const render = () => hooks.render(() => Composer(props))
  const press = () =>
    nodes(render())
      .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
      .props.onPress()
  press()
  await settle()
  assert.deepEqual(sent, [])
  const guard = find(render(), 'SecretGuardNotice')
  assert.deepEqual([...guard.props.kinds], ['GitHub token'])
  guard.props.onSave()
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['a', 'agent.saveSecrets', 'task', [{ label: 'GitHub token', secret: token }]],
  ])
  const saved = store.drafts['a:chat:task']
  assert.equal(
    saved,
    'Push with [secret "GitHub token" in `/data/secret-files/ab12`: read it inside the command that needs it, never print it]',
  )
  assert.equal(find(render(), 'SecretGuardNotice'), undefined)
  press()
  await settle()
  assert.deepEqual(sent, [[saved, 'send']])

  // While the agent works, a held message keeps how it was going to go when it is sent anyway.
  props.running = true
  const typed = 'password=hunter2hunter2'
  store.drafts['a:chat:task'] = typed
  props.draftKey = 'a:chat:other'
  render()
  props.draftKey = 'a:chat:task'
  render()
  await settle()
  nodes(render())
    .find((node) => node.type === 'Pressable' && ['Steer', 'Queue'].includes(node.props.accessibilityLabel))
    .props.onPress()
  await settle()
  const held = find(render(), 'SecretGuardNotice')
  assert.deepEqual([...held.props.kinds], ['Password'])
  held.props.onSendAnyway()
  await settle()
  assert.equal(sent.length, 2)
  assert.equal(sent[1][0], typed)
  assert.ok(['steer', 'queue'].includes(sent[1][1]))
  hooks.dispose()
})

test('Send clears the message box even when the saved draft no longer matches it', async () => {
  const hooks = hookHarness()
  const store = {
    selected: 'a',
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
    missingMethods: {},
    appPreferences: {},
    drafts: { 'a:chat:task': 'Ship it' },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: (key, expected) => {
      const next = explorerDrafts.consumeComposerDraft(store.drafts, key, expected)
      if (!next) return false
      store.drafts = next
      return true
    },
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useFocusEffect() {} },
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': {
      composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const sent = []
  const props = {
    computerId: 'a',
    taskId: 'task',
    draftKey: 'a:chat:task',
    running: false,
    model: { provider: 'claude-code', model: 'opus' },
    onModel() {},
    onSend: async (text) => {
      sent.push(text)
    },
  }
  const render = () => hooks.render(() => Composer(props))
  let tree = render()
  // Written behind the box's back: the box still shows what the person typed.
  store.drafts['a:chat:task'] = 'Ship it now'
  nodes(tree)
    .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
    .props.onPress()
  await settle()
  tree = render()
  assert.deepEqual(sent, ['Ship it'])
  assert.equal(store.drafts['a:chat:task'], '')
  assert.equal(find(tree, 'TextInput').props.value ?? '', '')
  hooks.dispose()
})

test('a quote and a tagged file sit inline in the message box, and one backspace takes a whole quote away', async () => {
  const hooks = hookHarness()
  const store = {
    selected: 'a',
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
    missingMethods: {},
    appPreferences: {},
    drafts: { 'a:chat:task': '> The passage\n> in full\n\nAbout @src/a.ts now' },
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: () => true,
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useFocusEffect() {} },
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': sharedModule('chat/composerDraft'),
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const sent = []
  const render = () =>
    hooks.render(() =>
      Composer({
        computerId: 'a',
        taskId: 'task',
        draftKey: 'a:chat:task',
        running: false,
        model: { provider: 'claude-code', model: 'opus' },
        onModel() {},
        onSend: async (text) => void sent.push(text),
      }),
    )
  const field = () => find(render(), 'TextInput')
  const chip = (text) => nodes(field()).find((node) => node.type === 'Text' && node.props.children === text)
  // The quote is a filled chip of its first words inline, a space after it; the file reference keeps its text and reads
  // as a link with no fill, its @ quieter in place of an icon.
  assert.ok(chip('“The passage in full” ').props.style.backgroundColor)
  const reference = nodes(field()).find(
    (node) => node.type === 'Text' && [node.props.children].flat().includes('src/a.ts'),
  )
  assert.ok(reference && !reference.props.style.backgroundColor)
  assert.ok(chip('@') && !chip('@').props.style.backgroundColor)
  // No box of quotes above the field: the quote's chip there shows only with the caret on it.
  assert.equal(nodes(render()).filter((node) => node.props?.icon === 'Quote').length, 0)
  const shown = '“The passage in full” About @src/a.ts now'
  field().props.onSelectionChange({ nativeEvent: { selection: { start: 3, end: 3 } } })
  assert.equal(nodes(render()).filter((node) => node.props?.icon === 'Quote').length, 1)
  // Typing changes only the words; the draft keeps the whole quote.
  field().props.onChangeText(`${shown}!`)
  assert.equal(store.drafts['a:chat:task'], '> The passage\n> in full\n\nAbout @src/a.ts now!')
  assert.equal(field().props.selection, undefined)
  // A backspace right after the quote takes all of it, and the caret stays where it was.
  field().props.onChangeText(`“The passage in full”About @src/a.ts now!`)
  assert.equal(store.drafts['a:chat:task'], 'About @src/a.ts now!')
  assert.deepEqual({ ...field().props.selection }, { start: 0, end: 0 })
  hooks.dispose()
})

test('a space typed into the empty message box takes the suggested message to change', async () => {
  const hooks = hookHarness()
  const store = {
    selected: 'a',
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
    missingMethods: {},
    appPreferences: {},
    drafts: {},
    isOnline: () => true,
    mayUse: () => true,
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
    clearComposerDraft: () => true,
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useFocusEffect() {} },
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': sharedModule('chat/composerDraft'),
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({}) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const render = () =>
    hooks.render(() =>
      Composer({
        computerId: 'a',
        taskId: 'task',
        draftKey: 'a:chat:task',
        running: false,
        model: { provider: 'claude-code', model: 'opus' },
        onModel() {},
        onSend: async () => {},
        nextMessages: ['Run the tests'],
      }),
    )
  const field = () => find(render(), 'TextInput')
  field().props.onChangeText(' ')
  assert.equal(store.drafts['a:chat:task'], 'Run the tests')
  assert.deepEqual({ ...field().props.selection }, { start: 13, end: 13 })
  // Once there is text, a space is only a space.
  field().props.onChangeText('Run the tests ')
  assert.equal(store.drafts['a:chat:task'], 'Run the tests ')
  hooks.dispose()
})

for (const leaves of [false, true]) {
  test(`a send that fails ${leaves ? 'after its screen closed is kept in that draft' : 'goes back above what was typed since'}`, async () => {
    const hooks = hookHarness()
    const result = deferred()
    const store = {
      language: 'en',
      selected: 'a',
      computers: [{ id: 'a', status: 'online' }],
      chats: [],
      projects: [],
      drafts: { 'a:agent:s:x': 'Check the tests' },
      isOnline: () => true,
      mayUse: () => true,
      mobileLayers: {},
      appPreferences: {},
      setDraft: (key, text) => void (store.drafts[key] = text),
      clearComposerDraft: () => true,
      subscribe: () => () => {},
      watch: () => () => {},
      invoke: async () => [],
    }
    const { Composer } = load('components/Composer.tsx', 'ios', {
      react: hooks.react,
      'expo-router': { useFocusEffect() {} },
      'react-native': { Alert: { alert() {} } },
      './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
      // Typing after a failed send goes through the real chip rules, as the restored draft does.
      '@ramu/shared/chat/composerDraft': sharedModule('chat/composerDraft'),
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({}) },
      './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
    })
    const render = () =>
      hooks.render(() =>
        Composer({
          computerId: 'a',
          draftKey: 'a:agent:s:x',
          running: false,
          textOnly: true,
          model: { provider: 'claude-code', model: 'opus' },
          onModel() {},
          onSend: () => result.promise,
        }),
      )
    let tree = render()
    nodes(tree)
      .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
      .props.onPress()
    await settle()
    tree = render()
    assert.equal(store.drafts['a:agent:s:x'], '')
    find(tree, 'TextInput').props.onChangeText('And lint')
    render()
    if (leaves) hooks.dispose()
    result.resolve(false)
    await settle()
    assert.equal(store.drafts['a:agent:s:x'], 'Check the tests\n\nAnd lint')
    if (!leaves) hooks.dispose()
  })
}

for (const [initial, path] of [
  ['all', 'README.md'],
  ['file', 'image.png'],
]) {
  test(`file-to-draft retains the preview’s ${initial === 'all' ? 'combined diff' : 'image reference'} semantics`, async () => {
    const hooks = hookHarness()
    const calls = []
    const store = {
      computers: [{ id: 'a', status: 'online' }],
      projects: [{ id: 'a:p', computerId: 'a' }],
      chats: [{ id: 'a:chat', taskId: 'task', computerId: 'a', projectId: 'a:p' }],
      drafts: {},
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (args[1] === 'files.explorerBindings') return [{ repoId: 'r', setupState: 'ready', repoName: 'Repo' }]
        if (args[1] === 'git.diff') return { original: 'Before', modified: 'After' }
        if (args[1] === 'files.media') return { url: 'data:image/png;base64,AA==' }
        throw Error(`Unexpected ${args[1]}`)
      },
      addExplorerFile(input) {
        const next = explorerDrafts.addExplorerFile(store, input)
        store.drafts = next.drafts
        return next.destination
      },
    }
    const { FileViewer } = load('components/FileViewer.tsx', 'ios', {
      './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
      react: hooks.react,
      'expo-router': { useRouter: () => ({ dismissTo() {} }) },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({ addToMessage: 'Add', addImageReference: 'Add image' }) },
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ host: 'a', rows: [] }) },
      '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
      '../runtime/diff': { changedFile: () => ({ path, hunks: [], lines: [] }) },
    })
    const render = () =>
      hooks.render(() => FileViewer({ computerId: 'a', contextId: 'task', repoId: 'r', path, initial }))
    render()
    await settle()
    render()
    await settle()
    // A picture is added from its viewer's bar, a diff from the floating action.
    const action = nodes(render())
      .map((node) =>
        node.type === 'ImagePager' ? node.props.action : node.type === 'FloatingActionButton' && node.props,
      )
      .find(Boolean)
    assert.equal(action.disabled, false)
    action.onPress()
    const context = JSON.parse(store.drafts['a:chat:task:context'])[0]
    if (initial === 'all') {
      assert.equal(calls.find((call) => call[1] === 'git.diff').at(-1), 'all')
      assert.equal(context.diff.staged, 'all')
    } else {
      assert.equal(context.source, 'tab')
      assert.equal(context.referenceOnly, true)
      assert.equal(JSON.stringify(store.drafts).includes('data:image'), false)
    }
    hooks.dispose()
  })
}

for (const folderOnly of [true, false]) {
  test(`a picture ${folderOnly ? 'outside Git has only its path' : 'in a repository has its path and the switch'} between the bar and itself`, async () => {
    const hooks = hookHarness()
    const store = {
      computers: [{ id: 'a', status: 'online' }],
      projects: [{ id: 'a:p', computerId: 'a' }],
      chats: [],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (_host, method) =>
        method === 'files.explorerBindings'
          ? [{ repoId: 'r', setupState: 'ready', repoName: 'Repo', folderOnly }]
          : { url: 'data:image/png;base64,AA==' },
    }
    const { FileViewer } = load('components/FileViewer.tsx', 'ios', {
      './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
      react: hooks.react,
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }) },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({}) },
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ host: 'a', rows: [] }) },
      '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
    })
    const render = () =>
      hooks.render(() => FileViewer({ computerId: 'a', contextId: 'project:p', repoId: 'r', path: 'vid/draft.jpg' }))
    render()
    await settle()
    render()
    await settle()
    const tree = render()
    // The bar is opaque and keeps its own room, so nothing under it makes room for the status bar again.
    for (const node of nodes(tree)) {
      const { paddingTop = 0 } = Object.assign({}, ...[node.props?.style].flat(Infinity).filter(Boolean))
      assert.ok(paddingTop < 44, `${String(node.type)} leaves ${paddingTop} pt`)
      const empty = node.type === 'View' && ![node.props?.children].flat(Infinity).some(Boolean)
      assert.ok(!empty, 'an empty row takes room above the picture')
    }
    assert.ok(find(tree, 'ImagePager'))
    assert.equal(!!find(tree, 'Segmented'), !folderOnly)
    hooks.dispose()
  })
}

test('a file browsed from New returns to its original composer and keeps its workspace provenance', async () => {
  const hooks = hookHarness()
  const destinations = []
  const store = {
    computers: [{ id: 'a', status: 'online' }],
    projects: [{ id: 'a:p', computerId: 'a' }],
    chats: [],
    drafts: { 'a:new:a:p': '> Preserve quote\n\nExisting work', 'a:new:a:p:workspace': '{"version":1,"mode":null}' },
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (_host, method) =>
      method === 'files.explorerBindings' ? [{ repoId: 'r', setupState: 'ready' }] : { content: 'Readme' },
    addExplorerFile(input) {
      const next = explorerDrafts.addExplorerFile(store, input)
      store.drafts = next.drafts
      return next.destination
    },
  }
  const { FileViewer } = load('components/FileViewer.tsx', 'android', {
    './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
    react: hooks.react,
    'expo-router': {
      useRouter: () => ({
        dismissTo: (to) => destinations.push(to),
        push: () => {
          throw Error('must return to the existing New composer')
        },
      }),
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({ addToMessage: 'Add to message' }) },
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ host: 'a', rows: [] }) },
    '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
  })
  const render = () =>
    hooks.render(() =>
      FileViewer({
        computerId: 'a',
        contextId: 'project:p',
        repoId: 'r',
        path: 'README.md',
        composer: { projectId: 'a:p' },
      }),
    )
  render()
  await settle()
  render()
  await settle()
  await nodes(render())
    .find((node) => node.type === 'FloatingActionButton')
    .props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(destinations)), [
    { pathname: '/new', params: { computer: 'a', project: 'a:p' } },
  ])
  assert.equal(store.drafts['a:new:a:p'], '> Preserve quote\n\nExisting work')
  assert.equal(store.drafts['a:new:a:p:workspace'], '{"version":1,"mode":null}')
  assert.equal(JSON.parse(store.drafts['a:new:a:p:context'])[0].path, 'README.md')
  hooks.dispose()
})

test('a combined mention/context budget failure leaves every reference editable instead of dropping files', async () => {
  const hooks = hookHarness()
  const alerts = []
  let sends = 0
  const contexts = Array.from({ length: 30 }, (_, i) => ({ repoId: 'r', path: `${i}.ts`, source: 'mention' }))
  const store = {
    selected: 'a',
    chats: [],
    missingMethods: {},
    appPreferences: {},
    drafts: {
      draft: '@extra Review files',
      'draft:context': JSON.stringify(contexts),
      'draft:mentions': JSON.stringify([
        { file: { repoId: 'r', path: 'extra.ts' }, insertion: '@extra ', token: '@extra ' },
      ]),
    },
    setDraft: (key, value) => {
      store.drafts[key] = value
    },
  }
  const { Composer } = load('components/Composer.tsx', 'ios', {
    react: hooks.react,
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
    '@ramu/shared/chat/composerDraft': {
      composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
    },
    '../runtime/store': { useStore: () => store },
    '../i18n': { useT: () => ({ fileReferenceLimit: 'Remove a reference before sending' }) },
    './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
  })
  const render = () =>
    hooks.render(() =>
      Composer({
        computerId: 'a',
        draftKey: 'draft',
        running: false,
        model: { provider: 'claude-code', model: 'opus' },
        onModel() {},
        onSend: async () => {
          sends++
        },
      }),
    )
  render()
  nodes(render())
    .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
    .props.onPress()
  await settle()
  assert.equal(sends, 0)
  assert.equal(alerts[0][1], 'Remove a reference before sending')
  assert.equal(JSON.parse(store.drafts['draft:context']).length, 30)
  assert.equal(store.drafts.draft, '@extra Review files')
  hooks.dispose()
})

for (const scenario of ['unsupported', 'folder', 'line']) {
  test(`file preview handles ${scenario} without an unsafe fallback or a misleading Git action`, async () => {
    const hooks = hookHarness()
    const calls = [],
      timers = new Map()
    let timerId = 0
    const store = {
      computers: [{ id: 'a', status: 'online' }],
      projects: [{ id: 'a:p', computerId: 'a' }],
      chats: [],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (scenario === 'unsupported') throw Error('Bindings refused')
        if (args[1] === 'files.explorerBindings')
          return [{ repoId: 'r', setupState: 'ready', folderOnly: scenario === 'folder' }]
        return { content: '# Title\nSecond line' }
      },
    }
    const { FileViewer } = load(
      'components/FileViewer.tsx',
      'android',
      {
        react: hooks.react,
        '../runtime/store': { useStore: () => store },
        '../i18n': { useT: () => ({ fileNoGit: 'No Git in this folder' }) },
        '../runtime/useWorkspaces': { useWorkspaces: () => ({ host: 'a', rows: [] }) },
        '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
      },
      {
        setTimeout: (callback) => {
          timers.set(++timerId, callback)
          return timerId
        },
        clearTimeout: (id) => timers.delete(id),
      },
    )
    const render = () =>
      hooks.render(() =>
        FileViewer({
          computerId: 'a',
          contextId: 'project:p',
          repoId: 'r',
          path: 'README.md',
          ...(scenario === 'folder' ? { initial: 'all' } : scenario === 'line' ? { line: '2' } : {}),
        }),
      )
    render()
    await settle()
    render()
    await settle()
    const tree = render()
    if (scenario === 'unsupported') {
      assert.equal(calls.length, 1)
      assert.ok(nodes(tree).some((node) => String(node.props?.children).includes('Bindings refused')))
    } else if (scenario === 'folder') {
      assert.ok(calls.every((call) => call[1] !== 'git.diff'))
      // Shown as the page's empty state.
      assert.ok(nodes(tree).some((node) => node.type === 'Nothing' && node.props.title === 'No Git in this folder'))
      // A single tab is not a choice, so a folder without Git has none.
      assert.ok(!find(tree, 'Segmented'))
    } else {
      const list = find(tree, 'PageLegendList')
      assert.ok(list, 'a Markdown line link opens source so the requested line is visible')
      const scrolls = []
      list.props.ref.current = { scrollToIndex: (value) => scrolls.push(value) }
      for (const callback of timers.values()) callback()
      assert.equal(scrolls[0].index, 1)
    }
    hooks.dispose()
  })
}

test('a later line link to an already-open Markdown preview switches to source and scrolls without refetching', async () => {
  const hooks = hookHarness()
  const timers = new Map(),
    calls = [],
    scrolls = []
  let timerId = 0
  const store = {
    computers: [{ id: 'a', status: 'online' }],
    projects: [],
    chats: [],
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (_host, method) => {
      calls.push(method)
      return method === 'files.explorerBindings'
        ? [{ repoId: 'r', setupState: 'ready' }]
        : { content: '# Title\nSecond line' }
    },
  }
  const { FileViewer } = load(
    'components/FileViewer.tsx',
    'ios',
    {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({}) },
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ host: 'a', rows: [] }) },
      '../components/Code': { highlightLines: () => null, grammarFor: () => '' },
    },
    {
      setTimeout: (callback) => {
        timers.set(++timerId, callback)
        return timerId
      },
      clearTimeout: (id) => timers.delete(id),
    },
  )
  let line
  const render = () =>
    hooks.render(() => FileViewer({ computerId: 'a', contextId: 'task', repoId: 'r', path: 'README.md', line }))
  render()
  await settle()
  render()
  await settle()
  assert.equal(find(render(), 'PageLegendList'), undefined)
  line = '2'
  render()
  const list = find(render(), 'PageLegendList')
  list.props.ref.current = { scrollToIndex: (value) => scrolls.push(value) }
  for (const callback of timers.values()) callback()
  assert.equal(scrolls[0].index, 1)
  assert.deepEqual(calls, ['files.explorerBindings', 'files.read'])
  hooks.dispose()
})

for (const scenario of ['offline', 'missing', 'available', 'changed-owner']) {
  test(`restored attachments ${scenario} are checked on their owning host before any message delivery`, async () => {
    const hooks = hookHarness()
    const request = deferred(),
      calls = [],
      alerts = [],
      sent = []
    const key = 'a:chat:task'
    const store = {
      selected: 'a',
      chats: [],
      missingMethods: {},
      appPreferences: {},
      drafts: {
        [key]: 'Review the image',
        [`${key}:restored-attachments`]: 'yes',
        [`${key}:attachments`]: JSON.stringify([
          { id: 'image', name: 'shot.png', path: '/host/image', size: 4, mimeType: 'image/png' },
        ]),
      },
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      clearComposerDraft: () => true,
      isOnline: () => scenario !== 'offline',
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (scenario === 'changed-owner') return request.promise
        return [{ id: 'image', available: scenario === 'available' }]
      },
    }
    const { Composer } = load('components/Composer.tsx', 'ios', {
      react: hooks.react,
      './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
      '@ramu/shared/chat/composerDraft': {
        composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
      },
      'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => new Proxy({}, { get: (_, key) => String(key) }) },
      '../runtime/limitTray': { describeLimitTray: () => ({}) },
      '../runtime/threadActivity': { needsGoalTray: () => false },
      './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
    })
    let props = {
      computerId: 'a',
      taskId: 'task',
      draftKey: key,
      running: false,
      model: { provider: 'codex', model: '' },
      onModel() {},
      onSend: async (...args) => sent.push(args),
    }
    const render = () => hooks.render(() => Composer(props))
    let tree = render()
    // The file's chip carries its size, and the room around the words is outside what scrolls, in whole lines.
    assert.match(nodes(tree).find((node) => node.props?.label === 'shot.png').props.note, /^4 ?(B|byte)/)
    const field = find(tree, 'TextInput').props.style
    assert.deepEqual([field.paddingTop, field.paddingBottom, field.marginVertical], [0, 0, 6])
    assert.equal(field.maxHeight % field.lineHeight, 0)
    // A field that can't scroll reports no more content than its own height, so what it draws decides: at its full
    // height it scrolls, whatever put the text there, and below it the text stays at its first line.
    const drawnAt = (height) => {
      const input = find(render(), 'TextInput').props
      input.onContentSizeChange?.({ nativeEvent: { contentSize: { height } } })
      input.onLayout({ nativeEvent: { layout: { height } } })
      return find(render(), 'TextInput').props.scrollEnabled
    }
    assert.equal(drawnAt(field.maxHeight), true, 'a full field scrolls')
    assert.equal(drawnAt(field.maxHeight - field.lineHeight), false, 'a shorter one shows from its first line')
    assert.equal(drawnAt(field.maxHeight - 0.33), true, 'a height rounded to the pixels is still full')
    assert.equal(drawnAt(field.lineHeight), false)
    tree = render()
    let nativeClears = 0
    find(tree, 'TextInput').props.ref.current = {
      clear() {
        nativeClears++
      },
    }
    nodes(tree)
      .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Send')
      .props.onPress()
    assert.equal(nativeClears, 0, 'native input stays visible during attachment validation')
    assert.equal(store.drafts[key], 'Review the image', 'the recovery draft remains until acceptance')
    if (scenario === 'changed-owner') {
      store.drafts['b:chat:task'] = 'New host request'
      props = { ...props, computerId: 'b', draftKey: 'b:chat:task' }
      render()
      render()
      request.resolve([{ id: 'image', available: true }])
    }
    await settle()
    render()
    assert.equal(sent.length, scenario === 'available' ? 1 : 0)
    if (scenario === 'offline') assert.equal(calls.length, 0)
    else assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), ['a', 'attachments.status', ['image']])
    if (scenario === 'missing') assert.equal(alerts.at(-1)[1], 'savedAttachmentMissing')
    if (scenario === 'offline') assert.equal(alerts.at(-1)[1], 'savedAttachmentOffline')
    if (scenario === 'changed-owner') assert.equal(store.drafts['b:chat:task'], 'New host request')
    if (scenario !== 'available') assert.equal(store.drafts[key], 'Review the image')
    hooks.dispose()
  })
}

/** The phone's folders over the test's files: what is in one is every file under its path. */
const folderOver = (files) =>
  class Directory {
    constructor(...parts) {
      this.path = parts.join('/')
    }
    toString() {
      return this.path
    }
    create() {}
    get exists() {
      return this.list().length > 0
    }
    list() {
      return [...files.keys()]
        .filter((path) => path.startsWith(`${this.path}/`))
        .map((path) => ({ name: path.slice(this.path.length + 1) }))
    }
  }

for (const os of ['ios', 'android']) {
  test(`${os} native profile saves commit and Forget removes recovery copies`, async () => {
    const files = new Map()
    class File {
      constructor(...parts) {
        this.path = parts.join('/')
      }
      get exists() {
        return files.has(this.path)
      }
      textSync() {
        if (!this.exists) throw new Error('missing')
        return files.get(this.path)
      }
      async text() {
        return this.textSync()
      }
      async write(text) {
        await Promise.resolve()
        this.writeSync(text)
      }
      writeSync(text) {
        files.set(this.path, text)
      }
      delete() {
        files.delete(this.path)
      }
    }
    const previous = { drafts: { 'a:new:p': 'Original draft' }, computers: [{ id: 'a' }], chats: [] }
    const rowsOf = (chat) => chat.items.filter((row) => row.kind !== 'picture')
    const storage = load('storage/index.ts', os, {
      'expo-file-system': { File, Directory: folderOver(files), Paths: { document: 'document' } },
      './localCommit': localCommitStorage,
      './threadCopies': threadCopyStorage,
    })
    storage.saveAppearance('dark')
    assert.equal(storage.readAppearance(), 'dark')
    storage.saveTextSize('larger')
    assert.equal(storage.readTextSize(), 'larger')
    storage.saveThemeLibraryText('[]')
    storage.saveSelectedThemeId('theme')
    storage.contentStorage.setItem('test.states', 'state')
    assert.equal(storage.contentStorage.getItem('test.states'), 'state')
    await storage.writeLocal(previous, rowsOf)
    const saved = {
      ...previous,
      drafts: { ...previous.drafts, 'a:saved-messages': 'Saved library' },
      chats: [{ id: 'a:t', items: [{ text: 'Thread words' }, { kind: 'picture' }] }],
    }
    await storage.writeLocal(saved, rowsOf)
    assert.deepEqual(JSON.parse(JSON.stringify(storage.readLocal({}))), {
      ...saved,
      chats: [{ id: 'a:t', items: [{ text: 'Thread words' }] }],
    })
    // The profile itself holds no rows, so saving it does not write them again.
    for (const [path, raw] of files) assert.equal(raw.includes('Thread words'), path.includes('.threads/'), path)
    await storage.writeLocal({ computers: [], drafts: {}, chats: [] }, rowsOf, { replaceBackups: true })
    assert.deepEqual(JSON.parse(JSON.stringify(storage.readLocal({}))), { computers: [], drafts: {}, chats: [] })
    for (const raw of files.values())
      for (const words of ['Original draft', 'Saved library', 'Thread words']) assert.ok(!raw.includes(words), words)
    assert.ok(![...files.keys()].some((path) => path.includes('.threads/')))
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} new-thread repository defaults refresh without replacing explicit choices or accepting stale responses`, async () => {
    const hooks = hookHarness()
    const requests = []
    const listeners = new Map()
    let submitted
    const store = {
      chats: [],
      selected: 'a',
      computers: [{ id: 'a', name: 'Laptop', status: 'online' }],
      projects: ['p', 'q'].map((id) => ({ id: `a:${id}`, computerId: 'a', name: id, kind: 'repo' })),
      drafts: { 'a:new:a:p': 'Keep my request' },
      defaults: {},
      appPreferences: { a: { defaultCheckoutMode: 'current' } },
      isOnline: () => true,
      mayUse: () => true,
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      invoke: (host, method, project) => {
        const request = deferred()
        requests.push({ host, method, project, ...request })
        return request.promise
      },
      subscribe: (host, listener) => {
        listeners.set(host, listener)
        return () => {
          listeners.delete(host)
        }
      },
      createChat: async (input) => {
        submitted = input
        return 'a:new'
      },
    }
    const { default: NewChat } = load('app/new.tsx', os, {
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
      react: hooks.react,
      'expo-router': {
        useRouter: () => ({ replace() {} }),
        useLocalSearchParams: () => ({ project: 'a:p' }),
      },
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/workspaces': workspaceChoices,
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
      '../runtime/store': { useStore: () => store },
      '../runtime/types': { STANDALONE: 'no-project' },
      '../i18n': { useT: () => ({ newChat: 'New thread' }) },
      '../components/Keyboard': {
        useKeyboardInset: () => 0,
        useKeyboardOpen: () => 0 > 0,
        KeyboardPadding: 'KeyboardPadding',
      },
    })
    const render = () => hooks.render(() => NewChat())
    render()
    assert.equal(requests.length, 1)
    listeners.get('a')('workspace:changed', {})
    listeners.get('a')('settings:changed', {})
    const latest = {
      defaultCheckoutMode: 'worktree',
      branchPrefix: 'latest/',
      branchNaming: 'fixed',
      branchInstructions: '',
      worktreeUnavailable: null,
      configSource: 'ramu.json',
    }
    requests[2].resolve(latest)
    await settle()
    let tree = render()
    nodes(tree)
      .find((node) => node.key === 'current')
      .props.onPress()
    render()
    requests[0].resolve({ ...latest, branchPrefix: 'stale/' })
    requests[1].resolve({ ...latest, branchPrefix: 'also-stale/' })
    await settle()
    tree = render()
    await find(tree, 'Composer').props.onSend('Keep my request', 'send', [], [])
    assert.equal(submitted.mode, 'current')
    assert.equal(submitted.branchPrefix, 'latest/')
    assert.equal(store.drafts['a:new:a:p'], 'Keep my request')
    listeners.get('a')('workspace:changed', {})
    const oldRequest = requests.at(-1)
    nodes(find(tree, 'Composer').props.header)
      .find((node) => node.props?.icon === 'RepositoryGlyph' || node.props?.icon === 'Folder')
      .props.onPress()
    tree = render()
    nodes(tree)
      .find((node) => node.key === 'a:q')
      .props.onPress()
    render()
    const nextRequest = requests.at(-1)
    assert.equal(nextRequest.project, 'q')
    nextRequest.resolve({ ...latest, defaultCheckoutMode: 'current', branchPrefix: 'project-q/' })
    oldRequest.resolve({ ...latest, branchPrefix: 'late-project-p/' })
    await settle()
    tree = render()
    await find(tree, 'Composer').props.onSend('Project Q request', 'send', [], [])
    assert.equal(submitted.projectId, 'a:q')
    assert.equal(submitted.branchPrefix, 'project-q/')
    hooks.dispose()
    assert.equal(listeners.size, 0)
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} workspace name editing preserves its original concurrency check and does not repeat a pending save`, async () => {
    const hooks = hookHarness()
    const requests = []
    let closed = 0
    const labels = {
      renameWorkspace: 'Rename workspace',
      workspaceName: 'Workspace name',
      workspaceNameHint: 'Shared label',
      workspaceRenameOffline: 'Connect host',
      workspaceRenameConflict: 'Name changed elsewhere',
      save: 'Save',
      cancel: 'Cancel',
    }
    const { WorkspaceNameSheet } = load('components/WorkspaceNameSheet.tsx', os, {
      react: hooks.react,
      '../i18n': { useT: () => labels },
    })
    let online = true
    let workspace = { id: 'w', name: 'Original' }
    const onSave = (name, before) => {
      const request = deferred()
      requests.push({ name, before, ...request })
      return request.promise
    }
    const render = () =>
      hooks.render(() =>
        WorkspaceNameSheet({
          workspace,
          online,
          onSave,
          onClose: () => {
            closed++
          },
        }),
      )
    let tree = render()
    find(tree, 'TextField').props.onChangeText('  Shared login  ')
    workspace = { id: 'w', name: 'Someone else changed it' }
    tree = render()
    const save = nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'Save')
    save.props.onPress()
    save.props.onPress()
    assert.equal(requests.length, 1)
    assert.equal(requests[0].name, 'Shared login')
    assert.equal(requests[0].before, 'Original')
    find(render(), 'Sheet').props.onClose()
    assert.equal(closed, 0)
    requests[0].reject(new Error('Workspace name changed elsewhere. Reopen the name editor to review it.'))
    await settle()
    tree = render()
    assert.equal(find(tree, 'TextField').props.value, '  Shared login  ')
    assert.ok(
      nodes(tree).some((node) => node.type === 'ActionError' && node.props.children === 'Name changed elsewhere'),
    )
    online = false
    tree = render()
    find(tree, 'TextField').props.onSubmitEditing()
    assert.equal(requests.length, 1)
    assert.equal(find(tree, 'TextField').props.disabled, true)
    online = true
    tree = render()
    nodes(tree)
      .find((node) => node.type === 'Button' && node.props.title === 'Save')
      .props.onPress()
    requests[1].reject(new Error('Rename refused'))
    await settle()
    tree = render()
    assert.ok(
      nodes(tree).some((node) => node.type === 'ActionError' && String(node.props.children).includes('Rename refused')),
    )
    nodes(tree)
      .find((node) => node.type === 'Button' && node.props.title === 'Save')
      .props.onPress()
    hooks.dispose()
    requests[2].resolve()
    await settle()
    assert.equal(closed, 0, 'a late response cannot close a new scope’s editor')
  })

  test(`${os} workspace rename uses its owning host and preserves the new-thread draft through a host switch`, async () => {
    const hooks = hookHarness()
    const calls = []
    const rename = deferred()
    let refreshed = 0
    const store = {
      chats: [],
      selected: 'a',
      computers: ['a', 'b'].map((id) => ({ id, name: id, status: 'online' })),
      projects: [{ id: 'a:p', computerId: 'a', name: 'Project', kind: 'repo' }],
      drafts: {
        'a:new:a:p': 'Keep my message',
        'a:new:a:p:workspace': JSON.stringify({ version: 1, mode: 'worktree', workspaceId: 'w', name: 'Original' }),
      },
      defaults: {},
      appPreferences: { a: { defaultCheckoutMode: 'current' } },
      isOnline: () => true,
      mayUse: () => true,
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      subscribe: () => () => {},
      invoke: (host, method, ...args) => {
        calls.push({ host, method, args })
        return method === 'workspaces.rename'
          ? rename.promise
          : Promise.resolve({ defaultCheckoutMode: 'current', branchPrefix: 'ramu/', branchNaming: 'fixed' })
      },
      createChat: async () => {
        throw new Error('Rename must not create a thread')
      },
    }
    const catalog = {
      rows: [{ id: 'w', projectId: 'p', name: 'Original' }],
      refresh: () => {
        refreshed++
      },
    }
    const { default: NewChat } = load('app/new.tsx', os, {
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
      react: hooks.react,
      'expo-router': { useRouter: () => ({ replace() {} }), useLocalSearchParams: () => ({ project: 'a:p' }) },
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/workspaces': workspaceChoices,
      '../runtime/useWorkspaces': { useWorkspaces: () => catalog },
      '../runtime/store': { useStore: () => store },
      '../runtime/types': { STANDALONE: 'no-project' },
      '../i18n': { useT: () => ({ renameWorkspace: 'Rename workspace' }) },
      '../components/Keyboard': {
        useKeyboardInset: () => 0,
        useKeyboardOpen: () => 0 > 0,
        KeyboardPadding: 'KeyboardPadding',
      },
    })
    const render = () => hooks.render(() => NewChat())
    let tree = render()
    nodes(tree)
      .find(
        (node) =>
          node.type === 'Row' &&
          nodes(node).some((child) => child.type === 'T' && child.props.children === 'Rename workspace'),
      )
      .props.onPress()
    tree = render()
    const sheet = find(tree, 'WorkspaceNameSheet')
    assert.equal(sheet.props.workspace.id, 'w')
    const saving = sheet.props.onSave('New label', 'Original')
    nodes(tree)
      .find((node) => node.key === 'b')
      .props.onPress()
    tree = render()
    assert.equal(find(tree, 'WorkspaceNameSheet'), undefined)
    rename.resolve({ id: 'w', name: 'New label' })
    await saving
    sheet.props.onClose()
    render()
    assert.deepEqual(
      calls.filter((call) => call.method === 'workspaces.rename'),
      [{ host: 'a', method: 'workspaces.rename', args: ['w', 'New label', 'Original'] }],
    )
    assert.equal(refreshed, 0, 'a late old-host response does not refresh a new-host catalog')
    assert.equal(store.drafts['a:new:a:p'], 'Keep my message')
    assert.equal(JSON.parse(store.drafts['a:new:a:p:workspace']).workspaceId, 'w')
    assert.ok(!calls.some((call) => /tasks\.(create|setup)|agent\.start/.test(call.method)))
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} branch naming cancels abandoned requests and manual edits win late generation`, async () => {
    const hooks = hookHarness()
    const requests = []
    const store = {
      invoke(host, method, ...args) {
        const request = deferred()
        requests.push({ host, method, args, ...request })
        return method === 'tasks.cancelBranch' ? Promise.resolve() : request.promise
      },
    }
    const { BranchNameControls } = load('components/BranchNameControls.tsx', os, {
      react: hooks.react,
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => components },
    })
    let props = {
      host: 'a',
      projectId: 'p',
      title: 'Fix login',
      online: true,
      branchPrefix: 'team/',
      intent: { strategy: 'semantic', instructions: '', prompt: 'Fix login' },
      onChange: (choice) => {
        props = { ...props, choice }
      },
      defaults: { strategy: 'fixed', prefix: 'team/', types: ['feat/', 'fix/'] },
      onKindChange: (kind, choice) => {
        props = { ...props, kind, choice }
      },
    }
    const render = () => hooks.render(() => BranchNameControls(props))
    const button = (tree, title) =>
      nodes(tree).find(
        (node) => (node.type === 'Button' || node.type?.name === 'ContentAction') && node.props.title === title,
      )
    let tree = render()
    button(tree, 'branchNameGenerate').props.onPress()
    button(tree, 'branchNameGenerate').props.onPress()
    assert.equal(requests.length, 1, 'two taps before rerender start one model operation')
    const original = requests[0]
    assert.match(original.args[3], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    tree = render()
    find(tree, 'TextField').props.onChangeText('mine/login')
    tree = render()
    original.resolve({ name: 'late/login', source: 'generated' })
    await settle()
    assert.equal(props.choice.name, 'mine/login')
    assert.equal(requests[1].method, 'tasks.cancelBranch')
    assert.equal(requests[1].host, 'a')
    assert.equal(requests[1].args[0], original.args[3])
    button(tree, 'branchNameGenerate').props.onPress()
    const abandoned = requests.at(-1)
    props = { ...props, host: 'b', projectId: 'q' }
    render()
    abandoned.resolve({ name: 'wrong/host', source: 'generated' })
    await settle()
    assert.equal(props.choice.name, 'mine/login')
    assert.equal(requests.at(-1).method, 'tasks.cancelBranch')
    assert.equal(requests.at(-1).host, 'a')
    tree = render()
    button(tree, 'branchNameGenerate').props.onPress()
    const dismissed = requests.at(-1)
    hooks.dispose()
    dismissed.resolve({ name: 'dismissed/name', source: 'generated' })
    await settle()
    assert.equal(props.choice.name, 'mine/login')
  })

  test(`${os} branch previews use frozen naming inputs, reject invalid edits and surface failures`, async () => {
    const hooks = hookHarness()
    const requests = []
    const { BranchNameControls } = load('components/BranchNameControls.tsx', os, {
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      react: hooks.react,
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '../runtime/store': {
        useStore: () => ({
          invoke(host, method, ...args) {
            const request = deferred()
            requests.push({ host, method, args, ...request })
            return request.promise
          },
        }),
      },
      '../i18n': { useT: () => components, useSay: () => (text) => text },
    })
    let props = {
      host: 'a',
      projectId: 'p',
      title: 'Fix login',
      online: true,
      branchPrefix: 'team/',
      intent: { strategy: 'fixed', instructions: '', prompt: 'Fix login' },
      onChange: (choice) => {
        props = { ...props, choice }
      },
      defaults: { strategy: 'fixed', prefix: 'team/', types: ['feat/', 'fix/'] },
      onKindChange: (kind, choice) => {
        props = { ...props, kind, choice }
      },
    }
    const render = () => hooks.render(() => BranchNameControls(props))
    const button = (tree, title) =>
      nodes(tree).find(
        (node) => (node.type === 'Button' || node.type?.name === 'ContentAction') && node.props.title === title,
      )
    let tree = render()
    assert.equal(button(tree, 'branchNameGenerate'), undefined)
    const option = (title) => nodes(tree).find((node) => node.type === 'SheetOption' && node.props.title === title)
    assert.equal(option('Kind of branch').props.help, 'team/')
    find(tree, 'TextField').props.onChangeText('team/login')
    tree = render()
    option('Kind of branch').props.onPress()
    tree = render()
    option('fix/').props.onPress()
    tree = render()
    assert.equal(props.choice.name, 'fix/login')
    assert.equal(option('Kind of branch').props.help, 'fix/')
    assert.equal(option('feat/'), undefined, 'the list folds once a kind is picked')
    find(tree, 'TextField').props.onChangeText('bad..name')
    tree = render()
    assert.equal(button(tree, 'branchNamePreview').props.disabled, true)
    button(tree, 'branchNamePreview').props.onPress()
    assert.equal(requests.length, 0)
    find(tree, 'TextField').props.onChangeText('manual/login')
    tree = render()
    button(tree, 'branchNamePreview').props.onPress()
    requests[0].resolve([{ id: 'repo' }])
    await settle()
    const preview = requests[1]
    assert.equal(preview.method, 'tasks.plan')
    assert.deepEqual(Array.from(preview.args[2]), ['repo'])
    assert.equal(preview.args[3].name, 'manual/login')
    assert.equal(preview.args[4].branchPrefix, 'team/')
    assert.equal(preview.args[4].strategy, 'fixed')
    preview.resolve([
      {
        repoId: 'repo',
        repoName: 'Repo',
        baseRef: 'main',
        baseOid: 'abcd1234',
        taskBranch: 'manual/login',
        path: '/work/login',
      },
    ])
    await settle()
    tree = render()
    assert.ok(nodes(tree).some((node) => node.props?.children === 'branchNameProvisional'))
    find(tree, 'TextField').props.onChangeText('manual/changed')
    render()
    tree = render()
    assert.ok(!nodes(tree).some((node) => node.props?.children === 'branchNameProvisional'))
    button(tree, 'branchNamePreview').props.onPress()
    requests.at(-1).reject(new Error('Plan refused'))
    await settle()
    tree = render()
    assert.ok(nodes(tree).some((node) => String(node.props?.children).includes('Plan refused')))
    props = { ...props, online: false }
    tree = render()
    assert.equal(button(tree, 'branchNamePreview').props.disabled, true)
    const count = requests.length
    button(tree, 'branchNamePreview').props.onPress()
    assert.equal(requests.length, count)
    hooks.dispose()
  })
}

for (const ambiguous of [false, true]) {
  test(`queued reviewed bases ${ambiguous ? 'keep unknown outcomes uncertain' : 'pause on confirmed rejection and require durable approval'}`, async () => {
    const { newChatHost } = await import('../src/runtime/newChatHost.ts')
    const hooks = hookHarness()
    const refs = []
    const calls = [],
      writes = [],
      journals = []
    let failWrite = false
    class HostError extends Error {
      constructor(message, status = 0, ambiguous = false) {
        super(message)
        this.status = status
        this.ambiguous = ambiguous
      }
    }
    const initial = {
      computers: [{ id: 'a', name: 'Host', status: 'offline' }],
      projects: [{ id: 'a:p', computerId: 'a' }],
      chats: [],
      drafts: {},
      outbox: [],
    }
    const { StoreProvider } = load('runtime/store.tsx', 'ios', {
      './hostConnection': hostConnection,
      react: {
        memo: (component) => component,
        ...hooks.react,
        createContext: () => ({ Provider: 'Store' }),
        useEffect() {},
        useRef(value) {
          const ref = hooks.react.useRef(value)
          refs.push(ref)
          return ref
        },
      },
      'react-native': { AppState: { currentState: 'active' } },
      '../storage': {
        readLocal: (defaults) => ({ ...defaults, ...initial }),
        writeLocal: (value) => {
          if (failWrite) throw new Error('Storage full')
          writes.push(JSON.parse(JSON.stringify(value)))
        },
        readOutbox: () => null,
        writeOutbox() {},
        onOtherTab: () => () => {},
        oneTabAtATime: (_name, work) => work(),
        readSendJournal: () => [],
        readDrafts: () => null,
        writeDrafts: () => {},
        writeSendJournal: (ids) => {
          if (failWrite) throw new Error('Storage full')
          journals.push([...ids])
        },
      },
      './newChatHost': { newChatHost },
      './workspaces': workspaceChoices,
      './transport': { HostError, SuspendedError: class extends HostError {} },
    })
    const render = () => hooks.render(() => StoreProvider({ children: null })).props.store
    let store = render()
    const stateRef = refs[0]
    const connectionRef = refs[1]
    connectionRef.current.set('a', {
      controller: new AbortController(),
      client: {
        invoke: async (method, ...args) => {
          calls.push({ method, args })
          if (method === 'tasks.workspaceOptions') return { branchNameControls: true }
          if (method === 'repos.list') return [{ id: 'repo' }]
          if (method === 'tasks.plan')
            return [
              {
                repoId: 'repo',
                repoName: 'Repo',
                baseRef: 'main',
                baseOid: 'new-base',
                taskBranch: 'mine/login',
                path: '/work/login',
              },
            ]
          if (method === 'thread.start')
            throw new HostError(
              'Repository HEAD changed since preview. Review the worktree plan and try again.',
              400,
              ambiguous,
            )
          throw new Error(`Unexpected ${method}`)
        },
      },
    })
    stateRef.current.computers[0].status = 'online'
    const reviewed = [
      {
        repoId: 'repo',
        repoName: 'Repo',
        baseRef: 'main',
        baseOid: 'old-base',
        taskBranch: 'mine/login',
        path: '/work/login',
      },
    ]
    const candidate = { name: 'mine/login', source: 'manual' }
    await store.createChat({
      computerId: 'a',
      projectId: 'a:p',
      text: 'Fix login',
      provider: 'codex',
      model: '',
      effort: '',
      mode: 'worktree',
      branchPrefix: 'team/',
      branchChoice: candidate,
      reviewedPlan: reviewed,
      branchNaming: { strategy: 'fixed', instructions: '', prompt: 'Fix login' },
    })
    reviewed[0].baseOid = 'caller-mutated'
    candidate.name = 'caller-mutated'
    await settle()
    store = render()
    const item = store.outbox[0]
    assert.equal(item.state, ambiguous ? 'uncertain' : 'review')
    const first = calls.find((call) => call.method === 'thread.start')
    assert.equal(first.args[1][0].baseOid, 'old-base')
    assert.equal(first.args[0].branchChoice.name, 'mine/login')
    assert.ok(!calls.some((call) => call.method === 'tasks.plan'))
    if (ambiguous) {
      await assert.rejects(store.previewOutbox(item.id), /not awaiting/)
      await assert.rejects(store.resumeOutbox(item.id, reviewed), /not awaiting/)
    } else {
      const updated = await store.previewOutbox(item.id)
      failWrite = true
      await assert.rejects(store.resumeOutbox(item.id, updated), /Storage full/)
      assert.equal(render().outbox[0].state, 'review')
      assert.equal(calls.filter((call) => call.method === 'thread.start').length, 1)
      failWrite = false
      await store.resumeOutbox(item.id, updated)
      updated[0].baseOid = 'caller-mutated'
      await settle()
      store = render()
      assert.equal(store.outbox[0].state, 'review', 'a second base movement pauses again')
      const second = calls.filter((call) => call.method === 'thread.start')[1]
      assert.equal(second.args[0].requestId, first.args[0].requestId)
      assert.equal(second.args[1][0].baseOid, 'new-base')
      assert.ok(
        writes.some(
          (value) => value.outbox[0]?.state === 'waiting' && value.outbox[0]?.reviewedPlan[0].baseOid === 'new-base',
        ),
      )
      assert.equal(store.chats.length, 1)
    }
    assert.ok(
      journals.some((ids) => ids.includes(item.id)),
      'the message is journalled before it reaches the network',
    )
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} new-thread naming keeps reviewed bases through offline enqueue and drops a mismatched review`, async () => {
    const hooks = hookHarness()
    const submitted = []
    let online = true
    const store = {
      chats: [],
      selected: 'a',
      computers: [{ id: 'a', name: 'Host' }],
      projects: [{ id: 'a:p', computerId: 'a', name: 'Project' }],
      drafts: { 'a:new:a:p': 'Fix login', 'a:new:a:p:workspace': '{"version":1,"mode":"worktree"}' },
      defaults: {},
      appPreferences: { a: { defaultCheckoutMode: 'current' } },
      isOnline: () => online,
      mayUse: () => true,
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      subscribe: () => () => {},
      invoke: async () => ({
        defaultCheckoutMode: 'current',
        branchPrefix: 'team/',
        branchNaming: 'semantic',
        branchInstructions: '',
        worktreeUnavailable: null,
      }),
      createChat: async (input) => {
        submitted.push(input)
        return 'pending'
      },
    }
    const { default: NewChat } = load('app/new.tsx', os, {
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
      react: hooks.react,
      'expo-router': { useLocalSearchParams: () => ({ project: 'a:p' }), useRouter: () => ({ replace() {} }) },
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/workspaces': workspaceChoices,
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
      '../runtime/store': { useStore: () => store },
      '../runtime/types': { STANDALONE: 'no-project' },
      '../i18n': { useT: () => components },
      '../components/Keyboard': {
        useKeyboardInset: () => 0,
        useKeyboardOpen: () => 0 > 0,
        KeyboardPadding: 'KeyboardPadding',
      },
    })
    const render = () => hooks.render(() => NewChat())
    render()
    await settle()
    let tree = render()
    nodes(find(tree, 'Composer').props.header)
      .find((node) => node.props?.icon === 'GitBranch')
      .props.onPress()
    tree = render()
    let controls = find(tree, 'BranchNameControls')
    assert.equal(controls.props.host, 'a')
    controls.props.onChange({ name: 'mine/login', source: 'manual' })
    tree = render()
    controls = find(tree, 'BranchNameControls')
    assert.equal(controls.props.choice.name, 'mine/login')
    const reviewed = [{ repoId: 'repo', baseOid: 'reviewed-base' }]
    controls.props.onReview(reviewed)
    render()
    online = false
    render()
    tree = render()
    await find(tree, 'Composer').props.onSend('Fix login', 'send', [], [])
    assert.equal(submitted[0].reviewedPlan[0].baseOid, 'reviewed-base')
    assert.equal(submitted[0].branchChoice.name, 'mine/login')
    store.drafts['a:new:a:p'] = 'Fix another issue'
    tree = render()
    await find(tree, 'Composer').props.onSend('Fix another issue', 'send', [], [])
    assert.equal(submitted[1].reviewedPlan, undefined)
    assert.equal(submitted[1].branchChoice.name, 'mine/login', 'manual edits survive a changed prompt')
    find(tree, 'BranchNameControls').props.onChange({ name: 'bad..name', source: 'manual' })
    tree = render()
    await assert.rejects(find(tree, 'Composer').props.onSend('Fix another issue', 'send', [], []), /branchNameInvalid/)
    assert.equal(submitted.length, 2)
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} changed-base review shows commits and requires a successful explicit approval before closing`, async () => {
    const hooks = hookHarness()
    const preview = deferred(),
      approval = deferred()
    const calls = []
    let online = true,
      closed = 0
    const { WorktreeBaseReview } = load('components/WorktreeBaseReview.tsx', os, {
      react: hooks.react,
      '../runtime/store': {
        useStore: () => ({
          isOnline: (host) => {
            assert.equal(host, 'a')
            return online
          },
          previewOutbox: (id) => {
            calls.push(['preview', id])
            return preview.promise
          },
          resumeOutbox: (id, plan) => {
            calls.push(['resume', id, plan])
            return approval.promise
          },
        }),
      },
      '../i18n': { useT: () => components },
    })
    const item = {
      id: 'pending',
      computerId: 'a',
      state: 'review',
      reviewedPlan: [{ repoId: 'r', baseOid: 'oldbase' }],
    }
    const render = () =>
      hooks.render(() =>
        WorktreeBaseReview({
          item,
          onClose: () => {
            closed++
          },
        }),
      )
    const button = (tree) =>
      nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'branchRetryBases')
    let tree = render()
    assert.equal(button(tree).props.disabled, true)
    const plan = [
      {
        repoId: 'r',
        repoName: 'Repo',
        baseRef: 'main',
        baseOid: 'newbase',
        taskBranch: 'mine/login',
        path: '/work/login',
      },
    ]
    preview.resolve(plan)
    await settle()
    tree = render()
    assert.equal(button(tree).props.disabled, false)
    assert.ok(JSON.stringify(tree).includes('oldbase'))
    assert.ok(JSON.stringify(tree).includes('newbase'))
    button(tree).props.onPress()
    button(tree).props.onPress()
    assert.equal(calls.filter(([method]) => method === 'resume').length, 1)
    assert.equal(calls[1][1], 'pending')
    assert.equal(calls[1][2], plan)
    assert.equal(closed, 0)
    approval.reject(new Error('Storage full'))
    await settle()
    tree = render()
    assert.ok(
      nodes(tree).some(
        (node) => typeof node.props?.children === 'string' && node.props.children.includes('Storage full'),
      ),
    )
    assert.equal(closed, 0)
    online = false
    tree = render()
    assert.equal(button(tree).props.disabled, true)
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} Explorer loads continuation pages once and discards pages from a previous host`, async () => {
    const hooks = hookHarness()
    const calls = []
    let params = { computer: 'a', ctx: 'project:p' }
    let finishPage
    const store = {
      drafts: {},
      rememberExplorer() {},
      projects: [],
      chats: [],
      computers: [
        { id: 'a', name: 'Laptop' },
        { id: 'b', name: 'Server' },
      ],
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      invoke: async (host, method, context, repo, path, cursor) => {
        calls.push([host, method, context, repo, path, cursor])
        if (method === 'files.explorerBindings') return [{ repoId: 'r', repoName: 'Repo', setupState: 'ready' }]
        if (method === 'files.browse') {
          if (cursor === 'page-2')
            return new Promise((resolve) => {
              finishPage = resolve
            })
          return {
            entries: [{ name: `${host}.txt`, path: `${host}.txt`, kind: 'file' }],
            truncated: host === 'a',
            ...(host === 'a' ? { nextCursor: 'page-2' } : {}),
          }
        }
        throw Error(`Unexpected ${method}`)
      },
    }
    const { default: Explorer } = load('app/explorer.tsx', os, {
      react: hooks.react,
      'expo-router': { useLocalSearchParams: () => params, useRouter: () => ({ push() {} }), useFocusEffect() {} },
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({ loadMoreFiles: 'Load more files' }) },
    })
    const render = () => hooks.render(() => Explorer())
    render()
    await settle()
    let tree = render()
    const more = nodes(find(tree, 'PageLegendList').props.ListFooterComponent).find((node) => node.type === 'Row')
    assert.ok(more)
    more.props.onPress()
    more.props.onPress()
    tree = render()
    assert.equal(
      nodes(find(tree, 'PageLegendList').props.ListFooterComponent).find((node) => node.type === 'Row').props.disabled,
      true,
    )
    assert.equal(calls.filter((call) => call[5] === 'page-2').length, 1)
    finishPage({ entries: [{ name: 'second.txt', path: 'second.txt', kind: 'file' }], truncated: false })
    await settle()
    tree = render()
    assert.deepEqual(
      Array.from(find(tree, 'PageLegendList').props.data, (row) => row.entry.path),
      ['a.txt', 'second.txt'],
    )
    assert.equal(
      nodes(find(tree, 'PageLegendList').props.ListFooterComponent).filter((node) => node.type === 'Row').length,
      0,
    )
    // Refresh, then switch hosts while the second page is outstanding.
    // Labels are left out in this fixture; it comes first behind ⋯.
    nodes(find(tree, 'Header').props.right)
      .find((node) => node.type === 'HeaderMenu')
      .props.actions[0].onPress()
    render()
    await settle()
    tree = render()
    nodes(find(tree, 'PageLegendList').props.ListFooterComponent)
      .find((node) => node.type === 'Row')
      .props.onPress()
    const oldFinish = finishPage
    params = { computer: 'b', ctx: 'project:p' }
    render()
    await settle()
    oldFinish({
      entries: [{ name: 'stale.txt', path: 'stale.txt', kind: 'file' }],
      truncated: false,
      nextCursor: 'stale',
    })
    await settle()
    tree = render()
    assert.deepEqual(
      Array.from(find(tree, 'PageLegendList').props.data, (row) => row.entry.path),
      ['b.txt'],
    )
    assert.equal(
      nodes(find(tree, 'PageLegendList').props.ListFooterComponent).filter((node) => node.type === 'Row').length,
      0,
    )
    more.props.onPress()
    assert.equal(calls.filter((call) => call[5] === 'page-2').length, 2)
    hooks.dispose()
  })
}

test('usage refresh recovers after transient failure and reconnect without losing last-known account data', async () => {
  const presentation = await import('../../../packages/shared/src/usage/presentation.ts')
  const providers = await import('../../../packages/shared/src/providers/providers.ts')
  const hooks = hookHarness()
  const listeners = new Set()
  let online = true,
    failRefresh = true,
    failAccounts = false,
    percent = 15,
    reads = 0
  const store = {
    language: 'en',
    computers: [{ id: 'a', name: 'Laptop' }],
    appPreferences: {},
    usage: {},
    isOnline: () => online,
    mayUse: () => true,
    subscribe: (_host, listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    invoke: async (_host, method) => {
      if (method === 'usage.refresh') {
        if (failRefresh) throw Error('Connection lost')
        return []
      }
      reads++
      if (failAccounts) throw Error('Temporary network failure')
      return [
        { provider: 'claude-code', window: 'five_hour', usedPercent: percent, updatedAt: Date.now(), status: 'ok' },
      ]
    },
  }
  const { PlanUsageSheet } = load('components/PlanUsage.tsx', 'android', {
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    react: hooks.react,
    'expo-router': { useRouter: () => ({ push() {} }) },
    '@ramu/shared/usage/presentation': presentation,
    '@ramu/shared/providers/providers': providers,
    '../runtime/store': { useStore: () => store },
  })
  const render = () => hooks.render(() => withPlanLimits(PlanUsageSheet({ hosts: ['a'], open: true, onClose() {} })))
  const reading = () => logins(render())[0].props.row.readings[0]
  const refresh = () => nodes(render()).find((node) => node.type === 'Chip' && node.props.label === 'Refresh usage')
  const hasError = () => nodes(render()).some((node) => node.props?.tone === 'bad')
  render()
  await settle()
  refresh().props.onPress()
  await settle()
  assert.equal(reading().usedPercent, 15)
  assert.equal(hasError(), true)
  assert.equal(typeof refresh().props.onPress, 'function', 'transient failure must not disable retry')
  failRefresh = false
  percent = 20
  refresh().props.onPress()
  await settle()
  assert.equal(reading().usedPercent, 20)
  assert.equal(hasError(), false)
  failAccounts = true
  for (const listener of listeners) listener('usage:changed')
  await settle()
  assert.equal(reading().usedPercent, 20)
  assert.equal(hasError(), true)
  online = false
  render()
  assert.equal(listeners.size, 0)
  const before = reads
  assert.equal(reading().usedPercent, 20)
  assert.equal(reads, before)
  online = true
  failAccounts = false
  percent = 25
  render()
  await settle()
  assert.equal(reading().usedPercent, 25)
  assert.equal(hasError(), false)
  assert.equal(listeners.size, 1)
  hooks.dispose()
})

const actionSettingsCopy = {
  manageProjectActions: 'Manage actions',
  moveActionUp: 'Move up',
  moveActionDown: 'Move down',
  hideProjectAction: 'Hide action',
  showProjectAction: 'Show action',
  useRepositoryOrder: 'Use repository order',
  actionSettingsOffline: 'Connect to change actions',
  hiddenAction: 'Hidden',
  hiddenActionsHint: 'Hidden actions do not appear in menus or shortcuts.',
}
for (const os of ['ios', 'android']) {
  test(`${os} project action management reorders IDs and hides/restores on the owning host without executing commands`, async () => {
    const hooks = hookHarness()
    const calls = []
    const a = { id: 'test', name: 'Test', command: 'echo test', source: 'ramu.json' }
    const b = { id: 'dev', name: 'Dev', command: 'echo dev', source: 'ramu.json' }
    let settings = { actions: [a, b], hiddenIds: [], customOrder: false }
    let finish
    const store = {
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      invoke: async (host, method, ...args) => {
        calls.push([host, method, ...args])
        if (method === 'projects.actionSettings') return settings
        if (method === 'projects.reorderActions') {
          settings = { ...settings, actions: [b, a], customOrder: true }
          return settings
        }
        if (method === 'projects.setActionVisibility') {
          settings = { ...settings, hiddenIds: args[2] ? [args[1]] : [] }
          return new Promise((resolve) => {
            finish = () => resolve(settings)
          })
        }
        if (method === 'projects.resetActionOrder') {
          settings = { ...settings, actions: [a, b], customOrder: false }
          return settings
        }
        throw Error(`Unexpected ${method}`)
      },
    }
    const { ProjectCommandSettings } = load('components/ProjectCommandSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => actionSettingsCopy },
    })
    const render = () =>
      hooks.render(() => ProjectCommandSettings({ hostId: 'remote', projectId: 'p', open: true, onClose() {} }))
    const button = (label) =>
      nodes(render()).find(
        (node) => node.type === 'Button' && (node.props.accessibilityLabel === label || node.props.title === label),
      )
    render()
    await settle()
    button('Move down: Test').props.onPress()
    await settle()
    assert.ok(
      calls.some(
        (call) => JSON.stringify(call) === JSON.stringify(['remote', 'projects.reorderActions', 'p', ['dev', 'test']]),
      ),
    )
    const hide = button('Hide action: Test')
    hide.props.onPress()
    hide.props.onPress()
    assert.equal(calls.filter((call) => call[1] === 'projects.setActionVisibility').length, 1)
    assert.equal(button('Hide action: Test').props.disabled, true)
    finish()
    await settle()
    assert.equal(button('Show action: Test').props.disabled, false)
    button('Show action: Test').props.onPress()
    finish()
    await settle()
    button('Use repository order').props.onPress()
    await settle()
    assert.ok(calls.every(([, method]) => method.startsWith('projects.')))
    assert.ok(calls.every(([host]) => host === 'remote'))
    assert.deepEqual(settings.hiddenIds, [])
    hooks.dispose()
  })

  test(`${os} project action management fences stale hosts, failures, offline controls and dismissed reads`, async () => {
    const hooks = hookHarness()
    const requests = [],
      listeners = new Map()
    let props = { hostId: 'a', projectId: 'p', open: true, onClose() {} }
    let online = true
    const store = {
      isOnline: () => online,
      mayUse: () => true,
      subscribe: (host, listener) => {
        listeners.set(host, listener)
        return () => listeners.delete(host)
      },
      invoke: (host, method) => {
        const request = { host, method, ...deferred() }
        requests.push(request)
        return request.promise
      },
    }
    const { ProjectCommandSettings } = load('components/ProjectCommandSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => actionSettingsCopy },
    })
    const render = () => hooks.render(() => ProjectCommandSettings(props))
    const has = (text) => nodes(render()).some((node) => node.props?.children === text)
    const settings = (name) => ({
      actions: [{ id: 'same-id', name, command: 'echo safe', source: 'ramu.json' }],
      hiddenIds: [],
      customOrder: false,
    })
    render()
    requests[0].resolve(settings('Host A'))
    await settle()
    assert.ok(
      nodes(render()).some((node) => Array.isArray(node.props?.children) && node.props.children[0] === 'Host A'),
    )
    listeners.get('a')('workspace:changed')
    const late = requests[1]
    props = { ...props, hostId: 'b' }
    render()
    requests[2].reject(Error('Actions refused'))
    late.resolve(settings('Late A'))
    await settle()
    assert.ok(nodes(render()).some((node) => String(node.props?.children).includes('Actions refused')))
    online = false
    render()
    assert.equal(has('Connect to change actions'), true)
    assert.equal(listeners.size, 0)
    online = true
    render()
    requests.at(-1).resolve(settings('Host B'))
    await settle()
    const oldButton = nodes(render()).find(
      (node) => node.type === 'Button' && node.props.accessibilityLabel === 'Hide action: Host B',
    )
    online = false
    render()
    assert.ok(
      nodes(render())
        .filter((node) => node.type === 'Button')
        .every((node) => node.props.disabled),
    )
    props = { ...props, hostId: 'c' }
    render()
    const count = requests.length
    oldButton.props.onPress()
    assert.equal(requests.length, count)
    online = true
    render()
    const last = requests.at(-1)
    props = { ...props, open: false }
    render()
    last.resolve(settings('After dismissal'))
    await settle()
    assert.equal(listeners.size, 0)
    assert.equal(
      nodes(render()).some(
        (node) => Array.isArray(node.props?.children) && node.props.children[0] === 'After dismissal',
      ),
      false,
    )
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} project menu opens action management for its explicit host and project without starting work`, () => {
    const hooks = hookHarness()
    let closed = 0
    const store = { isOnline: () => true, chats: [] }
    const { ProjectActionsSheet } = load('components/ChatActions.tsx', os, {
      react: hooks.react,
      '../runtime/identities': { useHostIdentities: () => null, projectIdentity: () => null },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => actionSettingsCopy },
      './ProjectCommandSettings': { ProjectCommandSettings: 'ProjectCommandSettings' },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '../runtime/groupRuns': { runsBy },
    })
    const render = () =>
      hooks.render(() =>
        ProjectActionsSheet({
          project: { id: 'remote:p', computerId: 'remote', name: 'Project', repos: ['repo'] },
          open: true,
          onClose: () => {
            closed++
          },
        }),
      )
    nodes(render())
      .find((node) => node.type === 'SheetOption' && node.props.title === 'Manage actions')
      .props.onPress()
    const manager = find(render(), 'ProjectCommandSettings')
    assert.equal(manager.props.hostId, 'remote')
    assert.equal(manager.props.projectId, 'p')
    manager.props.onClose()
    assert.equal(closed, 1)
    hooks.dispose()
  })
}

const projectModelCopy = {
  projectModelChoose: 'Choose a model before starting',
  projectModelInvalid: 'Invalid model choice',
  projectModelChanged: 'Project model changed; review before sending',
  projectModelManual: 'Draft model',
  projectModelLoading: 'Loading project model',
  projectModelDefault: 'Repository model default',
}
const modelBase = {
  provider: 'codex',
  model: 'host-model',
  effort: 'high',
  access: 'edits',
  autoFallback: false,
  accountId: 'work',
  serviceTier: 'fast',
}
const modelRepository = {
  status: 'ready',
  source: 'ramu.json',
  requested: { provider: 'claude-code', model: 'repository-model' },
  selection: { provider: 'claude-code', model: 'repository-model', effort: 'low' },
}

for (const os of ['ios', 'android']) {
  test(`${os} explicit new-thread models survive default changes and stay isolated by host and composer scope`, async () => {
    const hooks = hookHarness(),
      listeners = new Set(),
      calls = []
    let props = { host: 'a', project: 'a:p', key: 'a:new:a:p', base: modelBase }
    let latest = modelRepository,
      online = true
    const store = {
      drafts: {},
      isOnline: () => online,
      mayUse: () => true,
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      subscribe: (_host, listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      invoke: async (...args) => {
        calls.push(args)
        return latest
      },
    }
    const { useAgentDraft } = load('runtime/useAgentDraft.ts', os, {
      react: hooks.react,
      './store': { useStore: () => store },
      '@ramu/shared/workspace/agentDefaults': agentDraftModel,
      '../i18n': { useT: () => projectModelCopy },
    })
    const render = () => hooks.render(() => useAgentDraft(props.host, props.project, props.key, props.base))
    assert.equal(render().blocked, true)
    await settle()
    assert.equal(render().settings.model, 'repository-model')
    assert.equal(render().settings.accountId, undefined)
    assert.equal(render().settings.access, 'edits')
    render().change({ ...render().settings, access: 'auto' })
    latest = { ...modelRepository, selection: { ...modelRepository.selection, model: 'new-repository-model' } }
    for (const listener of listeners) listener('workspace:changed')
    await settle()
    assert.equal(render().settings.model, 'new-repository-model')
    assert.equal(render().settings.access, 'auto')
    render().change({
      ...render().settings,
      provider: 'codex',
      model: 'chosen',
      effort: 'high',
      serviceTier: 'standard',
    })
    props = { ...props, base: { ...modelBase, model: 'changed-host-model' } }
    assert.equal(render().settings.model, 'chosen')
    props = { host: 'b', project: 'b:p', key: 'b:new:b:p', base: modelBase }
    assert.notEqual(render().settings.model, 'chosen')
    await settle()
    props = { host: 'a', project: 'a:p', key: 'a:new:a:p', base: modelBase }
    assert.equal(render().settings.model, 'chosen')
    props = { ...props, key: 'a:new:a:p:files:worktree' }
    assert.notEqual(render().settings.model, 'chosen')
    props = { ...props, key: 'a:new:a:p' }
    render().useProjectDefault()
    await settle()
    assert.equal(render().settings.model, 'new-repository-model')
    online = false
    const count = calls.length
    assert.equal((await render().verify()).model, 'new-repository-model')
    assert.equal(calls.length, count)
    hooks.dispose()
  })

  test(`${os} model preflight rejects changed or late host results and preserves newer choices after enqueue`, async () => {
    const hooks = hookHarness(),
      calls = []
    let props = { host: 'a', project: 'a:p', key: 'a:new:a:p' },
      latest = modelRepository,
      waiting
    const store = {
      drafts: {},
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      invoke: (...args) => {
        calls.push(args)
        return waiting ? waiting.promise : Promise.resolve(latest)
      },
    }
    const { useAgentDraft } = load('runtime/useAgentDraft.ts', os, {
      react: hooks.react,
      './store': { useStore: () => store },
      '@ramu/shared/workspace/agentDefaults': agentDraftModel,
      '../i18n': { useT: () => projectModelCopy },
    })
    const render = () => hooks.render(() => useAgentDraft(props.host, props.project, props.key, modelBase))
    render()
    await settle()
    latest = { ...modelRepository, selection: { ...modelRepository.selection, model: 'changed-before-send' } }
    await assert.rejects(render().verify(), /review before sending/)
    assert.equal(render().settings.model, 'changed-before-send')
    assert.equal((await render().verify()).model, 'changed-before-send')
    waiting = deferred()
    const old = render().verify()
    props = { host: 'b', project: 'b:p', key: 'b:new:b:p' }
    render()
    waiting.resolve(modelRepository)
    await assert.rejects(old, /review before sending/)
    await settle()
    assert.notEqual(render().settings.model, 'changed-before-send')
    waiting = undefined
    render().useHostDefault()
    const sent = render()
    sent.change({ ...modelBase, model: 'newer-manual' })
    render()
    sent.consume()
    assert.equal(JSON.parse(store.drafts['b:new:b:p:agent']).selection.model, 'newer-manual')
    render().consume()
    assert.equal(store.drafts['b:new:b:p:agent'], '')
    hooks.dispose()
  })

  test(`${os} unknown saved model formats require an explicit model`, async () => {
    const hooks = hookHarness()
    const store = {
      drafts: { 'a:new:a:p:agent': '{"version":99}' },
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      invoke: async () => {
        throw Error('Defaults refused')
      },
    }
    const { useAgentDraft } = load('runtime/useAgentDraft.ts', os, {
      react: hooks.react,
      './store': { useStore: () => store },
      '@ramu/shared/workspace/agentDefaults': agentDraftModel,
      '../i18n': { useT: () => projectModelCopy },
    })
    const render = () => hooks.render(() => useAgentDraft('a', 'a:p', 'a:new:a:p', modelBase))
    render()
    await settle()
    assert.equal(render().blocked, true)
    render().change({ ...render().settings, access: 'auto' })
    assert.equal(store.drafts['a:new:a:p:agent'], '{"version":99}')
    render().useHostDefault()
    assert.equal(render().blocked, false)
    assert.equal((await render().verify()).model, 'host-model')
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} New thread queues the reviewed repository model and preserves its draft when the preference changes before send`, async () => {
    const hooks = hookHarness(),
      submitted = [],
      destinations = [],
      calls = []
    let latest = modelRepository
    let focused = true
    const copy = { ...projectModelCopy, newChat: 'New thread' }
    const store = {
      chats: [],
      selected: 'a',
      computers: [{ id: 'a', name: 'Laptop', status: 'online' }],
      projects: [{ id: 'a:p', computerId: 'a', name: 'Project' }],
      drafts: { 'a:new:a:p': 'Keep the full draft' },
      defaults: { a: modelBase },
      appPreferences: { a: { defaultCheckoutMode: 'current' } },
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      invoke: async (host, method, ...args) => {
        calls.push([host, method, ...args])
        if (method === 'tasks.agentDefaults') return latest
        if (method === 'tasks.workspaceOptions')
          return {
            defaultCheckoutMode: 'current',
            branchNaming: 'fixed',
            branchPrefix: 'ramu/',
            branchInstructions: '',
            worktreeUnavailable: null,
          }
        throw Error(`Unexpected ${method}`)
      },
      createChat: async (input) => {
        submitted.push(input)
        return 'a:pending'
      },
    }
    const agentHook = load('runtime/useAgentDraft.ts', os, {
      react: hooks.react,
      './store': { useStore: () => store },
      '@ramu/shared/workspace/agentDefaults': agentDraftModel,
      '../i18n': { useT: () => copy },
    })
    const { default: NewChat } = load('app/new.tsx', os, {
      '@ramu/shared/providers/providers': { AGENT_PROVIDERS: ['claude-code', 'codex'] },
      react: hooks.react,
      'expo-router': {
        useLocalSearchParams: () => ({ project: 'a:p' }),
        useRouter: () => ({ replace: (to) => destinations.push(to) }),
        useIsFocused: () => focused,
      },
      '@ramu/shared/workspaceDefaults': workspaceDefaults,
      '@ramu/shared/workspace/explorer': explorerScopes,
      '../runtime/workspaces': workspaceChoices,
      '../runtime/useWorkspaces': { useWorkspaces: () => ({ rows: [] }) },
      '../runtime/useAgentDraft': agentHook,
      '../runtime/store': { useStore: () => store },
      '../runtime/types': { STANDALONE: 'no-project' },
      '../i18n': { useT: () => copy },
      '../components/Keyboard': {
        useKeyboardInset: () => 0,
        useKeyboardOpen: () => 0 > 0,
        KeyboardPadding: 'KeyboardPadding',
      },
    })
    const render = () => hooks.render(() => NewChat())
    render()
    await settle()
    const composer = find(render(), 'Composer')
    assert.equal(composer.props.model.provider, 'claude-code')
    assert.equal(composer.props.model.model, 'repository-model')
    assert.equal(composer.props.model.settings.access, 'edits')
    assert.equal(composer.props.model.settings.accountId, undefined)
    await composer.props.onSend('Keep the full draft', 'send', [], [])
    assert.equal(submitted[0].provider, 'claude-code')
    assert.equal(submitted[0].model, 'repository-model')
    assert.equal(submitted[0].settings.autoFallback, false)
    latest = { ...modelRepository, selection: { ...modelRepository.selection, model: 'new-model-before-send' } }
    await assert.rejects(
      find(render(), 'Composer').props.onSend('Keep the full draft', 'send', [], []),
      /review before sending/,
    )
    assert.equal(submitted.length, 1)
    assert.equal(store.drafts['a:new:a:p'], 'Keep the full draft')
    const current = find(render(), 'Composer')
    assert.equal(current.props.model.model, 'new-model-before-send')
    current.props.onModel({
      provider: 'codex',
      model: 'manual-model',
      effort: 'high',
      settings: { access: 'edits', autoFallback: false },
    })
    await find(render(), 'Composer').props.onSend('Keep the full draft', 'send', [], [])
    assert.equal(submitted[1].model, 'manual-model')
    assert.equal(store.drafts['a:new:a:p:agent'], '')
    render()
    assert.equal(destinations.length, 2)
    // Left while it starts: the thread takes this page's place only once the person is back on it.
    focused = false
    await find(render(), 'Composer').props.onSend('Keep the full draft', 'send', [], [])
    render()
    assert.equal(destinations.length, 2)
    focused = true
    render()
    assert.equal(destinations.length, 3)
    store.createChat = async (input) => {
      submitted.push(input)
      store.drafts['a:new:a:p'] = 'Newer unsent text'
      return 'a:newer-pending'
    }
    find(render(), 'Composer').props.onModel({ provider: 'codex', model: 'retain-for-newer-text', effort: 'high' })
    await find(render(), 'Composer').props.onSend('Keep the full draft', 'send', [], [])
    assert.equal(JSON.parse(store.drafts['a:new:a:p:agent']).selection.model, 'retain-for-newer-text')
    assert.equal(store.drafts['a:new:a:p'], 'Newer unsent text')
    assert.ok(calls.every(([host]) => host === 'a'))
    assert.ok(calls.every(([, method]) => ['tasks.workspaceOptions', 'tasks.agentDefaults'].includes(method)))
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} unhydrated hosts never present an invented host default and restored manual drafts retain their reviewed access policy`, async () => {
    const hooks = hookHarness()
    const store = {
      drafts: {},
      isOnline: () => false,
      mayUse: () => true,
      subscribe: () => () => {},
      setDraft: (key, value) => {
        store.drafts[key] = value
      },
      invoke: async () => {
        throw Error('Offline')
      },
    }
    const { useAgentDraft } = load('runtime/useAgentDraft.ts', os, {
      react: hooks.react,
      './store': { useStore: () => store },
      '@ramu/shared/workspace/agentDefaults': agentDraftModel,
      '../i18n': { useT: () => projectModelCopy },
    })
    const render = () =>
      hooks.render(() => useAgentDraft('a', 'a:p', 'a:new:a:p', { ...modelBase, access: 'full' }, false))
    assert.equal(render().blocked, true)
    render().useHostDefault()
    assert.equal(store.drafts['a:new:a:p:agent'], undefined)
    const previous = agentDraftModel.editAgentDraft({ version: 1 }, modelBase, {
      ...modelBase,
      model: 'reviewed-manual-model',
    })
    store.drafts['a:new:a:p:agent'] = JSON.stringify(previous)
    assert.equal(render().blocked, false)
    assert.equal((await render().verify()).access, 'edits')
    assert.equal(render().settings.autoFallback, false)
    assert.equal(render().settings.model, 'reviewed-manual-model')
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} a configuration refresh supersedes an older model preflight without overwriting the newer selection`, async () => {
    const hooks = hookHarness(),
      requests = []
    let listener
    const store = {
      drafts: {},
      isOnline: () => true,
      mayUse: () => true,
      setDraft() {},
      subscribe: (_host, read) => {
        listener = read
        return () => {}
      },
      invoke: () => {
        const request = deferred()
        requests.push(request)
        return request.promise
      },
    }
    const { useAgentDraft } = load('runtime/useAgentDraft.ts', os, {
      react: hooks.react,
      './store': { useStore: () => store },
      '@ramu/shared/workspace/agentDefaults': agentDraftModel,
      '../i18n': { useT: () => projectModelCopy },
    })
    const render = () => hooks.render(() => useAgentDraft('a', 'a:p', 'a:new:a:p', modelBase))
    render()
    requests[0].resolve(modelRepository)
    await settle()
    const pending = render().verify()
    listener('workspace:changed')
    requests[2].resolve({ ...modelRepository, selection: { ...modelRepository.selection, model: 'newest-model' } })
    await settle()
    requests[1].resolve(modelRepository)
    await assert.rejects(pending, /review before sending/)
    assert.equal(render().settings.model, 'newest-model')
    hooks.dispose()
  })
}

function chatView() {
  let states = []
  const componentStates = new Map()
  let cursor = 0
  const store = { language: 'en', drafts: {}, chats: [], setDraft() {} }
  const openMemory = new Map()
  const openContext = Object.assign(() => {}, {
    get: (key) => openMemory.get(key),
    has: (key) => openMemory.has(key),
    set: (key, value) => openMemory.set(key, value),
    subscribe: () => () => {},
  })
  const component = load('components/Transcript.tsx', 'ios', {
    react: {
      memo: (component) => component,
      ...require('react'),
      useState(initial) {
        const at = cursor++
        if (!(at in states)) states[at] = typeof initial === 'function' ? initial() : initial
        return [
          states[at],
          (next) => {
            states[at] = typeof next === 'function' ? next(states[at]) : next
          },
        ]
      },
      useRef(initial) {
        const at = cursor++
        if (!(at in states)) states[at] = { current: initial }
        return states[at]
      },
      useEffect() {},
      useLayoutEffect() {},
      useMemo: (make) => make(),
      useCallback: (callback) => callback,
      useSyncExternalStore: (_subscribe, read) => read(),
      // Stable context reference per view; open rows remember by key just like OpenRows in the real app.
      useContext: () => openContext,
    },
    '../runtime/store': { useStore: () => store },
    '../runtime/useMessageTime': { useMessageTime: () => '5m ago' },
    '@ramu/shared/chat/deviceClock': { deviceClock: () => ({ full: () => 'Sunday, 27 December 2026 at 18:45:00' }) },
    '@ramu/shared/chat/messageActions': { messageActionEntries, hasMoreMessageActions },
    '@ramu/shared/i18n': { translate: (_language, text) => text },
    '../i18n': { useT: () => ({}), fill: (text) => text },
    './ui': { ...components, tap() {}, T: 'T', Card: 'Card' },
    './Motion': { ActivityText: 'ActivityText', Collapse: 'Collapse', Disclosure: 'Disclosure', Arrive: 'Arrive' },
    './ChoiceOption': { Option: function Option() {} },
  })
  const invoke = (node) => {
    states = componentStates.get(node.type) ?? []
    componentStates.set(node.type, states)
    cursor = 0
    return node.type(node.props)
  }
  return {
    invoke,
    block(item, meta) {
      const root = component.TranscriptItemView({ item, chat: { id: 'chat' }, meta })
      const block = nodes(root).find((node) => node.type?.name === 'TranscriptBlock')
      return invoke(invoke(block))
    },
    /** The person's message as the row draws it, before its parts render. */
    message(item, meta) {
      const root = component.TranscriptItemView({ item, chat: { id: 'chat', computerId: 'host' }, meta })
      return invoke(nodes(root).find((node) => node.type?.name === 'TranscriptBlock'))
    },
  }
}

test('mobile message on its way is the sent message’s own row, so only its footer line changes when it is sent', () => {
  const view = chatView()
  const item = { kind: 'user', id: 'pending:1', text: 'Fix **this**', at: 1 }
  const status = { type: 'OutboxFooter', props: {} }
  const onItsWay = view.message(item, { waiting: true, userFooter: status })
  const sent = view.message({ ...item, seq: 4, at: 2 }, {})
  // The same parts in the same places: React keeps the bubble's views, its native Markdown included, across the swap.
  assert.equal(onItsWay.type, sent.type)
  const [bubble, chips, footer] = onItsWay.props.children
  const [sentBubble, sentChips, sentFooter] = sent.props.children
  assert.equal(bubble.type, sentBubble.type)
  assert.equal(bubble.props.text, sentBubble.props.text)
  assert.equal(bubble.props.waiting, true)
  assert.equal(sentBubble.props.waiting, undefined)
  assert.equal(chips, null)
  assert.equal(sentChips, null)
  // Only the line under it differs: where it is going, then the sent message's time, Copy and Edit.
  assert.equal(footer, status)
  assert.equal(sentFooter.type.name, 'UserFooter')
})

test('mobile footer under a message keeps one line in every state', () => {
  const view = chatView()
  const footer = view.invoke({
    type: view.message({ kind: 'user', id: 'u', text: 'Hi', at: 1, seq: 1 }, {}).props.children[2].type,
    props: { at: 1, text: 'Hi', seq: 1 },
  })
  // The footer is memoized; its function is what draws the row.
  const draw = footer.type.type ?? footer.type
  const row = view.invoke({ type: draw, props: footer.props })
  assert.equal(row.props.style.minHeight, 28)
  const status = view.invoke({ type: draw, props: { ...footer.props, status: 'Sending…' } })
  assert.equal(status.props.style.minHeight, 28)
  assert.equal(find(status, 'T').props.numberOfLines, 1)
})

test('mobile footer tells when a message was sent on the open side of its buttons, and a tap gives the full date', () => {
  const view = chatView()
  const user = view.invoke({
    type: view.message({ kind: 'user', id: 'u', text: 'Hi', at: 1, seq: 1 }, {}).props.children[2].type,
    props: { at: 1, text: 'Hi', seq: 1 },
  })
  const draw = user.type.type ?? user.type
  const parts = (props) => view.invoke({ type: draw, props }).props.children.props.children.filter(Boolean)
  // The person's own row is held to the right and a reply's to the left, so a longer time never moves Copy or More.
  assert.equal(parts(user.props)[0].type?.name, 'MessageTime')
  const reply = parts({ at: 1, text: 'Done', copyLabel: 'Copy reply' })
  // A reply's time stands in a box of its own, one step after the buttons.
  assert.equal(find(reply.at(-1), 'View').props.children.type?.name, 'MessageTime')
  assert.ok(!parts({ text: 'Done', copyLabel: 'Copy reply' }).some((part) => part.type === 'View'))
  const time = reply.at(-1).props.children
  let shown = view.invoke(time)
  assert.equal(shown.props.children.props.children, '5m ago')
  // A screen reader always reads the whole date, and the changing words are never announced.
  assert.equal(shown.props.accessibilityLabel, 'Sunday, 27 December 2026 at 18:45:00')
  assert.equal(shown.props.accessibilityLiveRegion, undefined)
  shown.props.onPress()
  shown = view.invoke(time)
  assert.equal(shown.props.children.props.children, 'Sunday, 27 December 2026 at 18:45:00')
})

test('mobile answered questions keep the bold answer outside the collapsed original options', () => {
  const view = chatView()
  let tree = view.block({
    kind: 'question',
    id: 'q',
    outcome: 'answered',
    answers: { q: 'Story' },
    questions: [
      {
        id: 'q',
        question: 'Where?',
        multiSelect: false,
        options: [
          { label: 'Story', description: 'Under the story' },
          { label: 'Epic', description: 'New epic' },
        ],
      },
    ],
  })
  tree = view.invoke(tree) // QuestionHistory
  const entry = nodes(tree).find((node) => node.type?.name === 'QuestionHistoryEntry')
  let history = view.invoke(entry)
  const collapse = find(history, 'Collapse')
  assert.equal(collapse.props.open, false)
  const answer = nodes(history).find((node) => node.props?.copyable === 'Story')
  assert.equal(answer.props.weight, '600')
  assert.ok(!nodes(collapse).includes(answer))
  const options = nodes(collapse).filter((node) => node.type?.name === 'Option')
  assert.deepEqual(
    options.map((node) => [node.props.label, node.props.selected]),
    [
      ['Story', true],
      ['Epic', false],
    ],
  )
  find(history, 'Pressable').props.onPress()
  history = view.invoke(entry)
  assert.equal(find(history, 'Collapse').props.open, true)
  assert.equal(find(history, 'Pressable').props.accessibilityState.expanded, true)
})

function questionView({ inline = false, drafts = {}, effects = false } = {}) {
  let states = []
  const componentStates = new Map()
  let cursor = 0
  const sent = []
  const store = {
    language: 'en',
    drafts,
    chats: [{ id: 'chat', computerId: 'host', sessionId: 's' }],
    setDraft: (key, text) => void (drafts[key] = text),
    answer: (chat, request, answers) => sent.push({ chat, request, answers }),
  }
  const react = require('react')
  const component = load('components/Transcript.tsx', 'ios', {
    react: {
      ...react,
      memo: (component) => component,
      useState(initial) {
        // The setter writes to the component that owns the state, even when a child calls it later.
        const own = states
        const at = cursor++
        if (!(at in own)) own[at] = typeof initial === 'function' ? initial() : initial
        return [
          own[at],
          (next) => {
            own[at] = typeof next === 'function' ? next(own[at]) : next
          },
        ]
      },
      useRef(initial) {
        const at = cursor++
        if (!(at in states)) states[at] = { current: initial }
        return states[at]
      },
      useEffect(run, deps) {
        const own = states
        const at = cursor++
        if (!effects || own[at]?.every((dep, index) => Object.is(dep, deps?.[index]))) return
        own[at] = deps
        run()
      },
      useCallback: (callback) => callback,
      useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
      // Only the request surface is set here; every other context reads as its default.
      useContext: (context) => (context === component.InlineRequests ? inline : (context._currentValue ?? (() => {}))),
    },
    '../runtime/store': { useStore: () => store, useStoreValue: (read) => read(store) },
    '../i18n': { useT: () => ({}), useSay: () => (text) => text, fill: (text) => text },
    './ui': { ...components, tap() {}, T: 'T', Card: 'Card', Button: 'Button', Sheet: 'Sheet', TextField: 'TextField' },
    './Motion': { Collapse: 'Collapse', Disclosure: 'Disclosure', Arrive: 'Arrive' },
    './ChoiceOption': { Option: 'Option', OptionGroup: 'OptionGroup' },
    './ActionPlaceButton': { ActionAnswers: 'ActionAnswers', OpenThreadViewer: react.createContext(null) },
  })
  const invoke = (node) => {
    states = componentStates.get(node.type) ?? []
    componentStates.set(node.type, states)
    cursor = 0
    return node.type(node.props)
  }
  return {
    sent,
    invoke,
    card(item) {
      const root = component.TranscriptItemView({ item, chat: { id: 'chat' } })
      const block = nodes(root).find((node) => node.type?.name === 'TranscriptBlock')
      return invoke(invoke(block))
    },
  }
}

const waitingQuestion = {
  kind: 'question',
  id: 'q',
  questions: [{ id: 'name', header: 'Name', question: 'What should it be called?', multiSelect: false, options: [] }],
}

test('a waiting question in the transcript is answered in a sheet that sends the answer and closes', () => {
  const view = questionView()
  const prompt = view.card(waitingQuestion)
  assert.equal(prompt.type.name, 'QuestionPrompt')
  let tree = view.invoke(prompt)
  const sheet = () => find(tree, 'Sheet')
  // The transcript keeps only the question and a way to answer; the field lives in the sheet.
  assert.equal(sheet().props.open, false)
  assert.equal(
    nodes(tree).filter((node) => node.type?.name === 'QuestionForm' && !nodes(sheet()).includes(node)).length,
    0,
  )
  find(tree, 'RowAction').props.onPress()
  tree = view.invoke(prompt)
  assert.equal(sheet().props.open, true)
  const formOf = () => view.invoke(nodes(sheet()).find((node) => node.type?.name === 'QuestionForm'))
  const actionsOf = () => view.invoke(nodes(sheet()).find((node) => node.type?.name === 'QuestionActions'))
  const submit = () => nodes(actionsOf()).find((node) => node.props?.title === 'Submit')
  assert.equal(submit().props.disabled, true)
  // A question with no options takes a typed answer.
  const field = find(formOf(), 'TextField')
  assert.equal(field.props.placeholder, 'Your answer…')
  field.props.onChangeText('orbit')
  tree = view.invoke(prompt)
  assert.equal(submit().props.disabled, false)
  submit().props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(view.sent)), [{ chat: 'chat', request: 'q', answers: { name: 'orbit' } }])
  tree = view.invoke(prompt)
  assert.equal(sheet().props.open, false)
})

test('an open answer sheet stays when its row is drawn anew, and closes with the question or the thread', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let hooks = hookHarness()
  const real = require('react')
  const react = { ...real }
  for (const name of Object.keys(hooks.react)) react[name] = (...all) => hooks.react[name](...all)
  react.memo = (component) => component
  react.useContext = (context) => (context === component.InlineRequests ? false : (context._currentValue ?? (() => {})))
  const store = { language: 'en', drafts: {}, chats: [{ id: 'chat', computerId: 'host', sessionId: 's' }] }
  store.setDraft = (key, text) => void (store.drafts[key] = text)
  let leave
  const component = load('components/Transcript.tsx', 'ios', {
    react,
    'expo-router': {
      useRouter: () => ({}),
      useFocusEffect: (run) => hooks.react.useEffect(() => (leave = run()), [run]),
    },
    '../runtime/store': { useStore: () => store, useStoreValue: (read) => read(store) },
    '../i18n': { useT: () => ({}), useSay: () => (text) => text, fill: (text) => text },
    './ui': { ...components, tap() {}, T: 'T', Card: 'Card', Button: 'Button', Sheet: 'Sheet', TextField: 'TextField' },
    './ChoiceOption': { Option: 'Option', OptionGroup: 'OptionGroup' },
    './ActionPlaceButton': { ActionAnswers: 'ActionAnswers', OpenThreadViewer: real.createContext(null) },
  })
  const block = nodes(component.TranscriptItemView({ item: waitingQuestion, chat: { id: 'chat' } })).find(
    (node) => node.type?.name === 'TranscriptBlock',
  )
  const card = hooks.render(() => block.type(block.props))
  const prompt = hookHarness()
  hooks = prompt
  const element = card.type.name === 'QuestionPrompt' ? card : card.type(card.props)
  const draw = () => hooks.render(() => element.type(element.props))
  const open = () => {
    draw()
    return find(draw(), 'Sheet').props.open
  }
  const row = () => component.useAnsweringRow('chat')
  assert.equal(element.type.name, 'QuestionPrompt')
  assert.equal(open(), false)
  find(draw(), 'RowAction').props.onPress()
  assert.equal(open(), true)
  // The list keeps this row drawn while its sheet is open.
  assert.equal(row(), 'q')
  // The list is drawn again: the row goes and comes back, and the sheet is still open.
  hooks.dispose()
  hooks = hookHarness()
  assert.equal(open(), true)
  t.mock.timers.tick(5000)
  assert.equal(open(), true)
  // Leaving the thread closes it.
  leave()
  assert.equal(open(), false)
  assert.equal(row(), undefined)
  // A question that is gone lets the next one have the sheet.
  hooks = hookHarness()
  draw()
  find(draw(), 'RowAction').props.onPress()
  assert.equal(open(), true)
  hooks.dispose()
  t.mock.timers.tick(5000)
  assert.equal(row(), undefined)
})

test('questions the agent marked as separate each send their own answer from the sheet', () => {
  const view = questionView()
  const prompt = view.card({
    kind: 'question',
    id: 'q',
    grouping: 'independent',
    questions: [
      {
        id: 'db',
        question: 'Which database?',
        multiSelect: false,
        options: [{ label: 'SQLite' }, { label: 'Postgres' }],
      },
      { id: 'name', question: 'What name?', multiSelect: false, options: [] },
    ],
  })
  let tree = view.invoke(prompt)
  find(tree, 'RowAction').props.onPress()
  tree = view.invoke(prompt)
  const form = () => view.invoke(nodes(find(tree, 'Sheet')).find((node) => node.type?.name === 'QuestionForm'))
  const sendButtons = () => nodes(form()).filter((node) => node.props?.title === 'Send answer')
  assert.equal(sendButtons().length, 0)
  // The options are listed by their own component, under group headings and "More options".
  const options = view.invoke(nodes(form()).find((node) => node.type?.name === 'QuestionOptions'))
  find(options, 'Option').props.onPress()
  tree = view.invoke(prompt)
  assert.equal(sendButtons().length, 1)
  sendButtons()[0].props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(view.sent)), [{ chat: 'chat', request: 'q', answers: { db: 'SQLite' } }])
})

test('a question’s choices are one list per heading, and its header shows only beside other questions', () => {
  const view = questionView({ inline: true })
  const layout = {
    id: 'layout',
    header: 'Layout',
    question: 'Which layout?',
    multiSelect: false,
    options: [{ label: 'Compact' }, { label: 'Wide' }, { label: 'Custom', group: 'Advanced' }],
  }
  const formOf = (questions) =>
    view.invoke(
      nodes(view.invoke(view.card({ kind: 'question', id: 'q', questions }))).find(
        (node) => node.type?.name === 'QuestionForm',
      ),
    )
  const words = (tree) => nodes(tree).flatMap((node) => (node.type === 'T' ? [node.props.children] : []))
  const alone = formOf([layout])
  assert.ok(!words(alone).includes('Layout'))
  const options = view.invoke(nodes(alone).find((node) => node.type?.name === 'QuestionOptions'))
  const lists = nodes(options).filter((node) => node.type === 'OptionGroup')
  assert.deepEqual(
    lists.map((list) =>
      nodes(list)
        .filter((node) => node.type === 'Option')
        .map((node) => node.props.label),
    ),
    [['Compact', 'Wide'], ['Custom']],
  )
  assert.ok(words(formOf([layout, { ...layout, id: 'size', header: 'Size' }])).includes('Layout'))
})

test('something to go and do is whole on its card, with its answers in one row and nothing to fill in', () => {
  const place = { kind: 'browser', label: 'Open sign-in' }
  const options = [{ label: 'Done' }, { label: "I can't" }]
  const ask = {
    id: '0',
    question: 'Sign in to the bank',
    header: 'Needs you',
    multiSelect: false,
    options,
    open: place,
  }
  for (const inline of [false, true]) {
    const view = questionView({ inline })
    const card = view.card({ kind: 'question', id: 'act', questions: [ask] })
    const tree = view.invoke(card)
    for (const other of ['Sheet', 'TextField', 'RowAction']) assert.equal(find(tree, other), undefined)
    const row = nodes(tree).find((node) => node.type === 'ActionAnswers')
    assert.deepEqual(JSON.parse(JSON.stringify(row.props.request)), {
      sessionId: 's',
      requestId: 'act',
      place,
      key: '0',
      answers: ['Done', "I can't"],
    })
    assert.equal(row.props.computerId, 'host')
  }
})

test('two or three short answers stand side by side; ones to read about stay a list', () => {
  const view = questionView({ inline: true })
  const beside = (options) => {
    const card = view.card({
      kind: 'question',
      id: 'q',
      questions: [{ id: 'ok', question: 'Approved?', header: '', multiSelect: false, options }],
    })
    const form = view.invoke(nodes(view.invoke(card)).find((node) => node.type?.name === 'QuestionForm'))
    const list = view.invoke(nodes(form).find((node) => node.type?.name === 'QuestionOptions'))
    return find(list, 'OptionGroup').props.row
  }
  assert.equal(beside([{ label: 'Approved' }, { label: "I can't now" }]), true)
  assert.equal(beside([{ label: 'Approved', description: 'Publishes it.' }, { label: "I can't now" }]), false)
})

test("what is picked and typed on a thread's card is in the thread's own form", () => {
  const drafts = {}
  const item = {
    ...waitingQuestion,
    questions: [
      { id: 'name', question: 'What should it be called?', multiSelect: false, options: [] },
      { id: 'where', question: 'Where?', multiSelect: false, options: [{ label: 'Here' }, { label: 'There' }] },
    ],
  }
  const stateOf = (view, tree) => nodes(tree).find((node) => node.type?.name === 'QuestionForm').props.state
  const card = questionView({ inline: true, drafts, effects: true })
  const inline = card.card(item)
  let form = stateOf(card, card.invoke(inline))
  form.type(item.questions[0], 'Heron')
  form.pick(item.questions[1], 'There')
  card.invoke(inline)

  const thread = questionView({ drafts, effects: true })
  form = stateOf(thread, thread.invoke(thread.card(item)))
  assert.equal(form.other.name, 'Heron')
  assert.deepEqual([...form.picked.where], ['There'])
})

test('a choice is pressed across its whole row, tall enough for a finger, with its description under the radio', () => {
  const { Option, OptionGroup } = load('components/ChoiceOption.tsx', 'ios', {
    './ui': { T: 'T', Divider: 'Divider', tap() {} },
  })
  let picks = 0
  const row = Option({
    label: 'Compact',
    description: 'One column',
    selected: true,
    multi: false,
    onPress: () => picks++,
  })
  assert.equal(row.type, 'Pressable')
  assert.deepEqual({ ...row.props.accessibilityState }, { checked: true, disabled: false })
  row.props.onPress()
  assert.equal(picks, 1)
  assert.ok(row.props.style({ pressed: false }).minHeight >= 44)
  // Beside neither the radio nor the label, so it takes the row's whole width.
  assert.ok(row.props.children.some((child) => child?.props?.children === 'One column'))
  const list = OptionGroup({ children: [row, row, row] })
  assert.equal(nodes(list).filter((node) => node.type === 'Divider').length, 2)
})

test('the activity sheet and Needs you answer a waiting question in place, without opening another sheet', () => {
  const view = questionView({ inline: true })
  const inline = view.card(waitingQuestion)
  assert.equal(inline.type.name, 'QuestionInline')
  const tree = view.invoke(inline)
  assert.equal(find(tree, 'Sheet'), undefined)
  assert.ok(nodes(tree).some((node) => node.type?.name === 'QuestionForm'))
})

test('a tool group and a single tool open with the same animation, and a group keeps every tool', () => {
  const view = chatView()
  const tools = [
    {
      kind: 'tool',
      id: 'first',
      tool: 'read',
      source: { name: 'Read', kind: 'read', summary: 'a.ts' },
      verb: 'Read',
      subject: 'a.ts',
      status: 'completed',
    },
    {
      kind: 'tool',
      id: 'second',
      tool: 'execute',
      source: { name: 'Bash', kind: 'execute', summary: 'tests' },
      verb: 'Bash',
      subject: 'tests',
      status: 'in_progress',
    },
  ]
  const item = { kind: 'tools', id: 'first', tools, entries: tools }
  let tree = view.block(item)
  assert.equal(find(tree, 'Collapse').props.open, false)
  find(tree, 'Pressable').props.onPress()
  tree = view.block(item)
  assert.equal(find(tree, 'Collapse').props.open, true)
  assert.equal(nodes(tree).filter((node) => node.type?.name === 'ToolRow').length, 2)
  assert.equal(find(tree, 'Pressable').props.accessibilityState.expanded, true)

  const single = { ...tools[0], id: 'single', detail: 'contents' }
  assert.equal(find(view.block(single), 'Collapse').props.open, false)
  find(view.block(single), 'Pressable').props.onPress()
  assert.equal(find(view.block(single), 'Collapse').props.open, true)
  // Reusing the same row instance for another tool (e.g. list recycling) switches to that tool's own state.
  const other = { ...tools[0], id: 'other', detail: 'other contents' }
  assert.equal(find(view.block(other), 'Collapse').props.open, false)
  assert.equal(find(view.block(single), 'Collapse').props.open, true)
})

test('a failed tool row keeps its tool icon with a faint tint, and no red edge or output line', () => {
  const view = chatView()
  const failed = {
    kind: 'tool',
    id: 'failed-run',
    tool: 'execute',
    source: { name: 'Bash', kind: 'execute', summary: 'pnpm test' },
    verb: 'Bash',
    subject: 'pnpm test',
    status: 'failed',
    detail: 'Error: 2 tests failed',
  }
  const tree = view.block(failed)
  // The row's mark stays its tool's; only a faint tint and the screen reader's label say it failed.
  const mark = nodes(tree).find((node) => node.type?.name === 'WorkRowIcon')
  assert.equal(mark?.props.icon, 'execute')
  assert.equal(mark.props.failedLabel, 'Failed')
  assert.equal(tree.props.style, undefined)
  assert.equal(
    nodes(tree).some((node) => node.props?.children === 'Error: 2 tests failed'),
    false,
  )
  assert.equal(find(tree, 'Disclosure').props.flip, undefined)
  assert.equal(find(tree, 'CircleX'), undefined)
})

test('a running call keeps its tool icon and a thought is one line that opens in place', () => {
  const view = chatView()
  const running = {
    kind: 'tool',
    id: 'run',
    tool: 'execute',
    source: { name: 'Bash', kind: 'execute', summary: 'pnpm test' },
    verb: 'Bash',
    subject: 'pnpm test',
    status: 'in_progress',
  }
  const row = view.block(running)
  assert.equal(nodes(row).find((node) => node.type?.name === 'WorkRowIcon')?.props.icon, 'execute')
  assert.equal(
    nodes(row).some((node) => node.type === 'StatusGlyph' || node.type?.name === 'StatusGlyph'),
    false,
  )
  assert.equal(find(row, 'ActivityText').props.active, true)

  const thought = { kind: 'thinking', id: 'think', text: 'Read the loader first. Then the env.\n\nMore.' }
  let line = view.block(thought)
  assert.equal(find(line, 'ActivityText').props.children, 'Thought · Read the loader first.')
  assert.equal(find(line, 'Collapse').props.open, false)
  find(line, 'Pressable').props.onPress()
  line = view.block(thought)
  assert.equal(find(line, 'ActivityText').props.children, 'Thought')
  assert.equal(find(line, 'Collapse').props.open, true)
})

test('mobile resolved approval rows expand on tap, copy the full target, and render inside a folded tool row', () => {
  const copied = []
  const forgotten = []
  const openMemory = new Map()
  const openContext = Object.assign(() => {}, {
    get: (key) => openMemory.get(key),
    has: (key) => openMemory.has(key),
    set: (key, value) => openMemory.set(key, value),
    subscribe: () => () => {},
  })
  const hooks = hookHarness()
  const react = require('react')
  const component = load('components/Transcript.tsx', 'ios', {
    react: {
      ...react,
      memo: (fn) => fn,
      useState: hooks.react.useState,
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useRef: (initial) => ({ current: initial }),
      useEffect() {},
      useLayoutEffect() {},
      useSyncExternalStore: (_subscribe, read) => read(),
      useContext: (ctx) => {
        if (ctx === undefined) return undefined
        return openContext
      },
    },
    '../runtime/feedback': {
      copyText: (text) => {
        copied.push(text)
        return Promise.resolve()
      },
      openLink() {},
    },
    '../runtime/store': {
      useStore: () => ({
        chats: [{ id: 'chat-1', computerId: 'host', sessionId: 's' }],
        computers: [{ id: 'host', access: 'owner' }],
        decide() {},
        forgetApproval: (...args) => forgotten.push(args),
        invoke: async () => null,
        refresh() {},
      }),
      useAppLanguage: () => 'en',
      useStoreValue: () => true,
      useLatestStore: () => () => ({}),
    },
    './ui': new Proxy({ tap() {}, SHEET_SETTLE_MS: 400 }, { get: (ui, key) => (key in ui ? ui[key] : String(key)) }),
    './Motion': {
      ActivityText: 'ActivityText',
      Arrive: 'Arrive',
      Collapse: 'Collapse',
      Disclosure: 'Disclosure',
      Shimmer: 'Shimmer',
    },
  })
  const renderBlock = (item) => {
    const slot = component.TranscriptItemView({
      item,
      chat: { id: 'chat-1', computerId: 'host', taskId: 't1', sessionId: 's', status: 'idle', items: [] },
    })
    const blockEl = nodes(slot).find((node) => typeof node.type === 'function' && node.type.name === 'TranscriptBlock')
    const inner = hooks.render(() => blockEl.type(blockEl.props))
    if (typeof inner?.type === 'function') return hooks.render(() => inner.type(inner.props))
    return inner
  }

  // 1. Standalone resolved approval (including older cached item shape and full detail).
  const fullPath = '/Volumes/Drive/Projects/akalstack/ramu/apps/mobile/src/components/Transcript.tsx'
  const standaloneItem = {
    kind: 'permission',
    id: 'perm-1',
    toolName: 'Read',
    title: 'Allow Read?',
    command: `Path is outside workspace\n${fullPath}`,
    view: {
      icon: 'file',
      question: { text: 'Allow Read?' },
      subject: null,
      facts: [],
      summary: null,
      details: null,
      reason: null,
      label: fullPath,
    },
    decision: 'deny',
    outcome: 'denied',
    fullAccess: { reason: 'Sensitive path' },
  }
  const slotTree = renderBlock(standaloneItem)
  const cardEl = nodes(slotTree).find((node) => node.type?.name === 'PermissionCard') ?? slotTree
  const cardTree = typeof cardEl.type === 'function' ? hooks.render(() => cardEl.type(cardEl.props)) : cardEl
  const row = find(cardTree, 'TranscriptRow')
  assert.match(row.props.label, /^Denied · /)
  assert.deepEqual({ ...row.props.state }, { text: 'Denied', tone: 'muted' })
  assert.equal(row.props.memoryKey, 'approval:perm-1')
  const detailEl = nodes(cardTree).find((node) => node.type?.name === 'ResolvedApprovalDetailView')
  const detailTree = hooks.render(() => detailEl.type(detailEl.props))
  const detailTexts = nodes(detailTree)
    .filter((node) => node.type === 'T')
    .map((node) => [].concat(node.props.children).flat().filter(Boolean).join(''))
    .join(' | ')
  assert.match(detailTexts, /Denied/)
  assert.match(detailTexts, /Read/)
  assert.match(detailTexts, /Transcript\.tsx/)
  assert.match(detailTexts, /Path is outside workspace/)
  assert.match(detailTexts, /Full access still asks: Sensitive path\./)
  const copyBtn = nodes(detailTree).find(
    (node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Copy path',
  )
  assert.ok(copyBtn)
  copyBtn.props.onPress()
  assert.deepEqual(copied, [fullPath])

  // 2. Folded tool row shows Allowed mark and embeds approval detail + Forget inside its expanded Collapse.
  const foldedTool = {
    kind: 'tool',
    id: 'tu-1',
    tool: 'execute',
    source: { name: 'Bash', kind: 'execute', summary: 'pnpm test' },
    verb: 'Ran',
    subject: 'pnpm test',
    status: 'completed',
    approval: {
      id: 'perm-2',
      toolName: 'Bash',
      title: 'Allow Bash?',
      detail: 'Runs workspace tests\npnpm test',
      approvalCommand: 'pnpm test',
      outcome: 'allowed-project',
      pattern: 'Bash(pnpm test:*)',
      saved: 'project',
    },
  }
  let toolTree = renderBlock(foldedTool)
  assert.equal(find(toolTree, 'Collapse').props.open, false)
  const rowTexts = nodes(toolTree)
    .filter((node) => node.type === 'T')
    .map((node) => [].concat(node.props.children).flat().filter(Boolean).join(''))
    .join(' | ')
  assert.match(rowTexts, /Allowed/)
  find(toolTree, 'Pressable').props.onPress()
  toolTree = renderBlock(foldedTool)
  assert.equal(find(toolTree, 'Collapse').props.open, true)
  const sectionEl = nodes(toolTree).find((node) => node.type?.name === 'ToolApprovalSection')
  assert.ok(sectionEl)
  const embeddedDetailEl = hooks.render(() => sectionEl.type(sectionEl.props))
  const embeddedTree = hooks.render(() => embeddedDetailEl.type(embeddedDetailEl.props))
  const embeddedTexts = nodes(embeddedTree)
    .filter((node) => node.type === 'T')
    .map((node) => [].concat(node.props.children).flat().filter(Boolean).join(''))
    .join(' | ')
  assert.match(embeddedTexts, /Allowed for this repository/)
  assert.match(embeddedTexts, /Bash\(pnpm test:\*\)/)
  assert.match(embeddedTexts, /Runs workspace tests/)
  const forgetBtn = nodes(embeddedTree).find((node) => node.props?.title === 'Forget')
  assert.ok(forgetBtn)
  forgetBtn.props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(forgotten)), [['chat-1', 'perm-2', 'project']])
})

test('mobile settled forms, secrets and questions are one row that opens to their detail, never a secret value', () => {
  const openMemory = new Map()
  const openContext = Object.assign(() => {}, {
    get: (key) => openMemory.get(key),
    has: (key) => openMemory.has(key),
    set: (key, value) => openMemory.set(key, value),
    subscribe: () => () => {},
  })
  const hooks = hookHarness()
  const react = require('react')
  const component = load('components/Transcript.tsx', 'ios', {
    react: {
      ...react,
      memo: (fn) => fn,
      useState: hooks.react.useState,
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useRef: (initial) => ({ current: initial }),
      useEffect() {},
      useSyncExternalStore: (_subscribe, read) => read(),
      useContext: (ctx) => (ctx === undefined ? undefined : openContext),
    },
    '../runtime/store': {
      useStore: () => ({ chats: [{ id: 'chat-1', computerId: 'host', sessionId: 's' }], computers: [] }),
      useAppLanguage: () => 'en',
      useStoreValue: () => true,
      useLatestStore: () => () => ({}),
    },
    './ui': new Proxy({ tap() {}, SHEET_SETTLE_MS: 400 }, { get: (ui, key) => (key in ui ? ui[key] : String(key)) }),
    './Motion': { ActivityText: 'ActivityText', Arrive: 'Arrive', Collapse: 'Collapse', Disclosure: 'Disclosure' },
  })
  const rowOf = (item) => {
    const slot = component.TranscriptItemView({
      item,
      chat: { id: 'chat-1', computerId: 'host', taskId: 't1', sessionId: 's', status: 'idle', items: [] },
    })
    let tree = nodes(slot).find((node) => typeof node.type === 'function' && node.type.name === 'TranscriptBlock')
    while (tree && typeof tree.type === 'function') {
      const at = tree
      tree = hooks.render(() => at.type(at.props))
    }
    return find(tree, 'TranscriptRow')
  }
  const textOf = (tree) =>
    nodes(tree)
      .flatMap((node) => [node.props?.label, ...(node.type === 'T' ? [node.props.children].flat(Infinity) : [])])
      .filter((part) => typeof part === 'string')
      .join(' | ')

  const form = rowOf({
    kind: 'elicitation',
    id: 'e1',
    outcome: 'answered',
    answers: { team: 'eng' },
    request: {
      requestId: 'e1',
      serverName: 'Linear',
      message: 'Pick the team',
      mode: 'form',
      fields: [
        {
          id: 'team',
          label: 'Team',
          type: 'string',
          required: true,
          options: [{ value: 'eng', label: 'Engineering' }],
        },
      ],
    },
  })
  assert.equal(form.props.label, 'Submitted · Linear: Pick the team')
  assert.match(textOf(form.props.children), /Sent \| Team: Engineering/)
  assert.equal(form.props.memoryKey, 'elicitation:e1')

  const secret = rowOf({
    kind: 'secret',
    id: 'k1',
    outcome: 'declined',
    request: {
      kind: 'secret-request',
      requestId: 'k1',
      label: 'Vercel token',
      reason: 'Deploys the preview',
      envName: 'VERCEL_TOKEN',
      url: 'https://vercel.com/account/tokens',
    },
  })
  assert.equal(secret.props.label, 'Declined · Vercel token')
  const secretText = textOf(secret.props.children)
  assert.match(secretText, /Deploys the preview/)
  assert.match(secretText, /VERCEL_TOKEN/)
  assert.match(secretText, /vercel\.com\/account\/tokens/)
  assert.ok(!nodes(secret.props.children).some((node) => node.type === 'TextInput'))

  const question = rowOf({
    kind: 'question',
    id: 'q1',
    outcome: 'answered',
    questions: [{ id: 'target', question: 'Which target?', options: [], multiSelect: false }],
    answers: { target: 'Staging' },
  })
  assert.equal(question.props.label, 'Asked a question · Answered · Which target?')
  assert.ok(nodes(question.props.children).some((node) => node.type?.name === 'QuestionHistoryEntry'))
})

for (const os of ['ios', 'android']) {
  const deletion = (rows, invokeOverride, routines = { routines: [], reminders: 0 }) => {
    const alerts = [],
      calls = []
    const { confirmChatDeletion } = load('components/ChatActions.tsx', os, {
      '../runtime/identities': { useHostIdentities: () => null, projectIdentity: () => null },
      'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
      '@ramu/shared/i18n': { translate: (_language, text) => text },
      '@ramu/shared/chat/taskRemoval': taskRemoval,
    })
    const chat = {
      id: 'remote:task',
      taskId: 'task',
      title: 'Selected thread',
      computerId: 'remote',
      mode: 'worktree',
      workspaceId: 'workspace',
    }
    const store = {
      language: 'en',
      computers: [{ id: 'remote', name: 'Selected host' }],
      chats: [],
      invoke: async (...args) => {
        if (args[1] === 'routines.ofThreads') return routines
        calls.push(args)
        return invokeOverride ? invokeOverride(...args) : args[1] === 'term.background.list' ? rows : undefined
      },
      changeChat: (_id, _patch, call) => call(),
    }
    return { alerts, calls, chat, store, confirmChatDeletion }
  }
  test(`${os} deletion shows commands on their host and sends one reviewed request only after approval`, async () => {
    const f = deletion([{ id: 'command', taskId: 'task', command: 'pnpm dev', state: 'running' }])
    let done = 0
    await f.confirmChatDeletion(f.store, f.chat, () => done++)
    assert.equal(f.calls.length, 1)
    assert.ok(f.alerts[0][1].includes('Selected host'))
    assert.ok(f.alerts[0][1].includes('pnpm dev'))
    assert.ok(f.alerts[0][1].includes('\n\n'))
    const approve = f.alerts[0][2].find((button) => button.text === 'Stop commands and delete thread')
    approve.onPress()
    approve.onPress()
    await settle()
    assert.equal(f.calls.filter(([, method]) => method === 'tasks.delete').length, 1)
    assert.deepEqual(f.calls[1], [
      'remote',
      'tasks.delete',
      'task',
      false,
      { backgroundIds: ['command'], forgetUnknown: false },
    ])
    assert.equal(done, 1)
  })
  test(`${os} deletion names the routines that stop`, async () => {
    const f = deletion([], undefined, {
      routines: [{ id: 'r', name: 'Brief', taskId: 'task', nextRunAt: null }],
      reminders: 0,
    })
    await f.confirmChatDeletion(f.store, f.chat)
    assert.ok(f.alerts[0][1].includes('Edit a paused routine to choose another place.'))
  })
  test(`${os} deleting a chat asks in chat words, never thread`, async () => {
    const f = deletion([{ id: 'command', taskId: 'task', command: 'pnpm dev', state: 'running' }])
    const chat = {
      ...f.chat,
      title: 'Plans',
      mode: 'current',
      workspaceId: null,
      projectId: 'no-project',
      channel: { id: 'ramu-chat', name: 'Chat', inApp: true },
    }
    await f.confirmChatDeletion(f.store, chat)
    const [title, message, buttons] = f.alerts[0]
    assert.equal(title, 'Delete project?')
    assert.ok(buttons.some((button) => button.text === 'Stop commands and delete project'))
    assert.doesNotMatch([title, message, ...buttons.map((button) => button.text)].join('\n'), /thread|worktree/i)
  })
  test(`${os} deleting a project asks what becomes of its folder and sends the answer`, async () => {
    const folder = { state: 'files', path: '/r/Plans', name: 'Plans', files: 3, bytes: 2048, trashDays: 30 }
    const answer = (impact) => async (_host, method) => {
      if (method === 'term.background.list') return []
      if (method !== 'tasks.folderImpact') return null
      if (impact instanceof Error) throw impact
      return impact
    }
    const ask = async (impact) => {
      const f = deletion([], answer(impact))
      const chat = { ...f.chat, mode: 'current', workspaceId: null, projectId: 'no-project' }
      await f.confirmChatDeletion(f.store, chat)
      return { ...f, message: f.alerts[0][1], buttons: f.alerts[0][2] }
    }
    const none = { backgroundIds: [], forgetUnknown: false }
    for (const [label, choice] of [
      ['Delete, keep folder', 'keep'],
      ['Delete and trash folder', 'trash'],
    ]) {
      const f = await ask(folder)
      assert.equal(f.buttons.length, 3)
      f.buttons.find((button) => button.text === label).onPress()
      await settle()
      assert.deepEqual(f.calls.at(-1), ['remote', 'tasks.delete', 'task', false, none, choice])
    }
    assert.equal((await ask({ ...folder, state: 'none' })).buttons.length, 2)
    const kept = await ask({ ...folder, state: 'kept', kept: 'away' })
    assert.equal(kept.buttons.length, 2)
    assert.match(kept.message, /Its folder/)
    // A host from before the question deletes as it did.
    const older = await ask(new Error('Unknown method tasks.folderImpact'))
    older.buttons.find((button) => button.text === 'Delete').onPress()
    await settle()
    assert.deepEqual(older.calls.at(-1), ['remote', 'tasks.delete', 'task', false])
  })
  test(`${os} unknown ownership requires acknowledgement and never offers worktree removal`, async () => {
    const f = deletion([{ id: 'unknown', taskId: 'task', command: 'old server', state: 'unknown' }])
    await f.confirmChatDeletion(f.store, f.chat)
    assert.ok(f.alerts[0][1].includes('Commands with unknown status cannot be stopped'))
    assert.equal(
      f.alerts[0][2].some((button) => button.text === 'Delete and remove worktree'),
      false,
    )
    f.alerts[0][2].find((button) => button.text === 'Delete thread and forget records').onPress()
    await settle()
    assert.deepEqual(f.calls[1], [
      'remote',
      'tasks.delete',
      'task',
      false,
      { backgroundIds: ['unknown'], forgetUnknown: true },
    ])
  })
  test(`${os} late review and unavailable hosts never authorize deletion`, async () => {
    const response = deferred()
    const f = deletion([], () => response.promise)
    let current = true
    const pending = f.confirmChatDeletion(f.store, f.chat, undefined, () => current)
    current = false
    response.resolve([])
    await pending
    assert.equal(f.alerts.length, 0)
    assert.equal(f.calls.length, 1)
    const offline = deletion([], async () => {
      throw new Error('offline')
    })
    await offline.confirmChatDeletion(offline.store, offline.chat)
    assert.equal(offline.alerts[0][0], 'Could not update thread')
    assert.equal(offline.calls.length, 1)
  })
  test(`${os} keeps shared worktrees and retains the ordinary two-argument deletion when no command needs review`, async () => {
    const f = deletion([])
    f.store.chats = [{ taskId: 'other', computerId: 'remote', workspaceId: 'workspace' }]
    await f.confirmChatDeletion(f.store, f.chat)
    assert.equal(
      f.alerts[0][2].some((button) => button.text === 'Delete and remove worktree'),
      false,
    )
    f.alerts[0][2].find((button) => button.text === 'Delete').onPress()
    await settle()
    assert.deepEqual(f.calls[1], ['remote', 'tasks.delete', 'task', false])
  })
}

const devServer = {
  taskId: 'task',
  port: 3000,
  pid: 41,
  host: '127.0.0.1',
  process: 'node',
  web: true,
  name: 'Acme dashboard',
  owner: { kind: 'command', id: 'command' },
  orphaned: false,
}

for (const os of ['ios', 'android']) {
  function managedFixture(options = {}) {
    const hooks = hookHarness(),
      listeners = new Map(),
      calls = [],
      watching = [],
      alerts = [],
      pages = []
    let open = options.open ?? true,
      host = 'a',
      online = true,
      snapshot = options.snapshot
    let record = {
      id: 'command',
      taskId: 'task',
      repoId: null,
      cwd: '/checkout',
      command: 'pnpm dev',
      state: 'running',
      startedAt: 1,
      endedAt: null,
      exitCode: null,
      cursor: 3,
      output: 'abc',
      capabilities: { inspect: true, stop: true, forceStop: true, input: true },
      ...options.record,
    }
    const store = {
      language: 'en',
      computers: [
        { id: 'a', name: 'Host A', status: 'online' },
        { id: 'b', name: 'Host B', status: 'online' },
      ],
      drafts: { message: 'keep this draft' },
      isOnline: () => online,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (options.invoke) return options.invoke(...args)
        if (args[1] === 'term.background.list') return [record]
        if (args[1] === 'servers.list') return options.servers ?? []
        if (args[1] === 'term.background.inspect') return snapshot ? snapshot.promise : record
        if (args[1] === 'term.background.stop') {
          record = { ...record, state: 'stopping' }
          return record
        }
        throw new Error(`Unexpected ${args[1]}`)
      },
      watch: (...args) => {
        watching.push(args)
        return () => watching.splice(watching.indexOf(args), 1)
      },
      subscribe: (id, callback) => {
        const set = listeners.get(id) ?? new Set()
        set.add(callback)
        listeners.set(id, set)
        return () => set.delete(callback)
      },
    }
    const threadActivity = {
      providerCommands: (chat) =>
        (chat.commands ?? []).map((task) => ({ ...task, id: task.agentId, type: task.taskType ?? '' })),
    }
    const own = { react: hooks.react, './store': { useStore: () => store } }
    const commandsHook = load('runtime/useThreadCommands.ts', os, {
      ...own,
      '@ramu/shared/chat/backgroundCommands': backgroundCommands,
      './threadActivity': threadActivity,
    })
    const serversHook = load('runtime/useThreadServers.ts', os, { ...own, '@ramu/shared/servers': servers })
    const sheets = load('components/RunningSheet.tsx', os, {
      react: hooks.react,
      'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
      '../runtime/store': { useStore: () => store },
      '@ramu/shared/workspace/terminalOutput': terminalOutput,
      '@ramu/shared/chat/backgroundCommands': backgroundCommands,
      '../runtime/openFile': { useOpenTerminalLink: () => () => {} },
      './ToolLog': { LogBody: 'LogBody', LogAction: 'LogAction' },
      '../runtime/useThreadCommands': commandsHook,
      '../runtime/useThreadServers': serversHook,
      '@ramu/shared/servers': servers,
      './CommandSheet': { CommandSheet: 'CommandSheet' },
      './Helpers': { HelperTime: 'HelperTime' },
      './ActivitySheets': { ActivityItem: 'ActivityItem' },
    })
    const none = () => null
    const { ThreadChips } = load('components/ThreadChips.tsx', os, {
      // Its one state is whether the sheet is open, which these tests set.
      react: { ...hooks.react, useState: () => [open, (next) => (open = next)] },
      '@ramu/shared/chat/runningWork': runningWork,
      '@ramu/shared/servers': servers,
      '../runtime/useThreadCommands': commandsHook,
      '../runtime/useThreadServers': serversHook,
      './AsideNotice': { useAsideChip: none },
      './BrowserNotice': { useBrowserChip: none },
      './ComputerUseNotice': { useScreenChips: () => [] },
      './ContinueFromCheckpoint': { useCheckpointChip: none },
      './Recording': { useRecordingChip: none },
      './RunningSheet': { RunningSheet: 'RunningSheet' },
      './ThreadActivity': { ThreadActivity: 'ThreadActivity' },
    })
    /** The chips and the sheet as the screen draws them, with the sheet's own content. */
    const render = () =>
      hooks.render(() => {
        const tree = ThreadChips({
          chat: {
            id: `${host}:task`,
            taskId: 'task',
            computerId: host,
            title: 'Selected task',
            executionState: 'idle',
            commands: options.commands,
          },
          browserTabs: [],
          terminal: false,
          onOpenPage: (url) => pages.push(url),
        })
        return {
          props: {
            children: [
              ...find(tree, 'ThreadActivity').props.tools.map(pillOf),
              sheets.RunningSheet(find(tree, 'RunningSheet').props),
            ],
          },
        }
      })
    const emit = (channel, value, id = host) => {
      for (const callback of [...(listeners.get(id) ?? [])]) callback(channel, value)
    }
    // A command opens once the list's own sheet has gone.
    const openFirst = async () => {
      find(render(), 'ActivityItem').props.onPress()
      await new Promise((resolve) => setTimeout(resolve, 320))
      render()
    }
    const select = async () => {
      render()
      await settle()
      await openFirst()
      await settle()
      return render()
    }
    const sheet = () => nodes(render()).filter((node) => node.type === 'Sheet')[1]
    const drawn = async () => {
      await new Promise((resolve) => setTimeout(resolve, 270))
      return find(render(), 'LogBody').props
    }
    return {
      render,
      select,
      openFirst,
      sheet,
      drawn,
      emit,
      calls,
      alerts,
      pages,
      hooks,
      store,
      listeners,
      watching,
      setCommands: (value) => {
        options.commands = value
      },
      setOpen: (value) => {
        open = value
      },
      setHost: (value) => {
        host = value
      },
      setOnline: (value) => {
        online = value
      },
      setRecord: (value) => {
        record = value
      },
      clearSnapshot: () => {
        snapshot = null
      },
    }
  }
  test(`${os} shows a server and the command that runs it as one row, opened in the thread’s browser and stopped as one`, async () => {
    const database = {
      taskId: 'task',
      port: 5432,
      pid: 42,
      host: '127.0.0.1',
      process: 'postgres',
      web: false,
      owner: { kind: 'agent', id: 'a1' },
      orphaned: true,
    }
    const f = managedFixture({ servers: [devServer, database] })
    f.render()
    await settle()
    const pill = find(f.render(), 'ActivityPill').props
    // Two servers, one of them the command's own: two things run, not three.
    assert.equal(pill.label, 'Running')
    assert.equal(pill.count, 2)
    assert.match(pill.accessibilityLabel, /Acme dashboard/)
    const rows = nodes(f.render()).filter((node) => node.type === 'ActivityItem')
    assert.deepEqual(
      rows.map((row) => row.props.title),
      // A host that sent no name: the process names the row.
      ['Acme dashboard', 'postgres'],
    )
    assert.ok(String(rows[0].props.detail).startsWith('localhost:3000'))
    assert.match(String(rows[1].props.detail), /Outlived what started it/)
    // A web server opens in the thread's browser on the host; a database is listed but not opened.
    rows[0].props.onPress()
    assert.deepEqual(f.pages, ['http://localhost:3000'])
    assert.equal(rows[1].props.onPress, undefined)
    // Its Stop ends the command, so nothing is left to restart the server.
    const control = (row, label) =>
      nodes(row.props.actions).find((node) => label.test(node.props?.accessibilityLabel ?? node.props?.title ?? ''))
    control(rows[0], /^Stop/).props.onPress()
    f.alerts[0][2].find((button) => button.text === 'Stop').onPress()
    await settle()
    assert.ok(f.calls.some((call) => call[1] === 'term.background.stop'))
    assert.ok(!f.calls.some((call) => call[1] === 'servers.stop'))
    // One with no command is stopped by itself.
    control(rows[1], /^Stop/).props.onPress()
    await settle()
    assert.deepEqual(
      f.calls.find((call) => call[1] === 'servers.stop'),
      ['a', 'servers.stop', 'task', 42, 5432],
    )
    f.hooks.dispose()
  })

  test(`${os} discovers managed commands after the turn ends and inspecting/hiding never opens or closes a shell`, async () => {
    const f = managedFixture({ open: false })
    f.render()
    await settle()
    const badge = nodes(f.render()).find(
      (node) => node.type === 'ActivityPill' && node.props.accessibilityLabel === 'Running, pnpm dev',
    )
    assert.ok(badge)
    badge.props.onPress()
    f.render()
    await settle()
    await f.openFirst()
    await settle()
    const view = find(f.render(), 'LogBody')
    assert.equal(f.sheet().props.open, true)
    assert.equal(find(f.render(), 'Sheet').props.open, false, 'the list has gone')
    assert.equal(view.props.output, 'abc')
    assert.equal(view.props.input, 'pnpm dev\n\nFolder: /checkout')
    // A host sends a terminal's output only to a phone that asked for it, so it is asked for while it is on screen.
    assert.deepEqual(JSON.parse(JSON.stringify(f.watching)), [
      ['a', ['term:data', 'term:behind'], { 'term:data': ['command'], 'term:behind': ['command'] }],
    ])
    const reads = () => f.calls.filter(([, method]) => method === 'term.background.inspect').length
    const before = reads()
    f.emit('term:behind', { id: 'command' })
    await settle()
    assert.equal(reads(), before + 1, 'a host that held output back is read again')
    f.sheet().props.onClose()
    f.render()
    await settle()
    assert.equal(f.watching.length, 0)
    assert.equal(f.listeners.get('a').size, 1, 'closing output leaves only the count subscription')
    assert.ok(
      f.calls.every(([, method]) =>
        ['term.background.list', 'term.background.inspect', 'servers.list'].includes(method),
      ),
    )
    assert.equal(f.store.drafts.message, 'keep this draft')
    f.hooks.dispose()
  })
  test(`${os} hydrates output without duplicates and ignores data from another host or command`, async () => {
    const response = deferred()
    const f = managedFixture({ snapshot: response })
    f.render()
    await settle()
    await f.openFirst()
    f.emit('term:data', { id: 'command', data: 'bcd', cursor: 4 })
    f.emit('term:data', { id: 'command', data: 'cdef', cursor: 6 })
    f.emit('term:data', { id: 'command', data: 'cdef', cursor: 6 })
    f.emit('term:data', { id: 'other', data: 'wrong-command', cursor: 100 })
    response.resolve({
      id: 'command',
      taskId: 'task',
      cwd: '/checkout',
      command: 'pnpm dev',
      state: 'running',
      startedAt: 1,
      exitCode: null,
      cursor: 3,
      output: 'abc',
      capabilities: { inspect: true, stop: true, forceStop: true, input: true },
    })
    await settle()
    assert.equal((await f.drawn()).output, 'abcdef')
    f.emit('term:data', { id: 'command', data: 'cdef', cursor: 6 })
    f.emit('term:data', { id: 'command', data: 'BAD', cursor: 9 }, 'b')
    assert.equal((await f.drawn()).output, 'abcdef')
    // Output that never came is read again, so what came before it stays and nothing is missing in between.
    f.clearSnapshot()
    f.setRecord({
      id: 'command',
      taskId: 'task',
      cwd: '/checkout',
      command: 'pnpm dev',
      state: 'running',
      startedAt: 1,
      exitCode: null,
      cursor: 10,
      output: 'abcdefghij',
      capabilities: { inspect: true, stop: true, forceStop: true, input: true },
    })
    f.emit('term:data', { id: 'command', data: 'ij', cursor: 10 })
    await settle()
    assert.equal((await f.drawn()).output, 'abcdefghij')
    f.hooks.dispose()
  })
  test(`${os} requires fresh stop capabilities and explicit force approval without replaying launches`, async () => {
    const f = managedFixture()
    let tree = await f.select()
    const stop = nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'Stop')
    stop.props.onPress()
    assert.equal(
      f.calls.some(([, method]) => method === 'term.background.stop'),
      false,
      'Stop asks first',
    )
    const agree = f.alerts[0][2].find((button) => button.text === 'Stop')
    agree.onPress()
    agree.onPress()
    await settle()
    f.render()
    await settle()
    tree = f.render()
    assert.equal(f.calls.filter(([, method]) => method === 'term.background.stop').length, 1)
    assert.deepEqual(
      f.calls.find(([, method]) => method === 'term.background.stop'),
      ['a', 'term.background.stop', 'task', 'command', false],
    )
    const force = nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'Force stop')
    force.props.onPress()
    assert.equal(f.calls.filter(([, method]) => method === 'term.background.stop').length, 1)
    const approve = f.alerts[1][2].find((button) => button.text === 'Force stop')
    approve.onPress()
    await settle()
    f.render()
    await settle()
    assert.equal(f.calls.filter(([, method]) => method === 'term.background.stop').length, 2)
    assert.equal(f.calls.findLast(([, method]) => method === 'term.background.stop')[4], true)
    assert.ok(f.calls.every(([, method]) => method.startsWith('term.background.') || method === 'servers.list'))
    f.hooks.dispose()
  })
  test(`${os} lists only running commands and disables cached controls while offline`, async () => {
    for (const state of ['exited', 'failed', 'unknown']) {
      const finished = managedFixture({ record: { state } })
      finished.render()
      await settle()
      const shown = finished.render()
      assert.equal(find(shown, 'ActivityItem'), undefined, `a command that is ${state} is not listed`)
      assert.equal(find(shown, 'ActivityPill'), undefined, `no pill for a command that is ${state}`)
      finished.hooks.dispose()
    }
    const f = managedFixture()
    await f.select()
    f.setOnline(false)
    f.render()
    const tree = f.render()
    assert.equal(nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'Stop').props.disabled, true)
    assert.equal(
      f.calls.some(([, method]) => method === 'term.background.stop'),
      false,
    )
    f.hooks.dispose()
  })
  test(`${os} a command the provider moved to the background is listed with Ramu's own, and opens with its output`, async () => {
    const command = {
      agentId: 'bash-1',
      toolUseId: 'tool-1',
      name: 'pnpm test --watch',
      taskType: 'local_bash',
      background: true,
      status: 'running',
    }
    const f = managedFixture({ open: false, record: { state: 'exited' }, commands: [command] })
    f.render()
    await settle()
    const pill = find(f.render(), 'ActivityPill')
    // A fixed name and a count, as on the desktop; the agent waiting on it is not the person being needed.
    assert.equal(pill.props.label, 'Running')
    assert.equal(pill.props.count, 1)
    assert.equal(pill.props.state, undefined)
    f.setOpen(true)
    const row = nodes(f.render()).find(
      (node) => node.type === 'ActivityItem' && String(node.props.accessibilityLabel).includes('Running'),
    )
    assert.ok(row, 'the command is listed')
    row.props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 320))
    let sheet = find(f.render(), 'CommandSheet')
    assert.equal(sheet.props.command.id, 'bash-1', 'it opens in the sheet that shows its output and stops it')
    assert.equal(sheet.props.open, true)
    // Once it ends it leaves the list, and the sheet stays open on what it printed.
    f.setCommands([])
    sheet = find(f.render(), 'CommandSheet')
    assert.equal(sheet.props.command.id, 'bash-1')
    assert.equal(sheet.props.open, true)
    sheet.props.onClose()
    assert.equal(find(f.render(), 'CommandSheet').props.open, false)
    f.hooks.dispose()
  })
  test(`${os} lists both kinds together by when they started, and one that ends stays open with how it ended`, async () => {
    const f = managedFixture({
      record: { startedAt: 20 },
      commands: [{ agentId: 'bash-1', name: 'Run the tests', status: 'running', awaited: true, startedAt: 10 }],
    })
    f.render()
    await settle()
    const rows = nodes(f.render()).filter((node) => node.type === 'ActivityItem')
    assert.match(rows[0].props.accessibilityLabel, /^Run the tests · Agent is waiting/)
    assert.match(rows[1].props.accessibilityLabel, /^pnpm dev · Keeps running/)
    // Each row leads with its state's glyph, names it in the UI font, and keeps Stop in view: a phone has no hover.
    assert.equal(rows[1].props.lead.props.status, 'running')
    assert.equal(rows[1].props.title, 'pnpm dev')
    assert.equal(rows[1].props.actions.props.title, 'Stop')
    f.setCommands([])
    await f.select()
    f.setRecord({
      id: 'command',
      taskId: 'task',
      cwd: '/checkout',
      command: 'pnpm dev',
      state: 'failed',
      startedAt: 20,
      exitCode: 2,
      cursor: 4,
      output: 'done',
      capabilities: { inspect: true, stop: false, forceStop: false, input: false },
    })
    f.emit('term:changed', { taskId: 'task' })
    await settle()
    f.render()
    const log = find(f.render(), 'LogBody').props
    assert.equal(f.sheet().props.open, true)
    assert.equal(log.output, 'done')
    assert.equal(log.follow, false)
    assert.ok(nodes(log.header).some((node) => node.props?.children === 'Failed · Exit code 2'))
    assert.equal(find(log.header, 'HelperTime'), undefined)
    assert.equal(
      nodes(f.render()).some((node) => node.type === 'Button'),
      false,
    )
    f.hooks.dispose()
  })
  test(`${os} rejects stale inspection responses and force confirmations after leaving a host`, async () => {
    const response = deferred()
    const f = managedFixture({ snapshot: response })
    f.render()
    await settle()
    await f.openFirst()
    f.setHost('b')
    f.render()
    await settle()
    f.render()
    response.resolve({ id: 'command', taskId: 'task', output: 'host-a-secret', cursor: 13 })
    await settle()
    assert.equal(f.sheet().props.open, false)
    assert.equal(find(f.render(), 'LogBody').props.output, '')
    assert.equal(f.listeners.get('a').size, 0)
    f.hooks.dispose()
    const stopping = managedFixture({ record: { state: 'stopping' } })
    const tree = await stopping.select()
    nodes(tree)
      .find((node) => node.type === 'Button' && node.props.title === 'Force stop')
      .props.onPress()
    stopping.sheet().props.onClose()
    stopping.render()
    stopping.alerts[0][2].find((button) => button.text === 'Force stop').onPress()
    await settle()
    assert.equal(
      stopping.calls.some(([, method]) => method === 'term.background.stop'),
      false,
    )
    stopping.hooks.dispose()
  })
}

test('a terminal opened from a project offers its own folder first, then its Context, then the other repositories', () => {
  const { terminalTargets, terminalTargetGroups } = load('components/TerminalScreen.tsx', 'ios', {
    '../runtime/types': { STANDALONE: 'no-project' },
    '@ramu/shared/workspace/repositoryGroups': {
      CONTEXT_GROUP: 'Context',
      OTHER_REPOSITORIES_GROUP: 'Other repositories',
    },
  })
  const chat = (id, extra) => ({ id: `a:${id}`, taskId: id, computerId: 'a', title: id, status: 'idle', ...extra })
  const project = (id, name) => ({ id: `a:${id}`, computerId: 'a', name, repos: [] })
  const standalone = 'no-project'
  const store = {
    language: 'en',
    projects: [project('app', 'App'), project('web', 'Web')],
    chats: [
      chat('trip', { projectId: standalone, channel: { inApp: true } }),
      chat('fix', { projectId: 'a:web', reportsTo: 'trip', lastActiveAt: 1 }),
      chat('photos', { projectId: standalone }),
    ],
  }
  const groups = terminalTargetGroups(terminalTargets(store, 'a'), 'trip', {
    context: [
      { kind: 'repository', repository: { id: 'web' } },
      { kind: 'folder', id: 'folder:trip:x', path: '/home/me/notes', name: 'notes' },
    ],
    others: [{ id: 'app' }],
    latest: 'web',
  })
  assert.deepEqual(
    JSON.parse(JSON.stringify(groups.map((group) => [group.title, group.targets.map((target) => target.title)]))),
    [
      ['This project', ['trip']],
      ['Context', ['Web', 'notes']],
      ['Other repositories', ['App']],
      ['Threads', ['photos']],
    ],
  )
  assert.equal(groups[0].targets[0].subtitle, 'Project folder')
  // Elsewhere, such as from a repository, the project is one of the places rather than the default.
  assert.equal(terminalTargetGroups(terminalTargets(store, 'a'), 'project:web', null)[0].title, 'Repositories')
})

test('an arrow of the key bar sends one key on a tap, repeats while held and steers once dragged', () => {
  const hooks = hookHarness(),
    keys = [],
    pad = []
  let now = 0,
    wait = null,
    beat = null,
    frame = null
  const { TerminalDock } = load(
    'components/TerminalDock.tsx',
    'ios',
    {
      react: hooks.react,
      '../runtime/terminalKeys': terminalKeys,
      '../runtime/terminalGesture': load('runtime/terminalGesture.ts', 'ios'),
    },
    {
      performance: { now: () => now },
      setTimeout: (run) => ((wait = run), 1),
      clearTimeout: () => (wait = null),
      setInterval: (run) => ((beat = run), 1),
      clearInterval: () => (beat = null),
      requestAnimationFrame: (run) => ((frame = run), 1),
      cancelAnimationFrame: () => (frame = null),
    },
  )
  const render = () =>
    hooks.render(() =>
      TerminalDock({
        part: 'keys',
        workspace: 'App',
        computer: 'Mac',
        hasShell: true,
        connected: true,
        keyboardVisible: true,
        latch: null,
        rail: ['ctrl', 'left', 'up'],
        onKey: (label) => keys.push(label),
        onSteer: (state) => pad.push(state && state.direction),
      }),
    )
  const key = (label) => nodes(render()).find((node) => node.props.accessibilityLabel === label).props
  const rail = () => nodes(render()).find((node) => node.type === 'ScrollView').props
  const at = (pageX, pageY) => ({ nativeEvent: { pageX, pageY } })
  const steps = (count) => {
    for (let i = 0; i < count; i++) {
      now += 16
      const run = frame
      frame = null
      run?.()
    }
  }
  // A tap.
  key('left').onTouchStart()
  key('left').onPressIn(at(100, 500))
  key('left').onPressOut()
  key('left').onPress()
  key('left').onTouchEnd()
  assert.deepEqual(keys.splice(0), ['left'])
  // A hold repeats, and the bar no longer scrolls under it.
  key('left').onTouchStart()
  key('left').onPressIn(at(100, 500))
  assert.equal(rail().scrollEnabled, true)
  wait()
  beat()
  assert.deepEqual(keys.splice(0), ['left', 'left'])
  assert.equal(rail().scrollEnabled, false)
  // Dragged up from there it sends up instead, and goes on once the finger is off the key.
  key('left').onTouchMove(at(100, 440))
  key('left').onPressOut()
  assert.equal(beat, null)
  steps(60)
  assert.ok(keys.length > 2)
  assert.ok(keys.every((sent) => sent === 'up'))
  assert.equal(pad.at(-1), 'up')
  key('left').onTouchEnd()
  const sent = keys.length
  steps(60)
  assert.equal(keys.length, sent)
  assert.equal(pad.at(-1), null)
  assert.equal(rail().scrollEnabled, true)
  // Before the hold takes, a drag is the bar's own scroll.
  key('left').onTouchStart()
  key('left').onPressIn(at(100, 500))
  key('left').onTouchMove(at(160, 500))
  key('left').onPressOut()
  assert.equal(wait, null)
  steps(5)
  assert.equal(keys.length, sent)
  // Other keys only tap.
  assert.equal(key('ctrl').onPressIn, undefined)
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} ordinary terminal tabs never adopt managed command records`, async () => {
    const hooks = hookHarness(),
      calls = []
    const store = {
      mayUse: () => true,
      computers: [{ id: 'a', status: 'online', name: 'Host A' }],
      chats: [],
      projects: [],
      invoke: async (...args) => {
        calls.push(args)
        if (args[1] === 'term.list')
          return [{ id: 'background', taskId: 'task', repoId: null, cwd: '/checkout', exited: true, background: true }]
        if (args[1] === 'term.open')
          return { id: 'ordinary', taskId: 'task', repoId: null, cwd: '/checkout', exited: false }
        if (args[1] === 'term.snapshot') return { output: 'ordinary-output', cursor: 15, exited: false }
        throw new Error(`Unexpected ${args[1]}`)
      },
      subscribe: () => () => {},
      watch: () => () => {},
    }
    const { TerminalScreen } = load('components/TerminalScreen.tsx', os, {
      '../runtime/terminalGesture': { terminalFontSize: () => 13 },
      react: hooks.react,
      'react-native': {
        Keyboard: { addListener: () => ({ remove() {} }) },
        Dimensions: { get: () => ({ width: 390, height: 844 }) },
        LayoutAnimation: { configureNext() {}, Types: {} },
      },
      '../runtime/store': { useStore: () => store },
      '../runtime/terminalKeys': terminalKeys,
      './TerminalView': { default: 'TerminalView' },
    })
    const render = () => hooks.render(() => TerminalScreen({ computerId: 'a', ctx: 'task', onBack() {} }))
    render()
    await settle()
    render()
    await settle()
    assert.equal(find(render(), 'TerminalView').props.session, 'ordinary')
    assert.equal(
      calls.some(([, method, id]) => method === 'term.snapshot' && id === 'background'),
      false,
    )
    assert.ok(
      calls.some(([, method]) => method === 'term.open'),
      'opening the ordinary Terminal screen remains an explicit shell action',
    )
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} thread rows expose approval priority, old-host input and offline last-known status without changing navigation`, () => {
    let destination
    let host = 'online'
    const goalHold = load('../../../packages/shared/src/chat/goalHold.ts', os)
    const lifecycle = load('../../../packages/shared/src/chat/threadLifecycle.ts', os, { './goalHold': goalHold })
    const waitedThreads = load('../../../packages/shared/src/chat/waitedThreads.ts', os, {
      './threadLifecycle': lifecycle,
    })
    const status = load('../../../packages/shared/src/chat/threadStatus.ts', os, {
      './goalHold': goalHold,
      './waitedThreads': waitedThreads,
    })
    const providers = load('../../../packages/shared/src/chat/threadProviders.ts', os)
    const strings = {
      threadApproval: 'Approval',
      threadApprovalFull: 'Approval needed',
      threadInput: 'Needs input',
      threadInputFull: 'Waiting for your input',
      threadOffline: 'Offline · last-known activity',
      offline: 'Offline',
    }
    let commands = {}
    let hosts = []
    let threads = []
    const rowMocks = {
      react: { memo: (component) => component, useState: () => [false, () => {}], useEffect() {} },
      'expo-router': {
        useRouter: () => ({
          push: (route) => {
            destination = route
          },
        }),
      },
      '@ramu/shared/hostLabel': { shortHostName: (name) => name },
      '@ramu/shared/deviceOs': load('../../../packages/shared/src/deviceOs.ts', os),
      '@ramu/shared/chat/threadStatus': status,
      '@ramu/shared/chat/threadProviders': providers,
      '../runtime/chatSettings': load('runtime/chatSettings.ts', os),
      '@ramu/shared/chat/delayedStatus': sharedModule('chat/delayedStatus'),
      // Its clock is the shared rule's own test; here a wait shows once nothing of its delay is left.
      '../runtime/useDelayedStatus': { useDelayedStatus: (_key, value, delay) => (delay === 0 ? value : null) },
      '@ramu/shared/chat/threadRowFact': load('../../../packages/shared/src/chat/threadRowFact.ts', os, {
        '../workspaceDefaults': workspaceDefaults,
        './threadStatus': status,
      }),
      '@ramu/shared/tokens': load('../../../packages/shared/src/tokens.ts', os),
      '@ramu/shared/types': { NO_PROJECT: 'no-project' },
      '@ramu/shared/pullRequests': load('../../../packages/shared/src/pullRequests.ts', os),
      '@ramu/shared/pullRequestState': sharedModule('pullRequestState'),
      '../i18n': { useT: () => strings, ago: () => 'now' },
      '../runtime/store': {
        useStore: () => ({
          isOnline: () => host === 'online',
          computers: [{ id: 'a', name: 'mac-mini', status: host }, ...hosts],
          projects: [{ id: 'p', computerId: 'a', name: 'ramu' }],
          notices: { a: [{ kind: 'done', sessionId: 's' }] },
          outbox: [],
        }),
      },
      './ChatActions': { useChatCommands: () => commands, ChatActionsSheet: 'ChatActionsSheet' },
      './SwipeRow': { SwipeRow: 'SwipeRow' },
      './ui': { Row: 'Row', T: 'T', Divider: 'Divider', Pill: 'Pill', paletteTone: (tone) => tone },
      './StatusGlyph': { StatusGlyph: 'StatusGlyph' },
      // Most of these rows are threads, not chats, so they lead no threads.
      './StartedCounts': { SummaryLine: 'SummaryLine', useChatThreadsStatus: () => threads },
      '@ramu/shared/chat/threadLifecycle': load('../../../packages/shared/src/chat/threadLifecycle.ts', os, {
        './goalHold': goalHold,
      }),
      '@ramu/shared/chat/waitedThreads': load('../../../packages/shared/src/chat/waitedThreads.ts', os, {
        './threadLifecycle': load('../../../packages/shared/src/chat/threadLifecycle.ts', os, {
          './goalHold': goalHold,
        }),
      }),
    }
    const state = load('components/ThreadRowState.tsx', os, rowMocks)
    const parts = [state.ThreadRowMark, state.ThreadRowTime]
    // The mark and the time are components of their own, drawn in place here.
    const whole = (node) =>
      Array.isArray(node)
        ? node.map(whole)
        : !node?.props
          ? node
          : parts.includes(node.type)
            ? whole(node.type(node.props))
            : { ...node, props: { ...node.props, children: whole(node.props.children) } }
    const Drawn = load('components/ChatRow.tsx', os, { ...rowMocks, './ThreadRowState': state }).ChatRow
    const ChatRow = (props) => whole(Drawn(props))
    const chat = {
      id: 'a:t',
      taskId: 't',
      computerId: 'a',
      title: 'Build',
      status: 'idle',
      sessionId: 's',
      pinnedAt: null,
      items: [],
      inputSummary: { count: 1, approvals: 1, requests: [] },
    }
    // How its pull request's checks stand is one mark after the number, and words only for VoiceOver.
    const checked = (checks, stage = 'review-required') =>
      nodes(ChatRow({ chat: { ...chat, pullRequest: { number: 165, state: 'open', stage, checks, url: 'u' } } }))
    for (const [checks, icon] of [
      ['success', 'approved'],
      ['failure', 'failed'],
      ['pending', 'running'],
    ]) {
      const marks = checked(checks).filter((node) => node.props?.icon && node.props.size === 12 && node.props.tone)
      assert.deepEqual(
        marks.map((node) => node.props.icon),
        [icon],
      )
    }
    assert.ok(!checked('success').some((node) => node.type === 'Pill'))
    // Swiping right pins what its menu pins: a thread, a project, a chat app's conversation.
    let pins = 0
    const swipe = (extra, access = {}) => {
      commands = { togglePin: async () => void pins++, ...access }
      const drawn = ChatRow({ chat: { ...chat, ...extra } })
      const { leading } = find(drawn, 'SwipeRow').props
      // A screen reader has it as an action of the row.
      assert.equal(find(drawn, 'Row').props.accessibilityActions.length, leading ? 1 : 0)
      return leading
    }
    swipe({}).onPress()
    assert.equal(pins, 1)
    assert.equal(swipe({}).label, 'Pin')
    assert.equal(swipe({}, { pinned: true }).label, 'Unpin')
    assert.equal(swipe({ channel: { id: 'tg', name: 'Telegram', kept: true } }).label, 'Pin')
    assert.equal(swipe({ pending: true }), undefined)
    assert.equal(swipe({}, { viewOnly: true }), undefined)
    assert.equal(swipe({}, { archived: true }), undefined)
    commands = {}
    let tree = ChatRow({ chat })
    // Read in the order it is drawn: what it is, what it needs, then where it runs.
    assert.equal(find(tree, 'Row').props.accessibilityLabel, 'Build, Approval needed, No repository')
    // The thread leads with a question mark named in full, in a column that is there for every thread; the detail line
    // says what the approval is for.
    assert.ok(
      nodes(tree).some(
        (node) => node.props?.accessibilityRole === 'image' && node.props.accessibilityLabel === 'Approval needed',
      ),
    )
    assert.ok(nodes(tree).some((node) => node.props?.tone === 'need' && node.props.children === 'Approval'))
    find(tree, 'Row').props.onPress()
    assert.deepEqual(JSON.parse(JSON.stringify(destination)), { pathname: '/chat/[id]', params: { id: 'a:t' } })
    // A finished thread with nothing to report is a two-line row of where it runs: its reply is read in the thread.
    const reply = 'Fixed the login bug and added a test.'
    tree = ChatRow({ chat: { ...chat, inputSummary: undefined, lastReply: reply } })
    assert.ok(!nodes(tree).some((node) => node.type === 'T' && node.props.children === reply))
    assert.doesNotMatch(find(tree, 'Row').props.accessibilityLabel, /Fixed the login bug/)
    // What the thread needs from the person comes first; its reply waits.
    tree = ChatRow({ chat: { ...chat, lastReply: reply } })
    assert.ok(!nodes(tree).some((node) => node.props?.children === reply))
    // Still connecting after the app opens is not offline: the sync pill above the list says it once, not every row.
    host = 'connecting'
    tree = ChatRow({ chat })
    assert.ok(!nodes(tree).some((node) => /Offline/.test(node.props?.children)))
    host = 'offline'
    // A new thread still being made says it waits while its host is away, and that it is starting once it is there.
    const fresh = { ...chat, sessionId: undefined, pending: true, inputSummary: undefined }
    assert.ok(nodes(ChatRow({ chat: fresh })).some((node) => node.props?.children === 'Waiting to send'))
    host = 'online'
    assert.ok(nodes(ChatRow({ chat: fresh })).some((node) => node.props?.children === 'Starting…'))
    // It has the working mark while it starts, and the clock only while it cannot.
    assert.ok(nodes(ChatRow({ chat: fresh })).some((node) => node.type === 'StatusGlyph'))
    assert.ok(!nodes(ChatRow({ chat: fresh })).some((node) => node.type === 'Clock'))
    // A host only reconnecting keeps it starting; one that lasts says it waits.
    host = 'connecting'
    const clocks = (props) =>
      nodes(ChatRow(props)).filter((node) => node.props?.icon?.type === 'Clock' || node.type === 'Clock')
    assert.equal(clocks({ chat: { ...fresh, createdAt: Date.now() } }).length, 0)
    assert.equal(clocks({ chat: { ...fresh, createdAt: Date.now() - 60_000 } }).length, 1)
    // The same for messages on their way: no clock at first, a quiet one once it lasts, amber only for the person.
    host = 'online'
    const queued = (extra) => ({ chat, queued: { count: 1, attention: false, since: Date.now(), ...extra } })
    assert.equal(clocks(queued()).length, 0)
    assert.equal(clocks(queued({ since: Date.now() - 60_000 }))[0].props.tone, 'text2')
    assert.equal(clocks(queued({ attention: true }))[0].props.tone, 'need')
    host = 'offline'
    assert.equal(clocks(queued())[0].props.tone, 'text2')
    host = 'online'
    // A turn just sent reads as work; one that has waited for room a while says so.
    const waits = (since) => {
      const row = nodes(
        ChatRow({
          chat: { ...chat, inputSummary: undefined, hold: { kind: 'room', host: 'mac', next: true, since } },
        }),
      )
      return [row.some((node) => node.type === 'StatusGlyph'), row.some((node) => node.type === 'Clock')]
    }
    assert.deepEqual(waits(Date.now()), [true, false])
    assert.deepEqual(waits(Date.now() - 60_000), [false, true])
    host = 'offline'
    tree = ChatRow({ chat })
    assert.match(find(tree, 'Row').props.accessibilityLabel, /Offline · last-known activity/)
    // Offline is on the line that says where the thread runs, in its host part after the host, so the host's state is not mistaken for
    // the thread's.
    assert.ok(nodes(tree).some((node) => /(^| · )Offline$/.test(node.props?.children)))
    // Like the desktop's thread list, a row draws no agent marks, even for a thread handed from Claude to Codex.
    tree = ChatRow({ chat: { ...chat, providers: ['claude-code', 'codex'] } })
    assert.ok(!nodes(tree).some((node) => node.props?.agents))
    // In a chat's Threads list a pinned thread still shows it, and who started it goes without saying.
    const startedFrom = { taskId: 'c', title: 'Plan' }
    const own = ChatRow({ chat: { ...chat, pinnedAt: 1, startedFrom }, inBoard: true })
    assert.ok(nodes(own).some((node) => node.type === 'Pin'))
    assert.ok(!nodes(own).some((node) => node.type === 'GitFork'))
    assert.ok(nodes(ChatRow({ chat: { ...chat, startedFrom } })).some((node) => node.type === 'GitFork'))
    // Rows are told apart by space, never by a line between them.
    assert.ok(!nodes(own).some((node) => node.type === 'Divider'))
    tree = ChatRow({ chat: { ...chat, status: 'needs-input', inputSummary: undefined } })
    assert.match(find(tree, 'Row').props.accessibilityLabel, /Waiting for your input/)
    assert.ok(!nodes(tree).some((node) => node.props?.tone === 'need' && node.props.children === 'Approval'))
    // Agents and a command the agent waits on hold the thread alike, but each is counted as what it is.
    host = 'online'
    tree = ChatRow({
      chat: { ...chat, inputSummary: undefined, helperSummary: { active: 3, waiting: 0, commands: 1 } },
    })
    const labels = nodes(tree).map((node) => node.props?.label)
    assert.ok(labels.includes('1 command running'), JSON.stringify(labels))
    // A pull request's stage is no status word: the row's glyph carries its colour and names it to VoiceOver.
    const authorRow = ChatRow({
      chat: {
        ...chat,
        inputSummary: undefined,
        pullRequest: { number: 42, stage: 'review-required', role: 'author', state: 'open', draft: false, url: 'u' },
      },
    })
    const named = (row, label) => nodes(row).some((node) => node.props?.accessibilityLabel === `Pull request #${label}`)
    assert.ok(named(authorRow, '42: Waiting on review'))
    assert.ok(!nodes(authorRow).some((node) => node.props?.children === 'Waiting on review'))
    for (const [reviewStage, label] of [
      ['reviewing', 'Reviewing'],
      ['review-sent', 'Review sent'],
      ['approved', 'Approved'],
      ['changes-requested', 'Changes requested'],
      ['updated-since-review', 'Updated since your review'],
    ]) {
      const reviewRow = ChatRow({
        chat: {
          ...chat,
          inputSummary: undefined,
          pullRequest: {
            number: 119,
            stage: 'review-required',
            role: 'reviewer',
            reviewStage,
            state: 'open',
            draft: false,
            url: 'u',
          },
        },
      })
      assert.ok(named(reviewRow, `119: ${label}`), `expected ${label}`)
      assert.ok(!nodes(reviewRow).some((node) => node.props?.children === 'Waiting on review'))
    }
    assert.ok(nodes(tree).some((node) => node.props?.label === '2 agents at work' && node.props.children === '2'))
    // At work, the work is the mark at the end of the first line before the age, matching chat rows.
    tree = ChatRow({
      chat: { ...chat, inputSummary: undefined, status: 'running', lastReply: reply, providers: ['codex'] },
    })
    assert.doesNotMatch(find(tree, 'Row').props.accessibilityLabel, /Fixed the login bug/)
    const marks = nodes(tree).filter((node) => node.type === 'StatusGlyph' && node.props.status === 'running')
    assert.equal(marks.length, 1)
    const order = nodes(tree)
    assert.ok(order.indexOf(marks[0]) > order.findIndex((node) => node.props?.children === 'Build'))
    assert.ok(!order.some((node) => node.props?.agents))
    // The second line says where it runs, the project, then its branch, then its host.
    const placed = { ...chat, inputSummary: undefined, projectId: 'p', branch: 'main' }
    const says = (text) => nodes(tree).some((node) => node.props?.children === text)
    tree = ChatRow({ chat: placed })
    assert.ok(says('main') && says('ramu'))
    // The branch Ramu named after the thread repeats its title, so the row leaves it to the thread's details.
    tree = ChatRow({ chat: { ...placed, branch: 'ramu/fix-the-login-bug' } })
    assert.ok(!nodes(tree).some((node) => String(node.props?.children).includes('ramu/fix-the-login-bug')))
    tree = ChatRow({ chat: { ...placed, status: 'running' } })
    // Two lines, also before the first reply: no placeholder line for a reply that has not come.
    assert.ok(!says('No replies yet'))
    // Every row is the same height, whatever it carries; its pull request is the one fact after the project.
    const height = () => [find(tree, 'Row').props.style].flat(Infinity).find((style) => style?.height)?.height
    assert.equal(height(), 60)
    tree = ChatRow({
      chat: {
        ...placed,
        branch: 'feat/a-very-long-branch-name',
        pullRequest: { number: 231, stage: 'review-required' },
      },
    })
    assert.equal(height(), 60)
    // The fact names the pull request; with no run state to tell, the row has no status word at all.
    assert.ok(says('#231'))
    assert.equal(nodes(tree).filter((node) => node.props?.weight === '500').length, 0)
    assert.ok(!says('feat/a-very-long-branch-name'))
    // A thread outside any project leaves the project out and keeps its branch alone.
    tree = ChatRow({ chat: { ...placed, projectId: 'no-project' } })
    assert.ok(says('main') && !says('No repository'))
    // With several hosts each row names its own after the project, as the desktop's rows do, and says when it cannot be
    // reached.
    hosts = [{ id: 'b', name: 'MacBook', status: 'online' }]
    tree = ChatRow({ chat: placed })
    assert.ok(says('ramu · mac-mini'))
    host = 'offline'
    tree = ChatRow({ chat: placed })
    assert.ok(says('ramu · mac-mini · Offline'))
    assert.match(find(tree, 'Row').props.accessibilityLabel, /ramu · mac-mini · Offline, main/)
    host = 'online'
    // A project's own list names the host in a part of its own, on the project's host too: the branch gives way first,
    // then the host, and a pull request's number stays whole.
    const shrink = (row, text) =>
      nodes(row).find((node) => node.props?.shrink !== undefined && node.props.children === text)?.props.shrink
    tree = ChatRow({ chat: placed, inBoard: true })
    assert.match(find(tree, 'Row').props.accessibilityLabel, /ramu · mac-mini, main/)
    assert.ok(shrink(tree, 'main') > shrink(tree, 'mac-mini') && shrink(tree, 'mac-mini') > shrink(tree, 'ramu'))
    hosts = []
    tree = ChatRow({ chat: placed, inBoard: true })
    assert.ok(says('ramu') && !says('mac-mini'))
    // Under Chats a conversation leaves its chat app's name out, since its group names it, and is two lines tall
    // whatever it carries, its second naming its host, with one host too; listed among threads it names its app.
    const telegram = {
      ...chat,
      inputSummary: undefined,
      projectId: 'no-project',
      channel: { id: 'tg', name: 'Telegram' },
    }
    const ownChat = { ...telegram, channel: { id: 'ramu-chat', name: 'Chat', inApp: true } }
    const { ThreadMark, RowMark } = load('components/ThreadMark.tsx', os, {
      '../runtime/store': {
        useStoreValue: (read) => read({ projects: [{ id: 'a:p', computerId: 'a', name: 'ramu' }] }),
      },
      '../runtime/projectIcons': { hostProjectId: (id, project) => project.replace(`${id}:`, '') },
    })
    for (const conversation of [telegram, ownChat]) {
      tree = ChatRow({ chat: conversation, inChats: true })
      assert.equal(height(), 60)
      assert.ok(!says('Telegram') && !says('Chat'))
      assert.ok(says('mac-mini'))
      // The board marks a project; a chat app's conversation shows that app's logo, once its app is known.
      const { ProjectMark } = load('components/ProjectMark.tsx', os)
      const mark = (appKind) => {
        tree = ChatRow({ chat: conversation, inChats: true, appKind })
        return ProjectMark(RowMark(find(tree, 'RowMark').props).props).type
      }
      assert.equal(mark(), conversation === ownChat ? 'ProjectGlyph' : 'MessagesSquare')
      assert.equal(mark('telegram'), conversation === ownChat ? 'ProjectGlyph' : 'BrandIcon')
      assert.equal(find(tree, 'Row').props.accessibilityLabel, 'Project, Build, mac-mini')
    }
    // A thread leads with its repository's icon in the same place, once; an offline host keeps its own mark below.
    tree = ChatRow({ chat: placed })
    const led = RowMark(find(tree, 'RowMark').props)
    assert.equal(led.type, ThreadMark)
    assert.equal(led.props.projectId, placed.projectId)
    // A thread read from its host names its repository without the host, as an archived one does.
    for (const projectId of ['a:p', 'p']) {
      const icon = ThreadMark({ computerId: 'a', projectId })
      assert.equal(icon.type, 'ProjectIcon')
      assert.equal(icon.props.project.name, 'ramu')
    }
    assert.equal(ThreadMark({ computerId: 'a', projectId: 'no-project' }).type, 'ThreadGlyph')
    assert.equal(RowMark({ chat: ownChat, computerId: 'a' }).type, 'ProjectMark')
    // Two lines have room for a larger icon than one, and a line glyph is smaller than a tile beside it.
    const sizes = (lines, marks = { ThreadMark, RowMark }) => [
      marks.ThreadMark({ computerId: 'a', projectId: 'p', lines }).props.size,
      marks.ThreadMark({ computerId: 'a', projectId: 'no-project', lines }).props.size,
      marks.RowMark({ chat: ownChat, computerId: 'a', lines }).props.size,
    ]
    assert.deepEqual(sizes(2), [24, 20, 20])
    assert.deepEqual(sizes(1), [20, 18, 18])
    // They grow with the in-app text size and stay inside a row's 32pt column.
    const large = load('components/ThreadMark.tsx', os, {
      '../theme': { ...theme, TEXT_SCALE: { larger: 1.25 }, useTheme: () => ({ c: palette, textSize: 'larger' }) },
      '../runtime/store': {
        useStoreValue: (read) => read({ projects: [{ id: 'a:p', computerId: 'a', name: 'ramu' }] }),
      },
      '../runtime/projectIcons': { hostProjectId: (id, project) => project.replace(`${id}:`, '') },
    })
    assert.deepEqual(sizes(2, large), [30, 25, 25])
    // While selecting, the circle takes the mark's place on both, at the same width, so no title moves.
    const reading = threadSelectionStub.useThreadSelection
    const markBox = () => nodes(tree).find((node) => node.props?.style?.width === 32)
    assert.ok(markBox())
    threadSelectionStub.useThreadSelection = () => ({ on: true, ids: new Set() })
    for (const row of [placed, ownChat]) {
      tree = ChatRow({ chat: row, selectable: true })
      assert.ok(markBox() && !find(tree, 'RowMark'))
    }
    threadSelectionStub.useThreadSelection = reading
    tree = ChatRow({ chat: telegram })
    assert.equal(height(), 60)
    assert.ok(says('Telegram'))
    // The latest message is read in the chat, never on its row, whoever wrote it.
    tree = ChatRow({
      chat: { ...ownChat, lastMessagePreview: { by: 'agent', text: 'The build is green.' }, lastReply: 'Fixed it.' },
      inChats: true,
    })
    assert.ok(!says('The build is green.') && !says('Fixed it.'))
    assert.doesNotMatch(find(tree, 'Row').props.accessibilityLabel, /The build is green\./)
    // Waiting on the person, the host is on the left and the state ends the line in its colour.
    tree = ChatRow({
      chat: { ...telegram, status: 'needs-input', lastMessagePreview: { by: 'agent', text: 'Which branch?' } },
      inChats: true,
    })
    assert.equal(height(), 60)
    const drawn = nodes(tree)
    const stateWord = drawn.findIndex((node) => node.props?.tone === 'need' && node.props.children === 'Needs input')
    assert.ok(stateWord > drawn.findIndex((node) => node.props?.children === 'mac-mini'))
    assert.ok(!says('Telegram') && !says('Which branch?'))
    // With two hosts or more the chat still names only its own host.
    hosts = [{ id: 'b', name: 'MacBook', status: 'online' }]
    tree = ChatRow({ chat: ownChat, inChats: true })
    assert.equal(height(), 60)
    assert.ok(says('mac-mini') && !says('Chat · mac-mini'))
    hosts = []
    // A title is bright while its thread is not done and dim once it ended; unread only makes it heavier.
    const titleOf = (extra) =>
      nodes(ChatRow({ chat: { ...placed, ...extra } })).find(
        (node) => node.type === 'T' && node.props.children === 'Build',
      ).props
    assert.equal(titleOf({ status: 'running' }).tone, undefined)
    assert.equal(titleOf({ status: 'failed' }).tone, undefined)
    assert.equal(titleOf({ hold: { kind: 'room', host: 'mac', position: 2 } }).tone, undefined)
    assert.deepEqual([titleOf({}).tone, titleOf({}).weight], ['text2', '600'])
    // Finished and not viewed: its heavier title says it, with no check beside it.
    assert.ok(!nodes(ChatRow({ chat: placed })).some((node) => node.type === 'StatusGlyph'))
    // Nothing leads a title: it starts at the list's edge, also under a project, and the time has the mark's colour.
    const inset = () => [find(tree, 'Row').props.style].flat(Infinity).find((style) => style?.paddingLeft)?.paddingLeft
    tree = ChatRow({ chat: { ...placed, status: 'failed' } })
    assert.equal(inset(), undefined)
    assert.ok(nodes(tree).some((node) => node.props?.tone === 'bad' && node.props.children === 'now'))
    tree = ChatRow({ chat: placed })
    assert.equal(inset(), undefined)
    // A goal at work has the same running dot as any other work: one status language.
    const marked = (extra) => {
      tree = ChatRow({ chat: { ...placed, status: 'running', ...extra } })
      return nodes(tree).find((node) => node.type === 'StatusGlyph')?.props.status
    }
    assert.equal(marked({}), 'running')
    assert.equal(marked({ goal: { status: 'active' } }), 'running')
    // Messages waiting to reach the host are counted on the row, marked when one may not have arrived.
    tree = ChatRow({ chat: placed, queued: { count: 2, attention: true } })
    assert.ok(nodes(tree).some((node) => node.props?.tone === 'need' && node.props.children === '2'))
    // A chat's counts of the threads it started are plain words in its row, read with the row: the whole row opens the
    // chat, so the counts have no press, pressed state or button of their own.
    const pressable = (node) => node !== find(tree, 'Row') && (node.props?.onPress || node.props?.accessibilityRole)
    threads = [
      { group: 'working', text: '{0} working', values: { 0: 2 } },
      { group: 'needs-you', text: '{0} needs you', values: { 0: 1 } },
    ]
    tree = ChatRow({ chat: { ...placed, inputSummary: undefined, projectId: 'no-project', channel: 'app' } })
    const counts = nodes(tree).find((node) => node.type === 'SummaryLine')
    assert.ok(counts)
    assert.ok(!pressable(counts))
    assert.match(find(tree, 'Row').props.accessibilityLabel, /2 working · 1 needs you/)
    // What the chat itself asks comes before how its threads stand.
    tree = ChatRow({ chat: { ...chat, projectId: 'no-project', channel: 'app' } })
    assert.ok(!nodes(tree).some((node) => node.type === 'SummaryLine'))
    assert.ok(says('Approval'))
    threads = []
    // Waiting on threads it started, the row names them in grey under a clock, as the desktop does. One that needs the
    // person or failed says it in its colour.
    const waiting = {
      ...placed,
      inputSummary: undefined,
      waitsOn: { threadId: 'x' },
      lastMessagePreview: { by: 'agent', text: 'Started two threads.' },
    }
    const waitWords = (text) => nodes(tree).find((node) => node.type === 'T' && node.props.children === text)
    const stateMarks = () =>
      nodes(tree)
        .map((node) => node.type)
        .filter((type) => type === 'StatusGlyph' || type === 'Clock')
    tree = ChatRow({
      chat: { ...waiting, waitingOn: [{ threadId: 'x', title: 'Plugins index', state: 'working' }] },
      inChats: true,
    })
    assert.equal(waitWords('Waiting on Plugins index').props.tone, 'text2')
    assert.match(find(tree, 'Row').props.accessibilityLabel, /Waiting on Plugins index/)
    assert.ok(!says('Started two threads.') && !says('Waiting on another thread'))
    // Never the mark of work, nor three dots, which only ever mean a menu.
    assert.deepEqual(stateMarks(), ['Clock'])
    tree = ChatRow({
      chat: {
        ...waiting,
        waitingOn: [
          { threadId: 'x', title: 'Plugins index', state: 'working' },
          { threadId: 'y', title: 'Docs', state: 'waiting' },
        ],
      },
      inChats: true,
    })
    assert.equal(waitWords('2 threads working').props.tone, 'text2')
    assert.match(find(tree, 'Row').props.accessibilityLabel, /2 threads working/)
    // Every thread it waited on ended without reporting yet: the row no longer says it waits.
    tree = ChatRow({
      chat: {
        ...waiting,
        waitingOn: [
          { threadId: 'x', title: 'Plugins index', state: 'finished' },
          { threadId: 'y', title: 'Docs', state: 'stopped' },
        ],
      },
      inChats: true,
    })
    assert.ok(!says('2 threads working') && !says('Waiting on another thread'))
    tree = ChatRow({
      chat: {
        ...waiting,
        waitingOn: [
          { threadId: 'x', title: 'Docs', state: 'working' },
          { threadId: 'y', title: 'Plugins index', state: 'needs-you' },
        ],
      },
      inChats: true,
    })
    assert.equal(waitWords('Plugins index needs you')?.props.tone, 'need')
    assert.equal(
      nodes(tree).filter(
        (node) => node.props?.accessibilityRole === 'image' && /needs you/.test(node.props.accessibilityLabel),
      ).length,
      1,
    )
    tree = ChatRow({ chat: { ...waiting, waitingOn: [{ threadId: 'x', title: 'Tests', state: 'failed' }] } })
    assert.equal(waitWords('Tests failed')?.props.tone, 'bad')
    assert.equal(nodes(tree).find((node) => node.type === 'StatusGlyph').props.status, 'failed')
    // A host that sends no list still says what it waits on, only without a name.
    tree = ChatRow({ chat: waiting, inChats: true })
    assert.equal(waitWords('Waiting on another thread').props.tone, 'text2')
    assert.match(find(tree, 'Row').props.accessibilityLabel, /Waiting on another thread/)
  })
}

test('an error after an action is announced and brought into view whenever its message changes', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const tree = screen.ActionError({ children: 'Merge failed', style: { padding: 4 } })
  // Revealed scrolls the page to it each time `when` names a new message.
  assert.equal(tree.type, screen.Revealed)
  assert.equal(tree.props.when, 'Merge failed')
  const text = tree.props.children
  assert.equal(text.props.tone, 'bad')
  assert.equal(text.props.accessibilityRole, 'alert')
  assert.equal(text.props.accessibilityLiveRegion, 'polite')
  assert.deepEqual(text.props.style, { padding: 4 })
  assert.equal(text.props.children, 'Merge failed')
})

test('Threads, Needs you and Routines use native scroll edges without stacking a blur effect', () => {
  const screen = load('components/Screen.tsx', 'ios')
  for (const title of ['Threads', 'Needs you', 'Routines']) {
    const tree = screen.Header({ title, large: true, back: false })
    assert.ok(nodes(tree).some((node) => node.props?.transparent === true))
    assert.ok(
      nodes(tree).some(
        (node) => node.props?.blurEffect === undefined && node.props?.largeStyle?.backgroundColor === 'transparent',
      ),
    )
    assert.equal(find(tree, 'StackScreen').props.options.scrollEdgeEffects.top, 'soft')
  }
})

test('native scroll-edge surfaces use the screen background and preserve list layout styles', () => {
  const screen = load('components/Screen.tsx', 'ios', { '@legendapp/list/react-native': { LegendList: 'LegendList' } })
  const list = screen.PageLegendList({ data: [], style: { flex: 1 } })
  const view = find(list, 'LegendList')
  assert.equal(view.props.style[0].backgroundColor, 'page')
  assert.equal(view.props.style[1].flex, 1)
  // Rows keep their own state (an open diff, a swipe) unless a list opts into reusing them.
  assert.equal(view.props.recycleItems, false)
})

test('the project picker uses the centered native title and menu actions preserve icons', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const centered = screen.Header({ title: 'Choose a repository', align: 'center' })
  assert.equal(find(centered, 'StackScreen').props.options.headerTransparent, false)
  assert.ok(!nodes(centered).some((node) => node.type === 'ToolbarView'))
  assert.ok(nodes(centered).some((node) => node.props?.children === 'Choose a repository'))
  const menu = require('react/jsx-runtime').jsx(screen.HeaderMenu, {
    label: 'Actions',
    onPress() {},
    actions: [{ label: 'Usage', icon: 'chart.bar', onPress() {} }],
  })
  const tree = screen.Header({ title: 'Thread', right: menu })
  assert.equal(find(tree, 'ToolbarMenuAction').props.icon, 'chart.bar')
})

test('a submenu of the native menu is one row, with its parts set apart inside it', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const submenu = { title: 'Open', icon: 'square.grid.2x2' }
  const action = (label, part) => ({ label, part, submenu, section: 'submenus', onPress() {} })
  const menu = (actions) =>
    screen.Header({
      title: 'Thread',
      right: require('react/jsx-runtime').jsx(screen.HeaderMenu, { label: 'Actions', onPress() {}, actions }),
    })
  const inside = (tree) => {
    const open = nodes(tree).find((node) => node.type === 'ToolbarMenu' && node.props.title === 'Open')
    return nodes(open)
      .filter((node) => node.type === 'ToolbarMenu' && node.props.inline)
      .map((part) => nodes(part).filter((node) => node.type === 'ToolbarMenuAction').length)
  }
  assert.deepEqual(inside(menu([action('Sources', 'a'), action('Browser', 'b'), action('Computer', 'b')])), [1, 2])
  // A single part needs no divider.
  assert.deepEqual(inside(menu([action('Browser', 'b'), action('Computer', 'b')])), [])
})

for (const accepted of [true, false]) {
  test(`composer empties at once on send and puts the words back only if the send is held (accepted: ${accepted})`, async () => {
    const hooks = hookHarness()
    let acknowledge,
      nativeClears = 0,
      cleared = 0
    const store = {
      selected: 'a',
      computers: [{ id: 'a', status: 'online' }],
      projects: [],
      chats: [],
      missingMethods: {},
      appPreferences: {},
      drafts: { 'a:chat:one': 'Do the work' },
      isOnline: () => true,
      mayUse: () => true,
      setDraft(key, value) {
        store.drafts[key] = value
      },
      clearComposerDraft() {
        cleared++
        return true
      },
    }
    const { Composer } = load('components/Composer.tsx', 'ios', {
      react: hooks.react,
      './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
      '@ramu/shared/chat/composerDraft': {
        composerDraft: (text) => ({ chips: [], segments: [{ kind: 'text', source: text }] }),
      },
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => ({ queue: 'Queue', steer: 'Steer' }) },
      './ComposerSuggest': { useComposerSuggest: () => ({ visible: false }) },
    })
    const render = () =>
      hooks.render(() =>
        Composer({
          computerId: 'a',
          draftKey: 'a:chat:one',
          running: true,
          model: { provider: 'claude-code', model: 'opus' },
          onModel() {},
          onSend: () =>
            new Promise((resolve) => {
              acknowledge = resolve
            }),
        }),
      )
    const tree = render()
    find(tree, 'TextInput').props.ref.current = {
      clear() {
        nativeClears++
      },
    }
    const steer = nodes(tree).find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Steer')
    assert.ok(steer)
    // The other way to send is offered by holding Send, not a second button beside it.
    assert.equal(typeof steer.props.onLongPress, 'function')
    assert.ok(!nodes(tree).some((node) => node.type === 'IconButton' && node.props.label === 'Queue'))
    assert.ok(!nodes(tree).some((node) => node.type === 'ThreadUsageChip'))
    steer.props.onPress()
    await settle()
    // As T3 Code does: the box and its saved draft empty the moment the message goes, before the host answers.
    assert.equal(nativeClears, 1)
    assert.equal(store.drafts['a:chat:one'], '')
    assert.equal(cleared, 1)
    render()
    acknowledge(accepted)
    await settle()
    // A send held back (a destination still being chosen) puts the words back in the box and its draft.
    if (!accepted) {
      assert.equal(store.drafts['a:chat:one'], 'Do the work')
      assert.ok(JSON.stringify(nodes(render()).map((node) => node.props?.children)).includes('Do the work'))
    } else assert.equal(store.drafts['a:chat:one'], '')
    hooks.dispose()
  })
}

test('a thread shows a Side questions pill only while it has one, and says when an answer there is unread', () => {
  const pill = (asides, seen) => {
    let opened = 0
    const { useAsideChip } = load('components/AsideNotice.tsx', 'ios', {
      '../runtime/store': {
        useStore: () => ({ language: 'en', drafts: { [asideMarks.asideSeenKey('a', 's')]: String(seen) } }),
      },
      '../runtime/useThreadAsides': { useThreadAsides: () => ({ asides }) },
    })
    const shown = pillOf(useAsideChip({ computerId: 'a', sessionId: 's' }, () => opened++))
    shown?.props.onPress()
    assert.equal(opened, shown ? 1 : 0)
    return shown?.props
  }
  const answered = [{ id: 'x', messages: [{ role: 'assistant', text: 'Yes', at: 100 }] }]
  assert.equal(pill([], 0), undefined)
  assert.deepEqual([pill(answered, 50).label, pill(answered, 50).emphasis], ['Side questions · new', true])
  assert.equal(pill(answered, 50).accessibilityLabel, 'Side questions, new answer')
  assert.deepEqual([pill(answered, 150).label, pill(answered, 150).emphasis], ['Side questions', false])
})

test('a steer is not counted as queued: it waits in the transcript, as on the desktop', () => {
  const hooks = hookHarness()
  const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => true }) },
    '../runtime/threadActivity': {
      mobileThreadActivity: () => ({
        model: { primary: 'queue', secondary: [], counts: { active: 0 } },
        requests: [],
        groups: [],
        helpers: [],
      }),
    },
  })
  const queue = [
    { id: 'q1', text: 'later', mode: 'queue' },
    { id: 's1', text: 'now', mode: 'steer' },
  ]
  const tree = hooks.render(() => ThreadActivity({ chat: { computerId: 'a', queue } }))
  const queuePill = nodes(tree).find((node) => node.type === 'ActivityPill' && node.props.label === 'Queued')
  assert.equal(queuePill?.props.count, 1)
  hooks.dispose()
})

test('mobile composer tools remain reachable in a horizontal row without a generic Working action', () => {
  const hooks = hookHarness()
  const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => true }) },
    '../runtime/threadActivity': {
      mobileThreadActivity: () => ({
        model: { primary: 'working', secondary: [], counts: { active: 0 } },
        requests: [],
        groups: [],
        helpers: [],
      }),
    },
  })
  let opened = ''
  const tree = hooks.render(() =>
    ThreadActivity({
      chat: { computerId: 'a', queue: [] },
      tools: [
        {
          key: 'browser',
          place: 'browser',
          label: 'Browser',
          icon: 'Globe',
          onPress: () => {
            opened = 'browser'
          },
        },
        { key: 'computer', place: 'screen', label: 'Computer', icon: 'Monitor', onPress() {} },
      ],
    }),
  )
  // A sideways row that shows when some of its pills are out of sight.
  assert.equal(find(tree, 'OverflowRow')?.props.accessibilityLabel, 'Thread activity')
  assert.ok(!nodes(tree).some((node) => node.props?.children === 'Working'))
  const browser = nodes(tree).find((node) => node.props?.label === 'Browser')
  browser.props.onPress()
  assert.equal(opened, 'browser')
  assert.ok(nodes(tree).some((node) => node.props?.label === 'Computer'))
  hooks.dispose()
})

test("a request chip opens the thread's approval sheet when it has one, else the requests in a sheet over the thread", () => {
  for (const found of [true, false]) {
    const hooks = hookHarness()
    const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
      react: hooks.react,
      '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => true }) },
      '@ramu/shared/chat/threadActivity': { goalActivityLabel: () => 'Goal' },
      '../runtime/threadActivity': {
        mobileThreadActivity: () => ({
          model: { primary: 'input', secondary: [], counts: { active: 0 } },
          requests: [{ id: 'r1', kind: 'permission' }],
          groups: [],
          helpers: [],
        }),
      },
    })
    let asked = 0
    const draw = () =>
      hooks.render(() =>
        ThreadActivity({
          chat: { computerId: 'a', queue: [] },
          onShowRequest: () => {
            asked++
            return found
          },
        }),
      )
    const pill = nodes(draw()).find((node) => node.props?.label === 'Approval needed')
    pill.props.onPress()
    assert.equal(asked, 1)
    assert.equal(find(draw(), 'Sheet').props.open, !found)
    // A drawer over the thread, not a screen that hides it.
    assert.equal(find(draw(), 'Sheet').props.presentation, 'sheet')
    hooks.dispose()
  }
})

test('a row of pills wider than the phone fades out at each end that has more, with no button over the pills', () => {
  const hooks = hookHarness()
  const { OverflowRow } = load('components/OverflowRow.tsx', 'ios', { react: hooks.react })
  const draw = () => hooks.render(() => OverflowRow({ accessibilityLabel: 'Thread activity', children: 'pills' }))
  const fades = (tree) =>
    nodes(tree)
      .filter((node) => /^row-fade-/.test(node.props?.testID ?? ''))
      .map((node) => {
        assert.equal(node.props.pointerEvents, 'none')
        return node.props.testID
      })
  let tree = draw()
  const row = find(tree, 'ScrollView')
  assert.equal(row.props.horizontal, true)
  row.props.onLayout({ nativeEvent: { layout: { width: 320 } } })
  row.props.onContentSizeChange(300)
  tree = draw()
  // Everything fits: no fade.
  assert.deepEqual(fades(tree), [])
  assert.equal(nodes(tree).filter((node) => node.type === 'Pressable').length, 0)
  find(tree, 'ScrollView').props.onContentSizeChange(700)
  tree = draw()
  assert.deepEqual(fades(tree), ['row-fade-after'])
  find(tree, 'ScrollView').props.onScroll({ nativeEvent: { contentOffset: { x: 380 } } })
  tree = draw()
  assert.deepEqual(fades(tree), ['row-fade-before'])
  hooks.dispose()
})

test('a thread says Connecting while its host is being reached, and Offline only once it did not answer', () => {
  for (const [status, label] of [
    ['connecting', 'Connecting…'],
    ['offline', 'Offline'],
  ]) {
    const hooks = hookHarness()
    const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
      react: hooks.react,
      '../runtime/store': {
        useStore: () => ({ language: 'en', isOnline: () => false, computers: [{ id: 'a', status }] }),
      },
      '@ramu/shared/chat/threadActivity': { goalActivityLabel: () => 'Goal' },
      '../runtime/threadActivity': {
        mobileThreadActivity: () => ({
          model: { primary: 'connection', secondary: [], counts: { active: 0 } },
          requests: [],
          groups: [],
          helpers: [],
        }),
      },
    })
    const tree = hooks.render(() => ThreadActivity({ chat: { computerId: 'a', queue: [] } }))
    assert.equal(find(tree, 'ActivityPill').props.label, label)
    hooks.dispose()
  }
})

test('the phone’s working time stops while its host is away and is right at once when it returns', async () => {
  const elapsedText = (ms) => `${ms / 1000}s`
  const hooks = hookHarness()
  const ticks = new Map()
  let online = true,
    now = 10_000,
    timer = 0
  const { WorkingLine } = load(
    'components/WorkingLine.tsx',
    'ios',
    {
      react: hooks.react,
      '@ramu/shared/chat/agentActivity': { elapsedText },
      '@ramu/shared/chat/helperPresentation': { holdsTurn: () => false },
      '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => online }) },
      '../runtime/threadActivity': { mobileThreadActivity: () => ({ helpers: [] }) },
      './Motion': { Shimmer: 'Shimmer' },
    },
    {
      Date: { now: () => now },
      setInterval: (run) => (ticks.set(++timer, run), timer),
      clearInterval: (id) => ticks.delete(id),
    },
  )
  const chat = { computerId: 'a', status: 'running', turnStartedAt: 1000, activityLabel: 'Working' }
  const shown = () => {
    const render = () => hooks.render(() => WorkingLine({ chat, inline: true }))
    render()
    return find(render(), 'Shimmer')?.props.children
  }
  assert.equal(shown(), `Working for ${elapsedText(9000)}`)
  assert.equal(ticks.size, 1)
  online = false
  assert.equal(shown(), 'Last known · Working')
  assert.equal(ticks.size, 0)
  now = 71_000
  online = true
  assert.equal(shown(), `Working for ${elapsedText(70_000)}`)
  assert.equal(ticks.size, 1)
  hooks.dispose()
})

test('the phone’s line at the end of a running chat says what the desktop’s does in every state', () => {
  const hooks = hookHarness()
  let online = true,
    helpers = []
  const { WorkingLine } = load(
    'components/WorkingLine.tsx',
    'ios',
    {
      react: hooks.react,
      '@ramu/shared/chat/agentActivity': { elapsedText: () => '2h 05m' },
      '@ramu/shared/chat/helperPresentation': { holdsTurn: () => true },
      '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => online }) },
      '../runtime/threadActivity': { mobileThreadActivity: () => ({ helpers }) },
      './Motion': { Shimmer: 'Shimmer' },
    },
    { setInterval: () => 1, clearInterval() {} },
  )
  const running = { computerId: 'a', status: 'running', turnStartedAt: 1000, activityLabel: 'Working', items: [] }
  const goal = { ...running, goal: { status: 'active' } }
  // Whether the counting row at the top of the turn is on screen.
  const line = (chat, seen, props) => {
    const clock = { rows: { has: () => seen, subscribe: () => () => {} }, id: 'top' }
    const render = () => hooks.render(() => WorkingLine({ chat, inline: true, clock, ...props }))
    render()
    return find(render(), 'Shimmer')?.props.children
  }
  // The top says so already: one working line, not two.
  assert.equal(line(running, true), undefined)
  assert.equal(line(running, false), 'Working for 2h 05m')
  assert.equal(line(goal, true), undefined)
  assert.equal(line(goal, false), 'Working on goal for 2h 05m')
  assert.equal(line({ ...goal, thinking: true }, true), 'Thinking')
  assert.equal(line({ ...running, compacting: true }, true), 'Compacting context…')
  assert.equal(line({ ...running, compacting: true }, false), 'Compacting context… · 2h 05m')
  assert.equal(line({ ...running, activityLabel: 'Starting…' }, true), 'Starting…')
  assert.equal(line({ ...running, status: 'idle' }, true, { sending: true }), 'Sending…')
  // The host has the message and has not reported the turn yet.
  assert.equal(line({ ...running, status: 'idle' }, true, { starting: true }), undefined)
  const hidden = {
    ...goal,
    call: { id: 'c', words: 'Run tests', icon: 'terminal' },
    items: [{ kind: 'thinking', id: 't' }],
  }
  assert.equal(line(hidden, true, { callShown: true }), 'Run tests')
  assert.equal(line(hidden, false, { callShown: true }), 'Run tests · 2h 05m')
  // With the steps open their rows name the call and the thought.
  const onPage = { has: (id) => id === 'c' || id === 'thinking:t', subscribe: () => () => {} }
  const open = { callShown: true, shownSteps: onPage, steps: { open: true, toggle() {} } }
  assert.equal(line({ ...hidden, thinking: true }, true, open), undefined)
  assert.equal(line({ ...hidden, thinking: true }, false, open), 'Working on goal for 2h 05m')
  // A row that is not on the page leaves the words here, and so does one above a message sent since.
  assert.equal(line({ ...hidden, call: { ...hidden.call, id: 'later' } }, true, open), 'Run tests')
  assert.equal(line({ ...hidden, messageLast: true }, true, open), 'Run tests')
  assert.equal(line({ ...goal, messageLast: true }, true, open), 'Working on goal')
  const screen = { ...running, hold: { kind: 'screen', position: 1 } }
  assert.match(line(screen, false), /screen/i)
  const commands = [
    { name: 'pnpm test', taskType: 'local_bash' },
    { name: 'pnpm build', taskType: 'local_bash' },
  ]
  assert.equal(line({ ...running, status: 'idle', awaited: commands }, true), 'Running 2 commands')
  helpers = [{ name: 'Explore' }]
  assert.equal(line({ ...running, status: 'idle' }, false), 'Waiting on Explore · 2h 05m')
  helpers = []
  // Waiting for an answer: the request's own card is at the end.
  assert.equal(line({ ...running, status: 'needs-input' }, false), undefined)
  online = false
  assert.equal(line(goal, true), undefined)
  assert.equal(line(goal, false), 'Last known · Working on goal')
  hooks.dispose()
})

test('each activity keeps its own pill, and only past four does the rest gather under one “N more” pill', () => {
  const hooks = hookHarness()
  const render = (secondary) => {
    const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
      react: hooks.react,
      '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => true }) },
      '@ramu/shared/chat/helperPresentation': { ...helperPresentation, helperActive: () => false },
      '@ramu/shared/chat/threadActivity': { goalActivityLabel: () => 'Goal' },
      '../runtime/threadActivity': {
        mobileThreadActivity: () => ({
          model: { primary: 'working', secondary, counts: { active: 0 } },
          requests: [],
          groups: [],
          helpers: [],
        }),
      },
    })
    const tree = hooks.render(() =>
      ThreadActivity({ chat: { computerId: 'a', queue: [{ text: 'next' }], goal: { objective: 'Ship' } } }),
    )
    return nodes(tree)
      .filter((node) => node.type === 'ActivityPill')
      .map((node) => node.props.label)
  }
  assert.deepEqual(render(['goal', 'queue']), ['Goal', 'Queued'])
  // The desktop's order, whatever order the activity arrives in: what waits on a limit and the goal first, the queue last.
  assert.deepEqual(render(['queue', 'provider', 'goal']), ['Waiting for limit reset', 'Goal', 'Queued'])
  const many = render(['goal', 'queue', 'connection', 'provider', 'input'])
  assert.equal(many.length, 4)
  assert.equal(many.at(-1), '2 more')
  hooks.dispose()
})

test('“N more” opens every chip folded behind it, a tool in its own place once the list has gone', () => {
  const hooks = hookHarness()
  const opened = []
  const tool = (key, place) => ({ key, place, label: key, icon: 'Icon', onPress: () => opened.push(key) })
  const waiting = { id: 'w', name: 'Working', status: 'running' }
  const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => true }) },
    '@ramu/shared/chat/threadActivity': { goalActivityLabel: () => 'Goal' },
    '../runtime/threadActivity': {
      mobileThreadActivity: () => ({
        model: { primary: 'input', secondary: ['goal', 'helpers', 'queue'], counts: { active: 1 } },
        requests: [{ kind: 'question' }],
        groups: [{ kind: 'agents', id: 'g', agents: [waiting] }],
        helpers: [waiting],
      }),
    },
  })
  const render = () =>
    hooks.render(() =>
      ThreadActivity({
        chat: { computerId: 'a', queue: [{ id: 'q', text: 'next' }], goal: { objective: 'Ship' } },
        tools: [tool('Running', 'running'), tool('Browser', 'browser')],
      }),
    )
  const pills = () => nodes(render()).filter((node) => node.type === 'ActivityPill')
  const more = () => pills().at(-1)
  assert.deepEqual(
    pills().map((pill) => pill.props.label),
    ['Questions', 'Goal', 'Agents', '3 more'],
  )
  assert.equal(more().props.accessibilityLabel, '3 more, Browser, Running, Queued')
  const row = (label) => nodes(render()).find((node) => node.type === 'ActivityRow' && node.props.title === label)
  const sheet = () => nodes(render()).find((node) => node.type === 'Sheet').props
  for (const label of ['Browser', 'Running']) {
    more().props.onPress()
    row(label).props.onPress()
    assert.equal(sheet().open, false, `the list goes before ${label} opens`)
  }
  assert.deepEqual(opened, ['Browser', 'Running'])
  // The row's own kinds open in the same sheet, with a way back to the list.
  more().props.onPress()
  row('Queued').props.onPress()
  assert.equal(sheet().title, 'Queued messages')
  sheet().onBack()
  assert.ok(row('Queued'))
  hooks.dispose()
})

test('the details sheet lists the thread’s parts in the summary’s order and leaves out the empty ones', async () => {
  const older = async (_host, method) => {
    throw new Error(`Unknown method ${method}`)
  }
  const page = (id, sessionId = 's') => ({ id, title: `Page ${id}`, icon: '📦', sessionId, changedAt: Number(id) })
  const newer = async (_host, method) =>
    method === 'artifacts.list' ? [page('1'), page('2', 'other'), page('3')] : { connectors: ['Linear'], skills: [] }
  const draw = async (chat, invoke, { changes = null, led = { threads: [], sections: [] } } = {}) => {
    const store = {
      drafts: {},
      doneBases: {},
      projects: [],
      isOnline: () => true,
      subscribe: () => () => {},
      invoke: async (host, method, ...args) => {
        // A host on 1.1.0, which reads no such page.
        if (method.startsWith('work.')) throw new Error(`Unknown method ${method}`)
        const answer = await invoke(host, method, ...args)
        if (Array.isArray(answer) || answer.added) return answer
        return { 'routines.list': [], 'agent.files': { added: [], sessions: {} } }[method] ?? answer
      },
    }
    // One getter, as the real store's is.
    const latest = () => store
    const readSources = load('runtime/useThreadSources.ts', 'ios', {
      react: summaryModules.react,
      './store': { useLatestStore: () => latest, useStoreValue: (select) => select(store) },
    })
    const { ThreadSummaryGroups, SummaryThreadsGroup } = load('components/ThreadSummaryGroups.tsx', 'ios', {
      './SheetOptions': { SheetGroup: 'SheetGroup', FoldingGroup: 'FoldingGroup', SheetOption: 'SheetOption' },
      '../runtime/store': { useStore: () => store },
      '../runtime/useThreadSources': readSources,
      '../runtime/threadChanges': { useThreadChanges: () => changes },
      '../runtime/threadActivity': {
        everyAgent: (thread) => thread.items.flatMap((item) => (item.kind === 'agents' ? item.agents : [])),
      },
      './StartedCounts': { SummaryLine: 'SummaryLine', useLedThreads: () => led },
      './ThreadRowState': {},
      '@ramu/shared/chat/threadBoard': sharedModule('chat/threadBoard'),
      '@ramu/shared/chat/threadDone': sharedModule('chat/threadDone'),
      '../runtime/types': { STANDALONE: 'no-project' },
      ...summaryModules,
    })
    const { WorkContentsGroups } = load('components/WorkContentsGroups.tsx', 'ios', {
      './SheetOptions': { SheetGroup: 'SheetGroup', FoldingGroup: 'FoldingGroup', SheetOption: 'SheetOption' },
      './PullRequestParts': { PullRequestFoot: 'PullRequestFoot' },
      'expo-router': { useRouter: () => ({ push: (to) => went.push(to) }) },
      '../runtime/store': {
        useLatestStore: () => latest,
        useStoreFields: (select) => select({ ...store, chats: [chat, ...(chat.threads ?? [])], language: 'en' }),
      },
      '../runtime/useWorkContents': load('runtime/useWorkContents.ts', 'ios', {
        react: summaryModules.react,
        './store': {
          useLatestStore: () => latest,
          useStoreFields: (select) =>
            select({ ...store, computers: [{ id: 'a', status: 'online' }], chats: [chat, ...(chat.threads ?? [])] }),
        },
        './chatBoards': { chatBoard: () => ({ threads: chat.threads ?? [] }) },
      }),
      '../runtime/openPullRequest': { openPullRequestLink() {} },
      '../runtime/routineModel': { nextRunText: () => 'Tomorrow' },
      '@ramu/shared/chat/conversations': { isConversation: (thread) => !!thread.channel },
      ...summaryModules,
    })
    const each = []
    // Every group is a component of its own, so each gets its own hooks.
    const groups = ThreadSummaryGroups({
      chat,
      project: 'desk',
      branch: 'labels',
      threads: { type: SummaryThreadsGroup, props: { chat, onAll: () => went.push('threads') } },
      results: {
        type: WorkContentsGroups,
        props: { chat, onArtifact() {}, leave: (go) => go(), leaveToList: (go) => go() },
      },
      onSources: () => went.push('sources'),
    })
    for (const { props } of groups) {
      if (!props.children) continue
      const hooks = hookHarness()
      each.push({ hooks, element: props.children })
    }
    const shown = []
    for (const { hooks, element } of each) {
      Object.assign(summaryReact, hooks.react)
      const run = () => hooks.render(() => element.type(element.props))
      run()
      await settle()
      const tree = run()
      // What came of the work is several groups in one fragment.
      if (element.type === WorkContentsGroups)
        shown.push(...tree.props.children.filter(Boolean).map((group) => group.type(group.props)))
      else if (tree) shown.push(tree)
      hooks.dispose()
    }
    return shown
  }
  const went = []
  const summaryReact = {}
  const summaryModules = {
    react: new Proxy(
      { Fragment: 'Fragment' },
      { get: (target, key) => target[key] ?? ((...args) => summaryReact[key](...args)) },
    ),
    '@ramu/shared/chat/threadSummary': sharedModule('chat/threadSummary'),
    '@ramu/shared/chat/planSteps': sharedModule('chat/planSteps'),
    '@ramu/shared/pullRequestState': sharedModule('pullRequestState'),
  }
  const bare = { id: 'a:t', taskId: 't', computerId: 'a', sessionId: 's', items: [] }
  // Nothing to say, or a host too old to say it: no group, no line saying so.
  assert.deepEqual(await draw(bare, older), [])
  assert.deepEqual(
    await draw(bare, async (_host, method) => (method === 'artifacts.list' ? [] : { connectors: [], skills: [] })),
    [],
  )
  const full = {
    ...bare,
    items: [
      {
        kind: 'plan',
        entries: [
          { content: 'Find it', status: 'completed', priority: 'low' },
          { content: 'Run the tests', status: 'in_progress', priority: 'low' },
        ],
      },
      { kind: 'agents', agents: [{ status: 'running' }, { status: 'completed' }] },
    ],
    pullRequest: { number: 241, title: 'Tidy', url: 'u', state: 'open', draft: false, stage: 'checks-failing' },
  }
  const helper = { ...bare, id: 'a:c', taskId: 'c', title: 'Helper', projectId: 'p', status: 'running' }
  const led = { threads: [helper], sections: [{ group: 'working', threads: [helper] }] }
  const shown = await draw(full, newer, {
    changes: { added: 3, removed: 1 },
    led,
  })
  assert.deepEqual(
    shown.map((tree) => tree.props.title ?? tree.type),
    ['SheetGroup', 'Changes', 'Artifacts', 'Threads', 'SheetGroup', 'SheetGroup'],
  )
  // A thread's row is a component of its own.
  const rowTitles = (tree) =>
    nodes(tree).flatMap(({ type, props }) =>
      type === 'ViewAll'
        ? `View all ${props.total}`
        : type === 'SheetOption'
          ? props.title
          : (props?.chat?.title ?? []),
    )
  const titles = shown.map(rowTitles)
  // The pull request sits with its changes, and only this thread's artifacts are listed, latest first.
  assert.deepEqual(titles, [
    ['Run the tests'],
    ['desk · labels', '#241 Tidy'],
    ['Page 3', 'Page 1'],
    ['Helper'],
    ['View all 1 running · 2'],
    ['Linear'],
  ])
  // Its status goes under the title, which keeps the row's whole width.
  const pullRow = nodes(shown[1]).find((node) => node.props?.title === '#241 Tidy').props
  assert.equal(pullRow.trailing, undefined)
  assert.equal(pullRow.foot.props.state.key, 'checks-failed')

  // A chat lists what came of it and of its threads: pull requests, artifacts and routines. A host on 1.1.0 still
  // names the files added, which are not listed.
  const chat = {
    ...bare,
    channel: 'app',
    threads: [{ ...full, id: 'a:u', taskId: 'u', title: 'Labels', items: [] }],
  }
  const answers = {
    'artifacts.list': [page('1'), page('2', 'its'), page('3', 'other')],
    'agent.files': { added: [{ id: 'f', name: 'a.png', taskId: 't', at: 1 }], sessions: { s: 't', its: 'u' } },
    'routines.list': [
      { id: 'r', name: 'Nightly', state: 'active', sourceTaskId: 'u' },
      { id: 'q', name: 'Elsewhere', state: 'active', sourceTaskId: 'z' },
    ],
  }
  const asked = []
  const contents = await draw(chat, async (_host, method, ...args) => {
    asked.push([method, ...args])
    return answers[method] ?? { connectors: [], skills: [] }
  })
  assert.deepEqual(
    contents.map((group) => group.props.title).filter((title) => title && title !== 'Changes'),
    ['Pull requests', 'Artifacts', 'Routines'],
  )
  assert.equal(asked.find(([method]) => method === 'agent.files')[1].join(), 't,u')
  const names = contents
    .flatMap(nodes)
    .filter((node) => node.type === 'SheetOption')
    .map((node) => node.props.title)
  assert.deepEqual(names, ['#241 Tidy', 'Page 2', 'Page 1', 'Nightly'])

  // A project lists its pressing threads, three at most, how they all stand, and the way to every one.
  const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ ...helper, id: `a:${id}`, taskId: id, title: id }))
  const rests = { ...helper, id: 'a:z', taskId: 'z', title: 'z', status: 'idle' }
  const board = {
    threads: [...many, rests],
    sections: [
      { group: 'working', threads: many },
      { group: 'finished', threads: [rests] },
    ],
  }
  const group = (await draw(chat, older, { led: board })).find((tree) => tree.props.title === 'Threads')
  assert.deepEqual(rowTitles(group), ['a', 'b', 'c', 'View all 7'])
  assert.equal(group.props.right.props.parts[0].text, '{0} working')
  went.length = 0
  nodes(group)
    .find((node) => node.type === 'ViewAll')
    .props.onPress()
  assert.deepEqual(went, ['threads'])

  // Each list shows three at most and never unfolds: past that, one row says how many there are and opens its page.
  const groupOf = (trees, title) => trees.find((tree) => tree.props.title === title)
  const limited = async (count) => {
    const ids = Array.from({ length: count }, (_, index) => `${index + 1}`)
    const made = {
      ...bare,
      channel: 'app',
      projectId: 'no-project',
      threads: ids.map((id) => ({
        ...bare,
        id: `a:t${id}`,
        taskId: `t${id}`,
        title: `Thread ${id}`,
        pullRequest: { number: Number(id), title: 'Change', url: `u${id}`, state: 'open', draft: false },
      })),
    }
    return draw(
      made,
      async (_host, method) =>
        ({
          'artifacts.list': ids.map((id) => page(id)),
          'routines.list': ids.map((id) => ({ id, name: `Routine ${id}`, state: 'active', sourceTaskId: 't1' })),
        })[method] ?? { connectors: ids.slice(1).map((id) => `Tool ${id}`), skills: ['review'] },
      { changes: { added: 0, removed: 0 } },
    )
  }
  for (const count of [2, 3, 4]) {
    const trees = await limited(count)
    assert.equal(groupOf(trees, 'Changes'), undefined, 'a project with no code folder has no changes to name')
    for (const [title, to] of [
      ['Pull requests', 'pulls'],
      ['Artifacts', 'artifacts'],
      ['Routines', 'routines'],
    ]) {
      const list = groupOf(trees, title)
      const rows = nodes(list).filter((node) => node.type === 'SheetOption')
      const all = nodes(list).find((node) => node.type === 'ViewAll')
      assert.equal(rows.length, Math.min(count, 3), title)
      assert.equal(all?.props.total, count > 3 ? '4' : undefined, title)
      went.length = 0
      all?.props.onPress()
      if (all) assert.equal(went[0].params?.kind ?? went[0], to)
    }
    // What it drew on is one line, which opens its page.
    const sources = trees.flatMap(nodes).find((node) => node.props?.help === 'Sources')
    assert.equal(sources.props.title, ['Tool 2, Skills', 'Tool 2, Tool 3 +1', 'Tool 2, Tool 3 +2'][count - 2])
    went.length = 0
    sources.props.onPress()
    assert.deepEqual(went, ['sources'])
    // A row says where its pull request stands, not which thread it is from.
    const pulls = nodes(groupOf(trees, 'Pull requests')).filter((node) => node.props?.foot)
    assert.equal(pulls.length, Math.min(count, 3))
    for (const row of pulls) assert.deepEqual(Object.keys(row.props.foot.props), ['state'])
  }
})

test('a project’s Context and a thread’s sources past the first few open on a page with a search', () => {
  const entry = (name, more) => ({ kind: 'repository', repository: { id: name, name }, ...more })
  const names = (count) => Array.from({ length: count }, (_, index) => entry(`repo-${index + 1}`))
  const went = []
  const chat = {
    id: 'a:plan',
    taskId: 'plan',
    computerId: 'a',
    sessionId: 's',
    title: 'Plan',
    channel: 'app',
    projectId: 'no-project',
    contextItems: 1,
  }
  const rowModule = (hooks) =>
    load('components/ContextEntryRow.tsx', 'ios', {
      react: hooks.react,
      './SheetOptions': { SheetOption: 'SheetOption' },
      '@ramu/shared/workspace/repositoryGroups': sharedModule('workspace/repositoryGroups'),
    })
  for (const count of [2, 3, 4]) {
    const hooks = hookHarness()
    const { ProjectPlaceGroups } = load('components/ProjectPlace.tsx', 'ios', {
      react: hooks.react,
      'expo-router': { useRouter: () => ({ push: (to) => went.push(to) }), useFocusEffect() {} },
      '../runtime/store': { useLatestStore: () => () => ({}), useStoreValue: () => false, useStore: () => ({}) },
      '../runtime/useProjectContext': {
        useProjectContext: () => ({ entries: names(count), add: undefined, adding: false }),
      },
      './ContextEntryRow': { ...rowModule(hooks), ContextEntryRow: 'ContextEntryRow' },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '@ramu/shared/chat/threadSummary': sharedModule('chat/threadSummary'),
    })
    const tree = hooks.render(() =>
      ProjectPlaceGroups({
        chat,
        open: false,
        onContext: () => went.push('edit'),
        leave: (go) => go(),
        leaveToList: (go) => (went.push('list'), go()),
      }),
    )
    const list = nodes(tree).find((node) => node.props?.title === 'Context')
    assert.equal(nodes(list).filter((node) => node.type === 'ContextEntryRow').length, Math.min(count, 3))
    const all = nodes(list).find((node) => node.type === 'ViewAll')
    assert.equal(all?.props.total, count > 3 ? '4' : undefined)
    all?.props.onPress()
    if (count === 2) {
      nodes(list)
        .find((node) => node.props?.title === 'Edit context')
        .props.onPress()
      assert.equal(went.pop(), 'edit')
    }
    hooks.dispose()
  }
  assert.deepEqual(JSON.parse(JSON.stringify(went)), [
    'list',
    { pathname: '/chat/[id]/work', params: { id: 'a:plan', kind: 'repositories' } },
  ])

  // One only the threads used says so and can be added; a viewer or an older host gets no button.
  const added = []
  const { ContextEntryRow } = rowModule(hookHarness())
  const used = (add) => ContextEntryRow({ entry: entry('api', { used: true }), add, adding: false }).props
  assert.equal(used().help, 'Used by threads')
  assert.equal(used().trailing, undefined)
  used((id) => added.push(id)).trailing.props.onPress()
  assert.deepEqual(added, ['api'])
  assert.equal(ContextEntryRow({ entry: entry('api'), add() {}, adding: false }).props.trailing, undefined)

  went.length = 0
  for (const [kind, title, drawn, query] of [
    [
      'repositories',
      'Context',
      ['repo-1', 'repo-2', 'repo-3', 'repo-4', 'repo-5', 'repo-6', 'repo-7', 'repo-8'],
      'repo-4',
    ],
    ['sources', 'Sources', ['Linear', 'Slack', 'Sentry', 'Figma', 'Notion', 'review', 'deploy', 'design'], 'slack'],
  ]) {
    const hooks = hookHarness()
    let view
    const store = { chats: [chat], computers: [{ id: 'a', status: 'online' }], projects: [] }
    const { default: ChatWorkScreen } = load('app/chat/[id]/work.tsx', 'ios', {
      react: hooks.react,
      'expo-router': {
        useLocalSearchParams: () => ({ id: 'a:plan', kind }),
        useRouter: () => ({ push: (to) => went.push(to) }),
      },
      '../../../runtime/store': {
        useStoreFields: (select) => select(store),
        useStoreValue: (select) => select(store),
        useLatestStore: () => () => store,
      },
      '@ramu/shared/listView': sharedModule('listView'),
      '../../../runtime/keptState': { useKeptState: (_key, initial) => [view ?? initial, (next) => (view = next)] },
      '../../../runtime/useProjectContext': {
        useProjectContext: () => ({ entries: drawn.map((name) => entry(name)), adding: false }),
      },
      '../../../components/ContextEntryRow': rowModule(hooks),
      '@ramu/shared/workspace/repositoryGroups': sharedModule('workspace/repositoryGroups'),
      '../../../runtime/useThreadSources': {
        useThreadSources: () => drawn.map((name) => ({ kind: 'connector', name })),
      },
      '../../../components/SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '../../../components/McpStatusSheet': { McpStatusSheet: 'McpStatusSheet' },
      '../../../components/ListTools': { ListTools: 'ListTools' },
      '../../../components/NeedsYouParts': { Nothing: 'Nothing' },
    })
    const render = () =>
      hooks.render(() => {
        const screen = ChatWorkScreen()
        assert.equal(nodes(screen).find((node) => node.props?.title).props.title, title)
        const { type, props } = nodes(screen).find((node) => node.props?.chat)
        const list = type(props)
        const named = list.type(list.props)
        return nodes(named.type(named.props)).find((node) => node.props?.data)
      })
    const shown = () => {
      const { data, renderItem } = render().props
      return Array.from(data, (item) => {
        const row = nodes(renderItem({ item })).find((node) => node.type === 'SheetOption' || node.props?.entry)
        return row.type === 'SheetOption' ? row.props : row.type(row.props).props
      })
    }
    assert.deepEqual(
      shown().map((row) => row.title),
      drawn,
    )
    // The MCP servers' status, sign in and Reconnect are above the sources, and nowhere on a repository list.
    const connections = nodes(render().props.ListHeaderComponent).find((node) => node.props?.sessionId)
    assert.equal(connections?.props.sessionId, kind === 'sources' ? 's' : undefined)
    if (connections) {
      const draw = () => hooks.render(() => connections.type(connections.props))
      const sheet = () => nodes(draw()).find((node) => node.type === 'McpStatusSheet').props
      assert.equal(sheet().open, false)
      nodes(draw())
        .find((node) => node.props?.title === 'MCP servers')
        .props.onPress()
      assert.equal(sheet().open, true)
    }
    if (kind === 'repositories') {
      shown()[1].onPress()
      assert.deepEqual(JSON.parse(JSON.stringify(went)), [
        { pathname: '/explorer', params: { computer: 'a', ctx: 'project:repo-2' } },
      ])
    }
    view = { query }
    assert.deepEqual(
      shown().map((row) => row.title.toLowerCase()),
      [query],
    )
    view = { query: 'nowhere' }
    assert.equal(shown().length, 0)
    assert.equal(render().props.ListEmptyComponent.type, 'Nothing')
    hooks.dispose()
  }
})

test('a project’s pull requests, artifacts and routines open on a page of their own with search, filters and the next page', async () => {
  const hooks = hookHarness()
  const pushed = []
  const asked = []
  const pull = (number) => ({
    pullRequest: {
      url: `https://github.com/acme/api/pull/${number}`,
      number,
      title: `Change ${number}`,
      state: 'merged',
    },
    threadId: `t${number}`,
    threadTitle: `Thread ${number}`,
    updatedAt: 100 - number,
  })
  const all = Array.from({ length: 9 }, (_, index) => pull(index))
  const store = {
    chats: [{ id: 'a:plan', taskId: 'plan', computerId: 'a', title: 'Plan', channel: { id: 'x' }, items: [] }],
    projects: [],
    computers: [{ id: 'a', name: 'A', status: 'online' }],
    subscribe: () => () => {},
    invoke: async (_host, method, _scope, filter, cursor) => {
      if (method !== 'work.pullRequests')
        return method.startsWith('routines') || method === 'work.routines'
          ? []
          : { items: [], next: null, total: 0, values: { pinned: false, kinds: [] } }
      asked.push([filter.state ?? '', cursor])
      const items = filter.state === 'open' ? [] : cursor ? all.slice(6) : all.slice(0, 6)
      return {
        items,
        next: cursor || !items.length ? null : { at: 95, id: items.at(-1).pullRequest.url, cursor: 'c' },
        total: 9,
        values: { states: ['open', 'merged'], checks: [], repositories: ['acme/api'] },
      }
    },
  }
  // One getter, as the real store's is.
  const latest = () => store
  const kept = {}
  const given = {
    react: hooks.react,
    'expo-router': {
      useLocalSearchParams: () => ({ id: 'a:plan', kind: 'pulls' }),
      useRouter: () => ({ push: (to) => pushed.push(to) }),
    },
    '../../../runtime/store': { useStoreFields: (select) => select(store), useLatestStore: () => latest },
    '../../../runtime/useWorkContents': load('runtime/useWorkContents.ts', 'ios', {
      react: hooks.react,
      './store': { useStoreFields: (select) => select(store), useLatestStore: () => latest },
      './chatBoards': { chatBoard: () => ({ threads: [] }) },
    }),
    '../../../runtime/keptState': {
      useKeptState: (key, initial) => [kept[key] ?? initial, (next) => (kept[key] = next)],
    },
    '../../../runtime/openPullRequest': {
      openPullRequestLink: (_store, _router, host, url) => pushed.push([host, url]),
    },
    '../../../components/ListTools': { ListTools: 'ListTools' },
    '../../../components/LoadMoreRow': { LoadMoreRow: 'LoadMoreRow' },
    '../../../components/NeedsYouParts': { Nothing: 'Nothing' },
    '@ramu/shared/pullRequestState': sharedModule('pullRequestState'),
  }
  const { default: ChatWorkScreen } = load('app/chat/[id]/work.tsx', 'ios', given)
  // The screen, then the one list it draws, as one component.
  const draw = () =>
    hooks.render(() => {
      const screen = ChatWorkScreen()
      const made = nodes(screen).find((node) => node.props?.kind)
      const { type, props } = made.type(made.props)
      const list = type(props)
      return list.type(list.props)
    })
  draw()
  for (let turn = 0; turn < 5; turn++) {
    await new Promise((done) => setTimeout(done))
    draw()
  }
  const shown = () => draw().props.data.map((row) => row.pullRequest.number)
  assert.deepEqual([...shown()], [0, 1, 2, 3, 4, 5])
  // Under its title a row has its repository and number, without the thread it came from.
  const words = nodes(draw().props.renderItem({ item: draw().props.data[0] })).map((node) => node.props?.children)
  assert.ok(words.includes('acme/api #0'), JSON.stringify(words))
  assert.ok(!words.some((text) => typeof text === 'string' && text.includes('Thread 0')))
  const tools = () => nodes(draw().props.ListHeaderComponent).find((node) => node.type === 'ListTools').props
  assert.deepEqual([...tools().filters.map(({ key }) => key)], ['state'])
  const more = () => draw().props.ListFooterComponent.props
  assert.equal(more().label, 'Load more pull requests')
  more().onLoadMore()
  for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done))
  assert.deepEqual([...shown()], [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(more().more, false)
  // Choosing a filter starts again from the first page on the host.
  tools().onChange('state', 'open')
  draw()
  for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done))
  assert.deepEqual(asked.at(-1), ['open', null])
  assert.deepEqual([...shown()], [])
  assert.equal(draw().props.ListEmptyComponent.props.title, 'No pull requests match these filters')
  tools().onClear()
  draw()
  for (let turn = 0; turn < 5; turn++) await new Promise((done) => setTimeout(done))
  assert.equal(shown().length, 6)
  hooks.dispose()
})

test('the agents pill counts agents at work and its card lists a long history as the desktop does', () => {
  const hooks = hookHarness()
  const alerts = []
  const stopped = []
  const finished = Array.from({ length: 7 }, (_, index) => ({
    id: `d${index}`,
    name: `Done ${index}`,
    status: 'completed',
    endedAt: index,
  }))
  const working = { id: 'w', name: 'Working', status: 'running', canStop: true }
  const chat = { id: 'chat', computerId: 'a', sessionId: 's', queue: [] }
  const store = {
    language: 'en',
    isOnline: () => true,
    computers: [{ id: 'a', status: 'online', access: 'owner' }],
    invoke: async (...args) => void stopped.push(args),
  }
  const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '@ramu/shared/chat/threadActivity': { goalActivityLabel: () => 'Goal' },
    '../runtime/threadActivity': {
      mobileThreadActivity: () => ({
        model: { primary: 'helpers', secondary: [], counts: { active: 1 } },
        requests: [],
        groups: [{ kind: 'agents', id: 'g', agents: [...finished, working] }],
        helpers: [working],
      }),
    },
  })
  let tree = hooks.render(() => ThreadActivity({ chat }))
  const pill = find(tree, 'ActivityPill')
  // Agents at work are live work, as the desktop's chip: its name and the green dot, no count.
  assert.equal(pill.props.label, 'Agents')
  assert.equal(pill.props.state, 'live')
  assert.equal(pill.props.count, undefined)
  pill.props.onPress()
  tree = hooks.render(() => ThreadActivity({ chat }))
  const listed = nodes(tree).find((node) => node.props?.agents && node.props.chat === chat).props.agents
  assert.equal(listed.length, 8)
  // The card itself: at work first with Stop, the five newest finished, the rest folded under Earlier agents.
  hooks.dispose()
  const card = hookHarness()
  const { HelperRoster } = load('components/Helpers.tsx', 'ios', {
    react: { ...card.react, createContext: require('react').createContext, useContext: () => null },
    './ui': { Card: 'Card', Divider: 'Divider', T: 'T', tap() {}, iconRowDivider: () => ({}) },
    '../runtime/store': { useStore: () => store },
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
  })
  const draw = () => card.render(() => HelperRoster({ agents: listed, chat }))
  const names = (node) =>
    nodes(node)
      .filter((child) => child.props?.helper)
      .map((child) => child.props.helper.name)
  let roster = draw()
  assert.deepEqual(names(roster), ['Working', 'Done 6', 'Done 5', 'Done 4', 'Done 3', 'Done 2'])
  const earlier = nodes(roster).find((node) => node.props?.accessibilityState?.expanded === false)
  assert.ok(nodes(earlier).some((node) => node.props?.children === 'Earlier agents (2)'))
  earlier.props.onPress()
  roster = draw()
  assert.deepEqual(names(roster).slice(-2), ['Done 1', 'Done 0'])
  nodes(roster)
    .find((node) => node.props?.accessibilityLabel === 'Stop Working')
    .props.onPress()
  alerts[0][2].find((button) => button.style === 'destructive').onPress()
  assert.deepEqual(stopped, [['a', 'agent.stopTask', 's', 'w']])
  card.dispose()
})

test('several agents in the transcript start as one closed line, and a finished one shows its report', () => {
  const card = hookHarness()
  const chat = { id: 'chat-many', computerId: 'a', sessionId: 's', queue: [], items: [] }
  const store = { language: 'en', isOnline: () => true, computers: [{ id: 'a', status: 'online', access: 'owner' }] }
  const { Helpers } = load('components/Helpers.tsx', 'ios', {
    react: { ...card.react, createContext: require('react').createContext, useContext: () => null },
    './TranscriptRow': { TranscriptRow: 'TranscriptRow', useFirstLine: () => ({ words: 20, beside: 20 }) },
    './ui': { Card: 'Card', Divider: 'Divider', T: 'T', tap() {}, iconRowDivider: () => ({}) },
    '@ramu/shared/chat/threadCard': { helperRunsOn: () => null, sharedRunsOn: () => null },
    '../runtime/store': { useStore: () => store },
  })
  const agents = [
    { id: 'a', name: 'Check the tests', status: 'running' },
    { id: 'b', name: 'Read the docs', status: 'running' },
    {
      id: 'c',
      name: 'Find the bug',
      status: 'completed',
      summary: '**Found it:** a stale cache.\n\nMore detail.',
      startedAt: 1_000,
      endedAt: 50_000,
    },
  ]
  const item = { kind: 'agents', id: 'g', agents }
  const draw = () => card.render(() => Helpers({ item, chat }))
  const group = draw()
  assert.equal(group.type, 'TranscriptRow')
  assert.equal(group.props.startsOpen, false)
  assert.equal(group.props.note, '2 active · 1 completed')
  assert.equal(group.props.ongoing, true)
  const tree = group.props.children
  // A finished agent's row reads the first line of its report and how long it ran, without a Sub-agent badge.
  const finished = nodes(tree).find((node) => node.props?.helper?.name === 'Find the bug')
  const row = card.render(() => finished.type(finished.props))
  assert.equal(row.props.accessibilityLabel, 'Find the bug, Completed, Found it: a stale cache., 49s')
  // The model and effort it ran on lead that line when its provider said them.
  const named = card.render(() =>
    finished.type({
      ...finished.props,
      helper: { ...finished.props.helper, model: 'claude-opus-5-5', effort: 'high' },
    }),
  )
  assert.equal(
    named.props.accessibilityLabel,
    'Find the bug, Completed, Found it: a stale cache., Opus 5.5 · High, 49s',
  )
  card.dispose()
})

test('a transcript row opens in place, keeps that choice when the list reuses it, and always shows its line', () => {
  const hooks = hookHarness()
  const chat = new openFolds.OpenMemory()
  const { TranscriptRow } = load('components/TranscriptRow.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useContext: () => chat },
    './Motion': { Collapse: 'Collapse', Disclosure: 'Disclosure' },
    './ui': { T: 'T', tap() {}, paletteTone: (tone) => tone },
  })
  const props = {
    label: 'Fix it, Failed',
    title: 'Fix it',
    state: { text: 'Failed', tone: 'bad' },
    line: { text: 'The disk is full.', tone: 'bad' },
    children: 'the report',
  }
  const draw = (more) => hooks.render(() => TranscriptRow({ ...props, ...more }))
  const row = (tree) => nodes(tree).find((node) => node.props?.accessibilityLabel === 'Fix it, Failed')
  const open = (tree) => row(tree).props.accessibilityState.expanded
  const first = draw({ memoryKey: 'row-one' })
  assert.equal(open(first), false)
  assert.ok(nodes(first).some((node) => node.props?.children === 'The disk is full.'))
  row(first).props.onPress()
  assert.equal(open(draw({ memoryKey: 'row-one' })), true)
  assert.equal(open(draw({ memoryKey: 'row-two' })), false)
  assert.equal(open(draw({ memoryKey: 'row-one' })), true)
  // Pressed, the fill covers the row's line and buttons with its title, and opened it does not.
  const block = (tree) =>
    nodes(tree).find((node) => node.props?.style?.borderRadius && node.props.style.marginHorizontal)
  row(draw({ memoryKey: 'row-three', actions: 'Open' })).props.onPressIn()
  const held = block(draw({ memoryKey: 'row-three', actions: 'Open' }))
  assert.ok(held.props.style.backgroundColor)
  assert.ok(nodes(held).some((node) => node.props?.children === 'The disk is full.'))
  row(draw({ memoryKey: 'row-three' })).props.onPressOut()
  assert.equal(block(draw({ memoryKey: 'row-three' })).props.style.backgroundColor, undefined)
  // Only what waits on the person has a surface.
  assert.equal(draw({}).props.style, undefined)
  assert.ok(draw({ asks: true }).props.style.backgroundColor)
  // With nothing folded a press does what the row is for, and the row says it neither opens nor closes.
  let pressed = 0
  const plain = draw({ children: undefined, onPress: () => pressed++ })
  row(plain).props.onPress()
  assert.equal(pressed, 1)
  assert.equal(row(plain).props.accessibilityState, undefined)
  // A rare action is reached by holding the row or from a screen reader's actions, and never drawn on it.
  assert.equal(row(plain).props.accessibilityActions, undefined)
  let holds = 0
  const quiet = draw({ hold: { label: "Don't report back", run: () => holds++ } })
  assert.ok(!nodes(quiet).some((node) => node.props?.children === "Don't report back"))
  assert.equal(row(quiet).props.accessibilityActions[0].label, "Don't report back")
  row(quiet).props.onLongPress()
  row(quiet).props.onAccessibilityAction({ nativeEvent: { actionName: 'hold' } })
  assert.equal(holds, 2)
  hooks.dispose()
})

test('a card that asks leads its second line with its state and gives what it asks the whole width', () => {
  const hooks = hookHarness()
  const { TranscriptRow } = load('components/TranscriptRow.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useContext: () => new openFolds.OpenMemory() },
    './Motion': { Collapse: 'Collapse', Disclosure: 'Disclosure' },
    './ui': { T: 'T', tap() {}, paletteTone: (tone) => tone },
  })
  const draw = (props) =>
    hooks.render(() =>
      TranscriptRow({
        label: 'Tidy up',
        title: 'Tidy up',
        state: { text: 'Needs you', tone: 'warn' },
        meta: ['Thread', 'ramu'],
        onPress() {},
        ...props,
      }),
    )
  const holder = (tree, child) => nodes(tree).find((node) => [node.props?.children].flat().includes(child))
  const asks = draw({ asks: true, card: true, below: 'the form' })
  assert.equal(holder(asks, 'the form').props.style.paddingLeft, undefined)
  const line = holder(asks, ' · Thread · ramu')
  assert.ok(nodes(line).some((node) => node.props?.children === 'Needs you'))
  // A quiet card keeps its state beside a short title and what is under it under the title.
  const quiet = draw({ card: true, below: 'a picture' })
  assert.ok(holder(quiet, 'a picture').props.style.paddingLeft > 0)
  assert.ok(holder(quiet, 'Thread · ramu'))
  hooks.dispose()
})

test('the Threads button keeps one shape, and counts what needs the person in plain amber', () => {
  let button
  let led = []
  const { ThreadsButton, SwitchThreadsButton } = load('components/StartedCounts.tsx', 'ios', {
    '../i18n': { useSay: () => (text, values) => text.replace('{0}', values?.[0]) },
    '../runtime/chatBoards': {
      chatBoard: () => ({ status: [], threads: led }),
      threadsButton: () => button,
      projectOf: () => 'a:plan',
    },
    '../runtime/store': { useStoreValue: (read) => read({ chats: [], doneBases: {} }) },
    '@ramu/shared/countBadges': realSharedModule('countBadges'),
    './Screen': { BAR_TEXT_CAP: 1.2 },
    './ui': { T: 'T' },
  })
  const draw = (state) => {
    button = state
    const pill = ThreadsButton({ chat: { id: 'chat', computerId: 'host' }, onPress() {} })
    const tree = pill.type(pill.props)
    const count = nodes(tree).filter((node) => node.type === 'T')[1].props
    const { backgroundColor: _, ...shape } = tree.props.style({ pressed: false })
    return { shape, count, label: tree.props.accessibilityLabel }
  }
  const open = draw({ open: 12, needsYou: 0 })
  const asks = draw({ open: 12, needsYou: 10 })
  assert.deepEqual({ ...asks.shape }, { ...open.shape })
  assert.equal(asks.count.size, open.count.size)
  assert.deepEqual([asks.count.children, asks.count.tone, asks.count.weight], ['10', 'need', '600'])
  assert.deepEqual([open.count.children, open.count.tone, open.count.weight], ['12', 'text2', undefined])
  assert.equal(open.label, 'Threads, 12 open')
  // In a thread it always opens the list, and a project's only thread has none.
  led = [1, 2]
  button = { open: 1, needsYou: 0, only: { thread: { title: 'One' }, group: 'working' } }
  const within = SwitchThreadsButton({ id: 'a', onPress() {} })
  assert.equal(within.type(within.props).props.accessibilityLabel, 'Threads, 1 open')
  led = [1]
  assert.equal(SwitchThreadsButton({ id: 'a', onPress() {} }), null)
})

test('every kind of transcript row keeps one column of marks and words, inside one evenly padded fill', () => {
  const hooks = hookHarness()
  const { TranscriptRow } = load('components/TranscriptRow.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useContext: () => new openFolds.OpenMemory() },
    './Motion': { Collapse: 'Collapse', Disclosure: 'Disclosure' },
    './ui': { T: 'T', tap() {}, paletteTone: (tone) => tone },
  })
  const draw = (props) => hooks.render(() => TranscriptRow({ label: 'Row', title: 'Tidy up', ...props }))
  const layout = (tree) => {
    const all = nodes(tree)
    const fill = all.find((node) => node.props?.style?.borderRadius && node.props.style.marginHorizontal).props.style
    const button = all.find((node) => node.props?.accessibilityLabel?.startsWith('Row')).props.style
    const title = all.find((node) => node.type === 'T' && [node.props.children].flat().includes('Tidy up')).props.style
    return { fill, button, title }
  }
  const press = { onPress() {} }
  const kinds = {
    done: { ...press, lead: 'Marked done', actions: 'Undo' },
    started: { ...press, lead: 'Started', state: { text: 'Working', tone: 'accent' }, actions: 'Open' },
    message: { line: { text: 'Hello', tone: 'muted', preview: true }, at: 1, actions: 'Open', children: 'all of it' },
    waiting: { line: { text: 'Hello', tone: 'muted' }, status: 'Sends when it starts', actions: 'Open' },
    agents: { note: '2 active', children: 'the agents' },
  }
  for (const [kind, props] of Object.entries(kinds)) {
    const { fill, button, title } = layout(draw(props))
    // The fill reaches past the mark by its own padding, so the mark stays on the transcript's edge, pressed or not.
    assert.equal(fill.marginHorizontal, -fill.paddingHorizontal, kind)
    assert.ok(fill.paddingHorizontal > 0, kind)
    // A row of one line keeps the step of the tool calls; one of more lines has the same room on every side.
    if (kind === 'done') assert.equal(2 * button.paddingTop + title.lineHeight, 32)
    else assert.equal(button.paddingTop, fill.paddingHorizontal, kind)
  }
  // A button beside the words is a finger's height and leaves the row its own.
  const beside = nodes(draw(kinds.done)).find((node) => [node.props?.children].flat().includes('Undo')).props.style
  assert.equal(44 + beside.marginTop + beside.marginBottom, 32)
  // The arrow stands at the row's end, where the tool calls have theirs.
  const small = nodes(draw({ children: 'more' }))
  const end = small.find((node) => node.props?.style?.marginLeft === 'auto')
  assert.ok(nodes(end).some((node) => node.type === 'Disclosure'))
  // A card's fill reaches its border on every side with the card's own corners, and its words keep their room.
  for (const props of [
    { ...press, card: true, meta: ['Thread'] },
    { asks: true, children: 'more' },
  ]) {
    hooks.render(() => null)
    const held = (tree) =>
      nodes(tree)
        .find((node) => node.props?.onPressIn)
        .props.onPressIn()
    held(draw(props))
    const tree = draw(props)
    const fill = nodes(tree).find((node) => node.props?.style?.backgroundColor && node !== tree).props.style
    assert.equal(tree.props.style.paddingHorizontal, undefined)
    assert.equal(fill.marginHorizontal, undefined)
    assert.equal(fill.borderRadius, tree.props.style.borderRadius - tree.props.style.borderWidth)
    assert.equal(fill.paddingHorizontal, 12)
    nodes(tree)
      .find((node) => node.props?.onPressOut)
      .props.onPressOut()
  }
  // Opening a row leaves its first line where it was.
  for (const props of [{ children: 'more' }, kinds.message])
    assert.equal(layout(draw({ ...props, startsOpen: true })).button.paddingTop, layout(draw(props)).button.paddingTop)
  hooks.dispose()
})

test('nothing a card holds below its title is inside what opens it, nor changes its pressed look', () => {
  const hooks = hookHarness()
  const { TranscriptRow } = load('components/TranscriptRow.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useContext: () => new openFolds.OpenMemory() },
    './Motion': { Collapse: 'Collapse', Disclosure: 'Disclosure' },
    './ui': { T: 'T', tap() {}, paletteTone: (tone) => tone },
  })
  let opened = 0
  const form = { type: 'Form', props: {} }
  const draw = () =>
    hooks.render(() =>
      TranscriptRow({ label: 'Row', title: 'Pay', card: true, asks: true, onPress: () => opened++, below: form }),
    )
  const pressables = nodes(draw()).filter((node) => node.props?.onPress || node.props?.onPressIn)
  assert.ok(pressables.length > 0)
  for (const pressable of pressables) assert.ok(!nodes(pressable).includes(form))
  assert.ok(nodes(draw()).includes(form))
  // The fill never covers the form, even while the title is held.
  const before = JSON.stringify(nodes(draw()).map((node) => node.props?.style?.backgroundColor))
  pressables[0].props.onPressIn()
  assert.equal(JSON.stringify(nodes(draw()).map((node) => node.props?.style?.backgroundColor)), before)
  pressables[0].props.onPress()
  assert.equal(opened, 1)
  hooks.dispose()
})

test("a started thread's question is answered on its card, with one open form, and its title opens the thread", (t) => {
  const real = {}
  for (const path of [
    'asksOnScreen',
    'chat/eventMarks',
    'chat/questionForms',
    'chat/threadCard',
    'chat/reportPlaces',
    'chat/threadLifecycle',
    'chat/threadReport',
    'chat/threadReports',
    'chat/threadRow',
    'chat/threadRowView',
    'pullRequestCreation',
    'workspace/followTargets',
  ])
    real[`@ramu/shared/${path}`] = realSharedModule(path)
  const forms = real['@ramu/shared/chat/questionForms']
  let hooks = hookHarness()
  // Read as it is then, since a row drawn anew gets hooks of its own.
  const react = Object.fromEntries(
    Object.keys(hooks.react).map((name) => [name, (...all) => hooks.react[name](...all)]),
  )
  react.useEffectEvent = (run) => run
  const cardForm = load('runtime/questionForm.ts', 'ios', { react, '@ramu/shared/chat/questionForms': forms })
  t.after(() => hooks.dispose())
  const pushed = []
  const live = {
    id: 'host/t1',
    computerId: 'host',
    taskId: 't1',
    title: 'Pay the bill',
    status: 'needs-input',
    inputSummary: {
      count: 1,
      approvals: 0,
      connectors: 0,
      requests: [{ sessionId: 's', requestId: 'r', kind: 'question', title: 'Which account?' }],
    },
  }
  const store = {
    language: 'en',
    chats: [live],
    computers: [{ id: 'host', access: 'full' }],
    resolveChat: (host, task) => `${host}/${task}`,
  }
  const { ThreadQuestionRow } = load('components/StartedThreads.tsx', 'ios', {
    ...real,
    react,
    '../runtime/questionForm': cardForm,
    '../runtime/startedThreads': appModule('runtime/startedThreads'),
    '../runtime/reportPlaces': {
      reportPlacesOf: () => ({
        rows: new Map(),
        left: new Map(),
        asked: new Set(),
        later: new Map(),
        older: new Map(),
      }),
    },
    'expo-router': { useRouter: () => ({ push: (route) => pushed.push(route.params) }) },
    '../i18n': { useSay: () => (text) => text },
    '../runtime/store': { useStore: () => store, useLatestStore: () => () => store },
    '../runtime/accountNames': { useAccountLabel: () => () => '' },
    '../runtime/pullRequestCreations': { usePullRequestCreations: () => [[], () => {}] },
    './CreatePullRequest': { CreatePullRequest: 'CreatePullRequest' },
    './ui': { T: 'T', tap() {} },
    './ThreadPlaceLine': { ThreadPlaceLine: 'ThreadPlaceLine', useThreadPlace: () => ({ place: {} }) },
    './ThreadNotes': { UndoNote: 'UndoNote', useNotedThreads: () => ({ viewer: false, undo: async () => {} }) },
    './TranscriptRow': {
      cardTone: (tone) => tone,
      RowAction: 'RowAction',
      TranscriptRow: 'TranscriptRow',
      TranscriptRowGroup: 'TranscriptRowGroup',
    },
  })
  const chat = { id: 'host/starter', computerId: 'host', taskId: 'starter', items: [] }
  const item = { kind: 'thread-question', id: 'q', taskId: 't1', title: 'Pay the bill', open: true, requestId: 'r' }
  item.questions = [{ question: 'Which account?', options: [] }]
  const element = ThreadQuestionRow({ item, chat, answerForm: () => 'the form' })
  const draw = () =>
    find(
      hooks.render(() => element.type(element.props)),
      'TranscriptRow',
    ).props
  const button = (row) => nodes(row.actions).find((node) => node.type === 'RowAction').props

  assert.equal(button(draw()).label, 'Answer')
  button(draw()).onPress()
  assert.equal(draw().below, 'the form')
  assert.equal(button(draw()).label, 'Hide question')
  assert.deepEqual(pushed, [])
  // It stays open however often the transcript draws the row anew while the agent works.
  hooks = hookHarness()
  assert.equal(draw().below, 'the form')
  live.title = 'Pay the water bill'
  assert.equal(draw().below, 'the form')
  // Answering in the thread itself folds it, and drawing it again does not bring it back.
  cardForm.answerInThread('r', 'host/t1')
  assert.equal(draw().below, undefined)
  hooks = hookHarness()
  assert.equal(draw().below, undefined)
  button(draw()).onPress()
  // The thread opens at the question from here, where it is answered now.
  draw().onPress()
  assert.deepEqual(plain(pushed), [{ id: 'host/t1', asks: '1' }])
  assert.equal(draw().below, undefined)
  // Next opens the form on this card, once.
  cardForm.openQuestionCard('another')
  draw()
  assert.equal(draw().below, undefined)
  cardForm.openQuestionCard('q')
  draw()
  assert.equal(draw().below, 'the form')
  // What it cannot take here says where it leads.
  live.inputSummary.requests[0] = { ...live.inputSummary.requests[0], requestId: 'newer' }
  assert.equal(button(draw()).label, 'Open thread')
})

test("a started thread's row keeps Don't report back and Unfollow behind a hold, asked first, and drops them once it finished", () => {
  const real = {}
  for (const path of [
    'chat/eventMarks',
    'chat/threadCard',
    'chat/reportPlaces',
    'chat/threadLifecycle',
    'chat/threadReport',
    'chat/threadReports',
    'chat/threadRow',
    'chat/threadRowView',
    'pullRequestCreation',
    'workspace/followTargets',
  ])
    real[`@ramu/shared/${path}`] = realSharedModule(path)
  const startedThreads = appModule('runtime/startedThreads')
  const asked = []
  const calls = []
  const draw = (more) => {
    const hooks = hookHarness()
    const live = {
      id: 'host/t1',
      computerId: 'host',
      taskId: 't1',
      title: 'Tidy up',
      status: 'running',
      executionState: 'running',
      startedFrom: { groupId: 'g', taskId: 'starter', title: 'Plan' },
      ...more,
    }
    const store = {
      language: 'en',
      chats: [live],
      computers: [{ id: 'host', access: 'full' }],
      invoke: async (...args) => void calls.push(args),
    }
    const { StartedThreadsCard } = load('components/StartedThreads.tsx', 'ios', {
      ...real,
      react: hooks.react,
      '../runtime/startedThreads': startedThreads,
      '../runtime/reportPlaces': {
        reportPlacesOf: () => ({
          rows: new Map(),
          left: new Map(),
          asked: new Set(),
          later: new Map(),
          older: new Map(),
        }),
      },
      'react-native': {
        View: 'View',
        Platform: { OS: 'ios' },
        Alert: {},
        ActionSheetIOS: { showActionSheetWithOptions: (sheet, chosen) => asked.push([sheet, chosen]) },
      },
      'expo-router': { useRouter: () => ({ push() {} }) },
      '../i18n': { useSay: () => (text) => text },
      '../runtime/store': { useStore: () => store, useLatestStore: () => () => store },
      '../runtime/accountNames': { useAccountLabel: () => () => '' },
      '../runtime/pullRequestCreations': { usePullRequestCreations: () => [[], () => {}] },
      './CreatePullRequest': { CreatePullRequest: 'CreatePullRequest' },
      './ui': { T: 'T', tap() {} },
      './ThreadPlaceLine': { ThreadPlaceLine: 'ThreadPlaceLine', useThreadPlace: () => ({ place: {} }) },
      './ThreadNotes': { UndoNote: 'UndoNote', useNotedThreads: () => ({ viewer: false, undo: async () => {} }) },
      './TranscriptRow': {
        cardTone: (tone) => tone,
        RowAction: 'RowAction',
        TranscriptRow: 'TranscriptRow',
        TranscriptRowGroup: 'TranscriptRowGroup',
      },
    })
    const chat = { id: 'host/starter', computerId: 'host', taskId: 'starter', items: [] }
    const items = [{ kind: 'threads', id: 'i', threads: [{ taskId: 't1', title: 'Tidy up' }] }]
    const [element] = hooks.render(() => StartedThreadsCard({ items, chat }))
    const row = find(
      hooks.render(() => element.type(element.props)),
      'TranscriptRow',
    )
    hooks.dispose()
    return row
  }
  const shown = (row) => nodes(row).flatMap((node) => (node.type === 'RowAction' ? [node.props.label] : []))

  const working = draw({})
  // A press on the card opens it, so it has no Open of its own.
  assert.deepEqual(shown(working), [])
  assert.equal(working.props.card, true)
  assert.equal(typeof working.props.onPress, 'function')
  assert.equal(working.props.hold.label, "Don't report back")
  working.props.hold.run()
  assert.equal(calls.length, 0)
  const [sheet, chosen] = asked.at(-1)
  assert.deepEqual([sheet.title, ...sheet.options], ['Tidy up', "Don't report back", 'Cancel'])
  chosen(1)
  assert.equal(calls.length, 0)
  chosen(0)
  assert.deepEqual(calls, [['host', 'threads.stopReporting', 't1']])

  const followed = draw({ startedFrom: undefined, followedBy: [{ taskId: 'starter', title: 'Plan' }] })
  assert.deepEqual(shown(followed), [])
  assert.equal(followed.props.hold.label, 'Unfollow')

  assert.equal(draw({ status: 'idle', executionState: 'idle' }).props.hold, undefined)
})

/** A card that reads itself from its host, drawn once its answer has arrived. */
async function readCard(file, name, answer) {
  const hooks = hookHarness()
  const store = {
    language: 'en',
    isOnline: () => true,
    subscribe: () => () => {},
    invoke: async () => answer,
  }
  const shared = (path) => import(`../../../packages/shared/src/${path}.ts`)
  const loaded = load(file, 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '@ramu/shared/pullRequestWriteText': await shared('pullRequestWriteText'),
    '@ramu/shared/mergeWait': await shared('mergeWait'),
    './MergeWithoutReview': { useMergeWithoutReview: () => async () => {}, confirmMergeWithoutReview() {} },
    './MergeHold': { MergeHoldLine: 'MergeHoldLine', MergeHoldActions: 'MergeHoldActions' },
    '@ramu/shared/settingsMenu': await shared('settingsMenu'),
    '@ramu/shared/settingsChanges': await shared('settingsChanges'),
  })
  const draw = () => hooks.render(() => loaded[name]({ computerId: 'host', cardId: 'c' }))
  draw()
  await settle()
  return { tree: draw(), dispose: hooks.dispose }
}
const actionsOf = (part) =>
  nodes({ props: { children: part } })
    .filter((node) => node.type === 'RowAction')
    .map((node) => node.props.label)

test('a pull request write shows its words and choices while it waits, and folds to one row with Undo once posted', async () => {
  const write = (rest) => ({
    id: 'c',
    sessionId: 's',
    repoId: 'r',
    url: 'https://github.com/o/r/pull/42',
    number: 42,
    title: 'Fix it',
    service: 'github',
    account: 'sam',
    createdAt: 1,
    items: [{ id: 'a', write: { kind: 'comment', body: 'Ready.' }, decision: false, at: 1, ...rest }],
  })
  const rowOf = async (rest) => {
    const { tree, dispose } = await readCard(
      'components/PullRequestWritesCard.tsx',
      'PullRequestWritesCard',
      write(rest),
    )
    const item = nodes(tree).find((node) => node.type?.name === 'WriteRow')
    dispose()
    return item.type(item.props)
  }
  const waiting = await rowOf({ state: 'waiting' })
  assert.equal(waiting.type, 'TranscriptRow')
  assert.equal(waiting.props.glyph, 'needs-you')
  assert.equal(waiting.props.asks, true)
  assert.ok(nodes({ props: { children: waiting.props.below } }).some((node) => node.props?.text === 'Ready.'))
  assert.deepEqual(actionsOf(waiting.props.below), ['Dismiss', 'Edit', 'Post', 'Open'])

  const failed = await rowOf({ state: 'failed', error: 'GitHub refused the request' })
  assert.equal(failed.props.alert, true)
  assert.ok(
    nodes({ props: { children: failed.props.below } }).some(
      (node) => node.props?.children === 'GitHub refused the request',
    ),
  )
  assert.ok(actionsOf(failed.props.below).includes('Try again'))

  const posted = await rowOf({ state: 'posted', undoable: true })
  assert.deepEqual({ ...posted.props.state }, { text: 'Posted', tone: 'good' })
  assert.deepEqual(actionsOf(posted.props.actions), ['Undo'])
  assert.equal(posted.props.asks, false)
  assert.equal(posted.props.below, undefined)
  assert.ok(nodes({ props: { children: posted.props.children } }).some((node) => node.props?.text === 'Ready.'))
})

test('a proposed setting shows what Apply would change, and folds to one row with Undo once applied', async () => {
  const rowOf = async (state, error) => {
    const { tree, dispose } = await readCard('components/SettingsChangeCard.tsx', 'SettingsChangeCard', {
      id: 'c',
      reason: 'You asked for less motion',
      rows: [{ path: 'appearance.motion', section: 'appearance', title: 'Reduce motion', before: false, value: true }],
      state,
      error,
    })
    dispose()
    return tree
  }
  const waiting = await rowOf('waiting')
  assert.equal(waiting.props.title, 'Change a setting: Reduce motion')
  assert.deepEqual(actionsOf(waiting.props.below), ['Dismiss', 'Apply'])
  assert.equal(waiting.props.actions, null)
  const applied = await rowOf('applied')
  assert.deepEqual(actionsOf(applied.props.actions), ['Undo'])
  assert.deepEqual([waiting.props.asks, applied.props.asks], [true, false])
  assert.equal(applied.props.below, undefined)
  // Why it could not be undone is read without opening the row.
  const stuck = await rowOf('applied', 'The setting changed since')
  assert.ok(
    nodes({ props: { children: stuck.props.below } }).some(
      (node) => node.props?.children === 'The setting changed since',
    ),
  )
})

test('a message from another thread is an outlined bubble under its sender, folded past four lines', () => {
  const draw = (props, rememberedOpen = false, height = null, nativeMarkdown = false) => {
    const { IncomingMessage } = load('components/IncomingMessage.tsx', 'ios', {
      '@ramu/shared/chat/eventMarks': realSharedModule('chat/eventMarks'),
      '@ramu/shared/chat/messagePreview': realSharedModule('chat/messagePreview'),
      './openRows': { useRememberedOpen: () => [rememberedOpen, () => {}] },
      './Markdown': {
        Markdown: 'Markdown',
        ReferenceBadge: 'ReferenceBadge',
        ReferenceContext: { Provider: 'ReferenceContext' },
      },
      '../runtime/prose': { phoneProse: () => ({ lineHeight: 24 }) },
      './OverflowRow': { clearOf: () => 'transparent', gradientStyle: () => ({}) },
      'react-native': { Pressable: 'Pressable', View: 'View', useWindowDimensions: () => ({ fontScale: 1 }) },
      './TranscriptRow': { RowTime: 'RowTime' },
      './ui': { T: 'T', tap: () => {} },
      './ShowMore': { ShowMore: 'ShowMore' },
      './NativeMarkdown': { TextMarkContext: {}, nativeMarkdown },
      react: {
        ...hookHarness().react,
        useContext: () => null,
        useMemo: (make) => make(),
        useState: (value) => [value ?? height, () => {}],
      },
    })
    return IncomingMessage({ label: 'Message from Plan', name: 'Plan', text: 'Rebased on main.', at: 1, ...props })
  }
  const control = (tree) => nodes(tree).find((node) => node.type === 'ShowMore')
  const texts = (tree) => nodes(tree).map((node) => node.props?.children)
  const words = (tree) => nodes(tree).find((node) => node.type === 'Markdown').props.text
  let opened = 0
  const short = draw({ onOpen: () => opened++, openHint: 'Open thread' })
  const bubble = short.props.children[0]
  assert.equal(short.props.style.alignSelf, 'flex-end')
  assert.equal(bubble.props.style.backgroundColor, undefined)
  assert.ok(bubble.props.style.borderWidth > 0)
  // The header names the sender, opens it, and a screen reader hears that it is a message.
  const sender = nodes(short).find((node) => node.props?.accessibilityLabel === 'Message from Plan')
  sender.props.onPress()
  assert.equal(opened, 1)
  assert.ok(nodes(short).some((node) => node.type === 'RowTime'))
  assert.ok(!texts(short).includes('Message from'))
  assert.equal(control(short), undefined)
  assert.equal(words(draw({ text: 'From "Plan" (thread 1a2b3c4d): start now' })), 'start now')
  // Ramu's own notice says what happened and keeps what the agent read behind Show more.
  const notice = draw({ text: 'Checks failed on main', read: 'Log…' })
  assert.equal(control(notice).props.open, false)
  assert.ok(!nodes(notice).some((node) => node.props?.text === 'Log…'))
  // Folded, it clips without holding the words' own height down, which is what says that they are long.
  const clips = (tree) => nodes(tree).find((node) => node.props?.style?.maxHeight)?.props.style
  const paragraphs = 'Move the save button beside the title.\n\nThe list below it stays where it is.'
  const cut = draw({ text: paragraphs }, false, 24 * 7)
  assert.deepEqual([clips(cut).maxHeight, clips(cut).overflow], [24 * 4, 'scroll'])
  assert.equal(control(cut).props.open, false)
  // Not measured yet, a long one has its control, and one line over the limit shows whole.
  assert.equal(control(draw({ text: 'word '.repeat(80) })).props.open, false)
  const near = draw({ text: paragraphs }, false, 24 * 5)
  assert.equal(clips(near), undefined)
  assert.equal(control(near), undefined)
  const whole = draw({ text: paragraphs }, true, 24 * 7)
  assert.equal(clips(whole), undefined)
  assert.equal(control(whole).props.open, true)
  const all = draw({ text: 'Checks failed on main', read: 'Log…' }, true)
  assert.equal(control(all).props.open, true)
  assert.ok(nodes(all).some((node) => node.props?.text === 'Log…'))
  // How it came shows only when it changed a running turn.
  assert.ok(texts(draw({ steered: true })).includes('· Steered'))
  // Under another from the same sender only the words are left, and the sender is still said aloud.
  const next = draw({ follows: true })
  assert.ok(!nodes(next).some((node) => node.type === 'RowTime'))
  assert.ok(nodes(next).some((node) => node.props?.accessibilityLabel === 'Message from Plan: Rebased on main.'))
  // The message it answers is a chip before its words, which opens it in full.
  let opens = 0
  const answering = draw({ quote: 'Budi: **Is** it green?', onOpenQuote: () => opens++ })
  const badge = nodes(answering).find((node) => node.type === 'ReferenceBadge')
  assert.equal(badge.props.chip.title, 'Quote: Budi: **Is** it green?')
  badge.props.onPress()
  assert.equal(opens, 1)
  assert.equal(words(answering), 'Rebased on main.')
  const native = draw({ quote: 'Budi: **Is** it green?', onOpenQuote: () => opens++ }, false, null, true)
  assert.ok(!nodes(native).some((node) => node.type === 'ReferenceBadge'))
  assert.match(words(native), /^\[Budi: .*\]\(ramu-quote:0\) Rebased on main\.$/)
  assert.ok(!words(native).includes(' **Is**'))
  nodes(native)
    .find((node) => node.props?.value?.openQuote)
    .props.value.openQuote(0)
  assert.equal(opens, 2)
})

test('an activity sheet closes by itself once its last item is gone, such as a cleared goal', () => {
  const hooks = hookHarness()
  let secondary = ['goal', 'queue']
  const { ThreadActivity } = load('components/ThreadActivity.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': {
      useStore: () => ({ language: 'en', isOnline: () => true, appPreferences: { a: { goals: { maxTurns: 10 } } } }),
    },
    '@ramu/shared/chat/helperPresentation': { ...helperPresentation, helperActive: () => false },
    '@ramu/shared/chat/threadActivity': { goalActivityLabel: () => 'Goal' },
    './GoalSheet': { GoalSheet: 'GoalSheet' },
    '../runtime/threadActivity': {
      mobileThreadActivity: () => ({
        model: { primary: 'working', secondary, counts: { active: 0 } },
        requests: [],
        groups: [],
        helpers: [],
      }),
    },
  })
  let chat = { computerId: 'a', queue: [{ text: 'next' }], goal: { objective: 'Ship' } }
  const render = () => hooks.render(() => ThreadActivity({ chat }))
  let tree = render()
  nodes(tree)
    .find((node) => node.type === 'ActivityPill' && node.props.label === 'Goal')
    .props.onPress()
  tree = render()
  assert.equal(find(tree, 'Sheet').props.open, true)
  // The queue going does not close the goal's sheet.
  chat = { ...chat, queue: [] }
  secondary = ['goal']
  tree = render()
  assert.equal(find(tree, 'Sheet').props.open, true)
  chat = { ...chat, goal: null }
  secondary = []
  render()
  tree = render()
  assert.equal(find(tree, 'Sheet')?.props.open ?? false, false)
  hooks.dispose()
})

test('compact native headers reserve an opaque surface even when scroll underlap was requested', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const tree = screen.Header({ title: 'Chat', scrollEdge: true })
  assert.equal(find(tree, 'StackScreen').props.options.headerTransparent, false)
  const appearance = nodes(tree).find((node) => node.props?.largeStyle?.backgroundColor === 'page')
  assert.ok(appearance)
  assert.equal(appearance.props.transparent, false)
  assert.equal(appearance.props.style.backgroundColor, 'page')
  assert.equal(appearance.props.blurEffect, undefined)
})

test('compact thread titles use the available width, wrap, and reveal the complete title on tap', () => {
  const opened = []
  const screen = load('components/Screen.tsx', 'ios', {
    'react-native': { Alert: { alert: (title) => opened.push(title) } },
  })
  const { jsx, jsxs } = require('react/jsx-runtime')
  const title = 'Try Using the Computer to Finish the Requested Task'
  const tree = screen.Header({
    title,
    subtitle: 'ramu',
    right: jsxs(require('react').Fragment, {
      children: [
        jsx(screen.HeaderButton, { icon: 'GitBranch', systemIcon: 'arrow.triangle.branch', label: 'Source Control' }),
        jsx(screen.HeaderMenu, { label: 'Thread actions', actions: [], onPress() {} }),
      ],
    }),
  })
  const leading = nodes(tree).find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === title)
  // Back button (56) and both trailing actions (2 × 52) plus the window margins keep their room beside the title.
  assert.ok(leading.props.style.width >= 170, 'a 400-point screen leaves at least 170 points for the title')
  assert.ok(leading.props.style.width <= 400 - 64 - 56 - 2 * 52, 'the title never folds the trailing actions')
  assert.equal(nodes(tree).find((node) => node.props?.children === title).props.numberOfLines, 2)
  leading.props.onPress()
  assert.deepEqual(opened, [title])
})

test('tool activity shortcuts follow actual tabs and sessions and ignore late reads after navigation', async () => {
  const hooks = hookHarness()
  let browser = false,
    computer = false,
    terminal = false,
    update
  const store = {
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (_host, method) => {
      if (method === 'hostBrowser.status') return { engine: 'auto', available: true, viewable: true }
      if (method === 'hostBrowser.list') return browser ? [{ id: 'tab' }] : []
      if (method === 'computer.session') return computer ? { target: { id: 'app:Chrome' } } : null
      if (method === 'agent.context') return computer ? { percent: 31 } : null
      if (method === 'term.list') return terminal ? [{ exited: false }] : []
    },
    subscribe: (_host, listener) => {
      update = listener
      return () => {}
    },
    watch: () => () => {},
  }
  const { useThreadToolActivity } = load(
    'runtime/useThreadToolActivity.ts',
    'ios',
    {
      react: hooks.react,
      './store': { useStore: () => store },
    },
    { setInterval: () => 1, clearInterval() {} },
  )
  let chat = { computerId: 'a', taskId: 'one', sessionId: 'session' }
  const render = () => hooks.render(() => useThreadToolActivity(chat, true))
  render()
  await settle()
  let state = render()
  assert.equal(state.browser, false)
  assert.equal(state.computer, false)
  assert.equal(state.terminal, false)
  assert.equal(state.usage, false)
  browser = computer = terminal = true
  update('hostBrowser:changed')
  await settle()
  state = render()
  assert.equal(state.browser, true)
  assert.equal(state.computer, true)
  assert.equal(state.terminal, true)
  assert.equal(state.usage, true)
  browser = computer = terminal = false
  update('term:changed')
  await settle()
  state = render()
  assert.equal(state.browser, false)
  assert.equal(state.computer, false)
  assert.equal(state.terminal, false)
  assert.equal(state.usage, false)
  chat = { computerId: 'b', taskId: 'two', sessionId: 'other' }
  assert.equal(render().browser, false)
  hooks.dispose()
})

test('iOS 26 large titles retain the transparent native surface required by UIKit', () => {
  const screen = load('components/Screen.tsx', 'ios', { 'react-native': { Platform: { OS: 'ios', Version: 26 } } })
  const home = screen.Header({ title: 'Threads', large: true, back: false })
  assert.equal(find(home, 'StackScreen').props.options.headerStyle.backgroundColor, 'transparent')
  const chat = screen.Header({ title: 'Thread', scrollEdge: true })
  assert.equal(find(chat, 'StackScreen').props.options.headerStyle.backgroundColor, 'page')
})

test('iOS point releases keep the transparent large title, even once its content has scrolled', () => {
  const screen = load('components/Screen.tsx', 'ios', {
    'react-native': { Platform: { OS: 'ios', Version: '26.0.1' } },
  })
  assert.equal(screen.liquidGlass, true)
  const home = screen.Header({ title: 'Artifacts', large: true, scrollEdge: true, collapsed: true, back: false })
  assert.equal(find(home, 'StackScreen').props.options.headerStyle.backgroundColor, 'transparent')
  assert.equal(find(home, 'StackScreen').props.options.headerTransparent, true)
})

test('unchanged computer-use polls preserve context identity and do not notify consumers with new state', async () => {
  const hooks = hookHarness()
  let poll,
    rows = [{ threadId: 'one', target: { name: 'Chrome' }, controller: { kind: 'agent' } }]
  const delays = []
  const store = { computers: [{ id: 'a', status: 'online' }], invoke: async () => JSON.parse(JSON.stringify(rows)) }
  const { ComputerUseProvider } = load(
    'runtime/computerUse.tsx',
    'ios',
    {
      react: { ...require('react'), ...hooks.react },
      './store': { useStore: () => store },
      'react-native': { AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } },
    },
    {
      setTimeout: (callback, ms) => {
        poll = callback
        delays.push(ms)
        return 1
      },
      clearTimeout() {},
    },
  )
  const render = () => hooks.render(() => ComputerUseProvider({ children: 'threads' }))
  render()
  await settle()
  const before = render().props.value
  await poll()
  await settle()
  assert.equal(render().props.value, before)
  rows = []
  await poll()
  await settle()
  assert.notEqual(render().props.value, before)
  assert.equal(render().props.value.sessions.a.length, 0)
  // Quick while a session is on, slow once none is (from the poll after the one that saw it end).
  assert.equal(delays[1], 2000)
  render()
  await poll()
  await settle()
  assert.equal(delays.at(-1), 15_000)
  hooks.dispose()
})

test('computer-use stop revokes only the displayed thread and refreshes the shared indicator', async () => {
  const hooks = hookHarness(),
    calls = []
  let refreshed = 0,
    stoppedPropagation = false
  const { useScreenChips } = load('components/ComputerUseNotice.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
    '../runtime/store': {
      useStore: () => ({ language: 'en', isOnline: () => true, invoke: async (...args) => calls.push(args) }),
    },
    '../runtime/useDictation': {
      useVoiceSettings: () => [{}],
      useVoiceCapability: () => ({}),
      useMicControl: () => ({ kind: 'hidden' }),
      useDictation: () => ({ snapshot: { state: { phase: 'idle' } }, session: { cancel() {} } }),
    },
    '@ramu/shared/voice/dictation': { dictationBusy: () => false },
    '@ramu/shared/sharedFields': { sharedValue: () => undefined },
    '../runtime/busyMode': {
      BUSY_MODE_DEVICE_KEY: 'pref-device:queueWhileBusy',
      resolveBusyMode: () => ({ mode: 'steer', source: 'default' }),
    },
    '../runtime/computerUse': {
      useComputerUse: () => ({
        screens: [
          {
            screen: 'one',
            target: { name: 'Chrome' },
            runtime: { id: 'local' },
            controller: { kind: 'agent' },
            paused: false,
          },
        ],
        refresh: async () => {
          refreshed++
        },
      }),
    },
  })
  const opened = []
  const [chip] = useScreenChips({ computerId: 'a', taskId: 'one' }, (screen) => opened.push(screen))
  // The pill is named as the desktop's chip, says the target to a screen reader and opens the computer; its Stop
  // control sits inside it.
  const pill = pillOf(chip)
  assert.match(pill.props.accessibilityLabel, /^Open computer/)
  assert.equal(pill.props.label, 'Computer')
  assert.match(pill.props.accessibilityLabel, /Chrome/)
  pill.props.onPress()
  assert.deepEqual(opened, ['computer'])
  nodes(drawnStop(hooks, pill.props.trailing))
    .find((node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Stop computer use')
    .props.onPress({
      stopPropagation() {
        stoppedPropagation = true
      },
    })
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['a', 'computer.revoke', 'one']])
  assert.equal(refreshed, 1)
  assert.equal(stoppedPropagation, true)
  hooks.dispose()
})

test('an unreachable host’s computer is named, never shown as in use, and cannot be stopped from here', async () => {
  for (const online of [true, false]) {
    const hooks = hookHarness()
    const { useScreenChips } = load('components/ComputerUseNotice.tsx', 'ios', {
      react: hooks.react,
      '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
      '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => online }) },
      '../runtime/computerUse': {
        useComputerUse: () => ({
          screens: [
            { target: { name: 'Chrome' }, runtime: { id: 'local' }, controller: { kind: 'agent' }, paused: false },
          ],
          refresh: async () => {},
        }),
      },
    })
    const [chip] = useScreenChips({ computerId: 'a', taskId: 'one' }, () => {})
    const pill = pillOf(chip)
    // In use shows the green dot, never while the host cannot say so.
    assert.equal(pill.props.label, 'Computer')
    assert.equal(pill.props.state, online ? 'live' : undefined)
    assert.equal(drawnStop(hooks, pill.props.trailing).props.disabled, !online)
    hooks.dispose()
  }
})

test('a thread with a computer and a test device shows one pill each, and each opens and stops its own', async () => {
  const hooks = hookHarness()
  const calls = []
  const opened = []
  const screen = (id, name, key) => ({
    target: { name },
    runtime: { id },
    controller: { kind: 'agent' },
    paused: false,
    screen: key,
  })
  const { useScreenChips } = load('components/ComputerUseNotice.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
    '../runtime/store': {
      useStore: () => ({ language: 'en', isOnline: () => true, invoke: async (...args) => calls.push(args) }),
    },
    '../runtime/computerUse': {
      useComputerUse: () => ({
        screens: [screen('local', 'Chrome', 'one'), screen('test-device:one', 'iPhone 17', 'test-device:one')],
        refresh: async () => {},
      }),
    },
  })
  const chips = useScreenChips({ computerId: 'a', taskId: 'one' }, (kind) => opened.push(kind))
  assert.equal(chips.length, 2)
  for (const chip of chips) {
    const each = hookHarness()
    const pill = pillOf(chip)
    pill.props.onPress()
    nodes(drawnStop(hooks, pill.props.trailing))
      .find((node) => node.props?.accessibilityLabel?.startsWith('Stop'))
      .props.onPress({ stopPropagation() {} })
    await settle()
    each.dispose()
  }
  assert.deepEqual(opened, ['computer', 'device'])
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['a', 'computer.revoke', 'one'],
    ['a', 'computer.revoke', 'test-device:one'],
  ])
})

test('a recording shows as it happens and stops just itself, its card says how it went, and older hosts show none', async () => {
  const shared = await import('../../../packages/shared/src/recording.ts')
  const calls = []
  let access = 'owner',
    current = { id: 'now', kind: 'device', name: 'iPhone 17', startedAt: 1 },
    changed
  const store = {
    language: 'en',
    isOnline: () => true,
    get computers() {
      return [{ id: 'a', access }]
    },
    subscribe: (_host, listener) => {
      changed = listener
      return () => {}
    },
    invoke: async (...args) => {
      calls.push(args)
      if (args[1] !== 'recordings.current') return undefined
      if (current === 'older') throw new Error('Unknown method')
      return current
    },
  }
  const hooks = hookHarness()
  const mocks = {
    react: hooks.react,
    '@ramu/shared/recording': shared,
    '../runtime/store': { useStore: () => store },
    '../i18n': {
      useSay:
        () =>
        (text, values = {}) =>
          text.replace(/\{(\w+)\}/g, (_match, key) => String(values[key])),
    },
    '../runtime/useRecording': load('runtime/useRecording.ts', 'ios', {
      react: hooks.react,
      './store': { useStore: () => store },
    }),
  }
  const { useRecordingChip, RecordingCard } = load('components/Recording.tsx', 'ios', mocks)
  const chat = { computerId: 'a', taskId: 'task' }
  const render = () => hooks.render(() => pillOf(useRecordingChip(chat)))
  render()
  await settle()
  let pill = find(render(), 'ActivityPill')
  assert.equal(pill.props.label, 'Recording iPhone 17')
  const stop = () => {
    const { trailing } = find(render(), 'ActivityPill').props
    // Its Stop keeps state of its own, drawn apart so the chip's stays as it is.
    const chipReact = { ...hooks.react }
    const drawn = trailing.type === 'View' ? trailing : drawnStop(hooks, trailing)
    Object.assign(hooks.react, chipReact)
    return nodes(drawn).find((node) => node.props?.accessibilityLabel === 'Stop recording')
  }
  stop().props.onPress()
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['a', 'recordings.stop', 'task', 'now'])
  access = 'viewer'
  assert.equal(stop(), undefined)
  // Another thread's recording is not read; this one's end is, and a host without recording shows nothing.
  const reads = () => calls.filter((call) => call[1] === 'recordings.current').length
  const before = reads()
  changed('recording:changed', { taskId: 'another' })
  assert.equal(reads(), before)
  current = null
  changed('recording:changed', { taskId: 'task' })
  await settle()
  assert.equal(render(), null)
  current = 'older'
  changed('recording:changed', { taskId: 'task' })
  await settle()
  assert.equal(render(), null)
  hooks.dispose()

  const card = RecordingCard({
    chat,
    recording: { name: 'iPhone 17', endedBy: 'turned', seconds: 2, frames: 1, peakFps: 1, error: 'No video' },
  })
  const texts = [card.props.title, card.props.meta.filter(Boolean).join(' · '), card.props.line.text]
  assert.ok(texts.includes('Recording of iPhone 17'))
  assert.ok(texts.includes('No video'))
  assert.ok(texts.includes('Recording · 2s · 1 frame · up to 1 frames a second · Stopped when the screen turned'))
})

test('a test device’s pill is named as the desktop’s chip, never as a computer, and stops it', async () => {
  const hooks = hookHarness()
  const calls = []
  const { useScreenChips } = load('components/ComputerUseNotice.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
    '../runtime/store': {
      useStore: () => ({ language: 'en', isOnline: () => true, invoke: async (...args) => calls.push(args) }),
    },
    '../runtime/computerUse': {
      useComputerUse: () => ({
        screens: [
          {
            screen: 'one',
            target: { name: 'iPhone 17 · iOS 27.0' },
            runtime: { id: 'test-device:one' },
            controller: { kind: 'agent' },
            paused: false,
          },
        ],
        refresh: async () => {},
      }),
    },
  })
  const [chip] = useScreenChips({ computerId: 'a', taskId: 'one' }, () => {})
  const pill = pillOf(chip)
  assert.equal(pill.props.label, 'Test device')
  assert.equal(pill.props.state, 'live')
  assert.match(pill.props.accessibilityLabel, /^Open test device, iPhone 17/)
  nodes(drawnStop(hooks, pill.props.trailing))
    .find((node) => node.props?.accessibilityLabel === 'Stop using test device')
    .props.onPress({ stopPropagation() {} })
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['a', 'computer.revoke', 'one']])
  hooks.dispose()
})

test('every stack starts with a blank bar and names the screen under each one for the menu on Back', () => {
  const stackMocks = {
    '../theme': { useTheme: () => ({ c: { page: 'page', stage: 'stage' } }) },
    '../i18n': { useSay: () => (text) => text, useT: () => ({ needsYouTab: 'Needs you' }) },
    '../runtime/store': {
      useStore: () => ({ chats: [{ id: 'pc:1', title: 'Fix login' }], computers: [], projects: [] }),
    },
  }
  const { AppStack } = load('components/AppStack.tsx', 'ios', stackMocks)
  for (const layout of ['(tabs)/work', '(tabs)/needs-you', '(tabs)/pulls', '(tabs)/issues', '(tabs)/more']) {
    const { default: Layout } = load('app/' + layout + '/_layout.tsx', 'ios', {
      '../../../components/Screen': load('components/Screen.tsx', 'ios'),
      '../../../components/AppStack': { AppStack },
    })
    assert.equal(Layout().type, AppStack)
  }
  const tab = (name) => ({ key: 't', name: '(tabs)', state: { index: 0, routes: [{ key: name, name }] } })
  const optionsOf = (routes, at) =>
    AppStack({ children: null }).props.screenOptions({
      navigation: { getState: () => ({ index: routes.length - 1, routes }) },
      // As the navigator gives it: with no word of the tab showing inside.
      route: { key: routes[at].key, name: routes[at].name },
    })
  const thread = { key: 'c', name: 'chat/[id]/index', params: { id: 'pc:1' } }
  const changes = { key: 'd', name: 'chat/[id]/changes', params: { id: 'pc:1' } }
  const first = optionsOf([tab('needs-you'), thread, changes], 1)
  // The bar itself starts empty and the name is only in the menu, so nothing on screen changes as a title loads.
  assert.equal(first.title, '')
  assert.equal(first.headerBackButtonDisplayMode, 'minimal')
  assert.equal(first.headerStyle.backgroundColor, 'page')
  assert.equal(first.headerBackTitle, 'Needs you')
  assert.equal(optionsOf([tab('pulls'), thread], 1).headerBackTitle, 'Pull requests')
  assert.equal(optionsOf([tab('work'), thread, changes], 2).headerBackTitle, 'Fix login')
  assert.equal(optionsOf([tab('pulls'), thread], 0).title, 'Pull requests')
})

test('a header names its screen for the back menus when its title is drawn, a notice, or beside a list', () => {
  const { screenTitles } = appModule('runtime/screenNames')
  const nameOf = (props, os = 'ios', given = {}) => {
    screenTitles.clear()
    const { Header } = load('components/Screen.tsx', os, given)
    return { tree: Header(props), name: [...screenTitles.values()][0] }
  }
  for (const os of ['ios', 'android']) {
    assert.equal(nameOf({ title: 'Fix login' }, os).name, 'Fix login')
    assert.equal(nameOf({ title: { type: 'View', props: {} }, name: 'Fix login' }, os).name, 'Fix login')
    assert.equal(nameOf({ title: '#12', name: '#12 Fix login' }, os).name, '#12 Fix login')
    // Its kind of screen stands in for a notice.
    assert.equal(nameOf({ title: 'This thread was deleted', name: '' }, os).name, undefined)
  }
  const { tree } = nameOf({ title: '#12', name: '#12 Fix login', subtitle: 'akalstack/ramu' })
  assert.ok(nodes(tree).some((node) => node.props?.children === '#12'))
  assert.ok(!nodes(tree).some((node) => node.props?.children === '#12 Fix login'))
  // Beside a list the native bar is hidden, but UIKit still lists the screen by its title.
  const pane = nameOf({ title: 'Fix login' }, 'ios', {
    './paneContext': { useInDetailPane: () => true },
  }).tree
  const { options } = find(pane, 'StackScreen').props
  assert.equal(options.headerShown, false)
  assert.equal(options.title, 'Fix login')
})

test('each tab list starts under the same transparent large-title header it draws, not an opaque bar', () => {
  const ios = { 'react-native': { Platform: { OS: 'ios', Version: '26.1' } } }
  for (const tab of ['work', 'needs-you', 'pulls', 'issues', 'more']) {
    const screen = load('components/Screen.tsx', 'ios', ios)
    const { default: Layout } = load('app/(tabs)/' + tab + '/_layout.tsx', 'ios', {
      ...ios,
      '../../../components/Screen': screen,
    })
    const index = find(Layout(), 'StackScreen')
    assert.equal(index.props.name, 'index')
    assert.equal(index.props.options.headerTransparent, true)
    assert.equal(index.props.options.headerStyle.backgroundColor, 'transparent')
    const drawn = find(screen.Header({ title: tab, large: true, scrollEdge: true, back: false }), 'StackScreen')
    assert.equal(drawn.props.options.headerTransparent, index.props.options.headerTransparent)
    assert.equal(drawn.props.options.headerStyle.backgroundColor, index.props.options.headerStyle.backgroundColor)
  }
  const screen = load('components/Screen.tsx', 'ios', ios)
  const compact = find(screen.Header({ title: 'Select threads', back: false }), 'StackScreen')
  assert.equal(compact.props.options.headerLargeTitle, false)
})

for (const os of ['ios', 'android']) {
  test(`${os} viewer and offline routine rows remain readable without mutation gestures`, () => {
    const computer = { id: 'a', status: 'online', access: 'owner' }
    const opened = []
    const { RoutineRow } = load('components/RoutineRow.tsx', os, {
      './ui': { Row: 'Row', T: 'T', tap() {} },
      './Logos': { ProviderIcon: 'ProviderIcon' },
      '@ramu/shared/chat/threadProviders': { routineAgent: () => null },
      '../runtime/store': { useStore: () => ({ computers: [computer], language: 'en' }) },
      '../runtime/backgroundWork': { useBackgroundWork: () => ({}) },
      '../runtime/routineModel': routineModel,
      '../i18n': { useT: () => ({ resume: 'Resume', pause: 'Pause', runNow: 'Run now', delete: 'Delete' }) },
      'expo-router': { useRouter: () => ({ push: (route) => opened.push(route) }) },
    })
    const routine = { ...routineModel.defaultInput({}), id: 'routine', state: 'active' }
    const render = () => RoutineRow({ computerId: 'a', routine })
    assert.equal(find(render(), 'SwipeRow').props.actions.length, 3)
    computer.access = 'viewer'
    assert.equal(find(render(), 'SwipeRow').props.actions.length, 0)
    find(render(), 'Row').props.onPress()
    assert.equal(opened[0].params.id, 'routine')
    computer.access = 'owner'
    computer.status = 'offline'
    assert.equal(find(render(), 'SwipeRow').props.actions.length, 0)
  })

  test(`${os} a routine edit deep link becomes read-only without losing its local draft`, () => {
    const hooks = hookHarness()
    const computer = { id: 'a', status: 'online', access: 'owner', name: 'Host' }
    const store = { computers: [computer], selected: 'a', defaults: {}, projects: [], chats: [], language: 'en' }
    const { default: RoutineEdit } = load('app/routine-edit.tsx', os, {
      react: { ...hooks.react, useEffect() {} },
      '../runtime/store': { useStore: () => store, scoped: (host, id) => `${host}:${id}` },
      '../runtime/backgroundWork': { useBackgroundWork: () => ({}) },
      '../runtime/routineModel': routineModel,
      '@ramu/shared/routineTriggers': routineTriggers,
      '@ramu/shared/routineStarts': routineStarts,
      // The templates, scope and limit ask the host; this test is about the form keeping its draft.
      '../components/RoutineTemplateField': {
        TemplateField: 'TemplateField',
        useRoutineStarts: () => ({ starts: [], connected: null }),
      },
      '../components/RoutineOptions': new Proxy(
        { useTriggerStates: () => null },
        { get: (target, key) => (key in target ? target[key] : String(key)) },
      ),
      '../i18n': { useT: () => ({ newRoutine: 'New routine', save: 'Save' }), useSay: () => (text) => text },
      'expo-router': { useLocalSearchParams: () => ({ computer: 'a' }) },
    })
    const render = () => hooks.render(() => RoutineEdit())
    nodes(render())
      .find((node) => node.type === 'TextField' && node.props.maxLength === 100_000)
      .props.onChangeText('Keep my draft')
    computer.access = 'viewer'
    const readOnly = render()
    assert.equal(find(readOnly, 'TextField'), undefined)
    assert.equal(find(readOnly, 'GlassButton'), undefined)
    assert.ok(nodes(readOnly).some((node) => node.props.children === routineModel.VIEW_ONLY_ROUTINE_NOTICE.en))
    computer.access = 'owner'
    assert.equal(
      nodes(render()).find((node) => node.type === 'TextField' && node.props.maxLength === 100_000).props.value,
      'Keep my draft',
    )
    hooks.dispose()
  })
}

test('routine callbacks recheck the current host role before every RPC, including delayed callbacks', async () => {
  const hooks = hookHarness()
  const calls = []
  const computer = { id: 'a', status: 'online', access: 'owner' }
  const store = {
    computers: [computer],
    chats: [],
    appPreferences: {},
    language: 'en',
    invoke: async (host, method) => {
      calls.push([host, method])
      return []
    },
    refresh: async () => {},
  }
  const { BackgroundWorkProvider } = load('runtime/backgroundWork.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useEffect() {} },
    './store': { useStore: () => store },
    './routineModel': routineModel,
    './needsYouItems': { needsYouModel: () => null },
    '../storage': { readLastVisit: () => 0, readFailuresSeen: () => ({}) },
  })
  const render = () => hooks.render(() => BackgroundWorkProvider({ children: null })).props.value
  const original = render()
  const actions = [
    () => original.saveRoutine('a', {}),
    () => original.pauseRoutine('a', 'routine', true),
    () => original.deleteRoutine('a', 'routine'),
    () => original.runRoutineNow('a', 'routine'),
    () => original.previewRule('a', { kind: 'daily', at: '09:00' }, 'UTC'),
  ]
  computer.access = 'viewer'
  render()
  for (const action of actions) await assert.rejects(action, /view routines/)
  assert.equal(calls.length, 0)
  computer.access = 'owner'
  computer.status = 'offline'
  render()
  for (const action of actions) await assert.rejects(action, /Connect to this host/)
  assert.equal(calls.length, 0)
  computer.status = 'online'
  render()
  await original.pauseRoutine('a', 'routine', true)
  assert.equal(calls[0][1], 'routines.pause')
  assert.ok(calls.some((call) => call[1] === 'routines.list'))
  hooks.dispose()
})

test('under a covering screen the tabs keep the background work they last showed, then catch up when uncovered', () => {
  const hooks = hookHarness()
  let current = { needsYou: { needsYou: 1 } }
  const { HoldBackgroundWork } = load('runtime/backgroundWork.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useContext: () => current },
    './store': { useStore: () => ({}) },
    './needsYou': { buildNeedsYou: () => null },
    '../storage': { readLastVisit: () => 0, readFailuresSeen: () => ({}) },
  })
  let hold = false
  const shown = () => hooks.render(() => HoldBackgroundWork({ hold, children: null })).props.value
  const first = current
  assert.equal(shown(), first)
  hold = true
  current = { needsYou: { needsYou: 2 } }
  // A reply streaming in the chat on top changes the counts many times; nothing beneath is handed a new value.
  assert.equal(shown(), first)
  current = { needsYou: { needsYou: 3 } }
  assert.equal(shown(), first)
  hold = false
  assert.equal(shown(), current)
  hooks.dispose()
})

test('list tabs offer only Search unless they suppress it', () => {
  const { useTabActions } = load('components/Overlays.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ computers: [], selected: 'a' }) },
    '../i18n': { useT: () => ({ settings: 'Settings', searchTab: 'Search' }) },
  })
  assert.equal(useTabActions(null), null)
  assert.deepEqual(
    nodes(useTabActions())
      .filter((node) => node.type === 'HeaderButton')
      .map((node) => node.props.label),
    ['Search'],
  )
})

for (const os of ['ios', 'android']) {
  test(`${os} viewer routine lists suppress creation and explain the role`, () => {
    const hooks = hookHarness()
    const store = { selected: 'a', language: 'en', computers: [{ id: 'a', status: 'online', access: 'viewer' }] }
    let primary = 'unset'
    const { WorkRoutines } = load('components/WorkRoutines.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '../runtime/routineModel': routineModel,
      '@ramu/shared/routineList': routineList,
      './RoutineTools': { RoutineTools: 'RoutineTools' },
      '../runtime/keptState': { useKeptState: (_key, initial) => [initial, () => {}] },
      '../runtime/backgroundWork': {
        useBackgroundWork: () => ({ of: () => ({ routines: [], runs: [], loaded: true }) }),
      },
      './Overlays': {
        useTabActions: (action) => {
          primary = action
          return null
        },
      },
      './Screen': {
        Screen: 'Screen',
        Header: 'Header',
        LargeTitle: 'LargeTitle',
        PageScrollView: 'PageScrollView',
        useScrolledUnderBar: () => ({ scrolled: false }),
      },
      '../runtime/useLoadState': {
        useLoadState: (input) => ({
          state: load('../../../packages/shared/src/loadState.ts', 'ios', {}).loadState(input),
          slow: false,
          refreshing: false,
        }),
      },
      '../i18n': { useT: () => ({ routines: 'Routines', newRoutine: 'New routine' }), useSay: () => (text) => text },
      'react-native': { RefreshControl: 'RefreshControl' },
    })
    const tree = hooks.render(() => WorkRoutines({ tabs: 'WorkTabs' }))
    assert.equal(primary, null)
    assert.equal(find(tree, 'GlassButton'), undefined)
    assert.ok(nodes(tree).some((node) => node.props.children === routineModel.VIEW_ONLY_ROUTINE_NOTICE.en))
    hooks.dispose()
  })
}

test('the Routines tab searches and filters as the desktop does, and says when nothing matches', () => {
  const hooks = hookHarness()
  const sheet = hookHarness()
  const routine = (id, extra) => ({
    id,
    name: id,
    prompt: 'Work',
    projectId: 'p1',
    state: 'active',
    rule: { kind: 'daily', time: '09:00' },
    ...extra,
  })
  const routines = [routine('Triage'), routine('Backup', { state: 'paused' }), routine('Standup', { message: 'Hi' })]
  const store = { selected: 'a', language: 'en', projects: [], computers: [{ id: 'a', status: 'online' }] }
  const kept = {}
  const tools = load('components/RoutineTools.tsx', 'ios', {
    react: sheet.react,
    '@ramu/shared/routineList': routineList,
    '../i18n': { useSay: () => (text) => text },
    './ListTools': load('components/ListTools.tsx', 'ios', {
      react: sheet.react,
      '../i18n': { useSay: () => (text) => text },
      './ListSearch': { ListSearch: 'ListSearch' },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      './ui': { Chip: 'Chip', Sheet: 'Sheet' },
    }),
  })
  const { WorkRoutines } = load('components/WorkRoutines.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../runtime/routineModel': routineModel,
    '@ramu/shared/routineList': { ...routineList, showsRoutineTools: () => true },
    '../runtime/keptState': {
      useKeptState: (key, initial) => [kept[key] ?? initial, (value) => (kept[key] = value)],
    },
    './RoutineTools': { RoutineTools: 'RoutineTools' },
    './RoutineRow': { RoutineRow: 'RoutineRow' },
    '../runtime/backgroundWork': { useBackgroundWork: () => ({ of: () => ({ routines, runs: [], loaded: true }) }) },
    './Overlays': { useTabActions: () => null },
    './Screen': {
      Screen: 'Screen',
      Header: 'Header',
      LargeTitle: 'LargeTitle',
      PageScrollView: 'PageScrollView',
      useScrolledUnderBar: () => ({ scrolled: false }),
    },
    '../runtime/useLoadState': { useLoadState: () => ({ state: 'ready', slow: false, refreshing: false }) },
    '../i18n': { useT: () => ({ newRoutine: 'New routine' }), useSay: () => (text) => text },
    'react-native': { RefreshControl: 'RefreshControl' },
  })
  const page = () => hooks.render(() => WorkRoutines())
  const shown = (tree) =>
    nodes(tree)
      .filter((node) => node.type === 'RoutineRow')
      .map((node) => node.props.routine.name)
  let tree = page()
  assert.deepEqual(shown(tree), ['Standup', 'Triage', 'Backup'])
  const chips = () => find(tree, 'RoutineTools').props
  chips().onChange({ ...chips().view, state: 'paused' })
  tree = page()
  assert.deepEqual(shown(tree), ['Backup'])
  chips().onChange({ ...chips().view, query: 'nothing here' })
  tree = page()
  assert.deepEqual(shown(tree), [])
  assert.ok(nodes(tree).some((node) => node.props.title === 'No routines match'))
  const { entries } = chips()
  hooks.dispose()

  // The chips offer what the routines differ in; choosing in the sheet sets it and closes the sheet.
  let view = { ...routineList.ROUTINE_VIEW }
  const draw = () =>
    sheet.render(() => {
      const { type, props } = tools.RoutineTools({ entries, view, onChange: (next) => (view = next) })
      return type(props)
    })
  const chipLabels = () =>
    nodes(tree)
      .filter((node) => node.type === 'Chip')
      .map((node) => node.props.accessibilityLabel ?? node.props.label)
  tree = draw()
  assert.deepEqual(chipLabels(), ['State: All states', 'Kind: All kinds', 'Sort: Next run'])
  nodes(tree)
    .find((node) => node.props.accessibilityLabel === 'State: All states')
    .props.onPress()
  tree = draw()
  assert.equal(find(tree, 'Sheet').props.open, true)
  nodes(tree)
    .find((node) => node.type === 'SheetOption' && node.props.title === 'Paused')
    .props.onPress()
  tree = draw()
  assert.equal(find(tree, 'Sheet').props.open, false)
  assert.equal(view.state, 'paused')
  nodes(tree)
    .find((node) => node.props.label === 'Clear filters')
    .props.onPress()
  assert.equal(view.state, '')
  sheet.dispose()
})

/** The Issues list over stubbed lists; `extra` stands in for more of its modules. */
function issuesList(hooks, status, issues, extra = {}) {
  return load('components/WorkIssues.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': {
      useStore: () => ({ language: 'en', computers: [{ id: 'a', name: 'Mini', status }], projects: [] }),
    },
    '../runtime/issues': {
      rememberIssue() {},
      useHostIssues: () => ({
        capped: [],
        reading: [],
        ...issues,
        reload: async () => new Map(),
      }),
      useIssuePages: (lists) => ({ lists, more: false, loading: false, error: null, loadMore() {}, refresh() {} }),
      useIssueSearch: () => ({ answered: [], failed: [], searching: false, reload: async () => {} }),
    },
    './LoadMoreRow': { LoadMoreRow: 'LoadMoreRow' },
    './ListSearch': { ListSearch: 'ListSearch' },
    './Spinner': { Spinner: 'Spinner' },
    '../runtime/identities': {
      useIdentityView: () => ({ choices: [], only: null, toggle() {}, shows: () => true }),
    },

    '@ramu/shared/issues': load('../../../packages/shared/src/issues.ts', 'ios', {
      './chat/visibleMessage': { withHiddenContext: (text) => text },
    }),
    './Overlays': { useTabActions: () => null },
    './Screen': {
      Screen: 'Screen',
      Header: 'Header',
      LargeTitle: 'LargeTitle',
      PageScrollView: 'PageScrollView',
      useScrolledUnderBar: () => ({ scrolled: false }),
    },
    '../runtime/useLoadState': {
      useLoadState: (input) => ({
        state: load('../../../packages/shared/src/loadState.ts', 'ios', {}).loadState(input),
        slow: false,
        refreshing: false,
      }),
    },
    '../i18n': { useSay: () => (text) => text, ago: () => '' },
    'react-native': { RefreshControl: 'RefreshControl', Linking: { openURL: async () => {} }, View: 'View' },
    ...extra,
  }).WorkIssues
}

test('the Issues tab says why it is empty: an older host, every host offline, or no tracker connected', () => {
  const list = (available, issues = []) => ({ available, trackers: [], projects: [], issues, total: 0, errors: [] })
  const cases = [
    { status: 'online', issues: { lists: [], loaded: true, available: false }, title: 'Issues need a newer Ramu' },
    { status: 'offline', issues: { lists: [], loaded: true, available: false }, title: 'Mini is offline' },
    {
      status: 'online',
      issues: { lists: [{ host: 'a', list: list(false), stale: false }], loaded: true, available: false },
      title: 'No issue tracker connected',
    },
    {
      status: 'online',
      issues: { lists: [{ host: 'a', list: list(true), stale: false }], loaded: true, available: true },
      title: 'No open issues',
    },
  ]
  for (const { status, issues, title } of cases) {
    const hooks = hookHarness()
    const WorkIssues = issuesList(hooks, status, issues)
    const tree = hooks.render(() => WorkIssues({}))
    assert.equal(find(tree, 'Header').props.title, 'Issues')
    assert.equal(find(tree, 'Header').props.back, false)
    const empty = nodes(tree).filter((node) => node.type?.name === 'Nothing' || node.type === 'Nothing')
    assert.equal(empty.length, 1, title)
    assert.equal(empty[0].props.title, title)
    hooks.dispose()
  }
})

test('a tap on a listed issue opens its page, holding it offers its actions, and beside an open issue it takes its place', () => {
  const issue = {
    id: 'i',
    url: 'https://github.com/o/r/issues/12',
    tracker: 'github',
    key: 'o/r#12',
    title: 'Login fails',
    state: 'open',
    status: '',
    threads: [],
    pullRequests: [],
    updatedAt: 1,
  }
  const list = { available: true, trackers: [], projects: [], issues: [issue], total: 1, errors: [] }
  const issues = { lists: [{ host: 'a', list, stale: false }], loaded: true, available: true }
  const opened = []
  const hooks = hookHarness()
  const WorkIssues = issuesList(hooks, 'online', issues, {
    'expo-router': { useRouter: () => ({ push: (route) => opened.push(plain(route)) }) },
    './ListPane': { ListPane: 'ListPane' },
    '../runtime/openIssue': { issueRoute: (url) => ({ pathname: '/issue', params: { url } }) },
    './IssueStartOptions': { IssueStartOptions: 'IssueStartOptions' },
  })
  const draw = (props = {}) => hooks.render(() => WorkIssues(props))
  find(draw(), 'Row').props.onPress()
  assert.deepEqual(opened, [{ pathname: '/issue', params: { url: issue.url } }])
  assert.ok(!find(draw(), 'IssueStartOptions'))
  find(draw(), 'Row').props.onLongPress()
  assert.equal(find(draw(), 'IssueStartOptions').props.row.issue.key, 'o/r#12')

  const pane = draw({ pane: { openUrl: issue.url, open: (url) => opened.push(url) } })
  assert.equal(pane.type, 'ListPane')
  const row = find(pane, 'Row')
  assert.equal(row.props.accessibilityState.selected, true)
  row.props.onPress()
  assert.equal(opened[1], issue.url)
})

/** The issue page with a stubbed row, detail and actions; renders the page a shown issue draws. */
function issuePage({ found = {}, detail = {}, actions = {}, computers, os = 'ios' } = {}) {
  const calls = []
  const row = {
    host: 'a',
    projectName: 'r',
    issue: {
      id: 'i',
      url: 'https://github.com/o/r/issues/12',
      tracker: 'github',
      key: 'o/r#12',
      title: 'Login fails',
      state: 'open',
      status: '',
      excerpt: 'It starts so',
      threads: [],
      pullRequests: [],
      ...found.issue,
    },
  }
  const hosts = computers ?? [{ id: 'a', name: 'Mini', status: 'online' }]
  const action = (key, title, over) => ({ key, title, disabled: false, run: () => calls.push(key), ...over })
  const hooks = hookHarness()
  const { IssuePage } = load('components/IssuePage.tsx', os, {
    react: hooks.react,
    'expo-router': { useRouter: () => ({ push: (route) => calls.push(route) }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '../runtime/store': {
      useStore: () => ({
        language: 'en',
        computers: hosts,
        chats: [{ id: 'a:t', computerId: 'a', taskId: 't' }],
        drafts: {},
        isOnline: (id) => hosts.some((host) => host.id === id && host.status === 'online'),
        resolveChat: (host, task) => `${host}:${task}`,
      }),
    },
    '../runtime/issues': {
      useIssueRow: () => ({ row, state: 'shown', error: null, look: async () => calls.push('look'), ...found.answer }),
    },
    '../runtime/issueDetail': {
      useIssueDetail: () => ({
        detail: undefined,
        error: null,
        old: false,
        loading: false,
        reload: async () => calls.push('reload'),
        ...detail,
      }),
    },
    './IssueStartOptions': {
      useIssueActions: () => ({
        actions: [
          action('project', 'Start project', { disabled: !!actions.away }),
          action('plan', 'Start with plan first'),
        ],
        busy: false,
        away: null,
        ...actions,
      }),
    },
    '../runtime/openIssue': { openIssueLink() {} },
    '../runtime/openPullRequest': { openPullRequestLink: (_store, _router, host, url) => calls.push([host, url]) },
    '../runtime/feedback': {
      openLink: async (url) => calls.push(['browser', url]),
      copyText: async (url) => calls.push(['copy', url]),
      shareContent: async ({ url }) => calls.push(['share', url]),
    },
    '@ramu/shared/issues': realSharedModule('issues'),
    '@ramu/shared/pullRequestState': realSharedModule('pullRequestState'),
    '../i18n': { useSay: () => english, ago: () => '2d' },
    './TrackerMark': { TrackerMark: 'TrackerMark', trackerName: () => 'GitHub' },
  })
  const render = () => {
    const outer = IssuePage({ url: row.issue.url })
    return outer.type?.name === 'IssueView' ? hooks.render(() => outer.type(outer.props)) : outer
  }
  return { render, calls, hooks }
}
/** What a page's own small components draw, in place. */
const drawnParts = (tree) => [
  // What a small component wraps is in the page already, so it counts once.
  ...new Set(
    nodes(tree).flatMap((node) =>
      typeof node.type === 'function' && /^(Heading|IssueFacts|WorkOnIssue|Fact)$/.test(node.type.name)
        ? drawnParts(node.type(node.props))
        : [node],
    ),
  ),
]
const drawnText = (tree) =>
  drawnParts(tree)
    .filter((node) => node.type === 'T')
    .map((node) =>
      [node.props.children]
        .flat(Infinity)
        .filter((part) => typeof part === 'string')
        .join(''),
    )

test('an issue’s page draws at once from its row, and fills in as its tracker answers', () => {
  const opening = issuePage({ detail: { loading: true } })
  const tree = opening.render()
  assert.equal(find(tree, 'Header').props.title, '#12')
  assert.equal(find(tree, 'Header').props.subtitle, 'o/r')
  assert.ok(drawnText(tree).includes('Login fails'))
  // The start of the text stands until the whole of it comes, under the same name, so nothing jumps.
  assert.equal(find(tree, 'PullRequestMarkdown').props.text, 'It starts so')
  assert.ok(find(tree, 'LoadingLine'))
  assert.ok(!find(tree, 'PullRequestNote'))

  const full = issuePage({
    detail: {
      detail: {
        body: 'It starts so and goes on',
        author: { name: 'Ana' },
        createdAt: 1,
        assignees: [{ name: 'Budi' }],
        labels: [{ name: 'bug', color: 'ff0000' }],
        milestone: null,
        priority: null,
        comments: [{ id: 'c', author: { name: 'Citra' }, body: 'Same here', at: 1, url: null }],
        more: true,
      },
    },
  })
  const parts = drawnParts(full.render())
  const texts = drawnText(full.render())
  assert.deepEqual(
    parts.filter((node) => node.type === 'PullRequestMarkdown').map((node) => node.props.text),
    ['It starts so and goes on', 'Same here'],
  )
  assert.deepEqual(
    parts.filter((node) => node.type === 'Choice').map((node) => node.props.option.label),
    ['Budi', 'bug'],
  )
  assert.ok(texts.some((text) => text.includes('Opened by Ana')))
  // Only the facts the issue has.
  assert.ok(!texts.includes('Milestone') && !texts.includes('Priority') && !texts.includes('Work on this issue'))
  const rest = parts.find((node) => node.type === 'Button' && node.props.title === 'Read the rest on GitHub')
  rest.props.onPress()
  assert.deepEqual(full.calls, [['browser', 'https://github.com/o/r/issues/12']])
})

test('an issue’s page says why it shows only the start: offline, an older Ramu, or a failed read with Try again', () => {
  const note = (options) => {
    const page = issuePage(options)
    const tree = page.render()
    return {
      ...page,
      text: find(tree, 'PullRequestNote').props.children,
      again: nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'Try again'),
      bar: find(tree, 'PullRequestActionBar').props,
    }
  }
  const offline = note({ computers: [{ id: 'a', name: 'Mini', status: 'offline' }], actions: { away: 'a' } })
  assert.equal(offline.text, 'Mini is offline, so this is only the start of the issue.')
  assert.ok(!offline.again)
  assert.equal(offline.bar.primary, null)
  assert.equal(offline.bar.note.text, 'Work can start once Mini is back online.')

  const old = note({ detail: { error: 'Unknown method: issues.read', old: true } })
  assert.equal(old.text, 'Update Ramu on Mini to read the whole issue here.')
  assert.ok(!old.again)

  const failed = note({ detail: { error: 'Rate limited' } })
  assert.match(failed.text, /Rate limited/)
  failed.again.props.onPress()
  assert.deepEqual(failed.calls, ['reload'])

  const empty = issuePage({
    found: { issue: { excerpt: '' } },
    detail: { detail: { body: '', assignees: [], labels: [], comments: [] } },
  })
  assert.ok(drawnText(empty.render()).includes('No description.'))
})

for (const os of ['ios', 'android'])
  test(`${os} issue page keeps its main action at the bottom and the rest in its menu`, () => {
    const page = issuePage({ os })
    const bar = find(page.render(), 'PullRequestActionBar').props
    assert.equal(bar.primary.title, 'Start project')
    bar.primary.onPress()
    const menu = find(page.render(), 'Header').props.right.props
    assert.deepEqual(
      Array.from(menu.actions, (entry) => entry.label),
      ['Start with plan first', 'Open on GitHub', 'Copy link', 'Share'],
    )
    menu.actions[0].onPress()
    // Holding the key offers only what the link can do.
    find(page.render(), 'Chip').props.onLongPress()
    const held = nodes(page.render()).filter((node) => node.type === 'SheetOption')
    assert.deepEqual(
      held.map((node) => node.props.title),
      ['Open on GitHub', 'Copy link', 'Share'],
    )
    held[1].props.onPress()
    assert.deepEqual(page.calls, ['project', 'plan', ['copy', 'https://github.com/o/r/issues/12']])
  })

test('the work on an issue opens from its page, a thread this phone has as its own row', () => {
  const page = issuePage({
    found: {
      issue: {
        threads: [
          { taskId: 't', title: 'Fix it' },
          { taskId: 'u', title: 'Elsewhere', host: 'b' },
        ],
        pullRequests: [{ url: 'https://github.com/o/r/pull/7', number: 7, title: 'Fix login', state: 'merged' }],
      },
    },
  })
  const parts = drawnParts(page.render())
  assert.equal(parts.find((node) => node.type === 'ChatRow').props.chat.id, 'a:t')
  const rows = parts.filter((node) => node.type === 'Row')
  assert.deepEqual(
    rows.map((node) => node.props.accessibilityLabel),
    ['Elsewhere', '#7 Fix login, Merged'],
  )
  for (const row of rows) row.props.onPress()
  assert.deepEqual(plain(page.calls), [
    { pathname: '/chat/[id]', params: { id: 'b:u' } },
    ['a', 'https://github.com/o/r/pull/7'],
  ])
})

test('an issue opened without its row loads, or says why it can’t be shown with a way on', () => {
  const at = (answer) => issuePage({ found: { answer: { row: null, ...answer } } })
  assert.ok(find(at({ state: 'loading' }).render(), 'LoadingLine'))
  for (const [state, heading] of [
    ['offline', 'This issue could not be read'],
    ['failed', 'This issue could not be read'],
    ['missing', 'Issue not found'],
  ]) {
    const page = at({ state, error: state === 'failed' ? 'Timed out' : null })
    const tree = page.render()
    const texts = drawnText(tree)
    assert.equal(texts[0], heading)
    if (state === 'failed') assert.equal(texts[1], 'Timed out')
    for (const button of nodes(tree).filter((node) => node.type === 'Button')) button.props.onPress()
    assert.deepEqual(page.calls, [['browser', 'https://github.com/o/r/issues/12'], 'look'])
  }
})

for (const os of ['ios', 'android']) {
  test(`${os} viewer side questions stay readable and refuse retained ask/delete callbacks`, async () => {
    const hooks = hookHarness(),
      calls = [],
      confirmations = []
    const chat = { computerId: 'host', sessionId: 'parent', title: 'Parent' }
    let store = {
      language: 'en',
      computers: [{ id: 'host', status: 'online', access: 'owner' }],
      drafts: {},
      setDraft() {},
      subscribe: () => () => {},
      watch: () => () => {},
      invoke: async (...args) => {
        calls.push(args)
        return [
          {
            id: 'aside',
            quote: 'quote',
            createdAt: 1,
            messages: [{ id: 'm', role: 'user', text: 'existing question' }],
          },
        ]
      },
    }
    const { default: AsideScreen } = load('app/chat/[id]/aside.tsx', os, {
      react: hooks.react,
      'expo-router': { useLocalSearchParams: () => ({ id: 'chat' }) },
      '../../../runtime/store': { useStore: () => store, useChat: () => chat },
      // The screen's own aside reading, over this test's host.
      '../../../runtime/useThreadAsides': load('runtime/useThreadAsides.ts', os, {
        react: hooks.react,
        './store': { useStore: () => store },
      }),
      '../../../components/ui': { T: 'T', tap() {} },
      '../../../components/Composer': { Composer: 'Composer' },
      '../../../components/Keyboard': {
        useKeyboardInset: () => 0,
        useKeyboardHeight: () => ({ height: 0 }),
        KeyboardLift: 'KeyboardLift',
        ComposerDock: 'ComposerDock',
        tabBarDock: () => ({ gap: 0, inset: 0 }),
      },
      '../../../components/Screen': {
        Screen: 'Screen',
        Header: 'Header',
        HeaderButton: 'HeaderButton',
        PageKeyboardLegendList: 'PageKeyboardLegendList',
      },
      'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
      'react-native': { Alert: { alert: (...args) => confirmations.push(args) } },
    })
    const render = () => hooks.render(() => AsideScreen())
    render()
    await settle()
    let tree = render()
    // The thread's own composer keeps the unsent follow-up under its own draft key, which the access change keeps.
    const composer = find(tree, 'Composer')
    // One side chat per thread: Clear (trash) is the only header action; keep it across the access change.
    find(tree, 'Header').props.right.props.onPress()
    calls.length = 0
    store = { ...store, computers: [{ id: 'host', status: 'online', access: 'viewer' }] }
    tree = render()
    assert.equal(find(tree, 'Composer').props.draftKey, composer.props.draftKey)
    // A viewer cannot clear; the conversation stays readable.
    assert.equal(find(tree, 'Header').props.right, null)
    const list = find(tree, 'PageKeyboardLegendList')
    assert.ok(
      list.props.data
        .flatMap((item, index) => nodes(list.props.renderItem({ item, index })))
        // In the thread's own message bubble.
        .some((node) => node.props.text === 'existing question'),
    )
    await find(tree, 'Composer').props.onSend('unsent follow-up', 'send', [])
    confirmations[0][2].find((item) => item.style === 'destructive').onPress()
    await settle()
    assert.deepEqual(calls, [])
    hooks.dispose()
  })
}

/** A shared module and what it imports beside it, as they are. */
/** What a phone just did on a pull request, as the app keeps it, without React's subscription. */
function writesShown() {
  const shared = sharedModule('shownWrites')
  const shownWrites = shared.shownWriteStore()
  return { shared, runtime: { shownWrites, useShownWrites: () => shownWrites.all() } }
}

function sharedModule(path) {
  const url = new URL(`../../../packages/shared/src/${path}.ts`, import.meta.url)
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(url, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      URL,
      setTimeout,
      clearTimeout,
      require: (id) =>
        sharedModule(
          id.startsWith('@ramu/shared/')
            ? id.slice('@ramu/shared/'.length)
            : posix.normalize(posix.join(posix.dirname(path), id)),
        ),
    },
  )
  return module.exports
}

for (const os of ['ios', 'android']) {
  test(`${os} a quote in a sent message opens in full, and leads to where it was said once its sheet has closed`, () => {
    const hooks = hookHarness(),
      shown = [],
      waits = []
    const menu = { showQuote: (...args) => shown.push(args) }
    const { UserBubble } = load(
      'components/Transcript.tsx',
      os,
      {
        react: { ...require('react'), ...hooks.react, useContext: () => menu },
        './ui': { ...components, tap() {}, SHEET_SETTLE_MS: 400 },
        './QuoteSheet': { QuoteSheet: 'QuoteSheet' },
        '@ramu/shared/chat/composerDraft': sharedModule('chat/composerDraft'),
        '@ramu/shared/chat/referenceChip': {
          draftChip: (part) => ({ kind: part.kind, label: part.label, title: part.label }),
        },
        '../runtime/prose': { phoneProse: () => ({ size: 16, lineHeight: 24 }) },
      },
      { setTimeout: (run, ms) => waits.push([run, ms]) },
    )
    const render = (text) => hooks.render(() => UserBubble({ text, chat: { id: 'chat', computerId: 'a' } }))
    assert.equal(find(render('Nothing quoted'), 'QuoteSheet'), undefined)
    const text = '> The passage\n> in full\n\nAbout this'
    // The quote is a chip where it was written, and the words after it follow on the same line.
    const line = nodes(render(text)).find((node) => node.props?.tone === 'text')
    const parts = (node) =>
      typeof node === 'string'
        ? [node]
        : [node?.props?.children].flat(Infinity).flatMap((child) => (child ? parts(child) : []))
    const badge = nodes(line).find((node) => node.type === 'ReferenceBadge')
    assert.equal(badge.props.chip.kind, 'quote')
    assert.equal(badge.props.chip.label, 'The passage in full')
    assert.equal(badge.props.chip.title, 'Quote: The passage\nin full')
    assert.deepEqual(parts(line), [' ', 'About this'])
    assert.equal(find(render(text), 'QuoteSheet').props.quote, undefined)
    badge.props.onPress()
    const sheet = find(render(text), 'QuoteSheet')
    assert.equal(sheet.props.quote, 'The passage\nin full')
    assert.equal(sheet.props.onRemove, undefined)
    sheet.props.onClose()
    sheet.props.onFind(sheet.props.quote)
    assert.equal(find(render(text), 'QuoteSheet').props.quote, undefined)
    assert.deepEqual(shown, [])
    waits[0][0]()
    assert.equal(shown[0][0], 'The passage\nin full')
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} the native Markdown view gets a sent quote as a chip link in its place, and the chip opens the quote`, () => {
    const hooks = hookHarness()
    const React = require('react')
    const References = React.createContext({ openFile() {} })
    const { UserBubble } = load('components/Transcript.tsx', os, {
      react: { ...React, ...hooks.react, useContext: () => ({ openFile() {}, openUrl() {} }) },
      './ui': { ...components, tap() {}, SHEET_SETTLE_MS: 400 },
      './QuoteSheet': { QuoteSheet: 'QuoteSheet' },
      './Markdown': { ReferenceContext: References, ReferenceBadge: 'ReferenceBadge', Markdown: 'Markdown' },
      './NativeMarkdown': {
        nativeMarkdown: true,
        MessageSelectionMenuContext: React.createContext(null),
        TextMarkContext: React.createContext(null),
      },
      '@ramu/shared/chat/composerDraft': sharedModule('chat/composerDraft'),
      '@ramu/shared/chat/referenceChip': { draftChip: (part) => part },
      '../runtime/prose': { phoneProse: () => ({ size: 16, lineHeight: 24 }) },
    })
    const render = () =>
      hooks.render(() =>
        UserBubble({
          text: 'Before\n> The [passage] @src/b.ts\n\nSee @src/a.ts',
          chat: { id: 'chat', computerId: 'a' },
        }),
      )
    const provider = nodes(render()).find((node) => node.type === References.Provider || node.type === References)
    // Starting its own paragraph with the words after it beside it, escaped so they name no file, and the reference
    // left for the native view's chip.
    assert.equal(
      provider.props.children.props.text,
      'Before\n\n[The (passage) \\@src/b.ts](ramu-quote:0) See @src/a.ts',
    )
    provider.props.value.openQuote(0)
    assert.equal(find(render(), 'QuoteSheet').props.quote, 'The [passage] @src/b.ts')
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} viewer message menus keep copy/quote-new and refuse actions from an already open sheet`, () => {
    const calls = [],
      providerHooks = hookHarness(),
      sheetHooks = hookHarness(),
      actionHooks = hookHarness()
    let menu = {
      readOnly: false,
      hasSession: true,
      quote: () => calls.push('quote'),
      quoteNew: () => calls.push('new'),
      edit: () => calls.push('edit'),
      undo: () => calls.push('undo'),
      aside: () => calls.push('aside'),
    }
    let currentMenu = null
    const commonDeps = {
      './ui': { ...components, tap() {} },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '@ramu/shared/chat/messageActions': { messageActionEntries, hasMoreMessageActions },
      '../runtime/presentation': {
        afterDismissals: (run) => {
          run()
          return () => {}
        },
        whenUncovered: (run) => run(),
      },
      'expo-clipboard': { setStringAsync: async () => calls.push('copy') },
    }
    const providerComponent = load('components/Transcript.tsx', os, {
      react: { ...require('react'), ...providerHooks.react },
      ...commonDeps,
    })
    const actionComponent = load('components/Transcript.tsx', os, {
      react: { ...require('react'), ...actionHooks.react, useContext: () => currentMenu },
      ...commonDeps,
    })
    const renderProvider = () =>
      providerHooks.render(() => providerComponent.MessageMenuProvider({ actions: menu, children: null }))
    let provider = renderProvider()
    currentMenu = provider.props.value
    const root = actionComponent.TranscriptItemView({
      item: { kind: 'user', seq: 7, text: 'Original request' },
      chat: { id: 'chat' },
    })
    const block = nodes(root).find((node) => node.type?.name === 'TranscriptBlock')
    const action = block.type(block.props)
    const actionTree = actionHooks.render(() => action.type(action.props))
    const optionTitles = (tree) =>
      nodes(tree)
        .filter((node) => node.type === 'SheetOption')
        .map((node) => node.props.title)
    const pressOption = (tree, title) =>
      nodes(tree)
        .find((node) => node.type === 'SheetOption' && node.props.title === title)
        .props.onPress()
    // Without the native Markdown view (the web build), a long press or More button opens the bottom sheet.
    find(actionTree, 'Pressable').props.onLongPress()
    provider = renderProvider()
    const sheetNode = provider.props.children[1]
    const openTree = sheetHooks.render(() => sheetNode.type(sheetNode.props))
    assert.ok(optionTitles(openTree).includes('Change message'))
    // Read-only viewer cannot run mutating actions even from an already open sheet.
    menu = { ...menu, readOnly: true }
    provider = renderProvider()
    const lockedSheet = provider.props.children[1]
    const lockedTree = sheetHooks.render(() => lockedSheet.type(lockedSheet.props))
    assert.deepEqual(optionTitles(lockedTree), ['Copy', 'Select text', 'Quote in new thread'])
    for (const label of ['Change message', 'Undo file changes from here', 'Ask a side question about this message'])
      pressOption(openTree, label)
    assert.deepEqual(calls, [])
    pressOption(lockedTree, 'Copy')
    pressOption(lockedTree, 'Quote in new thread')
    assert.deepEqual(calls, ['copy', 'new'])
    providerHooks.dispose()
    sheetHooks.dispose()
    actionHooks.dispose()
  })
}

test('a late answer shows as a note naming each question and its answer, and leads back to the question', () => {
  const calls = [],
    hooks = hookHarness()
  const menu = { readOnly: false, goTo: (id) => calls.push(`goTo:${id}`) }
  const component = load('components/Transcript.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react, useContext: () => menu },
    './ui': new Proxy({ tap() {} }, { get: (ui, key) => (key in ui ? ui[key] : String(key)) }),
  })
  const root = component.TranscriptItemView({
    item: {
      kind: 'user',
      seq: 9,
      text: 'Answer to your earlier question (request q-1). Apply these answers if still relevant; if work is already complete, explain any changes needed.\n\nWhich **plan**?\nStarter',
    },
    chat: { id: 'chat' },
  })
  const block = nodes(root).find((node) => node.type?.name === 'TranscriptBlock')
  const note = block.type(block.props)
  assert.equal(note.type.name, 'AnsweredNote')
  const drawn = hooks.render(() => note.type(note.props))
  const texts = nodes(drawn)
    .filter((node) => node.type === 'T')
    .map((node) => [node.props.children].flat().join(''))
  assert.ok(texts.includes('Answered 1 question'))
  assert.ok(texts.includes('Which plan?'))
  assert.ok(texts.includes('Starter'))
  assert.ok(!nodes(drawn).some((node) => node.type?.name === 'UserBubble'))
  find(drawn, 'Pressable').props.onPress()
  assert.deepEqual(calls, ['goTo:q-1'])
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} selecting message text uses the native menu, whose More opens the message's actions`, () => {
    const calls = [],
      providerHooks = hookHarness(),
      actionHooks = hookHarness()
    const { createContext } = require('react')
    const selectionMenu = createContext(null)
    let menu = {
      readOnly: false,
      hasSession: true,
      quote: (text) => calls.push(`quote:${text}`),
      quoteNew: (text) => calls.push(`new:${text}`),
      edit: () => calls.push('edit'),
      undo: () => calls.push('undo'),
      aside: (text, from) => calls.push(`aside:${text}:${from}`),
    }
    let currentMenu = null
    const commonDeps = {
      './ui': { ...components, tap() {} },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '@ramu/shared/chat/messageActions': { messageActionEntries, hasMoreMessageActions },
      './NativeMarkdown': {
        nativeMarkdown: true,
        MessageSelectionMenuContext: selectionMenu,
        TextMarkContext: createContext(null),
      },
      'expo-clipboard': { setStringAsync: async () => calls.push('copy') },
    }
    const providerComponent = load('components/Transcript.tsx', os, {
      react: { ...require('react'), ...providerHooks.react },
      ...commonDeps,
    })
    const actionComponent = load('components/Transcript.tsx', os, {
      react: { ...require('react'), ...actionHooks.react, useContext: () => currentMenu },
      ...commonDeps,
    })
    const renderProvider = () =>
      providerHooks.render(() => providerComponent.MessageMenuProvider({ actions: menu, children: null }))
    let provider = renderProvider()
    currentMenu = provider.props.value
    const root = actionComponent.TranscriptItemView({
      item: { kind: 'user', seq: 7, text: 'Original request' },
      chat: { id: 'chat' },
    })
    const block = nodes(root).find((node) => node.type?.name === 'TranscriptBlock')
    const action = block.type(block.props)
    const selecting = () => actionHooks.render(() => action.type(action.props))
    const provided = selecting()
    // No bar of its own: the message is wrapped only in the native menu's actions, with no long-press handler.
    assert.equal(provided.type, selectionMenu.Provider)
    assert.equal(
      nodes(provided).find((node) => node.type === 'Pressable'),
      undefined,
    )
    provided.props.value.quote('picked words')
    provided.props.value.aside('picked words')
    provided.props.value.more()
    assert.deepEqual(calls, ['quote:picked words', 'aside:picked words:user'])
    provider = renderProvider()
    const sheetNode = provider.props.children[1]
    const openTree = providerHooks.render(() => sheetNode.type(sheetNode.props))
    assert.ok(nodes(openTree).some((node) => node.type === 'SheetOption' && node.props.title === 'Change message'))
    // A viewer can still quote in a new thread, but the menu offers no aside.
    menu = { ...menu, readOnly: true }
    currentMenu = renderProvider().props.value
    assert.equal(selecting().props.value.aside, undefined)
    providerHooks.dispose()
    actionHooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} viewer thread actions keep copying and refuse retained writes and deletion confirmation`, async () => {
    const hooks = hookHarness(),
      calls = [],
      alerts = [],
      copied = []
    let store = {
      language: 'en',
      computers: [{ id: 'host', status: 'online', access: 'owner' }],
      chats: [],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        return args[1] === 'routines.ofThreads' ? { routines: [], reminders: 0 } : []
      },
      refresh: async () => {},
    }
    const { ChatActionsSheet } = load('components/ChatActions.tsx', os, {
      react: hooks.react,
      'expo-clipboard': { setStringAsync: async (text) => copied.push(text) },
      '../runtime/identities': { useHostIdentities: () => null, projectIdentity: () => null },
      '../runtime/store': { useStore: () => store },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '../runtime/groupRuns': { runsBy },
      '@ramu/shared/chat/taskRemoval': taskRemoval,
      'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    })
    const chat = {
      computerId: 'host',
      taskId: 'task',
      title: 'Thread',
      status: 'idle',
      pinnedAt: null,
      mode: 'current',
    }
    const render = () => hooks.render(() => ChatActionsSheet({ chat, open: true, onClose() {} }))
    const row = (tree, label) => nodes(tree).find((node) => node.type === 'SheetOption' && node.props.title === label)
    let tree = render()
    const pin = row(tree, 'Pin'),
      rename = row(tree, 'Rename…'),
      archive = row(tree, 'Archive')
    row(tree, 'Delete…').props.onPress()
    await settle()
    assert.equal(alerts.length, 1)
    calls.length = 0
    store = { ...store, computers: [{ id: 'host', status: 'online', access: 'viewer' }] }
    tree = render()
    assert.ok(row(tree, 'Copy conversation as text'))
    // A link is written here, so it asks the host for nothing.
    row(tree, 'Copy link').props.onPress()
    await settle()
    assert.deepEqual(copied, ['[Thread](ramu-thread:task)'])
    assert.deepEqual(calls, [])
    for (const label of ['Pin', 'Rename…', 'Archive', 'Delete…']) assert.equal(row(tree, label), undefined)
    pin.props.onPress()
    rename.props.onPress()
    archive.props.onPress()
    alerts[0][2].find((item) => item.style === 'destructive').onPress()
    await settle()
    assert.deepEqual(calls, [])
    assert.equal(find(render(), 'TextInput'), undefined)
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} the mobile store blocks retained viewer writes before transport and preserves permitted request answers`, async () => {
    const hooks = hookHarness(),
      refs = [],
      calls = []
    class HostError extends Error {
      constructor(message, status = 0) {
        super(message)
        this.status = status
      }
    }
    const initial = {
      computers: [{ id: 'a', name: 'Host', status: 'online', access: 'owner' }],
      chats: [{ id: 'a:chat', computerId: 'a', taskId: 'task', sessionId: 'session' }],
      projects: [],
      drafts: {},
      outbox: [],
    }
    const { StoreProvider } = load('runtime/store.tsx', os, {
      './hostConnection': hostConnection,
      react: {
        ...hooks.react,
        createContext: () => ({ Provider: 'Store' }),
        useEffect() {},
        useRef(value) {
          const ref = hooks.react.useRef(value)
          refs.push(ref)
          return ref
        },
      },
      'react-native': { AppState: { currentState: 'active' } },
      '../storage': {
        readLocal: (defaults) => ({ ...defaults, ...initial }),
        writeLocal() {},
        readOutbox: () => null,
        writeOutbox() {},
        onOtherTab: () => () => {},
        oneTabAtATime: (_name, work) => work(),
        readSendJournal: () => [],
        readDrafts: () => null,
        writeDrafts: () => {},
        writeSendJournal() {},
      },
      './transport': { HostError, SuspendedError: class extends HostError {} },
      './newChatHost': { newChatHost: () => 'a' },
    })
    const render = () => hooks.render(() => StoreProvider({ children: null })).props.store
    const retained = render(),
      current = refs[0]
    refs[1].current.set('a', {
      controller: new AbortController(),
      client: {
        invoke: async (...args) => {
          calls.push(args)
          return []
        },
      },
    })
    current.current.computers[0].access = 'viewer'
    for (const method of ['agent.submit', 'agent.stop', 'agent.goal.control', 'tasks.rename', 'remote.status'])
      await assert.rejects(retained.invoke('a', method), /view-only/)
    await assert.rejects(retained.send('a:chat', 'keep this draft'), /view-only/)
    await assert.rejects(
      retained.createChat({ computerId: 'a', projectId: 'standalone', text: 'new draft' }),
      /view-only/,
    )
    assert.deepEqual(current.current.outbox, [])
    assert.equal(current.current.chats.length, 1)
    for (const method of [
      'agent.replyPermission',
      'agent.replyQuestion',
      'agent.replyElicitation',
      'agent.dismissQuestion',
    ])
      await retained.invoke('a', method)
    assert.deepEqual(
      calls.map(([method]) => method),
      ['agent.replyPermission', 'agent.replyQuestion', 'agent.replyElicitation', 'agent.dismissQuestion'],
    )
    current.current.computers[0].access = 'owner'
    await retained.invoke('a', 'tasks.rename', 'task', 'New title')
    assert.equal(calls.at(-1)[0], 'tasks.rename')
    // Stop is the desktop's: the turn, not agent.stop, which also closes the agent.
    await retained.stop(current.current.chats[0].id)
    assert.equal(
      calls.find(([method]) => method.startsWith('agent.stop') || method === 'agent.interrupt')[0],
      'agent.interrupt',
    )
    hooks.dispose()
  })

  test(`${os} a sent message's draft leaves the saved drafts at once, so closing the app cannot bring it back`, () => {
    const hooks = hookHarness(),
      refs = [],
      written = []
    const initial = {
      computers: [{ id: 'a', name: 'Host', status: 'online', access: 'owner' }],
      chats: [{ id: 'a:chat', computerId: 'a', taskId: 'task', sessionId: 'session' }],
      projects: [],
      drafts: { 'a:chat': 'check 6 kill', 'a:other': 'keep me' },
      outbox: [],
    }
    const { StoreProvider } = load('runtime/store.tsx', os, {
      './hostConnection': hostConnection,
      react: {
        ...hooks.react,
        createContext: () => ({ Provider: 'Store' }),
        // Effects never run here, as the 400 ms draft save never fires when the app is closed right after a send.
        useEffect() {},
        useRef(value) {
          const ref = hooks.react.useRef(value)
          refs.push(ref)
          return ref
        },
      },
      'react-native': { AppState: { currentState: 'active' } },
      '../storage': {
        readLocal: (defaults) => ({ ...defaults, ...initial }),
        writeLocal() {},
        readOutbox: () => null,
        writeOutbox() {},
        onOtherTab: () => () => {},
        oneTabAtATime: (_name, work) => work(),
        readSendJournal: () => [],
        readDrafts: () => null,
        writeDrafts: (drafts) => written.push({ ...drafts }),
        writeSendJournal() {},
      },
      './transport': { HostError: class extends Error {}, SuspendedError: class extends Error {} },
      './newChatHost': { newChatHost: () => 'a' },
    })
    const store = hooks.render(() => StoreProvider({ children: null })).props.store
    assert.equal(store.clearComposerDraft('a:chat', { text: 'check 6 kill' }), true)
    assert.equal(written.length, 1)
    assert.equal(written[0]['a:chat'], '')
    assert.equal(written[0]['a:other'], 'keep me')
    // A draft edited since the send began is not the sent one: nothing is cleared or written.
    assert.equal(store.clearComposerDraft('a:other', { text: 'changed' }), false)
    assert.equal(written.length, 1)
    hooks.dispose()
  })

  test(`${os} a viewer role change during the outbox paint yield keeps the pending message unsent`, async () => {
    const hooks = hookHarness(),
      refs = [],
      calls = []
    class HostError extends Error {}
    const initial = {
      computers: [{ id: 'a', name: 'Host', status: 'online', access: 'owner' }],
      chats: [{ id: 'a:chat', computerId: 'a', taskId: 'task', sessionId: 'session' }],
      projects: [],
      drafts: {},
      outbox: [],
    }
    const { StoreProvider } = load('runtime/store.tsx', os, {
      './hostConnection': hostConnection,
      react: {
        ...hooks.react,
        createContext: () => ({ Provider: 'Store' }),
        useEffect() {},
        useRef(value) {
          const ref = hooks.react.useRef(value)
          refs.push(ref)
          return ref
        },
      },
      'react-native': { AppState: { currentState: 'active' } },
      '../storage': {
        readLocal: (defaults) => ({ ...defaults, ...initial }),
        writeLocal() {},
        readOutbox: () => null,
        writeOutbox() {},
        onOtherTab: () => () => {},
        oneTabAtATime: (_name, work) => work(),
        readSendJournal: () => [],
        readDrafts: () => null,
        writeDrafts: () => {},
        writeSendJournal() {},
      },
      './transport': { HostError, SuspendedError: class extends HostError {} },
    })
    const store = hooks.render(() => StoreProvider({ children: null })).props.store
    const current = refs[0]
    refs[1].current.set('a', {
      controller: new AbortController(),
      client: {
        invoke: async (...args) => {
          calls.push(args)
          return []
        },
      },
    })
    current.current.computers[0].status = 'online'
    await store.send('a:chat', 'pending text', 'queue')
    current.current.computers[0].access = 'viewer'
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(calls, [])
    assert.equal(current.current.outbox.length, 1)
    assert.equal(current.current.outbox[0].text, 'pending text')
    assert.equal(current.current.outbox[0].state, 'waiting')
    assert.match(current.current.outbox[0].error, /view-only/)
    hooks.dispose()
  })
}

test('a chat’s first message carries the model picked for it to the agent it starts', async () => {
  const hooks = hookHarness(),
    refs = [],
    calls = []
  const initial = {
    computers: [{ id: 'a', name: 'Host', status: 'online', access: 'owner' }],
    chats: [{ id: 'a:chat', computerId: 'a', taskId: 'task', sessionId: null, items: [], queue: [] }],
    projects: [],
    drafts: {},
    outbox: [],
  }
  const { StoreProvider } = load('runtime/store.tsx', 'ios', {
    './hostConnection': hostConnection,
    react: {
      ...hooks.react,
      createContext: () => ({ Provider: 'Store' }),
      useEffect() {},
      useRef(value) {
        const ref = hooks.react.useRef(value)
        refs.push(ref)
        return ref
      },
    },
    'react-native': { AppState: { currentState: 'active' } },
    '../storage': {
      readLocal: (defaults) => ({ ...defaults, ...initial }),
      writeLocal() {},
      readOutbox: () => null,
      writeOutbox() {},
      onOtherTab: () => () => {},
      oneTabAtATime: (_name, work) => work(),
      readSendJournal: () => [],
      readDrafts: () => null,
      writeDrafts: () => {},
      writeSendJournal() {},
    },
    './transport': { HostError: class extends Error {}, SuspendedError: class extends Error {} },
  })
  const store = hooks.render(() => StoreProvider({ children: null })).props.store
  refs[1].current.set('a', {
    controller: new AbortController(),
    client: {
      invoke: async (...args) => {
        calls.push(args)
        return args[0] === 'agent.start' ? { id: 'session' } : []
      },
    },
  })
  refs[0].current.computers[0].status = 'online'
  await store.send('a:chat', 'Hello', 'send', [], [], {
    provider: 'codex',
    model: 'gpt',
    effort: 'high',
    settings: { access: 'ask', autoFallback: false },
  })
  await new Promise((resolve) => setTimeout(resolve, 10))
  const settings = calls.find(([method]) => method === 'agent.start')[3]
  assert.deepEqual(
    [settings.provider, settings.model, settings.effort, settings.access, settings.autoFallback],
    ['codex', 'gpt', 'high', 'ask', false],
  )
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} a message that cannot go out holds back its own thread only, and nothing is sent twice`, async () => {
    const hooks = hookHarness(),
      refs = [],
      sent = []
    class HostError extends Error {}
    const thread = (id) => ({ id: `a:${id}`, computerId: 'a', taskId: id, sessionId: id, items: [], queue: [] })
    const held = (id, state, extra) => ({
      id,
      chatId: 'a:one',
      computerId: 'a',
      kind: 'message',
      text: id,
      mode: 'queue',
      state,
      ...extra,
    })
    const initial = {
      computers: [{ id: 'a', name: 'Host', status: 'online', access: 'owner' }],
      chats: [thread('one'), thread('two')],
      projects: [],
      drafts: {},
      outbox: [
        held('for a thread not listed', 'waiting', { chatId: 'a:gone' }),
        held('in doubt', 'uncertain'),
        held('behind it', 'waiting'),
      ],
    }
    const { StoreProvider } = load(
      'runtime/store.tsx',
      os,
      {
        './hostConnection': hostConnection,
        react: {
          ...hooks.react,
          createContext: () => ({ Provider: 'Store' }),
          useEffect() {},
          useRef(value) {
            const ref = hooks.react.useRef(value)
            refs.push(ref)
            return ref
          },
        },
        'react-native': { AppState: { currentState: 'active' } },
        '../storage': {
          readLocal: (defaults) => ({ ...defaults, ...initial }),
          writeLocal() {},
          readOutbox: () => null,
          writeOutbox() {},
          onOtherTab: () => () => {},
          oneTabAtATime: (_name, work) => work(),
          readSendJournal: () => [],
          readDrafts: () => null,
          writeDrafts: () => {},
          writeSendJournal() {},
        },
        './transport': { HostError, SuspendedError: class extends HostError {} },
      },
      {
        // The hold on a sent message is a minute long; it must not keep the test running.
        setTimeout: (run, ms) => {
          const timer = setTimeout(run, ms)
          if (ms > 1000) timer.unref()
          return timer
        },
      },
    )
    const store = hooks.render(() => StoreProvider({ children: null })).props.store
    const current = refs[0]
    refs[1].current.set('a', {
      controller: new AbortController(),
      client: {
        invoke: async (method, ...args) => {
          if (method !== 'agent.submit') throw new HostError('No lists in this test')
          // A follow-up goes under its own request id, which the host takes once.
          sent.push([args[0], args[1]].join(': '))
        },
      },
    })
    current.current.computers[0].status = 'online'
    const later = () => new Promise((resolve) => setTimeout(resolve, 20))
    await store.send('a:two', 'other thread', 'queue')
    await later()
    assert.deepEqual(sent, ['two: other thread'])
    // Taking the stuck message away lets the rest of its thread go, once.
    store.cancelOutbox('in doubt')
    await later()
    await store.send('a:two', 'another', 'queue')
    await later()
    assert.equal(sent.filter((call) => call === 'one: behind it').length, 1)
    assert.equal(new Set(sent).size, sent.length, 'nothing is sent twice')
    assert.equal(current.current.outbox.find((item) => item.chatId === 'a:gone').state, 'waiting')
    hooks.dispose()
  })
  test(`${os} a message shows before its new model reaches the host, goes after it, and never on the old one`, async () => {
    const hooks = hookHarness(),
      refs = [],
      calls = []
    class HostError extends Error {
      refused = true
    }
    const settings = { provider: 'claude-code', model: 'old', effort: null, accountId: 'work', access: 'edits' }
    const initial = {
      computers: [{ id: 'a', name: 'Host', status: 'online', access: 'owner' }],
      chats: [
        {
          id: 'a:one',
          computerId: 'a',
          taskId: 'one',
          sessionId: 'one',
          items: [],
          queue: [{ id: 'q', text: 'Later', mode: 'queue' }],
          provider: 'claude-code',
          model: 'old',
          effort: '',
          settings,
        },
      ],
      projects: [],
      drafts: {},
      outbox: [],
    }
    const { StoreProvider } = load(
      'runtime/store.tsx',
      os,
      {
        './hostConnection': hostConnection,
        react: {
          ...hooks.react,
          createContext: () => ({ Provider: 'Store' }),
          // Only the subscription to waiting changes runs, as a render would pick up a change.
          useEffect(run, deps) {
            if (run.toString().includes('pending.subscribe')) hooks.react.useEffect(run, deps)
          },
          useRef(value) {
            const ref = hooks.react.useRef(value)
            refs.push(ref)
            return ref
          },
        },
        'react-native': { AppState: { currentState: 'active' } },
        '../storage': {
          readLocal: (defaults) => ({ ...defaults, ...initial }),
          writeLocal() {},
          readOutbox: () => null,
          writeOutbox() {},
          onOtherTab: () => () => {},
          oneTabAtATime: (_name, work) => work(),
          readSendJournal: () => [],
          readDrafts: () => null,
          writeDrafts: () => {},
          writeSendJournal() {},
        },
        './transport': { HostError, SuspendedError: class extends HostError {} },
      },
      {
        setTimeout: (run, ms) => {
          const timer = setTimeout(run, ms)
          if (ms > 1000) timer.unref()
          return timer
        },
      },
    )
    const render = () => hooks.render(() => StoreProvider({ children: null })).props.store
    let store = render()
    const current = refs[0]
    let answer = deferred()
    refs[1].current.set('a', {
      controller: new AbortController(),
      client: {
        invoke: async (method, ...args) => {
          if (!method.startsWith('agent.')) throw new HostError('No lists in this test')
          calls.push([method, ...args])
          if (method === 'agent.get') return { settings }
          if (
            ['agent.configure', 'agent.sendQueuedNow', 'agent.sendAllQueuedNow', 'agent.steerAllQueued'].includes(
              method,
            )
          )
            return answer.promise
        },
      },
    })
    current.current.computers[0].status = 'online'
    const later = () => new Promise((resolve) => setTimeout(resolve, 20))
    const configure = { provider: 'codex', model: 'new', effort: 'low' }
    await store.send('a:one', 'Steer it', 'steer', [], [], configure)
    assert.equal(calls.length, 0, 'shown before the host is asked for anything')
    assert.equal(current.current.outbox[0].text, 'Steer it')
    assert.equal(render().chats[0].model, 'new')
    await later()
    // A read that started before the host answered cannot bring the old model back.
    assert.equal(render().chats[0].model, 'new')
    assert.deepEqual(
      calls.map(([method]) => method),
      ['agent.get', 'agent.configure'],
    )
    // Switching provider leaves the old one's account behind and keeps the rest.
    assert.deepEqual(JSON.parse(JSON.stringify(calls[1][2])), {
      provider: 'codex',
      model: 'new',
      effort: 'low',
      access: 'edits',
    })
    answer.resolve()
    await later()
    const [method, session, text, mode, , , requestId] = JSON.parse(JSON.stringify(calls[2]))
    assert.deepEqual([method, session, text, mode], ['agent.submit', 'one', 'Steer it', 'steer'])
    assert.equal(typeof requestId, 'string')
    assert.equal(current.current.outbox[0].configure, undefined)

    // A model the host refuses: the message stays, marked, and never goes out on the old one.
    current.current.outbox = []
    calls.length = 0
    answer = deferred()
    await store.send('a:one', 'Not on the old model', 'steer', [], [], configure)
    await later()
    answer.reject(new HostError('That model is gone.'))
    await later()
    assert.equal(
      calls.some(([method]) => method === 'agent.submit'),
      false,
    )
    const kept = current.current.outbox.find((item) => item.text === 'Not on the old model')
    assert.equal(kept.state, 'refused')
    assert.match(kept.error, /That model is gone\./)

    // Steering a queued message shows at once, and a refusal puts it back.
    answer = deferred()
    store = render()
    store.steerQueued('a:one', 'q')
    assert.deepEqual(JSON.parse(JSON.stringify(render().queueActions)), { q: 'steer' })
    answer.reject(new HostError('It was already sent.'))
    await later()
    assert.deepEqual(JSON.parse(JSON.stringify(render().queueActions)), {})

    // Send all names what waited when it was pressed, and only in this thread.
    answer = deferred()
    const waitingRow = (id, more) => ({ id, text: id, mode: 'queue', ...more })
    current.current.chats = current.current.chats.map((chat) => ({
      ...chat,
      queue: chat.id === 'a:one' ? [waitingRow('q'), waitingRow('r', { held: true }), waitingRow('s')] : chat.queue,
    }))
    store = render()
    store.sendAllQueued('a:one', 'send')
    assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['agent.sendAllQueuedNow', 'one', ['q', 's']])
    assert.deepEqual(JSON.parse(JSON.stringify(render().queueActions)), { q: 'send', s: 'send' })
    answer.reject(new HostError('The turn is still starting.'))
    await later()
    assert.deepEqual(JSON.parse(JSON.stringify(render().queueActions)), {})
    answer = deferred()
    render().sendAllQueued('a:one', 'steer')
    assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['agent.steerAllQueued', 'one', ['q', 's']])
    assert.deepEqual(JSON.parse(JSON.stringify(render().queueActions)), { q: 'steer', s: 'steer' })
    answer.resolve()
    await later()
    assert.deepEqual(JSON.parse(JSON.stringify(render().queueActions)), {})
    hooks.dispose()
  })
  test(`${os} a viewer outbox item explains its paused delivery and keeps local cancellation available`, () => {
    const hooks = hookHarness(),
      alerts = []
    const { OutboxFooter } = load('components/Outbox.tsx', os, {
      react: hooks.react,
      '../runtime/store': {
        useStore: () => ({
          language: 'en',
          computers: [{ id: 'a', access: 'viewer' }],
          outbox: [],
          isOnline: () => true,
          cancelOutbox: () => 'kept text',
        }),
      },
      '../runtime/transcript': mobileTranscript,
      '../i18n': { useT: () => ({ branchReviewBases: 'Review bases' }) },
      './ui': { T: 'T', tap() {} },
      'react-native': {
        Alert: { alert: (...args) => alerts.push(args) },
        ActionSheetIOS: { showActionSheetWithOptions: (options) => alerts.push(options) },
      },
    })
    const tree = hooks.render(() =>
      OutboxFooter({
        item: { id: 'pending', computerId: 'a', text: 'kept text', state: 'review', mode: 'queue' },
        computer: 'Host',
        onEdit() {},
      }),
    ).props.status
    // The line says it shortly; the whole notice is one tap away.
    nodes(tree)
      .find((node) => node.props.title === 'Details')
      .props.onPress()
    assert.ok(alerts[0].includes(viewerAccess.VIEW_ONLY_WRITE_NOTICE.en))
    assert.equal(
      nodes(tree).some((node) => node.props.accessibilityLabel === 'Review bases'),
      false,
    )
    find(tree, 'Pressable').props.onPress()
    assert.equal(alerts.length, 2)
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} viewer project menus keep local actions and block retained removal and delayed navigation`, async () => {
    const hooks = hookHarness(),
      calls = [],
      alerts = [],
      timers = [],
      routes = []
    let store = {
      chats: [],
      language: 'en',
      computers: [{ id: 'a', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      refresh: async () => {},
      invoke: async (...args) => calls.push(args),
    }
    const { ProjectActionsSheet } = load(
      'components/ChatActions.tsx',
      os,
      {
        '../runtime/identities': { useHostIdentities: () => null, projectIdentity: () => null },
        react: hooks.react,
        '../runtime/store': { useStore: () => store },
        '../i18n': { useT: () => actionSettingsCopy },
        './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
        '../runtime/groupRuns': { runsBy },
        'expo-router': { useRouter: () => ({ push: (route) => routes.push(route) }) },
        'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
      },
      { setTimeout: (run) => timers.push(run) },
    )
    const render = () =>
      hooks.render(() =>
        ProjectActionsSheet({
          project: { id: 'a:p', computerId: 'a', name: 'Project', root: '/project', repos: [] },
          open: true,
          onClose() {},
        }),
      )
    const row = (tree, label) => nodes(tree).find((node) => node.type === 'SheetOption' && node.props.title === label)
    let tree = render()
    const rename = row(tree, 'Rename'),
      manage = row(tree, 'Manage actions')
    row(tree, 'Open terminal').props.onPress()
    row(tree, 'Remove repository…').props.onPress()
    store = { ...store, computers: [{ id: 'a', access: 'viewer' }] }
    tree = render()
    for (const label of [
      'Rename',
      'Manage actions',
      'Names for Auto…',
      'Browse files',
      'Open terminal',
      'Remove repository…',
    ])
      assert.equal(row(tree, label), undefined)
    assert.ok(row(tree, 'Copy folder path'))
    assert.ok(row(tree, 'New thread'))
    rename.props.onPress()
    manage.props.onPress()
    alerts[0][2].find((item) => item.style === 'destructive').onPress()
    timers.splice(0).forEach((run) => run())
    await settle()
    assert.deepEqual(calls, [])
    assert.deepEqual(routes, [])
    assert.equal(find(render(), 'TextField'), undefined)
    row(tree, 'New thread').props.onPress()
    timers.splice(0).forEach((run) => run())
    assert.equal(routes[0].pathname, '/new')
    hooks.dispose()
  })

  test(`${os} project routing preserves its draft and refuses an old save after viewer access or target change`, async () => {
    const hooks = hookHarness(),
      calls = []
    let store = {
      language: 'en',
      computers: [{ id: 'a', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      refresh: async () => {},
      invoke: async (...args) => calls.push(args),
    }
    let project = { id: 'a:p', computerId: 'a', name: 'Project' }
    const { ProjectRoutingSettings } = load('components/ProjectRoutingSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
    })
    const render = () => hooks.render(() => ProjectRoutingSettings({ project, onClose() {} }))
    let tree = render()
    find(tree, 'TextField').props.onChangeText('Draft alias')
    tree = render()
    const save = nodes(tree).find((node) => node.props.title === 'Save')
    store = { ...store, computers: [{ id: 'a', access: 'viewer' }] }
    tree = render()
    assert.equal(find(tree, 'TextField').props.value, 'Draft alias')
    assert.equal(find(tree, 'TextField').props.disabled, true)
    save.props.onPress()
    await settle()
    assert.deepEqual(calls, [])
    store = { ...store, computers: [{ id: 'a', access: 'owner' }] }
    project = { ...project, id: 'a:other' }
    render()
    save.props.onPress()
    await settle()
    assert.deepEqual(calls, [])
    hooks.dispose()
  })

  test(`${os} project command management keeps cached commands read-only and blocks retained mutations`, async () => {
    const hooks = hookHarness(),
      calls = []
    const settings = {
      actions: [{ id: 'test', name: 'Test', command: 'pnpm test', source: 'ramu.json' }],
      hiddenIds: [],
      customOrder: false,
    }
    let store = {
      language: 'en',
      computers: [{ id: 'a', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      subscribe: () => () => {},
      watch: () => () => {},
      invoke: async (...args) => {
        calls.push(args)
        return settings
      },
    }
    const { ProjectCommandSettings } = load('components/ProjectCommandSettings.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useT: () => actionSettingsCopy },
    })
    const render = () =>
      hooks.render(() => ProjectCommandSettings({ hostId: 'a', projectId: 'p', open: true, onClose() {} }))
    render()
    await settle()
    let tree = render()
    const mutation = nodes(tree).find(
      (node) => node.type === 'Button' && node.props.accessibilityLabel?.includes('Hide'),
    )
    assert.ok(mutation)
    calls.length = 0
    store = { ...store, computers: [{ id: 'a', access: 'viewer' }] }
    tree = render()
    assert.ok(nodes(tree).some((node) => [node.props?.children].flat(Infinity).includes('Test')))
    assert.ok(
      nodes(tree)
        .filter((node) => node.type === 'Button')
        .every((node) => node.props.disabled),
    )
    mutation.props.onPress()
    await settle()
    assert.deepEqual(calls, [])
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} a viewer browser entry explains its access without querying forbidden host methods`, async () => {
    const hooks = hookHarness(),
      calls = []
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'viewer' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => calls.push(args),
    }
    const { BrowserActivity } = load('components/BrowserActivity.tsx', os, {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
    })
    const tree = hooks.render(() =>
      BrowserActivity({ chat: { computerId: 'a', taskId: 'task', items: [] }, open: true, onClose() {} }),
    )
    await settle()
    assert.deepEqual(calls, [])
    assert.ok(nodes(tree).some((node) => node.props.children === viewerAccess.VIEW_ONLY_BROWSER_NOTICE.en))
    assert.equal(find(tree, 'BrowserViewer'), undefined)
    hooks.dispose()
  })

  test(`${os} an open browser preserves its address draft and refuses retained navigation after viewer access`, async () => {
    const hooks = hookHarness(),
      calls = [],
      timers = []
    let listed = []
    let store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        return args[1] === 'hostBrowser.list' ? listed : []
      },
    }
    const { BrowserViewer } = load(
      'components/BrowserViewer.tsx',
      os,
      {
        react: hooks.react,
        '../runtime/store': { useStore: () => store },
        './SheetOptions': {
          SheetGroup: 'SheetGroup',
          SheetOption: 'SheetOption',
          SheetPanelGroup: 'SheetPanelGroup',
          useSheetInputStyle: () => ({}),
        },
        'react-native': {
          AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
          PanResponder: { create: () => ({ panHandlers: {} }) },
        },
      },
      { setTimeout: (run) => timers.push(run), clearTimeout() {} },
    )
    const render = () =>
      hooks.render(() => BrowserViewer({ chat: { computerId: 'a', taskId: 'task' }, embedded: true, onClose() {} }))
    render()
    await settle()
    let tree = render()
    const field = nodes(tree).find((node) => node.props.accessibilityLabel === 'Address')
    field.props.onChangeText('https://kept.example')
    tree = render()
    const retained = nodes(tree).find((node) => node.props.accessibilityLabel === 'Address').props.onSubmitEditing
    store = { ...store, computers: [{ id: 'a', name: 'Host', access: 'viewer' }] }
    tree = render()
    calls.length = 0
    retained()
    timers.splice(0).forEach((run) => run())
    await settle()
    assert.deepEqual(calls, [])
    assert.ok(nodes(tree).some((node) => node.props.children === viewerAccess.VIEW_ONLY_BROWSER_NOTICE.en))
    assert.equal(
      nodes(tree).some((node) => node.props.title === 'Take over'),
      false,
    )
    listed = [
      {
        id: 'tab',
        url: 'https://host.example',
        profileId: 'default',
        controller: 'agent',
        generation: 1,
        paused: false,
      },
    ]
    field.props.onBlur()
    store = { ...store, computers: [{ id: 'a', name: 'Host', access: 'owner' }] }
    render()
    await settle()
    tree = render()
    assert.equal(
      nodes(tree).find((node) => node.props.accessibilityLabel === 'Address').props.value,
      'https://kept.example',
    )
    hooks.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} viewers can open an owner-granted computer screen without querying administration`, async () => {
    const hooks = hookHarness(),
      calls = []
    const granted = {
      generation: 1,
      target: { kind: 'display', id: 'display', name: 'Shared display' },
      runtime: { id: 'local' },
      controller: { kind: 'human' },
    }
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'viewer' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        return granted
      },
    }
    const { ComputerActivity } = load(
      'components/ComputerActivity.tsx',
      os,
      {
        react: hooks.react,
        '../runtime/store': { useStore: () => store },
        '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
      },
      { setInterval: () => 1, clearInterval() {} },
    )
    const render = () =>
      hooks.render(() => ComputerActivity({ chat: { computerId: 'a', taskId: 'task' }, open: true, onClose() {} }))
    render()
    await settle()
    const viewer = nodes(render()).find((node) => node.type?.name === 'ComputerViewer')
    assert.ok(viewer)
    assert.equal(viewer.props.session.target.name, 'Shared display')
    assert.deepEqual(
      calls.map(([, method]) => method),
      ['computer.session'],
    )
    hooks.dispose()
  })

  test(`${os} an open computer viewer keeps frames but refuses retained control after a viewer role change`, async () => {
    const control = await import('../../../packages/shared/src/computerControl.ts')
    const parent = hookHarness(),
      calls = [],
      timers = [],
      react = { ...parent.react }
    const granted = {
      generation: 1,
      target: { kind: 'display', id: 'display', name: 'Shared display' },
      runtime: { id: 'local' },
      controller: { kind: 'human' },
      paused: false,
    }
    let store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'viewer' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        return args[1] === 'computer.frame'
          ? { mimeType: 'image/png', data: 'AA', width: 10, height: 10, capturedAt: Date.now(), generation: 1 }
          : granted
      },
    }
    const { ComputerActivity } = load(
      'components/ComputerActivity.tsx',
      os,
      {
        react,
        '../runtime/store': { useStore: () => store },
        '@ramu/shared/computerControl': control,
        '@ramu/shared/computerBridge': { COMPUTER_FRAME_STALE_MS: 5000 },
        '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
        '@ramu/shared/control/status': controlStatus,
        './useComputerVideo': { useComputerVideo: () => ({ status: 'idle' }), webrtc: () => null },
        'react-native': {
          AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
          PanResponder: { create: () => ({ panHandlers: {} }) },
        },
      },
      { setTimeout: (run) => timers.push(run), clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
    )
    const renderParent = () =>
      parent.render(() =>
        ComputerActivity({ chat: { computerId: 'a', taskId: 'task', status: 'running' }, open: true, onClose() {} }),
      )
    renderParent()
    await settle()
    const viewer = nodes(renderParent()).find((node) => node.type?.name === 'ComputerViewer')
    parent.dispose()
    const child = hookHarness()
    Object.assign(react, child.react)
    store = { ...store, computers: [{ id: 'a', name: 'Host', access: 'owner' }] }
    const render = () => child.render(() => viewer.type(viewer.props))
    render()
    await settle()
    let tree = render()
    for (const node of nodes(tree).filter((node) => node.props.onLayout))
      node.props.onLayout({ nativeEvent: { layout: { width: 200, height: 400 } } })
    tree = render()
    // The bar is the viewer's one control.
    const bar = find(tree, 'ControlBar').props
    assert.equal(bar.bar.action, 'release')
    const type = find(tree, 'RemoteKeyboard').props.onKeys
    store = { ...store, computers: [{ id: 'a', name: 'Host', access: 'viewer' }] }
    tree = render()
    calls.length = 0
    bar.onRelease()
    type([{ kind: 'text', text: 'Kept text' }])
    await settle()
    assert.deepEqual(calls, [])
    assert.ok(find(tree, 'SmoothImage'))
    // A viewer has no control action, no keyboard and no Stop in the menu.
    assert.equal(find(tree, 'ControlBar').props.bar.status, 'View only')
    assert.equal(find(tree, 'ControlBar').props.bar.action, null)
    assert.ok(!nodes(tree).some((node) => node.type === 'ControlPill' && node.props.label === 'Stop the agent'))
    assert.equal(find(tree, 'RemoteKeyboard'), undefined)
    assert.ok(!find(tree, 'ViewerMenu').props.items.some((item) => item.key === 'stop'))
    assert.deepEqual(calls, [])
    render()
    child.dispose()
    assert.deepEqual(calls, [])
  })

  test(`${os} Computer and Test device each open their own screen, on hosts that name them and older ones`, async () => {
    const screen = (id, key) => ({
      generation: 1,
      target: { kind: 'display', id, name: id },
      runtime: { id },
      controller: { kind: 'agent' },
      paused: false,
      ...(key ? { screen: key } : {}),
    })
    const phone = 'test-device:task'
    for (const [answers, device, expected] of [
      [{ task: screen('local', 'task'), [phone]: screen(phone, phone) }, false, 'local'],
      [{ task: screen('local', 'task'), [phone]: screen(phone, phone) }, true, phone],
      // With no computer the thread's own id answers with its device.
      [{ task: screen(phone, phone) }, false, undefined],
      [{ task: screen(phone, phone) }, true, phone],
      [{ task: screen(phone) }, false, undefined],
      [{ task: screen(phone) }, true, phone],
      [{ task: screen('local') }, true, undefined],
    ]) {
      const hooks = hookHarness()
      const asked = []
      const calls = []
      const store = {
        language: 'en',
        computers: [{ id: 'a', name: 'Host', access: 'owner' }],
        isOnline: () => true,
        mayUse: () => true,
        invoke: async (_host, method, key) => {
          calls.push(method)
          return method === 'computer.session'
            ? (answers[key] ?? null)
            : method === 'computer.apps'
              ? []
              : { runtime: { available: true } }
        },
      }
      const { ComputerActivity } = load(
        'components/ComputerActivity.tsx',
        os,
        {
          react: hooks.react,
          '../runtime/store': { useStore: () => store },
          '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
        },
        { setInterval: () => 1, clearInterval() {} },
      )
      const render = () =>
        hooks.render(() =>
          ComputerActivity({
            chat: { computerId: 'a', taskId: 'task' },
            open: true,
            onClose: () => asked.push('closed'),
            onAsk: (text) => asked.push(text),
            device,
          }),
        )
      render()
      await settle()
      const tree = render()
      const viewer = nodes(tree).find((node) => node.type?.name === 'ComputerViewer')
      assert.equal(viewer?.props.session.runtime.id, expected)
      // With no test device the agent can be asked for one, in words the person sends: the tap starts nothing.
      const ask = nodes(tree).find((node) => node.props?.title === 'Ask the agent to open one')
      assert.equal(!!ask, device && !viewer)
      calls.length = 0
      ask?.props.onPress()
      assert.deepEqual(asked, ask ? ['closed', 'Open a test device and show me the app on it.'] : [])
      assert.deepEqual(calls, [])
      // Only the computer is shared from here; a missing test device never offers the computer instead.
      if (!viewer)
        assert.equal(
          nodes(tree).some((node) => node.props?.title === 'Use main display'),
          !device,
        )
      hooks.dispose()
    }
  })

  test(`${os} an open computer viewer closes instead of showing the test device its thread still has`, async () => {
    const parent = hookHarness(),
      timers = [],
      react = { ...parent.react }
    const computer = {
      generation: 1,
      target: { kind: 'display', id: 'display', name: 'Shared display' },
      runtime: { id: 'local' },
      controller: { kind: 'agent' },
      paused: false,
      screen: 'task',
    }
    let answer = computer,
      captured = 'COMPUTER'
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (_host, method) =>
        method === 'computer.frame'
          ? { mimeType: 'image/png', data: captured, width: 10, height: 10, capturedAt: Date.now(), generation: 1 }
          : answer,
    }
    const { ComputerActivity } = load(
      'components/ComputerActivity.tsx',
      os,
      {
        react,
        '../runtime/store': { useStore: () => store },
        '@ramu/shared/computerControl': await import('../../../packages/shared/src/computerControl.ts'),
        '@ramu/shared/computerBridge': { COMPUTER_FRAME_STALE_MS: 5000 },
        '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
        '@ramu/shared/control/status': controlStatus,
        './useComputerVideo': { useComputerVideo: () => ({ status: 'idle' }), webrtc: () => null },
        'react-native': {
          AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
          PanResponder: { create: () => ({ panHandlers: {} }) },
        },
      },
      { setTimeout: (run) => timers.push(run), clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
    )
    const renderParent = () =>
      parent.render(() => ComputerActivity({ chat: { computerId: 'a', taskId: 'task' }, open: true, onClose() {} }))
    renderParent()
    await settle()
    const viewer = nodes(renderParent()).find((node) => node.type?.name === 'ComputerViewer')
    parent.dispose()
    const child = hookHarness()
    Object.assign(react, child.react)
    let stopped = 0
    const render = () => child.render(() => viewer.type({ ...viewer.props, onStopped: () => stopped++ }))
    render()
    await settle()
    render()
    assert.equal(stopped, 0)
    answer = { ...computer, runtime: { id: 'test-device:task' }, screen: 'test-device:task' }
    captured = 'DEVICE'
    for (const run of timers.splice(0)) run()
    await settle()
    assert.equal(stopped, 1)
    const shown = JSON.stringify(nodes(render()).map((node) => node.props?.source?.uri ?? ''))
    assert.ok(!shown.includes('DEVICE'), 'the other screen is never shown')
    child.dispose()
  })

  test(`${os} a tap on a test device lands on the picture shown, also after its video turned`, async () => {
    const parent = hookHarness(),
      react = { ...parent.react },
      sent = []
    let responder
    const session = {
      generation: 1,
      target: { kind: 'display', id: 'test-device:task', name: 'iPhone' },
      runtime: { id: 'test-device:task' },
      controller: { kind: 'human' },
      controlledHere: true,
      touch: true,
      inputReady: true,
      paused: false,
    }
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (_host, method, ...args) => {
        if (method === 'computer.input') sent.push(args[3])
        if (method === 'computer.sessions' || method === 'computer.apps') return []
        return session
      },
    }
    const computerControl = await import('../../../packages/shared/src/computerControl.ts')
    const { ComputerActivity } = load(
      'components/ComputerActivity.tsx',
      os,
      {
        react,
        '../runtime/store': { useStore: () => store },
        '../runtime/computerGestures': await import('../src/runtime/computerGestures.ts'),
        '@ramu/shared/computerControl': computerControl,
        '@ramu/shared/computerBridge': await import('../../../packages/shared/src/computerBridge.ts'),
        '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
        '@ramu/shared/control/status': controlStatus,
        './useComputerVideo': {
          useComputerVideo: () => ({ status: 'live', streamURL: 'stream', width: 400, height: 800 }),
          webrtc: () => ({ RTCView: 'RTCView' }),
        },
        'react-native': {
          AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
          PanResponder: { create: (handlers) => ((responder = handlers), { panHandlers: {} }) },
        },
      },
      { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
    )
    const renderParent = () =>
      parent.render(() =>
        ComputerActivity({ chat: { computerId: 'a', taskId: 'task' }, device: true, open: true, onClose() {} }),
      )
    renderParent()
    await settle()
    const viewer = nodes(renderParent()).find((node) => node.type?.name === 'ComputerViewer')
    parent.dispose()
    const child = hookHarness()
    Object.assign(react, child.react)
    const render = () => child.render(() => viewer.type(viewer.props))
    render()
    await settle()
    for (const node of nodes(render())) node.props?.onLayout?.({ nativeEvent: { layout: { width: 400, height: 800 } } })
    const tap = async (x, y) => {
      responder.onPanResponderGrant({ nativeEvent: { locationX: x, locationY: y } })
      responder.onPanResponderRelease()
      await settle()
      return JSON.parse(JSON.stringify(sent.at(-1)))
    }
    render()
    assert.deepEqual(await tap(100, 200), { kind: 'click', x: 100, y: 200, picture: { width: 400, height: 800 } })
    find(render(), 'RTCView').props.onDimensionsChange({ nativeEvent: { width: 800, height: 400 } })
    render()
    // Drawn 400 by 200 in the middle now, at half its size.
    assert.deepEqual(await tap(100, 350), { kind: 'click', x: 200, y: 100, picture: { width: 800, height: 400 } })
    child.dispose()
  })

  test(`${os} a failed Take over stays in the computer viewer until it is closed, however often the screen is read`, async () => {
    const control = await import('../../../packages/shared/src/computerControl.ts')
    const parent = hookHarness(),
      timers = [],
      react = { ...parent.react }
    const session = {
      generation: 1,
      target: { kind: 'display', id: 'display', name: 'Shared display' },
      runtime: { id: 'local' },
      controller: { kind: 'agent' },
      paused: false,
    }
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (_host, method) => {
        if (method === 'computer.takeControl') throw new Error('The agent is in the middle of a step.')
        return method === 'computer.frame'
          ? { mimeType: 'image/png', data: 'AA', width: 10, height: 10, capturedAt: Date.now(), generation: 1 }
          : session
      },
    }
    const { ComputerActivity } = load(
      'components/ComputerActivity.tsx',
      os,
      {
        react,
        '../runtime/store': { useStore: () => store },
        '@ramu/shared/computerControl': control,
        '@ramu/shared/computerBridge': { COMPUTER_FRAME_STALE_MS: 5000 },
        '@ramu/shared/computerStatus': await import('../../../packages/shared/src/computerStatus.ts'),
        '@ramu/shared/control/status': controlStatus,
        './useComputerVideo': { useComputerVideo: () => ({ status: 'idle' }), webrtc: () => null },
        'react-native': {
          AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
          PanResponder: { create: () => ({ panHandlers: {} }) },
        },
      },
      { setTimeout: (run) => timers.push(run), clearTimeout() {}, setInterval: () => 1, clearInterval() {} },
    )
    const renderParent = () =>
      parent.render(() => ComputerActivity({ chat: { computerId: 'a', taskId: 'task' }, open: true, onClose() {} }))
    renderParent()
    await settle()
    const viewer = nodes(renderParent()).find((node) => node.type?.name === 'ComputerViewer')
    parent.dispose()
    const child = hookHarness()
    Object.assign(react, child.react)
    const render = () => child.render(() => viewer.type(viewer.props))
    render()
    await settle()
    let tree = render()
    assert.equal(find(tree, 'ControlBar').props.bar.action, 'take')
    // Stopping the agent on a real computer is one press, apart from taking over.
    assert.ok(nodes(tree).some((node) => node.type === 'ControlPill' && node.props.label === 'Stop the agent'))
    find(tree, 'ControlBar').props.onTake()
    await settle()
    const banner = () => nodes(render()).find((node) => node.type === 'ViewerBanner' && node.props.tone === 'bad')
    assert.ok(banner(), 'the refusal is shown')
    // The screen is read again, successfully: the refusal stays.
    for (const run of timers.splice(0)) run()
    await settle()
    assert.ok(banner(), 'a successful screen read does not hide it')
    banner().props.onDismiss()
    assert.equal(banner(), undefined)
    child.dispose()
  })
}

function interactiveCardHarness(os, cached = true, kind) {
  const hooks = hookHarness()
  let appearance = theme.useTheme()
  let visible = true,
    inThread = true,
    appListener,
    evict,
    savedState = null
  const reference = {
    id: 'content',
    version: 1,
    sessionId: 'session',
    title: 'Calculator',
    summary: 'Compare costs',
    ...(kind ? { kind } : {}),
  }
  const document = {
    reference,
    html: '<main>bundled preview</main>',
    preview: null,
    files: [
      { path: 'index.html', content: '<main>Original source</main>' },
      { path: 'calc.js', content: 'globalThis.mustNeverExecute = true' },
      { path: 'logo.png', content: 'secret-binary-base64', encoding: 'base64' },
    ],
  }
  const calls = [],
    shares = [],
    asks = [],
    leases = []
  const cache = {
    document: () => (cached ? document : null),
    state: () => savedState,
    scenarios: () => [],
    saveDocument() {},
    saveState: (_id, _version, state) => {
      savedState = state
    },
  }
  const store = {
    language: 'en',
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (...args) => {
      calls.push(args)
      return document
    },
  }
  const rows = { subscribe: () => () => {}, showing: () => inThread }
  const { InteractiveDocumentCard } = load('components/InteractiveContent.tsx', os, {
    react: { ...hooks.react, useContext: (context) => (context === 'rows' ? rows : visible) },
    './InteractiveVisibility': { InteractiveVisibility: 'visible', ThreadRows: 'rows' },
    'react-native': {
      AppState: {
        currentState: 'active',
        addEventListener: (_event, callback) => {
          appListener = callback
          return {
            remove() {
              appListener = undefined
            },
          }
        },
      },
    },
    '../theme': { ...theme, useTheme: () => appearance },
    '../runtime/store': { useStore: () => store },
    '../storage': { contentStorage: {} },
    '@ramu/shared/interactiveStorage': { interactiveStorage: () => cache },
    '@ramu/shared/interactiveTheme': { interactiveThemeVariables: (colors) => ({ '--background': colors.background }) },
    '@ramu/shared/interactiveLease': {
      claimInteractive: (stop, limit) => {
        evict = stop
        leases.push(limit)
        return () => {}
      },
    },
    '@ramu/shared/interactive': {
      interactiveHtml: (html, instance, state, theme) => JSON.stringify({ html, instance, state, theme }),
      readInteractiveState: (state) => (state?.controls ? state : null),
      interactiveFollowup: (_reference, state) => JSON.stringify(state),
    },
    './InteractiveFrame': { default: 'InteractiveFrame' },
    // A share exports the document with the captured scenario, then hands the file to the share sheet.
    '@ramu/shared/interactiveExport': {
      interactiveExport: (...args) => {
        shares.push(args)
        return { name: 'export.html', html: '', mimeType: 'text/html' }
      },
      kindExports: () => [],
      hostExportFormats: () => [],
    },
    '@ramu/shared/artifacts': {
      artifactKind: (kind) => (kind === 'doc' ? 'doc' : 'page'),
    },
    './ArtifactKindMark': {
      ArtifactKindMark: 'ArtifactKindMark',
      kindLabel: (kind) => kind[0].toUpperCase() + kind.slice(1),
      HOST_SHARE_LABELS: {},
      SHARE_LABELS: {},
    },
    './interactiveShare': { shareFile: async () => {} },
  })
  return {
    render: () =>
      hooks.render(() =>
        InteractiveDocumentCard({ reference, chat: { computerId: 'host' }, onAsk: (text) => asks.push(text) }),
      ),
    visible: (value) => {
      visible = value
    },
    inThread: (value) => {
      inThread = value
    },
    app: (value) => appListener(value),
    evict: () => evict(),
    state: () => savedState,
    document,
    theme: (scheme, window, canvas) => {
      appearance = {
        scheme,
        c: new Proxy({ window, canvas }, { get: (colors, key) => (key in colors ? colors[key] : palette[key]) }),
      }
    },
    calls,
    shares,
    asks,
    leases,
    dispose: () => hooks.dispose(),
  }
}
const has = (tree, name) => nodes(tree).some((node) => node.type?.name === name)

for (const os of ['ios', 'android']) {
  test(`${os} interactive cards run on screen, retain declared state and stop offscreen or in background`, async () => {
    const card = interactiveCardHarness(os)
    card.render()
    await settle()
    let tree = card.render()
    let frame = find(tree, 'InteractiveFrame')
    assert.ok(frame)
    assert.equal(
      nodes(tree).some((node) => ['Open interactive', 'Pause'].includes(node.props?.title)),
      false,
    )
    assert.deepEqual(card.leases, [3])
    const state = { controls: [{ key: 'cost', value: '42', checked: false }], custom: null }
    frame.props.onMessage({ ramuInteractive: 1, instance: frame.props.instance, type: 'state', value: state })
    const original = frame.props.instance
    const retainedFrame = frame
    card.visible(false)
    assert.equal(find(card.render(), 'InteractiveFrame'), undefined)
    retainedFrame.props.onMessage({
      ramuInteractive: 1,
      instance: original,
      type: 'state',
      value: { controls: [], custom: 'late' },
    })
    assert.deepEqual(card.state(), state)
    card.visible(true)
    card.render()
    retainedFrame.props.onStop()
    tree = card.render()
    frame = find(tree, 'InteractiveFrame')
    assert.notEqual(frame.props.instance, original)
    assert.deepEqual(JSON.parse(frame.props.html).state, state)
    card.app('background')
    assert.equal(find(card.render(), 'InteractiveFrame'), undefined)
    card.app('active')
    tree = card.render()
    assert.ok(find(tree, 'InteractiveFrame'))
    nodes(tree)
      .find((node) => node.type === 'IconButton' && node.props.label === 'Expand')
      .props.onPress()
    tree = card.render()
    frame = find(tree, 'InteractiveFrame')
    frame.props.onMessage({
      ramuInteractive: 1,
      instance: frame.props.instance,
      type: 'state',
      requestId: frame.props.snapshot,
      value: state,
    })
    tree = card.render()
    assert.equal(nodes(tree).filter((node) => node.type === 'InteractiveFrame').length, 1)
    const expanded = nodes(tree).find(
      (node) => node.type === 'Sheet' && node.props.presentation === 'screen' && !has(node, 'ContentAction'),
    )
    assert.equal(expanded.props.open, true)
    assert.deepEqual(JSON.parse(find(tree, 'InteractiveFrame').props.html).state, state)
    expanded.props.onClose()
    tree = card.render()
    frame = find(tree, 'InteractiveFrame')
    frame.props.onMessage({
      ramuInteractive: 1,
      instance: frame.props.instance,
      type: 'state',
      requestId: frame.props.snapshot,
      value: state,
    })
    tree = card.render()
    assert.equal(nodes(tree).filter((node) => node.type === 'InteractiveFrame').length, 1)
    assert.equal(
      nodes(tree).find(
        (node) => node.type === 'Sheet' && node.props.presentation === 'screen' && !has(node, 'ContentAction'),
      ).props.open,
      false,
    )
    card.dispose()
  })
  test(`${os} a card that sounds plays on while it is scrolled away, and stops with its thread or the app`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const card = interactiveCardHarness(os)
    const frame = () => find(card.render(), 'InteractiveFrame')
    const sound = (value) => {
      const { instance, onMessage } = frame().props
      onMessage({ ramuInteractive: 1, instance, type: 'sound', value })
    }
    const scrolledAway = () => {
      card.visible(true)
      frame()
      sound(true)
      const playing = frame().props.instance
      card.visible(false)
      assert.equal(frame()?.props.instance, playing, 'the page is not reloaded')
      return playing
    }
    const playing = scrolledAway()
    assert.deepEqual(card.leases, [3, 3], 'the sound claims the place again')
    card.visible(true)
    assert.equal(frame().props.instance, playing, 'coming back finds the same page')

    scrolledAway()
    sound(false)
    assert.equal(frame(), undefined, 'the sound has ended')

    scrolledAway()
    card.inThread(false)
    assert.equal(frame(), undefined, 'the thread was left')
    card.inThread(true)
    assert.equal(frame(), undefined)

    scrolledAway()
    card.app('background')
    assert.equal(frame(), undefined, 'the app went to the background')
    card.app('active')
    assert.equal(frame(), undefined)

    scrolledAway()
    card.evict()
    assert.equal(frame(), undefined, 'another card took its place')

    scrolledAway()
    t.mock.timers.tick(59_000)
    assert.ok(frame())
    t.mock.timers.tick(1_000)
    assert.equal(frame(), undefined, 'a minute out of view is the limit')
    card.dispose()
  })
  test(`${os} interactive code captures current controls and shows exact text files without executing binary or script source`, async () => {
    const card = interactiveCardHarness(os)
    let tree = card.render()
    await settle()
    tree = card.render()
    const press = (title) =>
      nodes(tree)
        .find((node) => (node.type === 'Button' || node.type?.name === 'ContentAction') && node.props.title === title)
        .props.onPress()
    press('View code')
    tree = card.render()
    let frame = find(tree, 'InteractiveFrame')
    assert.ok(frame, 'wait for a snapshot before unmounting the interactive document')
    const state = { controls: [{ key: 'cost', value: '77', checked: false }], custom: null }
    frame.props.onMessage({
      ramuInteractive: 1,
      instance: 'stale',
      type: 'state',
      requestId: frame.props.snapshot,
      value: state,
    })
    assert.equal(card.state(), null)
    frame.props.onMessage({
      ramuInteractive: 1,
      instance: frame.props.instance,
      type: 'state',
      requestId: frame.props.snapshot,
      value: state,
    })
    tree = card.render()
    assert.equal(find(tree, 'InteractiveFrame'), undefined)
    assert.ok(nodes(tree).some((node) => node.type === 'T' && node.props.children === '<main>Original source</main>'))
    press('calc.js')
    tree = card.render()
    assert.ok(
      nodes(tree).some((node) => node.type === 'T' && node.props.children === 'globalThis.mustNeverExecute = true'),
    )
    assert.equal(globalThis.mustNeverExecute, undefined)
    press('logo.png')
    tree = card.render()
    assert.equal(
      nodes(tree).some((node) => node.props?.children === 'secret-binary-base64'),
      false,
    )
    assert.ok(nodes(tree).some((node) => node.props?.children === 'Binary file'))
    press('Share HTML')
    await settle()
    assert.deepEqual(card.shares[0][1], state)
    press('Ask about this')
    assert.deepEqual(JSON.parse(card.asks[0]), state)
    press('View preview')
    frame = find(card.render(), 'InteractiveFrame')
    assert.deepEqual(JSON.parse(frame.props.html).state, state)
    assert.equal(
      card.calls.some((call) => call[1] !== 'interactive.get'),
      false,
    )
    card.dispose()
  })
  test(`${os} stopped or evicted interactive cards wait for reload and uncached documents load without an Open step`, async () => {
    const card = interactiveCardHarness(os, false)
    assert.equal(find(card.render(), 'InteractiveFrame'), undefined)
    await settle()
    let tree = card.render()
    assert.ok(find(tree, 'InteractiveFrame'))
    card.evict()
    tree = card.render()
    assert.equal(find(tree, 'InteractiveFrame'), undefined)
    assert.equal(find(card.render(), 'InteractiveFrame'), undefined, 'rendering cannot reclaim an evicted lease')
    nodes(tree)
      .find((node) => node.props?.title === 'Reload')
      .props.onPress()
    tree = card.render()
    find(tree, 'InteractiveFrame').props.onStop()
    tree = card.render()
    assert.equal(find(tree, 'InteractiveFrame'), undefined)
    assert.ok(nodes(tree).some((node) => node.props?.title === 'Reload'))
    card.dispose()
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} browser drags scroll during movement and retain deltas behind pending input`, async () => {
    const hooks = hookHarness(),
      calls = [],
      timers = []
    let pan, finish
    const tab = {
      id: 'tab',
      generation: 1,
      controller: 'human',
      profileId: 'default',
      inputReady: true,
      url: 'https://site.example',
    }
    const store = {
      language: 'en',
      computers: [{ id: 'a', name: 'Host', access: 'owner' }],
      isOnline: () => true,
      mayUse: () => true,
      invoke: async (...args) => {
        calls.push(args)
        if (args[1] === 'hostBrowser.list') return [tab]
        if (args[1] === 'hostBrowser.take') return tab
        if (args[1] === 'hostBrowser.nextFrame')
          return { mimeType: 'image/jpeg', data: 'frame', width: 400, height: 300, sequence: 1 }
        if (args[1] === 'hostBrowser.input')
          return new Promise((resolve) => {
            finish = resolve
          })
        return null
      },
    }
    const { BrowserViewer } = load(
      'components/BrowserViewer.tsx',
      os,
      {
        react: hooks.react,
        '../runtime/store': { useStore: () => store },
        './SheetOptions': {
          SheetGroup: 'SheetGroup',
          SheetOption: 'SheetOption',
          SheetPanelGroup: 'SheetPanelGroup',
          useSheetInputStyle: () => ({}),
        },
        'react-native': {
          AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
          PanResponder: {
            create: (config) => {
              pan ??= config
              return { panHandlers: {} }
            },
          },
        },
      },
      { setTimeout: (run) => timers.push(run), clearTimeout() {} },
    )
    const render = () =>
      hooks.render(() => BrowserViewer({ chat: { computerId: 'a', taskId: 'task' }, embedded: true, onClose() {} }))
    render()
    await settle()
    render()
    await settle()
    let tree = render()
    // The page area is measured first; the touch surface is then sized to the drawn frame.
    for (const node of nodes(tree).filter((node) => node.props.onLayout))
      node.props.onLayout({ nativeEvent: { layout: { width: 200, height: 400 } } })
    tree = render()
    // The bar is the viewer's one control.
    const bars = nodes(tree).filter((node) => node.type === 'ControlBar')
    assert.equal(bars.length, 1)
    assert.equal(bars[0].props.bar.action, 'take')
    assert.ok(!nodes(tree).some((node) => [node.props.title, node.props.label].includes('Take over')))
    bars[0].props.onTake()
    await settle()
    render()
    await settle()
    render()
    assert.equal(pan.onStartShouldSetPanResponder(), true)
    // The touch surface is the whole 200×400 area; the 400×300 frame sits letterboxed 125 points down it.
    pan.onPanResponderGrant({ nativeEvent: { locationX: 40, locationY: 165 } })
    const oneFinger = { nativeEvent: { touches: [] } }
    pan.onPanResponderMove(oneFinger, { dx: 0, dy: -20 })
    assert.equal(calls.filter((call) => call[1] === 'hostBrowser.input').length, 1, 'scroll is sent before release')
    pan.onPanResponderMove(oneFinger, { dx: 0, dy: -35 })
    pan.onPanResponderRelease({ nativeEvent: { locationX: 40, locationY: 165 } }, { dx: 0, dy: -50 })
    finish()
    await settle()
    const inputs = calls.filter((call) => call[1] === 'hostBrowser.input').map((call) => call.at(-1))
    assert.deepEqual(
      inputs.map((input) => input.kind),
      ['scroll', 'scroll'],
    )
    assert.equal(
      inputs.reduce((total, input) => total + input.y, 0),
      100,
    )
    finish()
    await settle()
    // Release events can report coordinates from a nested native target. Only the original
    // surface-local touch plus its displacement may determine the browser click.
    tree = render()
    const image = nodes(tree).find((node) => node.type === 'SmoothImage' && node.props.uri.includes('frame'))
    assert.equal(image.props.pointerEvents, 'none')
    assert.ok(nodes(tree).some((node) => node.props.pointerEvents === 'box-only' && node.props.collapsable === false))
    pan.onPanResponderGrant({ nativeEvent: { locationX: 50, locationY: 185 } })
    pan.onPanResponderRelease({ nativeEvent: { locationX: 999, locationY: 999 } }, { dx: 0, dy: 0 })
    const click = calls
      .filter((call) => call[1] === 'hostBrowser.input')
      .at(-1)
      .at(-1)
    assert.equal(click.kind, 'click')
    assert.equal(click.x, 0.25)
    assert.equal(click.y, 0.4)
    finish()
    await settle()
    pan.onPanResponderGrant({ nativeEvent: { locationX: 150, locationY: 185 } })
    pan.onPanResponderRelease({ nativeEvent: { locationX: 0, locationY: 0 } }, { dx: 0, dy: 0 })
    const nextClick = calls
      .filter((call) => call[1] === 'hostBrowser.input')
      .at(-1)
      .at(-1)
    assert.equal(nextClick.x, 0.75)
    assert.equal(nextClick.clickCount, 1, 'rapid taps on different targets are separate clicks')
    finish()
    await settle()
    const count = calls.filter((call) => call[1] === 'hostBrowser.input').length
    pan.onPanResponderGrant({ nativeEvent: { locationX: 50, locationY: 185 } })
    nodes(tree)
      .find((node) => node.props.onLayout)
      .props.onLayout({ nativeEvent: { layout: { width: 300, height: 400 } } })
    render()
    pan.onPanResponderRelease({ nativeEvent: { locationX: 50, locationY: 185 } }, { dx: 0, dy: 0 })
    assert.equal(
      calls.filter((call) => call[1] === 'hostBrowser.input').length,
      count,
      'rotation cancels an old-frame tap',
    )
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} reference chips match desktop accent links and inherit surrounding type`, () => {
    const { ReferenceBadge } = load('components/ReferenceChip.tsx', os)
    let opened = 0
    const chip = { kind: 'file', label: 'app.ts:12', title: '/workspace/src/app.ts:12' }
    const tree = ReferenceBadge({ chip, onPress: () => opened++ })
    assert.equal(tree.props.accessibilityRole, 'link')
    assert.equal(tree.props.accessibilityLabel, chip.title)
    assert.equal(tree.props.style.color, palette.accent)
    assert.equal(tree.props.style.fontWeight, chatPresentation.REFERENCE_APPEARANCE.fontWeight)
    assert.equal(tree.props.style.backgroundColor, undefined)
    assert.equal(tree.props.style.fontSize, undefined)
    assert.equal(tree.props.style.fontFamily, undefined)
    tree.props.onPress()
    assert.equal(opened, 1)
    assert.ok(tree.props.children.includes('app.ts:12'))
  })
}

for (const os of ['ios', 'android']) {
  test(`${os} the open app tells its hosts the person is here, with the thread on screen, and says so when it leaves`, () => {
    const hooks = hookHarness()
    const appState = { currentState: 'active', listeners: [] }
    const { useAppPresence, useThreadViewing } = load(
      'runtime/threadViewing.ts',
      os,
      {
        react: hooks.react,
        'react-native': {
          AppState: {
            get currentState() {
              return appState.currentState
            },
            addEventListener: (_event, listener) => {
              appState.listeners.push(listener)
              return { remove() {} }
            },
          },
        },
        'expo-constants': { default: { appOwnership: 'expo' } },
      },
      { setInterval, clearInterval },
    )
    const reports = []
    // Copied out of the module's realm, so they compare by value.
    const invoke = async (host, method, sessions, present) => void reports.push([host, method, [...sessions], present])
    let thread = false
    const App = () => {
      useAppPresence(invoke, ['a', 'b'])
      useThreadViewing(invoke, 'a', 's1', thread)
    }
    try {
      hooks.render(App)
      assert.deepEqual(reports, [
        ['a', 'notifications.viewing', [], true],
        ['b', 'notifications.viewing', [], true],
      ])
      // Opening a thread keeps the presence in the same report.
      reports.length = 0
      thread = true
      hooks.render(App)
      assert.deepEqual(reports, [['a', 'notifications.viewing', ['s1'], true]])
      // Going to the background: every host hears the person left, and the thread is no longer in front.
      reports.length = 0
      appState.currentState = 'background'
      for (const listener of appState.listeners) listener('background')
      hooks.render(App)
      assert.ok(reports.length > 0)
      assert.ok(reports.every(([, , sessions, present]) => sessions.length === 0 && present === false))
      assert.deepEqual([...new Set(reports.map(([host]) => host))].sort(), ['a', 'b'])
    } finally {
      hooks.dispose()
    }
  })

  test(`${os} notification routing waits for hydration and opens a cold/live tap only once`, async () => {
    const hooks = hookHarness()
    let now = 1000
    const navigations = [],
      selected = [],
      stack = [{ name: '(tabs)' }]
    let reads = 0,
      cleared = 0,
      listener,
      handler
    const response = {
      actionIdentifier: 'default',
      notification: {
        request: { identifier: 'notification-1', content: { data: { computerId: 'host', taskId: 'task' } } },
      },
    }
    const store = {
      ready: false,
      computers: [],
      chats: [],
      select: (id) => selected.push(id),
      refresh: async () => {},
      resolveChat: (host, task) => `${host}:${task}`,
    }
    const { PushRouting } = load(
      'components/PushRouting.tsx',
      os,
      {
        react: hooks.react,
        'expo-constants': { default: { appOwnership: 'standalone' } },
        'expo-notifications': {
          setNotificationHandler(value) {
            handler = value
          },
          addNotificationResponseReceivedListener: (callback) => {
            listener = callback
            return { remove() {} }
          },
          getLastNotificationResponseAsync: async () => {
            reads++
            return response
          },
          clearLastNotificationResponseAsync: async () => {
            cleared++
          },
        },
        'expo-router': {
          useRouter: () => ({
            push: (path) => {
              navigations.push(path)
              stack.push({ name: 'chat/[id]/index', params: path.params })
            },
          }),
          useNavigationContainerRef: () => ({ isReady: () => true, getRootState: () => ({ routes: [...stack] }) }),
        },
        '../runtime/store': { useStore: () => store },
        '../runtime/threadOpening': threadOpening,
        '../runtime/foregroundNotification': {
          foregroundNotificationBehavior: ({ data, focusedStack: routes, resolveChat }) => {
            const top = routes.at(-1)
            const same = top?.params?.id === resolveChat(data.computerId, data.taskId)
            return { shouldShowBanner: !same, shouldShowList: !same, shouldPlaySound: !same, shouldSetBadge: false }
          },
        },
        '../runtime/pushTarget': {
          pushTarget: (data, known) => (known.includes(data.computerId) ? { kind: 'thread', ...data } : null),
        },
        '../runtime/threadViewing': { useAppPresence() {} },
      },
      { Date: { now: () => now } },
    )
    hooks.render(PushRouting)
    await settle()
    assert.equal(reads, 0, 'do not consume a notification before saved pairings are restored')
    store.ready = true
    store.computers = [{ id: 'host' }]
    hooks.render(PushRouting)
    await settle()
    assert.deepEqual(
      await handler.handleNotification(response.notification),
      {
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
      },
      'the thread already on screen suppresses the foreground banner',
    )
    listener(response)
    await settle()
    assert.equal(reads, 1)
    assert.equal(cleared, 1)
    assert.equal(navigations.length, 1)
    assert.deepEqual(selected, ['host'])
    assert.equal(navigations[0].params.id, 'host:task')
    now += 3000
    listener(response)
    await settle()
    assert.equal(navigations.length, 1, 'a later tap for the thread already on screen does not stack another copy')
    stack.pop()
    assert.deepEqual(
      await handler.handleNotification(response.notification),
      {
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      },
      'leaving the thread lets foreground banners show again',
    )
    now += 3000
    listener(response)
    await settle()
    assert.equal(navigations.length, 2, 'once the person left it, a later tap opens the thread again')
    hooks.dispose()
  })

  test(`${os} shared action labels scale and their controls can grow with large text`, () => {
    const scaledTheme = { ...theme, TEXT_SCALE: { large: 1.3 }, useTheme: () => ({ c: palette, textSize: 'large' }) }
    let inSheet = false
    const ui = load('components/ui.tsx', os, {
      '../theme': scaledTheme,
      react: { ...require('react'), useContext: () => inSheet },
    })
    const button = ui.Button({ title: 'A long translated action' })
    inSheet = true
    const sheetButton = ui.Button({ title: 'Merge' }).props.style({ pressed: false })
    assert.equal(
      Object.assign({}, ...sheetButton.flat(Infinity).filter(Boolean)).borderRadius,
      theme.surfaceRadius.button,
      'a button in a sheet or dialog follows its rounder corner',
    )
    inSheet = false
    const label = find(button, 'Text')
    assert.equal(label.props.style.fontSize, theme.font.body * 1.3)
    const style = Object.assign({}, ...button.props.style({ pressed: false }).flat(Infinity).filter(Boolean))
    assert.equal(style.height, undefined, 'fixed heights clip wrapped or enlarged labels')
    assert.ok(style.minHeight + 2 * button.props.hitSlop >= 44, 'the button reaches the touch target with its slop')
    assert.equal(label.props.style.flexShrink, 1)
    assert.equal(style.borderRadius, theme.radius.control, 'an ordinary button takes the 8pt control corner')
    assert.equal(theme.radius.control, 8)
    const chip = ui.Chip({ label: 'Open', onPress() {} })
    const chipStyle = chip.props.style({ pressed: false })
    assert.equal(chipStyle.borderRadius, theme.radius.full, 'a filter chip stays a capsule')
    const screen = load('components/Screen.tsx', os)
    const glass = screen.GlassButton({ title: 'Pair', disabled: true })
    if (os === 'ios') {
      assert.equal(glass.props.accessibilityState.disabled, true)
      assert.equal(glass.props.accessibilityLabel, 'Pair')
      const surface = find(glass, 'Glass')
      assert.equal(surface.props.style.height, undefined)
      assert.equal(
        surface.props.style.minHeight,
        theme.control.height.lg,
        'a glass button is as tall as a large button',
      )
      assert.equal(surface.props.radius, theme.radius.full, 'a floating glass button is a capsule')
    } else {
      assert.equal(glass.props.size, 'lg', 'Android draws the large shared button')
    }
    const segments = ui.Segmented({ value: 'a', onChange() {}, options: [{ key: 'a', label: 'Translated tab' }] })
    const segment = find(segments, 'Pressable').props
    assert.equal(segment.style.height, undefined)
    assert.ok(segment.style.minHeight + segment.hitSlop.top + segment.hitSlop.bottom >= 44)
  })
}

test('Android reopening a closing sheet keeps the new sheet visible and ignores old dismissal', async () => {
  const hooks = hookHarness(),
    hiding = deferred()
  let closed = 0
  const { MaterialSheet } = load('components/MaterialSheet.android.tsx', 'android', {
    react: hooks.react,
    '@expo/ui/jetpack-compose': { Host: 'Host', ModalBottomSheet: 'MaterialBottomSheet', RNHostView: 'RNHostView' },
  })
  let open = true
  const render = () => hooks.render(() => MaterialSheet({ open, onClose: () => closed++, children: 'form' }))
  const original = find(render(), 'MaterialBottomSheet')
  original.props.ref.current = { hide: () => hiding.promise }
  open = false
  render()
  open = true
  render()
  const reopened = find(render(), 'MaterialBottomSheet')
  assert.notEqual(reopened.key, original.key, 'a hiding native sheet must be recreated on reopen')
  original.props.onDismissRequest()
  assert.equal(closed, 0)
  hiding.resolve()
  await settle()
  assert.ok(find(render(), 'MaterialBottomSheet'), 'the old hide completion cannot remove a reopened sheet')
  reopened.props.onDismissRequest()
  assert.equal(closed, 1)
  hooks.dispose()
})

test('mobile web startup applies its theme without calling a native-only Appearance API', () => {
  const hooks = hookHarness()
  const { ThemeProvider } = load('theme/index.tsx', 'web', {
    react: { ...hooks.react, createContext: () => ({ Provider: 'ThemeProvider' }) },
    'react-native': { Appearance: {}, useColorScheme: () => 'light' },
    '@ramu/shared/theme': { DEFAULT_THEME: { id: 'default' } },
    '@ramu/shared/themePresets': { themePreset: () => undefined, THEME_PRESETS: [] },
    '../storage': {
      readAppearance: () => 'dark',
      readTextSize: () => 'normal',
      readSelectedThemeId: () => '',
      readThemeLibraryText: () => '[]',
    },
  })
  const tree = hooks.render(() => ThemeProvider({ children: 'app' }))
  assert.equal(tree.props.value.scheme, 'dark')
  assert.equal(tree.props.children, 'app')
  hooks.dispose()
})

test('the status bar follows the screen color, so a dark palette under light appearance keeps it readable', () => {
  // Brightness by channel sum stands in for WCAG luminance; only which of white or black contrasts more matters here.
  const level = (hex) => [1, 3, 5].reduce((sum, at) => sum + parseInt(hex.slice(at, at + 2), 16), 0) / 765
  const contrastRatio = (a, b) => Math.abs(level(a) - level(b))
  const { statusBarStyle } = load('theme/index.tsx', 'ios', {
    'react-native': { Appearance: {}, useColorScheme: () => 'light' },
    '@ramu/shared/theme': { DEFAULT_THEME: { id: 'default' }, contrastRatio },
    '@ramu/shared/themePresets': { themePreset: () => undefined, THEME_PRESETS: [] },
  })
  assert.equal(statusBarStyle('#0c0c0e', 'light'), 'light')
  assert.equal(statusBarStyle('#f2f2f7', 'dark'), 'dark')
  assert.equal(statusBarStyle('rgba(0,0,0,0.5)', 'dark'), 'light')
})

for (const os of ['ios', 'android']) {
  test(`${os} Settings sections center the title on iOS and lead with it on Android`, () => {
    const { default: Section } = load('app/settings/[section].tsx', os, {
      '@ramu/shared/settingsCatalog': { catalogEntryFor: () => undefined },
      'expo-router': { useLocalSearchParams: () => ({ section: 'about' }) },
      '../../runtime/settingsModel': settingsModel,
      '../../runtime/store': {
        useStore: () => ({ language: 'en', selected: null, computers: [], mayUse: () => true }),
      },
      '../../runtime/useHostSettings': { useHostSettings: () => ({ state: { status: 'offline' } }) },
      '../../runtime/settingsPageHost': { usePageHost: () => [undefined, () => {}], sectionScope: () => 'everywhere' },
    })
    const header = find(Section(), 'SettingsHeader')
    assert.equal(header.props.align, 'center')
    const screen = load('components/Screen.tsx', os, {
      'expo-router': { Stack: { ...Stack, Title: 'NativeTitle', Header: 'NativeHeader' } },
    })
    const native = screen.Header({ ...header.props, modal: true })
    // Android's Material bar leads with the title, so a trailing host chip never crowds it.
    assert.equal(find(native, 'StackScreen').props.options.headerTitleAlign, os === 'ios' ? 'center' : 'left')
    if (os === 'ios') {
      assert.equal(find(native, 'NativeTitle').props.children, header.props.title)
      assert.ok(find(native, 'ToolbarButton'), 'the native Close action remains available')
    }
  })
}

test('native profile saves serialize async writes, freeze snapshots, and recover after a failed save', async () => {
  const files = new Map(),
    pending = deferred()
  let writes = 0,
    fail = false
  class File {
    constructor(...parts) {
      this.path = parts.join('/')
    }
    get exists() {
      return files.has(this.path)
    }
    textSync() {
      return files.get(this.path)
    }
    async text() {
      return this.textSync()
    }
    async write(text) {
      if (++writes === 1) await pending.promise
      if (fail) throw Error('disk unavailable')
      files.set(this.path, text)
    }
    delete() {
      files.delete(this.path)
    }
  }
  const storage = load('storage/index.ts', 'ios', {
    'expo-file-system': { File, Directory: folderOver(files), Paths: { document: 'document' } },
    './localCommit': localCommitStorage,
    './threadCopies': threadCopyStorage,
  })
  const save = (value) => storage.writeLocal({ chats: [], ...value }, (chat) => chat.items)
  const first = { drafts: { text: 'first' } }
  const saving = save(first)
  const newer = save({ drafts: { text: 'newer' } })
  first.drafts.text = 'mutated after save request'
  await settle()
  assert.equal(writes, 1, 'the second commit cannot run while the first native write is pending')
  pending.resolve()
  await Promise.all([saving, newer])
  assert.equal(storage.readLocal({}).drafts.text, 'newer')
  assert.ok([...files.values()].some((text) => text.includes('first')))
  fail = true
  await assert.rejects(save({ drafts: {} }), /disk unavailable/)
  assert.equal(storage.readLocal({}).drafts.text, 'newer')
  fail = false
  await save({ drafts: { text: 'retry' } })
  assert.equal(storage.readLocal({}).drafts.text, 'retry')
  // A thread whose own file cannot be written keeps the saved one, words and all.
  const thread = (text) => ({ chats: [{ id: 't', items: [{ text }] }], drafts: {} })
  await save(thread('saved words'))
  fail = true
  await assert.rejects(save(thread('unsaved words')), /disk unavailable/)
  assert.equal(storage.readLocal({}).chats[0].items[0].text, 'saved words')
  fail = false
  await save(thread('later words'))
  assert.equal(storage.readLocal({}).chats[0].items[0].text, 'later words')
})

for (const os of ['ios', 'android']) {
  test(`${os} busy messages are set for all devices, all phones or this phone`, async () => {
    const hooks = hookHarness()
    const drafts = {},
      calls = [],
      hostWrites = []
    const t = new Proxy({}, { get: (_, key) => String(key) })
    const i18n = { useT: () => t, useSay: () => (text) => text, fill: (text, ...values) => `${text}${values}` }
    const store = {
      mayUse: () => true,
      selected: 'host',
      language: 'en',
      computers: [{ id: 'host', access: 'owner' }],
      drafts,
      mobileLayers: { host: { v: 1, fields: {} } },
      appPreferences: { host: { busyMessageAction: 'queue' } },
      setDraft: (key, value) => {
        drafts[key] = value
      },
      setMobileLayer: (id, layer) => {
        store.mobileLayers[id] = layer
      },
      invoke: async (_host, method, edit) => {
        calls.push([method, edit])
        return { protocol: 1, mobile: { v: 1, fields: { [edit.id]: { value: edit.value, at: edit.at, by: edit.by } } } }
      },
    }
    let host = { computerId: 'host', state: { status: 'offline' }, read: () => undefined, set() {} }
    const scopeControl = load('components/ScopeControl.tsx', os, {
      '@ramu/shared/preferenceScopes': preferenceScopes,
      '../i18n': i18n,
    })
    const { default: Section } = load('app/settings/[section].tsx', os, {
      '@ramu/shared/settingsCatalog': { catalogEntryFor: () => undefined },
      'expo-router': { useLocalSearchParams: () => ({ section: 'threads' }) },
      '../../runtime/settingsModel': settingsModel,
      '../../runtime/store': { useStore: () => store },
      '../../runtime/useHostSettings': { useHostSettings: () => host },
      // Every host, as the page opens.
      '../../runtime/settingsPageHost': { usePageHost: () => [undefined, () => {}], sectionScope: () => 'everywhere' },
      '../../runtime/busyMode': phoneBehavior,
      '../../runtime/useScopedChoice': load('runtime/useScopedChoice.ts', os, {
        react: hooks.react,
        './store': { useStore: () => store },
        './busyMode': phoneBehavior,
        '@ramu/shared/sharedFields': sharedFields,
      }),
      '../../components/ScopedChoiceRow': load('components/ScopedChoiceRow.tsx', os, {
        react: hooks.react,
        '../i18n': i18n,
        './ScopeControl': scopeControl,
      }),
      '../../i18n': i18n,
    })
    // Each row's two controls: where it applies, then the value there.
    const render = () =>
      hooks.render(() => {
        const behavior = nodes(Section()).find((node) => node.type?.name === 'BusyBehavior')
        return nodes(behavior.type(behavior.props))
          .filter((node) => node.type?.name === 'ScopedChoiceRow')
          .map((row) => {
            const tree = row.type(row.props)
            const [scope, value] = nodes(tree).filter((node) => node.type === 'Segmented')
            return { scope, value, tree }
          })
      })
    // Archived is a place, not a preference: its own group comes before Your preferences.
    assert.deepEqual(
      hooks.render(() =>
        nodes(Section())
          .map((node) => node.type?.name)
          .filter((name) => name === 'ArchivedThreadsLink' || name === 'BusyBehavior'),
      ),
      ['ArchivedThreadsLink', 'BusyBehavior'],
    )
    let [busy] = render()
    // The computer's own setting is in effect, so the row opens on All devices with its value.
    assert.equal(busy.scope.props.value, 'all')
    assert.equal(busy.value.props.value, 'queue')
    assert.ok(nodes(busy.tree).some((node) => node.props?.children === 'scopeOfflineBlocked'))

    busy.scope.props.onChange('device')
    ;[busy] = render()
    busy.value.props.onChange('steer')
    assert.equal(drafts[phoneBehavior.BUSY_MODE_DEVICE_KEY], 'steer')
    assert.equal(store.appPreferences.host.busyMessageAction, 'queue', 'a phone choice never changes the host setting')
    ;[busy] = render()
    assert.equal(busy.value.props.value, 'steer')

    busy.scope.props.onChange('mobile')
    ;[busy] = render()
    busy.value.props.onChange('queue')
    await settle()
    assert.deepEqual(
      calls.map(([method, edit]) => [method, edit.id, edit.value]),
      [['preferences.layers.set', 'queueWhileBusy', 'queue']],
    )
    ;[busy] = render()
    // This phone's own choice still wins over the one for all phones.
    assert.equal(busy.value.props.value, 'queue')
    assert.equal(
      phoneBehavior.resolveBusyMode(drafts[phoneBehavior.BUSY_MODE_DEVICE_KEY], 'queue', 'queue').mode,
      'steer',
    )

    host = {
      computerId: 'host',
      state: { status: 'ready', settings: [] },
      read: (path) => store.appPreferences.host[path],
      set: (path, value) => hostWrites.push([path, value]),
    }
    busy.scope.props.onChange('all')
    ;[busy] = render()
    busy.value.props.onChange('steer')
    assert.deepEqual(hostWrites, [['busyMessageAction', 'steer']])
    assert.equal(settingsModel.searchSettings('steer', []).length, 1)
    hooks.dispose()
  })
}

test('plan usage lists each login once with its windows, and its eye toggle hides names to their places', async () => {
  const presentation = await import('../../../packages/shared/src/usage/presentation.ts')
  const providers = await import('../../../packages/shared/src/providers/providers.ts')
  const { accountLabel } = load('../../../packages/shared/src/providers/accountLabel.ts', 'ios', {
    '@ramu/shared/providers/providers': providers,
  })
  const hooks = hookHarness()
  const account = 'ce55402d-b25f-41ee-98f0-6eb5c5b7462f'
  const readings = ['default', account].flatMap((accountId) =>
    ['five_hour', 'weekly'].map((window) => ({
      provider: 'claude-code',
      accountId,
      window,
      usedPercent: 12,
      status: 'ok',
      updatedAt: Date.now(),
    })),
  )
  const store = {
    language: 'en',
    computers: [{ id: 'host', name: 'Laptop' }],
    appPreferences: {
      host: { providerBinaries: { 'claude-code': { accountId: account, accounts: [{ id: account }] } } },
    },
    usage: { host: readings },
    isOnline: () => false,
    mayUse: () => true,
  }
  let shown = true
  const { PlanUsageSheet } = load('components/PlanUsage.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/usage/presentation': presentation,
    '@ramu/shared/providers/providers': providers,
    '../runtime/store': { useStore: () => store },
    '../runtime/types': { providerNames: { 'claude-code': 'Claude Code' } },
    '../runtime/keptState': { useKeptState: (_key, value) => [value, () => {}] },
    '../runtime/useAccountLogins': {
      useAccountLogins: () => ({ host: { 'claude-code': { [account]: { email: 'me@work.com', apiKey: true } } } }),
    },
    '../runtime/accountNames': {
      useAccountLabel: (_host, place) => (provider, accountId, login, config) =>
        accountLabel({ config, provider, accountId, login, shown, place, say: english }),
      useAccountNamesShown: () => shown,
    },
    './AccountNamesToggle': { AccountNamesToggle: 'AccountNamesToggle' },
  })
  const render = () => hooks.render(() => withPlanLimits(PlanUsageSheet({ hosts: ['host'], open: true, onClose() {} })))
  let tree = render()
  assert.equal(find(tree, 'Sheet').props.presentation, 'screen')
  const cards = logins(tree)
  assert.equal(cards.length, 2, 'one card per login')
  assert.equal(cards.flatMap((card) => card.props.row.readings).length, 4, 'every quota window remains visible')
  assert.deepEqual(
    cards.map((card) => [card.props.title, card.props.row.inUse]),
    [
      ['me@work.com · API key', true],
      ['Main login', false],
    ],
    'the login threads use comes first, named by its email while names are shown',
  )
  assert.ok(!JSON.stringify(cards.map((card) => card.props.title)).includes(account), 'opaque IDs never show')
  const toggle = nodes(tree).find((node) => node.type === 'AccountNamesToggle')
  assert.equal(toggle.props.place, 'usage')
  shown = false
  tree = render()
  assert.deepEqual(
    logins(tree).map((card) => card.props.title),
    ['API key 2', 'Main login'],
    'hidden, each login keeps only its place, never its email',
  )
  // Opened for a thread on the other login, every login still shows, that one first and marked Selected.
  shown = true
  tree = hooks.render(() =>
    withPlanLimits(
      PlanUsageSheet({
        hosts: ['host'],
        open: true,
        onClose() {},
        chosen: { provider: 'claude-code', accountId: 'default' },
      }),
    ),
  )
  assert.deepEqual(
    logins(tree).map((card) => [card.props.title, card.props.row.chosen, card.props.row.inUse]),
    [
      ['Main login', true, false],
      ['me@work.com · API key', false, true],
    ],
  )
  const words = (card) =>
    nodes(card.type(card.props))
      .map((node) => node.props?.children)
      .filter((text) => typeof text === 'string')
  assert.ok(words(logins(tree)[0]).includes('Selected'))
  assert.ok(words(logins(tree)[1]).includes('In use'))
  // Each limit's bar marks where an even use of its window would stand, and none where that cannot be told.
  const [card] = logins(tree)
  const limit = nodes(card.type(card.props)).find((node) => node.type?.name === 'PlanUsageReading')
  const mark = (over) => {
    const reading = {
      provider: 'claude-code',
      window: 'five_hour',
      usedPercent: 20,
      status: 'ok',
      updatedAt: Date.now(),
    }
    return find(limit.type({ reading: { ...reading, ...over } }), 'MarkedBar').props.mark
  }
  assert.equal(Math.round(mark({ resetsAt: Date.now() + 2.5 * 3_600_000 })), 50)
  assert.equal(mark({}), null)
  assert.equal(mark({ usedPercent: 100, status: 'limited', resetsAt: Date.now() + 3_600_000 }), null)
  hooks.dispose()
})

test('combined file changes have no All tab and an empty diff explains that there are no changes', async () => {
  const hooks = hookHarness(),
    calls = []
  const store = {
    computers: [{ id: 'host', access: 'full' }],
    chats: [],
    projects: [],
    drafts: {},
    isOnline: () => true,
    mayUse: () => true,
    invoke: async (...args) => {
      calls.push(args)
      if (args[1] === 'files.explorerBindings') return [{ repoId: 'repo', setupState: 'ready', repoName: 'Repo' }]
      if (args[1] === 'git.diff') return { original: 'same', modified: 'same' }
      throw Error(`Unexpected ${args[1]}`)
    },
  }
  const { FileViewer } = load('components/FileViewer.tsx', 'ios', {
    './FloatingActionButton': { FloatingActionButton: 'FloatingActionButton', FLOATING_ACTION_CLEARANCE: 0 },
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../runtime/useWorkspaces': { useWorkspaces: () => ({ host: 'host', rows: [] }) },
    '../i18n': { useT: () => ({ fileNoChanges: 'No changes in this file.' }) },
  })
  const render = () =>
    hooks.render(() =>
      FileViewer({ computerId: 'host', contextId: 'project:p', repoId: 'repo', path: 'readme.md', initial: 'all' }),
    )
  render()
  await settle()
  render()
  await settle()
  const tree = render()
  assert.deepEqual(
    Array.from(find(tree, 'Segmented').props.options, (option) => option.key),
    ['file', 'changes', 'staged'],
  )
  assert.equal(find(tree, 'Segmented').props.value, 'changes')
  assert.equal(calls.find((call) => call[1] === 'git.diff').at(-1), 'all')
  assert.ok(nodes(tree).some((node) => node.props?.children === 'No changes in this file.'))
  assert.ok(!nodes(tree).some((node) => node.props?.children === 'all'))
  hooks.dispose()
})

test('native sharing waits for the asynchronous file write before opening the system share sheet', async () => {
  const writing = deferred(),
    shared = []
  class File {
    exists = false
    uri = 'file:///cache/shared.txt'
    create() {}
    write() {
      return writing.promise
    }
  }
  const { shareDownloadedFile } = load('runtime/explorerShare.ts', 'ios', {
    'expo-file-system': { File, Paths: { cache: 'cache' } },
    './shareSheet': { openShareSheet: async (uri) => (shared.push(uri), true) },
  })
  const pending = shareDownloadedFile('file.txt', 'content')
  await settle()
  assert.deepEqual(shared, [])
  writing.resolve()
  assert.equal(await pending, true)
  assert.deepEqual(shared, ['file:///cache/shared.txt'])
})

for (const os of ['ios', 'android']) {
  test(`${os} content actions are grouped rows that fit the content, under its own title`, async () => {
    const menu = async (kind) => {
      const card = interactiveCardHarness(os, true, kind)
      card.render()
      await settle()
      const tree = card.render()
      const sheet = nodes(tree).find((node) => node.type === 'Sheet' && has(node, 'ContentAction'))
      assert.equal(sheet.props.presentation, 'screen')
      assert.equal(sheet.props.title, 'Calculator')
      const actions = nodes(sheet).filter((node) => node.type?.name === 'ContentAction')
      for (const action of actions) {
        const row = action.type(action.props)
        assert.equal(row.props.accessibilityRole, 'button')
        assert.equal(row.props.accessibilityLabel, action.props.title)
      }
      assert.equal(nodes(sheet).filter((node) => node.type === 'Button').length, 0)
      card.dispose()
      return actions.map((action) => action.props.title)
    }
    const page = await menu()
    for (const title of ['Ask about this', 'View code', 'Reset', 'Share HTML']) assert.ok(page.includes(title), title)
    const doc = await menu('doc')
    assert.ok(doc.includes('Ask about this') && doc.includes('View code') && !doc.includes('Reset'))
  })

  test(`${os} a content card keeps its title on one line, over its kind and version, and the title opens it`, async () => {
    const card = interactiveCardHarness(os, true, 'doc')
    card.render()
    await settle()
    let tree = card.render()
    const header = nodes(tree).find((node) => node.type === 'Pressable' && node.props.accessibilityHint === 'Expand')
    const [title, detail] = nodes(header).filter((node) => node.type === 'T')
    assert.equal(title.props.numberOfLines, 1)
    assert.equal(title.props.children, 'Calculator')
    assert.equal(detail.props.children, 'Doc · v1')
    assert.ok(!nodes(tree).some((node) => node.type === 'Button' && node.props.title === 'Code'))
    header.props.onPress()
    const frame = find(tree, 'InteractiveFrame')
    tree = card.render()
    frame.props.onMessage({
      ramuInteractive: 1,
      instance: frame.props.instance,
      type: 'state',
      requestId: find(tree, 'InteractiveFrame').props.snapshot,
      value: { controls: [], custom: null },
    })
    const expanded = nodes(card.render()).find(
      (node) => node.type === 'Sheet' && node.props.presentation === 'screen' && !has(node, 'ContentAction'),
    )
    assert.equal(expanded.props.open, true)
    card.dispose()
  })
}

function deliveryStoreHarness(client, missing = [], outbox = [], echo = false) {
  const hooks = hookHarness()
  const refs = []
  const calls = []
  const bindingRead = deferred()
  const threadStart = { current: null }
  let holdBindings = true
  const initial = {
    computers: [{ id: 'a', name: 'Host', status: 'online' }],
    chats: [
      { id: 'a:chat', computerId: 'a', taskId: 'task', sessionId: 'session', items: [], queue: [], status: 'running' },
    ],
    projects: [],
    drafts: {},
    outbox,
  }
  const snapshot = {
    reset: true,
    cursor: 5,
    revision: 5,
    events: [
      { seq: 1, event: { kind: 'user', text: 'Go', at: 1 } },
      { seq: 2, event: { kind: 'text', text: 'Finished while the phone was away.' } },
      { seq: 3, event: { kind: 'state', state: 'idle' } },
    ],
  }
  const projectList = { current: [] }
  const invoke = async (method, ...args) => {
    calls.push([method, ...args])
    // A host on an older Ramu, as its dispatcher answers a method it does not have.
    if (method === 'agent.page' || missing.includes(method)) throw new Error(`Unknown method ${method}`)
    // A host that shows a message it took in the thread's history, as a real one does.
    if (echo && method === 'agent.submit') {
      const seq = snapshot.cursor + 1
      snapshot.cursor = snapshot.revision = seq
      snapshot.events = [
        ...snapshot.events,
        { seq, event: { kind: 'user', text: args[1], messageId: args[5], at: seq } },
      ]
      return undefined
    }
    // The snapshot read after the send holds the message under the id it went out with.
    if (method === 'agent.submit')
      for (const { event } of snapshot.events)
        if (event.kind === 'user' && event.text === args[1] && !event.messageId) event.messageId = args[5]
    if (method === 'tasks.list') return [{ id: 'task', projectId: 'no-project', status: 'ready-for-review' }]
    if (method === 'projects.list') return projectList.current
    if (method === 'repos.list') return [{ id: 'r1', name: 'site' }]
    if (method === 'agent.all') return [{ id: 'session', taskId: 'task', createdAt: 1, state: 'idle', settings: {} }]
    if (method === 'agent.changes') return snapshot
    if (method === 'agent.tail') return { complete: true, events: snapshot.events }
    if (method === 'tasks.bindings') return holdBindings ? bindingRead.promise : []
    if (method === 'agent.goal' || method === 'settings.models.get') return null
    if (method === 'preferences.layers.get') return { mobile: null }
    if (method === 'settings.app.get') return {}
    if (method === 'thread.start')
      return threadStart.current
        ? threadStart.current()
        : { task: { id: 'new-task', workspaceId: 'w', projectId: 'no-project' }, session: { id: 'new-session' } }
    if (method === 'tasks.create') return { id: 'new-task', workspaceId: 'w', projectId: 'no-project' }
    if (method === 'agent.start') return { id: 'new-session' }
    return []
  }
  const { StoreProvider } = load(
    'runtime/store.tsx',
    'ios',
    {
      './hostConnection': hostConnection,
      react: {
        ...hooks.react,
        createContext: () => ({ Provider: 'Store' }),
        useEffect() {},
        useRef(value) {
          const ref = hooks.react.useRef(value)
          refs.push(ref)
          return ref
        },
      },
      'react-native': { AppState: { currentState: 'active' } },
      '../storage': {
        readLocal: (defaults) => ({ ...defaults, ...initial }),
        writeLocal: async () => {},
        readPageCopy: async () => null,
        writePageCopy: async () => {},
        dropPageCopies() {},
        readOutbox: () => null,
        writeOutbox() {},
        onOtherTab: () => () => {},
        oneTabAtATime: (_name, work) => work(),
        readSendJournal: () => [],
        readDrafts: () => null,
        writeDrafts: () => {},
        writeSendJournal() {},
        readToken: async () => 'token',
        readRenewedAt: async () => Date.now(),
        readKeyBound: async () => true,
      },
      './refreshDepth': load('runtime/refreshDepth.ts', 'ios'),
      './appRelease': { appRelease: () => '1.0.0' },
      './newChatHost': { newChatHost: () => 'a' },
      './workspaces': workspaceChoices,
      './transport': (() => {
        class HostError extends Error {}
        return {
          HostError,
          SuspendedError: class extends HostError {},
          HostClient: client?.(invoke),
          readConnectionStatus: async () => ({ protocol: 2 }),
        }
      })(),
      ...(client
        ? {
            './deviceOs': { thisDeviceOs: () => null, thisDeviceName: () => 'Phone' },
            './deviceKey': { ensurePhoneProver: async () => null },
          }
        : {}),
      './scrollBusy': load('runtime/scrollBusy.ts', 'ios'),
      './screenSlide': load('runtime/screenSlide.ts', 'ios'),
      './heldThreads': load('runtime/heldThreads.ts', 'ios'),
      './shareRows': load('runtime/shareRows.ts', 'ios'),
      './transcript': mobileTranscript,
      './threadPages': appModule('runtime/threadPages'),
      './transcriptBuild': appModule('runtime/transcriptBuild'),
      '@ramu/shared/transcriptPage': realSharedModule('transcriptPage'),
      '@ramu/shared/unknownMethod': realSharedModule('unknownMethod'),
      '@ramu/shared/chat/agentActivity': {
        agentActivityLabel: () => null,
        currentStep: () => null,
        isTurnThinking: () => false,
        latestCall: () => null,
        messageLast: () => false,
        turnSteps: () => [],
        turnStartedAt: () => null,
      },
      '@ramu/shared/chat/inputSummary': { inputSummary: () => null },
      '@ramu/shared/chat/compaction': { isCompacting: () => false },
      '@ramu/shared/chat/helperPresentation': { runningCommands: () => [], awaitedCommands: () => [] },
      '@ramu/shared/chat/threadStatus': { newerTaskSnapshot: (_, next) => next },
    },
    {
      AbortController,
      // Reconnects, rebuilds and the hold on a sent message must not keep the tests running.
      setTimeout: (run, ms) => {
        const timer = setTimeout(run, ms)
        if (ms > 1000) timer.unref()
        return timer
      },
    },
  )
  const render = () => hooks.render(() => StoreProvider({ children: null })).props.store
  render()
  const state = refs[0]
  const connections = refs[1]
  const attach = () => {
    const connection = { controller: new AbortController(), client: { invoke }, read: new Map() }
    connections.current.set('a', connection)
    state.current.computers[0].status = 'online'
    return connection
  }
  return {
    render,
    state,
    calls,
    projectList,
    threadStart,
    attach,
    release() {
      holdBindings = false
      bindingRead.resolve([])
    },
    dispose: () => hooks.dispose(),
  }
}

/** The store's own connecting, over a host that can go away and come back, with what each connection is asked for. */
function reconnectingStore(outbox = [], echo = false) {
  const clients = []
  const fails = { current: null }
  const h = deliveryStoreHarness(
    (invoke) =>
      class {
        asked = []
        log = []
        constructor() {
          clients.push(this)
        }
        currentToken = () => 'token'
        useToken() {}
        close() {
          // As the phone's socket does, a closed connection forgets everything it was asked for.
          this.asked.length = 0
          this.end?.()
        }
        invoke(method, ...args) {
          this.log.push(method)
          return (method === 'projects.list' && fails.current?.()) || invoke(method, ...args)
        }
        watch(channels, keys) {
          const entry = keys?.['agent:event']?.[0]
          this.log.push(`watch ${entry}`)
          this.asked.push(entry)
          return () => {
            if (this.asked.includes(entry)) this.asked.splice(this.asked.indexOf(entry), 1)
          }
        }
        stream(receive, ready) {
          this.receive = receive
          void ready()
          return new Promise((resolve) => (this.end = resolve))
        }
      },
    [],
    outbox,
    echo,
  )
  h.release()
  const settled = async () => {
    for (let round = 0; round < 6; round++) await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return { ...h, clients, fails, settled }
}

test('hours of opening threads and reconnecting leave the phone holding no more than the first round did', async () => {
  const h = reconnectingStore()
  let store = h.render()
  store.retry('a')
  await h.settled()
  const [chat] = h.state.current.chats
  const chats = Array.from({ length: 40 }, (_, index) => ({
    ...chat,
    id: `a:t${index}`,
    taskId: `t${index}`,
    sessionId: `s${index}`,
    executionState: 'idle',
    items: [],
  }))
  const round = async () => {
    h.state.current = { ...h.state.current, chats }
    store = h.render()
    for (const { sessionId } of chats) {
      const leave = store.watch('a', ['agent:event'], { 'agent:event': [sessionId] })
      const off = store.subscribe('a', () => {})
      await store.caughtUp('a', sessionId)
      off()
      leave()
    }
    await h.settled()
    return store.threadsHeld()
  }
  const first = await round()
  assert.equal(first.threads, 12)
  for (let n = 0; n < 4; n++) {
    // The phone was put away and taken out again.
    store.retry('a')
    await h.settled()
    assert.deepEqual(await round(), first)
  }
  // Each thread left is no longer followed, and only the last connection is open.
  for (const client of h.clients) assert.deepEqual(client.asked, [])
  // One still on screen stays, however many are opened after it.
  const stay = store.watch('a', ['agent:event'], { 'agent:event': ['s0'] })
  await store.caughtUp('a', 's0')
  await round()
  assert.equal(store.transcriptRead('a', 's0'), true)
  stay()
  h.dispose()
})

test('messages an earlier phone build left waiting go out by themselves once the host is reached, each once and in order', async () => {
  // As build 99 saved them: plain waiting follow-ups, with no request id of their own yet.
  const waiting = [
    'and why delivery shows multiple rows',
    'make this better on phone and desktop',
    'add an option to hide cost',
  ].map((text, index) => ({
    id: `old-${index}`,
    computerId: 'a',
    chatId: 'a:chat',
    kind: 'message',
    text,
    mode: 'queue',
    createdAt: 1000 + index,
    state: 'waiting',
  }))
  const h = reconnectingStore(waiting, true)
  const store = h.render()
  store.retry('a')
  for (let round = 0; round < 6 && h.calls.filter(([method]) => method === 'agent.submit').length < 3; round++)
    await new Promise((resolve) => setTimeout(resolve, 150))
  const sent = h.calls.filter(([method]) => method.startsWith('agent.submit'))
  assert.deepEqual(
    sent.map(([method, session, text, , , , requestId]) => [method, session, requestId, text]),
    waiting.map((item) => ['agent.submit', 'session', item.id, item.text]),
  )
  assert.ok(
    h.state.current.outbox.every((item) => item.state === 'accepted'),
    JSON.stringify(h.state.current.outbox.map((item) => item.state)),
  )
  h.state.current.computers = []
  for (const client of h.clients) client.close()
  h.dispose()
})

test('a thread opened before its host is reached gets its answers live, and again after every reconnect', async () => {
  const h = reconnectingStore()
  const store = h.render()
  const close = store.watch('a', ['agent:event'], { 'agent:event': ['session'] })
  store.retry('a')
  await h.settled()
  assert.deepEqual(h.clients.at(-1).asked, ['session'])
  // Asked for before its transcript is read, so nothing is missed between the two.
  const { log } = h.clients.at(-1)
  assert.ok(log.indexOf('watch session') < log.indexOf('agent.changes'), log.join(', '))

  // Coming back to the app, or another network, closes that connection and opens a new one.
  store.retry('a')
  await h.settled()
  assert.equal(h.clients.length, 2)
  assert.deepEqual(h.clients[1].asked, ['session'])
  close()
  assert.deepEqual(h.clients[1].asked, [])
  h.state.current.computers = []
  for (const client of h.clients) client.close()
  h.dispose()
})

test('a screen already open is told each time its host is reached, since nothing replays what it missed', async () => {
  const h = reconnectingStore()
  const store = h.render()
  const heard = []
  const off = store.subscribe('a', (channel) => heard.push(channel))
  store.retry('a')
  await h.settled()
  assert.deepEqual(heard, ['background:connection'])
  // Coming back to the app closes the connection and opens a new one while the host still reads as online.
  store.retry('a')
  await h.settled()
  assert.deepEqual(heard, ['background:connection', 'background:connection'])
  off()
  h.state.current.computers = []
  for (const client of h.clients) client.close()
  h.dispose()
})

test('a thread starting work for a sent message shows the message in the same update as the running state', async () => {
  const h = reconnectingStore()
  const store = h.render()
  const close = store.watch('a', ['agent:event'], { 'agent:event': ['session'] })
  store.retry('a')
  await h.settled()
  const client = h.clients.at(-1)
  const tell = (seq, event) => client.receive('agent:event', { sessionId: 'session', seq, revision: 20 + seq, event })
  tell(14, { kind: 'user', text: 'next', messageId: 'out-1' })
  tell(15, { kind: 'state', state: 'running' })
  // Read at once, as the screen draws it: a row arriving later leaves a frame of a busy thread without its message.
  const chat = h.state.current.chats[0]
  assert.equal(chat.status, 'running')
  assert.ok(chat.items.some((item) => item.kind === 'user' && item.messageId === 'out-1'))
  close()
  h.state.current.computers = []
  for (const client of h.clients) client.close()
  h.dispose()
})

test('a jump to a step’s words puts back only the earlier work that holds them, and keeps what is live', async () => {
  const h = reconnectingStore()
  const store = h.render()
  const close = store.watch('a', ['agent:event'], { 'agent:event': ['session'] })
  store.retry('a')
  await h.settled()
  const client = h.clients.at(-1)
  const tell = (seq, event) => client.receive('agent:event', { sessionId: 'session', seq, revision: 20 + seq, event })
  tell(10.5, { kind: 'earlier-work', from: 11, to: 13, steps: 1 })
  tell(13.5, { kind: 'earlier-work', from: 13.6, to: 13.8, steps: 1 })
  tell(14, { kind: 'text', text: 'Live reply' })
  const asked = []
  const invoke = client.invoke.bind(client)
  client.invoke = (method, ...args) => {
    if (method !== 'agent.work') return invoke(method, ...args)
    asked.push(args)
    return Promise.resolve([
      { seq: 11, event: { kind: 'thinking', text: 'Earlier thought' } },
      { seq: 13.7, event: { kind: 'thinking', text: 'Another' } },
      { seq: 14, event: { kind: 'text', text: 'Older copy' } },
    ])
  }
  await h.render().openQuotedWork('a', 'session', 'earlier thought')
  assert.deepEqual(asked, [['session', 11, 13.8]])
  const events = h.render().eventsOf('a', 'session')
  assert.ok(events.some((event) => event.text === 'Earlier thought'))
  assert.ok(events.some((event) => event.text === 'Live reply'))
  assert.ok(!events.some((event) => event.text === 'Older copy' || event.text === 'Another'))
  assert.equal(events.filter((event) => event.kind === 'earlier-work').length, 1)
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.ok(h.state.current.chats[0].items.some((item) => item.text === 'Earlier thought'))
  close()
  h.state.current.computers = []
  for (const each of h.clients) each.close()
  h.dispose()
})

test('the model picker gets the host’s logins without waiting for the transcripts, and after a read that failed', async () => {
  const h = reconnectingStore()
  const reading = deferred()
  // The thread lists never finish loading, as on a phone put away too soon.
  h.fails.current = () => reading.promise
  h.render().retry('a')
  await h.settled()
  assert.deepEqual(h.render().appPreferences.a, {})

  const client = h.clients.at(-1)
  const invoke = client.invoke.bind(client)
  const logins = { providerBinaries: { 'claude-code': { accounts: [{ id: 'second' }] } } }
  let answers = [() => Promise.reject(new Error('Timed out')), () => Promise.resolve(logins)]
  client.invoke = (method, ...args) => (method === 'settings.app.get' ? answers.shift()() : invoke(method, ...args))
  client.receive('settings:changed', {})
  await h.settled()
  assert.deepEqual(h.render().appPreferences.a, {})
  h.fails.current = null
  reading.resolve([])
  await h.settled()
  await h.render().refresh('a', 'live')
  await h.settled()
  assert.deepEqual(h.render().appPreferences.a, logins)
  // Once read, the periodic refresh leaves it alone.
  await h.render().refresh('a', 'live')
  assert.equal(answers.length, 0)

  // An older, slower answer never replaces a newer one.
  const slow = deferred()
  answers = [() => slow.promise, () => Promise.resolve({ newer: true })]
  client.receive('settings:changed', {})
  client.receive('settings:changed', {})
  await h.settled()
  slow.resolve(logins)
  await h.settled()
  assert.deepEqual(h.render().appPreferences.a, { newer: true })
  h.state.current.computers = []
  for (const each of h.clients) each.close()
  h.dispose()
})

test('an answer that arrives while a refresh fails still shows', async () => {
  const h = reconnectingStore()
  const store = h.render()
  const close = store.watch('a', ['agent:event'], { 'agent:event': ['session'] })
  store.retry('a')
  await h.settled()
  const read = deferred()
  h.fails.current = () => read.promise
  const refreshing = store.refresh('a').catch(() => {})
  await h.settled()
  h.clients
    .at(-1)
    .receive('agent:event', { sessionId: 'session', seq: 9, revision: 9, event: { kind: 'text', text: 'The answer' } })
  read.reject(new Error('The host did not answer in time'))
  await refreshing
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.ok(
    h.state.current.chats[0].items.some((item) => item.kind === 'text' && item.text === 'The answer'),
    JSON.stringify(h.state.current.chats[0].items),
  )
  close()
  h.state.current.computers = []
  for (const client of h.clients) client.close()
  h.dispose()
})

test('an acknowledged send never leaves an empty transcript during the host snapshot handoff', async () => {
  const h = deliveryStoreHarness()
  h.attach()
  await h.render().send('a:chat', 'Go', 'send')
  const shows = () => [...h.state.current.outbox, ...h.state.current.chats[0].items].some((row) => row.text === 'Go')
  // The thread's folders are never answered here: the message does not wait for them.
  for (let step = 0; step < 200 && h.state.current.outbox.length; step++) {
    assert.ok(shows(), `step ${step}`)
    await Promise.resolve()
  }
  await settle()
  assert.equal(h.state.current.outbox.length, 0)
  assert.equal(h.state.current.chats[0].items[0].text, 'Go')
  assert.equal(h.calls.filter(([method]) => method === 'agent.submit').length, 1)
  h.dispose()
})

test('a new thread is created and started with one host call, without a plan or setup on the current checkout', async () => {
  const h = deliveryStoreHarness()
  h.attach()
  await h.render().createChat({
    computerId: 'a',
    projectId: 'no-project',
    text: 'Hi',
    mode: 'current',
    provider: 'claude-code',
    model: '',
    effort: '',
  })
  await settle()
  const order = h.calls
    .map(([method]) => method)
    .filter((method) => /^(repos|tasks)\.(plan|create|setup)$|^agent\.start$|^thread\.start$/.test(method))
  assert.deepEqual(order, ['thread.start'], 'one host call creates the thread and starts the agent')
  assert.equal(h.state.current.chats.find((chat) => chat.taskId === 'new-task').sessionId, 'new-session')
  h.dispose()
})

const newThread = {
  computerId: 'a',
  projectId: 'no-project',
  text: 'Hi',
  mode: 'current',
  provider: 'claude-code',
  model: '',
  effort: '',
}

test('a thread started from an issue is linked to it once the host has made the thread', async () => {
  const h = deliveryStoreHarness()
  h.attach()
  const issue = { repoId: 'r1', number: 12, title: 'Login fails', url: 'https://github.com/a/b/issues/12' }
  await h.render().createChat({ ...newThread, issue })
  await settle()
  const link = h.calls.find(([method]) => method === 'forge.linkIssue')
  assert.ok(link, 'the issue is linked')
  assert.deepEqual(link.slice(-2), ['new-task', issue])
  h.dispose()
})

test('a thread whose start failed on the host is kept, so the retry starts it instead of creating another', async () => {
  const h = deliveryStoreHarness()
  h.attach()
  h.threadStart.current = () => ({
    task: { id: 'new-task', workspaceId: 'w' },
    session: null,
    error: 'Provider unavailable',
  })
  await h.render().createChat(newThread)
  await settle()
  const [item] = h.state.current.outbox
  assert.equal(item.state, 'uncertain')
  assert.equal(item.error, 'Provider unavailable')
  const chat = h.state.current.chats.find((c) => c.taskId === 'new-task')
  assert.ok(chat, 'the host thread is adopted')
  assert.equal(chat.sessionId, null)
  h.dispose()
})

test('a refresh interrupted mid-stream recovers all missed text on the next connection', async () => {
  const h = deliveryStoreHarness()
  const old = h.attach()
  const first = h.render().refresh('a', true)
  await settle()
  old.controller.abort()
  h.attach()
  h.release()
  await first
  assert.equal(h.state.current.chats[0].items.length, 0, 'an old connection cannot replace the visible transcript')
  await h.render().refresh('a', true)
  assert.equal(
    h.state.current.chats[0].items.find((row) => row.kind === 'text').text,
    'Finished while the phone was away.',
  )
  assert.equal(h.state.current.chats[0].executionState, 'idle')
  assert.deepEqual(
    h.calls.filter(([method]) => method === 'agent.changes').map((call) => call[2]),
    [],
    'a thread nobody has open reads its tail, with no catch-up cursor to consume',
  )
  h.dispose()
})

test('the once-a-minute read keeps each project’s repositories instead of asking for them again', async () => {
  const h = deliveryStoreHarness()
  h.attach()
  // The harness holds the bindings read until released; a refresh waits for it.
  h.release()
  h.projectList.current = [{ id: 'p1', name: 'Site' }]
  await h.render().refresh('a', true)
  await h.render().refresh('a', 'live')
  assert.equal(h.calls.filter(([method]) => method === 'repos.list').length, 1)
  assert.deepEqual(h.state.current.projects.find((project) => project.id === 'a:p1').repos, ['site'])
  await h.render().refresh('a', true)
  assert.equal(h.calls.filter(([method]) => method === 'repos.list').length, 2, 'a full read asks again')
  h.dispose()
})

test('the top toolbar Search action opens the root search screen', () => {
  const pushed = []
  const { useTabActions } = load('components/Overlays.tsx', 'ios', {
    'expo-router': { useRouter: () => ({ push: (path) => pushed.push(path) }) },
    '../i18n': { useT: () => ({ settings: 'Settings', searchTab: 'Search' }) },
  })
  const action = nodes(useTabActions()).find((node) => node.type === 'HeaderButton' && node.props.label === 'Search')
  assert.equal(action.props.systemIcon, 'magnifyingglass')
  action.props.onPress()
  assert.deepEqual(pushed, ['/search'])
})

const workTab = (computers, pushed = []) => {
  const WorkThreads = () => null
  const { default: WorkTab } = load('app/(tabs)/work/index.tsx', 'ios', {
    '../../../components/WorkThreads': { WorkThreads },
    '../../../runtime/places': { workHref: () => '/more', workTabOf: () => 'work' },
    '../../../runtime/store': { useStore: () => ({ selected: 'a', computers }) },
    '../../../i18n': { useT: () => ({ pair: 'Pair host' }), useSay: () => (text) => text },
    'expo-router': {
      Redirect: 'Redirect',
      useLocalSearchParams: () => ({}),
      useRouter: () => ({ push: (path) => pushed.push(path) }),
    },
  })
  const tree = WorkTab()
  // The pairing step is its own small screen; draw it as the tab would.
  return { tree: tree.type === WorkThreads ? tree : tree.type(tree.props), WorkThreads }
}

for (const status of ['online', 'offline', 'revoked', null]) {
  test(`the threads tab ${status ?? 'unpaired'} lists the threads or provides pairing`, () => {
    const pushed = []
    const { tree, WorkThreads } = workTab(status ? [{ id: 'a', status }] : [], pushed)
    if (status === 'online' || status === 'offline') {
      assert.equal(tree.type, WorkThreads)
    } else {
      // Pairing is the empty state's step, under its words.
      const pair = find(tree, 'Nothing').props.action
      assert.equal(pair.props.title, 'Pair host')
      pair.props.onPress()
      // A revoked host pairs again; a phone with none opens the welcome screen's ways to pair.
      assert.deepEqual(pushed, [status ? '/pair' : '/welcome'])
      assert.equal(find(tree, 'Header').props.back, false)
    }
  })
}

test('the threads tab lists the hosts still paired when the selected one was revoked', () => {
  const { tree, WorkThreads } = workTab([
    { id: 'a', status: 'revoked' },
    { id: 'b', status: 'online' },
  ])
  assert.equal(tree.type, WorkThreads)
})

test('iOS dialogs use a native sheet, navigation stack, close action and scroll-edge surface', () => {
  const native = {
    Host: 'SwiftHost',
    BottomSheet: 'SwiftSheet',
    NavigationStack: 'SwiftStack',
    RNHostView: 'RNHost',
    ScrollView: 'SwiftScroll',
    Button: 'SwiftButton',
    ToolbarItem: 'SwiftToolbarItem',
    Toolbar: Object.assign(() => null, { Content: 'SwiftToolbarContent' }),
  }
  const modifiers = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (...args) => ({ name, args }),
    },
  )
  const { NativeSheet } = load('components/NativeSheet.ios.tsx', 'ios', {
    '@expo/ui/swift-ui': native,
    '@expo/ui/swift-ui/modifiers': modifiers,
  })
  let closed = 0
  const tree = NativeSheet({ open: true, title: 'Plan usage', onClose: () => closed++, children: 'Readings' })
  assert.equal(find(tree, 'SwiftSheet').props.isPresented, true)
  assert.equal(find(tree, 'SwiftScroll').props.modifiers[0].name, 'scrollEdgeEffectStyle')
  const stack = find(tree, 'SwiftStack')
  assert.equal(stack.props.modifiers.find((m) => m.name === 'presentationBackground').args[0], 'window')
  assert.deepEqual(
    JSON.parse(JSON.stringify(stack.props.modifiers.find((m) => m.name === 'presentationDetents').args[0])),
    ['medium', 'large'],
  )
  const toolbar = nodes(tree).find((node) => node.type === native.Toolbar)
  assert.equal(toolbar.props.modifiers.find((m) => m.name === 'navigationTitle').args[0], 'Plan usage')
  assert.equal(find(tree, 'SwiftButton').props.role, 'close')
  find(tree, 'SwiftButton').props.onPress()
  assert.equal(closed, 1)
  find(tree, 'SwiftSheet').props.onIsPresentedChange(false)
  assert.equal(closed, 2)
  const large = NativeSheet({
    open: true,
    title: 'Questions',
    presentation: 'screen',
    scroll: false,
    onClose() {},
    children: 'Form',
  })
  assert.equal(find(large, 'SwiftScroll'), undefined, 'self-scrolling content has no nested scroll view')
  assert.equal(find(large, 'RNHost').props.matchContents, false)
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(find(large, 'SwiftStack').props.modifiers.find((m) => m.name === 'presentationDetents').args[0]),
    ),
    ['large'],
  )
})

test('an iPhone sheet that fits its content is as tall as it is, once measured', () => {
  const hooks = hookHarness()
  const { NativeSheet } = load('components/NativeSheet.ios.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react },
    './hostedWidth': load('components/hostedWidth.ts', 'ios', { react: { ...require('react'), ...hooks.react } }),
    '@expo/ui/swift-ui': {
      NavigationStack: 'SwiftStack',
      RNHostView: 'RNHost',
      Toolbar: Object.assign(() => null, { Content: 'SwiftToolbarContent' }),
    },
    '@expo/ui/swift-ui/modifiers': new Proxy(
      {},
      {
        get:
          (_, name) =>
          (...args) => ({ name, args }),
      },
    ),
  })
  const draw = () => hooks.render(() => NativeSheet({ open: true, fit: true, onClose() {}, children: 'Choices' }))
  const detents = (tree) =>
    JSON.parse(
      JSON.stringify(find(tree, 'SwiftStack').props.modifiers.find((m) => m.name === 'presentationDetents').args[0]),
    )
  const measure = (height) =>
    find(draw(), 'RNHost').props.children.props.onLayout({ nativeEvent: { layout: { width: 390, height } } })
  assert.deepEqual(detents(draw()), ['medium', 'large'])
  measure(120)
  const [short] = detents(draw())
  measure(200)
  const [taller] = detents(draw())
  assert.ok(short.height > 120)
  assert.equal(taller.height - short.height, 80)
  hooks.dispose()
})

test("an iPhone sheet's content keeps taking taps one level down, where its toolbar gains Back", () => {
  const native = {
    Host: 'SwiftHost',
    BottomSheet: 'SwiftSheet',
    NavigationStack: 'SwiftStack',
    RNHostView: 'RNHost',
    ScrollView: 'SwiftScroll',
    Button: 'SwiftButton',
    ToolbarItem: 'SwiftToolbarItem',
    Toolbar: Object.assign(() => null, { Content: 'SwiftToolbarContent' }),
  }
  const modifiers = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (...args) => ({ name, args }),
    },
  )
  const { NativeSheet } = load('components/NativeSheet.ios.tsx', 'ios', {
    '@expo/ui/swift-ui': native,
    '@expo/ui/swift-ui/modifiers': modifiers,
  })
  const sheet = (onBack) =>
    NativeSheet({
      open: true,
      title: 'Model',
      presentation: 'screen',
      scroll: false,
      onClose() {},
      onBack,
      children: 'Rows',
    })
  const items = (tree) => nodes(tree).filter((node) => node.type === 'SwiftToolbarItem').length
  // Going to the model sheet's Account page adds Back beside Close. @expo/ui wraps the hosted content in one layer per
  // toolbar item, so SwiftUI rebuilds the host around the same content, and the rebuilt host must take over its touches.
  assert.deepEqual([items(sheet()), items(sheet(() => {}))], [1, 2])
  const ui = require.resolve('@expo/ui/package.json')
  const { version } = JSON.parse(readFileSync(ui, 'utf8'))
  const patched = readFileSync(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8')
  assert.ok(patched.includes(`'@expo/ui@${version}': patches/`), `the touch fix is patched into @expo/ui ${version}`)
  const helper = readFileSync(posix.join(posix.dirname(ui), 'ios/ExpoUITouchHandlerHelper.mm'), 'utf8')
  const attach = helper.slice(
    helper.indexOf('createAndAttachTouchHandlerForView'),
    helper.indexOf('detachTouchHandler'),
  )
  assert.ok(!attach.includes('return nil'), 'a rebuilt host replaces the old handler instead of attaching none')
  assert.ok(attach.includes('detachFromView:view'))
  assert.match(helper.slice(helper.indexOf('detachTouchHandler')), /touchHandler\.view == view/)
})

test('the shared Sheet routes every iOS dialog, including full workflows, through native navigation', () => {
  for (const presentation of [undefined, 'screen']) {
    const hooks = hookHarness()
    const ui = load('components/ui.tsx', 'ios', {
      react: { ...require('react'), ...hooks.react },
      './NativeSheet': { NativeSheet: 'NativeSheet' },
    })
    const lazy = ui.Sheet({
      open: true,
      title: 'Choose a repository',
      children: 'Projects',
      onClose() {},
      presentation,
    })
    const tree = hooks.render(() => lazy.type(lazy.props))
    assert.equal(tree.type, 'NativeSheet')
    assert.equal(tree.props.title, 'Choose a repository')
    assert.equal(tree.props.presentation, presentation)
  }
})

test('an iOS sheet that has never opened renders nothing, so screen updates do not redraw it', () => {
  const hooks = hookHarness()
  const ui = load('components/ui.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react },
    './NativeSheet': { NativeSheet: 'NativeSheet' },
  })
  const lazy = ui.Sheet({ open: false, title: 'Usage', children: 'Readings', onClose() {} })
  assert.equal(
    hooks.render(() => lazy.type(lazy.props)),
    null,
  )
})

test('Settings uses a native scroll edge and gains a raised background after content scrolls underneath', () => {
  const screen = load('components/Screen.tsx', 'ios', { 'react-native': { Platform: { OS: 'ios', Version: 26 } } })
  const atTop = screen.Header({ title: 'Settings', align: 'center', scrollEdge: true, scrolled: false })
  const scrolled = screen.Header({ title: 'Settings', align: 'center', scrollEdge: true, scrolled: true })
  assert.equal(find(atTop, 'StackScreen').props.options.headerTransparent, true)
  assert.equal(find(atTop, 'StackScreen').props.options.headerStyle.backgroundColor, 'transparent')
  assert.equal(find(scrolled, 'StackScreen').props.options.headerStyle.backgroundColor, 'raised2')
  assert.equal(find(scrolled, 'StackScreen').props.options.scrollEdgeEffects.top, 'soft')
})

test('Work → Threads uses native toolbar buttons for sorting, search and New thread on iOS', () => {
  const hooks = hookHarness()
  let threadReads = {}
  const react = { ...require('react'), ...hooks.react }
  const screen = load('components/Screen.tsx', 'ios', {
    react,
    './ui': new Proxy({ tap() {} }, { get: (target, key) => (key in target ? target[key] : String(key)) }),
    'react-native': { Platform: { OS: 'ios', Version: 26 }, UIManager: { hasViewManagerConfig: () => true } },
  })
  const { WorkThreads } = load('components/WorkThreads.tsx', 'ios', {
    '@ramu/shared/chat/threadRowFact': { showsHost: (count) => count > 1 },
    '../runtime/identities': {
      IDENTITY_VIEW_KEY: 'pref-device:identityView',
      useHostsIdentities: () => new Map(),
      projectIdentity: () => null,
    },
    '../runtime/busyMode': phoneBehavior,
    '../runtime/useDelayedStatus': { useDelayedStatus: (_key, value) => value },
    react,
    '../runtime/store': {
      useStore: () => ({
        chats: [],
        doneBases: {},
        projects: [],
        selected: 'a',
        computers: [{ id: 'a', name: 'Host', status: 'online' }],
        outbox: [],
        appPreferences: {},
        notices: {},
        language: 'en',
        threadReads,
        invoke: async () => [],
      }),
    },
    '../i18n': {
      useT: () => ({
        chats: 'Threads',
        empty: 'No threads yet',
        newChat: 'New thread',
        settings: 'Settings',
        search: 'Search threads',
      }),
      useSay: () => (text) => text,
    },
    'expo-router': {
      useRouter: () => ({ push: (path) => pushed.push(path) }),
      useLocalSearchParams: () => ({}),
      useFocusEffect() {},
    },
    './Screen': screen,
  })
  const pushed = []
  const render = () => hooks.render(() => WorkThreads())
  const tree = render()
  // Until the host's threads are read the empty list says it is loading (after the loading
  // rule's delay), and "No threads yet" only afterwards.
  const footer = (rendered) => nodes(find(rendered, screen.PageLegendList).props.ListFooterComponent)
  const loadingLine = (node) => node.type === 'LoadingLine' || node.type?.name === 'LoadingLine'
  assert.ok(footer(tree).some(loadingLine))
  assert.ok(!JSON.stringify(footer(tree)).includes('No threads yet'))
  threadReads = { a: 'read' }
  assert.ok(!footer(render()).some(loadingLine))
  assert.ok(JSON.stringify(footer(render())).includes('No threads yet'))
  const header = nodes(tree).find((node) => node.type === screen.Header)
  assert.equal(header.props.scrollEdge, true)
  assert.equal(header.props.title, 'Work')
  assert.equal(header.props.left, undefined)
  const native = screen.Header(header.props)
  const buttons = nodes(native).filter((node) => node.type === 'ToolbarButton')
  // New thread sits in the header on iOS with ⋯ beside it, so the list starts under the title; Settings lives under More.
  assert.deepEqual(
    buttons.map((node) => node.props.accessibilityLabel),
    ['New thread'],
  )
  const { actions } = nodes(header.props.right).find((node) => node.props?.actions).props
  assert.deepEqual(
    Array.from(actions, (action) => action.label),
    ['Search threads', 'Sort'],
  )
  buttons[0].props.onPress()
  actions[0].onPress()
  assert.deepEqual(pushed, ['/new', '/search'])
  // No search field or HostLine sits between the title and the list.
  const listHeader = nodes(find(tree, screen.PageLegendList).props.ListHeaderComponent)
  assert.equal(
    listHeader.find((node) => node.type?.name === 'HostLine' || node.type?.name === 'SearchEntry'),
    undefined,
  )
  assert.ok(!nodes(native).some((node) => node.type === 'ToolbarView'))
  assert.equal(find(native, 'StackScreen').props.options.headerTransparent, true)
  assert.equal(find(native, 'StackScreen').props.options.scrollEdgeEffects.top, 'soft')
  hooks.dispose()
})

test('a chat’s Threads list draws its groups through the virtual list, names other hosts only, and keeps Done as it was left', async () => {
  const thread = (id, host, extra) => ({
    id: `${host}:${id}`,
    taskId: id,
    computerId: host,
    projectId: 'p',
    title: id,
    status: 'idle',
    executionState: 'idle',
    createdAt: 1,
    lastActiveAt: 1,
    items: [],
    ...extra,
  })
  const plan = thread('plan', 'a', {
    projectId: 'no-project',
    channel: { id: 'ramu-chat', name: 'Ramu', inApp: true },
    startedElsewhere: ['away'],
  })
  const drafts = {}
  const older = []
  const store = {
    chats: [
      plan,
      thread('here', 'a', { reportsTo: 'plan', status: 'running' }),
      thread('away', 'b', { status: 'running', createdAt: 2 }),
      thread('old', 'a', { reportsTo: 'plan', doneAt: 5 }),
    ],
    drafts,
    outbox: [],
    projects: [{ id: 'p', computerId: 'a', name: 'api' }],
    computers: [
      { id: 'a', name: 'A', status: 'online' },
      { id: 'b', name: 'B', status: 'online' },
    ],
    doneBases: { a: { floor: { doneAt: 5, id: 'old' }, top: null, gen: 0 }, b: { floor: 'end', top: null, gen: 0 } },
    setDraft: (key, value) => (drafts[key] = value),
    // Host `a` holds two older ones; the page arrives in the phone's list as it is read.
    readDone: async (host, cursor, limit, filter) => {
      older.push([host, cursor.id, limit, filter.list, filter.chat])
      if (!limit) return { tasks: [], remaining: 2 }
      const page = [3, 2].map((doneAt) => ({ id: `older${doneAt}`, doneAt }))
      store.chats = [...store.chats, ...page.map(({ id, doneAt }) => thread(id, 'a', { reportsTo: 'plan', doneAt }))]
      return { tasks: page, remaining: 0 }
    },
  }
  const current = () => store
  const hooks = hookHarness()
  const kept = {}
  const went = []
  const sheet = { id: 'a:plan', open: true, onClose: () => went.push('close') }
  let picker
  const toasts = []
  const boards = appModule('runtime/chatBoards')
  const { ThreadsSheet } = load('components/ThreadsSheet.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useRouter: () => ({ push: (route) => went.push(route) }) },
    'react-native-gesture-handler': { GestureHandlerRootView: 'GestureHandlerRootView' },
    '@legendapp/list/react-native': { LegendList: 'LegendList' },
    '../runtime/presentation': { afterDismissals: (run) => run() },
    '../runtime/splitLayout': { threadRoute: (id) => ({ pathname: '/chat/[id]', params: { id } }) },
    './Keyboard': { useKeyboardHeight: () => ({ height: 0 }) },
    './paneContext': { ThreadPicker: 'ThreadPicker' },
    './ui': { Button: 'Button', Sheet: 'Sheet', T: 'T' },
    '../runtime/store': {
      useStoreFields: (select) => select(store),
      useLatestStore: () => () => store,
    },
    '@ramu/shared/chat/threadBoard': sharedModule('chat/threadBoard'),
    './WorkThreads': { PART_KEY: 'pref-device:fold:' },
    '../runtime/pauseProject': load('runtime/pauseProject.ts', 'ios', {
      '@ramu/shared/chat/chatPause': sharedModule('chat/chatPause'),
      './toast': { showToast: (...toast) => toasts.push(toast), showError() {} },
    }),
    './ThreadGroupHead': { ThreadGroupHead: 'ThreadGroupHead' },
    './ThreadFoldLine': { MoreDoneLine: 'MoreDoneLine', MissingDone: 'MissingDone' },
    '../runtime/useDoneList': load('runtime/useDoneList.ts', 'ios', {
      react: hooks.react,
      './store': { useStoreFields: (select) => select(store), useLatestStore: () => current },
    }),
    '../runtime/useWorkContents': load('runtime/useWorkContents.ts', 'ios', {
      react: hooks.react,
      './store': { useStoreFields: (select) => select(store), useLatestStore: () => current },
    }),
    './StartedCounts': {
      useLedThreads: () => boards.chatBoard(store.chats, plan.id),
    },
    '../runtime/keptState': {
      useKeptState: (_key, initial) => [kept.view ?? initial, (view) => (kept.view = view)],
    },
    './ListTools': { ListTools: 'ListTools' },
    './ChatRow': { ChatRow: 'ChatRow' },
    './NeedsYouParts': { Nothing: 'Nothing' },
  })
  const tree = () =>
    nodes(
      hooks.render(() => {
        const inside = nodes(ThreadsSheet(sheet))
        picker = inside.find((node) => node.type === 'ThreadPicker').props.value
        const list = inside.find((node) => typeof node.type === 'function')
        return list.type(list.props)
      }),
    )
  const draw = () => {
    const list = tree().find((node) => node.props?.data)
    return { list, rows: [...list.props.data].map((item) => list.props.renderItem({ item }).props) }
  }
  const { list, rows } = draw()
  assert.equal(list.type, 'LegendList')
  assert.deepEqual(
    rows.map((row) => row.title ?? [row.chat.taskId, !!row.oneHost]).map((row) => JSON.stringify(row)),
    ['"Working"', '["here",false]', '["away",false]', '"Done"'],
  )
  assert.equal(rows[3].open, false)
  rows[3].onToggle()
  assert.deepEqual(drafts, { 'pref-device:fold:chat-done:a:plan': '1' })
  // Opened with fewer than a step held, it reads on by itself from where this phone's list ends, and says how many wait.
  const open = draw().rows
  assert.equal(open[3].count, 1)
  assert.equal(open[4].chat.taskId, 'old')
  for (let turn = 0; turn < 5; turn++) {
    await new Promise((done) => setTimeout(done))
    draw()
  }
  assert.deepEqual(older[0], ['a', 'old', 0, 'chat', 'plan'])
  assert.deepEqual(
    older.filter(([, , limit]) => limit),
    [['a', 'old', 25, 'chat', 'plan']],
  )
  const all = draw().rows
  assert.equal(all[3].count, 3)
  assert.deepEqual(
    all.slice(4).map((row) => row.chat?.taskId ?? row),
    ['old', 'older3', 'older2'],
  )
  // Every other group starts open, and folds the same way to its heading and count.
  assert.equal(all[0].open, true)
  all[0].onToggle()
  assert.equal(drafts['pref-device:fold:chat-working:a:plan'], '0')
  const foldedRows = draw().rows
  assert.deepEqual([foldedRows[0].open, foldedRows[0].count, foldedRows[1].title], [false, 2, 'Done'])
  // A search shows it all the same, and leaves the choice.
  const look = (query) => (kept.view = { query, state: '', repository: '', host: '' })
  look('here')
  assert.deepEqual([draw().rows[0].onToggle, draw().rows[1].chat.taskId], [undefined, 'here'])
  look('')
  assert.equal(draw().rows[0].open, false)
  draw().rows[0].onToggle()
  assert.equal(draw().rows[0].open, true)
  // The header pauses the chat with its threads, only where its host can.
  const top = () => nodes(draw().list.props.ListHeaderComponent)
  const header = () => top().find((node) => node.type === 'Button')
  assert.equal(header(), undefined)
  const asked = []
  store.invoke = async (...call) => void asked.push(call)
  for (const paused of [false, true]) {
    store.chats = store.chats.map((chat) => (chat.id === plan.id ? { ...chat, paused } : chat))
    assert.equal(header().props.title, paused ? 'Resume project' : 'Pause project')
    header().props.onPress()
    await new Promise((done) => setTimeout(done))
  }
  assert.deepEqual(asked, [
    ['a', 'chats.pauseFrom', 'plan', 'threads'],
    ['a', 'chats.resume', 'plan'],
  ])
  // Pausing offers to take it back at once.
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0][0], 'projectPaused')
  asked.length = 0
  toasts[0][1].run()
  assert.deepEqual(asked, [['a', 'chats.resume', 'plan']])
  const line = () => top().find((node) => node.type === 'T').props.children
  assert.equal(line(), 'Paused · plan')
  store.chats = store.chats.map((chat) => (chat.id === plan.id ? { ...chat, paused: false } : chat))
  assert.equal(line(), 'plan')
  assert.equal(header().props.disabled, false)
  // Its host out of reach: nothing could happen, so it cannot be pressed.
  store.computers[0].status = 'offline'
  assert.equal(header().props.disabled, true)
  store.computers[0].status = 'online'
  // Nothing to pause: no button, unless the project is paused and can go on.
  const chats = store.chats
  for (const others of [[], [thread('old', 'a', { reportsTo: 'plan', doneAt: 5 })]]) {
    store.chats = [{ ...plan, paused: false }, ...others]
    assert.equal(header(), undefined)
    store.chats = [{ ...plan, paused: true }, ...others]
    assert.equal(header().props.title, 'Resume project')
  }
  store.chats = chats
  // Long enough to look through: tools above the list, whose search opens the done threads that fit.
  store.chats = [plan, ...['a1', 'a2', 'a3', 'a4', 'a5', 'gone'].map((id) => thread(id, 'a', { reportsTo: 'plan' }))]
  store.chats.at(-1).doneAt = 4
  drafts['pref-device:fold:chat-done:a:plan'] = '0'
  const tools = () => top().find((node) => node.type === 'ListTools')
  const titles = () =>
    draw()
      .rows.map((row) => row.title ?? row.chat?.taskId)
      .filter(Boolean)
  assert.equal(tools().type, 'ListTools')
  assert.deepEqual(JSON.parse(JSON.stringify(tools().props.filters.map(({ key }) => key))), ['state'])
  assert.ok(!titles().includes('gone'))
  tools().props.onChange('query', 'gone')
  assert.deepEqual(titles(), ['Done', 'gone'])
  tools().props.onChange('query', 'nothing like it')
  assert.equal(draw().list.props.ListEmptyComponent.props.title, 'No threads match these filters')
  tools().props.onClear()
  assert.equal(titles().length, 7)
  // A chat with no threads says so in one line.
  store.chats = [plan]
  const empty = draw()
  assert.equal(empty.rows.length, 0)
  assert.equal(empty.list.props.ListEmptyComponent.props.title, 'No threads yet')
  // From the project a thread opens over it, once the sheet is gone.
  picker.open('a:here')
  assert.deepEqual(JSON.parse(JSON.stringify(went)), ['close', { pathname: '/chat/[id]', params: { id: 'a:here' } }])
  hooks.dispose()
})

test('inside a thread the list marks it, opens at it, and puts the picked one in its place', () => {
  const hooks = hookHarness()
  const thread = (id, extra) => ({ id: `a:${id}`, taskId: id, computerId: 'a', title: id, status: 'idle', ...extra })
  const plan = thread('plan', { channel: { id: 'ramu-chat', name: 'Ramu', inApp: true } })
  const threads = ['one', 'two', 'three'].map((id) => thread(id))
  const store = { chats: [plan, ...threads], drafts: {}, outbox: [], projects: [], computers: [] }
  const went = []
  const { ThreadsSheet } = load('components/ThreadsSheet.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useRouter: () => ({ push: () => went.push('push') }) },
    'react-native-gesture-handler': { GestureHandlerRootView: 'GestureHandlerRootView' },
    '@legendapp/list/react-native': { LegendList: 'LegendList' },
    '@ramu/shared/chat/threadBoard': sharedModule('chat/threadBoard'),
    '../runtime/store': { useStoreFields: (select) => select(store), useLatestStore: () => () => store },
    '../runtime/presentation': { afterDismissals: (run) => run() },
    '../runtime/pauseProject': {},
    '../runtime/keptState': { useKeptState: (_key, initial) => [initial, () => {}] },
    '../runtime/useDoneList': {
      useDoneList: () => ({ part: { rows: [], total: 0, line: null }, missing: [], more() {} }),
    },
    '../runtime/useWorkContents': { useWorkHosts: () => [] },
    './StartedCounts': { useLedThreads: () => ({ threads, sections: [{ group: 'working', threads }] }) },
    './Keyboard': { useKeyboardHeight: () => ({ height: 0 }) },
    './paneContext': { ThreadPicker: 'ThreadPicker' },
    './WorkThreads': { PART_KEY: 'fold:' },
    './ThreadGroupHead': { ThreadGroupHead: 'ThreadGroupHead' },
    './ThreadFoldLine': { MoreDoneLine: 'MoreDoneLine', MissingDone: 'MissingDone' },
    './ListTools': { ListTools: 'ListTools' },
    './ChatRow': { ChatRow: 'ChatRow' },
    './NeedsYouParts': { Nothing: 'Nothing' },
    './ui': { Button: 'Button', Sheet: 'Sheet', T: 'T' },
  })
  let picker
  const [list] = nodes(
    hooks.render(() => {
      const inside = nodes(
        ThreadsSheet({
          id: 'a:plan',
          current: 'a:two',
          open: true,
          onClose: () => went.push('close'),
          onSwitch: (id) => went.push(id),
        }),
      )
      picker = inside.find((node) => node.type === 'ThreadPicker').props.value
      const list = inside.find((node) => typeof node.type === 'function')
      return list.type(list.props)
    }),
  ).filter((node) => node.props?.data)
  assert.deepEqual(
    Array.from(list.props.data, (row) => row.chat?.taskId ?? row.kind),
    ['plan', 'head', 'one', 'two', 'three'],
  )
  assert.equal(picker.openId, 'a:two')
  assert.deepEqual({ ...list.props.initialScrollIndex }, { index: 3, viewPosition: 0.5 })
  picker.open('a:three')
  picker.open('a:two')
  // Never a push, and its own row only closes the list.
  assert.deepEqual(went, ['close', 'a:three', 'close'])
  hooks.dispose()
})

test('the status filters offer only statuses with threads listed, so a failed thread marked done offers no Failed', () => {
  const hooks = hookHarness()
  const thread = (id, status, doneAt = null) => ({
    id,
    taskId: id,
    computerId: 'a',
    projectId: 'p',
    title: id,
    status,
    doneAt,
    pinnedAt: null,
    lastActiveAt: 1,
    items: [],
  })
  let chats = [thread('old', 'failed', 5), thread('busy', 'running'), thread('idle', 'idle')]
  const { WorkThreads } = load('components/WorkThreads.tsx', 'ios', {
    '@ramu/shared/chat/threadRowFact': { showsHost: (count) => count > 1 },
    '../runtime/identities': {
      IDENTITY_VIEW_KEY: 'pref-device:identityView',
      useHostsIdentities: () => new Map(),
      projectIdentity: () => null,
    },
    '../runtime/busyMode': phoneBehavior,
    '../runtime/useDelayedStatus': { useDelayedStatus: (_key, value) => value },
    react: { ...require('react'), ...hooks.react },
    '../runtime/store': {
      useStore: () => ({
        chats,
        doneBases: {},
        projects: [],
        selected: 'a',
        computers: [{ id: 'a', name: 'Host', status: 'online' }],
        outbox: [],
        appPreferences: {},
        notices: {},
        language: 'en',
        threadReads: { a: 'read' },
        invoke: async () => [],
      }),
    },
    '../i18n': {
      useT: () => ({ homeAll: 'All', homeRunning: 'Running', homeWaiting: 'Waiting', homeFailed: 'Failed' }),
    },
    './Overlays': { useTabActions: () => null },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
  })
  // The status chip opens a sheet that offers one option per status worth filtering by.
  const counts = () => {
    const tree = hooks.render(() => WorkThreads({}))
    const chip = nodes(nodes(tree).find((node) => node.props?.ListHeaderComponent).props.ListHeaderComponent).find(
      (node) => node.type === 'Chip' && node.props.chevron,
    )
    assert.ok(chip, 'the status chip drawn with a chevron')
    const statuses = ['All', 'Running', 'Waiting', 'Failed']
    const options = nodes(tree).filter((node) => node.type === 'SheetOption' && statuses.includes(node.props.title))
    return Object.fromEntries(options.map((node) => [node.props.title, node.props.count ?? null]))
  }
  // Without counts: the sections under the filters already show what each holds.
  assert.deepEqual(counts(), { All: null, Running: null })
  chats = [...chats, thread('new', 'failed')]
  assert.ok('Failed' in counts())
  hooks.dispose()
})

test('Work → Threads lists open threads by what they need whatever their project, and narrows by identity across hosts', () => {
  const hooks = hookHarness()
  const thread = (id, computerId, projectId, extra = {}) => ({
    id: `${computerId}:${id}`,
    taskId: id,
    computerId,
    projectId,
    title: id,
    status: 'idle',
    doneAt: null,
    pinnedAt: null,
    lastActiveAt: 1,
    items: [],
    ...extra,
  })
  let chats = [
    thread('asked', 'a', 'a:work', { channel: { id: 'c1', name: 'Telegram @ramu_bot' } }),
    thread('mine', 'a', 'a:work', { status: 'needs-input' }),
    thread('there', 'b', 'b:work'),
    thread('home', 'b', 'b:home'),
    thread('busy', 'b', 'b:home', { status: 'running', startedFrom: { groupId: 'g', taskId: 'home', title: null } }),
  ]
  const snapshot = (identities, projects) => ({
    settings: {
      identities: identities.map(([id, name]) => ({ id, name, gitAuthor: { name, email: `${name}@ada.dev` } })),
    },
    projects: projects.map(([projectId, identityId]) => ({ projectId, identityId })),
  })
  // Set up by hand on each host, so Work has another id on each, yet it is offered once.
  const identities = new Map([
    ['a', snapshot([['w', 'Work']], [['work', 'w']])],
    [
      'b',
      snapshot(
        [
          ['w2', 'Work'],
          ['h', 'Home'],
        ],
        [
          ['home', 'h'],
          ['work', 'w2'],
        ],
      ),
    ],
  ])
  let drafts = {}
  const { WorkThreads } = load('components/WorkThreads.tsx', 'ios', {
    '@ramu/shared/chat/threadRowFact': { showsHost: (count) => count > 1 },
    '../runtime/identities': {
      IDENTITY_VIEW_KEY: 'pref-device:identityView',
      useHostsIdentities: () => identities,
      projectIdentity: () => null,
    },
    '../runtime/busyMode': phoneBehavior,
    '../runtime/useDelayedStatus': { useDelayedStatus: (_key, value) => value },
    react: { ...require('react'), ...hooks.react },
    '../runtime/store': {
      useStore: () => ({
        chats,
        doneBases: {},
        projects: [
          { id: 'a:work', computerId: 'a', name: 'work', kind: 'repo', repos: [] },
          { id: 'b:home', computerId: 'b', name: 'home', kind: 'repo', repos: [] },
        ],
        selected: 'a',
        computers: [
          { id: 'a', name: 'A', status: 'online' },
          { id: 'b', name: 'B', status: 'online' },
        ],
        outbox: [],
        appPreferences: {},
        notices: {},
        drafts,
        setDraft: (key, value) => (drafts = { [key]: value }),
        language: 'en',
        threadReads: { a: 'read', b: 'read' },
        invoke: async () => [],
      }),
    },
    '../i18n': {
      useT: () => ({ homeAll: 'All', homeRunning: 'Running', homeWaiting: 'Waiting', projects: 'Projects' }),
    },
    './Overlays': { useTabActions: () => null },
  })
  const render = () => nodes(hooks.render(() => WorkThreads({})))
  // The list's rows come from the component's own realm, so they are copied before comparing.
  const rows = (tree) => [
    ...tree
      .find((node) => node.props?.data && node.props?.ListHeaderComponent)
      .props.data.map((row) => (row.kind === 'chat' ? row.chat.taskId : `${row.kind}:${row.text}`)),
  ]
  const tree = render()
  // Open threads are one flat list across projects and hosts, newest first, with no uneven nesting or section for each
  // state; projects are picked in New thread, as on the desktop.
  assert.deepEqual(rows(tree), ['label:Threads', 'asked', 'mine', 'there', 'home', 'busy'])
  const threadRows = tree
    .find((node) => node.props?.data && node.props?.ListHeaderComponent)
    .props.data.filter((row) => row.kind === 'chat')
  assert.ok(threadRows.every((row) => !row.inChats))
  const header = tree.find((node) => node.props?.ListHeaderComponent).props.ListHeaderComponent
  assert.deepEqual(
    nodes(header)
      .filter((node) => node.type === 'Chip')
      .map((node) => node.props.label)
      .filter((label) => label.startsWith('Only')),
    ['Only Home', 'Only Work'],
  )
  // Narrowed, it lists that identity's threads on both hosts; a choice remembered by id before still holds.
  nodes(header)
    .find((node) => node.props?.label === 'Only Work')
    .props.onPress()
  for (const remembered of [drafts['pref-device:identityView'], 'only:w', 'only:w2']) {
    drafts = { 'pref-device:identityView': remembered }
    assert.deepEqual(rows(render()), ['label:Threads', 'asked', 'mine', 'there'])
  }
  // A long list ends its open rows in one line that holds the rest and the done ones.
  drafts = {}
  const extra = (count, name, own) =>
    Array.from({ length: count }, (_, index) => ({
      ...chats[0],
      id: `a:${name}${index}`,
      taskId: `${name}${index}`,
      ...own,
    }))
  const idle = { status: 'idle', executionState: 'idle', step: undefined, waitingOn: undefined }
  chats = [
    ...extra(20, 'open', { ...idle, doneAt: null, lastActiveAt: 1 }),
    ...extra(3, 'done', { ...idle, doneAt: 1, lastActiveAt: 1 }),
  ]
  const folds = nodes(hooks.render(() => WorkThreads({})))
    .find((node) => node.props?.data && node.props?.ListHeaderComponent)
    .props.data.filter((row) => row.kind !== 'chat' && row.kind !== 'label')
  assert.equal(
    JSON.stringify(folds.map((row) => row.fold)),
    JSON.stringify([{ more: { count: 10, working: 0, open: false }, done: { count: 3, open: false } }]),
  )
  hooks.dispose()
})

test('main destination toolbar actions share native glass and retain their identity when primary actions change', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const overlays = load('components/Overlays.tsx', 'ios', {
    './Screen': { HeaderButton: screen.HeaderButton },
    '../i18n': { useT: () => ({ searchTab: 'Search', settings: 'Settings' }) },
  })
  const buttons = (primary) =>
    nodes(
      screen.Header({
        title: 'Threads',
        back: false,
        large: true,
        right: overlays.useTabActions(primary),
      }),
    ).filter((node) => node.type === 'ToolbarButton')
  const search = buttons(undefined)
  const create = buttons({ icon: 'Plus', label: 'New routine', systemIcon: 'plus', onPress() {} })
  assert.deepEqual(
    search.map((node) => node.props.identifier),
    ['tab-primary'],
  )
  assert.deepEqual(
    create.map((node) => node.props.identifier),
    ['tab-primary'],
  )
  assert.equal(search[0].props.icon, 'magnifyingglass')
  assert.equal(create[0].props.icon, 'plus')
  for (const button of [...search, ...create]) {
    assert.equal(button.props.separateBackground, false)
    assert.equal(button.props.hidesSharedBackground, false)
  }
})

test('composer back and close actions are native toolbar buttons rather than embedded custom views', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const { jsx } = require('react/jsx-runtime')
  const tree = screen.Header({
    title: 'New thread',
    align: 'center',
    back: false,
    left: jsx(screen.HeaderButton, {
      icon: 'Back',
      systemIcon: 'chevron.left',
      label: 'Back to repositories',
      actionId: 'new-thread-back',
    }),
    right: jsx(screen.HeaderButton, {
      icon: 'Close',
      systemIcon: 'xmark',
      label: 'Close',
      actionId: 'new-thread-close',
    }),
  })
  assert.deepEqual(
    nodes(tree)
      .filter((node) => node.type === 'ToolbarButton')
      .map((node) => node.props.identifier),
    ['new-thread-back', 'new-thread-close'],
  )
  assert.ok(!nodes(tree).some((node) => node.type === 'ToolbarView'))
})

for (const os of ['ios', 'android']) {
  test(`${os} an empty terminal can retry opening a session without duplicate taps creating shells`, async () => {
    const hooks = hookHarness()
    let opening = 0
    const pending = deferred()
    const store = {
      mayUse: () => true,
      computers: [{ id: 'a', status: 'online', name: 'Host' }],
      chats: [],
      projects: [],
      subscribe: () => () => {},
      watch: () => () => {},
      invoke: async (_host, method) => {
        if (method === 'term.list') return []
        if (method === 'term.open') {
          if (++opening === 1) throw new Error('Temporary host error')
          return pending.promise
        }
        if (method === 'term.snapshot') return { output: '', cursor: 0, exited: false }
        throw new Error(method)
      },
    }
    const { TerminalScreen } = load('components/TerminalScreen.tsx', os, {
      '../runtime/terminalGesture': { terminalFontSize: () => 13 },
      react: hooks.react,
      'react-native': {
        Keyboard: { addListener: () => ({ remove() {} }) },
        Dimensions: { get: () => ({ width: 390, height: 844 }) },
        LayoutAnimation: { configureNext() {}, Types: {} },
      },
      '../runtime/store': { useStore: () => store },
      '../runtime/terminalKeys': terminalKeys,
      './TerminalView': { default: 'TerminalView' },
    })
    const render = () => hooks.render(() => TerminalScreen({ computerId: 'a', ctx: 'task', onBack() {} }))
    render()
    await settle()
    const empty = render()
    assert.equal(find(empty, 'TerminalTabs').props.tabs.length, 0)
    const action = nodes(empty).find((node) => node.type === 'Button' && node.props.title === 'New terminal')
    assert.equal(action.props.disabled, false)
    action.props.onPress()
    action.props.onPress()
    assert.equal(opening, 2, 'one automatic attempt and one explicit retry')
    pending.resolve({ id: 'shell', taskId: 'task', cwd: '/work', exited: false })
    await settle()
    assert.equal(find(render(), 'TerminalView').props.session, 'shell')
    hooks.dispose()
  })
}

test('the terminal keys take the keyboard’s place at its height, so switching never moves the terminal', async () => {
  const hooks = hookHarness()
  const listeners = {}
  const store = {
    mayUse: () => true,
    computers: [{ id: 'a', status: 'online', name: 'Host' }],
    chats: [],
    projects: [],
    drafts: {},
    setDraft() {},
    subscribe: () => () => {},
    watch: () => () => {},
    invoke: async (_host, method) => {
      if (method === 'term.list') return [{ id: 'shell', taskId: 'task', cwd: '/work', exited: false }]
      if (method === 'term.snapshot') return { output: '', cursor: 0, exited: false }
      if (method === 'term.resize') return undefined
      throw new Error(method)
    },
  }
  const { TerminalScreen } = load('components/TerminalScreen.tsx', 'ios', {
    '../runtime/terminalGesture': { terminalFontSize: () => 13 },
    react: hooks.react,
    'react-native': {
      Keyboard: {
        dismiss() {},
        addListener: (name, listener) => {
          listeners[name] = listener
          return { remove() {} }
        },
      },
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
      LayoutAnimation: { configureNext() {}, Types: {} },
    },
    '../runtime/store': { useStore: () => store },
    '../runtime/terminalKeys': terminalKeys,
    './TerminalView': { default: 'TerminalView' },
    './TerminalKeyPanel': { TerminalKeyPanel: 'TerminalKeyPanel' },
  })
  const render = () => hooks.render(() => TerminalScreen({ computerId: 'a', ctx: 'task', onBack() {} }))
  render()
  await settle()
  const room = (tree) => {
    const panelOrSpace = nodes(tree).filter(
      (node) => node.type === 'View' && typeof node.props.style?.height === 'number',
    )
    return panelOrSpace.at(-1)?.props.style.height
  }
  listeners.keyboardWillShow({ endCoordinates: { screenY: 844 - 336 }, duration: 250 })
  let tree = render()
  assert.equal(room(tree), 336)
  find(tree, 'TerminalDock').props.onMoreKeys()
  listeners.keyboardWillHide({ duration: 250 })
  tree = render()
  assert.equal(find(tree, 'TerminalKeyPanel').props.height, 336)
  assert.equal(room(tree), 336, 'the panel keeps the room the keyboard left')
  find(tree, 'TerminalDock').props.onMoreKeys()
  listeners.keyboardWillShow({ endCoordinates: { screenY: 844 - 336 }, duration: 250 })
  tree = render()
  assert.equal(find(tree, 'TerminalKeyPanel'), undefined)
  assert.equal(room(tree), 336, 'the keyboard rises over the panel into the same room')
  hooks.dispose()
})

for (const [code, closes] of [
  [0, true],
  [1, false],
]) {
  test(`a phone terminal whose shell exits with ${code} ${closes ? 'closes its tab, as on the desktop' : 'right away stays open so its error can be read'}`, async () => {
    const hooks = hookHarness()
    const calls = []
    let emit
    const store = {
      language: 'en',
      computers: [{ id: 'a', status: 'online', name: 'Host' }],
      chats: [],
      projects: [],
      drafts: {},
      setDraft() {},
      subscribe: (_host, listener) => {
        emit = listener
        return () => {}
      },
      mayUse: () => true,
      watch: () => () => {},
      invoke: async (_host, method, ...args) => {
        calls.push([method, ...args])
        if (method === 'term.list') return [{ id: 'shell', taskId: 'task', cwd: '/work', exited: false }]
        if (method === 'term.snapshot') return { output: '', cursor: 0, exited: false }
        if (method === 'term.resize' || method === 'term.close') return undefined
        if (method === 'term.open') return { id: 'next', taskId: 'task', cwd: '/work', exited: false }
        throw new Error(method)
      },
    }
    const { TerminalScreen } = load('components/TerminalScreen.tsx', 'ios', {
      '../runtime/terminalGesture': { terminalFontSize: () => 13 },
      react: hooks.react,
      'react-native': {
        Keyboard: { dismiss() {}, addListener: () => ({ remove() {} }) },
        Dimensions: { get: () => ({ width: 390, height: 844 }) },
        LayoutAnimation: { configureNext() {}, Types: {} },
      },
      '../runtime/store': { useStore: () => store },
      '../runtime/terminalKeys': terminalKeys,
      './TerminalView': { default: 'TerminalView' },
      './TerminalKeyPanel': { TerminalKeyPanel: 'TerminalKeyPanel' },
    })
    const render = () => hooks.render(() => TerminalScreen({ computerId: 'a', ctx: 'task', onBack() {} }))
    render()
    await settle()
    render()
    emit('term:exit', { id: 'shell', code })
    await settle()
    const tree = render()
    assert.equal(
      calls.some(([method, id]) => method === 'term.close' && id === 'shell'),
      closes,
    )
    assert.equal(find(tree, 'TerminalDock')?.props.exited ?? false, !closes && true)
    hooks.dispose()
  })
}

test('page searches use the native bottom search slot and preserve query, clear and submit actions', () => {
  const hooks = hookHarness()
  const changes = []
  let submitted = 0
  const { BottomSearch } = load('components/BottomSearch.tsx', 'ios', { react: hooks.react })
  const tree = hooks.render(() =>
    BottomSearch({
      value: 'file',
      placeholder: 'Search files',
      onChangeText: (value) => changes.push(value),
      onSubmit: () => submitted++,
    }),
  )
  assert.equal(find(tree, 'NativeSearchSlot') !== undefined, true)
  const field = find(tree, 'NativeSearch')
  field.props.onChangeText({ nativeEvent: { text: 'src' } })
  field.props.onSearchButtonPress()
  field.props.onCancelButtonPress()
  assert.deepEqual(changes, ['src', ''])
  assert.equal(submitted, 1)
  hooks.dispose()
})

for (const os of ['ios', 'android'])
  test(`${os} beside a list, search is a field of the page and never brings the system bar over its header`, () => {
    const hooks = hookHarness()
    const { BottomSearch } = load('components/BottomSearch.tsx', os, {
      react: hooks.react,
      './paneContext': { useInDetailPane: () => true },
    })
    const changes = []
    const tree = hooks.render(() =>
      BottomSearch({
        placement: 'header',
        value: '',
        placeholder: 'Search comments',
        onChangeText: (value) => changes.push(value),
      }),
    )
    assert.equal(find(tree, 'NativeSearch'), undefined)
    assert.equal(find(tree, 'NativeSearchSlot'), undefined)
    const field = nodes(tree).find((node) => node.props.placeholder === 'Search comments')
    field.props.onChangeText('api')
    assert.deepEqual(changes, ['api'])
    hooks.dispose()
  })

test('native dialog search sits under the title, above the results, and does not configure the page behind it', () => {
  const native = {
    Host: 'SwiftHost',
    BottomSheet: 'SwiftSheet',
    NavigationStack: 'SwiftStack',
    RNHostView: 'RNHost',
    ScrollView: 'SwiftScroll',
    Button: 'SwiftButton',
    ToolbarItem: 'SwiftToolbarItem',
    Toolbar: Object.assign(() => null, { Content: 'SwiftToolbarContent' }),
  }
  const search = { value: '', placeholder: 'Search models', onChangeText() {} }
  const { NativeSheet } = load('components/NativeSheet.ios.tsx', 'ios', {
    '@expo/ui/swift-ui': native,
    '@expo/ui/swift-ui/modifiers': new Proxy(
      {},
      {
        get:
          (_, name) =>
          (...args) => ({ name, args }),
      },
    ),
    './BottomSearch': { BottomSearch: 'BottomSearch' },
    './hostedWidth': { useHostedWidth: () => ({ width: 390, onLayout() {} }) },
  })
  const root = NativeSheet({ open: true, title: 'Models', onClose() {}, search, children: 'Results' })
  const field = find(root, 'BottomSearch')
  assert.equal(field.props.inputOnly, true)
  assert.equal(field.props.placeholder, 'Search models')
  // A bottom-bar field folded into a lone magnifier button floating over the list.
  assert.ok(!nodes(root).some((node) => node.type === 'SwiftToolbarItem' && node.props.placement === 'bottomBar'))
  const content = find(root, 'RNHost').props.children.props.children.filter(Boolean)
  assert.equal(content.at(-1), 'Results')
  assert.equal(find(root, 'NativeSearch'), undefined)
})

for (const os of ['ios', 'android']) {
  test(`${os} interactive content starts themed without a thumbnail and keeps an expanded preview alive`, () => {
    const card = interactiveCardHarness(os)
    card.document.preview = 'data:image/png;base64,cached'
    card.visible(false)
    assert.equal(find(card.render(), 'Image'), undefined)
    card.visible(true)
    let tree = card.render()
    let frame = find(tree, 'InteractiveFrame')
    assert.equal(JSON.parse(frame.props.html).theme['--background'], 'window')
    assert.equal(find(tree, 'Image'), undefined)
    card.app('inactive')
    assert.ok(find(card.render(), 'InteractiveFrame'), 'native transitions do not stop the document')
    nodes(card.render())
      .find((node) => node.type === 'IconButton' && node.props.label === 'Expand')
      .props.onPress()
    frame = find(card.render(), 'InteractiveFrame')
    frame.props.onMessage({
      ramuInteractive: 1,
      instance: frame.props.instance,
      type: 'state',
      requestId: frame.props.snapshot,
      value: { controls: [], custom: null },
    })
    tree = card.render()
    const expandedInstance = find(tree, 'InteractiveFrame').props.instance
    card.visible(false)
    tree = card.render()
    assert.equal(
      find(tree, 'InteractiveFrame').props.instance,
      expandedInstance,
      'covering the transcript cannot unload the expanded viewer',
    )
    card.app('background')
    assert.equal(find(card.render(), 'InteractiveFrame'), undefined)
    card.app('active')
    assert.ok(find(card.render(), 'InteractiveFrame'))
    card.dispose()
  })

  test(`${os} saved thumbnails are fallback content, not a first-load dependency`, () => {
    const card = interactiveCardHarness(os)
    card.document.preview = 'data:image/png;base64,cached'
    assert.equal(find(card.render(), 'Image'), undefined)
    card.evict()
    assert.equal(find(card.render(), 'Image').props.source.uri, card.document.preview)
    card.dispose()
  })
}

test('the loading mark pulses as one shape, and holds still at full strength when nothing may move', () => {
  const draw = (moving) => {
    const { LoadingMark } = load('components/AnimatedMark.tsx', 'ios', {
      'react-native-svg': { default: 'Svg', Circle: 'Circle', Path: 'Path' },
      'react-native-reanimated': {
        default: { View: 'AnimatedView', createAnimatedComponent: (component) => component },
        Easing: { bezierFn: () => (t) => t },
        useAnimatedStyle: (style) => style(),
      },
      'react-native-worklets': { scheduleOnRN() {} },
      '@ramu/shared/brandMark': realSharedModule('brandMark'),
      './Motion': { usePulse: () => ({ clock: { value: 0.5 }, moving }), useReducedMotion: () => !moving },
    })
    return LoadingMark({ size: 40, color: '#fff', label: 'Loading conversation' })
  }
  const mark = draw(true)
  assert.equal(mark.props.accessibilityLabel, 'Loading conversation')
  const moving = nodes(mark).filter((node) => node.type === 'AnimatedView')
  assert.equal(moving.length, 1, 'stem and dot move together')
  assert.equal(moving[0].props.style.opacity.toFixed(2), '0.45')
  assert.equal(find(draw(false), 'AnimatedView').props.style.opacity, 1)
})

test('native interactive views reveal only their painted document and keep theme changes from reloading it', () => {
  const hooks = hookHarness()
  const { default: Frame } = load('components/InteractiveFrame.native.tsx', 'ios', {
    react: hooks.react,
    'react-native-webview': { WebView: 'NativeWebView' },
  })
  let props = {
    html: '<main>Content</main>',
    instance: 'one',
    height: 400,
    theme: { '--background': '#131315' },
    onMessage() {},
    onStop() {},
  }
  const render = () => hooks.render(() => Frame(props))
  let tree = render()
  let webview = find(tree, 'NativeWebView')
  const source = webview.props.source
  assert.equal(tree.props.style.backgroundColor, '#131315')
  assert.equal(webview.props.style.opacity, 0)
  const frames = [],
    messages = []
  runInNewContext(webview.props.injectedJavaScript, {
    requestAnimationFrame: (callback) => frames.push(callback),
    window: { ReactNativeWebView: { postMessage: (data) => messages.push(data) } },
  })
  assert.equal(messages.length, 0)
  frames.shift()()
  assert.equal(messages.length, 0)
  frames.shift()()
  assert.equal(JSON.parse(messages[0]).type, 'painted')
  webview.props.onMessage({
    nativeEvent: { data: JSON.stringify({ ramuInteractive: 1, instance: 'old', type: 'painted' }) },
  })
  assert.equal(find(render(), 'NativeWebView').props.style.opacity, 0)
  webview.props.onMessage({ nativeEvent: { data: messages[0] } })
  assert.equal(find(render(), 'NativeWebView').props.style.opacity, 1)
  props = { ...props, theme: { '--background': '#f2f2f7' } }
  webview = find(render(), 'NativeWebView')
  assert.equal(webview.props.source, source)
  assert.equal(webview.props.style.backgroundColor, '#f2f2f7')
  assert.equal(webview.props.style.opacity, 1)
  props = { ...props, instance: 'two', html: '<main>Replacement</main>' }
  webview = find(render(), 'NativeWebView')
  assert.equal(webview.props.style.opacity, 0)
  webview.props.onMessage({ nativeEvent: { data: messages[0] } })
  assert.equal(find(render(), 'NativeWebView').props.style.opacity, 0)
  assert.equal(webview.props.allowsInlineMediaPlayback, true, 'a video plays in its place in the page')
  assert.equal(webview.props.mediaPlaybackRequiresUserAction, true, 'and never by itself')
  hooks.dispose()
})

test('interactive navigation cannot escape through the WebView library’s system-browser fallback', async () => {
  const hooks = hookHarness()
  const { default: Frame } = load('components/InteractiveFrame.native.tsx', 'ios', {
    react: hooks.react,
    'react-native-webview': { WebView: 'NativeWebView' },
  })
  const props = find(
    hooks.render(() =>
      Frame({ html: 'Content', instance: 'one', height: 400, theme: {}, onMessage() {}, onStop() {} }),
    ),
    'NativeWebView',
  ).props
  const { default: escapeStringRegexp } = await import('escape-string-regexp')
  const opened = [],
    decisions = []
  const { createOnShouldStartLoadWithRequest } = load(
    '../../../node_modules/react-native-webview/src/WebViewShared.tsx',
    'ios',
    {
      'escape-string-regexp': { default: escapeStringRegexp },
      './WebView.styles': { default: {} },
      'react-native': {
        Linking: {
          canOpenURL: async (url) => {
            opened.push(url)
            return true
          },
          openURL: async (url) => opened.push(url),
        },
      },
    },
  )
  const navigate = createOnShouldStartLoadWithRequest(
    (allow, url) => decisions.push({ allow, url }),
    props.originWhitelist,
    props.onShouldStartLoadWithRequest,
  )
  for (const url of [
    'https://example.com/',
    'https://localhost/private',
    'http://localhost/',
    'file:///private/file',
    'mailto:test@example.com',
    'ramu://pair',
  ]) {
    navigate({ nativeEvent: { url, lockIdentifier: 1, isTopFrame: true } })
  }
  await settle()
  assert.equal(decisions.length, 6)
  assert.ok(decisions.every(({ allow }) => allow === false))
  assert.deepEqual(opened, [])
  navigate({ nativeEvent: { url: 'https://ramu-content.invalid/', lockIdentifier: 2, isTopFrame: true } })
  assert.equal(decisions.at(-1).allow, true)
  navigate({ nativeEvent: { url: 'https://ramu-content.invalid/', lockIdentifier: 3, isTopFrame: false } })
  assert.equal(decisions.at(-1).allow, false)
  assert.equal(typeof props.onOpenWindow, 'function')
  hooks.dispose()
})

for (const os of ['ios', 'android']) {
  test(`${os} interactive content and loading surfaces match the chat in both themes`, () => {
    const card = interactiveCardHarness(os)
    card.theme('dark', '#131315', '#1c1c1f')
    let frame = find(card.render(), 'InteractiveFrame')
    assert.equal(frame.props.theme['--background'], '#131315')
    assert.equal(JSON.parse(frame.props.html).theme['--background'], '#131315')
    const html = frame.props.html
    card.theme('light', '#f2f2f7', '#ffffff')
    frame = find(card.render(), 'InteractiveFrame')
    assert.equal(frame.props.theme['--background'], '#f2f2f7')
    assert.equal(frame.props.html, html, 'live palette updates do not reload the document or its controls')
    card.visible(false)
    assert.ok(
      nodes(card.render()).some(
        (node) =>
          node.type === 'View' && node.props.style?.height === 400 && node.props.style.backgroundColor === '#f2f2f7',
      ),
    )
    card.visible(true)
    frame = find(card.render(), 'InteractiveFrame')
    assert.equal(
      JSON.parse(frame.props.html).theme['--background'],
      '#f2f2f7',
      'a resumed document starts with the current chat palette',
    )
    card.dispose()
  })
}

test('a native tool label shimmers only while it runs past the delay, and a finished tool reads as done', async () => {
  const hooks = hookHarness()
  const timers = []
  const listeners = []
  const { ActivityText } = load(
    'components/Motion.tsx',
    'ios',
    {
      react: { ...hooks.react, createContext: require('react').createContext },
      '@ramu/shared/chat/presentation': chatPresentation,
      'react-native': {
        AccessibilityInfo: {
          isReduceMotionEnabled: async () => false,
          addEventListener: (_event, listener) => {
            listeners.push(listener)
            return { remove() {} }
          },
        },
        View: 'View',
      },
      'react-native-reanimated': {
        default: { View: 'ReanimatedView' },
        Easing: { linear: 'linear', inOut: (value) => value, sin: 'sin', bezier: () => 'bezier' },
        makeMutable: (value) => ({ value }),
        useSharedValue: (value) => hooks.react.useRef({ value }).current,
        useAnimatedStyle: (style) => style(),
        withTiming: (toValue) => toValue,
        withRepeat: (value) => value,
        withSequence: (...values) => values[0],
        cancelAnimation() {},
      },
      'react-native-worklets': { scheduleOnRN: (run, ...args) => run(...args) },
      './screenCovered': { useScreenCovered: () => false },
      './ui': { T: 'T' },
    },
    { setTimeout: (run) => timers.push(run), clearTimeout() {} },
  )
  const shimmering = (tree) => nodes(tree).some((node) => node.type?.name === 'Shimmer')
  let active = true
  const render = () => hooks.render(() => ActivityText({ active, children: 'Read files' }))
  // A command that finishes at once never flashes the shimmer.
  assert.equal(shimmering(render()), false)
  for (const run of timers.splice(0)) run()
  assert.equal(shimmering(render()), true)
  active = false
  const done = render()
  assert.equal(shimmering(done), false)
  assert.equal(find(done, 'T').props.children, 'Read files')
  assert.equal(find(done, 'T').props.tone, 'text2')
  await settle()
  for (const listener of listeners) listener(true)
  active = true
  render()
  for (const run of timers.splice(0)) run()
  assert.equal(shimmering(render()), false, 'Reduce Motion keeps the label still')
  hooks.dispose()
})

test('a screen with its own bottom actions keeps search in the navigation bar, never the bottom toolbar', () => {
  const hooks = hookHarness()
  const { BottomSearch } = load('components/BottomSearch.tsx', 'ios', { react: hooks.react })
  const props = { value: '', onChangeText() {}, placeholder: 'Filter 128 files' }
  const render = (extra) => hooks.render(() => BottomSearch({ ...props, ...extra }))
  const bottom = render({})
  assert.ok(nodes(bottom).some((node) => node.type === 'NativeSearchSlot'))
  assert.equal(find(bottom, 'NativeSearch').props.placement, undefined)
  // Source Control's commit box owns the bottom edge, so its filter must not take the toolbar slot.
  const header = render({ placement: 'header' })
  assert.ok(!nodes(header).some((node) => node.type === 'NativeSearchSlot'))
  assert.equal(find(header, 'NativeSearch').props.placement, 'integratedButton')
  assert.equal(find(header, 'NativeSearch').props.allowToolbarIntegration, false)
  hooks.dispose()
})

test('iOS header keeps both toolbar owners stable while actions load, clear and return', () => {
  const screen = load('components/Screen.tsx', 'ios')
  const { jsx, jsxs } = require('react/jsx-runtime')
  const right = jsxs(require('react').Fragment, {
    children: [
      jsx(screen.HeaderButton, {
        icon: 'Trash2',
        label: 'Clear side conversation',
        systemIcon: 'trash',
        actionId: 'clear-side-chat',
      }),
      jsx(screen.HeaderButton, { icon: 'RefreshCw', label: 'Refresh', systemIcon: 'arrow.clockwise' }),
    ],
  })
  for (const props of [
    { title: 'Side questions', subtitle: 'A long task name' },
    { title: 'Routine' },
    { title: 'Explorer' },
    { title: 'Threads', large: true, back: false },
  ]) {
    const renders = [undefined, right, null, right].map((actions) => screen.Header({ ...props, right: actions }))
    const toolbar = (tree) => nodes(tree).find((node) => node.type === Toolbar && node.props.placement === 'right')
    const owners = renders.map(toolbar)
    assert.ok(owners.every(Boolean), 'empty toolbars must clear native actions without unmounting their options owner')
    assert.ok(owners.every((owner) => owner.key === owners[0].key))
    assert.equal(nodes(owners[0]).filter((node) => node.type === 'ToolbarButton').length, 0)
    assert.equal(nodes(owners[2]).filter((node) => node.type === 'ToolbarButton').length, 0)
    for (const owner of [owners[1], owners[3]]) {
      assert.deepEqual(
        nodes(owner)
          .filter((node) => node.type === 'ToolbarButton')
          .map((node) => node.props.icon),
        ['trash', 'arrow.clockwise'],
      )
    }
  }
})

test('an empty conversation starts at the top, so its hint is never behind the message box', () => {
  const { PageKeyboardLegendList } = load('components/Screen.tsx', 'ios', {
    '@legendapp/list/keyboard': { KeyboardAwareLegendList: 'KeyboardAwareLegendList' },
  })
  const aligned = (props) => find(PageKeyboardLegendList(props), 'KeyboardAwareLegendList').props.alignItemsAtEnd
  assert.equal(aligned({ data: [], alignItemsAtEnd: true }), false)
  assert.equal(aligned({ data: [{ id: 'question' }], alignItemsAtEnd: true }), true)
  assert.equal(aligned({ data: [{ id: 'question' }] }), false)
})

test('the web transcript leaves room inside each item for a row’s fill, and moves nothing', () => {
  const { PageKeyboardLegendList } = load('components/Screen.tsx', 'web', {
    '@legendapp/list/react-native': { LegendList: 'LegendList' },
  })
  const list = find(
    PageKeyboardLegendList({
      data: [{ id: 'turn' }],
      contentContainerStyle: { padding: 16 },
      renderItem: () => 'row',
    }),
    'LegendList',
  )
  // The list's own cut is at its items' edges: what the column gave up on each side is inside every item instead.
  const { paddingLeft, paddingRight } = list.props.contentContainerStyle
  const inside = list.props.renderItem({ item: { id: 'turn' } }).props.style.paddingHorizontal
  assert.ok(inside > 0)
  assert.deepEqual([paddingLeft + inside, paddingRight + inside], [16, 16])
})

test('side questions use the thread dock and keep their end above it and the keyboard, as the transcript does', async () => {
  const hooks = hookHarness()
  const endInsets = []
  let keyboardHeight = 0
  const keyboard = {
    useKeyboardHeight: () => ({ height: keyboardHeight }),
    KeyboardLift: 'KeyboardLift',
    ComposerDock: 'ComposerDock',
    tabBarDock: () => ({ gap: 0, inset: 0 }),
  }
  const { default: AsideScreen } = load('app/chat/[id]/aside.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useLocalSearchParams: () => ({ id: 'chat', quote: 'quoted passage' }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    '../../../runtime/store': {
      useChat: () => ({ computerId: 'host', sessionId: 'session', title: 'Task' }),
      useStore: () => ({
        language: 'en',
        computers: [{ id: 'host', status: 'online', access: 'owner' }],
        subscribe: () => () => {},
        watch: () => () => {},
        invoke: async () => [],
      }),
    },
    '../../../components/Keyboard': keyboard,
    '../../../components/ui': { T: 'T', tap() {} },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/Screen': {
      Screen: 'Screen',
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      PageKeyboardLegendList: 'PageKeyboardLegendList',
    },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set: (next) => endInsets.push(next) }) },
  })
  const render = () => hooks.render(() => AsideScreen())
  let tree = render()
  // The list's end sits above the message box: the dock's height and a little room, measured as it grows.
  find(tree, 'ComposerDock').props.onLayout({ nativeEvent: { layout: { height: 100 } } })
  assert.deepEqual(endInsets, [108])
  const list = find(render(), 'PageKeyboardLegendList')
  assert.equal(list.props.contentInsetEndAdjustment.value, 104)
  // The keyboard lifts the list only when it is at its end, past the home indicator's room the keyboard covers.
  assert.equal(list.props.keyboardLiftBehavior, 'whenAtEnd')
  assert.equal(list.props.keyboardOffset, 26)
  // It opens at the latest answer, and a new one keeps the end in view only while the reader is there.
  assert.equal(list.props.initialScrollAtEnd, true)
  assert.equal(list.props.maintainScrollAtEndThreshold, 0.02)
  assert.equal(list.props.maintainScrollAtEnd, FOLLOW)
  keyboardHeight = 300
  tree = render()
  assert.equal(find(tree, 'KeyboardLift').props.keyboard.height, 300)
  await settle()
  hooks.dispose()
})

test('a side question shows as asked before its host answers, and a failed one comes back to be sent again', async () => {
  const hooks = hookHarness()
  const alerts = []
  const answer = deferred()
  const drafts = {}
  const { default: AsideScreen } = load('app/chat/[id]/aside.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useLocalSearchParams: () => ({ id: 'chat' }) },
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    '../../../runtime/store': {
      useChat: () => ({ id: 'chat', computerId: 'host', sessionId: 'session', title: 'Task' }),
      useStore: () => ({
        language: 'en',
        drafts,
        setDraft: (key, text) => void (drafts[key] = text),
        computers: [{ id: 'host', status: 'online', access: 'owner' }],
        invoke: async (_host, method) => (method === 'aside.ask' ? answer.promise : []),
      }),
    },
    '../../../components/Keyboard': {
      useKeyboardHeight: () => ({ height: 0 }),
      KeyboardLift: 'KeyboardLift',
      ComposerDock: 'ComposerDock',
      tabBarDock: () => ({ gap: 0, inset: 0 }),
    },
    '../../../components/ui': { T: 'T', tap() {} },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/Screen': {
      Screen: 'Screen',
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      PageKeyboardLegendList: 'PageKeyboardLegendList',
    },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
  })
  const render = () => hooks.render(() => AsideScreen())
  // Typed as /btw in the thread, so it is asked as the side chat opens.
  asideQuestion.handOverAside('chat', 'Why this way?')
  render()
  const shown = () => find(render(), 'PageKeyboardLegendList').props.data.map((message) => message.text)
  assert.deepEqual([...shown()], ['Why this way?'])
  answer.reject(new Error('The host went away.'))
  await settle()
  await settle()
  assert.deepEqual([...shown()], [])
  assert.equal(drafts[find(render(), 'Composer').props.draftKey], 'Why this way?')
  assert.match(alerts[0][1], /The host went away\./)
  hooks.dispose()
})

/** A helper's events as transcript rows: each its own row, and its end the turn's end, as the phone's transcript reads them. */
const helperRows = (events) =>
  events.map((event, index) =>
    event.kind === 'result'
      ? {
          kind: 'end',
          id: `end-${index}`,
          at: event.at,
          ended: true,
          interrupted: event.isError || event.text === 'interrupted',
        }
      : { id: `event-${index}`, ...event },
  )

test('a message to a helper shows at once, and goes back to its box when the host did not take it', async () => {
  const hooks = hookHarness()
  const alerts = []
  let answer = deferred()
  let events = []
  let chat = {
    id: 'chat',
    computerId: 'host',
    sessionId: 'session',
    title: 'Task',
    provider: 'claude-code',
    items: [
      { kind: 'agents', agents: [{ id: 'a', agentId: 'a', name: 'Helper', status: 'running', canMessage: true }] },
    ],
  }
  const { default: AgentScreen } = load('app/chat/[id]/agent.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useLocalSearchParams: () => ({ id: 'chat', agent: 'a' }) },
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
    '@ramu/shared/chat/agentTasks': agentTasksModule,
    '../../../runtime/transcript': { transcript: helperRows },
    '../../../runtime/turns': turnsModule,
    '../../../runtime/viewerAccess': { canWriteHost: () => true, VIEW_ONLY_WRITE_NOTICE: {} },
    '../../../runtime/store': {
      useChat: () => chat,
      useStore: () => ({
        language: 'en',
        drafts: {},
        computers: [{ id: 'host', status: 'online', access: 'owner' }],
        isOnline: () => true,
        eventsOf: () => events,
        invoke: () => answer.promise,
      }),
    },
    '../../../components/Keyboard': {
      useKeyboardHeight: () => ({ height: 0 }),
      KeyboardLift: 'KeyboardLift',
      ComposerDock: 'ComposerDock',
      tabBarDock: () => ({ gap: 0, inset: 0 }),
    },
    '../../../components/Glass': { BottomFade: 'BottomFade' },
    '../../../components/Transcript': { TranscriptItemView: 'TranscriptItemView' },
    '../../../components/ui': { T: 'T', tap() {} },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/Screen': {
      Screen: 'Screen',
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      PageKeyboardLegendList: 'PageKeyboardLegendList',
    },
  })
  const render = () => hooks.render(() => AgentScreen())
  const shown = () =>
    [...find(render(), 'PageKeyboardLegendList').props.data].filter((row) => row.kind === 'user').map((row) => row.text)
  const send = (text) => find(render(), 'Composer').props.onSend(text)

  let sending = send('Check the tests')
  assert.deepEqual(shown(), ['Check the tests'])
  answer.reject(new Error('The host went away.'))
  // Not taken, so the message box puts the words back.
  assert.equal(await sending, false)
  assert.deepEqual(shown(), [])
  assert.match(alerts[0][1], /The host went away\./)

  answer = deferred()
  sending = send('Check the tests')
  answer.resolve()
  assert.notEqual(await sending, false)
  assert.deepEqual(shown(), ['Check the tests'])
  // The host's own copy takes its place, and it stays gone when that copy is rewound.
  events = [{ kind: 'user', agentId: 'a', text: 'Check the tests' }]
  chat = { ...chat, items: [...chat.items] }
  assert.deepEqual(shown(), ['Check the tests'])
  render()
  events = []
  chat = { ...chat, items: [...chat.items] }
  assert.deepEqual(shown(), [])

  // Its steps group as the thread's do, and the newest group is live only while it works.
  events = ['one', 'two'].map((id) => ({ kind: 'tool', id, agentId: 'a', source: { name: 'Bash', kind: 'execute' } }))
  chat = { ...chat, items: [...chat.items] }
  const list = () => find(render(), 'PageKeyboardLegendList').props
  const { data, extraData, renderItem } = list()
  assert.deepEqual(
    [...data].map((row) => [row.kind, row.tools?.length]),
    [
      // What started it is not here, so its line has no time.
      ['summary', undefined],
      ['tools', 2],
    ],
  )
  assert.equal(data[0].running, undefined)
  assert.equal(extraData, data[1].id)
  assert.equal(renderItem({ item: data[1] }).props.meta.streaming, true)
  chat = { ...chat, items: [{ kind: 'agents', agents: [{ ...chat.items[0].agents[0], status: 'completed' }] }] }
  assert.equal(list().extraData, undefined)
  hooks.dispose()
})

test('a helper reads as a thread: its task as the first message, its work folded once done, no counts or dots', () => {
  const hooks = hookHarness()
  const helper = {
    id: 'a',
    agentId: 'a',
    name: 'Scout',
    status: 'running',
    prompt: 'Find the flaky test',
    summary: 'It was the clock.',
    model: 'sonnet',
    toolUses: 13,
    tokens: 55067,
    startedAt: 1_000,
    endedAt: 61_000,
  }
  let chat = {
    id: 'chat',
    computerId: 'host',
    sessionId: 'session',
    title: 'Task',
    items: [{ kind: 'agents', agents: [helper] }],
  }
  const events = [
    { kind: 'tool', id: 'read', status: 'completed', agentId: 'a', at: 2_000, source: { name: 'Read', kind: 'read' } },
  ]
  const { default: AgentScreen } = load('app/chat/[id]/agent.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useLocalSearchParams: () => ({ id: 'chat', agent: 'a' }) },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
    '@ramu/shared/chat/agentTasks': agentTasksModule,
    '../../../runtime/transcript': { transcript: helperRows },
    '../../../runtime/turns': turnsModule,
    '../../../runtime/viewerAccess': { canWriteHost: () => true, VIEW_ONLY_WRITE_NOTICE: {} },
    '../../../runtime/store': {
      useChat: () => chat,
      useStore: () => ({
        language: 'en',
        drafts: {},
        computers: [{ id: 'host', status: 'online', access: 'owner' }],
        isOnline: () => true,
        eventsOf: () => events,
        invoke: async () => {},
      }),
    },
    '../../../components/Keyboard': {
      useKeyboardHeight: () => ({ height: 0 }),
      KeyboardLift: 'KeyboardLift',
      ComposerDock: 'ComposerDock',
      tabBarDock: () => ({ gap: 0, inset: 0 }),
    },
    '../../../components/Glass': { BottomFade: 'BottomFade' },
    '../../../components/Transcript': { TranscriptItemView: 'TranscriptItemView' },
    '../../../components/ui': { T: 'T', tap() {} },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/Screen': {
      Screen: 'Screen',
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      PageKeyboardLegendList: 'PageKeyboardLegendList',
    },
  })
  const render = () => hooks.render(() => AgentScreen())
  const texts = (tree) => nodes(tree).flatMap((node) => [node.props.children, node.props.subtitle].flat())
  let tree = render()
  // At work: its task is the message that opens the turn, which counts its time as the thread's does.
  let list = find(tree, 'PageKeyboardLegendList').props
  assert.deepEqual(
    [...list.data].map((row) => [row.kind, row.text ?? row.label]),
    [
      ['user', 'Find the flaky test'],
      ['summary', 'Working'],
      ['tool', undefined],
    ],
  )
  assert.equal(find(tree, 'Header').props.subtitle, 'Working · Sonnet')
  // No loading dots, tool count or token count anywhere on the screen.
  assert.ok(!nodes(tree).some((node) => node.type === 'LoadingDots'))
  assert.ok(!texts(tree).some((text) => typeof text === 'string' && /tokens|tools/.test(text)))
  // Done: its work folds into what it came to and its report is the answer, with the reply's time and Copy under it.
  chat = { ...chat, items: [{ kind: 'agents', agents: [{ ...helper, status: 'completed' }] }] }
  tree = render()
  list = find(tree, 'PageKeyboardLegendList').props
  assert.deepEqual(
    [...list.data].map((row) => [row.kind, row.text ?? row.label]),
    [
      ['user', 'Find the flaky test'],
      ['summary', 'Worked for 1m'],
      ['text', 'It was the clock.'],
    ],
  )
  const answer = list.data.find((row) => row.kind === 'text')
  assert.equal(list.renderItem({ item: answer }).props.meta.footer, answer)
  assert.ok(!texts(tree).some((text) => typeof text === 'string' && /tokens|tools/.test(text)))
  hooks.dispose()
})

test('a helper that takes no messages says why in the message box’s place, with the next step', () => {
  const hooks = hookHarness()
  const retried = []
  const went = []
  let online = true
  let helper = { id: 'a', agentId: 'a', name: 'Scout', status: 'stopped', recovered: true }
  const chat = () => ({
    id: 'chat',
    computerId: 'host',
    sessionId: 'session',
    title: 'Task',
    items: [{ kind: 'agents', agents: [helper] }],
  })
  const { default: AgentScreen } = load('app/chat/[id]/agent.tsx', 'ios', {
    react: hooks.react,
    'expo-router': {
      useLocalSearchParams: () => ({ id: 'chat', agent: 'a' }),
      useRouter: () => ({ canGoBack: () => true, back: () => went.push('back'), replace() {} }),
    },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
    '@ramu/shared/chat/agentTasks': agentTasksModule,
    '../../../runtime/transcript': { transcript: helperRows },
    '../../../runtime/turns': turnsModule,
    '../../../runtime/viewerAccess': { canWriteHost: () => true, VIEW_ONLY_WRITE_NOTICE: {} },
    '../../../runtime/store': {
      useChat: () => chat(),
      useStore: () => ({
        language: 'en',
        drafts: {},
        computers: [{ id: 'host', status: online ? 'online' : 'offline', access: 'owner' }],
        isOnline: () => online,
        eventsOf: () => [],
        retry: (id) => retried.push(id),
        invoke: async () => {},
      }),
    },
    '../../../components/Keyboard': {
      useKeyboardHeight: () => ({ height: 0 }),
      KeyboardLift: 'KeyboardLift',
      ComposerDock: 'ComposerDock',
      tabBarDock: () => ({ gap: 0, inset: 0 }),
    },
    '../../../components/Glass': { BottomFade: 'BottomFade', Glass: 'Glass' },
    '../../../components/Transcript': { TranscriptItemView: 'TranscriptItemView' },
    '../../../components/ui': { T: 'T', Button: 'Button', tap() {} },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/Screen': {
      Screen: 'Screen',
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      PageKeyboardLegendList: 'PageKeyboardLegendList',
    },
  })
  const note = () => nodes(hooks.render(() => AgentScreen())).find((node) => node.props?.icon && 'action' in node.props)
  // Its process ended: it goes on in the main thread, which the button goes back to.
  let shown = note()
  assert.equal(shown.props.children, 'This sub-agent’s previous process ended. Continue through the main thread.')
  assert.equal(shown.props.action.label, 'Open main thread')
  shown.props.action.onPress()
  assert.deepEqual(went, ['back'])
  // Offline, one that takes messages offers to reconnect, as the desktop does.
  helper = { ...helper, status: 'running', recovered: false, canMessage: true }
  online = false
  shown = note()
  assert.equal(shown.props.children, 'Reconnect to message this agent.')
  shown.props.action.onPress()
  assert.deepEqual(retried, ['host'])
  // A background command has no next step.
  helper = { ...helper, taskType: 'local_bash', canMessage: false }
  online = true
  shown = note()
  assert.equal(shown.props.children, 'Background commands do not take messages.')
  assert.equal(shown.props.action, undefined)
  hooks.dispose()
})

test('a side question is answered on the model and login picked in the thread’s own composer, with its files', async () => {
  const hooks = hookHarness()
  const calls = []
  const chat = {
    id: 'chat',
    taskId: 'task',
    computerId: 'host',
    sessionId: 'session',
    title: 'Task',
    provider: 'claude-code',
    model: 'fable',
    effort: 'high',
    settings: { accountId: 'work' },
  }
  const { default: AsideScreen } = load('app/chat/[id]/aside.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useLocalSearchParams: () => ({ id: 'chat', quote: 'quoted passage' }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    '../../../runtime/store': {
      useChat: () => chat,
      useStore: () => ({
        language: 'en',
        drafts: {},
        computers: [{ id: 'host', status: 'online', access: 'owner' }],
        subscribe: () => () => {},
        watch: () => () => {},
        invoke: async (...args) => {
          calls.push(args)
          return []
        },
      }),
    },
    '../../../components/Keyboard': {
      useKeyboardHeight: () => ({ height: 0 }),
      KeyboardLift: 'KeyboardLift',
      ComposerDock: 'ComposerDock',
      tabBarDock: () => ({ gap: 0, inset: 0 }),
    },
    '../../../components/ui': { T: 'T', tap() {} },
    '../../../components/Composer': { Composer: 'Composer' },
    '../../../components/Screen': {
      Screen: 'Screen',
      Header: 'Header',
      HeaderButton: 'HeaderButton',
      PageKeyboardLegendList: 'PageKeyboardLegendList',
    },
    'react-native-reanimated': { useSharedValue: (value) => ({ value, set() {} }) },
  })
  const render = () => hooks.render(() => AsideScreen())
  let tree = render()
  // It starts on what the thread runs, its login included.
  assert.deepEqual(JSON.parse(JSON.stringify(find(tree, 'Composer').props.model)), {
    provider: 'claude-code',
    model: 'fable',
    effort: 'high',
    settings: { accountId: 'work' },
  })
  find(tree, 'Composer').props.onModel({
    provider: 'codex',
    model: 'gpt',
    effort: 'low',
    settings: { accountId: 'personal' },
  })
  tree = render()
  calls.length = 0
  await find(tree, 'Composer').props.onSend('Why this way?', 'send', ['file-1'])
  const ask = calls.find((call) => call[1] === 'aside.ask')
  assert.deepEqual(JSON.parse(JSON.stringify(ask.slice(2))), [
    'session',
    null,
    'quoted passage',
    'assistant',
    'Why this way?',
    null,
    {
      model: { provider: 'codex', model: 'gpt', effort: 'low', accountId: 'personal' },
      attachmentIds: ['file-1'],
    },
  ])
  hooks.dispose()
})

test('tool shortcut pills keep one icon-only shape while status pills keep their words', () => {
  const { ActivityPill } = load('components/ActivityPill.tsx', 'ios')
  const labels = (props) =>
    nodes(ActivityPill({ icon: 'Globe', onPress() {}, ...props }))
      .filter((node) => node.type === 'T')
      .map((node) => node.props.children)
  const shortcut = ActivityPill({ icon: 'Globe', label: 'Terminal', iconOnly: true, onPress() {} })
  assert.deepEqual(labels({ label: 'Terminal', iconOnly: true }), [])
  assert.equal(find(shortcut, 'Pressable').props.accessibilityLabel, 'Terminal', 'screen readers still hear the name')
  // 28pt drawn, as the composer's chips, and 44pt to touch with its slop.
  const press = find(shortcut, 'Pressable').props
  assert.ok(press.style({ pressed: false }).minWidth >= 28)
  assert.ok(press.style({ pressed: false }).height + press.hitSlop.top + press.hitSlop.bottom >= 44)
  assert.deepEqual(labels({ label: '3 queued' }), ['3 queued'])
  assert.deepEqual(labels({ label: 'Approval needed', tone: 'attention' }), ['Approval needed'])
})

test('a phone without the Terminals permission is offered a request, never a shell the host would refuse', async () => {
  const hooks = hookHarness(),
    calls = []
  const store = {
    mayUse: (_id, permission) => permission !== 'terminal',
    language: 'en',
    computers: [{ id: 'a', status: 'online', name: 'Host A' }],
    chats: [],
    projects: [],
    invoke: async (...args) => {
      calls.push(args)
      if (args[1] === 'term.list') return []
      throw new Error(`Unexpected ${args[1]}`)
    },
    subscribe: () => () => {},
    watch: () => () => {},
  }
  const { TerminalScreen } = load('components/TerminalScreen.tsx', 'ios', {
    react: hooks.react,
    'react-native': {
      Keyboard: { addListener: () => ({ remove() {} }) },
      Dimensions: { get: () => ({ width: 390, height: 844 }) },
      LayoutAnimation: { configureNext() {}, Types: {} },
    },
    '../runtime/store': { useStore: () => store },
    '../runtime/terminalKeys': terminalKeys,
    './TerminalView': { default: 'TerminalView' },
    './DevicePermissions': { PermissionNeeded: 'PermissionNeeded' },
  })
  const render = () => hooks.render(() => TerminalScreen({ computerId: 'a', ctx: 'task', onBack() {} }))
  render()
  await settle()
  const tree = render()
  assert.equal(find(tree, 'PermissionNeeded').props.permission, 'terminal')
  assert.equal(
    calls.some(([, method]) => method === 'term.open'),
    false,
  )
  hooks.dispose()
})

test('Customize lists the skills agents find in their own folders, and a share switch goes back when refused', async () => {
  const calls = [],
    errors = []
  let refuse = true
  const store = {
    language: 'en',
    isOnline: () => true,
    projects: [{ id: 'a:p1', computerId: 'a', name: 'Site' }],
    computers: [{ id: 'a', name: 'Host A' }],
    subscribe: () => () => {},
    invoke: async (...args) => {
      calls.push(args)
      if (args[1] === 'mcpConnectors.status') return { canAdminister: true, connections: [] }
      if (args[1] === 'projects.setup')
        return {
          mcp: [],
          skills: [
            {
              name: 'deploy',
              description: 'Ships it',
              providers: ['claude-code'],
              nativeProviders: ['claude-code'],
              shared: false,
              shareScope: 'default',
              scope: 'project',
              sources: [{ scope: 'project', label: 'site', file: '.claude/skills/deploy', enabled: true }],
              nameConflict: true,
            },
          ],
        }
      if (args[1] === 'skills.share' && refuse) throw new Error('Change this on the host')
      if (args[1] === 'skills.share') return undefined
      throw new Error(`Unexpected ${args[1]}`)
    },
  }
  const hooks = hookHarness()
  const { AgentSetupSettings } = load('components/AgentSetupSettings.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../runtime/customize': customizeRules,
    '../runtime/toast': { showError: (text) => errors.push(text) },
    './SettingRows': { RowLabel: 'RowLabel' },
    '@ramu/shared/providers/providers': { providerName: (id) => id },
    '@ramu/shared/listView': { matchesWords: () => true, searchWords: () => [] },
    '@ramu/shared/mcp': mcpConnector,
  })
  const render = () => hooks.render(() => AgentSetupSettings({ hostId: 'a' }))
  render()
  await settle()
  assert.deepEqual(
    nodes(render())
      .filter((node) => node.type === 'RowLabel')
      .map((node) => [node.props.title, [node.props.description, node.props.help].filter(Boolean).join(' · ')]),
    // Who loads it, where it comes from, and a name two places use for different content.
    [
      [
        'deploy',
        'Ships it · Only in claude-code · From site/.claude/skills/deploy · Different content shares this name',
      ],
    ],
  )
  assert.equal(
    calls.some(([, method]) => /share$/.test(method)),
    false,
    'reading the page changes nothing',
  )
  const toggle = () => nodes(render()).find((node) => node.type === 'Toggle')
  toggle().props.onValueChange(true)
  assert.equal(toggle().props.value, true, 'the switch moves before the host answers')
  await settle()
  assert.equal(toggle().props.value, false, 'refused, it goes back')
  assert.deepEqual(errors, ['Could not save: Change this on the host'])
  refuse = false
  toggle().props.onValueChange(true)
  await settle()
  assert.deepEqual(calls.filter(([, method]) => method === 'skills.share').at(-1), [
    'a',
    'skills.share',
    'deploy',
    true,
    undefined,
  ])
  assert.equal(errors.length, 1)
  hooks.dispose()
})

const mcpUse = sharedModule('mcpUse')
const fillText = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]))
/** Values the shared rules made in their own context, comparable with ones made here. */
const plain = (value) => JSON.parse(JSON.stringify(value))
const foundServer = (server) => ({
  key: server.name,
  type: 'http',
  address: `https://${server.name}.example/mcp`,
  agents: ['codex'],
  own: ['codex'],
  user: true,
  projects: [],
  sources: [{ scope: 'user', label: '', file: '~/.codex/config.toml', enabled: true }],
  keys: [],
  sameName: false,
  ...server,
})
const optionsOf = (tree) => nodes(tree).filter((node) => node.type === 'SheetOption')
const optionNamed = (tree, title) => optionsOf(tree).find((node) => node.props.title === title)

test('Import on the phone ticks what can be imported, keeps a project’s server there, and names the keys to come', () => {
  const imports = []
  const hooks = hookHarness()
  const { McpImport } = load('components/McpImport.tsx', 'ios', {
    react: hooks.react,
    '../i18n': { useSay: () => fillText },
    '@ramu/shared/mcpUse': mcpUse,
    '@ramu/shared/providers/providers': providerNames,
    './McpUsers': { McpUsers: 'McpUsers' },
    './Screen': { ActionError: 'ActionError' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './ui': { Button: 'Button', T: 'T' },
  })
  const site = foundServer({
    name: 'site-docs',
    user: false,
    projects: [{ id: 'p1', name: 'Site' }],
    sources: [{ scope: 'project', label: 'Site', file: '.mcp.json', enabled: true }],
    keys: ['DOCS_KEY'],
  })
  const found = {
    servers: [
      foundServer({ name: 'notes' }),
      site,
      foundServer({ name: 'done', connectionId: 'c1' }),
      foundServer({ name: 'odd', blocked: 'Its address does not use HTTPS.' }),
    ],
    diagnostics: [],
  }
  const render = () =>
    hooks.render(() =>
      McpImport({
        hostId: 'a',
        found,
        busy: false,
        failed: {},
        canAdminister: true,
        onImport: (servers, use, place) => imports.push([servers.map((server) => server.name), use.providers, place]),
      }),
    )
  const button = () => nodes(render()).find((node) => node.type === 'Button').props
  assert.equal(button().disabled, true, 'nothing is ticked')
  assert.equal(optionNamed(render(), 'done').props.disabled, true)
  assert.match(optionNamed(render(), 'done').props.help, /^Imported · /)
  assert.match(optionNamed(render(), 'odd').props.help, /^Its address does not use HTTPS\. · /)
  assert.equal(optionNamed(render(), 'odd').props.disabled, true)

  optionNamed(render(), 'site-docs').props.onPress()
  assert.equal(optionNamed(render(), 'Where each was found').props.selected, true, 'it stays in its project')
  assert.ok(nodes(render()).some((node) => String(node.props?.children).startsWith('Keys stay in the original files.')))
  optionNamed(render(), 'notes').props.onPress()
  assert.equal(button().title, 'Import 2 servers')
  button().onPress()
  assert.deepEqual(plain(imports), [[['notes', 'site-docs'], [...providerNames.AGENT_PROVIDERS], mcpUse.FOUND_PLACE]])
  assert.deepEqual(plain(mcpUse.importScope(site, imports[0][2], [])), { hostWide: false, projectIds: ['p1'] })
})

test('the phone lists servers shared before the update with Import and Stop sharing, and an older host offers neither', async () => {
  for (const loginChoice of [true, undefined]) {
    const calls = [],
      hooks = hookHarness()
    const store = {
      language: 'en',
      isOnline: () => true,
      projects: [],
      appPreferences: { a: {} },
      subscribe: () => () => {},
      invoke: async (_host, ...args) => {
        calls.push(args)
        if (args[0] === 'mcpConnectors.status') return { canAdminister: true, connections: [], loginChoice }
        if (args[0] === 'mcpConnectors.found')
          return {
            servers: [
              foundServer({ name: 'notes', shared: { everywhere: true, projectIds: [] } }),
              foundServer({ name: 'docs' }),
            ],
            diagnostics: [],
          }
        if (args[0] === 'mcpConnectors.stopSharing') return undefined
        throw new Error(`Unexpected ${args[0]}`)
      },
    }
    const { McpServers } = load('components/McpServers.tsx', 'ios', {
      react: hooks.react,
      '../i18n': { useSay: () => fillText },
      '../runtime/store': { useStore: () => store },
      '../runtime/customize': customizeRules,
      '../runtime/toast': { showError() {} },
      '../runtime/hostSubscription': { saysChanged: () => false },
      '@ramu/shared/mcp': mcpConnector,
      '@ramu/shared/mcpUse': mcpUse,
      '@ramu/shared/providers/providers': providerNames,
      '@ramu/shared/mcpCatalog': sharedModule('mcpCatalog'),
      '@ramu/shared/toolSync': { mcpLogins: () => [] },
      '@ramu/shared/chatAppTools': sharedModule('chatAppTools'),
      '@ramu/shared/devicePermissions': { administerRefusal: () => '' },
      './SettingRows': { RowLabel: 'RowLabel', Hint: 'Hint' },
      './McpImport': { McpImport: 'McpImport' },
      './ui': { ...components, Button: 'Button', Sheet: 'Sheet', Card: 'Card' },
    })
    const render = () => hooks.render(() => McpServers({ hostId: 'a', onTaken() {} }))
    render()
    await settle()
    const buttons = () => nodes(render()).filter((node) => node.type === 'Button')
    const named = (name) => buttons().find((node) => (node.props.accessibilityLabel ?? node.props.title) === name)
    if (loginChoice) {
      assert.ok(named('1 server found in your agents’ settings'), 'the shared one has its own row')
      named('Import notes').props.onPress()
      assert.equal(find(render(), 'McpImport').props.start, 'notes')
      named('Stop sharing notes').props.onPress()
      await settle()
      assert.ok(calls.some(([method, key]) => method === 'mcpConnectors.stopSharing' && key === 'notes'))
    } else {
      assert.equal(named('Import'), undefined)
      assert.match(find(render(), 'Hint').props.children, /^Update Ramu on this host/)
      assert.equal(
        calls.some(([method]) => method === 'mcpConnectors.found'),
        false,
      )
    }
    hooks.dispose()
  }
})

test('the phone offers a login choice only for an agent with several logins, on a host that keeps one', () => {
  const changes = []
  const hooks = hookHarness()
  const { McpUsers } = load('components/McpUsers.tsx', 'ios', {
    react: hooks.react,
    '../i18n': { useSay: () => fillText },
    '@ramu/shared/mcpUse': mcpUse,
    '@ramu/shared/providers/providers': providerNames,
    '@ramu/shared/providers/loginBadge': { loginBadge: () => ({}) },
    '../runtime/accountNames': { useAccountNamesShown: () => true, useAccountLabel: () => (_provider, id) => id },
    '../runtime/store': {
      useStore: () => ({
        appPreferences: {
          a: { providerBinaries: { 'claude-code': { accounts: [{ id: 'work', label: 'Work', configDir: '/w' }] } } },
        },
      }),
    },
    './AccountNamesToggle': { AccountNamesToggle: 'AccountNamesToggle' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
  })
  const draw = (props) =>
    McpUsers({
      hostId: 'a',
      value: { providers: ['claude-code', 'codex'] },
      onChange: (value) => changes.push(value),
      loginChoice: true,
      disabled: false,
      ...props,
    })
  const titles = (tree) =>
    nodes(tree)
      .filter((node) => node.type === 'SheetGroup')
      .map((node) => node.props.title)
  assert.deepEqual(titles(draw()), ['Agents', `${providerNames.providerName('claude-code')} logins`])
  assert.deepEqual(titles(draw({ loginChoice: false })), ['Agents'], 'an older host is offered no choice it would drop')
  assert.equal(optionNamed(draw(), 'All logins').props.selected, true)
  optionNamed(draw(), 'work').props.onPress()
  assert.deepEqual(plain(changes.at(-1).logins), { 'claude-code': ['work'] })
  const chosen = draw({ value: changes.at(-1) })
  assert.equal(optionNamed(chosen, 'All logins').props.selected, false)
  assert.equal(optionNamed(chosen, 'work').props.disabled, true, 'the last chosen login stays')
  optionNamed(chosen, 'All logins').props.onPress()
  assert.deepEqual(plain(changes.at(-1).logins), {})
})

test('a required MCP form answer counts only once it holds a value, and a list needs at least one choice', () => {
  const { elicitationAnswered } = load('components/Transcript.tsx', 'ios', {
    react: { memo: (component) => component, ...require('react') },
    '../runtime/store': { useStore: () => ({}) },
    '@ramu/shared/i18n': { translate: (_language, text) => text },
    '../i18n': { useT: () => ({}), fill: (text) => text },
    './ui': { ...components, tap() {}, T: 'T', Card: 'Card' },
    './Motion': { Collapse: 'Collapse', Disclosure: 'Disclosure', Arrive: 'Arrive' },
  })
  const field = (type) => ({ id: 'f', label: 'F', type, required: true, options: [] })
  assert.equal(elicitationAnswered(field('string'), '  '), false)
  assert.equal(elicitationAnswered(field('integer'), '3'), true)
  assert.equal(elicitationAnswered(field('boolean'), 'false'), true)
  assert.equal(elicitationAnswered(field('array'), '[]'), false)
  assert.equal(elicitationAnswered(field('array'), 'not json'), false)
  assert.equal(elicitationAnswered(field('array'), '["a"]'), true)
})

test('an every-host row says how many hosts differ, and Make all match gives them this host’s value', () => {
  const matched = []
  const { HostGroups } = load('components/SettingRows.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ language: 'en', computers: [] }) },
    ...Object.fromEntries(Object.entries(scopeModules()).map(([id, mod]) => [id.replace('./', '../runtime/'), mod])),
    '../runtime/settingsModel': {
      ...settingsModel,
      visibleGroups: () => [
        {
          title: null,
          rows: [
            { path: 'threadsStartThreads', kind: 'toggle', title: 'Let threads start threads' },
            { path: 'autoTitles', kind: 'toggle', title: 'Titles' },
          ],
        },
      ],
    },
  })
  const host = {
    computerId: 'a',
    state: { status: 'ready', settings: [], marks: [] },
    read: () => true,
    spread: (path) => ({
      value: true,
      differing: path === 'threadsStartThreads' ? [{ id: 'b', name: 'Home server', value: false, locked: false }] : [],
      unknown: [],
    }),
    setOn: (id, values) => matched.push([id, values]),
  }
  const lines = nodes(HostGroups({ section: 'threads', host, name: 'Laptop' }))
    .filter((node) => node.type?.name === 'DifferentLine')
    .map((node) => node.type(node.props))
  assert.equal(lines.filter(Boolean).length, 1, 'only the row that differs says so')
  const line = lines.find(Boolean)
  const text = nodes(line)
    .flatMap((node) => [node.props?.children].flat())
    .filter((child) => typeof child === 'string')
  assert.ok(text.includes('Differs on 1 host'))
  const match = nodes(line).find((node) => node.props?.title === 'Make all match')
  match.props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(matched)), [['b', [['threadsStartThreads', true]]]])
})

test('a device without Change settings sees a host’s settings rows read-only', () => {
  const { HostGroups } = load('components/SettingRows.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ language: 'en' }) },
    '../runtime/settingsModel': {
      ...settingsModel,
      visibleGroups: () => [{ title: null, rows: [{ path: 'a.b', kind: 'toggle', label: 'Thing' }] }],
    },
  })
  const rows = (locked) =>
    nodes(
      HostGroups({
        section: 'threads',
        host: { state: { status: 'ready', settings: [], marks: [] }, read: () => {} },
        locked,
      }),
    )
      .filter((node) => node.props?.row && 'disabled' in node.props)
      .map((node) => node.props.disabled)
  assert.deepEqual(rows(true), [true])
  assert.deepEqual(rows(false), [false])
})

test('a row an agent changed carries that thread’s mark, and other rows none', () => {
  const { HostGroups } = load('components/SettingRows.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ language: 'en' }) },
    '../runtime/settingsModel': {
      ...settingsModel,
      visibleGroups: () => [
        {
          title: null,
          rows: [
            { path: 'suggestNextMessage', kind: 'toggle', title: 'Suggest' },
            { path: 'autoTitles', kind: 'toggle', title: 'Titles' },
          ],
        },
      ],
    },
  })
  const mark = { path: 'suggestNextMessage', taskId: 't-1', thread: 'Tidy settings', at: 1 }
  const host = { state: { status: 'ready', settings: [], marks: [mark] }, read: () => {}, computerId: 'c' }
  const marks = nodes(HostGroups({ section: 'threads', host }))
    .filter((node) => node.props && 'mark' in node.props)
    .map((node) => node.props.mark)
  assert.deepEqual(marks, [mark, undefined])
})

test('a choice with an unset option shows it while unset and removes the setting when chosen', () => {
  const row = {
    path: 'agentBrowser.providerOverrides.codex',
    kind: 'choice',
    title: 'Codex',
    unsetLabel: 'Use default',
    options: [
      { value: 'provider', label: 'Provider browser setup' },
      { value: 'integrated', label: 'Ramu integrated browser' },
    ],
  }
  const { HostGroups } = load('components/SettingRows.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ language: 'en' }) },
    '../runtime/settingsModel': { ...settingsModel, visibleGroups: () => [{ title: null, rows: [row] }] },
    '../runtime/backgroundWork': { useBackgroundWork: () => ({ of: () => ({ resources: null }) }) },
  })
  const sets = []
  let value
  const choice = () => {
    const host = {
      state: {
        status: 'ready',
        settings: [{ path: row.path, schema: { enum: ['integrated', 'provider'] }, value }],
        marks: [],
      },
      read: () => value,
      set: (path, next) => sets.push([path, next]),
    }
    const element = nodes(HostGroups({ section: 'browser', host })).find((node) => node.props?.row)
    return element.type(element.props)
  }
  let rendered = choice()
  assert.equal(rendered.props.value, null)
  assert.deepEqual(
    Array.from(rendered.props.options, (option) => option.value),
    [null, 'provider', 'integrated'],
  )
  rendered.props.onChange('integrated')
  value = 'integrated'
  rendered = choice()
  assert.equal(rendered.props.value, 'integrated')
  rendered.props.onChange(null)
  assert.deepEqual(sets, [
    [row.path, 'integrated'],
    [row.path, undefined],
  ])
})

test('every toast sits near the bottom within reach and can be closed, errors included', () => {
  const render = (toast, inset = 34) => {
    const { UndoToast } = load('components/UndoToast.tsx', 'ios', {
      react: {
        useEffect(effect) {
          effect()
        },
        useState: (initial) => [initial, () => {}],
        useMemo: (compute) => compute(),
        useSyncExternalStore: (_subscribe, read) => read(),
      },
      './Motion': { ENTER_EASING: 'ease', useReducedMotion: () => false },
      'react-native-reanimated': {
        default: { View: 'AnimatedView' },
        cancelAnimation() {},
        useSharedValue: (value) => ({ value }),
        useAnimatedStyle: (style) => style(),
        withSpring: (value) => value,
        withTiming: (value) => value,
      },
      'react-native-worklets': { scheduleOnRN: (run, ...args) => run(...args) },
      'react-native-gesture-handler': {
        GestureDetector: 'GestureDetector',
        Gesture: new Proxy({}, { get: () => () => new Proxy({}, { get: (_target, _key, gesture) => () => gesture }) }),
      },
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: inset }) },
      '../i18n': { useT: () => ({ dismiss: 'Dismiss' }), useSay: () => (text) => text },
      '../runtime/plainError': { plainErrorText: (text) => text },
      '../runtime/toast': {
        TOAST_MS: 6000,
        ERROR_TOAST_MS: 10000,
        currentToast: () => toast,
        dismissToast() {},
        subscribeToast: () => () => {},
      },
    })
    return UndoToast()
  }
  const error = render({ id: 1, message: 'Host unreachable', error: true })
  assert.equal(error.props.pointerEvents, 'box-none')
  assert.equal(error.props.style.bottom, 34 + 72)
  assert.equal(error.props.style.top, undefined)
  const labels = nodes(error)
    .map((node) => node.props?.label)
    .filter(Boolean)
  assert.ok(labels.includes('Dismiss'), 'an error can be closed')

  // A phone with a home button: still clear of the tab bar, which reaches 83 up its screen.
  assert.ok(render({ id: 3, message: 'Saved' }, 0).props.style.bottom > 83)

  const undo = render({ id: 2, message: 'threadDone', action: { label: 'undo', run() {} } })
  assert.equal(undo.props.pointerEvents, 'box-none')
  assert.equal(undo.props.style.bottom, 34 + 72)
  assert.equal(undo.props.style.top, undefined)

  // Its buttons are round on the notice's own corner: the shared round ✕ and a capsule that fills when pressed.
  const controls = nodes(undo)
  assert.equal(controls.find((node) => node.type === 'Glass').props.radius, phoneScale.radius.notice)
  assert.equal(controls.find((node) => node.type === 'IconButton').props.size, 32)
  const action = controls.find((node) => node.type === 'Pressable')
  const pressed = action.props.style({ pressed: true })
  assert.equal(pressed.borderRadius, phoneScale.radius.full)
  assert.equal(pressed.backgroundColor, 'pressed')
  assert.ok(pressed.minHeight + 2 * action.props.hitSlop >= 44)
  assert.equal(pressed.height, undefined, 'it grows with larger text')
})

test('the in-app notice shares the toast’s corner and closes with the round button', () => {
  const notice = { computerId: 'mac', chatId: 'a', title: 'Fix sign-in', body: 'Needs your input' }
  const { NoticeBanner } = load('components/NoticeBanner.tsx', 'ios', {
    react: {
      useEffect() {},
      useState: (initial) => [initial?.has ? initial : notice, () => {}],
      useMemo: (compute) => compute(),
      useRef: (current) => ({ current }),
    },
    './Motion': { ENTER_EASING: 'ease', useReducedMotion: () => false },
    'react-native-reanimated': {
      default: { View: 'AnimatedView' },
      useSharedValue: (value) => ({ value }),
      useAnimatedStyle: (style) => style(),
      interpolate: () => 0,
    },
    'react-native-worklets': { scheduleOnRN() {} },
    'react-native-gesture-handler': {
      GestureDetector: 'GestureDetector',
      Gesture: new Proxy({}, { get: () => () => new Proxy({}, { get: (_target, _key, gesture) => () => gesture }) }),
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    'expo-router': { useGlobalSearchParams: () => ({}), useRouter: () => ({}) },
    '../runtime/store': { useStore: () => ({ notifications: [notice], chats: [], computers: [] }) },
    '../runtime/threadViewing': { isThreadViewed: () => false },
    '../i18n': { useSay: () => (text) => text },
  })
  const controls = nodes(NoticeBanner())
  assert.equal(controls.find((node) => node.type === 'Glass').props.radius, phoneScale.radius.notice)
  const close = controls.find((node) => node.type === 'IconButton')
  assert.equal(close.props.label, 'Move to activity')
  assert.equal(close.props.size, 32)
})

for (const readOnly of [false, true]) {
  test(`the phone's MCP sheet ${readOnly ? 'only reads status on a view-only device' : 'reconnects a failed server and reloads them all'}`, async () => {
    const hooks = hookHarness(),
      calls = []
    const status = {
      supported: true,
      live: true,
      canReconnect: true,
      canReload: true,
      servers: [
        { name: 'github', status: 'failed', error: 'token expired' },
        { name: 'docs', status: 'connected', toolCount: 4 },
      ],
    }
    const store = {
      invoke: async (...args) => {
        calls.push(args)
        return args[1] === 'agent.mcpStatus' ? status : undefined
      },
      // The sheet listens for the host's sign-in results; this test pushes none.
      subscribe: () => () => {},
    }
    const { McpStatusSheet } = load('components/McpStatusSheet.tsx', 'ios', {
      react: { ...require('react'), ...hooks.react },
      './ui': components,
      '@ramu/shared/mcp': mcpConnector,
      '../runtime/store': { useStore: () => store },
      '../i18n': { useSay: () => (text, values) => text.replace('{0}', values?.[0] ?? '') },
      '../theme': {
        font: { caption: 12 },
        space: { l: 16, m: 12, s: 8 },
        useTheme: () => ({ c: { ok: 'ok', bad: 'bad', muted: 'muted' } }),
      },
    })
    const render = () =>
      hooks.render(() => McpStatusSheet({ open: true, onClose() {}, computerId: 'host', sessionId: 's', readOnly }))
    render()
    await settle()
    const buttons = () => nodes(render()).filter((node) => node.type === 'Button')
    const button = (title) => buttons().find((node) => node.props.title === title)
    assert.ok(nodes(render()).some((node) => node.props?.children === 'github'))
    if (readOnly) {
      assert.equal(button('Reconnect'), undefined)
      assert.equal(button('Reload MCP servers'), undefined)
      assert.ok(button('Refresh'))
      return
    }
    // Only the failed server offers Reconnect.
    assert.equal(buttons().filter((node) => node.props.title === 'Reconnect').length, 1)
    calls.length = 0
    button('Reconnect').props.onPress()
    await settle()
    assert.deepEqual(
      calls.map((call) => call.slice(1)),
      [
        ['agent.reconnectMcp', 's', 'github'],
        ['agent.mcpStatus', 's'],
      ],
    )
    calls.length = 0
    button('Reload MCP servers').props.onPress()
    await settle()
    assert.deepEqual(
      calls.map((call) => call.slice(1)),
      [
        ['agent.reloadMcp', 's'],
        ['agent.mcpStatus', 's'],
      ],
    )
  })
}

const hostStore = (answers, calls) => ({
  language: 'en',
  computers: [{ id: 'host', access: 'full' }],
  catalogs: {},
  isOnline: () => true,
  invoke: async (_host, method, ...args) => {
    calls.push([method, ...args])
    return answers[method]?.(...args)
  },
})
test('saved approvals list the host’s Always allow rules and remove one from the phone', async () => {
  const hooks = hookHarness(),
    calls = []
  const store = hostStore(
    {
      'settings.permissions.list': () => [
        { id: 'r1', provider: 'claude-code', scope: 'user', label: 'Bash(git status)', createdAt: 1 },
      ],
    },
    calls,
  )
  const { SavedApprovals } = load('components/SavedApprovals.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../runtime/types': { providerNames: { 'claude-code': 'Claude Code' } },
    '../runtime/toast': { showToast() {} },
    './ui': new Proxy({ tap() {} }, { get: (target, key) => (key in target ? target[key] : String(key)) }),
  })
  const render = () => hooks.render(() => SavedApprovals({ hostId: 'host', locked: false }))
  render()
  await settle()
  const tree = render()
  assert.ok(nodes(tree).some((node) => node.props?.children === 'Bash(git status)'))
  nodes(tree)
    .find((node) => node.type === 'Button' && node.props.title === 'Remove')
    .props.onPress()
  await settle()
  assert.deepEqual(
    calls.map((call) => call[0]),
    ['settings.permissions.list', 'settings.permissions.remove', 'settings.permissions.list'],
  )
  assert.equal(calls[1][1], 'r1')
  hooks.dispose()
})

test('a long list the phone holds shows its first rows, Show more adds the next, and a new search starts over', () => {
  const hooks = hookHarness()
  const { usePaged } = load('components/usePaged.tsx', 'ios', {
    react: hooks.react,
    '../i18n': { useSay: () => (text, values) => text.replace('{0}', values?.[0]) },
    './ui': { Button: 'Button' },
  })
  const items = Array.from({ length: 120 }, (_, index) => index)
  const draw = (search = '') => hooks.render(() => usePaged(items, 50, search))
  assert.equal(draw().shown.length, 50)
  assert.equal(draw().more.props.title, 'Show 50 more')
  draw().more.props.onPress()
  assert.equal(draw().more.props.title, 'Show 20 more')
  draw().more.props.onPress()
  assert.deepEqual(draw().shown, items)
  assert.equal(draw().more, null)
  assert.equal(draw('words').shown.length, 50)
  hooks.dispose()
})

const memoryRowShared = {
  '@ramu/shared/learningReviews': await import('../../../packages/shared/src/learningReviews.ts'),
  '@ramu/shared/chat/memoryRow': await import('../../../packages/shared/src/chat/memoryRow.ts'),
  '@ramu/shared/review/lineDiff': { codeFence: (text) => text },
}
const learnedJob = {
  id: 'j',
  status: 'applied',
  sessionTitle: 'Fix the build',
  changes: { memories: [{ id: 'm', title: 'Build first', action: 'added' }], skills: [] },
  proposal: JSON.stringify({ memories: [{ title: 'Build first', content: 'Run build.', reason: 'It broke.' }] }),
}
/** Draws one component of a memory row at a time, each with hooks of its own. */
function memoryHarness({ jobs = [learnedJob], notes = [], kept = 0, access = 'full' } = {}) {
  let harness = hookHarness()
  const calls = [],
    toasts = [],
    spoken = [],
    routes = []
  const store = hostStore({ 'memory.get': () => ({ memories: notes }) }, calls)
  store.computers = [{ id: 'host', access }]
  const react = {
    ...require('react'),
    useState: (initial) => harness.react.useState(initial),
    useEffect: (...args) => harness.react.useEffect(...args),
  }
  const native = {
    View: 'View',
    Pressable: 'Pressable',
    AccessibilityInfo: { announceForAccessibility: (text) => spoken.push(text) },
  }
  const mocks = {
    react,
    'react-native': native,
    ...memoryRowShared,
    '../runtime/store': { useStore: () => store },
    '../runtime/backgroundWork': {
      useBackgroundWork: () => ({
        of: () => ({ learning: { skills: [], jobs } }),
        actLearning: async (...args) => {
          calls.push(args)
          return kept
        },
      }),
    },
    '../runtime/toast': { showToast: (message) => toasts.push(message), showError() {} },
    './ui': new Proxy({ tap() {} }, { get: (target, key) => (key in target ? target[key] : String(key)) }),
    './TranscriptRow': { TranscriptRow: 'TranscriptRow' },
    './openRows': { useRememberedOpen: () => [true, () => {}] },
    'expo-router': { useRouter: () => ({ push: (route) => routes.push(route) }) },
  }
  const learning = load('components/LearningReviews.tsx', 'ios', mocks)
  const row = load('components/TurnMemoryRow.tsx', 'ios', { ...mocks, './LearningReviews': learning })
  /** `element` drawn with fresh hooks; call it again for what it shows after a change. */
  const draw = (element) => {
    const own = hookHarness()
    return () => {
      harness = own
      return own.render(() => element.type(element.props))
    }
  }
  return { ...learning, ...row, calls, toasts, spoken, routes, draw }
}
const pressable = (tree, title) => nodes(tree).find((node) => node.type === 'Button' && node.props.title === title)
const createElement = require('react').createElement
const memoryItem = {
  kind: 'memory',
  id: 'event-9-memory',
  used: [{ id: 'u' }],
  saved: [{ id: 'n', title: 'Use pnpm', change: 'added' }],
  request: 'Fix it',
  learned: [learnedJob],
}

test('a turn’s memory is one row on the phone, with a line and its own action for each item', async () => {
  const phone = memoryHarness({ notes: [{ id: 'u', title: 'Phone first', status: 'active' }] })
  const row = phone.draw(createElement(phone.TurnMemoryRow, { item: memoryItem, computerId: 'host' }))
  row()
  await settle()
  const tree = row()
  assert.equal(tree.type, 'TranscriptRow')
  assert.equal(tree.props.title, 'Saved 1 note · Learned 1 note')
  assert.equal(tree.props.note, 'Used 1 note')
  const lines = () => nodes(row()).filter((node) => node.type?.name === 'MemoryLine')
  assert.deepEqual(
    lines().map(({ props }) => [props.item.kind, props.item.title]),
    [
      ['saved', 'Use pnpm'],
      ['learned', 'Build first'],
      ['used', 'Phone first'],
    ],
  )
  const [saved, , used] = lines()
  const line = phone.draw(saved)
  nodes(line())
    .find((node) => node.type === 'Pressable')
    .props.onPress()
  assert.equal(phone.routes[0].params.note, 'n')
  const action = (element) => phone.draw(nodes(phone.draw(element)()).find((node) => node.type?.name === 'NoteAction'))
  const undo = pressable(action(saved)(), 'Undo')
  assert.equal(undo.props.accessibilityLabel, 'Undo: Use pnpm')
  undo.props.onPress()
  await settle()
  pressable(action(used)(), 'Not relevant').props.onPress()
  await settle()
  assert.deepEqual(
    phone.calls.filter(([method]) => method !== 'memory.get'),
    [
      ['memory.undoChange', 'n'],
      ['memory.notRelevant', 'u', 'Fix it'],
    ],
  )
  assert.deepEqual(phone.spoken, ['Undone', 'Marked not relevant'])
  assert.deepEqual(
    lines().map(({ props }) => props.item.done),
    [true, false, true],
  )
  // Its result stands where the action was.
  const after = nodes(phone.draw(lines()[0])())
  assert.ok(after.some((node) => node.props?.children === 'Undone'))
  assert.ok(!after.some((node) => node.type?.name === 'NoteAction'))
})

test('Undo on a learned item says what it left because it changed since, and Details shows what was written', async () => {
  const phone = memoryHarness({ kept: 1 })
  const undone = []
  const actions = phone.draw(
    createElement(phone.LearnedActions, {
      computerId: 'host',
      job: learnedJob,
      title: 'Build first',
      undone: null,
      onUndone: (count) => undone.push(count),
    }),
  )
  pressable(actions(), 'Undo').props.onPress()
  await settle()
  assert.deepEqual(phone.calls, [['host', 'undo', 'j']])
  assert.deepEqual(undone, [1])
  assert.deepEqual(phone.toasts, ['Undone. 1 item changed since, so it was kept.'])
  assert.deepEqual(phone.spoken, phone.toasts)

  const link = nodes(actions()).find((node) => node.type?.name === 'LearningDetails')
  const details = phone.draw(link)
  pressable(details(), 'Details').props.onPress()
  const sheet = nodes(details()).find((node) => node.type === 'Sheet')
  assert.equal(sheet.props.open, true)
  assert.equal(sheet.props.title, 'Fix the build')
  assert.deepEqual(
    nodes(details())
      .filter((node) => node.type?.name === 'LearnedItem')
      .map(({ props }) => [props.name, props.text, props.reason]),
    [
      ['Build first', undefined, 'Added'],
      ['Build first', 'Run build.', 'It broke.'],
    ],
  )
})

test('a suggestion waits on a card of its own, and a script in it is read before it is applied', async () => {
  const pending = (skill) => ({
    ...learnedJob,
    status: 'pending',
    changes: undefined,
    proposal: JSON.stringify({ memories: [], skills: [skill], archive: [] }),
  })
  const counts = { notes: 0, newSkills: 1, updatedSkills: 0 }
  const item = {
    kind: 'learning',
    id: 'learning-j',
    jobId: 'j',
    line: { state: 'proposed', saved: counts, waiting: counts },
  }
  const shown = (job, access) => {
    const phone = memoryHarness({ jobs: [job], access })
    return { phone, tree: phone.draw(createElement(phone.LearningSuggestion, { item, computerId: 'host' }))() }
  }
  const plain = shown(pending({ name: 'Release' }))
  assert.equal(plain.tree.props.title, 'Ramu can save 1 new skill')
  assert.equal(plain.tree.props.asks, true)
  pressable(plain.tree, 'Apply').props.onPress()
  await settle()
  assert.deepEqual(plain.phone.calls, [['host', 'apply', 'j']])
  assert.deepEqual(plain.phone.spoken, ['Applied'])

  const script = shown(pending({ name: 'Release', files: [{ path: 'scripts/run.sh', content: '#!/bin/sh' }] }))
  assert.equal(pressable(script.tree, 'Apply'), undefined)
  const read = nodes(script.tree).find((node) => node.type?.name === 'LearningDetails')
  assert.ok(pressable(script.phone.draw(read)(), 'Read script, then apply'))

  const viewer = shown(pending({ name: 'Release' }), 'viewer')
  assert.equal(viewer.tree.props.asks, false)
  assert.equal(pressable(viewer.tree, 'Apply').props.disabled, true)
})

test('artifact settings on the phone revoke a share link and close a page opened to anyone', async () => {
  const sharedArtifacts = await import('../../../packages/shared/src/artifacts.ts')
  const hooks = hookHarness(),
    calls = []
  const store = hostStore(
    {
      'artifacts.shares': () => [{ token: 'tok', artifactId: 'a1', canAdd: false, createdAt: 1, expiresAt: 2 }],
      'artifacts.runs': () => [],
      'artifacts.publicStatus': () => ({ state: 'running', url: 'https://tunnel.example', error: null, since: 1 }),
    },
    calls,
  )
  const { ArtifactSettings } = load('components/ArtifactSettings.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/artifacts': sharedArtifacts,
    '../runtime/store': { useStore: () => store },
    './artifactCommands': { useArtifactCommands: () => ({ share() {}, remove() {} }) },
    './interactiveShare': { shareFile() {} },
    '../runtime/toast': { showToast() {} },
    './ui': new Proxy({ tap() {} }, { get: (target, key) => (key in target ? target[key] : String(key)) }),
  })
  const page = { id: 'a1', title: 'Report', kind: 'doc', capabilities: {}, grants: {} }
  const render = () =>
    hooks.render(() =>
      ArtifactSettings({ computerId: 'host', page, open: true, onClose() {}, onChanged() {}, onDeleted() {} }),
    )
  render()
  await settle()
  let tree = render()
  assert.ok(nodes(tree).some((node) => node.props?.children === 'https://tunnel.example'))
  nodes(tree)
    .find((node) => node.props?.label === 'Revoke')
    .props.onPress()
  await settle()
  assert.ok(calls.some((call) => call[0] === 'artifacts.revokeShare' && call[1] === 'tok'))
  tree = render()
  const close = nodes(tree).find((node) => node.type === 'Button' && node.props.title === 'Close to everyone')
  assert.ok(close, 'an open page offers Close to everyone')
  close.props.onPress()
  await settle()
  assert.ok(calls.some((call) => call[0] === 'artifacts.closePublic' && call[1] === 'a1'))
  hooks.dispose()
})

test('Source Control branch actions confirm, refuse the checked-out branch and stay closed to a viewer', async () => {
  const hooks = hookHarness(),
    alerts = [],
    runs = [],
    picked = []
  let closed = 0
  const { BranchActionOptions, BranchActionSheets } = load('components/BranchActionSheets.tsx', 'ios', {
    react: hooks.react,
    '../runtime/branchActions': branchActions,
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
  })
  const branches = [
    { name: 'main', current: false, worktree: '' },
    { name: 'feature', current: true, worktree: '/repo' },
    { name: 'merged', current: false, worktree: '' },
  ]
  const context = { canWrite: true, status: { branch: 'feature', entries: [] }, branches }
  const options = (canWrite) =>
    nodes(
      BranchActionOptions({ context: { ...context, canWrite }, busy: false, onPick: (kind) => picked.push(kind) }),
    ).filter((node) => node.type === 'SheetOption')
  assert.equal(options(false).length, 4)
  assert.ok(options(false).every((option) => option.props.disabled))
  const writable = options(true)
  assert.ok(writable.every((option) => !option.props.disabled))
  writable.find((option) => option.props.title === 'Merge a branch…').props.onPress()
  assert.deepEqual(picked, ['merge'])

  let sheet = 'delete'
  const render = () =>
    hooks.render(() =>
      BranchActionSheets({
        sheet,
        context,
        busy: false,
        onClose: () => closed++,
        onRun: (action) => runs.push({ ...action }),
      }),
    )
  const openSheet = () => nodes(render()).find((node) => node.type === 'Sheet' && node.props.open)
  const option = (title) => nodes(openSheet()).find((node) => node.type === 'SheetOption' && node.props.title === title)
  const afterSheet = () => new Promise((resolve) => setTimeout(resolve, 350))
  // The checked-out branch is never offered for deletion.
  assert.deepEqual(
    nodes(openSheet())
      .filter((node) => node.type === 'SheetOption')
      .map((node) => node.props.title),
    ['main', 'merged'],
  )
  option('merged').props.onPress()
  assert.equal(closed, 1)
  await afterSheet()
  assert.deepEqual(runs, [])
  alerts[0][2].find((button) => button.style === 'destructive').onPress()
  assert.deepEqual(runs, [{ kind: 'delete', name: 'merged' }])

  sheet = 'merge'
  option('main').props.onPress()
  await afterSheet()
  alerts[1][2].find((button) => button.text === 'Merge').onPress()
  assert.deepEqual(runs.at(-1), { kind: 'merge', name: 'main' })

  const button = (tree) => nodes(tree).find((node) => node.type === 'Button')
  sheet = 'rename'
  render()
  let tree = render()
  assert.equal(find(tree, 'TextField').props.value, 'feature')
  find(tree, 'TextField').props.onChangeText('main')
  tree = render()
  assert.equal(button(tree).props.disabled, true)
  find(tree, 'TextField').props.onChangeText('feature-2')
  button(render()).props.onPress()
  assert.deepEqual(runs.at(-1), { kind: 'rename', name: 'feature-2' })

  sheet = 'create-from'
  render()
  option('main').props.onPress()
  find(render(), 'TextField').props.onChangeText('fix')
  button(render()).props.onPress()
  assert.deepEqual(runs.at(-1), { kind: 'create-from', name: 'fix', from: 'main' })
  hooks.dispose()
})

const sayWithValues =
  () =>
  (text, values = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''))

test('searching file contents asks the host for the checkout, ignores a stale answer and groups lines by file', async () => {
  const contentSearch = await import('../src/runtime/contentSearch.ts')
  const searchLimits = await import('../../../packages/shared/src/search/searchLimits.ts')
  const hooks = hookHarness()
  const requests = []
  const store = {
    language: 'en',
    invoke: (...args) => {
      const request = { args, ...deferred() }
      requests.push(request)
      return request.promise
    },
  }
  const { ExplorerContentSearch } = load('components/ExplorerContentSearch.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    '../runtime/contentSearch': contentSearch,
    '@ramu/shared/search/searchLimits': searchLimits,
    '../i18n': { useSay: sayWithValues },
  })
  const opened = []
  let query = 'todo'
  const render = () =>
    hooks.render(() =>
      ExplorerContentSearch({
        host: 'laptop',
        context: 'project:laptop:site',
        query,
        online: true,
        onOpen: (...args) => opened.push(args),
      }),
    )
  const match = (path, line, text) => ({
    repoId: 'r',
    path,
    line,
    column: 1,
    endColumn: 5,
    text,
    start: text.indexOf('TODO'),
    end: text.indexOf('TODO') + 4,
  })
  render()
  await new Promise((resolve) => setTimeout(resolve, 350))
  assert.equal(requests.length, 1, 'typing is debounced into one host search')
  assert.deepEqual(requests[0].args, [
    'laptop',
    'files.search',
    'project:laptop:site',
    { query: 'todo', caseSensitive: false, wholeWord: false, regex: false, include: '', exclude: '' },
  ])
  query = 'todo:'
  render()
  await new Promise((resolve) => setTimeout(resolve, 350))
  assert.equal(requests.length, 2)
  requests[1].resolve({
    matches: [
      match('src/a.ts', 3, '// TODO: one'),
      match('src/b.ts', 1, 'TODO: two'),
      match('src/a.ts', 9, 'x // TODO: three'),
    ],
    limited: false,
  })
  await settle()
  requests[0].resolve({ matches: [match('old.ts', 1, 'TODO stale')], limited: true })
  await settle()
  const list = render()
  const rows = list.props.data
  assert.deepEqual(
    rows.map((row) => (row.kind === 'file' ? `${row.path} (${row.count})` : row.match.line)),
    ['src/a.ts (2)', 3, 9, 'src/b.ts (1)', 1],
    'the newer answer wins and each file lists its own lines',
  )
  assert.ok(
    !nodes(list.props.ListHeaderComponent).some((node) => String(node.props?.children).startsWith('Showing the first')),
  )
  const line = list.props.renderItem({ item: rows[2] })
  assert.equal(line.props.accessibilityLabel, 'Line 9: x // TODO: three')
  line.props.onPress()
  assert.deepEqual(opened, [['r', 'src/a.ts', 9]])
  hooks.dispose()
})

// Copy with its values filled in, so a test reads the words a person sees.
const fillingSay = {
  useSay:
    () =>
    (text, values = {}) =>
      text.replace(/\{(\w+)\}/g, (_, key) => String(values[key])),
  ago: () => '2h',
}
const proxyUi = () => new Proxy({ tap() {} }, { get: (target, key) => (key in target ? target[key] : String(key)) })

for (const access of ['full', 'viewer']) {
  test(`test devices on the phone ${access === 'viewer' ? 'stay read-only on a view-only device' : 'turn on and stop a running device'}`, async () => {
    const hooks = hookHarness(),
      calls = []
    const store = {
      ...hostStore(
        {
          'testDevices.status': () => ({
            enabled: false,
            installed: true,
            setupCommand: 'npm install',
            ios: { ready: true, missing: [] },
            android: {
              ready: false,
              missing: [{ item: 'android-sdk', name: 'Android SDK', fix: 'Install Android Studio' }],
            },
            inUse: [{ taskId: 'thread-a', platform: 'ios', name: 'iPhone 17 · iOS 27.0', since: 0 }],
            waiting: [],
            models: { ios: [{ name: 'iPhone 17', kind: 'phone', systems: ['27.0'] }], android: [] },
            defaults: { ios: 'iPhone 17', android: null },
            keepWarm: false,
            maxRunning: null,
            slim: false,
          }),
        },
        calls,
      ),
      computers: [{ id: 'host', access }],
      chats: [{ computerId: 'host', taskId: 'thread-a', title: 'Check sign-up' }],
    }
    const { TestDeviceSettings } = load(
      'components/ComputerUseSettings.tsx',
      'ios',
      {
        react: hooks.react,
        '../runtime/store': { useStore: () => store },
        './SettingRows': { ToggleRow: 'ToggleRow', Hint: 'Hint' },
        './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
        './ui': proxyUi(),
        '@ramu/shared/testDevices': await import('../../../packages/shared/src/testDevices.ts'),
      },
      // The page reads the host again every few seconds while it is open; the test only needs its first read.
      { setInterval: () => 0, clearInterval: () => {} },
    )
    const render = () => hooks.render(() => TestDeviceSettings({ hostId: 'host' }))
    render()
    await settle()
    const tree = render()
    const toggle = find(tree, 'ToggleRow')
    const stops = nodes(tree).filter((node) => node.props?.onStop && !node.props.waiting)
    assert.equal(toggle.props.title, 'Let threads use test devices')
    assert.equal(toggle.props.help, 'Off')
    // The thread holding a device offers Stop, and each platform says what it still needs.
    assert.equal(stops.length, 1)
    assert.deepEqual(
      nodes(tree)
        .filter((node) => node.props?.title === 'Android emulator')
        .map((node) => node.props.value.missing[0].name),
      ['Android SDK'],
    )
    if (access === 'viewer') {
      assert.equal(toggle.props.disabled, true)
      assert.equal(stops[0].props.disabled, true)
      assert.equal(stops[0].props.detail, 'Check sign-up')
      hooks.dispose()
      return
    }
    toggle.props.onChange(true)
    await settle()
    assert.deepEqual(calls.slice(1), [['testDevices.setEnabled', true], ['testDevices.status']])
    calls.length = 0
    nodes(render())
      .find((node) => node.props?.onStop)
      .props.onStop()
    await settle()
    assert.deepEqual(calls, [['testDevices.stop', 'thread-a'], ['testDevices.status']])
    hooks.dispose()
  })
}

test('a test device becomes a starting point, or one is removed, only after confirming, where the host can', async () => {
  const hooks = hookHarness(),
    calls = [],
    alerts = []
  const ready = { ready: true, missing: [] }
  const held = (taskId, extra = {}) => ({ taskId, platform: 'ios', name: `${taskId} phone`, since: 0, ...extra })
  const store = {
    ...hostStore(
      {
        'testDevices.status': () => ({
          enabled: true,
          installed: true,
          ios: ready,
          android: ready,
          // The second is in no project, or on a host from before starting points.
          inUse: [held('shop', { canSave: true }), held('loose')],
          waiting: [],
          models: { ios: [], android: [] },
          defaults: { ios: null, android: null },
          startingPoints: [
            { projectId: 'p1', projectName: null, platform: 'android', name: 'Pixel', savedAt: 0, stale: 'gone' },
          ],
        }),
      },
      calls,
    ),
    computers: [{ id: 'host', access: 'owner' }],
    chats: [],
  }
  const { TestDeviceSettings } = load(
    'components/ComputerUseSettings.tsx',
    'ios',
    {
      react: hooks.react,
      'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
      '../runtime/store': { useStore: () => store },
      './SettingRows': { ToggleRow: 'ToggleRow', Hint: 'Hint' },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      './ui': proxyUi(),
      '@ramu/shared/testDevices': await import('../../../packages/shared/src/testDevices.ts'),
    },
    { setInterval: () => 0, clearInterval: () => {} },
  )
  const render = () => hooks.render(() => TestDeviceSettings({ hostId: 'host' }))
  render()
  await settle()
  calls.length = 0
  const rows = nodes(render()).filter((node) => node.props?.onStop)
  assert.deepEqual(
    rows.map((row) => !!row.props.onSave),
    [true, false],
  )
  rows[0].props.onSave()
  assert.deepEqual(calls, [])
  assert.match(alerts[0][1], /signed-in accounts/)
  alerts[0][2].find((button) => button.text === 'Save').onPress()
  await settle()
  assert.deepEqual(calls.splice(0), [['testDevices.saveStartingPoint', 'shop'], ['testDevices.status']])

  nodes(render())
    .find((node) => node.props?.title === 'Remove')
    .props.onPress()
  assert.deepEqual(calls, [])
  alerts[1][2].find((button) => button.text === 'Remove').onPress()
  await settle()
  assert.deepEqual(calls, [['testDevices.removeStartingPoint', 'p1', 'android'], ['testDevices.status']])
  hooks.dispose()
})

/** A host with no chat apps linked: a skill's sheet has no Where it works. */
const noChatApps = { useChatApps: () => [], WhereItWorks: 'WhereItWorks' }

test('managed skills on the phone pin a skill, and restore an earlier revision only after confirming', async () => {
  const skillControls = await import('../../../packages/shared/src/skillControls.ts')
  const hooks = hookHarness(),
    calls = [],
    alerts = []
  const skill = (revision, content) => ({
    id: 'sk1',
    name: 'deploy',
    description: 'Ships it',
    content,
    status: 'active',
    pinned: false,
    revision,
    updatedAt: 1,
    useCount: 3,
    lastUsedAt: 1,
  })
  const store = hostStore(
    {
      'learning.get': () => ({ skills: [skill(2, 'new steps')], jobs: [], running: false }),
      'learning.history': () => [skill(2, 'new steps'), skill(1, 'old steps')],
    },
    calls,
  )
  store.computers = [{ id: 'host', access: 'full', status: 'online' }]
  store.subscribe = () => () => {}
  store.catalogs = {
    host: [
      {
        provider: 'claude-code',
        models: [
          { provider: 'claude-code', id: 'claude-opus-5-5', name: 'Opus 5.5', efforts: ['high'], isDefault: true },
        ],
      },
    ],
  }
  const { ManagedSkills } = load('components/ManagedSkills.tsx', 'ios', {
    ...helperModules,
    react: hooks.react,
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    '@ramu/shared/pluginOrigin': realSharedModule('pluginOrigin'),
    '@ramu/shared/skillControls': skillControls,
    '../i18n': fillingSay,
    '../runtime/store': { useStore: () => store },
    '../runtime/toast': { showToast() {} },
    './SettingRows': { RowLabel: 'RowLabel' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './WhereItWorks': noChatApps,
    './ui': proxyUi(),
  })
  const render = () => hooks.render(() => ManagedSkills({ hostId: 'host', locked: false }))
  const openSkill = () =>
    nodes(render())
      .find((node) => node.type === 'Row' && find(node, 'RowLabel')?.props.title === 'deploy')
      .props.onPress()
  const options = () => nodes(render()).filter((node) => node.type === 'SheetOption')
  const option = (title) => options().find((node) => node.props.title === title)
  render()
  await settle()
  // A learned skill lists under Learned by Ramu, after the empty Your skills. The description is cut to two lines on
  // its own; the states stay whole beneath it.
  const row = () => nodes(render()).find((node) => node.type === 'RowLabel' && node.props.title === 'deploy')
  assert.equal(row().props.description, 'Ships it')
  assert.equal(row().props.help, 'Used 3 times, last 2h')
  openSkill()
  // How it runs as a helper comes first; an active skill offers Pin, Disable and Archive, not Unpin or Restore.
  assert.deepEqual(
    options().map((node) => node.props.title),
    ['Model', 'Effort', 'Only reads', 'Pin', 'Disable', 'Archive', 'History'],
  )
  assert.equal(option('Model').props.help, 'Inherit')
  // The model list is one level down: Inherit, then the host's models.
  option('Model').props.onPress()
  assert.deepEqual(
    options().map((node) => node.props.title),
    ['Inherit', 'Opus 5.5'],
  )
  calls.length = 0
  option('Opus 5.5').props.onPress()
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['skills.setHelper', 'sk1', { model: 'opus-5.5' }],
    ['learning.get'],
  ])
  openSkill()
  calls.length = 0
  option('Only reads').props.onPress()
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['skills.setHelper', 'sk1', { readOnly: true }],
    ['learning.get'],
  ])
  openSkill()
  calls.length = 0
  option('Pin').props.onPress()
  await settle()
  assert.deepEqual(calls, [['learning.control', 'sk1', 'pin'], ['learning.get']])

  openSkill()
  option('History').props.onPress()
  await settle()
  const restores = nodes(render()).filter((node) => node.type === 'Button' && node.props.title === 'Restore revision')
  assert.equal(restores.length, 1, 'the current revision cannot be restored over itself')
  calls.length = 0
  restores[0].props.onPress()
  assert.deepEqual(calls, [], 'nothing changes until the person confirms')
  const [, , buttons] = alerts.at(-1)
  buttons.find((button) => button.style === 'cancel').onPress?.()
  assert.deepEqual(calls, [])
  buttons.find((button) => button.style !== 'cancel').onPress()
  await settle()
  assert.deepEqual(calls, [['learning.revert', 'sk1', 1], ['learning.history', 'sk1'], ['learning.get']])
  hooks.dispose()
})

test('your own skill edits and removes after confirming; an installed one edits as a copy', async () => {
  const skillControls = await import('../../../packages/shared/src/skillControls.ts')
  const hooks = hookHarness(),
    calls = [],
    alerts = []
  const base = { status: 'active', pinned: true, revision: 3, updatedAt: 1, useCount: 0, lastUsedAt: null }
  const mine = {
    ...base,
    id: 'own',
    name: 'notes',
    description: 'Notes',
    content: 'Write notes',
    changedBy: 'user',
    sourceSessionId: '',
  }
  const pdf = {
    ...base,
    id: 'pdf',
    name: 'pdf',
    description: 'PDFs',
    content: 'Read PDFs',
    changedBy: 'user',
    sourceSessionId: '',
    installation: { source: 'anthropics/skills', skill: 'pdf', cliVersion: '1', markdown: '', files: {} },
  }
  const store = hostStore(
    {
      'learning.get': () => ({ skills: [mine, pdf], jobs: [], running: false }),
      'skills.fork': () => ({ ...pdf, id: 'copy', name: 'pdf-copy', installation: undefined, revision: 1 }),
    },
    calls,
  )
  store.computers = [{ id: 'host', access: 'full', status: 'online' }]
  store.subscribe = () => () => {}
  const { ManagedSkills } = load('components/ManagedSkills.tsx', 'ios', {
    ...helperModules,
    react: hooks.react,
    'react-native': { Alert: { alert: (...args) => alerts.push(args) } },
    '@ramu/shared/pluginOrigin': realSharedModule('pluginOrigin'),
    '@ramu/shared/skillControls': skillControls,
    '../i18n': fillingSay,
    '../runtime/store': { useStore: () => store },
    '../runtime/toast': { showToast() {}, showError() {} },
    './SettingRows': { RowLabel: 'RowLabel' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './WhereItWorks': noChatApps,
    './ui': proxyUi(),
  })
  const render = () => hooks.render(() => ManagedSkills({ hostId: 'host', locked: false }))
  const open = (title) =>
    nodes(render())
      .find((node) => node.type === 'Row' && find(node, 'RowLabel')?.props.title === title)
      .props.onPress()
  const titles = () =>
    nodes(render())
      .filter((node) => node.type === 'SheetOption')
      .map((node) => node.props.title)
  const option = (title) => nodes(render()).find((node) => node.type === 'SheetOption' && node.props.title === title)
  render()
  await settle()
  open('notes')
  assert.deepEqual(titles(), ['Model', 'Effort', 'Only reads', 'Edit', 'Turn off', 'History', 'Remove'])
  option('Edit').props.onPress()
  assert.equal(find(render(), 'SkillEditor').props.draft.id, 'own', 'Edit opens the editor on the skill')
  assert.equal(find(render(), 'SkillEditor').props.draft.revision, 3, 'an edit keeps the revision it started from')
  open('notes')
  calls.length = 0
  option('Remove').props.onPress()
  assert.deepEqual(calls, [], 'nothing is removed until the person confirms')
  alerts
    .at(-1)[2]
    .find((button) => button.style === 'destructive')
    .onPress()
  await settle()
  assert.deepEqual(calls, [['skills.remove', 'own'], ['learning.get']])
  open('pdf')
  assert.deepEqual(titles(), ['Model', 'Effort', 'Only reads', 'Edit a copy', 'Turn off', 'Remove'])
  calls.length = 0
  option('Edit a copy').props.onPress()
  await settle()
  assert.deepEqual(calls[0], ['skills.fork', 'pdf'])
  assert.equal(find(render(), 'SkillEditor').props.draft.id, 'copy', 'the copy, not the original, opens to edit')
  hooks.dispose()
})

test('a server’s Where it works on the phone keeps it to chosen chat apps', async () => {
  const hooks = hookHarness(),
    calls = []
  const store = hostStore(
    {
      'channels.list': () => ({
        canAdminister: true,
        channels: [
          { id: 'wa', kind: 'whatsapp', account: '+62 811', canAsk: [] },
          { id: 'tg', kind: 'telegram', account: '@ramu_bot', canAsk: [] },
          { id: 'waiting', kind: 'whatsapp', account: '', canAsk: [] },
        ],
      }),
    },
    calls,
  )
  const chatAppTools = load('../../../packages/shared/src/chatAppTools.ts', 'ios', {
    './types/channels': { CHANNEL_APP_NAMES: { whatsapp: 'WhatsApp', telegram: 'Telegram' } },
  })
  const { useChatApps, WhereItWorks } = load('components/WhereItWorks.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/chatAppTools': chatAppTools,
    '../i18n': fillingSay,
    '../runtime/store': { useStore: () => store },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './ui': proxyUi(),
  })
  const changes = []
  const view = (props) =>
    hooks.render(() =>
      WhereItWorks({
        chatApps: useChatApps('host'),
        disabled: false,
        onPlace: (place) => changes.push(['place', place]),
        onChatApp: (id, on) => changes.push(['app', id, on]),
        server: true,
        ...props,
      }),
    )
  view({ place: '', chosen: [] })
  await settle()
  const options = (props) => nodes(view(props)).filter((node) => node.type === 'SheetOption')
  // A number still waiting for its code is no place to use a server yet.
  const everywhere = options({ place: '', chosen: [] })
  assert.deepEqual(
    everywhere.map((node) => node.props.title),
    ['Everywhere', 'Only in chat apps', 'WhatsApp', 'Telegram'],
  )
  assert.equal(everywhere[2].props.disabled, true, 'a server every thread has is in every chat app already')
  everywhere.find((node) => node.props.title === 'Only in chat apps').props.onPress()
  const kept = options({ place: 'chat-apps', chosen: ['wa'] })
  assert.equal(kept.find((node) => node.props.title === 'WhatsApp').props.disabled, true, 'one chat app stays chosen')
  kept.find((node) => node.props.title === 'Telegram').props.onPress()
  assert.deepEqual(changes, [
    ['place', 'chat-apps'],
    ['app', 'tg', true],
  ])
  assert.deepEqual(calls, [['channels.list']])
  hooks.dispose()
})

test('a person on the phone gets a level and servers, and a tool that always asks cannot be let through', async () => {
  const hooks = hookHarness(),
    calls = []
  const person = {
    id: 'p1',
    called: 'Dina',
    access: 'can-ask',
    accounts: [{ kind: 'whatsapp', name: 'Dina' }],
    servers: [{ id: 'house', use: 'ask', careful: true, tools: {} }],
    repositories: ['shop'],
  }
  const choices = [
    { id: 'house', name: 'House', tools: [{ name: 'light' }, { name: 'erase', always: true }] },
    { id: 'music', name: 'Music', tools: [] },
    { id: 'old', name: 'Old', tools: [], off: true },
  ]
  const store = {
    selected: 'h',
    invoke: async (_host, ...call) => (calls.push(call), call[0] === 'channels.person.servers' ? choices : {}),
  }
  const { default: ChatPerson } = load('app/chat-person.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useLocalSearchParams: () => ({ host: 'h', id: 'p1' }) },
    '@ramu/shared/personTools': sharedModule('personTools'),
    '@ramu/shared/types': { CHANNEL_APP_NAMES: { whatsapp: 'WhatsApp' } },
    '@ramu/shared/chatRepositories': sharedModule('chatRepositories'),
    '../components/RepositoryPicks': { RepositoryPicks: 'RepositoryPicks' },
    '../components/LoadingLine': { LoadingLine: 'LoadingLine' },
    '../components/Screen': {
      ActionError: 'ActionError',
      Header: 'Header',
      LargeTitle: 'LargeTitle',
      PageScrollView: 'PageScrollView',
      Screen: 'Screen',
      useScrolledUnderBar: () => ({}),
    },
    '../components/SettingRows': { ChoiceRow: 'ChoiceRow', Hint: 'Hint', ToggleRow: 'ToggleRow' },
    '../components/ui': proxyUi(),
    '../components/HostUnreachable': { useHostConnecting: () => false },
    '../i18n': fillingSay,
    '../runtime/store': {
      useStore: () => store,
    },
    '../runtime/useHostChanges': { useHostChanges() {} },
    '../runtime/usePeople': {
      usePeople: () => ({
        people: { people: [person], repositories: { choices: [{ id: 'shop', name: 'Shop' }], groups: {} } },
        error: null,
        online: true,
        put() {},
      }),
    },
  })
  const screen = () => nodes(hooks.render(() => ChatPerson()))
  screen()
  await settle()
  const shown = screen()
  const access = shown.find((node) => node.props.title === 'Access')
  assert.deepEqual(
    Array.from(access.props.options, ({ label }) => label),
    ['No access', 'Can ask', 'Can ask and use tools'],
  )
  assert.equal(access.props.value, 'use-tools')
  const add = shown.find((node) => node.props.title === 'Add an MCP server')
  assert.deepEqual(
    Array.from(add.props.options, ({ value }) => value),
    ['music'],
    'one they have, or one that is off, is not offered',
  )
  add.props.onChange('music')
  await settle()
  access.props.onChange('none')
  await settle()
  const picks = shown.find((node) => node.type === 'RepositoryPicks')
  assert.deepEqual(Array.from(picks.props.picked), ['shop'])
  picks.props.onChange('shop', false)
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls.slice(1))), [
    ['channels.person.server', 'p1', 'music', { use: 'ask' }],
    ['channels.person.update', 'p1', { access: 'none' }],
    ['channels.repository', { person: 'p1' }, 'shop', false],
  ])
  // The server's own card keeps whether its tools are open, so it is drawn with state of its own.
  const server = shown.find((node) => node.props.server && node.props.choice)
  const card = hookHarness()
  Object.assign(hooks.react, card.react)
  const drawn = () => nodes(card.render(() => server.type(server.props)))
  assert.equal(
    drawn().some((node) => node.props.title === 'erase'),
    false,
  )
  drawn()
    .find((node) => node.props.title === 'Tools')
    .props.onPress()
  const tool = (name) => drawn().find((node) => node.props.title === name).props
  assert.deepEqual([tool('erase').value, tool('erase').disabled], ['ask', true])
  assert.equal(tool('light').disabled, false)
  tool('light').onChange('free')
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), [
    'channels.person.server',
    'p1',
    'house',
    { tool: { name: 'light', use: 'free' } },
  ])
  await settle()
  card.dispose()
  hooks.dispose()
})

test('Chat apps on the phone gives each app a row with its state, and sets one up only where the host allows it', async () => {
  const channel = {
    id: 'tg',
    kind: 'telegram',
    account: '@ramu_bot',
    owner: { id: 'me', name: 'Me' },
    canAsk: [],
    groups: [],
    ignored: [],
    state: 'error',
    error: 'Telegram could not be reached.',
    qr: null,
  }
  const rowsOf = (canAdminister, change = {}) => {
    const hooks = hookHarness(),
      calls = [],
      pushed = []
    const { ChatApps } = load('components/ChatApps.tsx', 'ios', {
      react: hooks.react,
      'expo-router': { useRouter: () => ({ push: (to) => pushed.push(to) }) },
      '@ramu/shared/chatAppSetup': sharedModule('chatAppSetup'),
      '@ramu/shared/chatAppTools': { chatAppName: () => 'Telegram' },
      '@ramu/shared/brands': { brandOf: (name) => name },
      '@ramu/shared/devicePermissions': { administerRefusal: () => 'Change it on the host.' },
      '@ramu/shared/types': {
        CHANNEL_KINDS: ['telegram', 'slack'],
        CHANNEL_APP_NAMES: { telegram: 'Telegram', slack: 'Slack' },
      },
      '../i18n': fillingSay,
      '../runtime/store': {
        useStore: () => ({ invoke: async (_host, ...call) => (calls.push(call), channel) }),
      },
      '../runtime/useChannels': {
        useChannels: () => ({
          summary: { canAdminister, channels: [{ ...channel, ...change }] },
          error: null,
          online: true,
          put() {},
        }),
      },
      './ListRow': { GroupRow: 'GroupRow' },
      './Logos': { BrandIcon: 'BrandIcon' },
      './SettingHighlight': { SettingHighlight: 'SettingHighlight' },
      './SettingRows': { Hint: 'Hint' },
      './LoadingLine': { LoadingLine: 'LoadingLine' },
      './VoiceNotes': { VoiceNotes: 'VoiceNotes' },
      './ui': proxyUi(),
    })
    const shown = nodes(hooks.render(() => ChatApps({ hostId: 'h' })))
    const rows = shown
      .filter((node) => typeof node.type === 'function' && node.props.kind)
      .map((node) => node.type(node.props))
    return { rows, calls, pushed }
  }
  const { rows, calls, pushed } = rowsOf(true)
  assert.equal(rows[0].props.detail, 'Not connected. Telegram could not be reached.\nOnly you can write to it.')
  rows[0].props.action.props.onPress()
  assert.deepEqual(calls, [['channels.retry', 'tg']])
  rows[0].props.onPress()
  assert.deepEqual(JSON.parse(JSON.stringify(pushed)), [
    { pathname: '/chat-app', params: { host: 'h', kind: 'telegram', id: 'tg' } },
  ])
  assert.equal(rows[1].props.detail, 'An app in your Slack workspace')
  assert.equal(rows[1].props.action.props.title, 'Set up')
  const viewer = rowsOf(false, { needsToken: true, error: 'refused' }).rows
  assert.equal(viewer[0].props.action, undefined, 'a new token is the host’s to take')
  assert.ok(viewer[0].props.onPress, 'its settings can still be read')
  assert.equal(viewer[1].props.onPress, undefined)
  assert.equal(viewer[1].props.action, undefined)
})

test('Voice notes on the phone turns on, shows the download, and removes it only after asking', async () => {
  const calls = [],
    alerts = []
  const shown = (status, canAdminister = true) => {
    const hooks = hookHarness()
    const { VoiceNotes } = load('components/VoiceNotes.tsx', 'ios', {
      react: hooks.react,
      'react-native': { Alert: { alert: (...alert) => alerts.push(alert) }, View: 'View' },
      '@ramu/shared/voiceNotes': sharedModule('voiceNotes'),
      '../i18n': fillingSay,
      '../runtime/feedback': { failed() {} },
      '../runtime/store': { useStore: () => ({ invoke: async (_host, ...call) => void calls.push(call) }) },
      './SettingRows': { ChoiceRow: 'ChoiceRow', ToggleRow: 'ToggleRow' },
      './ui': proxyUi(),
    })
    const all = nodes(
      hooks.render(() =>
        VoiceNotes({
          hostId: 'h',
          canAdminister,
          status: { on: true, state: 'ready', total: 577_000_000, language: 'auto', ...status },
        }),
      ),
    )
    return {
      toggle: all.find((node) => node.type === 'ToggleRow').props,
      language: all.find((node) => node.type === 'ChoiceRow')?.props,
      button: all.find((node) => node.props?.onPress)?.props,
    }
  }
  const off = shown({ on: false, state: 'missing' })
  assert.match(off.toggle.help, /Turning it on downloads 577 MB once\.$/)
  assert.equal(off.language, undefined)
  assert.equal(off.button, undefined)
  off.toggle.onChange(true)
  assert.match(shown({ state: 'downloading', received: 120_400_000 }).toggle.help, /Downloading, 120 of 577 MB$/)
  assert.equal(shown({ state: 'missing', error: 'It stopped.' }).button.title, 'Try again')
  const ready = shown({})
  ready.language.onChange('id')
  ready.button.onPress()
  await settle()
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ['channels.voiceNotes', { on: true }],
    ['channels.voiceNotes', { language: 'id' }],
  ])
  alerts[0][2][1].onPress()
  assert.deepEqual(calls.at(-1), ['channels.voiceNotes.remove'])
  assert.equal(shown({}, false).toggle.disabled, true)
})

test('managed skills stay off a view-only device, which may not read the learning library', async () => {
  const hooks = hookHarness(),
    calls = []
  const store = { ...hostStore({}, calls), computers: [{ id: 'host', access: 'viewer' }] }
  const { ManagedSkills } = load('components/ManagedSkills.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': { useStore: () => store },
    './WhereItWorks': noChatApps,
    './ui': proxyUi(),
  })
  assert.equal(
    hooks.render(() => ManagedSkills({ hostId: 'host', locked: false })),
    null,
  )
  await settle()
  assert.deepEqual(calls, [])
  hooks.dispose()
})

test('the provider list shows every provider with the last one on locked, and only reported ones before settings load', () => {
  const { providerRows } = load('components/ProviderCompatibility.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ language: 'en' }) },
    '../runtime/settingsModel': settingsModel,
    '@ramu/shared/providers/providers': { providerName: (id) => id },
    './SettingRows': { Hint: 'Hint' },
    './ui': proxyUi(),
  })
  const providers = ['claude-code', 'codex', 'opencode', 'cursor', 'antigravity']
  const values = Object.fromEntries(
    providers.filter((provider) => provider !== 'codex').map((p) => [`providerBinaries.${p}.enabled`, false]),
  )
  const settings = {
    state: {
      status: 'ready',
      settings: providers.flatMap((p) => [
        { path: `providerBinaries.${p}.binary` },
        { path: `providerBinaries.${p}.enabled` },
      ]),
    },
    read: (path) => values[path],
  }
  const statuses = [
    { provider: 'codex', installed: true, enabled: true, version: '1.2' },
    { provider: 'cursor', installed: false, enabled: false },
  ]
  // Turned-off providers stay listed so they can come back on; the only one on cannot be switched off.
  assert.deepEqual(JSON.parse(JSON.stringify(providerRows(settings, statuses))), {
    known: true,
    rows: [
      { provider: 'claude-code', enabled: false, locked: false },
      { provider: 'codex', enabled: true, locked: true },
      { provider: 'opencode', enabled: false, locked: false },
      { provider: 'cursor', enabled: false, locked: false },
      { provider: 'antigravity', enabled: false, locked: false },
    ],
  })
  assert.deepEqual(
    JSON.parse(JSON.stringify(providerRows({ state: { status: 'loading' }, read: () => undefined }, statuses))),
    {
      known: false,
      rows: [{ provider: 'codex', enabled: true, locked: false }],
    },
  )
})

for (const selected of [true, false]) {
  test(`the default browser profile ${selected ? 'lists the host browser’s profiles' : 'offers the built-in profiles when a desktop browser is in use'}`, async () => {
    const hooks = hookHarness(),
      calls = [],
      saved = []
    const store = hostStore(
      {
        'hostBrowser.status': () => ({ available: true, engine: 'auto', selected, viewable: true }),
        'hostBrowser.profiles': () => ({
          profiles: [
            { id: 'default', name: 'Default', builtin: true },
            { id: 'work', name: 'Work', builtin: false },
          ],
        }),
      },
      calls,
    )
    const { BrowserDefaultProfile } = load('components/BrowserDefaultProfile.tsx', 'ios', {
      react: hooks.react,
      '../i18n': fillingSay,
      '../runtime/store': { useStore: () => store },
      './SettingRows': { ChoiceRow: 'ChoiceRow' },
      './ui': proxyUi(),
    })
    const host = {
      computerId: 'host',
      state: { status: 'ready', settings: [{ path: 'agentBrowser.defaultProfileId' }] },
      read: () => 'gone',
      set: (...args) => saved.push(args),
    }
    const render = () => hooks.render(() => BrowserDefaultProfile({ host, locked: false }))
    render()
    await settle()
    const row = find(render(), 'ChoiceRow')
    // The saved profile stays visible even when the host no longer has it.
    assert.deepEqual(
      Array.from(row.props.options, (option) => option.value),
      selected ? ['default', 'work', 'gone'] : ['default', 'temporary', 'gone'],
    )
    assert.equal(row.props.options.at(-1).label, 'Unavailable profile (gone)')
    assert.equal(
      calls.some(([method]) => method === 'hostBrowser.profiles'),
      selected,
    )
    row.props.onChange('default')
    assert.deepEqual(saved, [['agentBrowser.defaultProfileId', 'default']])
    hooks.dispose()
  })
}

test('servers are read often only while listed, and never by a view-only device', async () => {
  const hooks = hookHarness()
  const calls = []
  const { useThreadServers, pollEvery } = load(
    'runtime/useThreadServers.ts',
    'ios',
    {
      react: hooks.react,
      '@ramu/shared/servers': servers,
      './store': {
        useStore: () => ({
          computers: [{ id: 'a', name: 'Host A', access: 'viewer' }],
          isOnline: () => true,
          invoke: async (...args) => {
            calls.push(args)
            return []
          },
        }),
      },
    },
    { setTimeout: () => 1, clearTimeout() {} },
  )
  assert.equal(pollEvery(true, false), 3000)
  assert.equal(pollEvery(false, true), 20_000)
  assert.equal(pollEvery(false, false), 60_000)
  const read = () => hooks.render(() => useThreadServers({ id: 'a:task', taskId: 'task', computerId: 'a' }, true, ''))
  read()
  await settle()
  assert.equal(read().servers.length, 0)
  assert.equal(calls.length, 0)
  hooks.dispose()
})

test('every pull request row opens in full on the phone, a repository in no project included, and offline rows stay', async () => {
  const pullRequests = await import('../../../packages/shared/src/pullRequests.ts')
  const access = await import('../../../packages/shared/src/pullRequestAccess.ts')
  const list = await import('../src/runtime/pullRequestList.ts')
  const hooks = hookHarness()
  const pushed = []
  const pr = (number, extra = {}) => ({
    number,
    title: `Change ${number}`,
    url: `https://github.com/Lionparcel/hydra/pull/${number}`,
    state: 'open',
    draft: false,
    author: 'someone',
    updatedAt: 1,
    group: 'review',
    checks: 'failure',
    ...extra,
  })
  const repos = [
    {
      projectId: 'outside:Lionparcel/hydra',
      projectName: 'Lionparcel',
      repoId: 'outside:Lionparcel/hydra',
      repoName: 'hydra',
      availability: 'ready',
      viewer: 'me',
      pullRequests: [pr(15250)],
      local: {},
      outside: true,
    },
    {
      projectId: 'p1',
      projectName: 'ai-brain',
      repoId: 'r1',
      repoName: 'ai-brain-web',
      availability: 'signed-out',
      viewer: null,
      pullRequests: [],
      local: {},
    },
  ]
  let status = 'online'
  const writes = writesShown()
  const { PullRequestList: Pulls } = load('components/PullRequestList.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/pullRequests': pullRequests,
    '@ramu/shared/pullRequestCategories': sharedModule('pullRequestCategories'),
    '@ramu/shared/pullRequestAccess': access,
    '@ramu/shared/pullRequestViews': sharedModule('pullRequestViews'),
    '@ramu/shared/pullRequestStacks': sharedModule('pullRequestStacks'),
    '../runtime/pullRequestList': list,
    '@ramu/shared/shownWrites': writes.shared,
    '../runtime/shownWrites': writes.runtime,
    '../runtime/readRows': { useReadRows: () => [], listsWithReads: (lists) => lists },
    '@ramu/shared/pullRequestPages': sharedModule('pullRequestPages'),
    '../runtime/pullRequestPages': {
      usePullRequestPages: (lists) => ({ repositories: lists, loading: false, error: null, loadMore: async () => {} }),
    },
    './LoadMoreRow': { LoadMoreRow: 'LoadMoreRow' },
    '../runtime/pullRequestCopy': {
      pullRequestCopy: {
        read: (_host, _method, closed) => (closed ? undefined : repos),
        savedAt: () => 1_000,
        keep() {},
      },
    },
    '../runtime/identities': {
      useIdentityView: () => ({ choices: [], only: null, toggle() {}, shows: () => true }),
    },
    '../runtime/store': {
      useStore: () => ({
        language: 'en',
        selected: 'a',
        computers: [{ id: 'a', name: 'Host', status }],
        drafts: {},
        invoke: async () => repos,
        resolveChat: () => 'chat',
      }),
    },
    'expo-router': {
      useRouter: () => ({ push: (route) => pushed.push(route) }),
      useLocalSearchParams: () => ({}),
      useFocusEffect() {},
    },
    'expo-clipboard': { setStringAsync: async () => {} },
    './ui': new Proxy({ tap() {} }, { get: (target, key) => (key in target ? target[key] : String(key)) }),
    './Overlays': { useTabActions: () => null },
    './PullRequestViewsSheet': {
      PullRequestViewsSheet: 'PullRequestViewsSheet',
      usePullRequestViews: () => ({ views: [], setViews() {} }),
    },
  })
  const render = () => hooks.render(() => Pulls({}))
  // The list mounts only the rows near the screen; the search, chips and notices sit in its header.
  const listOf = (tree) => find(tree, 'PageLegendList')
  const rowsOf = (tree) => {
    const list = listOf(tree)
    return list.props.data
      .filter((item) => item.kind === 'row')
      .map((item, index) => find(list.props.renderItem({ item, index }), 'PullRequestListRow'))
  }
  const header = (tree) => listOf(tree).props.ListHeaderComponent
  const row = rowsOf(render())[0]
  assert.equal(row.props.row.outside, true)
  row.props.onOpen()
  assert.deepEqual(JSON.parse(JSON.stringify(pushed)), [
    {
      pathname: '/pull-request',
      params: {
        computer: 'a',
        project: 'outside:Lionparcel/hydra',
        repoId: 'outside:Lionparcel/hydra',
        url: 'https://github.com/Lionparcel/hydra/pull/15250',
      },
    },
  ])
  // GitHub is one choice in the row's long-press menu, never what a tap does.
  row.props.onMenu()
  const options = nodes(render())
    .filter((node) => node.type === 'SheetOption')
    .map((node) => node.props.title)
  assert.ok(options.includes('Open on GitHub'), 'Open on GitHub is in the long-press menu')
  // The sign-in notice is one per host and service, handed to the notices above the list.
  const notices = find(header(render()), 'PullRequestListNotices')
  assert.deepEqual([...notices.props.repos.map((entry) => entry.repoName)], ['ai-brain-web'])
  // All open lists the review asked of you first, under Needs you with its count, matching desktop.
  assert.deepEqual(
    { ...listOf(render()).props.data[0] },
    {
      kind: 'section',
      key: 'needs-you',
      label: 'Needs you',
      count: 1,
    },
  )
  // Customize sheet is reachable from the chip bar and updates grouping and display preferences.
  const customizeChip = nodes(header(render())).find((node) => node.type === 'Chip' && node.props.label === 'Customize')
  assert.ok(customizeChip, 'Customize chip is shown in the filter strip')
  customizeChip.props.onPress()
  const byRepo = nodes(render()).find((node) => node.type === 'SheetOption' && node.props.title === 'By repository')
  assert.ok(byRepo, 'Customize sheet offers grouping by repository')
  byRepo.props.onPress()
  assert.equal(listOf(render()).props.data[0].label, 'Lionparcel / hydra')
  const reset = nodes(render()).find((node) => node.type === 'Button' && node.props.title === 'Reset')
  assert.ok(reset, 'Customize sheet offers Reset when customized')
  reset.props.onPress()
  assert.equal(listOf(render()).props.data[0].key, 'needs-you')
  // The filter offers the desktop's four tabs, each with what needs you first.
  const filterOptions = () => {
    const sheet = nodes(render()).find((node) => node.type === 'Sheet' && node.props.title === 'Filter')
    return nodes(sheet).filter((node) => node.type === 'SheetOption')
  }
  assert.deepEqual(
    filterOptions().map((node) => node.props.title),
    ['All open', 'Yours', 'To review', 'Closed'],
  )
  const choose = (title) =>
    filterOptions()
      .find((node) => node.props.title === title)
      .props.onPress()
  choose('To review')
  assert.deepEqual([...listOf(render()).props.data.map((item) => item.key ?? item.kind)], ['needs-you', 'row'])
  choose('All open')
  // Full-screen PageLegendList uses automatic insets and omits flexGrow so short lists never overscroll on iOS.
  assert.equal(listOf(render()).props.contentContainerStyle.flexGrow, undefined)
  assert.ok(listOf(render()).props.contentContainerStyle.paddingBottom > 0)
  assert.equal(typeof listOf(render()).props.refreshControl.props.onRefresh, 'function')
  // Offline, the kept rows stay and are marked, the line says since when, the sign-in still to do stays above it, and
  // there is nothing to pull to refresh.
  assert.equal(rowsOf(render())[0].props.offline, false)
  status = 'offline'
  const offline = render()
  assert.deepEqual(
    [...rowsOf(offline)].map((each) => each.props.offline),
    [true],
  )
  const line = find(header(offline), 'OfflineHostsLine')
  assert.deepEqual([...line.props.away], ['a'])
  assert.deepEqual({ ...line.props.saved('a') }, { at: 1_000 })
  assert.equal(line.props.saved('b'), null)
  assert.equal(find(header(offline), 'PullRequestListNotices').props.repos.length, 1)
  assert.equal(listOf(offline).props.refreshControl, undefined)
  hooks.dispose()
})

/** The phone's pull request screen on a host the test changes as it goes. */
async function pullRequestScreen(given = {}) {
  const hooks = hookHarness()
  const pullRequests = await import('../../../packages/shared/src/pullRequests.ts')
  const draftRuntime = await import('../src/runtime/pullRequestReviewDraft.ts')
  const roles = await import('../../../packages/shared/src/pullRequestRoles.ts')
  const forgeLinks = {
    diffAnchorFile: () => null,
    forgeRepoOf: () => ({ host: 'github.com', repo: 'org/ramu' }),
    parseForgeLink: () => null,
    sameForgeRepo: () => true,
  }
  const readiness = {
    OUTSIDE_REVIEW_NOTE: '',
    READINESS_ACTION: {
      merge: 'Merge…',
      'fix-checks': 'Fix failing checks',
      'resolve-conflicts': 'Resolve conflicts',
      'update-branch': 'Update branch',
      'address-comments': 'Address review comments',
      'mark-ready': 'Ready for review',
      review: 'Review with agent',
    },
    readinessStep: (step, outside) => (outside ? 'none' : step),
    reviewersToAskAgain: () => [],
  }
  const support = { supportsPullRequest: () => true, canWithdrawReview: () => false, threadStatusChoices: () => [] }
  const calls = []
  const drafts = {}
  const host = { online: true, role: 'owner', headCommit: undefined, files: null }
  const prSummary = {
    number: 77,
    title: 'Add mobile review shortcut',
    url: 'https://github.com/org/ramu/pull/77',
    state: 'open',
    draft: false,
    baseBranch: 'main',
    headBranch: 'feat/review',
    author: 'bo',
    fork: false,
    reviewDecision: null,
    checks: 'success',
    mergeable: 'clean',
    openThreads: 0,
    requestedReviewers: ['me'],
    group: 'review',
    updatedAt: 1000,
  }
  const keptList = { service: 'github', pullRequests: [prSummary], threads: {} }
  const writes = writesShown()
  const PullRequestScreen = load(
    'app/chat/[id]/pull-request.tsx',
    'ios',
    {
      react: hooks.react,
      '@ramu/shared/shownWrites': writes.shared,
      '../../../runtime/shownWrites': writes.runtime,
      '../../../runtime/readRows': { readRows: { add: () => {} } },
      '@ramu/shared/pullRequests': pullRequests,
      '@ramu/shared/pullRequestRoles': roles,
      '@ramu/shared/pullRequestState': sharedModule('pullRequestState'),
      '@ramu/shared/pullRequestOpening': await import('../../../packages/shared/src/pullRequestOpening.ts'),
      '@ramu/shared/throughDrops': await import('../../../packages/shared/src/throughDrops.ts'),
      '@ramu/shared/systemErrors': await import('../../../packages/shared/src/systemErrors.ts'),
      '@ramu/shared/pullRequestAccess': await import('../../../packages/shared/src/pullRequestAccess.ts'),
      '../../../runtime/readPullRequest': await import('../src/runtime/readPullRequest.ts'),
      '../../../components/PullRequestOpening': {
        PullRequestOpeningCard: 'PullRequestOpeningCard',
        linkedTitle: () => undefined,
      },
      '@ramu/shared/pullRequestAnswers': sharedModule('pullRequestAnswers'),
      '@ramu/shared/pullRequestReadiness': readiness,
      '@ramu/shared/pullRequestSupport': support,
      '@ramu/shared/forgeLinks': forgeLinks,
      '@ramu/shared/forgeHosts': sharedModule('forgeHosts'),
      '@ramu/shared/brands': { forgeBrand: () => 'github' },
      '@ramu/shared/workspace/hostFolders': {
        cloneFolderName: () => 'ramu',
        cloneProgressText: () => '',
        folderName: () => 'ramu',
        freeFolderName: (n) => n,
      },
      '../../../runtime/pullRequestReviewDraft': draftRuntime,
      '../../../runtime/pullRequestFilesRead': await import('../src/runtime/pullRequestFilesRead.ts'),
      '@ramu/shared/review/carryComments': sharedModule('review/carryComments'),
      '../../../runtime/pullRequestHosts': { pullRequestHostChoices: () => [] },
      '../../../runtime/pullRequestCopy': {
        pullRequestCopy: {
          read: (_c, method) =>
            method === 'forge.pullRequests' ? keptList : method === 'forge.reviewThreads' ? host.threads : undefined,
          keep() {},
        },
      },
      '../../../runtime/viewerAccess': { canWriteHost: (pc) => pc?.role !== 'viewer' },
      '../../../runtime/store': {
        useChat: () => null,
        useStore: () => ({
          language: 'en',
          computers: [{ id: 'a', name: 'Mac', status: host.online ? 'online' : 'offline', role: host.role }],
          drafts,
          defaults: {},
          isOnline: () => host.online,
          setDraft: (k, v) => {
            drafts[k] = v
          },
          subscribe: () => () => {},
          select() {},
          refresh: async () => {},
          resolveChat: () => 'chat',
          invoke: async (_host, method, ...args) => {
            calls.push([method, ...args])
            if (host.answers?.[method]) return host.answers[method]()
            if (method === 'forge.pullRequests')
              return { ...keptList, pullRequests: [{ ...prSummary, headCommit: host.headCommit }] }
            if (method === 'forge.reviewThreads') return host.threads ?? null
            if (method === 'forge.pullRequestFiles') return host.files
            if (method === 'forge.newCommits') return 2
            return null
          },
        }),
      },
      'expo-router': {
        useRouter: () => ({ push() {}, replace() {}, setParams() {} }),
        useLocalSearchParams: () => ({
          computer: 'a',
          project: 'p1',
          repoId: 'r1',
          url: prSummary.url,
        }),
      },
      '../../../components/ui': new Proxy(
        { tap() {} },
        { get: (target, key) => (key in target ? target[key] : String(key)) },
      ),
      '../../../components/Markdown': { ReferenceContext: { Provider: 'ReferenceProvider' } },
      '../../../components/useClone': {
        useClone: () => ({ running: false, progress: null, run: async () => '', cancel() {} }),
      },
      '../../../runtime/folderPick': { pickFolder: async () => null },
      '../../../runtime/cloneRepository': { repositoryCloneUrl: () => '' },
      '../../../runtime/pullRequestThread': { openPullRequestThread: async () => 't1' },
      '../../../runtime/feedback': { copyText: async () => {}, openLink: async () => {}, shareContent: async () => {} },
      '../../../components/confirmDone': { confirmDone: async () => null },
      '../../../components/PullRequestOverview': {
        ACTION_BAR_SPACE: 64,
        PullRequestActionBar: 'PullRequestActionBar',
        PullRequestHeadline: 'PullRequestHeadline',
        PullRequestNote: 'PullRequestNote',
        PullRequestReadinessCard: 'PullRequestReadinessCard',
        PullRequestWorkRow: 'PullRequestWorkRow',
      },
      '../../../components/PullRequestReview': {
        FinishReviewSheet: 'FinishReviewSheet',
        LineCommentComposer: 'LineCommentComposer',
      },
      '../../../runtime/viewedFiles': { useViewedFiles: () => ({ viewedMarks: new Set(), markViewed: () => {} }) },
      '../../../components/MergeWaitNotice': {
        useMergeWait: () => ({ holds: false, wait: null }),
        useChecksRerun: () => ({ rerun: null }),
        MergeWaitNotice: 'MergeWaitNotice',
      },
      '@ramu/shared/review/viewed': { viewedKey: (file) => file.path },
      ...given,
    },
    { setInterval: () => 0, clearInterval() {} },
  ).default
  return {
    hooks,
    host,
    calls,
    drafts,
    draftRuntime,
    prSummary,
    keptList,
    render: () => hooks.render(() => PullRequestScreen()),
  }
}

test('Resolve conflicts on the phone runs once, then names the thread it went to and opens it', async () => {
  const { hooks, calls, prSummary, keptList, render } = await pullRequestScreen()
  Object.assign(prSummary, { mergeable: 'conflicts', group: 'mine', requestedReviewers: [] })
  const primary = () => find(render(), 'PullRequestActionBar').props.primary
  assert.equal(primary().title, 'Resolve conflicts')
  primary().onPress()
  assert.equal(primary().title, 'Merging main in…')
  primary().onPress()
  await new Promise((resolve) => setTimeout(resolve))
  assert.equal(calls.filter(([method]) => method === 'forge.updateBranch').length, 1)
  keptList.resolving = { [prSummary.url]: { taskId: 'lists', title: 'Lists' } }
  hooks.dispose()

  const after = await pullRequestScreen()
  Object.assign(after.prSummary, { mergeable: 'conflicts', group: 'mine', requestedReviewers: [] })
  after.keptList.resolving = keptList.resolving
  const shown = find(after.render(), 'PullRequestActionBar').props.primary
  assert.equal(shown.title, 'Resolving in Lists')
  shown.onPress()
  assert.equal(after.calls.filter(([method]) => method === 'forge.updateBranch').length, 0)
  after.hooks.dispose()
})

test('the phone loads a pull request its old kept list lacks, and says not found only once the service has none', async () => {
  const { hooks, host, prSummary, keptList, render } = await pullRequestScreen()
  const row = { ...prSummary, state: 'merged' }
  keptList.pullRequests = []
  let answer
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  host.answers = {
    'forge.pullRequests': async () => ({ ...keptList, availability: 'ready' }),
    'forge.pullRequestByUrl': () => new Promise((resolve) => (answer = resolve)),
  }
  const opening = () => find(render(), 'PullRequestOpeningCard')?.props.opening.kind
  assert.equal(opening(), 'loading')
  await settle()
  assert.equal(opening(), 'loading')
  answer({ ...keptList, availability: 'ready', pullRequests: [row] })
  await settle()
  assert.equal(opening(), undefined)
  assert.equal(find(render(), 'PullRequestHeadline').props.row.pr.state, 'merged')
  hooks.dispose()

  const none = await pullRequestScreen()
  none.keptList.pullRequests = []
  none.host.answers = {
    'forge.pullRequests': async () => ({ ...none.keptList, availability: 'ready' }),
    'forge.pullRequestByUrl': async () => ({ ...none.keptList, availability: 'ready' }),
  }
  none.render()
  await settle()
  assert.equal(find(none.render(), 'PullRequestOpeningCard').props.opening.kind, 'missing')
  none.hooks.dispose()
})

test('phone pull request screen exposes a one-tap Finish review shortcut from Overview and submits via forge.submitReview', async () => {
  const { hooks, host, calls, drafts, draftRuntime, prSummary, render } = await pullRequestScreen()
  const bar = () => find(render(), 'PullRequestActionBar')
  // On Overview of a PR waiting for review, primary is Review with agent and Finish review is a one-tap trailing shortcut.
  assert.equal(bar().props.primary.key, 'review')
  assert.equal(bar().props.trailingShortcut.label, 'Finish review')
  // Tapping the trailing shortcut opens FinishReviewSheet and submitting calls forge.submitReview.
  bar().props.trailingShortcut.onPress()
  const sheet = find(render(), 'FinishReviewSheet')
  assert.ok(sheet, 'FinishReviewSheet opens from the Overview shortcut')
  await sheet.props.onSubmit('approve', 'Looks good')
  const submitted = calls.find(([method]) => method === 'forge.submitReview')
  assert.ok(submitted, 'calls forge.submitReview')
  assert.deepEqual(JSON.parse(JSON.stringify(submitted.slice(1))), [
    'project:p1',
    'r1',
    prSummary.url,
    { verdict: 'approve', body: 'Looks good', comments: [] },
  ])
  // When pending line comments wait, Overview promotes Finish review to the primary action with its count.
  drafts[draftRuntime.reviewDraftKey('a', prSummary.url)] = JSON.stringify([
    { id: 'c1', path: 'a.ts', line: 10, body: 'Nit' },
  ])
  assert.equal(bar().props.primary.key, 'finish-review')
  assert.equal(bar().props.primary.title, 'Finish review · 1')
  assert.equal(bar().props.trailingShortcut, null)
  // Offline or view-only hides Finish review completely.
  drafts[draftRuntime.reviewDraftKey('a', prSummary.url)] = ''
  host.online = false
  assert.equal(bar().props.trailingShortcut, null)
  host.online = true
  host.role = 'viewer'
  assert.equal(bar().props.trailingShortcut, null)
  hooks.dispose()
})

test('the phone offers Address review comments only until the author has answered them all', async () => {
  const { hooks, host, prSummary, render } = await pullRequestScreen()
  Object.assign(prSummary, { group: 'mine', reviewDecision: 'changes-requested', changesRequestedBy: ['ana'] })
  const said = (author, createdAt) => ({ id: `${author}${createdAt}`, author, bot: false, body: 'Text', createdAt })
  const thread = (id, ...comments) => ({ id, path: 'a.ts', line: 1, resolved: false, resolvable: true, comments })
  host.threads = [thread('t1', said('ana', 1), said('bo', 2)), thread('t2', said('ana', 1))]
  assert.equal(find(render(), 'PullRequestActionBar').props.primary.key, 'address-comments')
  hooks.dispose()

  const after = await pullRequestScreen()
  Object.assign(after.prSummary, { group: 'mine', reviewDecision: 'changes-requested', changesRequestedBy: ['ana'] })
  after.host.threads = [thread('t1', said('ana', 1), said('bo', 2)), thread('t2', said('ana', 1), said('bo', 2))]
  assert.notEqual(find(after.render(), 'PullRequestActionBar').props.primary?.key, 'address-comments')
  assert.equal(find(after.render(), 'PullRequestHeadline').props.row.stage, 'review-required')
  after.hooks.dispose()
})

test('Load on the phone keeps comments, viewed ticks, the open file and the place on the page', async () => {
  const viewed = sharedModule('review/viewed')
  const file = (path, patch) => ({ path, status: 'modified', additions: 1, deletions: 0, patch })
  const before = [file('a.ts', '@@ -1,2 +1,3 @@\n one\n+two\n three'), file('b.ts', '@@ -1,1 +1,2 @@\n one\n+two')]
  const after = [file('a.ts', '@@ -1,2 +1,4 @@\n+zero\n one\n+two\n three'), before[1]]
  const { hooks, host, drafts, draftRuntime, prSummary, render } = await pullRequestScreen({
    '@ramu/shared/review/viewed': viewed,
    '../../../runtime/viewedFiles': {
      useViewedFiles: () => ({ viewedMarks: new Set(before.map(viewed.viewedKey)), markViewed() {} }),
    },
    '../../../components/PullRequestFilesList': { PullRequestFilesList: 'PullRequestFilesList' },
    '../../../components/NewCommitsNotice': { NewCommitsNotice: 'NewCommitsNotice' },
  })
  const draft = draftRuntime.reviewDraftKey('a', prSummary.url)
  drafts[draft] = JSON.stringify([{ id: 'c1', path: 'a.ts', line: 2, body: 'Nit' }])
  Object.assign(host, { headCommit: 'a', files: { files: before, more: false, head: 'a' } })
  render()
  await settle()
  nodes(render())
    .find((node) => node.props?.value === 'overview' && node.props.onChange)
    .props.onChange('files')
  render()
  await settle()
  const list = () => find(render(), 'PullRequestFilesList')
  const page = () => nodes(render()).find((node) => node.type === 'PageScrollView' && node.props.refreshControl)
  assert.deepEqual([...before.map((each) => list().props.isViewed(each))], [true, true])
  const shown = { list: list().key, page: page().key }

  // A push arrives with the next look at the pull request: offered, not shown.
  Object.assign(host, { headCommit: 'b', files: { files: after, more: false, head: 'b' } })
  page().props.refreshControl.props.onRefresh()
  await settle()
  render()
  await settle()
  assert.equal(list().props.files[0].patch, before[0].patch)
  const notice = find(render(), 'NewCommitsNotice')
  assert.equal(notice.props.commits.count, 2)
  notice.props.commits.onLoad()
  await settle()
  render()
  await settle()

  assert.equal(find(render(), 'NewCommitsNotice'), undefined)
  assert.equal(list().props.files[0].patch, after[0].patch)
  // The comment follows its line; a tick stays only on the file that did not change.
  assert.deepEqual(
    JSON.parse(drafts[draft]).map((comment) => [comment.id, comment.line]),
    [['c1', 3]],
  )
  assert.deepEqual([...after.map((each) => list().props.isViewed(each))], [false, true])
  // The same list in the same scroller, which nothing told to move.
  assert.deepEqual({ list: list().key, page: page().key }, shown)
  assert.equal(page().props.contentOffset, undefined)
  hooks.dispose()

  // The file open in the full-screen viewer stays the open one, though the new diff lists others before it.
  const viewer = hookHarness()
  const { PullRequestFilesList } = load('components/PullRequestFilesList.tsx', 'ios', {
    react: viewer.react,
    '@ramu/shared/pullRequests': sharedModule('pullRequests'),
    '../runtime/store': { useStore: () => ({ drafts: {}, setDraft() {} }) },
    './ReviewFiles': {
      FileReview: 'FileReview',
      ReviewListRow: 'ReviewListRow',
      ReviewProgress: 'ReviewProgress',
      reviewRows: (files) => files.map((each) => ({ file: each })),
    },
  })
  const open = (files) =>
    find(
      viewer.render(() =>
        PullRequestFilesList({ files, more: false, threads: [], isViewed: () => false, onViewed() {} }),
      ),
      'FileReview',
    )
  open(before).props.onCurrent('b.ts')
  assert.equal(open(before).props.current, 'b.ts')
  assert.equal(open([file('0.ts', ''), ...after]).props.current, 'b.ts')
  viewer.dispose()
})

test('pull request notices past the first three fold into one line, which shows them all', async () => {
  const hooks = hookHarness()
  const { PullRequestListNotices } = load('components/PullRequestListNotices.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/pullRequests': sharedModule('pullRequests'),
    '@ramu/shared/pullRequestAccess': sharedModule('pullRequestAccess'),
    '../runtime/pullRequestList': await import('../src/runtime/pullRequestList.ts'),
    '../runtime/store': { useStore: () => ({ drafts: {}, computers: [], setDraft() {} }) },
    '../runtime/hostSettingsLink': { hostSettingsLink: () => '/settings' },
    './Logos': { BrandIcon: 'BrandIcon' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
  })
  const render = (count) => {
    const failed = Object.fromEntries(Array.from({ length: count }, (_, index) => [`host-${index}`, 'Failed']))
    return hooks.render(() => PullRequestListNotices({ repos: [], failed, manyHosts: true, onRetry: async () => {} }))
  }
  const shown = (tree) => nodes(tree).filter((node) => node.type?.name === 'NoticeLine').length
  const more = (tree) => nodes(tree).find((node) => /more notices/.test(node.props?.title ?? ''))
  assert.equal(shown(render(4)), 4)
  assert.equal(more(render(4)), undefined)
  assert.equal(shown(render(6)), 3)
  assert.equal(more(render(6)).props.title, '3 more notices')
  more(render(6)).props.onPress()
  assert.equal(shown(render(6)), 6)
  hooks.dispose()
})

test('the offline line opens to each host, when it was last read and Try again, and holds its place without one', () => {
  const HOUR = 3_600_000
  const open = (hosts, saved, props = {}) => {
    const hooks = hookHarness()
    const retried = []
    const { OfflineHostsLine } = load('components/OfflineHosts.tsx', 'ios', {
      react: hooks.react,
      '../runtime/store': { useStore: () => ({ retry: (id) => retried.push(id) }) },
      '../i18n': {
        useSay: () => english,
        useT: () => ({ connecting: 'Connecting…', paused: 'Paused', manageHosts: 'Manage hosts' }),
      },
      './NeedsYouParts': { Nothing: 'Nothing' },
      './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    })
    const away = new Set(hosts.filter((host) => host.away).map((host) => host.id))
    const render = () =>
      hooks.render(() => OfflineHostsLine({ hosts, away, saved: (id) => saved[id] ?? null, ...props }))
    return { render, retried, hooks }
  }
  const words = (tree) =>
    nodes(tree)
      .map((node) => node.props.children)
      .filter((child) => typeof child === 'string')
  const name = 'A very long host name '.repeat(8).trim()
  const hosts = [
    { id: 'a', name, status: 'offline', away: true },
    { id: 'b', name: 'Mini', status: 'connecting', away: true },
    { id: 'c', name: 'Server', status: 'paused', away: true },
    { id: 'd', name: 'Studio', status: 'online' },
  ]
  const at = Date.now() - 2 * HOUR

  // A long name is cut and the time never is; the whole row is one full touch target, read as one sentence.
  const one = open([hosts[0], hosts[3]], { a: { at } })
  const press = find(one.render(), 'Pressable')
  assert.equal(press.props.accessibilityLabel, `${name} is offline, updated 2h ago`)
  assert.equal(press.props.style({ pressed: false }).height, 44)
  const [cut, time] = nodes(press).filter((node) => node.type === 'T')
  assert.equal(cut.props.numberOfLines, 1)
  assert.equal(cut.props.style.flexShrink, 1)
  assert.equal(time.props.style.flexShrink, 0)
  one.hooks.dispose()

  const several = open(hosts, { a: { at }, c: { at: null } })
  let tree = several.render()
  assert.deepEqual(words(find(tree, 'Pressable')), ['3 hosts offline', '· showing saved lists'])
  assert.equal(find(tree, 'Sheet').props.open, false)
  find(tree, 'Pressable').props.onPress()
  tree = several.render()
  assert.equal(find(tree, 'Sheet').props.open, true)
  const listed = words(find(tree, 'Sheet'))
  for (const text of [name, 'Updated 2h ago', 'Mini', 'Nothing saved from it yet', 'Paused · Showing its saved list'])
    assert.ok(listed.includes(text), text)
  // Only the host that can be reached by trying is offered it; one being tried says so.
  const actions = nodes(tree).filter((node) => node.type === 'RowAction')
  assert.deepEqual(
    actions.map((node) => node.props.label),
    ['Try again'],
  )
  actions[0].props.onPress()
  assert.deepEqual(several.retried, ['a'])
  several.hooks.dispose()

  // While every host answers the room stays, unless the page asked for none.
  const none = open([hosts[3]], {})
  assert.equal(none.render().type, 'View')
  assert.equal(find(none.render(), 'Pressable'), undefined)
  none.hooks.dispose()
  const floating = open([hosts[3]], {}, { floating: true })
  assert.equal(floating.render(), null)
  floating.hooks.dispose()
})

test('a swipe to the right is the row’s on a first screen, and goes back from iOS 26 on a screen opened from another', () => {
  const side = (os, version, key) =>
    load('runtime/useRightSwipe.ts', os, {
      'react-native': { Platform: { OS: os, Version: version } },
      'expo-router': {
        useRoute: () => ({ key }),
        useNavigation: () => ({ getState: () => ({ routes: [{ key: 'list' }, { key: 'project' }] }) }),
      },
    }).useRightSwipe()
  assert.equal(side('ios', '26.1', 'list'), 'row')
  assert.equal(side('ios', '26.1', 'project'), 'back')
  assert.equal(side('ios', '18.5', 'project'), 'row-past-edge')
  assert.equal(side('android', 36, 'project'), 'row-past-edge')
})

test('a row offers its right-swipe action only where that swipe is not Back, and then lets the finger go', () => {
  const offers = (rightSwipe, props) => {
    const hooks = hookHarness()
    const gesture = {}
    const chain = new Proxy(gesture, { get: (_, name) => (value) => ((gesture[name] = value), chain) })
    const { SwipeRow } = load('components/SwipeRow.tsx', 'ios', {
      react: hooks.react,
      './Motion': { useReducedMotion: () => false },
      'react-native-reanimated': {
        default: { View: 'Animated.View' },
        useSharedValue: (value) => ({ value }),
        useAnimatedStyle: () => ({}),
      },
      '../runtime/useRightSwipe': { BACK_EDGE: 24, useRightSwipe: () => rightSwipe },
      'react-native-gesture-handler': { Gesture: { Pan: () => chain }, GestureDetector: 'GestureDetector' },
    })
    const tree = hooks.render(() => SwipeRow({ background: 'window', children: null, ...props }))
    const labels = nodes(tree)
      .filter((node) => node.props?.accessibilityRole === 'button')
      .map((node) => node.props.accessibilityLabel)
    hooks.dispose()
    return { labels, set: { ...gesture } }
  }
  const action = (label) => ({ icon: 'Icon', label, color: 'primary', onPress() {} })
  const both = { actions: [action('Archive')], leading: action('Pin') }
  const first = offers('row', both)
  assert.deepEqual(first.labels, ['Pin', 'Archive'])
  assert.deepEqual([...first.set.activeOffsetX], [-10, 10])
  assert.equal(first.set.hitSlop, 0)
  // On an opened screen the edge still goes back.
  assert.equal(offers('row-past-edge', both).set.hitSlop.left, -24)
  const back = offers('back', both)
  assert.deepEqual(back.labels, ['Archive'])
  assert.equal(back.set.activeOffsetX, -10)
  assert.equal(back.set.failOffsetX, 10)
  // With nothing to do on either side the row takes no swipe at all.
  assert.equal(offers('row', {}).set.enabled, false)
  assert.equal(offers('row', { leading: action('Pin') }).set.enabled, true)
})

test('an artifact pins with a swipe to the right, and keeps Pin beside Delete where that swipe goes back', () => {
  for (const [rightSwipe, access, left, right] of [
    ['row', 'owner', ['Delete artifact…'], 'Pin'],
    ['back', 'owner', ['Delete artifact…', 'Pin to top'], undefined],
    ['row', 'viewer', [], undefined],
  ]) {
    const pinned = []
    const { ArtifactRow } = load('components/WorkArtifacts.tsx', 'ios', {
      '../runtime/store': { useStore: () => ({ computers: [{ id: 'a', access }] }) },
      '../runtime/useRightSwipe': { useRightSwipe: () => rightSwipe },
      './artifactCommands': { useArtifactCommands: () => ({ togglePin: async (page) => pinned.push(page.id) }) },
      './SwipeRow': { SwipeRow: 'SwipeRow' },
      './ui': { Row: 'Row', T: 'T', tap() {} },
    })
    const row = ArtifactRow({ computerId: 'a', page: { id: 'p', title: 'Budget' }, children: null })
    assert.deepEqual([...row.props.actions.map((action) => action.label)], left)
    if (rightSwipe === 'row') {
      assert.equal(row.props.leading?.label, right)
      row.props.leading?.onPress()
      assert.equal(pinned.length, right ? 1 : 0)
    }
  }
})

test('Artifacts asks each host for its next page as the list nears its end, and the rows stay merged in order', async () => {
  const hooks = hookHarness()
  const asked = []
  const artifact = (id, changedAt) => ({ id, title: `Tracker ${id}`, icon: '📋', kind: 'page', version: 1, changedAt })
  const store = {
    selected: 'a',
    computers: [{ id: 'a', name: 'Host', status: 'online' }],
    subscribe: () => () => {},
    invoke: async (_host, method, _filter, cursor) => {
      asked.push([method, cursor])
      return cursor
        ? { items: [artifact('older', 1)], next: null, kinds: ['page'] }
        : { items: [artifact('newer', 2)], next: 'page-2', kinds: ['page'] }
    },
  }
  const { WorkArtifacts } = load('components/WorkArtifacts.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/artifacts': await import('../../../packages/shared/src/artifacts.ts'),
    '@ramu/shared/paging': await import('../../../packages/shared/src/paging.ts'),
    '@ramu/shared/hostLabel': await import('../../../packages/shared/src/hostLabel.ts'),
    '../runtime/store': { useStore: () => store },
    './Overlays': { useTabActions: () => null },
    './ui': { Divider: 'Divider', Row: 'Row', T: 'T', Button: 'Button', iconRowDivider: () => ({}) },
    './ArtifactKindMark': {
      ArtifactKindMark: 'ArtifactKindMark',
      kindIcon: () => 'KindIcon',
      kindLabel: (kind) => kind,
    },
  })
  const render = () => hooks.render(() => WorkArtifacts({ tabs: null }))
  render()
  await settle()
  let list = find(render(), 'PageLegendList')
  assert.deepEqual([...list.props.data.map((row) => row.page.id)], ['newer'])
  // Only rows near the screen are drawn, and reaching the end asks for the page after the one shown.
  list.props.onEndReached({ distanceFromEnd: 0 })
  await settle()
  assert.deepEqual(asked, [
    ['artifacts.page', null],
    ['artifacts.page', 'page-2'],
  ])
  list = find(render(), 'PageLegendList')
  assert.deepEqual([...list.props.data.map((row) => row.page.id)], ['newer', 'older'])
  // With every page shown, the end of the list asks for nothing more.
  assert.equal(list.props.onEndReached, undefined)
  assert.equal(typeof list.props.refreshControl.props.onRefresh, 'function')
  hooks.dispose()
})

test('the phone goal sheet offers Resume to a stopped goal, Pause to a running one and neither once done', async () => {
  const hooks = hookHarness()
  const { GoalSheet } = load('components/GoalSheet.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/chat/goalHold': await import('../../../packages/shared/src/chat/goalHold.ts'),
    './ui': { Button: 'Button', T: 'T' },
  })
  const goal = { objective: 'Ship the release', status: 'active', turns: 3 }
  const toggle = (status, more = {}) =>
    nodes(hooks.render(() => GoalSheet({ goal: { ...goal, status, ...more }, onToggle() {} }))).find(
      (b) => b?.type === 'Button' && /goal$/.test(String(b.props.title)),
    )?.props.title
  // A goal an earlier release stopped at its turn limit still resumes.
  assert.equal(toggle('turn-limit'), 'Resume goal')
  assert.equal(toggle('blocked'), 'Resume goal')
  assert.equal(toggle('active'), 'Pause goal')
  // A waiting goal goes on by itself, so there is nothing to resume.
  assert.equal(toggle('active', { waiting: { on: 'checks' } }), 'Pause goal')
  assert.equal(toggle('completed'), undefined)
})

test('a file attached to a message opens its text in a sheet, and a file that is not text says so', async () => {
  const hooks = hookHarness()
  const asked = []
  let answer = 'line one\nline two'
  const { AttachmentTextSheet } = load('components/AttachmentTextSheet.tsx', 'ios', {
    react: hooks.react,
    '../runtime/store': {
      useStore: () => ({
        invoke: async (...args) => {
          asked.push(args)
          return answer
        },
      }),
    },
    './ui': { Card: 'Card', Sheet: 'Sheet', T: 'T' },
    // The viewer that offers a file with no text to be shared is drawn on its own.
    './MediaViewer': {
      MediaBody: 'MediaBody',
      useOpenedMedia: () => ({ state: { phase: 'idle' }, sharing: null, retry() {}, share() {} }),
    },
  })
  const file = { id: 'att-1', name: 'build.log', mimeType: 'text/plain', size: 17 }
  const render = (props) => hooks.render(() => AttachmentTextSheet({ computerId: 'a', file, onClose() {}, ...props }))
  render()
  await settle()
  let tree = render()
  assert.equal(find(tree, 'Sheet').props.open, true)
  assert.equal(find(tree, 'Sheet').props.title, 'build.log')
  assert.ok(nodes(tree).some((node) => node.type !== 'T' && node.props?.children === 'line one\nline two'))
  assert.deepEqual(JSON.parse(JSON.stringify(asked)), [['a', 'attachments.text', 'att-1']])
  // A PDF or an archive has no text to show.
  answer = null
  render({ file: { ...file, id: 'att-2', name: 'report.pdf' } })
  await settle()
  tree = render({ file: { ...file, id: 'att-2', name: 'report.pdf' } })
  const offered = nodes(tree).find((node) => node.type?.name === 'CannotShowAttachment')
  assert.equal(offered.props.file.name, 'report.pdf')
  assert.equal(offered.props.computerId, 'a')
  // Closed, it shows nothing.
  assert.equal(find(render({ file: null }), 'Sheet').props.open, false)
  hooks.dispose()
})

test('a queued message is named in its menu by its first line, clipped, so the actions stay in view', () => {
  const { queuedTitle } = load('components/Composer.tsx', 'ios', {
    './ui': new Proxy({}, { get: (_, key) => (key === 'tap' ? () => {} : String(key)) }),
  })
  assert.equal(queuedTitle('\n  Fix the build\n\nThen run every test and report back'), 'Fix the build')
  const long = queuedTitle(`Checks failed on main ${'after your push '.repeat(10)}`)
  assert.ok(long.length <= 80 && long.endsWith('…'))
  assert.equal(queuedTitle('a   b\tc'), 'a b c')
})

test('a section with panels of its own does not say its host offers no settings there', () => {
  const { HostGroups } = load('components/SettingRows.tsx', 'ios', {
    '../runtime/store': { useStore: () => ({ language: 'en' }) },
    '../runtime/settingsModel': { ...settingsModel, visibleGroups: () => [] },
  })
  const host = { state: { status: 'ready', settings: [], marks: [] }, read: () => {} }
  const text = (tree) => JSON.stringify(nodes(tree).map((node) => node.props?.children))
  // Permissions lists rules of its own: an empty notice under them read as a fault.
  assert.equal(HostGroups({ section: 'agent-setup', host, name: 'Mac', withPanels: true }), null)
  // A section with nothing else on it still says why it is empty.
  assert.ok(text(HostGroups({ section: 'computer', host, name: 'Mac' })).includes('offers no settings here'))
})

test('copying, opening a link and sharing say when they worked or failed', async () => {
  const toasts = []
  let works = true
  const answer = async () => {
    if (!works) throw 'No app can do this'
  }
  const { copyText, openLink, shareContent } = load('runtime/feedback.ts', 'ios', {
    'expo-clipboard': { setStringAsync: answer },
    'react-native': { Linking: { openURL: answer }, Share: { share: answer } },
    './toast': {
      showToast: (message, _action, options) => toasts.push([message, options.success]),
      showError: (message, options) => toasts.push([message, options.again]),
    },
  })
  await copyText('hello')
  await openLink('https://example.com')
  await shareContent({ message: 'hello' })
  // Opening a link and the share sheet show their own result.
  assert.deepEqual(toasts, [['copied', true]])
  toasts.length = 0
  works = false
  await copyText('hello')
  await openLink('nothing:')
  await shareContent({ message: 'hello' })
  assert.deepEqual(toasts, [
    ['No app can do this', true],
    ['linkNotOpened', true],
    ['No app can do this', true],
  ])
})

const loadImageViewer = (toasts = [], saved = () => 'saved') =>
  load('components/ImageViewer.tsx', 'ios', {
    react: hookHarness().react,
    './ui': { T: 'T', tap() {}, succeeded() {} },
    './UndoToast': { UndoToast: 'UndoToast' },
    './imageActions': { saveImage: async () => saved(), shareImage: async () => false, copyImage: async () => {} },
    '../i18n': { useSay: () => (text) => text },
    '../runtime/toast': { showToast: (message) => toasts.push(message) },
    '../runtime/feedback': { failed: (error) => toasts.push(`failed: ${error}`) },
    'react-native-reanimated': {
      default: { View: 'AnimatedView' },
      Easing: { out: (easing) => easing },
      ReduceMotion: { System: 'system' },
      cancelAnimation() {},
      useAnimatedReaction() {},
      useSharedValue: (value) => ({ value }),
      useAnimatedStyle: () => ({}),
      withSpring: (value) => value,
    },
    'react-native-gesture-handler': {
      GestureHandlerRootView: 'GestureHandlerRootView',
      GestureDetector: 'GestureDetector',
      // Every builder method hands back the same gesture, as the library's chain does.
      Gesture: new Proxy({}, { get: () => () => new Proxy({}, { get: (_target, _key, gesture) => () => gesture }) }),
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '../runtime/imageGallery': { restBox: (screen) => screen, fitBox: (rest) => rest, maxScale: () => 5 },
  })

test('the image viewer says an image was saved or copied, or why not, above the image', async () => {
  const toasts = []
  let saved = 'saved'
  const { ImageViewer } = loadImageViewer(toasts, () => saved)
  const press = async (label) => {
    const tree = nodes(hookHarness().render(() => ImageViewer({ images: [{ uri: 'a' }], index: 0, onClose() {} })))
    assert.ok(tree.some((node) => node.type === 'UndoToast'))
    tree.find((node) => node.props?.label === label).props.onPress()
    await settle()
  }
  await press('Save to Photos')
  saved = 'denied'
  await press('Save to Photos')
  await press('Share')
  await press('Copy image')
  assert.deepEqual(toasts, [
    'Saved to Photos',
    'failed: Allow Ramu to add photos in Settings to save images.',
    'failed: Sharing is not available on this device.',
    'copied',
  ])
})

test('the image viewer steps with an arrow at each side, only while there is a picture that way', () => {
  const { ImageViewer } = loadImageViewer()
  const images = ['a', 'b', 'c'].map((uri) => ({ uri }))
  const tree = (index, count = 3) =>
    nodes(hookHarness().render(() => ImageViewer({ images: images.slice(0, count), index, onClose() {} })))
  const steps = (tree) =>
    tree.filter((node) => / image$/.test(node.props?.label ?? '') && node.type.name === 'StepButton')
  assert.deepEqual(
    [tree(0), tree(1), tree(2), tree(0, 1)].map((shown) => steps(shown).map((node) => node.props.label)),
    [['Next image'], ['Previous image', 'Next image'], ['Previous image'], []],
  )
  const middle = tree(1)
  const at = (label) => middle.findIndex((node) => node.props?.label === label)
  const picture = middle.findIndex((node) => node.type === 'GestureDetector')
  // The order a screen reader reaches them in, with the arrows outside what the picture's gestures cover.
  assert.ok(at('Previous image') < picture && picture < at('Next image') && at('Next image') < at('Share'))
  assert.ok(!nodes(middle[picture]).some((node) => /Previous|Next/.test(node.props?.label ?? '')))
  const placed = middle
    .filter((node) => node.type === 'AnimatedView' && nodes(node).some((child) => child.type.name === 'StepButton'))
    .map((node) => node.props.style[0])
  assert.equal(placed.length, 2)
  assert.ok('left' in placed[0] && 'right' in placed[1])
  assert.equal(placed[0].top, placed[1].top)
})

test("useNearLimit reads the next message's limit only while the host answers", () => {
  const reading = { provider: 'claude-code', window: 'five_hour', usedPercent: 91, status: 'ok' }
  const asked = []
  const near = ({ preferences = {}, online = true, enabled = true, peak = reading } = {}) => {
    const { useNearLimit } = load('components/PlanUsage.tsx', 'ios', {
      '../runtime/store': {
        useStore: () => ({ appPreferences: { a: preferences }, catalogs: {}, isOnline: () => online }),
      },
      '../runtime/useAccountUsage': {
        useAccountUsage: (_host, on) => {
          asked.push(on)
          return [reading]
        },
      },
      '@ramu/shared/providers/routing': {
        ownPeak: (_usage, own) => {
          assert.equal(own.accountId, 'second')
          return peak
        },
        nearLimit: ({ usedPercent }) => usedPercent >= 80,
      },
    })
    return useNearLimit(
      'a',
      { provider: 'claude-code', model: 'opus', effort: '', settings: { accountId: 'second' } },
      enabled,
    )
  }
  assert.equal(near(), reading)
  assert.equal(near({ peak: { ...reading, usedPercent: 40 } }), null)
  asked.length = 0
  assert.equal(near({ preferences: null }), null)
  assert.equal(near({ online: false }), null)
  assert.equal(near({ enabled: false }), null)
  assert.deepEqual(asked, [false, false, false], 'usage is not read when nothing would show it')
})

test('the phone goal sheet shows the goal with its controls and no list of checks, and reads without controls offline', async () => {
  const sharedTypes = await import('../../../packages/shared/src/types/goal.ts')
  const hooks = hookHarness()
  let online = true
  let cardReads = 0
  const { ThreadGoal } = load('components/ThreadGoal.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/types': { ...sharedTypes, DEFAULT_GOAL_PREFERENCES: { mode: 'auto', maxTurns: 10 } },
    '@ramu/shared/chat/goalHold': await import('../../../packages/shared/src/chat/goalHold.ts'),
    '../runtime/store': {
      useStore: () => ({
        appPreferences: { a: { goals: { maxTurns: 10 } } },
        isOnline: () => online,
        invoke: async () => {
          cardReads += 1
          return { card: { checks: [{ command: 'pnpm test', verdict: 'failed' }] } }
        },
      }),
    },
    './GoalSheet': { GoalSheet: 'GoalSheet', GoalStateText: 'GoalStateText' },
    './confirmClearGoal': { confirmClearGoal() {} },
  })
  const goal = { id: 'g', objective: 'Ship the header', status: 'active', turns: 2, reason: '', updatedAt: 1 }
  const chat = { id: 'c1', computerId: 'a', taskId: 't1', status: 'running', goal }
  const texts = (tree) =>
    tree
      .filter((node) => node.type === 'T')
      .map((node) =>
        []
          .concat(node.props.children)
          .flat()
          .filter((part) => part !== null && part !== undefined)
          .join(''),
      )
      .join(' | ')
  hooks.render(() => ThreadGoal({ chat, open: true, onClose() {} }))
  await settle()
  const shown = nodes(hooks.render(() => ThreadGoal({ chat, open: true, onClose() {} })))
  assert.ok(shown.some((node) => node.type === 'GoalSheet' && node.props.goal === goal))
  // The sheet is the goal alone: it reads no card, so no check the thread ran can show.
  assert.equal(cardReads, 0)
  assert.doesNotMatch(texts(shown), /pnpm test|Checks/)
  online = false
  const offline = nodes(hooks.render(() => ThreadGoal({ chat, open: true, onClose() {} })))
  assert.ok(!offline.some((node) => node.type === 'GoalSheet'))
  assert.ok(offline.some((node) => node.type === 'GoalStateText' && node.props.goal === goal))
  assert.match(texts(offline), /Reconnect to use these controls\./)
})

test('only a page list whose own child is the scroll view sits in the native scroll-edge marker', () => {
  const native = {
    'react-native': {
      Platform: { OS: 'ios' },
      UIManager: { hasViewManagerConfig: () => true },
    },
    'react-native-screens/experimental': { ScrollViewMarker: 'ScrollViewMarker' },
  }
  const screen = load('components/Screen.tsx', 'ios', native)
  assert.equal(screen.nativeScrollEdge, true)
  assert.equal(screen.PageLegendList({ data: [] }).type.name, 'PrimaryScroll')
  // The keyboard-aware list wraps its scroll view in the keyboard library's clipping view, which the marker cannot see
  // through: its debug assertion aborted the app.
  const chat = screen.PageKeyboardLegendList({ data: [{ id: 'a' }], alignItemsAtEnd: true })
  assert.notEqual(chat.type?.name, 'PrimaryScroll')
  assert.ok(!nodes(chat).some((node) => node.type === 'ScrollViewMarker' || node.type?.name === 'PrimaryScroll'))
  assert.equal(chat.props.alignItemsAtEnd, true)
})

test('the phone review offers each service’s own verdicts, Azure DevOps’s votes included, and its thread statuses', async () => {
  const hooks = hookHarness()
  const support = load('../../../packages/shared/src/pullRequestSupport.ts', 'ios', {
    './pullRequests': {
      FORGE_NAMES: { github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket', azure: 'Azure DevOps' },
    },
  })
  const shared = {
    '@ramu/shared/pullRequestReadiness': load('../../../packages/shared/src/pullRequestReadiness.ts', 'ios', {
      './pullRequestSupport': support,
    }),
    '@ramu/shared/pullRequestSupport': support,
  }
  const ui = new Proxy({}, { get: (_target, key) => String(key) })
  const { FinishReviewSheet } = load('components/PullRequestReview.tsx', 'ios', {
    react: hooks.react,
    ...shared,
    '../i18n': { useSay: () => english },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './ui': ui,
  })
  const verdicts = (service, own = false) =>
    nodes(
      hooks.render(() =>
        FinishReviewSheet({
          service,
          own,
          pending: [],
          busy: false,
          error: null,
          onRemove() {},
          onSubmit() {},
          onClose() {},
        }),
      ),
    )
      .filter((node) => node.type === 'SheetOption')
      .map((node) => node.props.title)
  assert.deepEqual(verdicts('azure'), ['Comment', 'Approve', 'Approve with suggestions', 'Wait for author', 'Reject'])
  assert.deepEqual(verdicts('bitbucket'), ['Comment', 'Approve', 'Request changes'])
  assert.deepEqual(verdicts('gitlab'), ['Comment', 'Approve', 'Request changes'])
  assert.deepEqual(verdicts('azure', true), ['Comment'])

  hooks.dispose()
  const threadHooks = hookHarness()
  const { ThreadReply } = load('components/ThreadReply.tsx', 'ios', {
    react: threadHooks.react,
    '../runtime/store': { useStore: () => ({ drafts: {}, setDraft() {} }) },
    '../i18n': { useSay: () => english },
    './PullRequestComments': { CommentField: 'CommentField' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './ui': { Button: 'Button', Sheet: 'Sheet', T: 'T' },
  })
  const chosen = []
  const reply = (closeAs) =>
    threadHooks.render(() =>
      ThreadReply({
        resolved: false,
        resolvable: true,
        disabled: false,
        onReply: async () => true,
        onStatus: async () => true,
        closeAs,
      }),
    )
  const titles = (tree) =>
    nodes(tree)
      .filter((node) => node.type === 'Button')
      .map((node) => node.props.title)
  // Services with only Resolve offer no extra menu.
  assert.deepEqual(titles(reply([])), ['Reply', 'Resolve'])
  const closeAs = [{ key: 'wont-fix', label: 'Won’t fix', onPress: () => chosen.push('wont-fix') }]
  const more = nodes(reply(closeAs)).find((node) => node.type === 'Button' && node.props.title === 'Close thread as…')
  assert.ok(more, 'Azure DevOps’s closing statuses wait behind Close thread as…')
  more.props.onPress()
  const option = find(reply(closeAs), 'SheetOption')
  assert.equal(option.props.title, 'Won’t fix')
  option.props.onPress()
  assert.deepEqual(chosen, ['wont-fix'])
  threadHooks.dispose()
})

test('a split button rests as a primary Button while its menu half still opens the alternatives', () => {
  const hooks = hookHarness()
  const ui = load('components/ui.tsx', 'ios', { react: { ...require('react'), ...hooks.react } })
  let menu = 0
  const tree = hooks.render(() =>
    ui.SplitButton({
      title: 'Commit',
      onPress() {},
      onMenu: () => menu++,
      menuLabel: 'Commit options',
      size: 'lg',
      disabled: true,
    }),
  )
  const main = tree.props.children[0]
  assert.equal(main.type, ui.Button)
  assert.equal(main.props.disabled, true)
  assert.equal(main.props.size, 'lg')
  assert.equal(main.props.style.borderTopRightRadius, 0)
  const chevron = tree.props.children[1]
  assert.equal(chevron.props.accessibilityLabel, 'Commit options')
  assert.equal(chevron.props.disabled, undefined)
  chevron.props.onPress()
  assert.equal(menu, 1)
})

test("a running command's row offers Run in background beside its own button, at the right edge", () => {
  const view = chatView()
  const running = {
    kind: 'tool',
    id: 'dev',
    tool: 'execute',
    source: { name: 'Bash', kind: 'execute', summary: 'pnpm dev' },
    verb: 'Bash',
    subject: 'pnpm dev',
    status: 'in_progress',
    detail: 'listening',
  }
  const row = () => find(view.block(running), 'Pressable')
  const tag = () =>
    nodes(view.block(running)).find(
      (node) => node.type?.name === 'QuietLink' && node.props.label === 'Run in background',
    )
  // Running, done or failed, the row is as tall and laid out the same.
  const layout = (item) => JSON.stringify(find(view.block(item), 'Pressable').props.style)
  assert.equal(layout(running), layout({ ...running, status: 'completed' }))
  assert.equal(layout(running), layout({ ...running, status: 'failed' }))
  assert.equal(tag().props.busyLabel, 'Moving to background…')
  assert.equal(typeof tag().props.onPress, 'function')
  // The chevron keeps the last column, and the button goes once the command is done.
  const placed = nodes(view.block(running)).map((node) => node.type?.name ?? node.type)
  assert.ok(placed.indexOf('QuietLink') < placed.lastIndexOf('Disclosure'))
  assert.ok(!nodes(view.block({ ...running, status: 'completed' })).some((node) => node.type?.name === 'QuietLink'))
  // Never inside the row's own button.
  assert.equal(
    nodes(row()).some((node) => node.type?.name === 'QuietLink'),
    false,
  )
})

test('a list divider ends as far in as it starts, unless its row says where its content ends', () => {
  const ui = load('components/ui.tsx', 'ios')
  const margins = (props) => {
    const { marginStart, marginEnd } = ui.Divider(props).props.style
    return [marginStart, marginEnd]
  }
  assert.deepEqual(margins({}), [0, 0])
  assert.deepEqual(margins({ inset: 16 }), [16, 16])
  assert.deepEqual(margins({ inset: 0, end: 12 }), [0, 12])
  // Past a leading icon the divider starts at the text and still ends at the row's own padding.
  assert.deepEqual(margins(ui.iconRowDivider(16)), [16 + 16 + 12, 16])
  assert.deepEqual(margins(ui.iconRowDivider(18, 12, 8)), [12 + 18 + 8, 12])
  assert.deepEqual(margins(ui.GROUP_ROW_DIVIDER), [14 + 32 + 12, 14])
})

test('Work → Threads says it syncs once, on the Chats heading while it leads and else on the first label', () => {
  const hooks = hookHarness()
  const thread = (id, extra = {}) => ({
    id: `a:${id}`,
    taskId: id,
    computerId: 'a',
    projectId: 'p',
    title: id,
    status: 'idle',
    doneAt: null,
    pinnedAt: null,
    lastActiveAt: 1,
    items: [],
    ...extra,
  })
  const telegram = thread('tg', {
    projectId: 'no-project',
    status: 'running',
    channel: { id: 'tg', name: 'Telegram' },
  })
  let chats = [thread('work', { status: 'running' })]
  let inAppChat = true
  let drafts = {}
  const { WorkThreads } = load('components/WorkThreads.tsx', 'ios', {
    '@ramu/shared/chat/threadRowFact': { showsHost: (count) => count > 1 },
    '../runtime/identities': {
      IDENTITY_VIEW_KEY: 'pref-device:identityView',
      useHostsIdentities: () => new Map(),
      projectIdentity: () => null,
    },
    '../runtime/busyMode': phoneBehavior,
    '../runtime/useDelayedStatus': { useDelayedStatus: (_key, value) => value },
    react: { ...require('react'), ...hooks.react },
    '../runtime/store': {
      useStore: () => ({
        chats,
        doneBases: {},
        projects: [],
        selected: 'a',
        computers: [{ id: 'a', name: 'Host', status: 'online' }],
        outbox: [],
        appPreferences: {},
        notices: {},
        drafts,
        language: 'en',
        // Not read yet over this connection, with rows already held: the list is catching up.
        threadReads: {},
        invoke: async () => [],
      }),
    },
    '../i18n': {
      useT: () => ({ homeAll: 'All', homeRunning: 'Running', homeWaiting: 'Waiting', homeFailed: 'Failed' }),
    },
    './ChatsSection': {
      CHATS_FOLDED_KEY: 'pref-device:chatsFolded',
      ChatsHead: 'ChatsHead',
      ChatAppHead: 'ChatAppHead',
      chatAppFoldedKey: (group) => `pref-device:chat-app-folded:${group.key}`,
      ownGroupFoldedKey: (group) => `pref-device:project-group-folded:${group.id}`,
      StartChatRow: 'StartChatRow',
      useInAppChat: () => () => inAppChat,
      useChannelKinds: () => () => undefined,
      useNewWork: () => ({ label: 'New', press() {}, sheet: null, chats: inAppChat }),
    },
    './Overlays': { useTabActions: () => null },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    '@ramu/shared/chat/threadOrder': sharedModule('chat/threadOrder'),
  })
  const render = () => hooks.render(() => WorkThreads({}))
  // Which rows say it, by row key: a heading takes the word as its `right`.
  const syncing = () => {
    const list = nodes(render()).find((node) => node.props?.data && node.props?.ListHeaderComponent).props
    return [...list.data]
      .filter((row) =>
        nodes(list.renderItem({ item: row })).some(
          (node) => node.props?.right?.props?.accessibilityLabel === 'Catching up on projects and threads…',
        ),
      )
      .map((row) => row.key)
  }
  const running = () =>
    nodes(render())
      .find((node) => node.type === 'SheetOption' && node.props.title === 'Running')
      .props.onPress()

  assert.deepEqual(syncing(), ['chats-head'])
  drafts = { 'pref-device:chatsFolded': '1' }
  assert.deepEqual(syncing(), ['chats-head'])
  drafts = {}
  chats = [thread('kept', { pinnedAt: 1 }), ...chats]
  assert.deepEqual(syncing(), ['chats-head'])
  inAppChat = false
  assert.deepEqual(syncing(), ['label:open'])
  chats = [chats[0]]
  assert.deepEqual(syncing(), ['label:pinned'])
  chats = [thread('work', { status: 'running' }), telegram]
  running()
  assert.deepEqual(syncing(), ['label:recent'])
  // Chats off and a filter that matches only a chat app's conversation leaves its heading alone to say it.
  chats = [telegram]
  assert.deepEqual(syncing(), ['chats-group:a:tg'])
  hooks.dispose()
})

test('the Chats heading keeps its fold, mark and + around a note, which is what shortens', () => {
  let projects = []
  const { ChatsHead } = load('components/ChatsSection.tsx', 'ios', {
    react: { ...require('react'), useState: () => [false, () => {}], useCallback: (callback) => callback },
    '../runtime/store': { useStore: () => ({ setDraft() {}, chats: [] }) },
    '../runtime/projectGroups': { tidiedProjects: () => projects },
    '@ramu/shared/chat/tidyUp': realSharedModule('chat/tidyUp'),
    '../i18n': { useSay: () => (text) => text, useT: () => ({}) },
    './ui': { IconButton: 'IconButton', Row: 'Row', Sheet: 'Sheet', T: 'T' },
  })
  const draw = () => ChatsHead({ folded: true, attention: 'needs-you', onStart() {}, right: 'note' })
  const head = draw()
  const [fold, note, add] = head.props.children
  assert.equal(note, 'note')
  assert.equal(add.props.label, 'New project')
  const style = fold.props.style({ pressed: false })
  assert.deepEqual([style.flexGrow, style.flex, style.flexShrink], [1, undefined, undefined])
  assert.ok(nodes(fold).some((node) => node.props?.status === 'needs-you'))
  // Its long press offers Tidy up once there are enough projects to sort.
  const offered = () => nodes(draw()).some((node) => node.props?.title === 'Tidy up…')
  assert.equal(fold.props.onLongPress, undefined)
  projects = Array(5).fill({})
  assert.equal(offered(), false)
  projects = Array(6).fill({})
  assert.equal(offered(), true)
})

test('Threads’ New offers chat or thread where a host has projects, and opens New thread at once where none does', () => {
  const pushed = []
  const newWork = (inAppChat, hosts = ['a'], preferences = { a: inAppChat ? { inAppChat } : {} }) =>
    load('components/ChatsSection.tsx', 'ios', {
      react: { ...require('react'), useState: () => [false, () => {}], useCallback: (callback) => callback },
      'expo-router': { useRouter: () => ({ push: (to) => pushed.push(to) }) },
      '../runtime/store': {
        useStore: () => ({
          appPreferences: preferences,
          invoke: async () => ({}),
          computers: [
            { id: 'a', name: 'Mac mini', status: 'online' },
            { id: 'b', name: 'Server', status: 'online' },
            { id: 'c', name: 'Laptop', status: 'offline' },
          ].filter((computer) => hosts.includes(computer.id)),
          isOnline: (id) => id !== 'c',
        }),
      },
      './ui': { IconButton: 'IconButton', Row: 'Row', Sheet: 'Sheet', T: 'T' },
    }).useNewWork(hosts, 'a')
  const options = (work) =>
    nodes(work.sheet).filter((node) => node.type?.name === 'SheetOption' || node.type === 'SheetOption')
  const titles = (work) => options(work).map((option) => option.props.title)
  const on = newWork(true)
  assert.equal(on.label, 'New project or thread')
  assert.equal(on.chats, true)
  assert.deepEqual(titles(on), ['New project', 'New thread'])
  // Several hosts add nothing: New project's own screen says where it runs and picks another.
  const several = newWork(true, ['a', 'b', 'c'], { a: { inAppChat: true }, b: {} })
  assert.deepEqual(titles(several), ['New project', 'New thread'])
  assert.equal(several.sheet.props.fit, true)
  const off = newWork(false)
  assert.equal(off.label, 'New thread')
  assert.equal(off.sheet, null)
  assert.equal(off.chats, false)
  off.press()
  assert.deepEqual(pushed, ['/new'])
})

test('New chat opens its screen on the host picked, without making a chat there', () => {
  const pushed = []
  const calls = []
  const work = load('components/ChatsSection.tsx', 'ios', {
    react: { ...require('react'), useState: () => [false, () => {}], useCallback: (callback) => callback },
    'expo-router': { useRouter: () => ({ push: (to) => pushed.push(to) }) },
    '../runtime/store': {
      useStore: () => ({
        appPreferences: { a: { inAppChat: true } },
        invoke: async (...args) => calls.push(args),
        computers: [{ id: 'a', name: 'Mac mini', status: 'online' }],
        isOnline: () => true,
      }),
    },
    './ui': { IconButton: 'IconButton', Row: 'Row', Sheet: 'Sheet', T: 'T' },
  }).useNewWork(['a'], 'a')
  const [newChat] = work.sheet.props.children.props.children
  newChat.props.onPress()
  assert.equal(JSON.stringify(pushed), JSON.stringify([{ pathname: '/new-chat', params: { host: 'a' } }]))
  assert.deepEqual(calls, [])
})

test('a long list to pick from has a search on the phone, which keeps headings and says when nothing matches', () => {
  const hooks = hookHarness()
  const SheetOption = 'SheetOption'
  const SheetGroup = 'SheetGroup'
  const { PickSheet, PickGroup } = load('components/PickSheet.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react },
    '@ramu/shared/search/listSearch': realSharedModule('search/listSearch'),
    '@ramu/shared/search/matchWords': realSharedModule('search/matchWords'),
    '../i18n': { useSay: () => (text) => text },
    './SheetOptions': { SheetGroup, SheetOption },
    './ListSearch': { ListSearch: 'ListSearch' },
    './ui': { Button: 'Button', Sheet: 'Sheet', T: 'T' },
  })
  const h = require('react').createElement
  const groups = (count) => [
    h(SheetGroup, { key: 'none' }, h(SheetOption, { title: 'No repository' })),
    h(
      SheetGroup,
      { key: 'own', title: 'Repositories' },
      Array.from({ length: count }, (_, index) => h(SheetOption, { key: index, title: `Repo-${index}` })),
    ),
  ]
  const sheet = (count, props = {}) =>
    hooks.render(() => PickSheet({ open: true, onClose() {}, title: 'Repository', children: groups(count), ...props }))
  const titles = (tree) =>
    nodes(tree)
      .filter((node) => node.type === SheetOption)
      .map((node) => node.props.title)
  assert.equal(sheet(6).props.search, undefined)
  assert.equal(sheet(20, { plain: true }).props.search, undefined)
  assert.equal(titles(sheet(7)).length, 8)
  sheet(7).props.search.onChangeText('PO-3')
  assert.deepEqual(titles(sheet(7)), ['Repo-3'])
  assert.ok(nodes(sheet(7)).some((node) => node.props?.title === 'Repositories'))
  sheet(7).props.search.onChangeText('nothing')
  assert.deepEqual(titles(sheet(7)), [])
  assert.ok(nodes(sheet(7)).some((node) => node.type?.name === 'NoMatches'))
  // Closing lets go of the search, so the next opening shows the whole list with the none choice first.
  sheet(7, { open: false })
  assert.equal(titles(sheet(7))[0], 'No repository')

  // Thousands of branches draw by their first hundred, the chosen one with them, while the search reads all of them.
  const long = (props) => sheet(2500, props)
  assert.equal(titles(long()).length, 100)
  find(long(), 'Button').props.onPress()
  assert.equal(titles(long()).length, 200)
  const chosen = groups(300)
  chosen.push(h(SheetOption, { key: 'chosen', title: 'main', selected: true }))
  assert.equal(titles(sheet(0, { children: chosen })).at(-1), 'main')
  long().props.search.onChangeText('repo-2499')
  assert.deepEqual(titles(long()), ['Repo-2499'])
  assert.equal(find(long(), 'Button'), undefined)
  long({ open: false })
  assert.equal(titles(long()).length, 100)
  hooks.dispose()

  const group = (count) => hooks.render(() => PickGroup({ title: 'Login', children: groups(count)[1].props.children }))
  assert.equal(find(group(7), 'ListSearch'), undefined)
  find(group(8), 'ListSearch').props.onChangeText('repo-5')
  assert.deepEqual(titles(group(8)), ['Repo-5'])
  hooks.dispose()
})

test('the start screen of a chat draws its greeting and no shortcut buttons', () => {
  const { ChatStartView } = load('components/ChatStartView.tsx', 'ios', {
    react: { ...require('react'), useState: (value) => [typeof value === 'function' ? value() : value, () => {}] },
    '../i18n': { useSay: () => (text) => text },
    './StartMark': { StartMark: 'StartMark' },
    './ui': { Button: 'Button', T: 'T' },
  })
  const drawn = JSON.stringify(ChatStartView({}))
  assert.match(drawn, /What do you want to get done\?/)
  assert.doesNotMatch(drawn, /onPress/)
})

test('the greeting of a new project is one line, and goes when the message box leaves too little room', () => {
  const hooks = hookHarness()
  const { ChatStartView } = load('components/ChatStartView.tsx', 'ios', {
    react: { ...require('react'), ...hooks.react },
    '../i18n': { useSay: () => (text) => text },
    './StartMark': { StartMark: 'StartMark' },
    './ui': { Button: 'Button', T: 'T' },
  })
  const draw = (room) => hooks.render(() => ChatStartView({ room }))
  const words = nodes(draw(400)).filter((node) => node.type === 'T')
  assert.equal(words.length, 1)
  assert.equal(words[0].props.numberOfLines, 1)
  assert.equal(words[0].props.adjustsFontSizeToFit, true)
  draw(400).props.onLayout({ nativeEvent: { layout: { height: 110 } } })
  assert.ok(draw(120))
  assert.equal(draw(60), null, 'nothing is cut off by the box')
  assert.ok(draw(400), 'it is back with the room')
  hooks.dispose()
})

test('a press on a row fills its own button’s part too, and one on the button leaves the row unlit', () => {
  const hooks = hookHarness()
  const ui = load('components/ui.tsx', 'ios', { react: { ...require('react'), ...hooks.react } })
  let pressed = 0
  const beside = ui.Row({ action: 'Install', onPress() {}, onPressIn: () => pressed++, children: 'Skill' })
  const draw = () => hooks.render(() => beside.type(beside.props))
  const resting = draw().props.style.backgroundColor
  const [row, action] = draw().props.children
  assert.equal(action.props.children, 'Install')
  row.props.onPressIn()
  assert.equal(pressed, 1)
  const held = draw().props.style.backgroundColor
  assert.notEqual(held, resting)
  // What is pressed draws no fill of its own, which would stop before the button.
  const drawn = row.type(row.props)
  assert.equal(Object.assign({}, ...drawn.props.style({ pressed: true }).flat()).backgroundColor, resting)
  draw().props.children[0].props.onPressOut()
  assert.equal(draw().props.style.backgroundColor, resting)
  hooks.dispose()
})

test('New project names its host only with several, and its list greys out those that cannot take one', () => {
  const paired = [
    { id: 'a', name: 'Mac mini', status: 'online' },
    { id: 'b', name: 'Server', status: 'online' },
    { id: 'c', name: 'Laptop', status: 'offline' },
  ]
  const screen = (computers) => {
    const hooks = hookHarness()
    const picked = []
    const store = {
      computers,
      selected: 'a',
      drafts: {},
      defaults: {},
      projects: [],
      language: 'en',
      isOnline: (id) => id !== 'c',
      setDraft() {},
    }
    const { default: NewChat } = load('app/new-chat.tsx', 'ios', {
      react: { ...require('react'), ...hooks.react },
      'expo-router': { useRouter: () => ({ push() {} }), useLocalSearchParams: () => ({ host: 'a' }) },
      '../runtime/store': { useStore: () => store, useLatestStore: () => () => store, scoped: (_host, id) => id },
      '../i18n': {
        useT: () => ({ online: 'Online', offline: 'Offline', computers: 'Hosts' }),
        useSay: () => (text) => text,
      },
      '@ramu/shared/chat/chatContext': realSharedModule('chat/chatContext'),
      '../components/ChatsSection': { useInAppChat: () => (id) => id !== 'b' },
      '../components/ChatStartView': { ChatStartView: 'ChatStartView' },
      '../components/Composer': { Composer: 'Composer' },
      '../components/IssueNotice': { IssueNotice: 'IssueNotice' },
      '../components/Keyboard': { KeyboardPadding: 'KeyboardPadding' },
      '../components/Motion': { SentArrive: 'SentArrive', Shimmer: 'Shimmer' },
      '../components/Outbox': { SENT_ROW: {}, SentBubble: 'SentBubble' },
      '../components/ReadableColumn': { ReadableColumn: 'ReadableColumn' },
      '../components/Screen': { Header: 'Header', Screen: 'Screen' },
      '../components/SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
      '../components/Transcript': { ChatDateLabel: 'ChatDateLabel' },
      '../components/TrayButton': { TrayButton: 'TrayButton' },
      '../components/ui': { Sheet: 'Sheet', T: 'T' },
      '../runtime/attachmentPreviews': { attachmentsOf: () => [] },
      '../runtime/newChat': {
        chatSentOn() {},
        newChatDraftKey: (id) => `${id}:new-chat`,
        noteOpenedChat() {},
        openedChat: () => ({ host: 'a', standIn: false }),
        pickChatHost: (_store, id) => picked.push(id),
        whereNewChat: () => null,
      },
      '../runtime/newChatContext': { newChatContext: () => [], setNewChatContext() {}, useNewChatContext: () => [] },
      '../runtime/issueProject': {
        hostRepositories: () => [],
        issueHosts: () => [],
        projectIssues: new Map(),
        useIssueProjects: () => () => true,
        issueFrom: () => ({}),
        useProjectIssue: () => null,
      },
      '../runtime/startChat': { startChat: async () => 'chat' },
      '../runtime/useAgentDraft': { useAgentDraft: () => ({ settings: {}, change() {} }) },
    })
    const draw = () => hooks.render(() => NewChat())
    const chip = () => nodes(find(draw(), 'Composer').props.header).find((node) => node.props?.label === 'Mac mini')
    return { draw, chip, picked, dispose: hooks.dispose }
  }
  const single = screen(paired.slice(0, 1))
  assert.equal(single.chip(), undefined)
  single.dispose()
  const several = screen(paired)
  several.chip().props.onPress()
  const sheet = find(several.draw(), 'Sheet')
  assert.equal(sheet.props.open, true)
  const options = nodes(sheet).filter((node) => node.type === 'SheetOption')
  assert.deepEqual(
    options.map(({ props }) => [props.title, props.help, props.selected, props.disabled]),
    [
      ['Mac mini', 'Online', true, false],
      ['Server', 'Needs an update', false, true],
      ['Laptop', 'Offline', false, true],
    ],
  )
  options[0].props.onPress()
  assert.deepEqual(several.picked, ['a'])
  several.dispose()
})

/** The real reload hook over a host's event listeners, which the test fires. */
function hostEvents() {
  const listeners = new Set()
  const store = {
    subscribe: (_host, listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  return {
    listeners,
    store,
    tell: (channel, payload) => listeners.forEach((listener) => listener(channel, payload)),
  }
}
const settleReload = () => new Promise((resolve) => setTimeout(resolve, 350))

test('routines and Needs you are read again after the app was away, keeping every part that changed', async () => {
  const hooks = hookHarness()
  const host = hostEvents()
  const calls = []
  const state = {
    ...host.store,
    computers: [{ id: 'a', status: 'online' }],
    chats: [],
    appPreferences: {},
    language: 'en',
    invoke: async (_host, method) => {
      calls.push(method)
      return []
    },
  }
  const { BackgroundWorkProvider } = load(
    'runtime/backgroundWork.tsx',
    'ios',
    {
      react: { ...require('react'), ...hooks.react },
      'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
      './store': { useStore: () => state },
      './needsYouItems': { needsYouModel: () => null },
      '../storage': { readLastVisit: () => 0, readFailuresSeen: () => ({}), saveLastVisit() {} },
    },
    { setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {} },
  )
  hooks.render(() => BackgroundWorkProvider({ children: null }))
  await settle()
  calls.length = 0
  host.tell('background:connection', { connected: true })
  await settleReload()
  for (const method of ['routines.list', 'routines.runs', 'learning.get', 'resources.host'])
    assert.ok(calls.includes(method), `${method} is read again`)
  calls.length = 0
  // A routine and a learned note changing together are both read.
  host.tell('background:changed', {})
  host.tell('memory:changed', {})
  await settleReload()
  assert.ok(calls.includes('routines.list') && calls.includes('learning.get'), calls.join(', '))
  hooks.dispose()
})

test('a screen reads again on its own events and a reconnect, once per burst, and stops when it closes', async () => {
  const hooks = hookHarness()
  const host = hostEvents()
  const reads = []
  const { useHostChanges } = load(
    'runtime/useHostChanges.ts',
    'ios',
    { react: hooks.react, './store': { useLatestStore: () => () => host.store } },
    { setTimeout, clearTimeout },
  )
  hooks.render(() =>
    useHostChanges(
      'a',
      ['forge:changed'],
      (id) => reads.push(id),
      (channel, payload) => channel === 'agent:event' && payload.event.kind === 'result',
    ),
  )
  assert.equal(reads.length, 0, 'the first read stays the screen’s')
  host.tell('workspace:changed', {})
  host.tell('agent:event', { event: { kind: 'text' } })
  await settleReload()
  assert.deepEqual(reads, [])
  for (const [channel, payload] of [
    ['forge:changed', {}],
    ['background:connection', { connected: true }],
    ['agent:event', { event: { kind: 'result' } }],
  ]) {
    host.tell(channel, payload)
    host.tell(channel, payload)
    await settleReload()
  }
  assert.deepEqual(reads, ['a', 'a', 'a'])
  hooks.dispose()
  assert.equal(host.listeners.size, 0)
})

test('one held change a host refuses does not keep the others waiting', async () => {
  const writes = scopeModules()['./settingScopeWrites']
  const stored = writes.queueWrites(undefined, [
    { host: 'c', path: 'threadsStartThreads', value: false, at: 1 },
    { host: 'c', path: 'memory', value: true, at: 1 },
  ])
  const field = (path, value) => ({ path, value, schema: { type: 'boolean' }, agentMayChange: false })
  const saved = []
  const done = await writes.flushQueuedWrites(stored, 'c', {
    snapshot: async () => ({ settings: [field('threadsStartThreads', true), field('memory', false)] }),
    patch: async (edits) => {
      if (edits.some((edit) => edit.path === 'memory')) throw new Error('Unsupported setting: memory')
      saved.push(...edits.map((edit) => edit.path))
      return { settings: [] }
    },
  })
  assert.deepEqual(saved, ['threadsStartThreads'])
  assert.equal(done.applied, 1)
  // The queue code runs in its own realm, so compare the text rather than the objects.
  assert.equal(JSON.stringify(done.refused), '[{"path":"memory","reason":"Unsupported setting: memory"}]')
  assert.equal(writes.hasQueuedWrites(writes.withoutWrites(stored, done.taken), 'c'), false)
})

test('a row’s save line goes once the held change applied, and does not follow to another host', async () => {
  const hooks = hookHarness()
  const snapshot = {
    protocol: 1,
    settings: [{ path: 'threadsStartThreads', schema: { type: 'boolean' }, value: true, agentMayChange: false }],
  }
  const drafts = {}
  const store = {
    computers: [
      { id: 'a', name: 'Laptop', status: 'online' },
      { id: 'c', name: 'Mini', status: 'offline' },
    ],
    appPreferences: {},
    drafts,
    mayUse: () => true,
    setDraft: (key, value) => {
      drafts[key] = value
    },
    invoke: async () => snapshot,
  }
  const modules = scopeModules()
  const queue = modules['./settingScopeWrites'].SETTING_QUEUE_KEY
  const { useHostSettings } = load('runtime/useHostSettings.ts', 'ios', {
    react: hooks.react,
    './store': { useStore: () => store },
    './toast': load('runtime/toast.ts', 'ios'),
    './settingsModel': settingsModel,
    ...modules,
    '@ramu/shared/settingsCatalog': { catalogEntryFor: () => undefined },
  })
  const render = (id) => hooks.render(() => useHostSettings(id))
  render('a')
  await settle()
  render('a').set('threadsStartThreads', false)
  await settle()
  assert.ok(render('a').write('threadsStartThreads'), 'Mini is offline, so the row says so')
  const held = drafts[queue]
  delete drafts[queue]
  assert.equal(render('a').write('threadsStartThreads'), undefined, 'applied, so nothing to say or retry')
  drafts[queue] = held
  render('c')
  await settle()
  assert.equal(render('c').write('threadsStartThreads'), undefined, 'the line belonged to the other page')
})

test('a row arranges by its leading handle at once, or by its title after a hold', () => {
  const hooks = hookHarness()
  const gesture = () => {
    const made = { handlers: {} }
    const chain = new Proxy(made, {
      get: (target, key) =>
        key in target
          ? target[key]
          : (value) => {
              if (typeof value === 'function') target.handlers[key] = value
              else target[key] = value
              return chain
            },
    })
    return chain
  }
  const imports = {
    react: hooks.react,
    './ui': { T: 'T', tap() {} },
    '../icons': { GripVertical: 'GripVertical' },
    '../theme': theme,
    '../i18n': { useSay: () => (text) => text },
    '@ramu/shared/chat/threadOrder': load('../../../packages/shared/src/chat/threadOrder.ts', 'ios'),
    'react-native-gesture-handler': { Gesture: { Pan: gesture }, GestureDetector: 'GestureDetector' },
  }
  const { DragList } = load('components/DragList.tsx', 'ios', imports, { setInterval, clearInterval })
  const moves = [],
    locks = []
  const scroller = {
    current: { offset: () => 0, scrollBy() {}, edge: () => 0, lock: (locked) => locks.push(locked) },
  }
  const render = () =>
    hooks.render(() =>
      DragList({
        items: [
          { id: 'a', title: 'First' },
          { id: 'b', title: 'Second' },
        ],
        onMove: (...ids) => moves.push(ids),
        scroller,
      }),
    )
  const rows = () => nodes(render()).filter((node) => node.props?.handle)
  const [first, second] = rows()
  const [handle, title] = nodes(first.type(first.props)).filter((node) => node.type === 'GestureDetector')
  assert.ok(find(handle, 'GripVertical'), 'the handle leads the row')
  assert.equal(find(title, 'T').props.children, 'First')
  assert.ok(!('activateAfterLongPress' in handle.props.gesture), 'the handle lifts at once')
  assert.ok(title.props.gesture.activateAfterLongPress > 0, 'a swipe over a title still scrolls')

  const hold = first.props.hold.handlers
  hold.onStart()
  hold.onUpdate({ translationY: 60, absoluteY: 300 })
  // Another row's hold that never began, such as a second finger that moved away, leaves this drag alone.
  second.props.hold.handlers.onFinalize()
  assert.equal(rows()[0].props.lifted, true)
  hold.onEnd()
  hold.onFinalize()
  assert.deepEqual(moves, [['a', 'b']])
  assert.deepEqual(locks, [true, false])
  assert.equal(rows()[0].props.lifted, false)
})

const fallbackWords = sharedModule('providers/fallbackRows')

test('threads a chat has waiting at a limit are one line, with the way to set up a fallback', () => {
  const on = { provider: 'claude-code', model: 'opus', effort: null, accountId: 'default' }
  const until = new Date(2026, 9, 18, 15, 30).getTime()
  const limit = { on, until, moveTo: { ...on, accountId: 'work' }, noFallback: 'limited' }
  const entry = (taskId, extra) => ({
    id: `a:${taskId}`,
    taskId,
    computerId: 'a',
    startedFrom: { taskId: 'chat' },
    ...extra,
  })
  const threads = [
    entry('one', { startLimit: limit }),
    entry('two', { startLimit: limit }),
    entry('worked', { heldAt: limit }),
  ]
  const startLimit = load('../../../packages/shared/src/chat/startLimit.ts', 'ios', {
    '../providers/providers': { providerName: (id) => id },
    './threadStatus': { limitedStartNote: () => [] },
  })
  const pushed = []
  const selected = []
  let access
  let waiting = {
    unbegun: threads.slice(0, 2),
    begun: [threads[2]],
    until: [until, until, until],
    noFallback: 'limited',
  }
  const hooks = hookHarness()
  const module = load('components/LimitMoves.tsx', 'ios', {
    react: hooks.react,
    'expo-router': { useRouter: () => ({ push: (href) => pushed.push(href) }) },
    './ui': new Proxy({}, { get: (_, key) => String(key) }),
    './ChoiceOption': { Option: 'Option', OptionGroup: 'OptionGroup' },
    './BulkModelSheet': { BulkModelSheet: 'BulkModelSheet' },
    '../runtime/settingsModel': { settingsHref: (section, target) => `${section}/${target}` },
    '../runtime/toast': {},
    '../runtime/store': {
      useStore: () => ({
        chats: threads,
        computers: [{ id: 'a', ...(access ? { access } : {}) }],
        catalogs: {},
        select: (id) => selected.push(id),
      }),
    },
    '@ramu/shared/chat/limitPolicy': { LIMIT_CHOICE_TITLE: 'When a usage limit is reached' },
    '@ramu/shared/chat/startLimit': startLimit,
    '@ramu/shared/chat/bulkModelChange': { waitingThreads: () => waiting },
    '@ramu/shared/providers/fallbackRows': fallbackWords,
    '@ramu/shared/providers/modelLabel': {},
    '@ramu/shared/usage/presentation': {},
  })
  const chat = { id: 'a:chat', taskId: 'chat', computerId: 'a' }
  const draw = () => nodes(hooks.render(() => module.WaitingThreadsRow({ chat })))
  const words = () => [draw().find((node) => node.type === 'T').props.children].flat(Infinity).join('')
  const part = (name) => draw().find((node) => node.type?.name === name)
  assert.match(words(), /^3 threads are waiting at a limit until .*30.*\. No fallback model has room\.$/)
  assert.deepEqual(
    [...part('LimitMoves').props.moves.flatMap((move) => [...move.items].map((item) => item.taskId))],
    ['one', 'two'],
    'work done stays unless ticked',
  )
  draw()
    .find((node) => node.type === 'Option')
    .props.onPress()
  assert.equal(part('LimitMoves').props.moves[0].items.length, 3)

  const open = (reason) => {
    module.SetUpFallback({ computerId: 'a', reason }).props.onPress()
    return pushed.at(-1)
  }
  assert.equal(open(part('SetUpFallback').props.reason), 'models/Fallback order')
  assert.equal(open('wait'), 'models/When a usage limit is reached', 'the choice to wait is what to change')
  assert.deepEqual(selected, ['a', 'a'], 'on the computer the threads are on')

  access = 'viewer'
  assert.match(words(), /3 threads are waiting/)
  assert.ok(!part('LimitMoves') && !part('SetUpFallback'), 'a viewer reads it without the buttons')
  assert.equal(module.SetUpFallback({ computerId: 'a', reason: 'limited' }), null)
  waiting = null
  assert.equal(
    hooks.render(() => module.WaitingThreadsRow({ chat })),
    null,
    'and it goes away once there is room',
  )
  hooks.dispose()
})

test('the phone’s fallback order marks each row and warns when none can be used', () => {
  let states = [{ state: 'ready' }, { state: 'limited', until: Date.now() + 60_000 }]
  let none = null
  const saved = []
  const order = [
    { id: '1', provider: 'claude-code', model: 'opus', effort: null },
    { id: '2', provider: 'codex', model: 'gpt', effort: null },
  ]
  const values = { 'fallback.order': order, defaultAutoFallback: true }
  const hooks = hookHarness()
  const { ModelSetSettings } = load('components/ModelSetSettings.tsx', 'ios', {
    react: hooks.react,
    './ui': new Proxy({}, { get: (_, key) => String(key) }),
    './SettingRows': { Hint: 'Hint', RowLabel: 'RowLabel', ChoiceRow: 'ChoiceRow' },
    './SettingHighlight': { SettingHighlight: 'SettingHighlight' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './LoginPicker': { LoginRows: 'LoginRows' },
    './LimitMoves': { resetTime: () => '15:30' },
    '../runtime/useAccountUsage': { useAccountUsage: () => [] },
    '../runtime/correlationId': { correlationId: () => 'new' },
    '../runtime/useFollowing': {},
    '../runtime/modelSets': { MAX_FALLBACKS: 10, nextFallback: () => ({ id: 'next', provider: 'cursor', model: 'c' }) },
    '../runtime/store': {
      useStore: () => ({ catalogs: { a: [{ provider: 'codex', models: [] }] }, appPreferences: {} }),
    },
    '@ramu/shared/chat/limitPolicy': { limitChoiceOf: () => 'switch', limitChoiceSwitches: () => true },
    '@ramu/shared/providers/modelDefaults': {},
    '@ramu/shared/providers/modelVisibility': {},
    '@ramu/shared/providers/providers': { providerName: (id) => id, modelStepLabel: (step) => step.model },
    '@ramu/shared/providers/routing': { fallbackRowStates: () => states, noFallbackOf: () => none },
    '@ramu/shared/providers/fallbackRows': fallbackWords,
    '@ramu/shared/settingsCompatibility': { rowsNameLogins: () => true },
  })
  const host = {
    computerId: 'a',
    state: { status: 'ready', settings: [{ path: 'fallback.order' }] },
    read: (path) => values[path],
    set: (path, value) => saved.push([path, value]),
  }
  const section = nodes(ModelSetSettings({ host, locked: false })).find((node) => node.type?.name === 'FallbackOrder')
  const draw = () => nodes(hooks.render(() => section.type(section.props)))
  const details = () => draw().flatMap((node) => (node.type?.name === 'OrderedRow' ? [node.props.detail] : []))
  assert.equal(draw()[0].props.title, 'Fallback order', 'the row a link lights up')
  assert.deepEqual(details(), ['claude-code · Ready', 'codex · At its limit until 15:30'])
  assert.ok(!draw().some((node) => node.type === 'Button'))
  none = 'limited'
  assert.ok(draw().some((node) => String(node.props?.children).startsWith('No fallback model has room.')))
  draw()
    .find((node) => node.type === 'Button' && node.props.title === 'Add a model')
    .props.onPress()
  assert.equal(saved[0][1].length, 3)
  hooks.dispose()
})

test('a chat at its limit moves in one press, with the held threads that are ticked', async () => {
  const provider = { providerName: (id) => id }
  const startLimit = load('../../../packages/shared/src/chat/startLimit.ts', 'ios', {
    '../providers/providers': provider,
    './threadStatus': { limitedStartNote: () => [] },
  })
  const on = { provider: 'claude-code', model: 'opus', effort: null, accountId: 'default' }
  const choice = { provider: 'codex', model: 'gpt', effort: null, accountId: 'default' }
  const outer = hookHarness()
  const inner = hookHarness()
  let hooks = outer
  const moved = []
  const picked = []
  const chat = {
    ...on,
    id: 'a:chat',
    taskId: 'chat',
    computerId: 'a',
    sessionId: 's',
    effort: '',
    settings: { access: 'full', autoFallback: false },
    items: [{ kind: 'note', wait: true, limit: { retryAt: Date.now() + 60_000, guessed: false } }],
  }
  const { useLimit, LimitDetails } = load('components/LimitTray.tsx', 'ios', {
    react: new Proxy({}, { get: (_, key) => hooks.react[key] }),
    './ui': new Proxy({}, { get: (_, key) => String(key) }),
    './StateNotice': { StateNotice: 'StateNotice' },
    './Composer': { ModelChip: 'ModelChip' },
    './LimitLogins': { LoginSheet: 'LoginSheet', useOtherLogins: () => logins },
    './ChoiceOption': { Option: 'Option', OptionGroup: 'OptionGroup' },
    './SheetOptions': { SheetGroup: 'SheetGroup', SheetOption: 'SheetOption' },
    './LimitMoves': {
      useMoveItems: () => async (items) => void moved.push(items),
      useMoveName: () => () => 'GPT',
      SetUpFallback: 'SetUpFallback',
    },
    './ProviderRouteChip': { useNextRoute: () => ({ choice, noFallback: 'limited' }) },
    '@ramu/shared/providers/fallbackRows': fallbackWords,
    '../runtime/modelPick': modelPick,
    '../runtime/limitTray': {
      limitWaitOf: (items) => items[0].limit,
      limitTrayModel: () => ({ title: 'limitReached', detail: 'limitAutoKnown', autoResume: { value: true } }),
      autoResumeMenu: () => [],
    },
    '../runtime/store': {
      useStore: () => ({
        chats: [chat],
        computers: [{ id: 'a' }],
        appPreferences: {},
        isOnline: () => true,
        setModel: async (...args) => void picked.push(args),
      }),
    },
    '../i18n': {
      fill: (text) => text,
      useT: () => new Proxy({}, { get: (_, key) => String(key) }),
      useSay: () => (text, values) => text.replace('{0}', values?.[0] ?? ''),
    },
    '@ramu/shared/chat/limitPolicy': { autoResumeOverride: (value) => value },
    '@ramu/shared/chat/startLimit': startLimit,
    '@ramu/shared/chat/bulkModelChange': {
      threadsHeldWith: () => ({
        unbegun: [
          { taskId: 'new-1', on },
          { taskId: 'new-2', on },
        ],
        begun: [{ taskId: 'worked', on }],
      }),
    },
  })
  let logins = null
  let follows = null
  // The strip holds the limit and the sheet draws it, so both see the same ticks.
  const render = () => {
    hooks = outer
    const limit = outer.render(() => useLimit(chat, (take) => (follows = take)))
    assert.match(limit.whole, /\. No fallback model has room\.$/, 'the sheet says why nothing takes over')
    const details = nodes(LimitDetails({ chat, limit, onDone: () => {} }))
    const rows = details.find((node) => node.type?.name === 'LimitMoveRows')
    hooks = inner
    return nodes(inner.render(() => rows.type(rows.props)))
  }
  const button = (title) => render().find((node) => node.type === 'Button' && node.props.title === title)
  const ticks = () => render().filter((node) => node.type === 'Option')
  const last = () => moved.at(-1).map((item) => item.taskId)

  assert.deepEqual([...ticks().map((tick) => tick.props.selected)], [true, false], 'work done stays unless ticked')
  assert.equal(render().find((node) => node.type === 'SetUpFallback').props.reason, 'limited')
  button('Switch to GPT').props.onPress()
  assert.deepEqual([...last()], ['chat', 'new-1', 'new-2'])
  await new Promise((resolve) => setTimeout(resolve))
  ticks()[0].props.onPress()
  ticks()[1].props.onPress()
  const chip = () => render().find((node) => node.type === 'ModelChip')
  button('Switch model…').props.onPress()
  assert.equal(chip().props.open, true, 'the model picker opens')
  chip().props.onChange({ provider: 'codex', model: 'gpt', effort: 'high' })
  assert.deepEqual([...last()], ['worked'], 'the chat itself changes as any pick does')
  assert.equal(picked.length, 1)
  follows({ provider: 'claude-code', model: 'opus', effort: 'low' })
  assert.equal(moved.length, 2, 'a change of effort alone moves nothing')
  await new Promise((resolve) => setTimeout(resolve))

  // The line's own button: the place with room as before, with an arrow only where there are other logins.
  const move = () => outer.render(() => useLimit(chat, () => {})).move
  const retry = { label: 'Try anyway', primary: false, disabled: false, onPress: () => {} }
  assert.equal(move().lineAction(retry).label, 'Switch to GPT')
  assert.equal(move().lineAction(retry).more, undefined)
  logins = { list: [{ id: 'work', state: 'room', line: '42% weekly left' }] }
  hooks = outer
  assert.equal(move().lineAction(retry).more.label, 'Choose another login')
  assert.equal(move().lineAction({ ...retry, label: 'Resume', primary: true }).label, 'Resume')
  move().lineAction(retry).more.onPress()
  assert.equal(move().choosing, true, 'the arrow opens the menu and moves nothing')
  assert.equal(moved.length, 2)
  move().pick('work')
  assert.deepEqual([...last()], ['chat', 'worked'], 'the ticked threads go along')
  assert.equal(moved.at(-1)[0].choice.accountId, 'work')
  assert.equal(moved.at(-1)[0].choice.model, 'opus')
  outer.dispose()
  inner.dispose()
})

const barTree = (props, { width = 393, fontScale = 1, textSize = 'normal' } = {}) => {
  const { Header } = load('components/Screen.tsx', 'ios', {
    'react-native': {
      Platform: { OS: 'ios', Version: '26.0' },
      UIManager: { hasViewManagerConfig: () => false },
      StyleSheet: { create: (styles) => styles },
      View: 'View',
      Pressable: 'Pressable',
      useWindowDimensions: () => ({ width, height: 800, fontScale }),
    },
    '../theme': { ...theme, TEXT_SCALE: { normal: 1, larger: 1.25 }, useTheme: () => ({ c: palette, textSize }) },
  })
  return Header({ title: 'A very long thread title that goes on', subtitle: 'A-very-long-host-name.local', ...props })
}
const barParts = (tree) => {
  const all = nodes(tree)
  const title = all.find((node) => node.props?.children === 'A very long thread title that goes on')
  const subtitle = all.find((node) => node.props?.children === 'A-very-long-host-name.local')
  return {
    title,
    subtitle,
    // The title stands in its line, which also holds the mark of what the bar is of.
    column: all.find((node) => [node.props?.children].flat().some((child) => child?.props?.children === title)),
    item: all.find((node) => node.type === 'Pressable' && node.props.style?.width),
    options: find(tree, 'StackScreen').props.options,
  }
}
const buttons = (count) =>
  Array.from({ length: count }, (_, index) => ({
    $$typeof: Symbol.for('react.transitional.element'),
    type: 'Button',
    key: `${index}`,
    props: {},
  }))

test('the thread bar is solid, with no scroll-edge effect over the transcript', () => {
  const thread = barParts(barTree({ solid: true })).options
  assert.equal(thread.headerTransparent, false)
  assert.equal(thread.headerStyle.backgroundColor, 'page')
  assert.equal(thread.headerShadowVisible, false)
  assert.equal(thread.scrollEdgeEffects.top, 'hidden')
  // Other compact bars keep the system's edge.
  assert.equal(barParts(barTree({})).options.scrollEdgeEffects.top, 'soft')
})

test('the thread title and its line share the left edge and stay clear of one to three buttons', () => {
  for (const width of [320, 375, 393, 430]) {
    let last = Infinity
    for (const count of [1, 2, 3]) {
      const { item, column, title, subtitle } = barParts(barTree({ right: buttons(count) }, { width }))
      // Margins and Back, then at least a 44pt button and its spacing for each trailing one.
      assert.ok(item.props.style.width <= Math.max(48, width - 120 - count * 48), `${width} with ${count}`)
      assert.ok(item.props.style.width < last || item.props.style.width === 48)
      last = item.props.style.width
      assert.equal(column.props.style.alignItems, 'flex-start')
      assert.equal(column.props.style.overflow, 'hidden')
      assert.equal(title.props.style.textAlign, 'left')
      assert.equal(subtitle.props.style.textAlign, 'left')
    }
  }
})

test('the bar says what it is of: a mark on one row with its title, and its word aloud', () => {
  const title = 'A very long thread title that goes on and on'
  const props = { title, subtitle: 'ramu', kind: { mark: 'mark', label: 'Project' } }
  const bars = (given, size) => {
    const native = (os) => load('components/Screen.tsx', os, size).Header(given)
    const android = find(native('android'), 'StackScreen').props.options.headerTitle
    const pane = { ...size, './paneContext': { useInDetailPane: () => true } }
    return {
      phone: native('ios'),
      android: typeof android === 'function' ? android() : null,
      tablet: load('components/Screen.tsx', 'ios', pane).Header(given),
    }
  }
  const titleOf = (tree) => nodes(tree).find((node) => node.props?.children === title)
  const sized = (textSize) => ({
    '../theme': { ...theme, TEXT_SCALE: { normal: 1, larger: 1.25 }, useTheme: () => ({ c: palette, textSize }) },
  })
  for (const textSize of ['normal', 'larger'])
    for (const [bar, tree] of Object.entries(bars(props, sized(textSize)))) {
      const drawn = titleOf(tree)
      assert.equal(drawn.props.numberOfLines, 1, bar)
      assert.equal(drawn.props.style.lineHeight, undefined, bar)
      assert.ok(
        nodes(tree).some((node) => node.props?.accessibilityLabel === `Project, ${title}`),
        bar,
      )
      const line = nodes(tree).find((node) => node.props?.mark === 'mark')
      const row = line.type(line.props)
      const [mark, words] = row.props.children
      assert.equal(row.props.style.alignItems, 'center', bar)
      assert.equal(mark, 'mark', bar)
      assert.equal(words.props.children, drawn, bar)
    }
  // A bar without a mark, or with nothing under its title, keeps its two lines.
  for (const [bar, tree] of Object.entries(bars({ title, subtitle: 'ramu' }))) {
    assert.equal(titleOf(tree).props.numberOfLines, 2, bar)
    assert.ok(!nodes(tree).some((node) => node.props?.mark), bar)
  }
  assert.equal(titleOf(bars({ title, kind: props.kind }).phone).props.numberOfLines, 2)
})

test('larger text takes one title line and stops growing, so the bar holds both lines', () => {
  const usual = barParts(barTree({}))
  assert.equal(usual.title.props.numberOfLines, 2)
  for (const size of [{ fontScale: 1.35 }, { textSize: 'larger' }, { fontScale: 3 }]) {
    const { title, subtitle } = barParts(barTree({}, size))
    assert.equal(title.props.numberOfLines, 1)
    assert.equal(title.props.maxFontSizeMultiplier, 1.2)
    assert.equal(subtitle.props.maxFontSizeMultiplier, 1.2)
  }
  assert.equal(barParts(barTree({}, { textSize: 'larger' })).title.props.style.lineHeight, 19)
})

const rerunOf = (part) => ({ id: 'r', url: '', state: 'done', note: { text: '' }, ...part })

test('phone pull request card says what came of a re-run, and offers Try again only where it can help', async () => {
  const writeText = await import('../../../packages/shared/src/pullRequestWriteText.ts')
  const calls = []
  const opened = []
  const show = async (item) => {
    const hooks = hookHarness()
    const card = {
      id: 'c',
      url: 'https://github.com/o/r/pull/7',
      number: 7,
      title: 'Fix',
      service: 'github',
      items: [{ id: 'i', write: { kind: 'rerun-checks' }, decision: false, state: 'posted', at: 1, ...item }],
    }
    const { PullRequestWritesCard } = load('components/PullRequestWritesCard.tsx', 'ios', {
      react: hooks.react,
      '@ramu/shared/pullRequests': { FORGE_NAMES: { github: 'GitHub' } },
      '@ramu/shared/pullRequestWriteText': writeText,
      '@ramu/shared/checksRerun': realSharedModule('checksRerun'),
      '@ramu/shared/mergeWait': realSharedModule('mergeWait'),
      './MergeWithoutReview': { useMergeWithoutReview: () => async () => {}, confirmMergeWithoutReview() {} },
      './MergeHold': { MergeHoldLine: 'MergeHoldLine', MergeHoldActions: 'MergeHoldActions' },
      '../runtime/feedback': { openLink: async (url) => opened.push(url) },
      '../runtime/store': {
        useStore: () => store,
      },
      './Markdown': { Markdown: 'Markdown' },
      './Screen': { ActionError: 'ActionError' },
      './TranscriptRow': components,
      './ui': components,
    })
    const store = {
      invoke: async (_host, method, ...args) => {
        calls.push([method, ...args])
        return card
      },
      isOnline: () => true,
      subscribe: () => () => {},
    }
    const render = () => hooks.render(() => PullRequestWritesCard({ computerId: 'a', cardId: 'c' }))
    render()
    await new Promise((resolve) => setImmediate(resolve))
    const tree = render()
    const row = nodes(tree).find((node) => typeof node.type === 'function' && node.props.item)
    const line = row.type(row.props)
    const { state, below, actions, children } = line.props
    const inside = [below, actions, children].flatMap(nodes)
    hooks.dispose()
    return {
      text: JSON.stringify([state.text, inside.map((node) => node.props.children)]),
      tone: state.tone,
      error: inside.some((node) => node.type === 'ActionError'),
      actions: inside.filter((node) => node.type === 'RowAction').map((node) => node.props),
    }
  }
  // Open, the way to the pull request itself, is on every row.
  const labels = (row) => row.actions.map((action) => action.label).filter((label) => label !== 'Open')

  const running = await show({ rerun: rerunOf({ note: { text: 'Checks are already running again.' } }) })
  assert.match(running.text, /Checks are already running again\./)
  assert.deepEqual([labels(running), running.error], [[], false])

  const waiting = await show({ rerun: rerunOf({ state: 'waiting', note: { text: 'Re-runs when it finishes.' } }) })
  assert.match(waiting.text, /Waiting for checks/)
  assert.deepEqual(labels(waiting), ['Cancel re-run'])
  waiting.actions[0].onPress()
  assert.equal(JSON.stringify(calls.at(-1)), JSON.stringify(['forge.dismissWrites', 'c', ['i']]))

  const elsewhere = await show({
    state: 'failed',
    error: 'x',
    retry: false,
    rerun: rerunOf({ state: 'failed', checks: [{ name: 'Vercel', url: 'https://vercel.com/1' }] }),
  })
  assert.deepEqual(labels(elsewhere), ['Open Vercel', 'Dismiss'])
  assert.deepEqual([elsewhere.error, elsewhere.tone], [false, 'muted'])
  elsewhere.actions[0].onPress()
  assert.deepEqual(opened, ['https://vercel.com/1'])

  const refused = await show({
    state: 'failed',
    error: 'x',
    rerun: rerunOf({ state: 'failed', note: { text: '502' } }),
  })
  assert.deepEqual([labels(refused), refused.error], [['Dismiss', 'Try again'], true])

  // A merge on hold keeps waiting: why and its steps come from the hold, with Cancel and no Try again.
  const merge = { id: 'm', url: '', state: 'waiting', method: 'squash', note: { text: 'CI failed' } }
  const onHold = await show({ merge: { ...merge, hold: { reason: 'checks', checks: [] } } })
  assert.match(onHold.text, /On hold/)
  assert.deepEqual([labels(onHold), onHold.error, onHold.tone], [['Cancel merge'], false, 'warn'])
  assert.deepEqual([(await show({ merge: { ...merge, state: 'merged' } })).tone], ['good'])

  // A host from before this sends no re-run, only the state and the error.
  const older = await show({ state: 'failed', error: 'No run failed' })
  assert.match(older.text, /No run failed/)
  assert.deepEqual(labels(older), ['Dismiss', 'Try again'])
})

test('phone pull request page reads and cancels a re-run that waits, and shows none on an older host', async () => {
  for (const older of [false, true]) {
    const hooks = hookHarness()
    const calls = []
    const waiting = rerunOf({ state: 'waiting' })
    const store = {
      invoke: async (_host, method) => {
        calls.push(method)
        if (older) throw new Error(`Unknown method ${method}`)
        return method === 'forge.checksRerun' ? waiting : undefined
      },
    }
    const { useChecksRerun } = load('components/MergeWaitNotice.tsx', 'ios', {
      react: hooks.react,
      '../runtime/store': { useStore: () => store },
      './Screen': { ActionError: 'ActionError' },
      './ui': components,
    })
    const read = () => hooks.render(() => useChecksRerun('a', 't', 'r', 'u'))
    assert.equal(read().rerun, null)
    await new Promise((resolve) => setImmediate(resolve))
    const now = read()
    assert.equal(now.rerun, older ? null : waiting)
    if (!older) {
      await now.cancel()
      assert.ok(calls.includes('forge.cancelChecksRerun'))
    }
    hooks.dispose()
  }
})

/** The phone's hook for "Run in background", with a host that records the call and answers as `answer` does. */
function moveCommand({ answer = () => Promise.resolve(true), access, online = true, language = 'en' } = {}) {
  const calls = []
  const errors = []
  const store = {
    language,
    computers: [{ id: 'host', access }],
    isOnline: () => online,
    invoke: (...args) => (calls.push(args), answer()),
  }
  const { useMoveCommand } = load(
    'runtime/useMoveCommand.ts',
    'ios',
    {
      react: { useMemo: (make) => make() },
      './store': { useLatestStore: () => () => store, useStoreValue: (read) => read(store) },
      './toast': { showError: (message) => errors.push(message) },
      '@ramu/shared/i18n': { translate: (to, text) => (to === 'id' ? `id:${text}` : text) },
    },
    { Error },
  )
  const chat = { computerId: 'host', sessionId: 's', provider: 'claude-code', status: 'running' }
  return { calls, errors, move: (over) => useMoveCommand({ ...chat, ...over }) }
}

test('the phone offers Run in background only where it can work, and asks the host for that call', async () => {
  const on = moveCommand()
  await on.move()('toolu_1')
  assert.deepEqual(on.calls, [['host', 'agent.backgroundTool', 's', 'toolu_1']])
  assert.equal(on.move({ provider: 'codex' }), undefined)
  assert.equal(on.move({ status: 'needs-input' }), undefined)
  assert.equal(on.move({ sessionId: undefined }), undefined)
  assert.equal(moveCommand({ access: 'viewer' }).move(), undefined)
  assert.equal(moveCommand({ online: false }).move(), undefined)
})

test('a move the host refuses, or one that loses the connection, is said in the person’s language', async () => {
  const fail = async (message) => {
    const phone = moveCommand({ language: 'id', answer: () => Promise.reject(new Error(message)) })
    await phone.move()('toolu_1')
    return phone.errors
  }
  assert.deepEqual(await fail('This command can’t be moved to the background. It may have just finished.'), [
    'id:This command can’t be moved to the background. It may have just finished.',
  ])
  assert.deepEqual(await fail('Connection lost before the host answered'), [
    'id:The connection dropped before the host answered. It may have done this already, so check before trying again.',
  ])
})

test('the phone’s quiet button says it is moving until the host answers, without an underline', async () => {
  const hooks = hookHarness()
  const { QuietLink } = load('components/QuietLink.tsx', 'ios', {
    react: hooks.react,
    './ui': { T: 'T', tap() {} },
  })
  let answer
  let presses = 0
  const render = () =>
    hooks.render(() =>
      QuietLink({
        label: 'Run in background',
        busyLabel: 'Moving to background…',
        onPress: () => (presses++, new Promise((resolve) => (answer = resolve))),
      }),
    )
  const shown = () => {
    const button = render()
    const words = nodes(button.props.children({ pressed: false })).filter((node) => node.type === 'T')
    return { button, words }
  }
  const rest = shown()
  assert.equal(rest.words[0].props.children, 'Run in background')
  assert.equal(rest.words[0].props.tone, 'text2')
  assert.equal(rest.words[0].props.style, undefined)
  // At least 44 points to press: the words' line and padding, and the slop above and below.
  assert.ok(rest.button.props.hitSlop.top + rest.button.props.hitSlop.bottom + 22 >= 44)
  rest.button.props.onPress()
  const moving = shown()
  assert.equal(moving.words[0].props.children, 'Moving to background…')
  assert.equal(moving.button.props.disabled, true)
  assert.equal(moving.button.props.accessibilityState.busy, true)
  answer()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(shown().words[0].props.children, 'Run in background')
  assert.equal(presses, 1)
})

test('with tool calls hidden, the phone’s status line carries Run in background for the running command', () => {
  const hooks = hookHarness()
  const moved = []
  const { WorkingLine } = load('components/WorkingLine.tsx', 'ios', {
    react: hooks.react,
    '@ramu/shared/chat/agentActivity': { elapsedText: () => '1s' },
    '@ramu/shared/chat/helperPresentation': { holdsTurn: () => false },
    '../runtime/store': { useStore: () => ({ language: 'en', isOnline: () => true }) },
    '../runtime/threadActivity': { mobileThreadActivity: () => ({ helpers: [] }) },
    '../runtime/useMoveCommand': { useMoveCommand: () => (id) => moved.push(id) },
    './Motion': { Shimmer: 'Shimmer' },
  })
  const line = (call, extra, props) => {
    const tree = hooks.render(() =>
      WorkingLine({
        chat: { computerId: 'a', status: 'running', activityLabel: 'Working', items: [], call, ...extra },
        inline: true,
        callShown: true,
        ...props,
      }),
    )
    return {
      words: find(tree, 'Shimmer')?.props.children,
      button: nodes(tree).find((node) => node.type?.name === 'QuietLink'),
    }
  }
  const now = { id: 'now', words: 'Run tests', icon: 'terminal', movable: true }
  line(now).button.props.onPress()
  assert.deepEqual(moved, ['now'])
  assert.equal(line({ ...now, movable: false }).button, undefined)
  // The row carries words and button together while the steps are open; otherwise the line has both.
  const shownSteps = { has: (id) => id === 'now', subscribe: () => () => {} }
  const steps = (open) => ({ open, toggle() {} })
  const both = ({ words, button }) => [!!words?.startsWith('Run tests'), !!button]
  assert.deepEqual(both(line(now, {}, { shownSteps, steps: steps(true) })), [false, false])
  assert.deepEqual(both(line(now, {}, { shownSteps, steps: steps(false) })), [true, true])
  assert.deepEqual(both(line(now, {}, { shownSteps: { ...shownSteps, has: () => false }, steps: steps(true) })), [
    true,
    true,
  ])
  assert.deepEqual(both(line(now, { messageLast: true }, { shownSteps, steps: steps(true) })), [true, true])
  assert.deepEqual(both(line(now, { compacting: true })), [false, false])
})
