import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ChevronDown, ChevronLeft, ChevronRight } from '@/icons'
import { formatCount, t, useLanguage } from '../i18n'
import { useHoldScroll } from '../lib/holdScroll'
import { useHandler } from '../lib/steadyProps'
import { SWITCH_KEYS, type SwitchStep } from '../lib/switchKeys'
import { formatKeys, useShortcutOverrides } from '../shortcutOverrides'
import { ComboboxRow, type ComboboxOption } from './combobox'

export interface ItemSteps {
  /** Where the open item stands, from 0; -1 while that is not known. */
  at: number
  total: number
  previous: (() => void) | null
  next: (() => void) | null
}

/** The open item's place among `keys`, and the ways on from it, which read a long list on before its end is reached. */
export function useItemSteps({
  keys,
  open,
  total,
  more,
  ready,
  seeks,
  onMore,
  onGo,
}: {
  keys: readonly string[]
  open: string
  total: number
  /** Whether some are left to read. */
  more: boolean
  /** Whether reading them can start now. */
  ready: boolean
  /** Whether to read on until the open item is found. */
  seeks: boolean
  onMore: () => void
  onGo: (key: string, by: 'previous' | 'next') => void
}): ItemSteps {
  const at = keys.indexOf(open)
  const last = at === keys.length - 1
  /** Asked to go on past what is read. */
  const waits = useRef(false)
  const wants = more && ready && (at < 0 ? seeks : at >= keys.length - 2)
  const read = useHandler(onMore)
  const go = useHandler(onGo)
  useEffect(() => {
    if (wants) read()
  }, [wants, keys.length, read])
  useEffect(() => {
    if (!waits.current || last) return
    waits.current = false
    go(keys[at + 1]!, 'next')
  }, [last, at, keys, go])
  useEffect(() => {
    waits.current = false
  }, [open])
  return {
    at,
    total,
    previous: at > 0 ? () => go(keys[at - 1]!, 'previous') : null,
    next: !last
      ? () => go(keys[at + 1]!, 'next')
      : more
        ? () => {
            waits.current = true
            read()
          }
        : null,
  }
}

/**
 * Previous and next through the list an open item came from, with its place between them: "2 of 12". The place opens
 * the list to pick another, except where the list itself stands beside the item (`data-list-place`), which it then
 * only names.
 */
export function ItemSwitcher({
  steps,
  names,
  list,
}: {
  steps: ItemSteps
  names: Record<SwitchStep, string>
  /** The items to pick from, drawn while it is open; null where there is no other. */
  list: ((close: () => void) => ReactNode) | null
}) {
  useLanguage()
  const [open, setOpen] = useState(false)
  useHoldScroll(open)
  const root = useRef<HTMLDivElement>(null)
  const { at, total, previous, next } = steps
  const latest = useRef({ previous, next })
  useEffect(() => {
    latest.current = { previous, next }
  })
  useEffect(() => {
    const onStep = (event: Event) => {
      if (!root.current?.checkVisibility()) return
      const step = (event as CustomEvent<SwitchStep>).detail
      if (step !== 'choose') latest.current[step]?.()
      else if (root.current.querySelector('[data-step="choose"]')?.checkVisibility()) setOpen(true)
    }
    window.addEventListener('ramu:switch-item', onStep)
    return () => window.removeEventListener('ramu:switch-item', onStep)
  }, [])
  const [overrides] = useShortcutOverrides()
  const tip = (step: SwitchStep) => {
    const keys = `item.${step}` in overrides ? overrides[`item.${step}`] : SWITCH_KEYS[step]
    return keys ? `${names[step]} (${formatKeys(keys)})` : names[step]
  }
  const place = t('{0} of {1}', { 0: at < 0 ? '–' : formatCount(at + 1), 1: formatCount(total) })
  const arrow = (step: 'previous' | 'next', act: (() => void) | null) => (
    <Button
      variant="ghost"
      size="icon-sm"
      data-step={step}
      className="size-(--action-size) flex-none text-muted-foreground"
      aria-label={names[step]}
      title={tip(step)}
      disabled={!act}
      onClick={act ?? undefined}
    >
      {step === 'previous' ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
    </Button>
  )
  if (total < 2 && !list) return null
  return (
    <div ref={root} data-item-switcher="" className="flex flex-none items-center text-caption tabular-nums">
      {total > 1 && arrow('previous', previous)}
      {total > 1 && (
        <span
          className={cn(
            'px-1 whitespace-nowrap text-muted-foreground',
            list && 'hidden in-data-[list-place=both]:inline',
          )}
        >
          {place}
        </span>
      )}
      {list && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            data-step="choose"
            render={
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 px-1.5 text-caption font-normal whitespace-nowrap text-muted-foreground in-data-[list-place=both]:hidden"
              />
            }
            aria-label={`${names.choose}, ${place}`}
            title={tip('choose')}
          >
            {place}
            <ChevronDown size={12} aria-hidden="true" />
          </PopoverTrigger>
          <PopoverContent align="end" className="w-96 max-w-[calc(100vw-16px)] gap-0 p-0">
            {list(() => setOpen(false))}
          </PopoverContent>
        </Popover>
      )}
      {total > 1 && arrow('next', next)}
    </div>
  )
}

export type SwitchRow = Pick<ComboboxOption, 'value' | 'label' | 'icon' | 'end'>

/** What a switcher's place opens: the list's open items, its finished ones under their fold, and the way to all. */
export function SwitchList({
  label,
  search,
  query,
  onQuery,
  value,
  rows,
  done,
  all,
  onPick,
}: {
  label: string
  search: string
  query: string
  onQuery: (query: string) => void
  /** The open item. */
  value: string
  rows: readonly SwitchRow[]
  done: {
    label: string
    total: number
    open: boolean
    /** Null while a search shows them by itself. */
    onToggle: (() => void) | null
    rows: readonly SwitchRow[]
    /** The next step of a long list, in words; null once all are here. */
    more: { label: string; run: () => void } | null
    note?: string
  }
  all: { label: string; run: () => void }
  onPick: (value: string) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  // Opens on the open item, wherever the list has it.
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      list.current?.querySelector('[data-checked="true"]')?.scrollIntoView({ block: 'center' }),
    )
    return () => cancelAnimationFrame(frame)
  }, [])
  const quiet = 'gap-2 rounded-md px-1.5 py-1 text-caption text-muted-foreground data-selected:bg-accent'
  const row = (option: SwitchRow) => (
    <ComboboxRow key={option.value} option={option} chosen={option.value === value} pick={onPick} />
  )
  return (
    <Command className="p-0" label={label} shouldFilter={false} loop defaultValue={`option:${value}`}>
      <CommandInput autoFocus placeholder={search} value={query} onValueChange={onQuery} />
      <CommandList ref={list} className="max-h-96 px-1 py-1">
        {!rows.length && !done.total && <CommandEmpty>{t('No matches')}</CommandEmpty>}
        {rows.map(row)}
        {done.total > 0 && (
          <CommandItem
            value="done"
            className={cn(quiet, 'font-medium')}
            aria-expanded={done.open}
            disabled={!done.onToggle}
            onSelect={() => done.onToggle?.()}
          >
            {done.label}
            <span className="font-normal tabular-nums">{formatCount(done.total)}</span>
            {done.onToggle && (
              <ChevronDown size={12} aria-hidden="true" className={cn('ml-auto', !done.open && '-rotate-90')} />
            )}
          </CommandItem>
        )}
        {done.open && done.rows.map(row)}
        {done.open && done.more && (
          <CommandItem value="more" className={quiet} onSelect={done.more.run}>
            {done.more.label}
          </CommandItem>
        )}
        {done.open && done.note && <p className="m-0 px-1.5 py-1 text-caption text-muted-foreground">{done.note}</p>}
      </CommandList>
      <Button
        variant="ghost"
        size="sm"
        className="m-1 mt-0 justify-start px-1.5 text-muted-foreground"
        onClick={all.run}
      >
        {all.label}
      </Button>
    </Command>
  )
}
