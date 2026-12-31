import { ASKER_PROVIDERS, ASKER_STAYS } from '@ramu/shared/providers/askers'
import { Spinner } from './Spinner'
import { isDefaultStep, listedSteps } from '@ramu/shared/providers/presetOrder'
import type { Attachment } from '@ramu/shared/types'
import { Glass } from './Glass'
import {
  glimpsedFile,
  oneLine,
  queuedRowText,
  queuedText,
  queueHeader,
  queuedWaitText,
  sendable,
  sendAllChoice,
  type SendAllKind,
} from '@ramu/shared/chat/queueActions'
import { SendAll } from './SendAll'
import { useAttachmentThumbnail } from './useAttachmentThumbnail'
import { isModelListed } from '@ramu/shared/providers/modelVisibility'
import { choosesSpeed, isOver, limitedLast, loginReadings, peakFor } from '@ramu/shared/providers/routing'
import { effortName } from '@ramu/shared/providers/providers'
import { ProviderRouteChip, useNextRoute } from './ProviderRouteChip'
import { useAccountUsage } from '../runtime/useAccountUsage'
import { REFERENCE_APPEARANCE } from '@ramu/shared/chat/presentation'
import {
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { router, useFocusEffect } from 'expo-router'
import {
  Image,
  Alert,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  ActionSheetIOS,
  type TextStyle,
  View,
  AccessibilityInfo,
} from 'react-native'
import { Pressable as NativePressable } from 'react-native-gesture-handler'
import { pickModel, sameChoice, withOptions } from '../runtime/modelPick'
import { attachmentPreview } from '../runtime/attachmentPreviews'
import {
  attachmentFailures,
  isPicture,
  photoLibraryOptions,
  pickedMedia,
  type PickedFile,
} from '../runtime/pickedFiles'
import { uploadFile } from '../runtime/uploadFile'
import { fieldScrolls } from '../runtime/messageField'
import { arrivedAs, isWanted, standIn, subscribeArrivals } from '../runtime/messageUploads'
import { isUploading } from '@ramu/shared/outbox'
import { usePastedFiles, type PastedFile } from '../runtime/paste'
import { useHardwareSendKeys } from '../runtime/hardwareKeys'
import { MenuView } from '@react-native-menu/menu'
import { markdownRuns, type MarkdownMark } from '@ramu/shared/chat/markdownRuns'
import { editShown, shownDraft, type ShownAtom } from '../runtime/inlineQuotes'
import { findCredentials, replaceCredentials, secretReference, type CredentialMatch } from '@ramu/shared/secrets'
import { SecretGuardNotice, SecretSheet } from './SecretSheet'
import { formatSize } from '@ramu/shared/formatSize'
import { fileContextKey } from '@ramu/shared/chat/fileContext'
import { typedPullRequest } from '@ramu/shared/chat/linkChips'
import { SuggestionList, useComposerSuggest } from './ComposerSuggest'
import { SwipeToRemove } from './SwipeToRemove'
import {
  ArrowUp,
  ListEnd,
  Pencil,
  ChevronRight,
  FileText,
  Paperclip,
  Check,
  ChevronDown,
  Clock,
  CornerDownRight,
  Flag,
  Pause,
  Play,
  Layers,
  Plus,
  Quote,
  ShieldCheck,
  LockOpen,
  Square,
  Trash2,
  X,
  Camera,
  ClipboardPaste,
  Image as ImageIcon,
  SlidersHorizontal,
  Sparkles,
  Shuffle,
  Zap,
} from '../icons'
import {
  DEFAULT_AGENT_SETTINGS,
  type AgentProvider,
  type AgentSettings,
  type ChatGoal,
  type FileContext,
  type QueuedMessage,
  type SkillInfo,
} from '@ramu/shared/types'
import { ROW_FONT_LIMIT, font, radius, slopFor, space, useTheme } from '../theme'
import { providerNames } from '../runtime/types'
import {
  beginUpload,
  deliverUpload,
  endUpload,
  failArriving,
  isDropped,
  settleArriving,
  setArrivingFiles,
  takeArriving,
  usePendingUpload,
} from '../runtime/pendingUploads'
import { useLatestStore, useStore, useStoreFields } from '../runtime/store'
import { registerBox, returnUnsent, withUnsent, type UnsentDraft } from '../runtime/unsentDraft'
import { BUSY_MODE_DEVICE_KEY, resolveBusyMode } from '../runtime/busyMode'
import { sharedValue } from '@ramu/shared/sharedFields'
import { useModelFlow } from '../runtime/useModelFlow'
import { fill, useT, useSay } from '../i18n'
import { translate, type TranslationValues } from '@ramu/shared/i18n'
import { Chip, IconButton, Pill, Row, Segmented, Sheet, T, Toggle, tap, type Icon, SheetScrollView, Button } from './ui'
import type { QueuedEdit } from './queuedEdit'
import { modelListNotice } from '@ramu/shared/providers/hostCatalogs'
import { modelTags } from '@ramu/shared/providers/modelTags'
import { modelLabel as pickerLabel, modelSearchText, shortModelName } from '@ramu/shared/providers/modelLabel'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { SheetGroup, SheetOption } from './SheetOptions'

const ACCESS_MODES = [
  {
    key: 'edits',
    label: 'Allow edits',
    help: 'Edits files on its own. Asks before every command.',
    icon: Pencil,
  },
  {
    key: 'auto',
    label: 'Auto',
    help: 'Handles routine steps on its own where the provider can tell them apart. Asks before anything else.',
    icon: ShieldCheck,
  },
  {
    key: 'full',
    label: 'Full access',
    help: 'Edits and runs commands without stopping to ask.',
    icon: LockOpen,
  },
] as const
import { useKeyboardHeight } from './Keyboard'
import { ProviderIcon } from './Logos'
import { EffortRow } from './EffortRow'
import { FileIcon } from './FileIcon'
import { useOpenFile } from '../runtime/openFile'
import { AutoResumeRows } from './LimitTray'
import { AccountRow, AccountRows } from './AccountRows'
import { LoginBadge, useThreadLoginBadge } from './LoginBadge'
import { goalContinues, goalRowStatus, isUserPaused } from '@ramu/shared/chat/goalHold'
import { DictationStatus, MicButton } from './DictationControls'
import { dictationBusy } from '@ramu/shared/voice/dictation'
import {
  prepareVoiceModel,
  useDictation,
  useMicControl,
  useVoiceCapability,
  useVoiceSettings,
} from '../runtime/useDictation'
import { ImagePreview } from './ImagePreview'
import { GalleryItem, ImageGalleryProvider } from './ImageGallery'
import { AttachmentTextSheet } from './AttachmentTextSheet'
import { QuoteSheet } from './QuoteSheet'
import { afterDismissals } from '../runtime/presentation'

export interface ModelChoice {
  provider: AgentProvider
  model: string
  effort: string
  settings?: Pick<AgentSettings, 'access' | 'autoFallback' | 'serviceTier' | 'accountId'>
}

export function modelLabel(m: ModelChoice) {
  return m.model || providerNames[m.provider]
}

/** A model's clean name and route, as the desktop's pickers show them, and what search reads. */
const routedName = (provider: AgentProvider, model: { id: string; name: string }) => {
  const { name, route } = pickerLabel({ provider, id: model.id, name: model.name })
  return { label: name, route, search: modelSearchText({ provider, id: model.id, name: model.name }) }
}

/** Rows an iOS model list draws at a time; the native sheet scrolls them. */
const MODEL_PAGE = 60
/** Models each provider shows on the picker's first page before "All N models". */
const MODELS_PER_PROVIDER = 4

type ModelRow = {
  provider: AgentProvider
  model: string
  label: string
  /** Who serves it when OpenCode routes to another provider ("OpenRouter"); shown in place of the id. */
  route: string | null
  /** Its names, route, provider and id, for search. */
  search: string
  efforts: string[]
  isDefault: boolean
  defaultEffort: string
  /** The speeds the provider lists for it, so Claude's Fast is offered only on models that have it. */
  serviceTiers?: string[]
  tags: import('@ramu/shared/providers/modelTags').ModelTags
}

type ModelStep = {
  step: import('@ramu/shared/types').ModelPreferences['sets'][number]['steps'][number]
  model: ModelRow
}

/**
 * The composer's controls, as the desktop's message box: the model, with its permissions, is a quiet pill, and Attach, the
 * microphone and Send are circles, all 32pt drawn so the row lines up, and 44pt to touch.
 */
const COMPOSER_CHIP = 32
const COMPOSER_CHIP_SLOP = { top: 6, bottom: 6, left: 2, right: 2 }
const FIELD_LINE = 21
// The message field grows to this height, then scrolls: whole lines, so none is cut in half at its end.
const FIELD_MAX_HEIGHT = FIELD_LINE * 6

/** In place of the models: why there are none to choose from, and what helps. */
function NoModels({ computerId, onLeave }: { computerId: string; onLeave?: () => void }) {
  const store = useStore()
  const say = useSay()
  const list = store.modelLists?.[computerId]
  const offline = !store.isOnline(computerId)
  const notice = offline
    ? 'Reconnect this host to choose a model.'
    : (modelListNotice(list ? list.state : 'loading') ?? 'Every model of this host is hidden in Settings › Providers.')
  const signIn = !offline && list?.state === 'none'
  const again = !offline && (list?.state === 'none' || list?.state === 'failed')
  return (
    <View style={{ padding: space.l, gap: space.m, alignItems: 'flex-start' }}>
      <T tone="text2" accessibilityLiveRegion="polite">
        {say(notice)}
      </T>
      {signIn && onLeave ? (
        <Button
          kind="secondary"
          title={say('Set up a provider')}
          onPress={() => {
            // Settings shows the selected host's providers.
            store.select(computerId)
            onLeave()
            afterDismissals(() => router.push('/settings/providers'))
          }}
        />
      ) : null}
      {again ? (
        <Button
          kind="secondary"
          title={list?.reading ? say('Trying again…') : say('Try again')}
          disabled={list?.reading}
          // A host that answered with nothing asks its providers again.
          onPress={() => store.readModelList(computerId, list?.state === 'none')}
        />
      ) : null}
    </View>
  )
}

/**
 * The model picker shows each provider's first models, with the rest of a provider one tap further and a search across
 * all of them, so it never draws hundreds of rows at once (OpenCode lists very many). Every tap only selects. The bar
 * under the list always says what is selected, with its effort already set, and its one button
 * saves all of it as one change. Closing the picker any other way changes nothing.
 */
export function ModelChip({
  value: saved,
  onChange,
  computerId,
  limited,
  logins = true,
  loginPending = false,
  asks = false,
  open: opened,
  onClose,
  access: offersAccess = false,
}: {
  value: ModelChoice
  /** The thread's permissions are chosen in the picker too, and the chip marks them, in place of a chip of their own. */
  access?: boolean
  /** The thread is held at this provider's usage limit: the chip carries a small "Limit reached" marker. */
  limited?: boolean
  onChange: (m: ModelChoice) => void
  computerId?: string
  /** False where the host picks its own login, or the login is set up beside the chip, so the picker offers none. */
  logins?: boolean
  /** The thread has not started and names no login: it gets one when it starts, so no login is marked as its own. */
  loginPending?: boolean
  /** The thread answers someone who may only ask, so only providers that can hold it to that are offered. */
  asks?: boolean
  /**
   * Opens the picker from elsewhere, for a sheet that steps aside for it; the chip itself is then not drawn. `onClose`
   * says when it has gone, saved or not.
   */
  open?: boolean
  onClose?: () => void
}) {
  const store = useStore()
  const t = useT()
  const say = useSay()
  const catalog = store.catalogs[computerId ?? store.selected]
  const visible = store.appPreferences[computerId ?? store.selected]?.visibleModels
  // What is picked while the picker is open, and then until it has been saved.
  const [draft, setDraft] = useState<ModelChoice | null>(null)
  // iOS can report a sheet's closing a second time, later: only the first one counts, so it never undoes a save.
  const showing = useRef(false)
  const saving = useRef(false)
  const value = draft ?? saved
  const login = useThreadLoginBadge(
    computerId ?? store.selected,
    value.provider,
    value.settings?.accountId,
    logins && !(loginPending && !value.settings?.accountId),
  )
  const models = useMemo<ModelRow[]>(
    () =>
      (catalog ?? []).flatMap((p) =>
        (asks && !ASKER_PROVIDERS.has(p.provider) ? [] : p.models)
          .filter((m) => {
            const inUse = p.provider === saved.provider && (m.id === saved.model || (!saved.model && m.isDefault))
            return inUse || isModelListed(visible, { provider: p.provider, id: m.id })
          })
          .map((m) => ({
            provider: p.provider,
            model: m.id,
            ...routedName(p.provider, m),
            efforts: m.efforts as string[],
            isDefault: m.isDefault,
            defaultEffort: (m.defaultEffort ?? '') as string,
            ...(m.serviceTiers ? { serviceTiers: m.serviceTiers } : {}),
            tags: modelTags(m),
          })),
      ),
    [catalog, visible, saved.provider, saved.model, asks],
  )
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const [provider, setProvider] = useState<AgentProvider | null>(null)
  const [choosingAccount, setChoosingAccount] = useState(false)
  const [query, setQuery] = useState('')
  const hostId = computerId ?? store.selected
  const prefs = store.modelPrefs[hostId]
  const list = store.modelLists?.[hostId]
  const missing = !!list && list.state !== 'ready'
  const readModelList = store.readModelList
  // The picker says why there is no list; opening it asks for one again.
  useEffect(() => {
    if ((open || opened) && missing) readModelList(hostId)
  }, [open, opened, missing, hostId, readModelList])
  // This phone's own choice, then the shared mobile setting, then the computer's. Changing it here only changes the list.
  const flow = useModelFlow(hostId).effective.value
  const [mode, setMode] = useState<'model' | 'effort'>(flow)
  useEffect(() => setMode(flow), [flow])
  const [setId, setSetId] = useState(prefs?.defaultSetId ?? '')
  const set = prefs?.sets.find((entry) => entry.id === setId) ?? prefs?.sets[0]
  // An empty model means "the provider's default": show which model that is rather than just the provider.
  const modelOf = (choice: ModelChoice) =>
    models.find((m) => m.provider === choice.provider && m.model === choice.model) ??
    (choice.model ? undefined : models.find((m) => m.provider === choice.provider && m.isDefault))
  const current = modelOf(value)
  // The list keeps the order it opened with, so a row never moves away from the finger that picked it.
  const first = modelOf(saved)
  const label = current?.label ?? modelLabel(value)
  const effort = value.effort || current?.defaultEffort || ''
  const same = sameChoice(value, saved)
  const accessMode =
    ACCESS_MODES.find((mode) => mode.key === (value.settings?.access ?? DEFAULT_AGENT_SETTINGS.access)) ??
    ACCESS_MODES[2]
  const AccessMark = accessMode.icon
  const steps = (set ? listedSteps(set) : []).flatMap((step) => {
    const model = modelOf({ provider: step.provider, model: step.model, effort: '' })
    return model && (!step.effort || model.efforts.includes(step.effort)) ? [{ step, model }] : []
  })
  const inSteps = steps.length > 1 && mode === 'model'
  const stepOf = (choice: ModelChoice) => {
    const model = modelOf(choice)
    const level = choice.effort || model?.defaultEffort || ''
    return steps.findIndex(
      (entry) => entry.model === model && (entry.step.effort || model?.defaultEffort || '') === level,
    )
  }
  const step = inSteps ? stepOf(value) : -1
  const hide = () => {
    showing.current = false
    setOpen(false)
    setProvider(null)
    setChoosingAccount(false)
    setQuery('')
    onClose?.()
  }
  const controlled = opened !== undefined
  useEffect(() => {
    if (!opened) return
    showing.current = true
    setOpen(true)
  }, [opened])
  const cancel = () => {
    if (!showing.current) return
    hide()
    setDraft(null)
  }
  // The picker closes first and the choice is saved once it has gone: a model change mid-conversation asks for
  // confirmation, and iOS cannot show that alert over a full-screen picker that is still closing, so it was dropped.
  const save = () => {
    if (!showing.current || same) return
    const choice = value
    hide()
    saving.current = true
    setTimeout(
      () => {
        saving.current = false
        setDraft(null)
        onChange(choice)
      },
      Platform.OS === 'ios' ? 450 : 0,
    )
  }
  // A limit can cover one group of a provider's models, so each row says whether its own is out.
  const usage = useAccountUsage(hostId, open && store.isOnline(hostId))
  const binaries = store.appPreferences[hostId]?.providerBinaries
  const { provider: onProvider } = value
  const onLogin = value.settings?.accountId
  const atLimit = useCallback(
    (m: Pick<ModelRow, 'provider' | 'model'>) => {
      const own = loginReadings(usage, m.provider, m.provider === onProvider ? onLogin : undefined, binaries)
      return isOver(peakFor(own, m.provider, m.model), null)
    },
    [usage, onProvider, onLogin, binaries],
  )
  // A provider with nothing left comes after the others.
  const providers = useMemo(() => {
    const listed = (Object.keys(providerNames) as AgentProvider[]).flatMap((p) =>
      models.filter((m) => m.provider === p),
    )
    return [...new Set(limitedLast(listed, atLimit).map((m) => m.provider))].map((p) => ({
      provider: p,
      count: models.filter((m) => m.provider === p).length,
    }))
  }, [models, atLimit])
  // One provider's models, or with a query and no provider every model that matches, across providers.
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!provider && !needle) return []
    return limitedLast(
      models.filter((m) => (!provider || m.provider === provider) && (!needle || matchesWords(m.search, needle))),
      atLimit,
    )
  }, [models, provider, query, atLimit])
  const title = choosingAccount ? say('Account') : provider ? providerNames[provider] : say('Model')
  const back =
    provider || choosingAccount
      ? () => {
          setProvider(null)
          setChoosingAccount(false)
          setQuery('')
        }
      : undefined
  const providerCount = provider ? models.filter((m) => m.provider === provider).length : models.length
  const searchProps = {
    value: query,
    onChangeText: setQuery,
    placeholder: provider
      ? say('Search {0} {1} models', { 0: providerCount, 1: providerNames[provider] })
      : say('Search {0} models', { 0: providerCount }),
  }
  const [limit, setLimit] = useState(MODEL_PAGE)
  useEffect(() => setLimit(MODEL_PAGE), [provider, query])
  const modelRow = (m: ModelRow) => {
    const selected = current?.provider === m.provider && current.model === m.model
    return (
      <Row
        key={`${m.provider}:${m.model}`}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        onPress={() => {
          tap()
          if (!selected) setDraft(pickModel(value, m, choosesSpeed(m.provider, m)))
        }}
      >
        <ProviderIcon provider={m.provider} size={16} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <T weight={selected ? '600' : '400'} numberOfLines={1} style={{ flexShrink: 1 }}>
              {m.label}
            </T>
            {atLimit(m) ? <Pill tone="need">{say('Limit reached')}</Pill> : null}
            {m.tags.legacy ? <Pill>{say('Legacy')}</Pill> : null}
            {m.tags.isNew ? (
              <Pill tone="accent" wash={c.accentWash}>
                {say('New')}
              </Pill>
            ) : null}
            {m.tags.retires ? (
              <Pill tone="need">
                {say('Retires {0}', {
                  0: new Date(m.tags.retires).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                })}
              </Pill>
            ) : null}
          </View>
          <T size={font.caption} tone="text2" mono={!m.route} numberOfLines={1}>
            {m === first ? `${say('In use now')} · ${m.route ?? m.model}` : (m.route ?? m.model)}
          </T>
        </View>
        {selected ? <Check size={17} color={c.accent} /> : null}
      </Row>
    )
  }
  return (
    <>
      {controlled ? null : (
        <NativePressable
          accessibilityRole="button"
          accessibilityLabel={
            say('Model: {0}', { 0: effort ? `${label}, ${say(effortName(effort))}` : label }) +
            (login ? `, ${say('Account')}: ${login.name}` : '') +
            (offersAccess ? `, ${translate(store.language, 'Permissions: {0}', { 0: say(accessMode.label) })}` : '') +
            (limited ? `, ${t.limitReached}` : '')
          }
          onPress={() => {
            // A choice being saved goes first; a picker opened over it would hide its confirmation.
            if (saving.current) return
            showing.current = true
            setOpen(true)
          }}
          hitSlop={COMPOSER_CHIP_SLOP}
          // A quiet pill, filled only while pressed. It gives way first, so Send keeps its room on a narrow phone; inside
          // it the effort goes before the model's name does.
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            flexShrink: 1,
            minWidth: 0,
            overflow: 'hidden',
            gap: 5,
            height: COMPOSER_CHIP,
            paddingHorizontal: space.s,
            borderRadius: radius.full,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <ProviderIcon provider={value.provider} size={14} />
          <T
            maxFontSizeMultiplier={ROW_FONT_LIMIT}
            size={font.control}
            // The tray above the composer says "Limit reached" and when it lifts; the chip only marks it.
            tone={limited ? 'need' : 'text2'}
            numberOfLines={1}
            style={{ maxWidth: 150, flexShrink: 0 }}
          >
            {shortModelName(label)}
          </T>
          {effort ? (
            <T
              size={font.control}
              tone="text3"
              numberOfLines={1}
              ellipsizeMode="clip"
              style={{ flexShrink: 1, minWidth: 0 }}
            >
              {say(effortName(effort))}
            </T>
          ) : null}
          {login ? <LoginBadge badge={login.badge} /> : null}
          {offersAccess ? <AccessMark size={13} color={c.text2} strokeWidth={1.8} style={{ flexShrink: 0 }} /> : null}
          <ChevronDown size={12} color={c.text3} style={{ flexShrink: 0 }} />
        </NativePressable>
      )}
      <Sheet
        open={open}
        onClose={cancel}
        title={title}
        // Full height, with room for the keyboard while searching: a long model list is a task, not a drawer.
        presentation="screen"
        // The list scrolls by itself, above the bar.
        scroll={false}
        search={choosingAccount ? undefined : searchProps}
        // A provider's models and the accounts are one level down: the back arrow returns to the picker's first page.
        onBack={back}
      >
        <View style={{ flex: 1 }}>
          <SheetScrollView style={{ flex: 1 }}>
            {choosingAccount ? (
              <AccountRows
                computerId={hostId}
                provider={value.provider}
                model={current?.model ?? value.model}
                accountId={value.settings?.accountId}
                onPick={(accountId) => setDraft(withOptions(value, { accountId }))}
                onLeave={cancel}
              />
            ) : provider || query.trim() ? (
              <View>
                {shown.slice(0, limit).map(modelRow)}
                {shown.length > limit ? (
                  <Row onPress={() => setLimit((value) => value + MODEL_PAGE)}>
                    <T tone="accent" weight="500">
                      {say('Show {0} more of {1}', {
                        0: Math.min(MODEL_PAGE, shown.length - limit),
                        1: shown.length - limit,
                      })}
                    </T>
                  </Row>
                ) : null}
                {!shown.length ? (
                  missing ? (
                    <NoModels computerId={hostId} />
                  ) : (
                    <T tone="text2" style={{ padding: space.l }}>
                      {say('No model matches.')}
                    </T>
                  )
                ) : null}
              </View>
            ) : (
              <View>
                {steps.length > 1 ? (
                  <Segmented
                    value={mode}
                    onChange={setMode}
                    options={[
                      { key: 'effort', label: say('Models') },
                      { key: 'model', label: say('Steps') },
                    ]}
                    style={{ marginHorizontal: space.l, marginVertical: space.s }}
                  />
                ) : null}
                {/* The login is part of what runs the model, so it is chosen here, with each login's room for it. */}
                {logins ? (
                  <AccountRow
                    computerId={hostId}
                    provider={value.provider}
                    model={current?.model ?? value.model}
                    accountId={value.settings?.accountId}
                    onPress={() => {
                      tap()
                      setChoosingAccount(true)
                    }}
                  />
                ) : null}
                {inSteps ? (
                  <StepRows
                    atLimit={atLimit}
                    steps={steps}
                    selected={step}
                    saved={stepOf(saved)}
                    standard={
                      prefs && set ? steps.findIndex((entry) => isDefaultStep(prefs, set.id, entry.step.id)) : -1
                    }
                    sets={prefs?.sets ?? []}
                    setId={set?.id}
                    onSet={setSetId}
                    onPick={({ step, model }) => {
                      const picked = {
                        ...pickModel(value, model, choosesSpeed(model.provider, model)),
                        model: step.model,
                        effort: step.effort ?? '',
                      }
                      // A step that names its login runs there.
                      setDraft(step.accountId ? withOptions(picked, { accountId: step.accountId }) : picked)
                    }}
                  />
                ) : null}
                {/* Models straight away, as on the desktop: each provider's first few, with the rest one tap further. */}
                {(inSteps ? [] : providers).map((p) => {
                  const own = models.filter((m) => m.provider === p.provider)
                  const top = [
                    ...own.filter((m) => m === first),
                    ...limitedLast(own, atLimit).filter((m) => m !== first),
                  ]
                    .slice(0, MODELS_PER_PROVIDER)
                    // One picked from the full list or a search still shows as selected here.
                    .concat(own.filter((m) => m === current))
                    .filter((m, at, all) => all.indexOf(m) === at)
                  return (
                    <View key={p.provider}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: space.s,
                          paddingHorizontal: space.l,
                          paddingTop: space.m,
                          paddingBottom: 2,
                        }}
                      >
                        <ProviderIcon provider={p.provider} size={14} />
                        <T
                          size={font.caption}
                          weight="600"
                          tone="text2"
                          style={{ textTransform: 'uppercase', letterSpacing: 0.3 }}
                        >
                          {providerNames[p.provider]}
                        </T>
                      </View>
                      {top.map(modelRow)}
                      {own.length > top.length ? (
                        <Row
                          onPress={() => {
                            tap()
                            setProvider(p.provider)
                            setQuery('')
                          }}
                        >
                          <T tone="accent" weight="500" style={{ flex: 1 }}>
                            {say('All {0} {1} models', { 0: own.length, 1: providerNames[p.provider] })}
                          </T>
                          <ChevronRight size={15} color={c.text3} />
                        </Row>
                      ) : null}
                    </View>
                  )
                })}
                {!providers.length ? <NoModels computerId={hostId} onLeave={cancel} /> : null}
                {asks ? (
                  <T size={font.caption} tone="text2" style={{ padding: space.l }}>
                    {say(ASKER_STAYS)}
                  </T>
                ) : null}
              </View>
            )}
          </SheetScrollView>
          <ChoiceBar
            value={value}
            model={current}
            label={label}
            effort={effort}
            fromStep={step >= 0}
            same={same}
            access={offersAccess ? accessMode.key : undefined}
            onChange={setDraft}
            onSave={save}
          />
        </View>
      </Sheet>
    </>
  )
}

export type { QueuedEdit } from './queuedEdit'

/**
 * Tray rows at the top of the composer: the live goal first, then every message waiting for the turn to be done. Each
 * stays here, not in the transcript, until the agent takes it.
 */

export function GoalQueueTray({
  goal,
  queue,
  paused: queuePaused,
  stopped,
  steers,
  onResumeQueue,
  onToggleGoal,
  onClearGoal,
  onRemove,
  onSendNow,
  onSendAll,
  onSteer,
  onEdit,
  onMove,
  onPhone,
  computerId,
  running,
}: {
  goal: ChatGoal | null
  queue: QueuedMessage[]
  paused?: boolean
  /** The person's Stop is what paused it. */
  stopped?: boolean
  /** Whether the agent takes messages mid-turn, as its host says; an older host does not. */
  steers?: boolean
  onResumeQueue?: () => void
  onToggleGoal?: () => void
  onClearGoal?: () => void
  onRemove?: (id: string) => void
  /** Sends a queued message now; while a turn runs, the host stops it first. */
  onSendNow?: (id: string) => void
  /** Sends or steers every message waiting in this conversation; left out with fewer than two. */
  onSendAll?: (kind: SendAllKind) => void
  /** Steers a queued message into the running turn once its active tools finish, without stopping it. */
  onSteer?: (id: string) => void
  /** Opens a queued message in the message box, held on the host meanwhile so it keeps its place and is not sent half-changed. */
  onEdit?: QueuedEdit
  /** Moves a queued message one place earlier or later in the queue. */
  onMove?: (id: string, delta: -1 | 1) => void
  /** Still waiting on this phone for its computer, which cannot send or steer it yet. */
  onPhone?: (id: string) => boolean
  /** Where the queued messages' files are read from. */
  computerId?: string
  running?: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const t = useT()
  if (!goal && !queue.length) return null
  // Only a goal the user paused reads as paused here; one held by a usage limit continues by itself and shows in the limit tray.
  const paused = isUserPaused(goal)
  // Stopped at its turn limit, blocked or paused: the button resumes it, with a turn limit's count from zero.
  const resumable = !!goal && !goalContinues(goal)
  // Only messages kept on this phone: they wait for their host rather than for a turn.
  const waitsHere = queue.length > 0 && queue.every((q) => onPhone?.(q.id))
  const head = !queue.length
    ? null
    : waitsHere
      ? { label: 'Waiting for the host', hint: undefined }
      : queueHeader({ running: !!running, paused: !!queuePaused, stopped })
  return (
    <View
      style={{
        paddingHorizontal: space.m,
        paddingTop: 4,
        paddingBottom: 2,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: c.line2,
      }}
    >
      {goal ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}>
          <Flag size={14} color={paused ? c.text2 : c.accent} strokeWidth={1.8} />
          <T size={font.control} tone={paused ? 'text2' : 'text2'} numberOfLines={1} style={{ flex: 1 }}>
            {goal.objective}
          </T>
          <T size={font.caption} tone={goalRowStatus(goal).tone === 'need' ? 'need' : 'text2'}>
            {say(goalRowStatus(goal).label, goalRowStatus(goal).values)}
          </T>
          {goal.status !== 'completed' ? (
            <IconButton
              icon={resumable ? Play : Pause}
              label={resumable ? say('Resume goal') : say('Pause goal')}
              size={28}
              tone="text2"
              onPress={onToggleGoal}
            />
          ) : null}
          <IconButton icon={Trash2} label={say('Clear goal')} size={28} tone="text2" onPress={onClearGoal} />
        </View>
      ) : null}
      {head ? (
        // What is true of every message below, once: when they go or that they are paused, and what sends them all.
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 36 }}>
          {waitsHere ? (
            <Clock size={14} color={c.text2} strokeWidth={1.8} />
          ) : queuePaused ? (
            <Pause size={14} color={c.text2} strokeWidth={1.8} />
          ) : (
            <ListEnd size={14} color={c.text2} strokeWidth={1.8} />
          )}
          <T
            size={font.control}
            tone="text2"
            numberOfLines={1}
            accessibilityHint={head.hint ? say(head.hint) : undefined}
            style={{ flexShrink: 1 }}
          >
            {say(head.label)}
          </T>
          {queuePaused && !waitsHere && onResumeQueue ? (
            <Button
              kind="ghost"
              size="sm"
              style={{ paddingHorizontal: space.s }}
              title={say('Resume')}
              accessibilityLabel={say('Resume messages')}
              onPress={onResumeQueue}
            />
          ) : null}
          <View style={{ flex: 1 }} />
          {onSendAll ? (
            <SendAll choice={sendAllChoice({ running: !!running, paused: !!queuePaused, steers })} onSend={onSendAll} />
          ) : null}
        </View>
      ) : null}
      {queue.map((q, index) => {
        // While a turn runs the quick action steers (it waits for active tools and keeps the turn); idle, it sends.
        const steerable = running && !!onSteer && sendable(q)
        const sendNow = sendable(q) ? onSendNow : undefined
        const wait = q.waits && queuedWaitText(q.waits, say)
        const actions = [
          ...(steerable ? [{ id: 'steer', title: t.steer, image: 'arrow.turn.down.right' }] : []),
          ...(sendNow ? [{ id: 'send', title: say('Send now'), image: 'paperplane' }] : []),
          // Another sender's message is worded for the agent, so it is not opened in the message box.
          ...(onEdit && !q.from ? [{ id: 'edit', title: say('Edit message'), image: 'pencil' }] : []),
          // Held by an edit left unfinished elsewhere (another device, or the app closed mid-edit): it waits until released.
          ...(onEdit && q.held && onEdit.editingId !== q.id
            ? [{ id: 'release', title: say('Release message'), image: 'play' }]
            : []),
          ...(onMove && index > 0 ? [{ id: 'up', title: say('Move up'), image: 'arrow.up' }] : []),
          ...(onMove && index < queue.length - 1 ? [{ id: 'down', title: say('Move down'), image: 'arrow.down' }] : []),
          ...(onRemove
            ? [{ id: 'remove', title: say('Remove'), image: 'trash', attributes: { destructive: true } }]
            : []),
        ].map((action) => (Platform.OS === 'ios' ? action : { ...action, image: undefined }))
        const editing = onEdit?.editingId === q.id
        // Narrow buttons leave the one line to the message.
        const compact = { paddingHorizontal: space.xs }
        const waiting = !!onPhone?.(q.id)
        const { sender, text } = queuedRowText(q, say)
        const words =
          oneLine([sender, text].filter(Boolean).join(': ')) ||
          (q.attachments ?? []).map((file) => file.name).join(', ')
        // Only what differs from a message that simply waits its turn is said on the row.
        const state = editing
          ? say('Open in the message box')
          : q.sending
            ? say('Sending…')
            : q.held
              ? say('Held')
              : wait
                ? wait.label
                : running && q.joins
                  ? say('Goes with the next message')
                  : q.joins && q.brief
                    ? say('Goes with other reports')
                    : null
        return (
          <SwipeToRemove
            key={q.id}
            label={say('Remove')}
            enabled={!!onRemove && !q.sending}
            onRemove={() => onRemove?.(q.id)}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <MenuView
                  // A short name for the message: the whole of a long one filled the screen and pushed its actions off it.
                  title={queuedTitle(queuedText(q, say))}
                  actions={actions}
                  onPressAction={({ nativeEvent }) => {
                    const choice = nativeEvent.event
                    if (choice === 'steer') onSteer?.(q.id)
                    else if (choice === 'send') sendNow?.(q.id)
                    else if (choice === 'edit') onEdit?.open(q)
                    else if (choice === 'release') onEdit?.hold(q.id, false)
                    else if (choice === 'up') onMove?.(q.id, -1)
                    else if (choice === 'down') onMove?.(q.id, 1)
                    else if (choice === 'remove') onRemove?.(q.id)
                  }}
                >
                  <View
                    accessible
                    accessibilityRole="button"
                    accessibilityLabel={[state, words, wait?.detail].filter(Boolean).join(', ')}
                    accessibilityHint={say('Queued message actions')}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 }}
                  >
                    {waiting && !waitsHere ? <Clock size={14} color={c.text2} strokeWidth={1.8} /> : null}
                    {/* One line each, so a long message or its files never push the others off the screen. */}
                    <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
                      {state ? (
                        <T size={font.control} tone={editing ? 'accent' : 'text2'} weight="600">
                          {state} ·{' '}
                        </T>
                      ) : null}
                      {words}
                    </T>
                    {q.attachments?.length && computerId ? (
                      <QueuedFiles files={q.attachments} computerId={computerId} />
                    ) : null}
                  </View>
                </MenuView>
              </View>
              {!editing && !q.held && !q.sending && !waiting ? (
                <>
                  {steerable ? (
                    <Button
                      kind="ghost"
                      size="sm"
                      style={compact}
                      title={t.steer}
                      accessibilityHint={say('Send after active tools finish')}
                      onPress={() => onSteer?.(q.id)}
                    />
                  ) : null}
                  {sendNow ? (
                    <Button
                      kind="ghost"
                      size="sm"
                      style={compact}
                      title={say('Send now')}
                      accessibilityHint={running ? say('Send it now, without waiting for the running tool') : undefined}
                      onPress={() => sendNow(q.id)}
                    />
                  ) : null}
                </>
              ) : null}
              <IconButton icon={X} label={say('Remove')} size={28} tone="text2" onPress={() => onRemove?.(q.id)} />
            </View>
            {wait && !editing ? (
              <T size={font.caption} tone="text2">
                {wait.detail}
              </T>
            ) : null}
          </SwipeToRemove>
        )
      })}
    </View>
  )
}

/** A queued message's files on its own line: one small picture or file icon, and how many more. */
function QueuedFiles({ files, computerId }: { files: Attachment[]; computerId: string }) {
  const { c } = useTheme()
  const file = glimpsedFile(files)!
  const { image, uri } = useAttachmentThumbnail(file, computerId)
  return (
    <View
      accessibilityLabel={files.map((entry) => entry.name).join(', ')}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
    >
      {image && uri ? (
        <Image source={{ uri }} style={{ width: 20, height: 20, borderRadius: radius.s, backgroundColor: c.fill }} />
      ) : image ? (
        <ImageIcon size={14} color={c.text2} />
      ) : (
        <FileIcon path={file.name} size={14} />
      )}
      {files.length > 1 ? (
        <T size={font.caption} tone="text2">
          +{files.length - 1}
        </T>
      ) : null}
    </View>
  )
}

/** A queued message's name in its menu: the first line, clipped, so the actions stay in view. */
export function queuedTitle(text: string): string {
  const line =
    text
      .trim()
      .split('\n')
      .find((part) => part.trim())
      ?.replace(/\s+/g, ' ')
      .trim() ?? ''
  return line.length > 80 ? `${line.slice(0, 79).trimEnd()}…` : line
}

export function Composer({
  running,
  model,
  onModel,
  onSend,
  onStop,
  stopping,
  queuePaused,
  queueStopped,
  queueSteers,
  onResumeQueue,
  goal = null,
  queue = [],
  onToggleGoal,
  onClearGoal,
  onRemoveQueued,
  onSendQueuedNow,
  onSendAllQueued,
  onSteerQueued,
  onEditQueued,
  onMoveQueued,
  isQueuedOnPhone,
  placeholder,
  autoFocus,
  header,
  onContext,
  activity,
  offline,
  restore,
  editing,
  onResume,
  resumeLabel,
  limited,
  asks,
  loginPending,
  onCancelEdit,
  draftKey,
  computerId,
  taskId,
  scope,
  chatId,
  onMcp,
  extraContent,
  onClearing,
  onSendNext,
  onFindQuote,
  nextMessages,
  textOnly,
  attachBlocked,
}: {
  /** Messages go out as words only (to a sub-agent, through the thread's agent): no files and no model to pick. */
  textOnly?: boolean
  /** Why files cannot go with this message, already translated; adding one says so instead. */
  attachBlocked?: string
  /** The predicted next message for an empty box: its placeholder, which Send sends as it is. */
  nextMessages?: string[]
  /** Leads a quote back to the message it came from in this thread. */
  onFindQuote?: (quote: string) => void
  draftKey?: string
  computerId?: string
  taskId?: string
  /** Where `@` and `/` look for files and skills: the chat's task, or `project:<id>` before a chat exists. Defaults to `taskId`. */
  scope?: string
  /** Lets chat-only commands (`/changes`) act on this chat. */
  chatId?: string
  /** Opens this thread's MCP servers, where a server is signed in; `/mcp` falls back to Agent setup without it. */
  onMcp?: () => void
  running: boolean
  model: ModelChoice
  onModel: (m: ModelChoice) => void
  onSend: (
    text: string,
    mode: 'send' | 'queue' | 'steer',
    attachments?: string[],
    context?: FileContext[],
    /** The same attachments in full, to put back if the message is not taken. */
    files?: import('@ramu/shared/types').Attachment[],
    /** The box as it was, as it comes back when the message is not taken. */
    box?: UnsentDraft,
  ) => Promise<void | false> | void | false
  onStop?: () => void
  /** Stop was tapped and the host has not answered yet. */
  stopping?: boolean
  goal?: ChatGoal | null
  queue?: QueuedMessage[]
  queuePaused?: boolean
  queueStopped?: boolean
  queueSteers?: boolean
  onResumeQueue?: () => void
  onToggleGoal?: () => void
  onClearGoal?: () => void
  onRemoveQueued?: (id: string) => void
  onSendQueuedNow?: (id: string) => void
  onSendAllQueued?: (kind: SendAllKind) => void
  onSteerQueued?: (id: string) => void
  onEditQueued?: QueuedEdit
  onMoveQueued?: (id: string, delta: -1 | 1) => void
  /** Whether a queued message is still waiting on this phone. */
  isQueuedOnPhone?: (id: string) => boolean
  placeholder?: string
  autoFocus?: boolean
  /** Extra controls above the input, e.g. the project and checkout pickers. */
  header?: ReactNode
  /** Chooses the repositories and folders a new project starts with, from the add menu. */
  onContext?: () => void
  activity?: ReactNode
  /** The computer is unreachable: sends go to the outbox. */
  offline?: boolean
  /**
   * Puts text back into the input (e.g. a cancelled outbox message); `n` changes on every restore. `files` go before
   * those already attached, and an empty list removes them all.
   */
  restore?: { text: string; files?: import('@ramu/shared/types').Attachment[]; n: number }
  /** A message being revised: shown as a banner with Cancel; the screen decides what sending does. */
  editing?: { label: string }
  /** The turn was stopped or failed, or the thread is at a usage limit: an empty message box offers to continue or try again. */
  onResume?: () => void
  /** Label for that play button; "Try again" at a limit. */
  resumeLabel?: string
  /** The thread is held at a usage limit: the send button reads Queue and the model chip carries a marker. */
  limited?: boolean
  /** It answers someone who may only ask; see `ModelChip`. */
  asks?: boolean
  /** The thread has not started and names no login yet; see `ModelChip`. */
  loginPending?: boolean
  onCancelEdit?: () => void
  /** Something else waits to go with the message (terminal output), so Send works with no words typed. */
  extraContent?: boolean
  /**
   * Called as the box empties on Send, with how many points shorter the text field is about to get. The screen moves
   * the transcript's end by as much in the same step, so a message of several lines does not move the conversation
   * up and then down while the box measures its new height.
   */
  onClearing?: (shrinkBy: number) => void
  /** Opens the next thread waiting on the person, after Command-Enter sends from a hardware keyboard. */
  onSendNext?: () => void
}) {
  const textInput = useRef<import('react-native').TextInputInstance>(null)
  // The field's drawn height now, and with nothing typed: what Send is about to take away.
  const fieldHeight = useRef(0)
  const emptyFieldHeight = useRef(0)
  const [reading, setReading] = useState<import('@ramu/shared/types').Attachment | null>(null)
  // A picture or file pasted into the field attaches as if chosen from the attach menu.
  usePastedFiles(textInput, (files) => (textOnly ? undefined : void upload(...files)))
  useEffect(() => {
    if (!autoFocus) return
    // iOS ignores a focus while the screen is still sliding in or a sheet above it is closing, so look again once each
    // has had time to finish; the first focus that takes ends it, and a field already in use is left alone.
    let took = false
    const tries = [0, 350, 700].map((delay) =>
      setTimeout(() => {
        if (took || textInput.current?.isFocused()) {
          took = true
          return
        }
        textInput.current?.focus()
      }, delay),
    )
    return () => tries.forEach(clearTimeout)
  }, [autoFocus])
  const { c } = useTheme()
  const t = useT()
  const latest = useLatestStore()
  // What the box draws from the store, for its own thread: another thread streaming changes none of it, so the box is not
  // drawn again for that. What a tap does reads the store as it is then.
  const store = useStoreFields((s) => ({
    language: s.language,
    drafts: s.drafts,
    selected: s.selected,
    computers: s.computers,
    mobileLayers: s.mobileLayers,
    appPreferences: s.appPreferences,
    chat: chatId ? s.chats.find((entry) => entry.id === chatId) : undefined,
  }))
  const say = (text: string, values?: TranslationValues) => translate(store.language, text, values)
  const [text, setText] = useState(() => (draftKey ? (store.drafts[draftKey] ?? '') : ''))
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const decodeDraft = <T,>(suffix: string, fallback: T): T => {
    try {
      return draftKey ? (JSON.parse(store.drafts[`${draftKey}:${suffix}`] ?? 'null') ?? fallback) : fallback
    } catch {
      return fallback
    }
  }
  const [attachments, setAttachments] = useState<import('@ramu/shared/types').Attachment[]>(() =>
    decodeDraft('attachments', []),
  )
  const attachmentIds = useMemo(() => attachments.map((attachment) => attachment.id), [attachments])
  const [context, setContext] = useState<FileContext[]>(() => decodeDraft('context', []))
  const [mentions, setMentions] = useState<
    { file: { repoId: string; path: string }; insertion: string; token?: string }[]
  >(() => decodeDraft('mentions', []))
  const [caret, setCaret] = useState(0)
  const [forced, setForced] = useState<{ start: number; end: number } | undefined>()
  // The field's drawn size, which says whether it scrolls (see `fieldScrolls`). The content height iOS reports is not
  // used, since a field that can't scroll reports no more than its own height, however long its text.
  const [drawnField, setDrawnField] = useState({ width: 0, height: 0 })
  const [menu, setMenu] = useState<'actions' | 'skills' | 'settings' | null>(null)
  const accessKey = model.settings?.access ?? DEFAULT_AGENT_SETTINGS.access
  // Whether a picture is on the clipboard, looked up each time the sheet opens. Asking this shows no system prompt;
  // only pasting does.
  const [pastable, setPastable] = useState(false)
  useEffect(() => {
    if (menu !== 'actions') return
    let live = true
    void import('expo-clipboard')
      .then((clipboard) => clipboard.hasImageAsync())
      .then(
        (has) => live && setPastable(has),
        () => live && setPastable(false),
      )
    return () => {
      live = false
    }
  }, [menu])
  const [skills, setSkills] = useState<SkillInfo[]>([])
  const [filter, setFilter] = useState('')
  const origin = useRef(draftKey)
  origin.current = draftKey
  const pc = computerId ?? store.selected
  const viewOnly = store.computers?.find((computer) => computer.id === pc)?.access === 'viewer'
  const files = useOpenFile(chatId && taskId ? { id: chatId, computerId: pc, taskId } : undefined)
  const draftOwner = JSON.stringify([pc, draftKey])
  // Chosen files on their way to the host, shown where each will appear, only in the draft they were chosen for. The
  // upload outlives this screen: one that finishes after the person left is saved in its draft.
  const { busy: uploading, files: arrivingHere } = usePendingUpload(draftOwner, (added) => {
    edits.current++
    setAttachments((old) => (old.some((entry) => entry.id === added.id) ? old : [...old, added]))
  })
  // Files can go with the message while they upload; while a picker is still open there is nothing to send yet.
  const choosingFiles = uploading && !arrivingHere.length
  // A message put back, or opened to be changed, can hold files still on their way: each takes its place on arrival.
  const holdsUploads = attachments.some(isUploading)
  useEffect(() => {
    if (!holdsUploads) return
    const look = () =>
      setAttachments((old) => {
        const next = old.flatMap((file) =>
          isUploading(file) && !isWanted(file.id) ? [] : [arrivedAs(file.id) ?? file],
        )
        return next.length === old.length && next.every((file, index) => file === old[index]) ? old : next
      })
    look()
    return subscribeArrivals(look)
  }, [holdsUploads])
  // The Auto-resume choice belongs to the thread's session, so it is offered once the thread has one.
  const limitChat = store.chat
  const field = useMemo(() => shownDraft(text), [text])
  const fieldNow = useRef(field)
  fieldNow.current = field
  const scrolls = fieldScrolls(field.text, drawnField, { line: FIELD_LINE, max: FIELD_MAX_HEIGHT })
  // React Native measures the field from the words it held before a change made here (a suggestion, a restored draft, a
  // message put back), so the box stayed as tall as the old ones. Laid out once more before it is drawn, it has the new.
  const typed = useRef(field.text)
  const [again, setAgain] = useState(false)
  useLayoutEffect(() => {
    if (typed.current === field.text) return
    typed.current = field.text
    setAgain((was) => !was)
  }, [field.text])
  // The end of text put in at once, until the person types or moves the caret.
  const placedEnd = useRef<number | null>(null)
  const caretToEnd = (value: string) => {
    const end = shownDraft(value).text.length
    placedEnd.current = end
    setCaret(end)
    setForced({ start: end, end })
  }
  useEffect(() => {
    const end = placedEnd.current
    if (end === null || !scrolls) return
    // Placed before the field had its height, the caret is out of sight; placing it again scrolls to it.
    if (textInput.current?.isFocused()) textInput.current.setSelection(end, end)
  }, [scrolls, drawnField])
  // `/secret` opens a sheet; the reference goes where the command was typed.
  const [secretSheet, setSecretSheet] = useState(false)
  const secretAt = useRef(0)
  const suggest = useComposerSuggest({
    computerId: pc,
    scope: scope ?? taskId,
    chatId,
    onMcp,
    compact: limitChat?.provider === 'claude-code',
    text: field.text,
    caret,
    onSecret: viewOnly ? undefined : () => setSecretSheet(true),
  })
  // Each change the person makes to the box, so a send put back after failing never covers what they typed since.
  const edits = useRef(0)
  const save = (next: string) => {
    edits.current++
    setText(next)
    if (draftKey) latest().setDraft(draftKey, next)
  }
  // Takes the text as the box shows it, where a quote is a short token, and keeps the draft whole. When a change took a
  // whole quote or reference, the field is drawn again with the caret where the change was; true then.
  const edit = (value: string) => {
    const next = editShown(
      fieldNow.current,
      value,
      latest()
        .chats.filter((entry) => entry.computerId === pc)
        .map((entry) => ({ id: entry.taskId, title: entry.title })),
    )
    save(next.draft)
    if (next.caret === undefined) return false
    setCaret(next.caret)
    setForced({ start: next.caret, end: next.caret })
    return true
  }
  const takeSuggestion = (value: string) => {
    edit(value)
    caretToEnd(value)
  }
  const quotes = field.atoms.filter((atom) => atom.kind === 'quote')
  const removeQuote = (index: number) => {
    const quote = quotes[index]
    if (quote) edit(field.text.slice(0, quote.start) + field.text.slice(quote.end))
  }
  // Dictation: a take belongs to this host's draft and the revision it started from, so an edit, restored draft or
  // another thread never receives its text. Voice choices are device-local (never host preferences).
  const [voiceSettings] = useVoiceSettings()
  const [voiceRefresh, setVoiceRefresh] = useState(0)
  const voiceCapability = useVoiceCapability(voiceSettings, voiceRefresh)
  const mic = useMicControl(voiceSettings, voiceCapability)
  const revision = useRef(0)
  const selectionEnd = useRef(0)
  const bodyText = useRef(field.text)
  bodyText.current = field.text
  const dictationKey = `${pc}:${draftKey ?? 'composer'}`
  const dictation = useDictation({
    draftKey: dictationKey,
    settings: voiceSettings,
    getDraft: () => ({ draftKey: dictationKey, revision: revision.current, text: bodyText.current }),
    onInsert: ({ text: next, caret: at }) => {
      edit(next)
      setCaret(at)
      setForced({ start: at, end: at })
    },
  })
  const dictating = dictationBusy(dictation.snapshot.state)
  const startDictation = () => {
    if (mic.kind === 'blocked') {
      Alert.alert(
        t.dictate,
        mic.reason === 'permission-denied' ? t.dictatePermissionDenied : t.dictateLanguageUnsupported,
        mic.reason === 'permission-denied'
          ? [
              { text: t.dictateDiscard, style: 'cancel' },
              { text: t.dictateOpenSettings, onPress: () => void Linking.openSettings() },
            ]
          : undefined,
      )
      return
    }
    if (mic.kind === 'setup' && mic.reason === 'model-needed') {
      const size = mic.modelBytes
        ? fill(t.dictateModelSize, `${Math.max(1, Math.round(mic.modelBytes / 1_000_000))} MB`)
        : t.dictateModelNeeded
      Alert.alert(t.dictateSetup, size, [
        { text: t.dictateDiscard, style: 'cancel' },
        {
          text: t.voiceDownloadModel,
          onPress: () =>
            void prepareVoiceModel(
              voiceCapability?.resolvedLanguage ?? voiceSettings.language,
              new AbortController().signal,
            )
              .then(() => setVoiceRefresh((n) => n + 1))
              .catch(() => Alert.alert(t.dictate, t.dictateFailedModel)),
        },
      ])
      return
    }
    if (mic.kind === 'hidden') return
    dictation.session.start({
      draftKey: dictationKey,
      revision: revision.current,
      selection: { start: Math.min(caret, selectionEnd.current), end: Math.max(caret, selectionEnd.current) },
    })
  }
  const pick = (choice: Parameters<typeof suggest.choose>[0]) => {
    const next = suggest.choose(choice)
    // A thread or pull request shows as its title, shorter than the link it stands for; the edit puts the caret after it.
    if (choice.kind === 'Thread' || choice.kind === 'Pull request') {
      if (!edit(next.text)) {
        setCaret(next.caret)
        setForced({ start: next.caret, end: next.caret })
      }
      return
    }
    // Inline like the desktop: the mention stays in the sentence, as a short @name (coloured like a badge). A text field can't
    // swap its text for a view, so the full @"repo/path" is only filled in when the message is sent.
    if (next.file) {
      const file = next.file
      const parts = file.path.split('/')
      const short = (n: number) => `@${parts.slice(-n).join('/')} `
      let token = short(1)
      const clash = (t: string) =>
        mentions.some(
          (m) => (m.token ?? m.insertion) === t && (m.file.repoId !== file.repoId || m.file.path !== file.path),
        )
      if (clash(token) && parts.length > 1) token = short(2)
      // Names a reference can't carry (spaces, symbols) keep the full form.
      if (!/^@[\w./-]+ $/.test(token) || !/[./]/.test(token) || clash(token)) token = next.insertion
      const start = next.caret - next.insertion.length
      const text = next.text.slice(0, start) + token + next.text.slice(next.caret)
      setMentions((old) =>
        old.some((m) => (m.token ?? m.insertion) === token)
          ? old
          : [...old, { file, token, insertion: next.insertion }],
      )
      edit(text)
      setCaret(start + token.length)
      setForced({ start: start + token.length, end: start + token.length })
      return
    }
    edit(next.text)
    setCaret(next.caret)
    setForced({ start: next.caret, end: next.caret })
    secretAt.current = next.caret
  }
  /**
   * A space typed after `#12` names that pull request as a chip, as choosing it from the list does. True when it did, with
   * the box redrawn.
   */
  const typedPullRequestChip = (value: string) => {
    const shown = fieldNow.current.text
    if (value.length !== shown.length + 1) return false
    let at = 0
    while (at < shown.length && shown[at] === value[at]) at++
    if (value[at] !== ' ' || value.slice(at + 1) !== shown.slice(at)) return false
    const typed = typedPullRequest(shown, at, suggest.pullRequests)
    if (!typed) return false
    edit(shown.slice(0, typed.start) + typed.insertion + shown.slice(typed.end))
    return true
  }
  // A tap in the field only moves the caret: with the caret on a quote or a tagged file, its chip above can open it.
  const atCaret = (atom: ShownAtom) => caret > atom.start && caret <= atom.end
  const fileAtCaret = field.atoms.find((atom) => atom.kind === 'file' && atCaret(atom))?.target
  const quoteAtCaret = quotes.findIndex(atCaret)
  const [quoteOpen, setQuoteOpen] = useState<number | null>(null)
  const openQuote = quoteOpen === null ? undefined : quotes[quoteOpen]
  const append = (value: string) => {
    edits.current++
    const next = text + value
    setText(next)
    if (draftKey) latest().setDraft(draftKey, next)
  }
  const discoverScope = scope ?? taskId
  const discoveryOwner = JSON.stringify([pc, discoverScope, draftKey])
  const discovery = useRef(discoveryOwner)
  discovery.current = discoveryOwner
  useEffect(() => {
    discovery.current = discoveryOwner
    setMenu(null)
    setSkills([])
    return () => {
      if (discovery.current === discoveryOwner) discovery.current = ''
    }
  }, [discoveryOwner])
  // iOS cannot present a picker or another sheet while the menu is still sliding away, so the next step waits for it.
  const cancelNext = useRef<() => void>(undefined)
  useEffect(() => () => cancelNext.current?.(), [])
  const afterMenu = (run: () => void) => {
    setMenu(null)
    cancelNext.current?.()
    cancelNext.current = afterDismissals(run)
  }
  const discover = async () => {
    if (!discoverScope || !latest().isOnline(pc)) return
    const owner = discoveryOwner
    try {
      const skills = await latest().invoke(pc, 'skills.list', discoverScope)
      if (discovery.current !== owner) return
      setSkills(skills)
      setFilter('')
      setMenu('skills')
    } catch (e) {
      if (discovery.current !== owner) return
      Alert.alert(say('Could not load host choices'), e instanceof Error ? e.message : String(e))
    }
  }
  const upload = async (...sources: (AttachmentSource | PastedFile)[]) => {
    if (attachBlocked) return Alert.alert(say('Attachments'), attachBlocked)
    if (attachments.length >= 10) return Alert.alert(say('Attachments'), say('Attach up to ten files per message.'))
    const owner = draftOwner
    const savedKey = draftKey
    const batch = beginUpload(owner)
    if (!batch) return
    const failures: { name?: string; message: string }[] = []
    const failed = (error: unknown, name?: string) =>
      failures.push({ name, message: error instanceof Error ? error.message : String(error) })
    const room = 10 - attachments.length
    const accepted: PickedFile[] = []
    setMenu(null)
    try {
      for (const source of sources) {
        const left = room - accepted.length
        if (left <= 0) break
        try {
          const files = await pickFiles(latest(), pc, source, left)
          // The file picker has no limit of its own.
          if (files.length > left) failed(say('Attach up to ten files per message.'))
          accepted.push(...files.slice(0, left))
        } catch (error) {
          failed(error)
        }
      }
      setArrivingFiles(owner, batch, () => [...accepted])
      // One that cannot be sent (too large, say) does not stop the others.
      for (const file of accepted) {
        if (isDropped(file)) continue
        try {
          const added = await uploadFile(latest(), pc, file)
          // A message sent meanwhile took it along; otherwise it is the draft's.
          if (!settleArriving(file, added))
            deliverUpload(owner, added, (attachment) => {
              if (savedKey) latest().addDraftAttachment(savedKey, attachment)
            })
        } catch (error) {
          if (!failArriving(file, error)) failed(error, file.name)
        }
        setArrivingFiles(owner, batch, (old) => old.filter((entry) => entry !== file))
      }
      if (failures.length) Alert.alert(say('Attachment failed'), attachmentFailures(failures, accepted.length))
    } finally {
      endUpload(owner, batch)
    }
  }
  useEffect(() => {
    if (draftKey) latest().setDraft(`${draftKey}:attachments`, JSON.stringify(attachments))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [attachments] by design; the values it reads beyond these are current as of that run
  }, [attachments])
  // Emptying the box on send already cleared the saved context; writing it again would erase a file Explorer added
  // while the message was on its way.
  const keepSavedContext = useRef(false)
  useEffect(() => {
    if (keepSavedContext.current) {
      keepSavedContext.current = false
      return
    }
    if (draftKey) latest().setDraft(`${draftKey}:context`, JSON.stringify(context))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [context] by design; the values it reads beyond these are current as of that run
  }, [context])
  useEffect(() => {
    if (draftKey) latest().setDraft(`${draftKey}:mentions`, JSON.stringify(mentions))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [mentions] by design; the values it reads beyond these are current as of that run
  }, [mentions])
  const restoredOwner = useRef(draftKey)
  useEffect(() => {
    if (restoredOwner.current === draftKey) return
    restoredOwner.current = draftKey
    setText(draftKey ? (store.drafts[draftKey] ?? '') : '')
    setAttachments(decodeDraft('attachments', []))
    setContext(decodeDraft('context', []))
    setMentions(decodeDraft('mentions', []))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [draftKey] by design; the values it reads beyond these are current as of that run
  }, [draftKey])
  // The aside can add a passage to the thread's message while this screen remains mounted underneath it.
  const storedText = draftKey ? store.drafts[draftKey] : undefined
  useFocusEffect(
    useCallback(() => {
      if (storedText !== undefined) setText((current) => (current === storedText ? current : storedText))
    }, [storedText]),
  )
  // Explorer can append a reference while this screen remains mounted underneath its file preview.
  const storedContext = draftKey ? store.drafts[`${draftKey}:context`] : undefined
  useFocusEffect(
    useCallback(() => {
      const next = decodeDraft<FileContext[]>('context', [])
      setContext((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next))
      // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [draftKey, storedContext] by design; the values it reads beyond these are current as of that run
    }, [draftKey, storedContext]),
  )
  const { mode } = resolveBusyMode(
    store.drafts?.[BUSY_MODE_DEVICE_KEY],
    sharedValue(store.mobileLayers?.[pc], 'queueWhileBusy'),
    store.appPreferences?.[pc]?.busyMessageAction,
  )
  // Applied when a restore arrives, keyed by its count and text: a caller that rebuilds the same restore on every render
  // must not keep putting back what the person just removed.
  useEffect(() => {
    if (restore) {
      save(restore.text)
      // One being written in goes on at the end; one not in use shows its first line.
      if (textInput.current?.isFocused()) caretToEnd(restore.text)
    }
    const files = restore?.files
    if (files)
      setAttachments((old) =>
        files.length ? [...files, ...old.filter((file) => !files.some((entry) => entry.id === file.id))] : [],
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [restore?.n, restore?.text] by design; `save` writes the current draft
  }, [restore?.n, restore?.text])
  useEffect(() => {
    revision.current += 1
  }, [text, draftKey])
  // Where the next message goes when a usage limit would move it to the fallback, as the desktop's route chip says.
  const routeChat = store.chat
  const nextRoute = useNextRoute(routeChat)
  const has =
    text.trim().length > 0 || attachments.length > 0 || arrivingHere.length > 0 || context.length > 0 || !!extraContent
  // The predicted next message is the empty box's placeholder: Send sends it as it is, as Enter does on the desktop, and
  // the pencil beside it puts it in the box to change, as Tab does.
  const predicted = (!has && !viewOnly && nextMessages?.[0]) || null
  const ready = has || !!predicted
  // Send on the prediction puts it in the draft first; it goes once the draft holds it, as a typed message does.
  const [sendingPrediction, setSendingPrediction] = useState<string | null>(null)
  useEffect(() => {
    if (sendingPrediction === null || text !== sendingPrediction) return
    setSendingPrediction(null)
    void submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sends once, when the draft first holds the prediction
  }, [sendingPrediction, text])
  const composed = useRef({ text, attachments: '', context: '', mentions: '' })
  composed.current = {
    text,
    attachments: JSON.stringify(attachments),
    context: JSON.stringify(context),
    mentions: JSON.stringify(mentions),
  }
  const writeBox = (next: UnsentDraft) => {
    setText(next.text)
    setAttachments(next.attachments)
    setContext(next.context)
    setMentions(next.mentions)
    if (draftKey) latest().setDraft(draftKey, next.text)
  }
  const takeBack = useRef((_unsent: UnsentDraft) => {})
  takeBack.current = (unsent) => {
    edits.current++
    writeBox(withUnsent({ text, attachments, context, mentions }, unsent))
  }
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    const leave = draftKey ? registerBox(draftKey, (unsent) => takeBack.current(unsent)) : undefined
    return () => {
      shown.current = false
      leave?.()
    }
  }, [draftKey])
  // Settles once the emptied box is drawn. Sending empties the box itself at once, so words put back before React has
  // drawn it empty are no change to React, which then leaves the box blank while the message is still held.
  const emptied = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!text) emptied.current?.()
  })
  /** Stores values on the host and returns their references, for the thread this box sends to or, before it exists, the host. */
  const saveSecrets = async (secrets: { label: string; secret: string }[]) =>
    (await latest().invoke(pc, 'agent.saveSecrets', taskId ?? null, secrets)).map(secretReference)
  const insertSecret = async (label: string, secret: string) => {
    const [reference] = await saveSecrets([{ label, secret }])
    const shown = fieldNow.current.text
    const at = Math.min(secretAt.current, shown.length)
    const next = editShown(
      fieldNow.current,
      `${shown.slice(0, at)}${at && !/\s$/.test(shown.slice(0, at)) ? ' ' : ''}${reference!} ${shown.slice(at)}`,
    )
    save(next.draft)
    // The reference shows as the secret's name, so the caret goes after that, not after the text it stands for.
    const placed = shownDraft(next.draft).atoms.find((atom) => atom.kind === 'secret' && atom.source === reference)
    const after = placed ? placed.end + 1 : at
    setCaret(after)
    setForced({ start: after, end: after })
  }
  // A draft that looks like it holds a credential waits for the person: save it securely, send it anyway, or edit.
  const [guard, setGuard] = useState<{ text: string; matches: CredentialMatch[]; mode: 'queue' | 'steer' } | null>(null)
  const [guardBusy, setGuardBusy] = useState(false)
  /** The draft the person chose to send as it is. */
  const sendAsIs = useRef<string | null>(null)
  const guarding = guard?.text === text ? guard : null
  const saveGuarded = async () => {
    if (!guarding) return
    setGuardBusy(true)
    try {
      const references = await saveSecrets(
        guarding.matches.map((match) => ({ label: match.label, secret: guarding.text.slice(match.start, match.end) })),
      )
      const next = replaceCredentials(
        guarding.text,
        guarding.matches.map((match, index) => ({ match, reference: references[index]! })),
      )
      setGuard(null)
      save(next)
      const end = shownDraft(next).text.length
      setCaret(end)
      setForced({ start: end, end })
    } catch (error) {
      Alert.alert(say('Could not save the secret'), error instanceof Error ? error.message : String(error))
    } finally {
      setGuardBusy(false)
    }
  }
  const sendGuarded = () => {
    if (!guarding) return
    sendAsIs.current = guarding.text
    setGuard(null)
    void submit(guarding.mode)
  }
  const editGuarded = () => {
    setGuard(null)
    textInput.current?.focus()
  }
  const submit = async (sendMode: 'queue' | 'steer' = mode) => {
    if (!has || viewOnly || sending.current || choosingFiles || dictating || guardBusy) return
    const credentials = sendAsIs.current === text ? [] : findCredentials(text)
    if (credentials.length) {
      setGuard({ text, matches: credentials, mode: sendMode })
      return
    }
    sendAsIs.current = null
    setGuard(null)

    sending.current = true
    setBusy(true)
    const submittedOwner = origin.current
    try {
      // Keep the text visible until the destination accepts it into its local outbox.
      if (origin.current !== submittedOwner) return
      const sent = text.trim()
      // A mention counts only while its badge is still in the message, as on the desktop.
      const used = mentions.filter((m) => sent.includes((m.token ?? m.insertion).trim()))
      const mentioned = used.map((m): FileContext => ({ ...m.file, source: 'mention' }))
      // Short tokens become the full reference the agent (and the desktop) understand.
      let expanded = sent
      for (const m of used)
        if (m.token && m.token !== m.insertion) expanded = expanded.split(m.token.trim()).join(m.insertion.trim())
      const mentionedKeys = new Set(mentioned.map(fileContextKey))
      const merged = [...mentioned, ...context.filter((file) => !mentionedKeys.has(fileContextKey(file)))]
      if (merged.length > 30) throw new Error(t.fileReferenceLimit)
      if (
        draftKey &&
        store.drafts[`${draftKey}:restored-attachments`] === 'yes' &&
        attachments.some((file) => !isUploading(file))
      ) {
        if (!latest().isOnline(pc)) throw new Error(t.savedAttachmentOffline)
        const status = await latest().invoke(
          pc,
          'attachments.status',
          attachments.filter((file) => !isUploading(file)).map((file) => file.id),
        )
        if (
          attachments.some(
            (file) => !isUploading(file) && !status.some((entry) => entry.id === file.id && entry.available),
          )
        )
          throw new Error(t.savedAttachmentMissing)
        if (origin.current !== submittedOwner) return
      }
      if (origin.current !== submittedOwner) return
      // The box empties the moment the message goes, and the words and files come back only if the send
      // fails or is held back (a destination still being chosen). Clearing after the send left the sent text in the box
      // whenever anything about the saved draft had shifted meanwhile.
      // Files still on their way go with it, and the message waits for them on this phone.
      const taken = takeArriving(draftOwner).map(({ file, underway }) => standIn(file, underway))
      const sentState = { text, attachments: [...attachments, ...taken], context, mentions }
      let drawnEmpty = Promise.resolve()
      const clearBox = () => {
        if (text)
          drawnEmpty = new Promise((done) => {
            emptied.current = done
            // Something typed meanwhile is drawn instead, which changes the box just as well.
            setTimeout(done, 500)
          })
        if (text && fieldHeight.current && emptyFieldHeight.current)
          onClearing?.(Math.max(0, fieldHeight.current - emptyFieldHeight.current))
        textInput.current?.clear()
        setText('')
        setAttachments([])
        if (context.length) keepSavedContext.current = true
        setContext([])
        setMentions([])
        setCaret(0)
        setForced(undefined)
        if (draftKey) {
          latest().clearComposerDraft(draftKey, {})
          latest().setDraft(draftKey, '')
          latest().setDraft(`${draftKey}:restored-attachments`, '')
        }
      }
      // Above anything typed since, and into its own draft when another box, or none, is on screen by now.
      const putBack = async () => {
        // Off screen there is no box to wait for, and the words are kept at once.
        if (shown.current) await drawnEmpty
        if (shown.current && origin.current === submittedOwner) {
          if (edits.current === editsAtSend) writeBox(sentState)
          else takeBack.current(sentState)
        } else if (submittedOwner)
          returnUnsent(
            submittedOwner,
            sentState,
            () => latest().drafts,
            (key, text) => latest().setDraft(key, text),
          )
      }
      if (taken.length) AccessibilityInfo.announceForAccessibility(say('Your message goes once its files are uploaded'))
      clearBox()
      const editsAtSend = edits.current
      let accepted: void | false = undefined
      try {
        accepted = await onSend(
          expanded,
          running ? sendMode : 'send',
          sentState.attachments.map((a) => a.id),
          merged,
          sentState.attachments,
          sentState,
        )
      } catch (error) {
        await putBack()
        throw error
      }
      // Destination clarification is still composing; the reviewed draft and its attachments come back.
      if (accepted === false) await putBack()
      return accepted !== false
    } catch (error) {
      Alert.alert(say('Could not send'), error instanceof Error ? error.message : String(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  const choosing = running && has && !offline && !limited && !viewOnly && !busy && !choosingFiles && !dictating
  const holdToChoose = sendChoice(
    choosing,
    mode,
    {
      queue: t.queue,
      steer: t.steer,
      queueHelp: say('Reaches the agent once its turn ends'),
      steerHelp: say('Reaches the agent as soon as its current step is done'),
      menu: say('The agent is working. When should this reach it?'),
      cancel: say('Cancel'),
    },
    (chosen) => {
      tap()
      void submit(chosen)
    },
  )
  // A hardware keyboard sends as on the desktop: Enter is Send, and Command-Enter reaches a working agent the other way
  // (queue or steer), or otherwise sends and opens the next thread waiting.
  useHardwareSendKeys(textInput, (key) => {
    if (!ready || viewOnly || busy || choosingFiles || dictating) return
    if (key === 'alternate' && choosing) return void submit(mode === 'queue' ? 'steer' : 'queue')
    if (key === 'alternate' && has) return void submit().then((sent) => (sent ? onSendNext?.() : undefined))
    if (has || !predicted) return void submit()
    setSendingPrediction(predicted)
    edit(predicted)
  })
  return (
    <ComposerSurface>
      {header || (routeChat && !limited && nextRoute.chip) ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: space.xs,
            paddingHorizontal: space.s,
            paddingTop: space.s,
          }}
        >
          {routeChat && !limited ? (
            <ProviderRouteChip chat={routeChat} chip={nextRoute.chip} onChange={nextRoute.reload} />
          ) : null}
          {header}
        </View>
      ) : null}
      {activity}
      {!activity && (
        <GoalQueueTray
          goal={goal}
          queue={queue}
          paused={queuePaused}
          stopped={queueStopped}
          steers={queueSteers}
          onResumeQueue={onResumeQueue}
          onToggleGoal={onToggleGoal}
          onClearGoal={onClearGoal}
          onRemove={onRemoveQueued}
          onSendNow={onSendQueuedNow}
          onSendAll={onSendAllQueued}
          onSteer={onSteerQueued}
          onEdit={onEditQueued}
          onMove={onMoveQueued}
          onPhone={isQueuedOnPhone}
          computerId={computerId}
          running={running}
        />
      )}
      {attachments.length ||
      context.length ||
      quoteAtCaret >= 0 ||
      arrivingHere.length ||
      (fileAtCaret && chatId && taskId) ? (
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: space.m, paddingTop: space.s }}
        >
          {quoteAtCaret >= 0 ? (
            <ContextChip
              icon={Quote}
              label={quotes[quoteAtCaret]!.label.replace(/\s+/g, ' ')}
              detail={quotes[quoteAtCaret]!.label}
              open={() => setQuoteOpen(quoteAtCaret)}
              remove={() => removeQuote(quoteAtCaret)}
            />
          ) : null}
          {/* A tagged file sits in the text, where a tap only moves the cursor: with the cursor in it, it can open. */}
          {fileAtCaret && chatId && taskId ? (
            <ContextChip
              icon={<FileIcon path={fileAtCaret} size={13} />}
              label={fileAtCaret.split('/').at(-1) ?? fileAtCaret}
              ellipsize="middle"
              detail={fileAtCaret}
              open={() => void files.openLink(fileAtCaret)}
            />
          ) : null}
          {/* The pictures waiting to be sent open as one set, stepped through in order, as on the desktop. */}
          <ImageGalleryProvider items={attachmentIds}>
            {attachments.map((a) =>
              attachmentPreview(a.id) ? (
                <GalleryItem.Provider key={a.id} value={a.id}>
                  <AttachmentThumb
                    uri={attachmentPreview(a.id)!}
                    name={a.name}
                    remove={() => setAttachments((old) => old.filter((x) => x.id !== a.id))}
                  />
                </GalleryItem.Provider>
              ) : (
                <ContextChip
                  key={a.id}
                  icon={<FileIcon path={a.name} size={13} />}
                  label={a.name}
                  note={formatSize(a.size)}
                  ellipsize="middle"
                  // Read before sending, as on the desktop.
                  open={() => setReading(a)}
                  detail={
                    draftKey && store.drafts[`${draftKey}:restored-attachments`] === 'yes'
                      ? t.attachmentNeedsCheck
                      : undefined
                  }
                  remove={() => setAttachments((old) => old.filter((x) => x.id !== a.id))}
                />
              ),
            )}
          </ImageGalleryProvider>
          {arrivingHere.map((file) => (
            <ArrivingFile key={file.uri} file={file} />
          ))}
          {context.map((file) => (
            <ContextChip
              key={`${file.repoId}:${file.path}`}
              icon={<FileIcon path={file.path} size={13} />}
              label={file.path.split('/').at(-1) ?? file.path}
              ellipsize="middle"
              detail={file.path}
              open={chatId && taskId ? () => files.open(file.repoId, file.path) : undefined}
              remove={() => setContext((old) => old.filter((f) => f !== file))}
            />
          ))}
        </View>
      ) : null}
      <AttachmentTextSheet computerId={pc} file={reading} onClose={() => setReading(null)} />
      <SecretSheet open={secretSheet && !viewOnly} onClose={() => setSecretSheet(false)} onSave={insertSecret} />
      {editing ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            paddingLeft: space.l,
            paddingRight: 4,
            height: 34,
            borderBottomWidth: 0.5,
            borderBottomColor: c.line2,
          }}
        >
          <Pencil size={13} color={c.accent} />
          <T size={font.control} tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {editing.label}
          </T>
          <IconButton icon={X} label={say('Cancel editing')} size={30} tone="text2" onPress={() => onCancelEdit?.()} />
        </View>
      ) : null}
      {suggest.visible ? (
        <SuggestionList choices={suggest.choices} loading={suggest.loading} error={suggest.error} onChoose={pick} />
      ) : null}
      {guarding ? (
        <SecretGuardNotice
          kinds={guarding.matches.map((match) => match.kind)}
          busy={guardBusy}
          onSave={() => void saveGuarded()}
          onSendAnyway={sendGuarded}
          onEdit={editGuarded}
        />
      ) : null}
      {viewOnly ? (
        <T tone="text2" size={font.caption} style={{ paddingTop: space.s }} accessibilityRole="alert">
          {say(
            'This device can view threads and answer requests, but not send messages. Ask the host owner to pair it with full access.',
          )}
        </T>
      ) : null}
      <View style={{ paddingTop: 6 }}>
        <View style={{ paddingHorizontal: space.s }}>
          <DictationStatus
            state={dictation.snapshot.state}
            level={dictation.snapshot.level}
            onStop={() => dictation.session.stop()}
            onCancel={() => dictation.session.cancel()}
            onDismiss={() => dictation.session.cancel()}
            onInsert={() => {
              const inserted = dictation.session.insertReview(
                { draftKey: dictationKey, revision: revision.current, text: bodyText.current },
                { start: caret, end: caret },
              )
              if (!inserted) dictation.session.cancel()
            }}
            showSettings
          />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <TextInput
            onChangeText={(value) => {
              typed.current = value
              placedEnd.current = null
              // A space typed into the empty box takes the suggested message to change, as Tab does on the desktop.
              if (predicted && !text && value === ' ') {
                takeSuggestion(predicted)
                return
              }
              if (typedPullRequestChip(value)) return
              if (!edit(value) && forced) setForced(undefined)
            }}
            onSelectionChange={(event) => {
              setCaret(event.nativeEvent.selection.start)
              if (event.nativeEvent.selection.start !== placedEnd.current && !forced) placedEnd.current = null
              selectionEnd.current = event.nativeEvent.selection.end
              if (forced && event.nativeEvent.selection.start === forced.start) setForced(undefined)
            }}
            selection={forced}
            onLayout={(event) => {
              const { width, height } = event.nativeEvent.layout
              fieldHeight.current = height
              if (!text) emptyFieldHeight.current = height
              setDrawnField((size) => (size.width === width && size.height === height ? size : { width, height }))
            }}
            scrollEnabled={scrolls}
            multiline
            editable={!busy && !viewOnly && !dictating && !guardBusy}
            ref={textInput}
            placeholder={
              dictation.snapshot.state.phase === 'recording'
                ? t.dictateListening
                : (predicted ?? placeholder ?? t.messagePlaceholder)
            }
            placeholderTextColor={c.text3}
            style={{
              flex: 1,
              color: c.text,
              fontSize: font.body,
              lineHeight: FIELD_LINE,
              maxHeight: FIELD_MAX_HEIGHT,
              // The same height to the pixel; the change is what has the field measured again.
              minHeight: again ? 24.01 : 24,
              // Room outside the field, not padding inside it, which would scroll away with the words and let them run
              // up against the files above. With the 6pt above, the words sit 12pt from the top and 14pt from the side.
              marginVertical: 6,
              paddingLeft: 14,
              paddingRight: 10,
              paddingTop: 0,
              paddingBottom: 0,
              // The web preview draws a browser focus ring on the field; the caret is the field's focus.
              ...(Platform.OS === 'web' ? { outlineStyle: 'none' as never } : null),
            }}
          >
            {/* Quotes and finished references (@file, $skill, /command, a thread, #pull request) are chips in the text: a
            quote shows as its first words and a thread or pull request as its title, each standing for all of it in the
            draft; a reference keeps its own text, so the agent still receives it. */}
            <Text style={{ color: c.text }}>
              {fieldParts(field.text, field.atoms).map((part, index) =>
                typeof part === 'string' ? (
                  <MarkdownText key={index} source={part} />
                ) : part.kind === 'quote' ? (
                  <Text key={index} style={{ color: c.text2, backgroundColor: c.fill }}>
                    {field.text.slice(part.start, part.end)}
                  </Text>
                ) : (
                  // A reference reads as the transcript draws it, a link in the accent with no fill. A text field can't
                  // hold an icon, so its @, $ or / is drawn quieter in its place.
                  <Text key={index} style={{ color: c.accent, fontWeight: REFERENCE_APPEARANCE.fontWeight }}>
                    {/^[@$/#]/.test(field.text[part.start] ?? '')
                      ? [
                          <Text key="sigil" style={{ color: c.text3 }}>
                            {field.text[part.start]}
                          </Text>,
                          field.text.slice(part.start + 1, part.end),
                        ]
                      : field.text.slice(part.start, part.end)}
                  </Text>
                ),
              )}
            </Text>
          </TextInput>
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            // Attach's mark lines up with the words above it; the circle around it reaches past them, as on the desktop.
            paddingLeft: 6,
            paddingRight: 10,
            paddingBottom: 8,
            gap: 2,
          }}
        >
          {textOnly ? null : (
            <>
              <IconButton
                native
                icon={Plus}
                label={say('Attach')}
                size={COMPOSER_CHIP}
                tone="text2"
                onPress={() => setMenu('actions')}
              />
              <ModelChip
                value={model}
                onChange={onModel}
                computerId={computerId}
                limited={limited}
                loginPending={loginPending}
                asks={asks}
                access
              />
            </>
          )}
          <View style={{ flex: 1, minWidth: 0 }} />
          {/* The phone's Tab: the suggestion goes into the box to change before sending. */}
          {predicted ? (
            <IconButton
              native
              icon={Pencil}
              label={say('Edit suggested message')}
              hint={say('Puts it in the message box to change before sending.')}
              size={COMPOSER_CHIP}
              tone="text2"
              onPress={() => {
                takeSuggestion(predicted)
                textInput.current?.focus()
              }}
            />
          ) : null}
          {/* Dictation sits beside sending, where the words it writes go next. */}
          {mic.kind !== 'hidden' ? (
            <MicButton
              active={dictating}
              disabled={viewOnly || (dictating && dictation.snapshot.state.phase !== 'recording')}
              onPress={() =>
                dictation.snapshot.state.phase === 'recording' ? dictation.session.stop() : startDictation()
              }
            />
          ) : voiceSettings.enabled && !voiceCapability ? (
            // Nothing known yet: the button's room is held so nothing moves when it appears.
            <View style={{ width: 32, height: 32 }} />
          ) : null}
          {/* Stop and Resume take Send's place and are tapped while a thread streams, so they share its native tap. */}
          {running && !has && !offline ? (
            <NativePressable
              accessibilityRole="button"
              accessibilityLabel={stopping ? say('Stopping…') : t.stop}
              accessibilityState={{ disabled: !!stopping, busy: !!stopping }}
              disabled={stopping}
              hitSlop={slopFor(COMPOSER_CHIP)}
              onPress={() => {
                tap()
                onStop?.()
              }}
              style={{
                width: COMPOSER_CHIP,
                height: COMPOSER_CHIP,
                borderRadius: radius.full,
                backgroundColor: c.text,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {stopping ? <Spinner color={c.surface} /> : <Square size={13} color={c.surface} fill={c.surface} />}
            </NativePressable>
          ) : onResume && !has && !running && !offline ? (
            <NativePressable
              accessibilityRole="button"
              accessibilityLabel={resumeLabel ?? say('Continue where the agent left off')}
              hitSlop={slopFor(COMPOSER_CHIP)}
              onPress={() => {
                tap()
                onResume()
              }}
              style={{
                width: COMPOSER_CHIP,
                height: COMPOSER_CHIP,
                borderRadius: radius.full,
                backgroundColor: c.fill,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Play size={15} color={c.text} fill={c.text} />
            </NativePressable>
          ) : (
            // Recognised by the system's own tap gesture, not measured in JavaScript: a press that React Native works
            // out itself is dropped when the app is busy with a streaming thread or the composer has just moved with
            // the keyboard, and Send then needed a second tap.
            <NativePressable
              accessibilityRole="button"
              accessibilityHint={holdToChoose ? say('Hold to choose how to send') : undefined}
              accessibilityLabel={
                offline
                  ? say('Add to outbox')
                  : limited
                    ? t.queue
                    : running
                      ? mode === 'queue'
                        ? t.queue
                        : t.steer
                      : has
                        ? arrivingHere.length || holdsUploads
                          ? say('{0}, goes once its files are uploaded', { 0: say('Send') })
                          : say('Send')
                        : say('Send suggested message')
              }
              disabled={!ready || viewOnly || busy || choosingFiles || dictating}
              // A 32-point button beside the keyboard is easy to miss; the touch area reaches past it.
              hitSlop={10}
              onPress={() => {
                tap()
                if (has || !predicted) return void submit()
                setSendingPrediction(predicted)
                edit(predicted)
              }}
              onLongPress={holdToChoose}
              style={{
                width: COMPOSER_CHIP,
                height: COMPOSER_CHIP,
                borderRadius: radius.full,
                backgroundColor: ready ? c.primary : c.idle,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {offline ? (
                <Clock size={15} color={ready ? c.primaryInk : c.text3} strokeWidth={2.4} />
              ) : running && has && !limited ? (
                // While the agent works, Send says what it will do, as the desktop's does: steer into this turn, or
                // wait in the queue for the next. Holding it offers the other.
                mode === 'queue' ? (
                  <ListEnd size={16} color={ready ? c.primaryInk : c.text3} strokeWidth={2.4} />
                ) : (
                  <CornerDownRight size={16} color={ready ? c.primaryInk : c.text3} strokeWidth={2.4} />
                )
              ) : (
                <ArrowUp size={17} color={ready ? c.primaryInk : c.text3} strokeWidth={2.4} />
              )}
            </NativePressable>
          )}
        </View>
      </View>
      <Sheet open={menu === 'actions'} onClose={() => setMenu(null)} title={say('Add to message')}>
        <SheetGroup>
          {(
            [
              {
                key: 'file',
                icon: Paperclip,
                label: 'Attach a file',
                help: 'Any document up to 10 MB.',
                run: () => void upload('document'),
              },
              {
                key: 'photo',
                icon: ImageIcon,
                label: 'Choose a photo',
                help: 'From your photo library.',
                run: () => void upload('photos'),
              },
              {
                key: 'camera',
                icon: Camera,
                label: 'Take a photo',
                help: 'Use the camera now.',
                run: () => void upload('camera'),
              },
              ...(pastable
                ? [
                    {
                      key: 'paste',
                      icon: ClipboardPaste,
                      label: 'Paste a picture',
                      help: 'The picture you last copied.',
                      run: () => void upload('clipboard'),
                    },
                  ]
                : []),
              ...(discoverScope && !offline
                ? [
                    {
                      key: 'skills',
                      icon: Sparkles,
                      label: 'Use a skill',
                      help: 'Point the agent at a skill on the host.',
                      run: () => void discover(),
                    },
                  ]
                : []),
              ...(onContext
                ? [
                    {
                      key: 'context',
                      icon: Layers,
                      label: 'Add context',
                      help: 'Repositories and folders the project looks at first.',
                      run: onContext,
                    },
                  ]
                : []),
            ] as { key: string; icon: Icon; label: string; help: string; run(): void }[]
          ).map((item) => (
            <SheetOption
              key={item.key}
              icon={item.icon}
              title={say(item.label)}
              help={say(item.help)}
              onPress={() => afterMenu(item.run)}
            />
          ))}
        </SheetGroup>
        <SheetGroup>
          <SheetOption
            icon={SlidersHorizontal}
            title={say('Agent settings')}
            help={say('Account, permissions, provider fallback and speed for this thread.')}
            onPress={() => afterMenu(() => setMenu('settings'))}
          />
        </SheetGroup>
      </Sheet>
      <Sheet
        open={menu === 'skills'}
        onClose={() => setMenu(null)}
        title={say('Host skills')}
        search={{ value: filter, onChangeText: setFilter, placeholder: say('Search…') }}
      >
        <SheetGroup>
          {skills
            .filter((skill) => `${skill.name} ${skill.description}`.toLowerCase().includes(filter.toLowerCase()))
            .slice(0, 200)
            .map((skill) => (
              <SheetOption
                key={skill.path}
                icon={Sparkles}
                title={skill.name}
                help={skill.description}
                onPress={() => {
                  append(`\n${translate(store.language, 'Use the host skill at {0}.', { 0: skill.path })}`)
                  setMenu(null)
                }}
              />
            ))}
        </SheetGroup>
      </Sheet>
      <QuoteSheet
        quote={openQuote?.label}
        onClose={() => setQuoteOpen(null)}
        // Once the sheet has closed, as from a sent message: the scroll is lost while it is still over the conversation.
        onFind={onFindQuote && ((quote) => void afterDismissals(() => onFindQuote(quote)))}
        onRemove={() => {
          if (quoteOpen !== null) removeQuote(quoteOpen)
        }}
      />
      <Sheet open={menu === 'settings'} onClose={() => setMenu(null)} title={say('Agent settings')}>
        <SheetGroup title={say('Permissions')} footer={say('Applies to this thread from its next step.')}>
          {ACCESS_MODES.map((mode) => (
            <SheetOption
              key={mode.key}
              icon={mode.icon}
              title={say(mode.label)}
              help={say(mode.help)}
              selected={accessKey === mode.key}
              onPress={() => onModel(withOptions(model, { access: mode.key }))}
            />
          ))}
        </SheetGroup>
        <SheetGroup title={say('Behavior')}>
          <SheetOption
            icon={Shuffle}
            title={say('Automatic provider fallback')}
            help={say('Switch to the next provider when this one hits a limit.')}
            trailing={
              <Toggle
                accessibilityLabel={say('Automatic provider fallback')}
                value={model.settings?.autoFallback ?? true}
                onValueChange={(autoFallback) => onModel(withOptions(model, { autoFallback }))}
              />
            }
            onPress={() => onModel(withOptions(model, { autoFallback: !(model.settings?.autoFallback ?? true) }))}
          />
          <SheetOption
            icon={Zap}
            title={say('Fast mode')}
            help={say('Answers sooner on providers that offer a priority tier, at a higher usage cost.')}
            trailing={
              <Toggle
                accessibilityLabel={say('Fast mode')}
                value={model.settings?.serviceTier === 'fast'}
                onValueChange={(fast) => onModel(withOptions(model, { serviceTier: fast ? 'fast' : 'standard' }))}
              />
            }
            onPress={() =>
              onModel(withOptions(model, { serviceTier: model.settings?.serviceTier === 'fast' ? 'standard' : 'fast' }))
            }
          />
        </SheetGroup>
        {limitChat?.sessionId && !!store.appPreferences[limitChat.computerId] ? (
          <AutoResumeRows chatId={limitChat.id} />
        ) : null}
      </Sheet>
    </ComposerSurface>
  )
}

/**
 * The message box's surface: iOS keeps its glass, floating over the conversation like the other bottom controls;
 * Android draws an opaque surface with one quiet hairline, as the desktop's message box.
 */
function ComposerSurface({ children }: { children: ReactNode }) {
  const { c } = useTheme()
  if (Platform.OS === 'ios')
    return (
      <Glass radius={radius.xl} style={{ marginHorizontal: space.s + 2 }}>
        {children}
      </Glass>
    )
  return (
    <View
      style={{
        marginHorizontal: space.s + 2,
        borderRadius: radius.xl,
        overflow: 'hidden',
        backgroundColor: c.raised2,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: c.line2,
      }}
    >
      {children}
    </View>
  )
}

/** Where an attachment comes from: a file, the camera, the photo library, or a picture copied on the phone. */
export type AttachmentSource = 'document' | 'camera' | 'photos' | 'clipboard'

/** The files one source gives, at most `room` of them where its picker can say so; none when it was closed. */
export async function pickFiles(
  store: ReturnType<typeof useStore>,
  computerId: string,
  kind: AttachmentSource | PastedFile,
  room: number,
): Promise<PickedFile[]> {
  const say = (text: string) => translate(store.language, text)
  if (!store.isOnline(computerId)) throw new Error(say('Reconnect this host to upload an attachment.'))
  if (typeof kind === 'object') {
    // Pasted through the text field's own Paste; an item over the limit arrives without a copy.
    if (!kind.uri) throw new Error(say('Attachments must be 10 MB or smaller.'))
    return [{ uri: kind.uri, name: kind.name, size: kind.size }]
  }
  if (kind === 'clipboard') {
    // A text field takes only text from the paste menu, so a copied picture is read from the clipboard here.
    const { getImageAsync } = await import('expo-clipboard')
    const image = await getImageAsync({ format: 'jpeg', jpegQuality: 0.85 })
    if (!image) throw new Error(say('There is no picture on the clipboard.'))
    return [
      {
        uri: image.data,
        name: `pasted-${Date.now()}.jpg`,
        base64: image.data.slice(image.data.indexOf(',') + 1),
      },
    ]
  }
  if (kind === 'document') {
    const { getDocumentAsync } = await import('expo-document-picker')
    const result = await getDocumentAsync({ copyToCacheDirectory: true, multiple: true })
    return result.canceled ? [] : result.assets
  }
  const picker = await import('expo-image-picker')
  if (kind === 'camera' && !(await picker.requestCameraPermissionsAsync()).granted)
    throw new Error(say('Camera permission is required to take a photo.'))
  // Videos as well as photos, from the library and the camera.
  const result =
    kind === 'camera'
      ? await picker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 0.8 })
      : await picker.launchImageLibraryAsync(photoLibraryOptions(room))
  return result.canceled ? [] : pickedMedia(result.assets)
}

/** The field's text cut at its chips, with each chip's place in it. */
function fieldParts(field: string, atoms: ShownAtom[]): (string | ShownAtom)[] {
  const parts: (string | ShownAtom)[] = []
  let at = 0
  for (const atom of atoms) {
    if (atom.start < at) continue
    if (atom.start > at) parts.push(field.slice(at, atom.start))
    parts.push(atom)
    at = atom.end
  }
  if (at < field.length) parts.push(field.slice(at))
  return parts
}

/** A picture waiting to be sent, as a thumbnail with its own remove button. */
function AttachmentThumb({ uri, name, remove }: { uri: string; name: string; remove: () => void }) {
  const { c } = useTheme()
  const say = useSay()
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [uri])
  return (
    <View style={{ width: 56, height: 56 }}>
      {/* Opens full size before sending, as a picture in the thread does and the desktop's preview. */}
      <ImagePreview uri={uri} alt={name}>
        {failed ? (
          <View
            accessibilityLabel={name}
            style={{
              width: 56,
              height: 56,
              borderRadius: radius.row,
              backgroundColor: c.fill,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <ImageIcon size={20} color={c.text2} />
          </View>
        ) : (
          <Image
            source={{ uri }}
            accessibilityLabel={name}
            onError={() => setFailed(true)}
            style={{ width: 56, height: 56, borderRadius: radius.row, backgroundColor: c.fill }}
          />
        )}
      </ImagePreview>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={say('Remove {0}', { '0': name })}
        hitSlop={slopFor(20)}
        onPress={() => {
          tap()
          remove()
        }}
        style={{
          position: 'absolute',
          top: -6,
          right: -6,
          width: 20,
          height: 20,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: c.raised,
        }}
      >
        <X size={12} color={c.text} strokeWidth={2.4} />
      </Pressable>
    </View>
  )
}

/**
 * A chosen file on its way to the host, shown as it will look once there, with a spinner: a picture as its own
 * thumbnail, any other file as its name.
 */
function ArrivingFile({ file }: { file: PickedFile }) {
  const { c } = useTheme()
  const say = useSay()
  const picture = isPicture(file)
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [file.uri])
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${file.name}, ${say('Uploading to this host…')}`}
      style={
        picture
          ? {
              width: 56,
              height: 56,
              borderRadius: radius.row,
              overflow: 'hidden',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: c.fill,
            }
          : {
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              height: 26,
              maxWidth: 220,
              paddingHorizontal: 10,
              borderRadius: radius.full,
              backgroundColor: c.fill,
            }
      }
    >
      {picture ? (
        failed ? (
          <ImageIcon size={20} color={c.text2} style={{ position: 'absolute', opacity: 0.45 }} />
        ) : (
          <Image
            source={{ uri: file.uri }}
            onError={() => setFailed(true)}
            style={{ position: 'absolute', width: 56, height: 56, opacity: 0.4 }}
          />
        )
      ) : null}
      <Spinner size={picture ? undefined : 12} color={picture ? c.text : c.text2} />
      {picture ? null : (
        <T
          size={font.control}
          weight="500"
          tone="text2"
          numberOfLines={1}
          ellipsizeMode="middle"
          style={{ flexShrink: 1 }}
        >
          {file.name}
        </T>
      )}
    </View>
  )
}

function ContextChip({
  icon: I,
  label,
  note,
  detail,
  open,
  remove,
  ellipsize = 'tail',
}: {
  icon: typeof FileText | ReactNode
  label: string
  /** A quiet word after the label, such as a file's size. */
  note?: string
  detail?: string
  /** Opens what the chip stands for, such as a pinned file in the file screen. */
  open?: () => void
  /** Absent for a chip that only points at something in the text, such as the tagged file under the cursor. */
  remove?: () => void
  /** Where a long label gives way: a file name keeps its end, where versions and extensions differ. */
  ellipsize?: 'tail' | 'middle'
}) {
  const { c } = useTheme()
  const say = useSay()
  const content = (
    <>
      {/* Lucide icons are forwardRef objects, not functions: anything that is not already an element is a component. */}
      {isValidElement(I) ? I : I ? <IconOf icon={I as typeof FileText} color={c.accent} /> : null}
      <T size={font.control} weight="500" numberOfLines={1} ellipsizeMode={ellipsize} style={{ flexShrink: 1 }}>
        {label}
      </T>
      {note ? (
        <T size={font.caption} tone="text3">
          {note}
        </T>
      ) : null}
    </>
  )
  return (
    <View
      accessibilityLabel={open ? undefined : (detail ?? label)}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 26,
        paddingLeft: 8,
        paddingRight: 2,
        borderRadius: radius.full,
        backgroundColor: c.fill,
        maxWidth: 220,
      }}
    >
      {open ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={say('Open {0}', { '0': detail ?? label })}
          onPress={() => {
            tap()
            open()
          }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 }}
        >
          {content}
        </Pressable>
      ) : (
        content
      )}
      {remove ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={say('Remove {0}', { '0': label })}
          // 22pt drawn, 44pt to touch.
          hitSlop={11}
          onPress={() => {
            tap()
            remove()
          }}
          // A round target inside the round chip, so the press shade follows the pill's shape.
          style={({ pressed }) => ({
            width: 22,
            height: 22,
            borderRadius: radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <X size={12} color={c.text2} />
        </Pressable>
      ) : (
        <View style={{ width: 6 }} />
      )}
    </View>
  )
}

/** The model set's steps (e.g. Sol low → Sol medium → Astra medium): each names both a model and its effort. */
function StepRows({
  steps,
  selected,
  saved,
  standard,
  sets,
  setId,
  onSet,
  onPick,
  atLimit,
}: {
  atLimit: (model: ModelRow) => boolean
  steps: ModelStep[]
  /** Its place in the steps, or -1. */
  selected: number
  /** The one in use now, or -1. */
  saved: number
  /** The one new threads start on, or -1. */
  standard: number
  sets: { id: string; name: string }[]
  setId: string | undefined
  onSet: (id: string) => void
  onPick: (step: ModelStep) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <View>
      {sets.length > 1 ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space.s,
            paddingHorizontal: space.l,
            paddingVertical: space.s,
          }}
        >
          {sets.map((set) => (
            <Chip key={set.id} label={set.name} small selected={set.id === setId} onPress={() => onSet(set.id)} />
          ))}
        </View>
      ) : null}
      {/* One row per step: a step names a model and an effort, too much for a stop on a slider. */}
      <View accessibilityRole="radiogroup" accessibilityLabel={say('Model set step')}>
        {steps.map((entry, index) => (
          <Row
            key={`${entry.step.provider}:${entry.step.model}:${entry.step.effort ?? ''}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: index === selected }}
            onPress={() => {
              tap()
              onPick(entry)
            }}
          >
            <ProviderIcon provider={entry.model.provider} size={16} />
            <View style={{ flex: 1 }}>
              <T weight={index === selected ? '600' : '400'} numberOfLines={1}>
                {`${entry.model.label} ${say(effortName(entry.step.effort ?? ''))}`.trim()}
              </T>
              {index === saved || index === standard || atLimit(entry.model) ? (
                <T size={font.caption} tone={atLimit(entry.model) ? 'need' : 'text2'}>
                  {[
                    index === saved && say('In use now'),
                    index === standard && say('Default'),
                    atLimit(entry.model) && say('Limit reached'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </T>
              ) : null}
            </View>
            {index === selected ? <Check size={17} color={c.accent} /> : null}
          </Row>
        ))}
      </View>
    </View>
  )
}

/** Fast mode, for a model that offers it. */
function FastRow({
  value,
  model,
  onChange,
}: {
  value: ModelChoice
  model: ModelRow | undefined
  onChange: (value: ModelChoice) => void
}) {
  const say = useSay()
  if (!model || (value.provider !== 'codex' && !choosesSpeed(value.provider, model))) return null
  const fast = value.settings?.serviceTier === 'fast'
  return (
    <Row
      accessibilityRole="switch"
      accessibilityState={{ checked: fast }}
      onPress={() => {
        tap()
        onChange(withOptions(value, { serviceTier: fast ? 'standard' : 'fast' }))
      }}
    >
      <T style={{ flex: 1 }}>{say('Fast mode · higher usage')}</T>
      <T tone={fast ? 'accent' : 'text2'}>{fast ? say('On') : say('Off')}</T>
    </Row>
  )
}

type AccessKey = (typeof ACCESS_MODES)[number]['key']

/** What agents may do unasked: one row naming the choice, which opens the system's menu of the three with what each allows. */
function AccessRow({
  value,
  access,
  onChange,
}: {
  value: ModelChoice
  access: AccessKey
  onChange: (value: ModelChoice) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const current = ACCESS_MODES.find((mode) => mode.key === access) ?? ACCESS_MODES[2]
  const Mark = current.icon
  const choose = () => {
    tap()
    const title = say('Permissions')
    const message = ACCESS_MODES.map((mode) => `${say(mode.label)}: ${say(mode.help)}`).join('\n\n')
    const pick = (key: AccessKey) => {
      if (key !== access) onChange(withOptions(value, { access: key }))
    }
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title,
          message,
          options: [...ACCESS_MODES.map((mode) => say(mode.label)), say('Cancel')],
          cancelButtonIndex: ACCESS_MODES.length,
        },
        (index) => {
          const mode = ACCESS_MODES[index]
          if (mode) pick(mode.key)
        },
      )
    // Android's dialog holds three buttons, so it closes by tapping outside it instead of with Cancel.
    else
      Alert.alert(
        title,
        message,
        ACCESS_MODES.map((mode) => ({ text: say(mode.label), onPress: () => pick(mode.key) })),
        { cancelable: true },
      )
  }
  return (
    <Row
      accessibilityRole="button"
      accessibilityLabel={say('Permissions: {0}', { 0: say(current.label) })}
      accessibilityHint={say(current.help)}
      onPress={choose}
    >
      <T style={{ flex: 1 }}>{say('Permissions')}</T>
      <Mark size={14} color={c.text2} strokeWidth={1.8} />
      <T tone="text2">{say(current.label)}</T>
      <ChevronRight size={14} color={c.text3} />
    </Row>
  )
}

/**
 * What is selected and the button that saves it, always in sight under the picker's list. The effort stays as it was
 * where the new model has it, else it is the model's default, so it never has to be chosen; a step brings its own.
 */
function ChoiceBar({
  value,
  model,
  label,
  effort,
  fromStep,
  same,
  access,
  onChange,
  onSave,
}: {
  value: ModelChoice
  model: ModelRow | undefined
  label: string
  /** The effort it runs at, its default included. */
  effort: string
  fromStep: boolean
  /** It is what is in use already, so there is nothing to save. */
  same: boolean
  /** What agents may do unasked, when the thread's agent offers the choice. */
  access?: AccessKey
  onChange: (value: ModelChoice) => void
  onSave: () => void
}) {
  const { c } = useTheme()
  const say = useSay()
  // A model with no default effort of its own can leave it to the provider.
  const efforts = model ? [...(model.defaultEffort ? [] : ['']), ...model.efforts] : []
  // While searching, a small phone's keyboard leaves little room: the list gets it, and the rest is back afterwards.
  const typing = useKeyboardHeight().height > 0
  const choosable = !typing && !fromStep && efforts.length > 1
  const name = `${label} ${effort ? say(effortName(effort)) : ''}`.trim()
  return (
    <View
      style={{
        gap: space.s,
        paddingTop: space.m,
        paddingBottom: space.m,
        backgroundColor: c.raised2,
        borderTopLeftRadius: radius.sheet,
        borderTopRightRadius: radius.sheet,
      }}
    >
      <View
        accessibilityLiveRegion="polite"
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l }}
      >
        <ProviderIcon provider={value.provider} size={16} />
        <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </T>
        {fromStep ? (
          <T size={font.caption} tone="text2">
            {say('Effort set by this step')}
          </T>
        ) : !model && effort ? (
          // Its levels are not known without the list, but what it runs at is.
          <T size={font.caption} tone="text2">
            {say(effortName(effort))}
          </T>
        ) : model && !model.efforts.length ? (
          <T size={font.caption} tone="text2">
            {say('No effort setting')}
          </T>
        ) : null}
      </View>
      {choosable ? (
        <EffortRow
          efforts={efforts}
          value={effort}
          defaultEffort={model?.defaultEffort ?? ''}
          onChange={(level) => onChange({ ...value, effort: level })}
        />
      ) : null}
      {/* Here rather than above the list, which would move under a tap as models with and without it are selected. */}
      {typing ? null : <FastRow value={value} model={model} onChange={onChange} />}
      {/* Permissions are set once and rarely changed, so they sit with the save button as one row, out of the list's way. */}
      {typing || !access ? null : <AccessRow value={value} access={access} onChange={onChange} />}
      <Button
        title={same ? say('In use now') : say('Use {0}', { 0: name })}
        kind={same ? 'secondary' : 'primary'}
        disabled={same}
        onPress={onSave}
        style={{ marginHorizontal: space.l, marginTop: space.xs }}
      />
    </View>
  )
}

/**
 * While the agent works, holding Send offers both ways to send in the system action sheet; a tap still
 * sends the usual way. A menu view wrapped around the button swallowed taps on iOS, so the button itself takes the hold.
 */
function sendChoice(
  enabled: boolean,
  mode: 'queue' | 'steer',
  labels: { queue: string; steer: string; queueHelp: string; steerHelp: string; menu: string; cancel: string },
  onChoose: (mode: 'queue' | 'steer') => void,
): (() => void) | undefined {
  if (!enabled) return undefined
  // The usual way comes first, so the sheet reads the same as the tap.
  const choices = mode === 'steer' ? (['steer', 'queue'] as const) : (['queue', 'steer'] as const)
  const message = choices.map((choice) => `${labels[choice]}: ${labels[`${choice}Help`]}`).join('\n')
  const open = () => {
    tap()
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: labels.menu,
          message,
          options: [...choices.map((choice) => labels[choice]), labels.cancel],
          cancelButtonIndex: 2,
        },
        (index) => {
          const choice = choices[index]
          if (choice) onChoose(choice)
        },
      )
    else
      Alert.alert(labels.menu, message, [
        { text: labels.cancel, style: 'cancel' },
        ...choices.map((choice) => ({ text: labels[choice], onPress: () => onChoose(choice) })),
      ])
  }
  return open
}

function IconOf({ icon: I, color }: { icon: typeof FileText; color: string }) {
  return <I size={12} color={color} />
}

/**
 * Markdown as it is typed, as the desktop's box shows it: every character stays, markers dim, and bold, italic, struck,
 * linked, quoted and code text take their look, so the caret never jumps.
 */
function MarkdownText({ source }: { source: string }) {
  const { c } = useTheme()
  const look = (marks: MarkdownMark[]): TextStyle => ({
    ...(marks.includes('marker') ? { color: c.text2 } : null),
    ...(marks.includes('strong') || marks.includes('heading') ? { fontWeight: '600' as const } : null),
    ...(marks.includes('emphasis') ? { fontStyle: 'italic' as const } : null),
    ...(marks.includes('strike') ? { color: c.text2, textDecorationLine: 'line-through' as const } : null),
    ...(marks.includes('quote') ? { color: c.text2 } : null),
    ...(marks.includes('link') ? { color: c.accent } : null),
    ...(marks.includes('code')
      ? {
          fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
          backgroundColor: c.fill,
          fontSize: Math.round(font.body * 0.92),
        }
      : null),
  })
  return (
    <>
      {markdownRuns(source).map((run, index) =>
        run.marks.length ? (
          <Text key={index} style={look(run.marks)}>
            {run.text}
          </Text>
        ) : (
          run.text
        ),
      )}
    </>
  )
}
