import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { t } from '../i18n'
import type { PlaceEntry } from './panelPlaces'
import type { PanelPlace } from './workspaceModel'

/** What the panel shows while nothing is open in it: the places it can open, as in its + menu. */
export function StartList({ places, onOpen }: { places: readonly PlaceEntry[]; onOpen: (place: PanelPlace) => void }) {
  return (
    <OverlayScrollArea className="min-h-0 flex-1" contentClassName="flex min-h-full flex-col p-4">
      <div
        role="group"
        aria-label={t('Open')}
        data-start-list=""
        className="m-auto flex w-full max-w-70 flex-col gap-0.5"
        onKeyDown={(event) => {
          const rows = [...event.currentTarget.querySelectorAll('button')]
          const at = rows.indexOf(event.target as HTMLButtonElement)
          const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[event.key]
          if (next === undefined || at < 0 || event.metaKey || event.ctrlKey || event.altKey) return
          event.preventDefault()
          rows[(next + rows.length) % rows.length]?.focus()
        }}
      >
        {places.map(({ place, label, icon, keys }) => (
          <button
            key={place}
            type="button"
            data-place={place}
            onClick={() => onOpen(place)}
            className="flex min-h-9 w-full min-w-0 items-center gap-2.5 rounded-(--radius-control) border-0 bg-transparent px-2.5 text-left text-control text-foreground outline-none hover:bg-hover focus-visible:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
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
          </button>
        ))}
      </div>
    </OverlayScrollArea>
  )
}
