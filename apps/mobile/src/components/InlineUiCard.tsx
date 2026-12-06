import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Image as Picture,
  Linking,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type ImageStyle,
  type ViewStyle,
} from 'react-native'
import Svg, { Path } from 'react-native-svg'
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Bell,
  BellOff,
  Bookmark,
  Calendar,
  CalendarDays,
  Camera,
  Car,
  Check,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleUser,
  Clock,
  CreditCard,
  Download,
  Ellipsis,
  EllipsisVertical,
  Eye,
  EyeOff,
  FastForward,
  Folder,
  Heart,
  HeartOff,
  House,
  Image,
  Inbox,
  Info,
  Lock,
  LockOpen,
  Mail,
  MapPin,
  Menu,
  Minus,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Plane,
  Play,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Reply,
  Rewind,
  Search,
  Send,
  Settings,
  Share2,
  ShoppingCart,
  SkipBack,
  SkipForward,
  Smartphone,
  Square,
  Star,
  StarHalf,
  StarOff,
  Ticket,
  TrainFront,
  Trash2,
  TriangleAlert,
  Upload,
  User,
  Utensils,
  Volume,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from '../icons'
import { inlineRuns } from '@ramu/shared/inlineMarks'
import {
  keepCardPrompt,
  type InlineSurface,
  type InlineUiComponent,
  type InlineUiIcon,
  type InlineUiTone,
} from '@ramu/shared/chat/inlineUi'
import {
  asBoolean,
  asNumber,
  asText,
  asTextList,
  bindingTokens,
  checkComponent,
  childrenOf,
  editKey,
  evaluate,
  imageUrl,
  keepEdits,
  pressButton,
  textStyle,
  toneOf,
  withEdits,
  type InlineUiEdits,
  type InlineUiOutcome,
  type InlineUiPressable,
  type InlineUiScope,
} from '@ramu/shared/chat/inlineUiRuntime'
import type { Chat } from '../runtime/types'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, radius, space, useTheme } from '../theme'
import { Option as ChoiceOption } from './ChoiceOption'
import {
  Button,
  Card,
  Chip,
  DetailRow,
  IconButton,
  Notice,
  Pill,
  Segmented,
  T,
  Toggle,
  ToneMark,
  toneColor,
  type Icon,
} from './ui'

const ICONS: Record<InlineUiIcon, Icon> = {
  accountCircle: CircleUser,
  add: Plus,
  arrowBack: ArrowLeft,
  arrowForward: ArrowRight,
  attachFile: Paperclip,
  calendarToday: CalendarDays,
  call: Phone,
  camera: Camera,
  check: Check,
  close: X,
  delete: Trash2,
  download: Download,
  edit: Pencil,
  event: Calendar,
  error: CircleAlert,
  fastForward: FastForward,
  favorite: Heart,
  favoriteOff: HeartOff,
  folder: Folder,
  help: CircleHelp,
  home: House,
  info: Info,
  locationOn: MapPin,
  lock: Lock,
  lockOpen: LockOpen,
  mail: Mail,
  menu: Menu,
  moreHoriz: Ellipsis,
  moreVert: EllipsisVertical,
  notifications: Bell,
  notificationsOff: BellOff,
  pause: Pause,
  payment: CreditCard,
  person: User,
  phone: Smartphone,
  photo: Image,
  play: Play,
  print: Printer,
  refresh: RefreshCw,
  rewind: Rewind,
  search: Search,
  send: Send,
  settings: Settings,
  share: Share2,
  shoppingCart: ShoppingCart,
  skipNext: SkipForward,
  skipPrevious: SkipBack,
  star: Star,
  starHalf: StarHalf,
  starOff: StarOff,
  stop: Square,
  upload: Upload,
  visibility: Eye,
  visibilityOff: EyeOff,
  volumeDown: Volume1,
  volumeMute: Volume,
  volumeOff: VolumeX,
  volumeUp: Volume2,
  warning: TriangleAlert,
  archive: Archive,
  bookmark: Bookmark,
  car: Car,
  flight: Plane,
  hotel: BedDouble,
  inbox: Inbox,
  receipt: Receipt,
  reply: Reply,
  restaurant: Utensils,
  schedule: Clock,
  ticket: Ticket,
  train: TrainFront,
}
/** A2UI card tones in the app's own state colors. */
const APP_TONE: Record<InlineUiTone, 'muted' | 'accent' | 'ok' | 'warn' | 'bad'> = {
  neutral: 'muted',
  info: 'accent',
  success: 'ok',
  warning: 'warn',
  danger: 'bad',
}
const NOTICE_ICON: Record<InlineUiTone, Icon> = {
  neutral: Info,
  info: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
}
const IMAGE_SIZE: Record<string, ImageStyle> = {
  icon: { width: 24, height: 24, borderRadius: radius.xs },
  avatar: { width: 40, height: 40, borderRadius: radius.full },
  smallFeature: { width: 112, height: 80, borderRadius: radius.s },
  mediumFeature: { width: '100%', maxWidth: 320, height: 144, borderRadius: radius.s },
  largeFeature: { width: '100%', height: 224, borderRadius: radius.s },
  header: { width: '100%', height: 128, borderRadius: radius.s },
}
const IMAGE_FIT: Record<string, ImageStyle['resizeMode']> = {
  contain: 'contain',
  cover: 'cover',
  fill: 'stretch',
  none: 'center',
  scaleDown: 'contain',
}

const isSvgPath = (value: unknown): value is { svgPath: unknown } =>
  !!value && typeof value === 'object' && 'svgPath' in value

/** An icon by A2UI name, or the agent's own SVG path; an unknown name draws a question mark. */
function CardIcon({
  name,
  scope,
  color,
  size = 16,
  label,
}: {
  name: unknown
  scope: InlineUiScope
  color: string
  size?: number
  label?: string
}) {
  if (isSvgPath(name))
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityLabel={label}>
        <Path d={asText(evaluate(name.svgPath, scope))} fill={color} />
      </Svg>
    )
  const key = asText(evaluate(name, scope))
  const Glyph = Object.hasOwn(ICONS, key) ? ICONS[key as InlineUiIcon] : CircleHelp
  return <Glyph size={size} color={color} accessibilityLabel={label} />
}

/** A picture from an https address; one that fails to load leaves no empty frame behind. */
function CardImage({ src, alt, variant, fit }: { src: string | null; alt: string; variant?: string; fit?: string }) {
  const { c } = useTheme()
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return null
  return (
    <Picture
      source={{ uri: src }}
      accessibilityLabel={alt || undefined}
      accessibilityIgnoresInvertColors
      onError={() => setFailed(src)}
      resizeMode={IMAGE_FIT[fit ?? (variant === 'icon' ? 'contain' : 'cover')]}
      style={[{ backgroundColor: c.fill }, IMAGE_SIZE[variant ?? 'mediumFeature']]}
    />
  )
}

const JUSTIFY: Record<string, ViewStyle['justifyContent']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  spaceBetween: 'space-between',
  spaceAround: 'space-around',
  spaceEvenly: 'space-evenly',
  stretch: 'flex-start',
}
const ALIGN: Record<string, ViewStyle['alignItems']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
}

interface Context {
  surface: InlineSurface
  byId: Map<string, InlineUiComponent>
  canAct: boolean
  busy: string | null
  write(tokens: readonly string[], value: unknown): void
  press(component: InlineUiPressable, scope: InlineUiScope): void
}

/** Bold, italic and code from an agent's text; links stay words, so nothing in a card navigates. */
function RichText({ text, look = 'body' }: { text: string; look?: 'title' | 'subtitle' | 'caption' | 'body' }) {
  const { c } = useTheme()
  return (
    <T
      size={look === 'caption' ? font.caption : look === 'title' ? font.body + 1 : font.body - 1}
      weight={look === 'title' ? '600' : look === 'subtitle' ? '500' : undefined}
      tone={look === 'caption' || look === 'subtitle' ? 'muted' : 'text'}
      accessibilityRole={look === 'title' ? 'header' : undefined}
    >
      {text.split('\n').map((line, index) => (
        <Text key={index}>
          {index > 0 ? '\n' : null}
          {inlineRuns(line).map((run, at) =>
            run.style === 'marker' ? null : (
              <Text
                key={at}
                style={
                  run.style === 'bold'
                    ? { fontWeight: '600' }
                    : run.style === 'italic'
                      ? { fontStyle: 'italic' }
                      : run.style === 'code'
                        ? { fontFamily: font.mono, backgroundColor: c.fill }
                        : undefined
                }
              >
                {run.style === 'code' ? run.text.replace(/^`+|`+$/g, '') : run.text}
              </Text>
            ),
          )}
        </Text>
      ))}
    </T>
  )
}

function Labelled({ label, error, children }: { label?: string; error?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      {label ? (
        <T size={font.caption} tone="muted">
          {label}
        </T>
      ) : null}
      {children}
      {error ? (
        <T size={font.caption} tone="bad">
          {error}
        </T>
      ) : null}
    </View>
  )
}

function Tabbed({ tabs, render }: { tabs: { key: string; label: string }[]; render: (index: number) => ReactNode }) {
  const [tab, setTab] = useState('0')
  return (
    <View style={{ gap: space.s }}>
      <Segmented value={tab} onChange={setTab} options={tabs} small />
      {render(Number(tab))}
    </View>
  )
}

function Node({ id, scope, context, depth }: { id: string; scope: InlineUiScope; context: Context; depth: number }) {
  const { c } = useTheme()
  const say = useSay()
  const component = context.byId.get(id)
  // The host checks every reference and nesting depth before a card is recorded; this guards older events only.
  if (!component || depth > 20) return null
  const text = (value: unknown) => asText(evaluate(value, scope))
  const label = component['@accessibility']?.label ? text(component['@accessibility'].label) : undefined
  const flex: ViewStyle | undefined = component.weight ? { flexGrow: component.weight, flexBasis: 0 } : undefined
  const children = (list: string[] | { componentId: string; path: string }) =>
    childrenOf(list, scope).map((child) => (
      <Node
        key={child.key}
        id={child.id}
        scope={{ ...scope, base: child.base, index: child.index }}
        context={context}
        depth={depth + 1}
      />
    ))
  /** Every child is one kind of part, so a list of rows or a stack of facts can sit closer than mixed content. */
  const allOf = (list: string[] | { componentId: string; path: string }, kind: InlineUiComponent['component']) => {
    const ids = Array.isArray(list) ? list : [list.componentId]
    return ids.length > 0 && ids.every((child) => context.byId.get(child)?.component === kind)
  }
  const tokens = 'value' in component ? bindingTokens(component.value, scope) : null
  const write = (value: unknown) => tokens && context.write(tokens, value)
  const check = checkComponent(component, scope)
  const editable = context.canAct && !!tokens
  const field = {
    color: c.text,
    fontSize: font.body - 1,
    padding: space.m,
    borderRadius: radius.s + 2,
    backgroundColor: c.fill,
  }
  switch (component.component) {
    case 'Text':
      return (
        <View style={flex} accessibilityLabel={label}>
          <RichText text={text(component.text)} look={textStyle(component.variant)} />
        </View>
      )
    case 'Icon':
      return <CardIcon name={component.name} scope={scope} color={c.muted} label={label} />
    case 'Image':
      return (
        <View style={flex}>
          <CardImage
            src={imageUrl(evaluate(component.url, scope))}
            alt={component.description === undefined ? (label ?? '') : text(component.description)}
            variant={component.variant}
            fit={component.fit}
          />
        </View>
      )
    case 'Badge':
      return (
        <View style={[{ flexDirection: 'row' }, flex]} accessibilityLabel={label}>
          <Pill tone={APP_TONE[toneOf(component.tone, scope)]}>{text(component.text)}</Pill>
        </View>
      )
    case 'Notice': {
      const tone = toneOf(component.tone, scope)
      return (
        <View style={flex}>
          <Notice
            tone={APP_TONE[tone]}
            icon={NOTICE_ICON[tone]}
            title={component.title === undefined ? undefined : text(component.title).replace(/\*\*|__|`/g, '')}
          >
            {text(component.text).replace(/\*\*|__|`/g, '')}
          </Notice>
        </View>
      )
    }
    case 'Detail':
      return (
        <View style={flex}>
          <DetailRow
            label={text(component.label)}
            icon={
              component.icon === undefined || isSvgPath(component.icon)
                ? undefined
                : (ICONS[text(component.icon) as InlineUiIcon] ?? undefined)
            }
          >
            <RichText text={text(component.value)} />
          </DetailRow>
        </View>
      )
    case 'Item': {
      const image = component.image === undefined ? null : imageUrl(evaluate(component.image, scope))
      const selected = component.selected === undefined ? false : asBoolean(evaluate(component.selected, scope))
      const badge = component.badge === undefined ? '' : text(component.badge)
      const meta = component.meta === undefined ? '' : text(component.meta)
      const subtitle = component.subtitle === undefined ? '' : text(component.subtitle)
      const tone = APP_TONE[toneOf(component.badgeTone, scope)]
      const title = text(component.title)
      const pressable = !!component.action
      const disabled = !context.canAct || !check.valid || context.busy !== null
      return (
        <Pressable
          accessibilityRole={pressable ? 'button' : undefined}
          accessibilityLabel={label ?? [title, subtitle, meta, badge].filter(Boolean).join(', ')}
          accessibilityState={pressable ? { disabled, selected } : undefined}
          disabled={!pressable || disabled}
          onPress={() => context.press(component, scope)}
          style={({ pressed }) => [
            {
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: space.m,
              paddingVertical: space.s,
              paddingHorizontal: space.s,
              marginHorizontal: -space.s,
              borderRadius: radius.s,
              backgroundColor: pressed || selected ? c.pressed : 'transparent',
              opacity: pressable && disabled && context.busy === null ? 0.5 : 1,
            },
            flex,
          ]}
        >
          {image ? (
            <CardImage src={image} alt="" variant="avatar" fit="cover" />
          ) : component.icon !== undefined ? (
            <ToneMark tone={tone}>
              <CardIcon name={component.icon} scope={scope} color={toneColor(c, tone)} size={15} />
            </ToneMark>
          ) : null}
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
              <T size={font.body - 1} weight="500" numberOfLines={1} style={{ flex: 1 }}>
                {context.busy === component.id ? say('Sending…') : title}
              </T>
              {meta ? (
                <T size={font.caption} tone="muted">
                  {meta}
                </T>
              ) : null}
            </View>
            {subtitle || badge ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <T size={font.caption} tone="muted" numberOfLines={2} style={{ flex: 1 }}>
                  {subtitle}
                </T>
                {badge ? <Pill tone={tone}>{badge}</Pill> : null}
              </View>
            ) : null}
          </View>
          {selected ? <Check size={16} color={c.accent} style={{ alignSelf: 'center' }} /> : null}
        </Pressable>
      )
    }
    case 'Row':
    case 'Column': {
      const row = component.component === 'Row'
      return (
        <View
          accessibilityLabel={label}
          style={[
            {
              flexDirection: row ? 'row' : 'column',
              flexWrap: row ? 'wrap' : 'nowrap',
              gap: !row && allOf(component.children, 'Detail') ? space.xs + 2 : space.s,
              justifyContent: JUSTIFY[component.justify ?? 'start'],
              alignItems: ALIGN[component.align ?? (row ? 'center' : 'stretch')],
            },
            flex,
          ]}
        >
          {children(component.children)}
        </View>
      )
    }
    case 'List':
      return component.direction === 'horizontal' ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.s }}>
          {children(component.children)}
        </ScrollView>
      ) : (
        <View accessibilityLabel={label} style={[{ gap: allOf(component.children, 'Item') ? 0 : space.s }, flex]}>
          {children(component.children)}
        </View>
      )
    case 'Card':
      return (
        <View
          accessibilityLabel={label}
          style={[{ padding: space.m, borderRadius: radius.m, backgroundColor: c.fill }, flex]}
        >
          <Node id={component.child} scope={scope} context={context} depth={depth + 1} />
        </View>
      )
    case 'Tabs':
      return (
        <Tabbed
          tabs={component.tabs.map((tab, index) => ({ key: String(index), label: text(tab.title) }))}
          render={(index) => (
            <Node id={component.tabs[index]!.child} scope={scope} context={context} depth={depth + 1} />
          )}
        />
      )
    case 'Divider':
      return component.axis === 'vertical' ? (
        <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.line }} />
      ) : (
        <View style={{ height: 1, backgroundColor: c.line }} />
      )
    case 'Button': {
      const child = context.byId.get(component.child)
      const title = child?.component === 'Text' ? text(child.text).replace(/\*\*|__|`/g, '') : (label ?? component.id)
      return (
        <Button
          title={context.busy === component.id ? say('Sending…') : title}
          accessibilityLabel={label ?? title}
          kind={
            component.variant === 'primary'
              ? 'primary'
              : component.variant === 'danger'
                ? 'danger'
                : component.variant === 'borderless'
                  ? 'ghost'
                  : 'secondary'
          }
          disabled={!context.canAct || !check.valid || context.busy !== null}
          onPress={() => context.press(component, scope)}
          style={flex}
        />
      )
    }
    case 'TextField': {
      const value = text(component.value)
      const name = text(component.label)
      return (
        <View style={flex}>
          <Labelled label={name} error={value && !check.valid ? check.message : undefined}>
            <TextInput
              value={value}
              editable={editable}
              accessibilityLabel={name}
              placeholder={component.placeholder === undefined ? undefined : text(component.placeholder)}
              placeholderTextColor={c.placeholder}
              multiline={component.variant === 'longText'}
              secureTextEntry={component.variant === 'obscured'}
              keyboardType={component.variant === 'number' ? 'decimal-pad' : 'default'}
              onChangeText={(next) => write(component.variant === 'number' ? (asNumber(next) ?? next) : next)}
              style={[field, component.variant === 'longText' ? { minHeight: 72, textAlignVertical: 'top' } : null]}
            />
          </Labelled>
        </View>
      )
    }
    case 'CheckBox': {
      const name = text(component.label)
      return (
        <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.m }, flex]}>
          <T style={{ flex: 1 }}>{name}</T>
          <Toggle
            value={asBoolean(evaluate(component.value, scope))}
            onValueChange={(next) => write(next)}
            disabled={!editable}
            accessibilityLabel={name}
          />
        </View>
      )
    }
    case 'ChoicePicker': {
      const selected = asTextList(evaluate(component.value, scope))
      const multiple = component.variant === 'multipleSelection'
      const toggle = (value: string) =>
        write(
          multiple ? (selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]) : [value],
        )
      const name = component.label === undefined ? label : text(component.label)
      return (
        <View style={flex}>
          <Labelled label={name} error={check.valid ? undefined : check.message}>
            {component.displayStyle === 'chips' ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
                {component.options.map((option) => (
                  <Chip
                    key={option.value}
                    label={text(option.label)}
                    selected={selected.includes(option.value)}
                    onPress={() => editable && toggle(option.value)}
                  />
                ))}
              </View>
            ) : (
              <View style={{ gap: space.xs }} accessibilityRole={multiple ? undefined : 'radiogroup'}>
                {component.options.map((option) => (
                  <ChoiceOption
                    key={option.value}
                    label={text(option.label)}
                    multi={multiple}
                    selected={selected.includes(option.value)}
                    onPress={editable ? () => toggle(option.value) : undefined}
                  />
                ))}
              </View>
            )}
          </Labelled>
        </View>
      )
    }
    case 'Slider': {
      // A stepper stands in for a slider: precise with a thumb, and adjustable by VoiceOver and TalkBack.
      const min = component.min ?? 0
      const value = asNumber(evaluate(component.value, scope)) ?? min
      const step = component.steps ? (component.max - min) / component.steps : 1
      const name = component.label === undefined ? (label ?? '') : text(component.label)
      const set = (next: number) => write(Math.min(component.max, Math.max(min, Number(next.toFixed(6)))))
      return (
        <View
          style={[{ flexDirection: 'row', alignItems: 'center', gap: space.s }, flex]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={name}
          accessibilityValue={{ min, max: component.max, now: value }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(event) =>
            editable && set(value + (event.nativeEvent.actionName === 'increment' ? step : -step))
          }
        >
          <T style={{ flex: 1 }}>{name}</T>
          <IconButton
            icon={Minus}
            label={say('Decrease')}
            disabled={!editable || value <= min}
            onPress={() => set(value - step)}
          />
          <T weight="600" style={{ minWidth: 36, textAlign: 'center' }}>
            {String(value)}
          </T>
          <IconButton
            icon={Plus}
            label={say('Increase')}
            disabled={!editable || value >= component.max}
            onPress={() => set(value + step)}
          />
        </View>
      )
    }
    case 'DateTimeInput': {
      const hint =
        component.enableDate && component.enableTime
          ? 'YYYY-MM-DDTHH:MM'
          : component.enableTime
            ? 'HH:MM'
            : 'YYYY-MM-DD'
      const name = component.label === undefined ? undefined : text(component.label)
      return (
        <View style={flex}>
          <Labelled label={name} error={check.valid ? undefined : check.message}>
            <TextInput
              value={text(component.value)}
              editable={editable}
              accessibilityLabel={name}
              placeholder={hint}
              placeholderTextColor={c.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
              onChangeText={write}
              style={field}
            />
          </Labelled>
        </View>
      )
    }
  }
}

/** What a pressed button asks of the card's owner: an action the thread sends to the agent. */
export type InlineUiRequest = Exclude<InlineUiOutcome, { kind: 'open' } | { kind: 'none' }>

/**
 * A2UI surface drawn with the phone's own controls. Entries are kept as a draft on this phone until a button uses them,
 * and survive the card changing unless that same value changed.
 */
export function InlineUiSurface({
  surface,
  draftKey,
  canAct,
  label,
  footer,
  onRequest,
}: {
  surface: InlineSurface
  draftKey: string
  canAct: boolean
  label: string
  footer?: ReactNode
  /** Resolves true when the entries were used and the form should start over. */
  onRequest(request: InlineUiRequest): Promise<boolean>
}) {
  const store = useStore()
  const [edits, setEdits] = useState<InlineUiEdits>(() => {
    try {
      const saved = JSON.parse(store.drafts[draftKey] ?? '[]') as [string, { tokens: string[]; value: unknown }][]
      return new Map(Array.isArray(saved) ? saved : [])
    } catch {
      return new Map()
    }
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const previous = useRef(surface)
  useEffect(() => {
    if (previous.current.revision === surface.revision) return
    setEdits((current) => keepEdits(current, previous.current.dataModel, surface.dataModel))
    previous.current = surface
  }, [surface])
  useEffect(() => {
    store.setDraft(draftKey, edits.size ? JSON.stringify([...edits]) : '')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saves on [draftKey, edits]; the store's setter is stable in effect
  }, [draftKey, edits])
  const byId = useMemo(() => new Map(surface.components.map((c) => [c.id, c])), [surface.components])
  const model = useMemo(() => withEdits(surface.dataModel, edits), [surface.dataModel, edits])
  if (surface.deleted || !byId.has('root')) return null
  const locale = store.language === 'id' ? 'id-ID' : 'en-US'
  const context: Context = {
    surface,
    byId,
    canAct,
    busy,
    write: (tokens, value) => setEdits((current) => new Map(current).set(editKey(tokens), { tokens, value })),
    press: (component, scope) => {
      const outcome = pressButton(surface, component, scope)
      if (outcome.kind === 'open') void Linking.openURL(outcome.url).catch(() => {})
      if (outcome.kind === 'open' || outcome.kind === 'none') return
      setBusy(component.id)
      setError(null)
      onRequest(outcome)
        .then((reset) => reset && setEdits(new Map()))
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
        .finally(() => setBusy(null))
    },
  }
  return (
    <Card style={{ padding: space.m, gap: space.s }}>
      <View accessibilityLabel={label} style={{ gap: space.s }}>
        <Node id="root" scope={{ model, base: [], locale }} context={context} depth={0} />
      </View>
      {error ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : null}
      {footer}
    </Card>
  )
}

/** An agent's inline card in a thread on the phone; a button goes to the agent as the person's message. */
export function InlineUiCard({ surface, chat }: { surface: InlineSurface; chat: Chat }) {
  const say = useSay()
  const store = useStore()
  if (!chat.sessionId) return null
  const sessionId = chat.sessionId
  const viewer = store.computers.find((host) => host.id === chat.computerId)?.access === 'viewer'
  return (
    <InlineUiSurface
      surface={surface}
      draftKey={`${chat.computerId}:card:${sessionId}:${surface.surfaceId}`}
      canAct={!viewer}
      label={say('Card from the agent')}
      onRequest={async (request) => {
        if (request.kind !== 'event') return false
        await store.invoke(chat.computerId, 'agent.inlineUiAction', sessionId, request.action)
        void store.refresh(chat.computerId)
        return false
      }}
      footer={
        viewer ? null : (
          <Button
            kind="ghost"
            title={say('Keep as artifact')}
            onPress={() => void store.send(chat.id, keepCardPrompt(surface.surfaceId), 'queue')}
            style={{ alignSelf: 'flex-start' }}
          />
        )
      }
    />
  )
}
