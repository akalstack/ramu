import { SCROLL_IN_MARGIN } from '@/components/scroll-in-margin'
import { useState, type ReactNode } from 'react'
import { cn } from 'cn'
import { EMOJI_GROUPS } from '@ramu/shared/emojiChoices'
import { Button } from '@/components/desktop-button'
import { Input } from '@/components/desktop-input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { t, useLanguage } from '../i18n'

/**
 * A square button showing what the person named and owns (such as an artifact) by its emoji, opening a grid of emoji
 * to pick from. Any other emoji can be typed or pasted; Remove, when offered, goes back to the fallback.
 */
export function EmojiPicker({
  value,
  fallback,
  label,
  max = 8,
  disabled,
  defaultOpen = false,
  className,
  onChange,
  onRemove,
}: {
  value: string | null
  fallback: ReactNode
  label: string
  max?: number
  disabled?: boolean
  /** Opens the grid as it mounts, for a "Change icon…" action that brings the picker up. */
  defaultOpen?: boolean
  className?: string
  onChange: (emoji: string) => void
  onRemove?: () => void
}) {
  useLanguage()
  const [open, setOpen] = useState(defaultOpen)
  const [typed, setTyped] = useState('')
  const pick = (emoji: string) => {
    setOpen(false)
    setTyped('')
    if (emoji !== value) onChange(emoji)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        render={
          <Button
            variant="outline"
            size="icon-sm"
            type="button"
            aria-label={label}
            className={cn('size-8 flex-none text-[17px] leading-none', className)}
          />
        }
      >
        {value || fallback}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-[300px] gap-2 rounded-(--radius-m) bg-card p-2.5 text-control text-foreground shadow-(--shadow-float) ring-0"
      >
        <div className={`flex max-h-[260px] flex-col gap-2 overflow-y-auto ${SCROLL_IN_MARGIN}`}>
          {EMOJI_GROUPS.map((group) => (
            <div key={group.label} role="group" aria-label={t(group.label)} className="flex flex-col gap-1">
              <span className="px-0.5 text-caption text-muted-foreground">{t(group.label)}</span>
              <div className="grid grid-cols-8 gap-0.5">
                {group.emoji.map((emoji) => (
                  <Button
                    key={emoji}
                    variant="ghost"
                    size="icon-sm"
                    type="button"
                    aria-label={emoji}
                    aria-pressed={emoji === value}
                    className="size-8 text-[18px] leading-none aria-pressed:bg-(--row-selected)"
                    onClick={() => pick(emoji)}
                  >
                    {emoji}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <form
          className="flex items-center gap-1.5 border-t border-(--line) pt-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed.trim()) pick(typed.trim())
          }}
        >
          <Input
            value={typed}
            maxLength={max}
            placeholder={t('Type or paste an emoji')}
            aria-label={t('Type or paste an emoji')}
            className="min-w-0 flex-1"
            onChange={(event) => setTyped(event.target.value)}
          />
          {typed.trim() ? (
            <Button type="submit" size="sm">
              {t('Use')}
            </Button>
          ) : (
            onRemove &&
            value && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  onRemove()
                }}
              >
                {t('Remove')}
              </Button>
            )
          )}
        </form>
      </PopoverContent>
    </Popover>
  )
}
