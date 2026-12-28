import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { PICK_CHANGE_LIMIT, pickWord, type ArtifactPick } from '@ramu/shared/artifactPicker'
import { ChevronDown, ChevronUp, X } from '@/icons'
import { Button } from '../components/desktop-button'
import { Input } from '../components/desktop-input'
import { GHOST_ICON_BUTTON_CLASS } from '../components/button-classes'
import { t, useLanguage } from '../i18n'
import { besideElement } from './besideElement'

/** What the person chose in the artifact and what should change there, in a box beside the element that follows it. */
export function PickedElementBox({
  picked,
  stage,
  change,
  sending,
  onChange,
  onStep,
  onClear,
  onSend,
}: {
  picked: ArtifactPick
  /** The box the artifact's frame fills. */
  stage: RefObject<HTMLElement | null>
  change: string
  sending: boolean
  onChange(text: string): void
  onStep(to: 'wider' | 'narrower'): void
  onClear(): void
  onSend(): void
}) {
  useLanguage()
  const form = useRef<HTMLFormElement>(null)
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null)
  const { x, y, width, height } = picked.box
  useLayoutEffect(() => {
    const room = stage.current
    const own = form.current
    if (!room || !own) return
    const put = () => {
      const next = besideElement(
        { x, y, width, height },
        { width: room.clientWidth, height: room.clientHeight },
        { width: own.offsetWidth, height: own.offsetHeight },
      )
      setPlace((current) => (current?.left === next.left && current.top === next.top ? current : next))
    }
    put()
    const observer = new ResizeObserver(put)
    observer.observe(room)
    return () => observer.disconnect()
  }, [stage, x, y, width, height])
  const kind = pickWord(picked.kind, t)
  return (
    <form
      ref={form}
      aria-label={t('Selected: {0}', { 0: kind })}
      className="absolute z-10 flex w-[min(360px,calc(100%-16px))] flex-col gap-1.5 rounded-(--radius-m) border border-border bg-popover p-2 text-popover-foreground"
      style={place ?? { left: 8, top: 8, visibility: 'hidden' }}
      onSubmit={(event) => {
        event.preventDefault()
        if (change.trim() && !sending) onSend()
      }}
    >
      <div className="flex min-w-0 items-center gap-1">
        <span className="min-w-0 flex-1 truncate pl-1 text-caption text-muted-foreground" role="status">
          <span className="font-semibold text-foreground">{kind}</span>
          {picked.text && ` ${picked.text}`}
        </span>
        {(
          [
            ['wider', t('Select the larger part around it'), ChevronUp],
            ['narrower', t('Select a smaller part inside it'), ChevronDown],
          ] as const
        ).map(([to, label, Icon]) => (
          <Button
            key={to}
            variant="ghost"
            size="icon-sm"
            className={GHOST_ICON_BUTTON_CLASS}
            aria-label={label}
            title={label}
            disabled={!picked[to]}
            onClick={() => onStep(to)}
          >
            <Icon size={14} />
          </Button>
        ))}
        <Button
          variant="ghost"
          size="icon-sm"
          className={GHOST_ICON_BUTTON_CLASS}
          aria-label={t('Clear selection')}
          title={t('Clear selection (Esc)')}
          onClick={onClear}
        >
          <X size={13} />
        </Button>
      </div>
      <div className="flex items-center gap-1.5">
        <Input
          size="sm"
          autoFocus
          maxLength={PICK_CHANGE_LIMIT}
          value={change}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t('What should change here?')}
          aria-label={t('What should change here?')}
        />
        <Button type="submit" disabled={sending || !change.trim()}>
          {t('Send')}
        </Button>
      </div>
    </form>
  )
}
