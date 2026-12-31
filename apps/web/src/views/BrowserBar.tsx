import { type ChangeEvent, useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeft, Ellipsis, Monitor } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { cn } from 'cn'
import { Menu, type MenuEntry } from '../Menu'
import { t } from '../i18n'
import { barLayout, restingAddress, type Bar, type BarLayout, type BarTool } from '../lib/browserBar'

/** One button of the bar, or its line in the ⋯ menu. */
export interface ToolItem {
  id: BarTool
  label: string
  icon: ReactNode
  disabled?: boolean
  pressed?: boolean
  onSelect?: () => void
  /** Opens a menu of its own. */
  submenu?: MenuEntry[]
  className?: string
  /** What stands in the bar instead of a plain button. */
  button?: ReactNode
}

const sameLayout = (a: BarLayout, b: BarLayout) =>
  a.control === b.control &&
  a.hostName === b.hostName &&
  a.menu.size === b.menu.size &&
  [...a.menu].every((tool) => b.menu.has(tool))

/** The layout for the bar `ref` is put on. It draws again only when the layout changes, in the frame the width did. */
export function useBarLayout(bar: Bar) {
  const [, redraw] = useState(0)
  const width = useRef(0)
  const observer = useRef<ResizeObserver | null>(null)
  const layout = barLayout(width.current, bar)
  const shown = useRef({ bar, layout })
  shown.current = { bar, layout }
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect()
    if (!element || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      // A hidden bar measures nothing; it keeps the layout it had.
      if (!element.clientWidth) return
      width.current = element.clientWidth
      const { bar, layout } = shown.current
      if (!sameLayout(layout, barLayout(width.current, bar))) redraw((count) => count + 1)
    }
    measure()
    observer.current = new ResizeObserver(() => flushSync(measure))
    observer.current.observe(element)
  }, [])
  return [layout, ref] as const
}

export function toolButton(tool: ToolItem) {
  if (tool.button) return tool.button
  if (tool.submenu)
    return (
      <Menu
        key={tool.id}
        label={tool.label}
        icon={tool.icon}
        align="end"
        disabled={tool.disabled}
        items={tool.submenu}
      />
    )
  return (
    <Button
      key={tool.id}
      type="button"
      variant={tool.pressed ? 'secondary' : 'ghost'}
      size="icon-sm"
      className={tool.className}
      aria-label={tool.label}
      title={tool.label}
      aria-pressed={tool.pressed}
      disabled={tool.disabled}
      onClick={tool.onSelect}
    >
      {tool.icon}
    </Button>
  )
}

export function backButton(disabled: boolean, onClick: () => void) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t('Back')}
      title={t('Back')}
      disabled={disabled}
      onClick={onClick}
    >
      <ArrowLeft size={14} />
    </Button>
  )
}

/** What the bar has no room for. `anchor` is where a panel opened from here stands. */
export function BarMenu({ tools, anchor }: { tools: ToolItem[]; anchor: RefObject<HTMLSpanElement | null> }) {
  if (!tools.length) return null
  return (
    <span ref={anchor} className="flex flex-none">
      <Menu
        label={t('More')}
        icon={<Ellipsis size={14} />}
        align="end"
        items={tools.map(({ id, label, disabled, onSelect, submenu }) => ({
          key: id,
          label,
          disabled,
          onSelect,
          submenu,
        }))}
      />
    </span>
  )
}

/**
 * The address, with who has the page (`children`) at its end: inside the field they take from the address alone, so
 * the buttons around it stay where they are when control changes. At rest it starts with the site's name; focused it is
 * the whole address, selected. A page of another host carries that host's mark, since its localhost and sign-ins are
 * that host's.
 */
export function AddressField({
  value,
  'aria-label': label,
  host,
  showHost,
  field,
  disabled,
  onFocus,
  onBlur,
  onChange,
  children,
}: {
  value: string
  'aria-label': string
  host?: string
  /** The host's name beside its mark. */
  showHost?: boolean
  field: RefObject<HTMLInputElement | null>
  disabled: boolean
  onFocus(): void
  onBlur(): void
  onChange(event: ChangeEvent<HTMLInputElement>): void
  children?: ReactNode
}) {
  const [focused, setFocused] = useState(false)
  // After the whole address is in the field: selecting before it would select what stood there at rest.
  useLayoutEffect(() => {
    if (!focused || !field.current) return
    field.current.select()
    field.current.scrollLeft = 0
  }, [focused, field])
  const on = host && t('On {0}', { 0: host })
  return (
    <div
      data-address-field=""
      className={cn(
        'flex h-7 min-w-0 flex-1 items-center rounded-(--radius-control) border border-transparent bg-(--field)',
        'has-[input:focus-visible]:border-line-2',
      )}
    >
      {on && (
        <span
          role="img"
          aria-label={on}
          title={on}
          className="flex max-w-44 flex-none items-center gap-1.5 pl-2 text-caption text-muted-foreground"
        >
          <Monitor size={14} aria-hidden className="flex-none" />
          {showHost && <span className="truncate">{on}</span>}
        </span>
      )}
      <Input
        ref={field}
        size="inline"
        className="h-full min-w-0 flex-1 border-0! bg-transparent! px-2! py-0! outline-none!"
        aria-label={label}
        title={focused ? undefined : value || undefined}
        placeholder={t('Search or enter a web address')}
        disabled={disabled}
        value={focused ? value : restingAddress(value)}
        // The press that brings the focus would otherwise put the caret where it landed and undo the selection.
        onMouseDown={(event) => {
          if (event.button !== 0 || focused) return
          event.preventDefault()
          event.currentTarget.focus()
        }}
        onFocus={() => {
          setFocused(true)
          onFocus()
        }}
        onBlur={() => {
          setFocused(false)
          onBlur()
        }}
        onChange={onChange}
      />
      {children}
    </div>
  )
}
