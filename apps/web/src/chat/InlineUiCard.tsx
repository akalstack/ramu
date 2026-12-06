import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useJsonDraft } from '../composer/useJsonDraft'
import { sendToThread } from '../composer/sendToThread'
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
  type LucideIcon,
} from '@/icons'
import { cn } from 'cn'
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
import { Button } from '@/components/desktop-button'
import { DANGER_ACTION_CLASS, PRIMARY_ACTION_CLASS } from '@/components/button-classes'
import { DetailRow } from '@/components/detail-row'
import { Notice } from '@/components/notice'
import { RowButton } from '@/components/row-button'
import { Pill, ToneMark, type Tone } from '@/components/tone'
import { Checkbox } from '@/components/desktop-checkbox'
import { Input } from '@/components/desktop-input'
import { StepSlider } from '@/components/step-slider'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { invoke as onThisComputer } from '../ipc'
import { useHost, useHostConnection } from '../workspace/HostProvider'
import { notifyError } from './Notifications'
import { errorText } from '../workspace/TaskPane'
import { t, useLanguage } from '../i18n'

const ICONS: Record<InlineUiIcon, LucideIcon> = {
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
const APP_TONE: Record<InlineUiTone, Tone> = {
  neutral: 'neutral',
  info: 'accent',
  success: 'ok',
  warning: 'warn',
  danger: 'bad',
}
const JUSTIFY: Record<string, CSSProperties['justifyContent']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  spaceBetween: 'space-between',
  spaceAround: 'space-around',
  spaceEvenly: 'space-evenly',
  stretch: 'stretch',
}
const ALIGN: Record<string, CSSProperties['alignItems']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
}

/** Bold, italic and code from an agent's text, drawn as text; links stay words, so nothing in a card navigates. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split('\n').map((line, index) => (
        <span key={index}>
          {index > 0 && <br />}
          {inlineRuns(line).map((run, at) =>
            run.style === 'marker' ? null : run.style === 'bold' ? (
              <strong key={at}>{run.text}</strong>
            ) : run.style === 'italic' ? (
              <em key={at}>{run.text}</em>
            ) : run.style === 'code' ? (
              <code key={at} className="font-mono text-[0.92em]">
                {run.text.replace(/^`+|`+$/g, '')}
              </code>
            ) : (
              <span key={at}>{run.text}</span>
            ),
          )}
        </span>
      ))}
    </>
  )
}

const isSvgPath = (value: unknown): value is { svgPath: unknown } =>
  !!value && typeof value === 'object' && 'svgPath' in value

/** An icon by A2UI name, or the agent's own SVG path drawn in the text color; an unknown name draws a question mark. */
function CardIcon({
  name,
  scope,
  label,
  className,
  style,
}: {
  name: unknown
  scope: InlineUiScope
  label?: string
  className?: string
  style?: CSSProperties
}) {
  const a11y = label ? { 'aria-label': label, role: 'img' } : { 'aria-hidden': true }
  if (isSvgPath(name))
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" className={cn('size-4 shrink-0', className)} style={style} {...a11y}>
        <path d={asText(evaluate(name.svgPath, scope))} />
      </svg>
    )
  const key = asText(evaluate(name, scope))
  const Icon = Object.hasOwn(ICONS, key) ? ICONS[key as InlineUiIcon] : CircleHelp
  return <Icon className={cn('size-4 shrink-0', className)} style={style} {...a11y} />
}

const IMAGE_SIZE: Record<string, string> = {
  icon: 'size-6 rounded-(--radius-s)',
  avatar: 'size-10 rounded-full',
  smallFeature: 'h-20 w-28 rounded-(--radius-s)',
  mediumFeature: 'h-36 w-full max-w-[320px] rounded-(--radius-s)',
  largeFeature: 'h-56 w-full rounded-(--radius-s)',
  header: 'h-32 w-full rounded-(--radius-s)',
}
const IMAGE_FIT: Record<string, CSSProperties['objectFit']> = {
  contain: 'contain',
  cover: 'cover',
  fill: 'fill',
  none: 'none',
  scaleDown: 'scale-down',
}

/** A picture from an https address. It sends no referrer, and one that fails to load leaves no broken frame behind. */
function CardImage({
  src,
  alt,
  variant,
  fit,
  style,
}: {
  src: string | null
  alt: string
  variant?: string
  fit?: string
  style?: CSSProperties
}) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) return null
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setFailed(src)}
      style={{ objectFit: IMAGE_FIT[fit ?? (variant === 'icon' ? 'contain' : 'cover')], ...style }}
      className={cn('block flex-none bg-fill', IMAGE_SIZE[variant ?? 'mediumFeature'])}
    />
  )
}

interface Context {
  surface: InlineSurface
  byId: Map<string, InlineUiComponent>
  model: Record<string, unknown>
  locale: string
  canAct: boolean
  busy: string | null
  write(tokens: readonly string[], value: unknown): void
  press(component: InlineUiPressable, scope: InlineUiScope): void
}

function Field({ label, error, children }: { label?: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      {label ? <span className="text-caption text-muted-foreground">{label}</span> : null}
      {children}
      {error ? <span className="text-caption text-destructive">{error}</span> : null}
    </label>
  )
}

function Node({
  id,
  scope,
  context,
  depth,
  inline = false,
}: {
  id: string
  scope: InlineUiScope
  context: Context
  depth: number
  /** Inside a button, where only phrasing content belongs. */
  inline?: boolean
}) {
  const component = context.byId.get(id)
  // The server checks every reference and nesting depth before a card is recorded; this guards older events only.
  if (!component || depth > 20) return null
  const text = (value: unknown) => asText(evaluate(value, scope))
  const label = component['@accessibility']?.label ? text(component['@accessibility'].label) : undefined
  const flex = component.weight ? { flexGrow: component.weight, flexBasis: 0 } : undefined
  const children = (list: string[] | { componentId: string; path: string }, listItems = false) =>
    childrenOf(list, scope).map((child) => {
      const node = (
        <Node
          key={child.key}
          id={child.id}
          scope={{ ...scope, base: child.base, index: child.index }}
          context={context}
          depth={depth + 1}
        />
      )
      return listItems ? (
        <div key={child.key} role="listitem" className="min-w-0">
          {node}
        </div>
      ) : (
        node
      )
    })
  /** Every child is one kind of part, so a list of rows or a stack of facts can sit closer than mixed content. */
  const allOf = (list: string[] | { componentId: string; path: string }, kind: InlineUiComponent['component']) => {
    const ids = Array.isArray(list) ? list : [list.componentId]
    return ids.length > 0 && ids.every((child) => context.byId.get(child)?.component === kind)
  }
  const tokens = 'value' in component ? bindingTokens(component.value, scope) : null
  const write = (value: unknown) => tokens && context.write(tokens, value)
  const check = checkComponent(component, scope)
  const editable = context.canAct && !!tokens
  switch (component.component) {
    case 'Text': {
      const look = inline ? 'body' : textStyle(component.variant)
      const Tag = inline ? 'span' : look === 'title' ? 'h3' : look === 'subtitle' ? 'h4' : 'p'
      return (
        <Tag
          aria-label={label}
          style={flex}
          className={cn(
            'm-0 min-w-0 whitespace-pre-wrap break-words',
            look === 'title' && 'text-body font-semibold text-foreground',
            look === 'subtitle' && 'text-control font-medium text-muted-foreground',
            look === 'caption' && 'text-caption text-muted-foreground',
          )}
        >
          <RichText text={text(component.text)} />
        </Tag>
      )
    }
    case 'Icon':
      return (
        <CardIcon name={component.name} scope={scope} label={label} style={flex} className="text-muted-foreground" />
      )
    case 'Image':
      return (
        <CardImage
          src={imageUrl(evaluate(component.url, scope))}
          alt={component.description === undefined ? (label ?? '') : text(component.description)}
          variant={component.variant}
          fit={component.fit}
          style={flex}
        />
      )
    case 'Badge':
      return (
        <span style={flex} className="flex min-w-0">
          <Pill tone={APP_TONE[toneOf(component.tone, scope)]} aria-label={label}>
            {text(component.text)}
          </Pill>
        </span>
      )
    case 'Notice': {
      const tone = toneOf(component.tone, scope)
      return (
        <div style={flex} className="min-w-0">
          <Notice
            tone={APP_TONE[tone]}
            role={tone === 'danger' ? 'alert' : undefined}
            title={component.title === undefined ? undefined : <RichText text={text(component.title)} />}
          >
            <RichText text={text(component.text)} />
          </Notice>
        </div>
      )
    }
    case 'Detail':
      return (
        <div style={flex} className="min-w-0">
          <DetailRow
            label={text(component.label)}
            icon={component.icon === undefined ? undefined : <CardIcon name={component.icon} scope={scope} />}
          >
            <RichText text={text(component.value)} />
          </DetailRow>
        </div>
      )
    case 'Item': {
      const image = component.image === undefined ? null : imageUrl(evaluate(component.image, scope))
      const selected = component.selected === undefined ? false : asBoolean(evaluate(component.selected, scope))
      const badge = component.badge === undefined ? '' : text(component.badge)
      const meta = component.meta === undefined ? '' : text(component.meta)
      const subtitle = component.subtitle === undefined ? '' : text(component.subtitle)
      const tone = APP_TONE[toneOf(component.badgeTone, scope)]
      const content = (
        <>
          {image ? (
            <CardImage src={image} alt="" variant="avatar" fit="cover" />
          ) : component.icon !== undefined ? (
            <ToneMark tone={tone}>
              <CardIcon name={component.icon} scope={scope} />
            </ToneMark>
          ) : null}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">{text(component.title)}</span>
              {meta && <span className="flex-none text-caption text-muted-foreground tabular-nums">{meta}</span>}
            </span>
            {(subtitle || badge) && (
              <span className="flex min-w-0 items-center gap-2">
                <span className="line-clamp-2 min-w-0 flex-1 text-caption text-muted-foreground">{subtitle}</span>
                {badge && <Pill tone={tone}>{badge}</Pill>}
              </span>
            )}
          </span>
          {selected && <Check aria-hidden className="size-4 flex-none self-center text-brand" />}
        </>
      )
      if (!component.action)
        return (
          <div style={flex} aria-label={label} className="flex min-w-0 items-start gap-3 py-1.5">
            {content}
          </div>
        )
      return (
        <div style={flex} className="-mx-2 min-w-0">
          <RowButton
            aria-label={label}
            aria-pressed={selected}
            disabled={!context.canAct || !check.valid || context.busy !== null}
            title={check.valid ? undefined : check.message}
            onClick={() => context.press(component, scope)}
            className="items-start"
          >
            {context.busy === component.id ? (
              <span className="text-caption text-muted-foreground">{t('Sending…')}</span>
            ) : (
              content
            )}
          </RowButton>
        </div>
      )
    }
    case 'Row':
    case 'Column':
    case 'List': {
      const horizontal =
        component.component === 'Row' || (component.component === 'List' && component.direction === 'horizontal')
      const list = component.component === 'List'
      const rows = !horizontal && allOf(component.children, 'Item')
      const facts = !horizontal && allOf(component.children, 'Detail')
      return (
        <div
          aria-label={label}
          role={list ? 'list' : undefined}
          style={{
            ...flex,
            justifyContent: 'justify' in component ? JUSTIFY[component.justify ?? 'start'] : undefined,
            alignItems: ALIGN[component.align ?? (horizontal ? 'center' : 'stretch')],
          }}
          className={cn(
            'flex min-w-0',
            rows ? 'gap-0 divide-y divide-(--line)' : facts ? 'gap-1.5' : 'gap-2',
            horizontal ? 'flex-row flex-wrap' : 'flex-col',
            list && horizontal && 'flex-nowrap overflow-x-auto',
          )}
        >
          {children(component.children, list)}
        </div>
      )
    }
    case 'Card':
      return (
        <div
          style={flex}
          aria-label={label}
          className="flex min-w-0 flex-col rounded-(--radius-s) bg-fill p-[10px_12px]"
        >
          <Node id={component.child} scope={scope} context={context} depth={depth + 1} />
        </div>
      )
    case 'Tabs':
      return (
        <Tabs defaultValue="0" style={flex} className="min-w-0 gap-2">
          <TabsList variant="line" aria-label={label}>
            {component.tabs.map((tab, index) => (
              <TabsTrigger key={index} value={String(index)}>
                {text(tab.title)}
              </TabsTrigger>
            ))}
          </TabsList>
          {component.tabs.map((tab, index) => (
            <TabsContent key={index} value={String(index)}>
              <Node id={tab.child} scope={scope} context={context} depth={depth + 1} />
            </TabsContent>
          ))}
        </Tabs>
      )
    case 'Divider':
      return <Separator orientation={component.axis === 'vertical' ? 'vertical' : 'horizontal'} />
    case 'Button': {
      const sending = context.busy === component.id
      return (
        <Button
          style={flex}
          aria-label={label}
          variant={
            component.variant === 'primary' || component.variant === 'danger'
              ? 'default'
              : component.variant === 'borderless'
                ? 'ghost'
                : 'secondary'
          }
          className={cn(
            component.variant === 'primary' && PRIMARY_ACTION_CLASS,
            component.variant === 'danger' && DANGER_ACTION_CLASS,
          )}
          disabled={!context.canAct || !check.valid || context.busy !== null}
          title={check.valid ? undefined : check.message}
          onClick={() => context.press(component, scope)}
        >
          {sending ? (
            t('Sending…')
          ) : (
            <Node id={component.child} scope={scope} context={context} depth={depth + 1} inline />
          )}
        </Button>
      )
    }
    case 'TextField': {
      const value = text(component.value)
      const placeholder = component.placeholder === undefined ? undefined : text(component.placeholder)
      const error = value && !check.valid ? check.message : undefined
      return (
        <div style={flex} className="min-w-0">
          <Field label={text(component.label)} error={error}>
            {component.variant === 'longText' ? (
              <Textarea
                value={value}
                placeholder={placeholder}
                disabled={!editable}
                aria-invalid={!!error}
                onChange={(event) => write(event.target.value)}
                className="min-h-16"
              />
            ) : (
              <Input
                value={value}
                placeholder={placeholder}
                disabled={!editable}
                aria-invalid={!!error}
                type={
                  component.variant === 'obscured' ? 'password' : component.variant === 'number' ? 'number' : 'text'
                }
                onChange={(event) =>
                  write(
                    component.variant === 'number'
                      ? (asNumber(event.target.value) ?? event.target.value)
                      : event.target.value,
                  )
                }
              />
            )}
          </Field>
        </div>
      )
    }
    case 'CheckBox':
      return (
        <label style={flex} className="flex min-w-0 items-center gap-2">
          <Checkbox
            checked={asBoolean(evaluate(component.value, scope))}
            disabled={!editable}
            onCheckedChange={(checked) => write(checked === true)}
          />
          <span>{text(component.label)}</span>
        </label>
      )
    case 'ChoicePicker': {
      const selected = asTextList(evaluate(component.value, scope))
      const multiple = component.variant === 'multipleSelection'
      const toggle = (value: string) =>
        write(
          multiple ? (selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]) : [value],
        )
      const groupLabel = component.label === undefined ? label : text(component.label)
      return (
        <fieldset style={flex} className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
          {groupLabel ? <legend className="mb-1 p-0 text-caption text-muted-foreground">{groupLabel}</legend> : null}
          {component.displayStyle === 'chips' || !multiple ? (
            <div role={multiple ? 'group' : 'radiogroup'} aria-label={groupLabel} className="flex flex-wrap gap-1.5">
              {component.options.map((option) => {
                const on = selected.includes(option.value)
                return (
                  <Button
                    key={option.value}
                    role={multiple ? undefined : 'radio'}
                    aria-checked={multiple ? undefined : on}
                    aria-pressed={multiple ? on : undefined}
                    variant={on ? 'default' : 'secondary'}
                    disabled={!editable}
                    onClick={() => toggle(option.value)}
                  >
                    {text(option.label)}
                  </Button>
                )
              })}
            </div>
          ) : (
            component.options.map((option) => (
              <label key={option.value} className="flex items-center gap-2">
                <Checkbox
                  checked={selected.includes(option.value)}
                  disabled={!editable}
                  onCheckedChange={() => toggle(option.value)}
                />
                <span>{text(option.label)}</span>
              </label>
            ))
          )}
          {!check.valid && check.message ? (
            <span className="text-caption text-destructive">{check.message}</span>
          ) : null}
        </fieldset>
      )
    }
    case 'Slider': {
      const min = component.min ?? 0
      const value = asNumber(evaluate(component.value, scope)) ?? min
      const step = component.steps ? (component.max - min) / component.steps : 1
      const name = component.label === undefined ? (label ?? '') : text(component.label)
      return (
        <div style={flex} className="flex min-w-0 flex-col gap-1">
          <div className="flex justify-between text-caption text-muted-foreground">
            <span>{name}</span>
            <span>{value}</span>
          </div>
          <StepSlider
            value={value}
            min={min}
            max={component.max}
            step={step > 0 ? step : 1}
            thumbLabel={name}
            disabled={!editable}
            onValueChange={(next) => write(Array.isArray(next) ? next[0] : next)}
          />
        </div>
      )
    }
    case 'DateTimeInput': {
      const type =
        component.enableDate && component.enableTime ? 'datetime-local' : component.enableTime ? 'time' : 'date'
      const bound = (value: unknown) => (value === undefined ? undefined : text(value) || undefined)
      return (
        <div style={flex} className="min-w-0">
          <Field
            label={component.label === undefined ? undefined : text(component.label)}
            error={check.valid ? undefined : check.message}
          >
            <Input
              type={type}
              value={text(component.value)}
              min={bound(component.min)}
              max={bound(component.max)}
              disabled={!editable}
              onChange={(event) => write(event.target.value)}
            />
          </Field>
        </div>
      )
    }
  }
}

type SavedEdits = [string, { tokens: readonly string[]; value: unknown }][]
const isSavedEdits = (value: unknown): value is SavedEdits =>
  Array.isArray(value) &&
  value.every(
    (entry) =>
      Array.isArray(entry) &&
      typeof entry[0] === 'string' &&
      !!entry[1] &&
      typeof entry[1] === 'object' &&
      Array.isArray((entry[1] as { tokens?: unknown }).tokens),
  )

/** What a pressed button asks of the card's owner: an action the thread sends to the agent. */
export type InlineUiRequest = Exclude<InlineUiOutcome, { kind: 'open' } | { kind: 'none' }>

/**
 * A2UI surface drawn with the app's own controls. What the person enters stays on this device as a draft until a button
 * uses it; when the card changes, entries stay unless that same value changed. `extra` joins the data model.
 */
export function InlineUiSurface({
  surface,
  draftKey,
  canAct,
  extra,
  label,
  footer,
  onRequest,
}: {
  surface: InlineSurface
  draftKey: string
  canAct: boolean
  extra?: Record<string, unknown>
  label: string
  footer?: ReactNode
  /** Resolves true when the entries were used and the form should start over. */
  onRequest(request: InlineUiRequest): Promise<boolean>
}) {
  const language = useLanguage()
  const { id: hostId } = useHost()
  // Entries survive switching threads and restarting, as a message draft does.
  const [saved, setSaved] = useJsonDraft<SavedEdits>(draftKey, hostId, [], isSavedEdits, (value) => value.length === 0)
  const edits = useMemo<InlineUiEdits>(() => new Map(saved), [saved])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const previous = useRef(surface)
  useEffect(() => {
    if (previous.current.revision === surface.revision) return
    const before = previous.current.dataModel
    setSaved((current) => [...keepEdits(new Map(current), before, surface.dataModel)])
    previous.current = surface
  }, [surface, setSaved])
  const byId = useMemo(() => new Map(surface.components.map((c) => [c.id, c])), [surface.components])
  const model = useMemo(
    () => withEdits(extra ? { ...surface.dataModel, ...extra } : surface.dataModel, edits),
    [surface.dataModel, extra, edits],
  )
  if (surface.deleted || !byId.has('root')) return null
  const locale = language === 'id' ? 'id-ID' : 'en-US'
  const context: Context = {
    surface,
    byId,
    model,
    locale,
    canAct,
    busy,
    write: (tokens, value) => setSaved((current) => [...new Map(current).set(editKey(tokens), { tokens, value })]),
    press: (component, scope) => {
      const outcome = pressButton(surface, component, scope)
      if (outcome.kind === 'open')
        void onThisComputer('app.openExternal', outcome.url).catch((e) => setError(errorText(e)))
      if (outcome.kind === 'open' || outcome.kind === 'none') return
      setBusy(component.id)
      setError(null)
      onRequest(outcome)
        .then((reset) => reset && setSaved([]))
        .catch((reason: unknown) => setError(errorText(reason)))
        .finally(() => setBusy(null))
    },
  }
  return (
    <section aria-label={label} className="flex max-w-[560px] flex-col gap-2 rounded-(--radius-m) bg-fill p-3">
      <Node id="root" scope={{ model, base: [], locale }} context={context} depth={0} />
      {error ? (
        <p role="alert" className="m-0 text-caption text-destructive">
          {error}
        </p>
      ) : null}
      {footer}
    </section>
  )
}

/** An agent's inline card in a thread; a button goes to the agent as the person's message. */
export function InlineUiCard({
  surface,
  sessionId,
  live,
}: {
  surface: InlineSurface
  sessionId: string
  live: boolean
}) {
  const { invoke, id } = useHost()
  const { name } = useHostConnection()
  return (
    <InlineUiSurface
      surface={surface}
      draftKey={`card:${sessionId}:${surface.surfaceId}`}
      canAct={live}
      label={t('Card from the agent')}
      onRequest={async (request) => {
        if (request.kind === 'event') await invoke('agent.inlineUiAction', sessionId, request.action)
        return false
      }}
      footer={
        live ? (
          <Button
            variant="ghost"
            className="self-start text-caption text-muted-foreground"
            onClick={() => {
              try {
                sendToThread(id, name, sessionId, keepCardPrompt(surface.surfaceId))
              } catch (reason) {
                notifyError(errorText(reason))
              }
            }}
          >
            {t('Keep as artifact')}
          </Button>
        ) : null
      }
    />
  )
}
