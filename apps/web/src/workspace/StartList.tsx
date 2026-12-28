import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { openSection, type OpenPlace } from '@ramu/shared/chat/openPlaces'
import type { TerminalPlace } from '@ramu/shared/workspace/terminalPlaces'
import { t } from '../i18n'
import { TerminalPlaceMenu } from './terminalPlaces'
import type { PlaceEntry } from './panelPlaces'

/** What the panel shows while nothing is open in it: the places it can open, as in its + menu. */
export function StartList({
  places,
  onOpen,
  terminalPlaces,
  onOpenTerminal,
}: {
  places: readonly PlaceEntry[]
  onOpen: (place: OpenPlace) => void
  /** Where a terminal can open, the default first; with more than one, the Terminal row offers them. */
  terminalPlaces: readonly TerminalPlace[]
  onOpenTerminal: (place: TerminalPlace) => void
}) {
  return (
    <OverlayScrollArea className="min-h-0 flex-1" contentClassName="flex min-h-full flex-col p-4">
      <div
        role="group"
        aria-label={t('Open')}
        data-start-list=""
        className="m-auto flex w-full max-w-70 flex-col gap-0.5"
        onKeyDown={(event) => {
          const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-place]')]
          const at = rows.indexOf(event.target as HTMLButtonElement)
          const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key]
          if (next === undefined || at < 0 || event.metaKey || event.ctrlKey || event.altKey) return
          event.preventDefault()
          rows[(next + rows.length) % rows.length]?.focus()
        }}
      >
        {places.map(({ place, label, icon, keys }, at) => (
          <div
            key={place}
            className={cn(
              'row-fill flex items-center gap-0.5 rounded-(--radius-control)',
              // What the work made, then what it works with.
              at > 0 && openSection(places[at - 1]!.place) !== openSection(place) && 'mt-3',
            )}
          >
            <Button
              variant="ghost"
              data-place={place}
              onClick={() => onOpen(place)}
              className="row-main h-auto min-h-9 w-full min-w-0 flex-1 justify-start gap-2.5 px-2.5 text-left text-control font-normal text-foreground"
            >
              <span className="flex flex-none items-center text-muted-foreground" aria-hidden="true">
                {icon}
              </span>
              <span className="min-w-0 flex-1 truncate">{label}</span>
              {keys && (
                <span aria-hidden="true" className="flex-none text-caption text-(--text-3) tabular-nums">
                  {keys}
                </span>
              )}
            </Button>
            {place === 'terminal' && (
              <TerminalPlaceMenu
                places={terminalPlaces}
                onOpen={onOpenTerminal}
                align="end"
                className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover icon h-9 w-7 min-w-0 flex-none justify-center p-0"
              />
            )}
          </div>
        ))}
      </div>
    </OverlayScrollArea>
  )
}
