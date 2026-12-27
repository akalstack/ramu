import { useSettingsField } from './settings/settingsField'
import { t, useLanguage, formatLocale } from './i18n'
import { Separator } from '@/components/ui/separator'
import { Dialog as ShadcnDialog, DialogContent, DialogTitle } from '@/components/dialog'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu'
import { Pill } from '@/components/tone'
import { Button } from '@/components/desktop-button'
import { Check, ChevronRight, Search } from '@/icons'
import { Combobox } from '@/components/combobox'
import { Input } from '@/components/desktop-input'
import { listHasSearch } from '@ramu/shared/search/listSearch'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { useHoldScroll } from './lib/holdScroll'
import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type MenuEntry =
  | { key: string; heading: string; separator?: undefined }
  | { key: string; separator: true }
  | {
      key: string
      label: ReactNode
      title?: string
      /** The item's shortcut as shown, quiet at the item's end (`formatKeys('mod+c')`). */
      keys?: string
      searchChoice?: boolean
      /**
       * One of a list to pick from, without a tick to show (a place to open, a host to move to). A long list of these,
       * or of items with `selected`, gets the menu's search field.
       */
      pick?: boolean
      onSelect?: () => void
      submenu?: MenuEntry[]
      danger?: boolean
      disabled?: boolean
      selected?: boolean
      /** A switch of its own, ticked while on; `selected` is one choice out of its set. */
      checked?: boolean
      heading?: undefined
      separator?: undefined
    }

/** The menu's own row look, for a switch: the menu component has only choices out of a set. */
const MENU_CHECK_ITEM =
  "relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg:not([class*='size-'])]:size-4"

/** A menu's entries, or how to work them out: a function runs only while the menu is open. */
export type MenuItemsInput = MenuEntry[] | (() => MenuEntry[])

/**
 * Runs `open` once the menu that chose it has closed and handed focus back to its trigger. A popover opened from a menu
 * item any sooner closes again at once, because the focus the closing menu returns lands outside it.
 */
export function afterMenuCloses(open: () => void) {
  const started = performance.now()
  const wait = () => {
    const closing = document.querySelector('[data-slot="dropdown-menu-content"]')
    if (closing && performance.now() - started < 1000) requestAnimationFrame(wait)
    else requestAnimationFrame(() => open())
  }
  requestAnimationFrame(wait)
}

/**
 * Popover menu rendered at the document root, so scrolling strips and sidebars never clip it.
 * Closes on outside click, Escape, resize or selection.
 */
export function Menu({
  standard = false,
  variant = standard ? 'ghost' : 'secondary',
  label,
  icon,
  items,
  className = 'ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center',
  align = 'start',
  header,
  disabled = false,
  menuClassName = '',
  onOpen,
}: {
  standard?: boolean
  /** The trigger's look, for one that is part of another button. */
  variant?: 'default' | 'secondary' | 'ghost'
  label: string
  icon: ReactNode
  items: MenuItemsInput
  className?: string
  align?: 'start' | 'end'
  header?: ReactNode | ((close: () => void) => ReactNode)
  disabled?: boolean
  menuClassName?: string
  onOpen?: () => void
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  useHoldScroll(open)
  const change = (next: boolean) => {
    setOpen(next)
    if (next) onOpen?.()
  }
  useEffect(() => {
    const close = () => setOpen(false)
    window.addEventListener('ramu:settings', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('ramu:settings', close)
      window.removeEventListener('resize', close)
    }
  }, [])
  const popup = useRef<HTMLDivElement>(null)
  const trigger = (
    <Button
      variant={variant}
      disabled={disabled}
      // Its title only names the menu, and the menu trigger's own handlers expect a natively disabled button.
      focusableWhenDisabled={false}
      className={`${className}${open ? ' on' : ''}${standard ? ' hover:bg-fill-hover dark:hover:bg-fill-hover' : ''}`}
      aria-label={label}
      title={label}
      onClick={(e) => e.stopPropagation()}
    >
      {icon}
    </Button>
  )
  if (header)
    return (
      <Popover open={open} onOpenChange={change}>
        <PopoverTrigger render={trigger} />
        <PopoverContent
          align={align}
          sideOffset={4}
          className={`menu [&[data-slot='popover-content']]:relative [&[data-slot='popover-content']]:top-auto [&[data-slot='popover-content']]:left-auto [&[data-slot='popover-content']]:w-[max-content] [&[data-slot='popover-content']]:max-w-[min(420px,_calc(100vw_-_16px))] [&[data-slot='popover-content']]:z-1100 [&[data-slot='popover-content']]:[animation:none] [&[data-slot='popover-content']]:gap-0.5 [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [border:0] [box-shadow:var(--shadow-float),_var(--float-highlight)] [&[data-slot='popover-content'].model-controls-menu]:w-[340px] [&[data-slot='popover-content'].model-controls-menu]:max-w-[calc(100vw_-_16px)] [&[data-slot='popover-content'].model-controls-menu]:[scale:1] [&[data-slot='popover-content'].model-controls-menu]:[transform:none] [&[data-slot='popover-content'].model-controls-menu]:[transition:opacity_150ms_var(--ease)] [&[data-slot='popover-content']_>_.menu-sep]:m-[2px_4px] fixed w-[max-content] min-w-[160px] max-w-[min(280px,_calc(100vw_-_16px))] bg-raised rounded-(--radius-m) p-1 z-60 [animation:pop_0.12s_var(--ease)] search-menu ${menuClassName}`}
          role="menu"
          aria-label={label}
          onKeyDown={navigateMenu}
          initialFocus={() =>
            popup.current?.querySelector<HTMLElement>('input, button[aria-checked="true"], button:not(:disabled)') ??
            true
          }
          ref={popup}
        >
          {typeof header === 'function' ? header(() => setOpen(false)) : header}
          <MenuItems items={typeof items === 'function' ? items() : items} close={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    )
  return (
    <DropdownMenu open={open} onOpenChange={change}>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align={align} className={menuClassName} aria-label={label}>
        <StandardMenuItems items={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
type MenuItem = Extract<MenuEntry, { label: ReactNode }>
/** An item picked out of a list, rather than an action or a switch. */
const isPick = (it: MenuEntry): it is MenuItem =>
  'label' in it && !it.submenu?.length && (it.selected !== undefined || !!it.pick)
/** The words in a drawn label, so a row built from marks and names is found by them. */
function wordsIn(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(wordsIn).join(' ')
  if (!isValidElement<{ children?: ReactNode; text?: string }>(node)) return ''
  return node.props.text ?? wordsIn(node.props.children)
}

/** The longest run of picks between separators: a menu of several short sets needs no search. */
function longestList(items: readonly MenuEntry[]): number {
  let longest = 0
  let run = 0
  for (const it of items) {
    run = it.separator ? 0 : run + (isPick(it) ? 1 : 0)
    longest = Math.max(longest, run)
  }
  return longest
}

function StandardMenuItems({ items: input }: { items: MenuItemsInput }) {
  const items = typeof input === 'function' ? input() : input
  return listHasSearch(longestList(items)) ? <SearchedMenuItems items={items} /> : <MenuSets items={items} />
}

/**
 * A menu with a long list to pick from: a search field that stays put over the list, which scrolls under it. Typing
 * leaves only the picks that match, so actions and shorter sets come back once the field is empty.
 */
function SearchedMenuItems({ items }: { items: MenuEntry[] }) {
  useLanguage()
  const [query, setQuery] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const shown = query.trim()
    ? items.filter((it) => isPick(it) && matchesWords(`${wordsIn(it.label)} ${it.title ?? ''}`, query))
    : items
  // The menu takes the focus as it opens, so the field asks for it a frame later.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true })
      // Narrowing keeps the menu as wide as its whole list.
      if (list.current) list.current.style.minWidth = `${list.current.offsetWidth}px`
      list.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const rows = () =>
    Array.from(
      list.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"], [data-disabled])') ??
        [],
    )
  return (
    <div
      onKeyDownCapture={(event) => {
        // A letter typed on a row goes on in the field, instead of the menu's own jump to a first letter.
        if (event.target === field.current || event.nativeEvent.isComposing) return
        if (event.metaKey || event.ctrlKey || event.altKey) return
        if ((event.key.length === 1 && event.key !== ' ') || event.key === 'Backspace') {
          event.stopPropagation()
          field.current?.focus()
        }
      }}
    >
      <div className="relative mb-1">
        <Search
          size={13}
          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref={field}
          size="sm"
          className="w-full pl-7"
          aria-label={t('Search')}
          placeholder={t('Search…')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Escape and Tab stay the menu's; every other key is the field's.
            if (event.key === 'Escape' || event.key === 'Tab') return
            event.stopPropagation()
            if (event.nativeEvent.isComposing) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const found = rows()
              const chosen = found.find((row) => row.getAttribute('aria-checked') === 'true')
              ;(event.key === 'ArrowUp' ? found.at(-1) : (chosen ?? found[0]))?.focus()
            } else if (event.key === 'Enter') {
              event.preventDefault()
              if (query.trim()) rows()[0]?.click()
            }
          }}
        />
      </div>
      <div ref={list} className="max-h-[min(20rem,calc(var(--available-height)-3rem))] overflow-y-auto">
        {shown.length ? (
          <MenuSets items={shown} />
        ) : (
          <p className="m-0 px-2 py-1.5 text-control text-muted-foreground" role="status">
            {t('No matches')}
          </p>
        )}
      </div>
    </div>
  )
}

function MenuSets({ items }: { items: MenuEntry[] }) {
  useLanguage()
  // A radio group ticks one item, so each set between separators is its own: a filter and a sort order both show.
  const sets: { key: string; items: MenuEntry[] }[] = []
  for (const it of items)
    if (it.separator || !sets.length) sets.push({ key: it.key, items: [it] })
    else sets.at(-1)!.items.push(it)
  return sets.map((set) => (
    <DropdownMenuRadioGroup key={set.key} value={set.items.find((i) => 'selected' in i && i.selected)?.key}>
      {set.items.map((it) => {
        if (it.separator) return <DropdownMenuSeparator key={it.key} />
        if (it.heading !== undefined) return <DropdownMenuLabel key={it.key}>{it.heading}</DropdownMenuLabel>
        if (it.submenu?.length)
          return (
            <DropdownMenuSub key={it.key}>
              <DropdownMenuSubTrigger disabled={it.disabled}>{it.label}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <StandardMenuItems items={it.submenu} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )
        if (it.checked !== undefined)
          return (
            <MenuPrimitive.CheckboxItem
              key={it.key}
              // Takes the look of a ticked choice from the menu's own styles.
              data-slot="dropdown-menu-radio-item"
              checked={it.checked}
              closeOnClick
              disabled={it.disabled}
              title={it.title}
              className={MENU_CHECK_ITEM}
              onClick={() => it.onSelect?.()}
            >
              <MenuLabel label={it.label} />
              <MenuPrimitive.CheckboxItemIndicator
                data-slot="dropdown-menu-radio-item-indicator"
                className="absolute right-2 flex size-4 items-center justify-center"
              >
                <Check />
              </MenuPrimitive.CheckboxItemIndicator>
            </MenuPrimitive.CheckboxItem>
          )
        if (it.selected !== undefined)
          return (
            <DropdownMenuRadioItem
              key={it.key}
              value={it.key}
              closeOnClick
              disabled={it.disabled}
              title={it.title}
              onClick={() => it.onSelect?.()}
            >
              <MenuLabel label={it.label} />
            </DropdownMenuRadioItem>
          )
        return (
          <DropdownMenuItem
            key={it.key}
            disabled={it.disabled}
            title={it.title}
            variant={it.danger ? 'destructive' : 'default'}
            onClick={() => it.onSelect?.()}
          >
            <MenuLabel label={it.label} />
            {it.keys && <MenuKeys keys={it.keys} />}
          </DropdownMenuItem>
        )
      })}
    </DropdownMenuRadioGroup>
  ))
}

/** A plain name too long for the menu ends in an ellipsis; a row built by its caller cuts its own parts. */
function MenuLabel({ label }: { label: ReactNode }) {
  return typeof label === 'string' ? <span className="min-w-0 truncate">{label}</span> : label
}

function MenuKeys({ keys }: { keys: string }) {
  return (
    <span aria-hidden className="ml-auto pl-4 text-caption text-(--text-3) tabular-nums">
      {keys}
    </span>
  )
}

/** Context actions for a row, without a separate three-dot button. */
export function useContextMenu(label: string, items: MenuItemsInput) {
  useLanguage()
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const target = useRef<HTMLElement | null>(null)
  const onContextMenu = (event: React.MouseEvent<HTMLElement>) => {
    // Rename inputs nested in rows still need the native text editing menu.
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) {
      event.stopPropagation()
      return
    }
    event.preventDefault()
    event.stopPropagation()
    target.current = event.currentTarget
    setPosition({ x: event.clientX, y: event.clientY })
  }
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) {
      event.stopPropagation()
      return
    }
    event.preventDefault()
    target.current = event.currentTarget
    const rect = event.currentTarget.getBoundingClientRect()
    setPosition({ x: rect.left + 12, y: rect.bottom + 4 })
  }
  /** Opens the menu under an element, as a choice its click asks for. */
  const openBelow = (element: HTMLElement) => {
    target.current = element
    const rect = element.getBoundingClientRect()
    setPosition({ x: rect.left, y: rect.bottom + 4 })
  }
  /** Where it is open now, for a surface that draws the menu itself. */
  const at: ContextMenuPlace | null = position && {
    point: position,
    onClose: () => setPosition(null),
    returnFocus: () => target.current?.focus(),
  }
  const menu = at && <ContextMenu label={label} items={items} {...at} />
  return { onContextMenu, onKeyDown, openBelow, at, menu }
}

export interface ContextMenuPlace {
  point: { x: number; y: number }
  onClose: () => void
  returnFocus: () => void
}

/**
 * A right-click menu at a point in the window, for surfaces that open it themselves. It closes on outside click,
 * Escape, resize or selection, then hands focus to `returnFocus`.
 */
export function ContextMenu({
  label,
  items,
  point,
  onClose,
  returnFocus,
}: {
  label: string
  items: MenuItemsInput
  point: { x: number; y: number }
  onClose: () => void
  returnFocus: () => void
}) {
  useEffect(() => {
    window.addEventListener('resize', onClose)
    return () => window.removeEventListener('resize', onClose)
  }, [onClose])
  return createPortal(
    <DropdownMenu
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DropdownMenuTrigger
        nativeButton={false}
        render={<span style={{ position: 'fixed', left: point.x, top: point.y, width: 1, height: 1 }} />}
      />
      <DropdownMenuContent
        aria-label={label}
        align="start"
        sideOffset={0}
        finalFocus={() => {
          returnFocus()
          return false
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <StandardMenuItems items={items} />
      </DropdownMenuContent>
    </DropdownMenu>,
    document.body,
  )
}

function navigateMenu(event: React.KeyboardEvent) {
  const current = document.activeElement as HTMLElement
  const container = current.closest('[role="menu"]')
  const buttons = Array.from(
    container?.querySelectorAll<HTMLButtonElement>(':scope > .menu-item-wrap > button:not(:disabled)') ?? [],
  )
  const index = buttons.indexOf(current as HTMLButtonElement)
  const selected = buttons.findIndex((button) => button.getAttribute('aria-checked') === 'true')
  if (event.key === 'Enter' && current.matches('input')) {
    event.preventDefault()
    const choices = buttons.filter((button) => button.dataset.searchChoice !== 'false')
    const target = choices.find((button) => button.getAttribute('aria-checked') === 'true') ?? choices[0]
    target?.click()
    return
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    buttons[
      index < 0
        ? selected >= 0
          ? selected
          : event.key === 'ArrowDown'
            ? 0
            : buttons.length - 1
        : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    ]?.focus()
  } else if (event.key === 'Home' || event.key === 'End') {
    if (current.matches('input, textarea')) return
    event.preventDefault()
    const destination = event.key === 'Home' ? buttons[0] : buttons.at(-1)
    destination?.focus()
  } else if (event.key === 'ArrowRight' && current.getAttribute('aria-haspopup') === 'menu') {
    event.preventDefault()
    current.click()
    requestAnimationFrame(() =>
      current.parentElement?.querySelector<HTMLButtonElement>('.submenu button:not(:disabled)')?.focus(),
    )
  } else if (event.key === 'ArrowLeft' && container?.classList.contains('submenu')) {
    event.preventDefault()
    container.parentElement?.querySelector<HTMLButtonElement>(':scope > button')?.focus()
  }
}

export function MenuItems({ items, close }: { items: MenuEntry[]; close: () => void }) {
  useLanguage()
  const [openSub, setOpenSub] = useState<string | null>(null)
  return (
    <>
      {items.map((it) => {
        if (it.separator)
          return (
            <Separator
              key={it.key}
              className="menu-sep [.project-switch-menu_&]:m-[4px_0] h-px [background:var(--line-2)] m-[4px_6px]"
            />
          )
        if (it.heading !== undefined)
          return (
            <div
              key={it.key}
              className="menu-title [.chat-switch-menu_&]:pt-[7px] text-caption text-muted-foreground p-[4px_7px_2px]"
            >
              {it.heading}
            </div>
          )
        const hasSub = !!it.submenu?.length
        return (
          <div
            key={it.key}
            className="menu-item-wrap [.project-switch-menu_&]:block [.chat-switch-menu_&]:block relative"
            onMouseEnter={() => setOpenSub(hasSub ? it.key : null)}
          >
            <Button
              variant="secondary"
              role={it.selected !== undefined ? 'menuitemradio' : 'menuitem'}
              aria-checked={it.selected}
              title={it.title}
              data-search-choice={it.searchChoice === false ? 'false' : undefined}
              aria-haspopup={hasSub ? 'menu' : undefined}
              disabled={it.disabled}
              // Arrow keys and the opening focus skip items by `:disabled`, so a disabled item stays natively disabled.
              focusableWhenDisabled={false}
              className={`menu-item [&_svg]:w-3.5 [&_svg]:h-3.5 [&_svg]:[stroke-width:1.6] [&_svg]:flex-none [&_svg]:text-muted-foreground [&:hover:not(:disabled)]:bg-hover [&:hover:not(:disabled)]:[border:none] [&:focus-visible]:bg-hover [&:focus-visible]:[border:none] [&:disabled]:[opacity:0.4] [&_.muted]:ml-auto [&_.muted]:text-caption [&_.muted]:pl-2.5 [&_.block]:text-caption [&_.block]:leading-[16px] [&_.block]:font-normal [&_.block]:m-[1px_0_0] [&_.block]:pl-0 [&_.block]:whitespace-normal [&_.block]:max-w-[225px] [&.danger]:text-bad [&.danger_svg]:text-bad [.model-menu_&]:whitespace-normal [.dropdown-menu_&]:gap-2 [&.selected]:bg-accent [&.selected:hover:not(:disabled)]:bg-accent [&.selected:focus-visible]:bg-accent [.access-menu_&]:p-2 [.access-menu_&]:whitespace-normal [.access-menu_&_.block]:max-w-[none] [.access-menu_&_.block]:m-0 [.access-menu_&_.block]:leading-[18px] [.project-switch-menu_&]:min-h-[30px] [.project-switch-menu_&]:p-[6px_8px] [.project-switch-menu_&]:gap-2.5 [.project-switch-menu_&]:items-center [.chat-switch-menu_&]:min-h-[30px] [.chat-switch-menu_&]:p-[6px_8px] [.chat-switch-menu_&]:gap-2.5 [.chat-switch-menu_&]:items-center [.project-switch-menu_&:has(.block)]:items-start [.project-switch-menu_&:has(.block)]:min-h-[44px] [.chat-switch-menu_&:has(.block)]:items-start [.chat-switch-menu_&:has(.block)]:min-h-[44px] [.project-switch-menu_&:has(.block)_>_svg]:mt-0.5 [.chat-switch-menu_&:has(.block)_>_svg]:mt-0.5 [.project-switch-menu_&_>_svg:last-child:not(:first-child)]:ml-auto [.project-switch-menu_&_>_svg:last-child:not(:first-child)]:text-muted-foreground [.chat-switch-menu_&_>_svg:last-child:not(:first-child)]:ml-auto [.chat-switch-menu_&_>_svg:last-child:not(:first-child)]:text-muted-foreground [.project-switch-menu_&.selected]:bg-accent [.chat-switch-menu_&.selected]:bg-accent [.project-switch-menu_&:hover:not(:disabled,_.selected)]:bg-hover [.chat-switch-menu_&:hover:not(:disabled,_.selected)]:bg-hover rounded-(--radius-s) w-full flex items-center gap-2 bg-transparent [border:none] p-[4px_8px] min-h-7 rounded-(--radius-s) text-foreground text-control leading-[20px] font-normal tracking-[-0.006em] whitespace-nowrap text-left justify-start${it.danger ? ' danger' : ''}${it.selected ? ' selected' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                if (hasSub) return setOpenSub(it.key)
                close()
                it.onSelect?.()
              }}
            >
              {it.label}
              {it.keys && <MenuKeys keys={it.keys} />}
              {hasSub && (
                <ChevronRight size={15} className="menu-chevron ml-auto text-muted-foreground! w-3.5! h-3.5!" />
              )}
            </Button>
            {hasSub && openSub === it.key && <Submenu items={it.submenu!} close={close} />}
          </div>
        )
      })}
    </>
  )
}

function Submenu({ items, close }: { items: MenuEntry[]; close: () => void }) {
  useLanguage()
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = host.current
    const row = element?.parentElement?.getBoundingClientRect()
    if (!element || !row) return
    const width = element.offsetWidth,
      height = element.offsetHeight
    const left = row.right + width + 4 <= window.innerWidth - 8 ? row.right + 4 : row.left - width - 4
    element.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`
    element.style.top = `${Math.max(8, Math.min(row.top - 4, window.innerHeight - height - 8))}px`
    element.style.visibility = 'visible'
  }, [items])
  return (
    <div
      ref={host}
      className="menu [&[data-slot='popover-content']]:relative [&[data-slot='popover-content']]:top-auto [&[data-slot='popover-content']]:left-auto [&[data-slot='popover-content']]:w-[max-content] [&[data-slot='popover-content']]:max-w-[min(420px,_calc(100vw_-_16px))] [&[data-slot='popover-content']]:z-1100 [&[data-slot='popover-content']]:[animation:none] [&[data-slot='popover-content']]:gap-0.5 [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [border:0] [box-shadow:var(--shadow-float),_var(--float-highlight)] [&[data-slot='popover-content'].model-controls-menu]:w-[340px] [&[data-slot='popover-content'].model-controls-menu]:max-w-[calc(100vw_-_16px)] [&[data-slot='popover-content'].model-controls-menu]:[scale:1] [&[data-slot='popover-content'].model-controls-menu]:[transform:none] [&[data-slot='popover-content'].model-controls-menu]:[transition:opacity_150ms_var(--ease)] [&[data-slot='popover-content']_>_.menu-sep]:m-[2px_4px] fixed w-[max-content] min-w-[160px] max-w-[min(280px,_calc(100vw_-_16px))] bg-raised rounded-(--radius-m) p-1 z-60 [animation:pop_0.12s_var(--ease)] submenu absolute left-[calc(100%_+_6px)] top-[-4px] z-61"
      role="menu"
      style={{ position: 'fixed', visibility: 'hidden', maxHeight: 'calc(100vh - 16px)', overflowY: 'auto' }}
    >
      <MenuItems items={items} close={close} />
    </div>
  )
}

/** Modal confirmation; resolves through onConfirm/onCancel. */
export function Dialog({
  title,
  children,
  confirmLabel,
  extraActions,
  footerLeading,
  confirmDisabled = false,
  danger,
  busy,
  error,
  onConfirm,
  onCancel,
  cancellable = true,
  closable = !cancellable,
  initialFocus,
}: {
  title: string
  children?: ReactNode
  confirmLabel: string
  /** False for a dialog that only informs: its one button closes it, so a Cancel beside it would mean the same. */
  cancellable?: boolean
  /** A close button at the corner, as a details dialog has; on by default where there is no Cancel. */
  closable?: boolean
  /** Which footer button starts with focus when the dialog opens. */
  initialFocus?: 'confirm' | 'cancel'
  extraActions?: ReactNode
  footerLeading?: ReactNode
  confirmDisabled?: boolean
  danger?: boolean
  busy?: boolean
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}) {
  useLanguage()
  const confirmRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const pendingConfirmFocus = useRef(initialFocus === 'confirm')
  useEffect(() => {
    if (initialFocus !== 'confirm') {
      pendingConfirmFocus.current = false
      return
    }
    if (!pendingConfirmFocus.current || confirmDisabled || busy) return
    pendingConfirmFocus.current = false
    confirmRef.current?.focus()
  }, [initialFocus, confirmDisabled, busy])
  return (
    <ShadcnDialog
      open
      disablePointerDismissal={busy}
      onOpenChange={(open, details) => {
        if (open) return
        if (busy) details.cancel()
        else onCancel()
      }}
    >
      <DialogContent
        className="dialog [&_h3]:m-[0_0_8px] [&_h3]:text-heading [&_h3]:font-semibold [&_h3]:tracking-[-0.01em] [&:has(.model-settings)]:w-[min(640px,_calc(100vw_-_40px))] [&:has(.model-settings)]:max-h-[calc(100vh_-_40px)] [&:has(.model-settings)]:flex [&:has(.model-settings)]:flex-col [&:has(.model-settings)_>_.dialog-body]:overflow-auto [&:has(.model-settings)_>_.dialog-body]:min-h-0 [&:has(.model-settings)_>_h3]:flex-none [&:has(.model-settings)_>_.dialog-actions]:flex-none [&:has(.undo-preview)]:w-[min(1000px,_calc(100vw_-_48px))] [&:has(.undo-preview)]:max-w-[none] [&:has(.undo-preview)]:max-h-[calc(100vh_-_48px)] [&:has(.undo-preview)]:flex [&:has(.undo-preview)]:flex-col [&:has(.undo-preview)_.dialog-body]:min-h-0 [&:has(.undo-preview)_.dialog-body]:overflow-auto [[data-slot='dialog-content']&]:flex [[data-slot='dialog-content']&]:flex-col [[data-slot='dialog-content']&]:max-w-[none] [[data-slot='dialog-content']&]:max-h-[calc(100vh_-_48px)] [[data-slot='dialog-content']&]:overflow-hidden [&_>_*]:shrink-0 [&_>_.dialog-body]:shrink [&_>_.dialog-body]:min-h-0 [&_>_.dialog-body]:overflow-y-auto [&_>_.dialog-body]:pr-2 [&_>_.dialog-body]:-mr-2 [&_>_.dialog-actions]:mt-3 [&_>_.dialog-actions]:pt-3.5 [&_>_.dialog-actions]:border-t [&_>_.dialog-actions]:border-(--line) [background:var(--float-bg)] [-webkit-backdrop-filter:var(--float-blur)] [backdrop-filter:var(--float-blur)] [border:0] [box-shadow:var(--shadow-float),_var(--float-highlight)] [&:has(.workspace-sync)]:w-[min(680px,_calc(100vw_-_48px))] [&:has(.dialog-wide)]:w-[min(760px,_calc(100vw_-_48px))] w-[min(440px,_calc(100vw_-_48px))] bg-card rounded-(--radius-m) p-[18px_20px_16px] [animation:pop_0.14s_var(--ease)]"
        role="alertdialog"
        showCloseButton={closable}
        aria-describedby={undefined}
        initialFocus={
          initialFocus === 'confirm' && !confirmDisabled
            ? () => confirmRef.current
            : initialFocus === 'cancel' && cancellable
              ? () => cancelRef.current
              : undefined
        }
      >
        <DialogTitle className={closable ? 'pr-8' : undefined}>{title}</DialogTitle>
        <div className="dialog-body [&_p]:m-[0_0_8px] text-muted-foreground text-[length:var(--ui-font-size)]">
          {children}
        </div>
        {error && (
          <div className="error text-bad small text-caption" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions flex flex-wrap items-center justify-end gap-2 mt-3.5">
          {footerLeading}
          {cancellable && (
            <Button ref={cancelRef} variant="outline" className="whitespace-nowrap" onClick={onCancel} disabled={busy}>
              {t('Cancel')}
            </Button>
          )}
          {extraActions}
          <Button
            ref={confirmRef}
            variant={danger ? 'destructive' : 'default'}
            className="whitespace-nowrap"
            onClick={onConfirm}
            disabled={busy || confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </ShadcnDialog>
  )
}

export function timeAgo(ts: number): string {
  const s = Math.max(0, (Date.now() - ts) / 1000)
  if (s < 60) return t('now')
  if (s < 3600) return t('{count}m', { count: Math.floor(s / 60) })
  if (s < 86400) return t('{count}h', { count: Math.floor(s / 3600) })
  if (s < 86400 * 7) return t('{count}d', { count: Math.floor(s / 86400) })
  return new Date(ts).toLocaleDateString(formatLocale(), { month: 'short', day: 'numeric' })
}

const DROPDOWN_TRIGGER =
  'dropdown-trigger [&_>_svg]:flex-none [&_>_svg]:w-3.5 [&_>_svg]:h-3.5 [&_>_svg]:text-muted-foreground [&_>_svg:last-child]:w-3 [&_>_svg:last-child]:h-3 [&_>_svg:last-child]:ml-auto [&_>_svg:last-child]:text-muted-foreground [&:hover]:bg-hover [&.on]:bg-hover [&.control-btn]:min-h-6 [&.control-btn]:p-[3px_4px] [&.control-btn]:[border:0] [&.control-btn]:bg-transparent [&.control-btn]:text-caption [&.control-btn]:leading-[18px] [&.control-btn]:gap-[5px] [&.control-btn:hover]:bg-hover [&.control-btn.on]:bg-hover [.sidebar-scope_&_>_svg:last-child]:ml-auto [.sidebar-scope_&_>_svg:last-child]:text-muted-foreground [:is(.settings-page-content,_.routine-editor,_.routine-card,_.changes-page,_.start-page,_.dialog,_.model-settings)_&_>_svg:last-child]:text-muted-foreground flex min-w-0 items-center gap-2 min-h-7 h-auto data-[size=default]:h-auto p-[5px_10px] border-transparent rounded-(--radius-s) text-[length:var(--ui-font-size)] leading-[18px] text-left bg-fill dark:bg-fill hover:bg-fill-hover dark:hover:bg-fill-hover aria-expanded:bg-fill-hover'

/**
 * Every value picker uses the same compact menu, selection mark and trigger. A list too long to take in at a glance
 * opens as a `Combobox`, with its search field, so a list that grows with the person's data needs no choice here.
 */
export function Dropdown({
  label,
  value,
  options,
  onChange,
  icon,
  placeholder = t('Select…'),
  className = '',
  disabled = false,
  title,
  settingNavigation = false,
  keepOptions = false,
  plain = false,
}: {
  settingNavigation?: boolean
  /** Never a search field: a fixed scale longer than a short list, such as font sizes. */
  plain?: boolean
  /** Offer every option even when the setting's schema lists fewer, for a choice such as "Use default" that unsets it. */
  keepOptions?: boolean
  label: string
  value: string
  /** `tag` marks one option inline, such as the one Ramu suggests, instead of listing it twice. */
  /** `group` heads the options that share it, which must be next to each other. */
  /** `note` is a quieter line under an option in the list; the closed control shows only its label. */
  options: {
    value: string
    label: string
    disabled?: boolean
    tag?: string
    group?: string
    title?: string
    note?: string
  }[]
  onChange: (value: string) => void
  icon?: ReactNode
  placeholder?: string
  className?: string
  disabled?: boolean
  title?: string
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  useHoldScroll(open)
  const inheritedField = useSettingsField()
  const field = settingNavigation ? null : inheritedField
  const alternatives = field?.schema?.anyOf
  const structured =
    ['object', 'array'].includes(field?.schema?.type ?? '') ||
    (Array.isArray(alternatives) &&
      alternatives.some(
        (option) => option && typeof option === 'object' && ['object', 'array'].includes(String(option.type)),
      ))
  const scalar = field && !structured
  if (scalar && !keepOptions && field.schema?.enum)
    options = options.filter((option) => field.schema!.enum!.some((value) => String(value) === option.value))
  if (scalar && ['number', 'integer'].includes(field.schema?.type ?? ''))
    options = options.filter(
      (option) =>
        Number(option.value) >= (field.schema!.minimum ?? -Infinity) &&
        Number(option.value) <= (field.schema!.maximum ?? Infinity),
    )
  const selectValue = onChange
  onChange = (value) => {
    field?.mark()
    selectValue(value)
  }
  disabled = disabled || !!field?.disabled
  // In Settings, the choice the host falls back to reads "(default)" in the list, so a changed row shows what Reset gives.
  const fallback = scalar ? field.schema?.default : undefined
  const isDefault = (option: { value: string }) =>
    (typeof fallback === 'string' || typeof fallback === 'number' || typeof fallback === 'boolean') &&
    option.value === String(fallback)
  const selectedOption = options.find((o) => o.value === value)
  const nameOf = (option: { value: string; label: string }) =>
    isDefault(option) ? t('{0} (default)', { 0: option.label }) : option.label
  if (!plain && listHasSearch(options.length))
    return (
      <Combobox
        label={label}
        value={value}
        options={options.map(({ note, ...option }) => ({ ...option, name: nameOf(option), detail: note }))}
        onChange={selectValue}
        icon={icon}
        placeholder={placeholder}
        trigger={`${DROPDOWN_TRIGGER} ${className}`}
        disabled={disabled}
        title={title}
        settingNavigation={settingNavigation}
      />
    )
  // Base UI Select treats null as unselected, so an empty option needs a sentinel value.
  const emptyValue = '__ramu_empty_option__'
  return (
    <Select
      onOpenChange={setOpen}
      value={value || (options.some((o) => o.value === '') ? emptyValue : '')}
      items={options.map((o) => ({ value: o.value || emptyValue, label: o.label }))}
      onValueChange={(next) => {
        if (next !== null) onChange(next === emptyValue ? '' : next)
      }}
      disabled={disabled || !options.length}
    >
      <SelectTrigger
        className={`${DROPDOWN_TRIGGER} ${className}`}
        aria-label={label}
        title={title ?? selectedOption?.title ?? selectedOption?.label}
      >
        {icon}
        <SelectValue placeholder={placeholder}>
          {(selected: unknown) => {
            const hit = options.find((o) => (o.value || emptyValue) === selected)
            if (!hit)
              return <span className="min-w-0 flex-1 truncate">{selected ? String(selected) : placeholder}</span>
            return hit.tag ? (
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate">{hit.label}</span>
                <Pill>{hit.tag}</Pill>
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate">{hit.label}</span>
            )
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {[...new Set(options.map((option) => option.group))].map((group) => (
          <SelectGroup key={group ?? ''} className="p-0">
            {group && (
              <SelectPrimitive.GroupLabel
                className="truncate px-2 py-1 text-caption text-muted-foreground"
                title={group}
              >
                {group}
              </SelectPrimitive.GroupLabel>
            )}
            {options
              .filter((option) => option.group === group)
              .map((option) => {
                const optionLabel = nameOf(option)
                return (
                  <SelectItem
                    key={option.value || emptyValue}
                    value={option.value || emptyValue}
                    disabled={option.disabled}
                    title={option.title ?? optionLabel}
                  >
                    {option.tag ? (
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="min-w-0 flex-1 truncate">{optionLabel}</span>
                        <Pill>{option.tag}</Pill>
                      </span>
                    ) : option.note ? (
                      <span className="flex max-w-[360px] min-w-0 flex-col items-start! gap-0!">
                        <span className="max-w-full truncate">{optionLabel}</span>
                        <span className="text-caption whitespace-normal text-muted-foreground">{option.note}</span>
                      </span>
                    ) : (
                      optionLabel
                    )}
                  </SelectItem>
                )
              })}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
