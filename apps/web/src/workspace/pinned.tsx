import { createContext, useContext, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/desktop-button'
import { Ellipsis, Pin, PinOff } from '@/icons'
import { t } from '../i18n'
import { PIN_DRAG_TYPE } from '../lib/dragState'
import { Menu, useContextMenu, type MenuEntry } from '../Menu'
import { useWorkspace, type WorkspaceApi } from './workspace'
import { isPinned, tabOf, type ViewInput } from './workspaceModel'

type Store = Pick<WorkspaceApi, 'taskUi' | 'workspaceOf' | 'pinView' | 'setViewPinned'>

/** Pin as tab, or Unpin while it is one, for a menu of what `view` opens in the panel of `taskId`. */
export function pinEntry(ws: Store, taskId: string, view: ViewInput): MenuEntry {
  const state = ws.taskUi[ws.workspaceOf(taskId)]
  const tab = tabOf(state, view)
  const pinned = !!tab && isPinned(state, tab.id)
  return {
    key: 'pin-tab',
    label: <PinLabel pinned={pinned} />,
    onSelect: () => (pinned ? ws.setViewPinned(taskId, tab.id, false) : ws.pinView(taskId, view)),
  }
}

export const PinLabel = ({ pinned }: { pinned: boolean }) => (
  <>
    {pinned ? <PinOff size={14} /> : <Pin size={14} />}
    {pinned ? t('Unpin tab') : t('Pin as tab')}
  </>
)

/** What the row being dragged opens: the drag itself can only be asked for its types until it is dropped. */
let dragged: ViewInput | null = null
export function startPinDrag(event: DragEvent, view: ViewInput) {
  dragged = view
  event.dataTransfer.setData(PIN_DRAG_TYPE, view.kind)
  event.dataTransfer.effectAllowed = 'copyMove'
}
export const endPinDrag = () => void (dragged = null)
export const isPinDrag = (event: DragEvent) => event.dataTransfer.types.includes(PIN_DRAG_TYPE) && !!dragged
export function droppedPin(): ViewInput | null {
  const view = dragged
  dragged = null
  return view
}

/** A row of the panel's lists that can become a pinned tab: from its \u22ef, a right-click, or dragged onto the strip. */
export function Pinnable({
  taskId,
  view,
  label,
  children,
}: {
  taskId: string
  /** What its tab shows; null for one this panel cannot open as a tab. */
  view: ViewInput | null
  /** Names the menu. */
  label: string
  children: (row: {
    action?: ReactNode
    draggable?: boolean
    onDragStart?: (event: DragEvent) => void
    onDragEnd?: () => void
    onContextMenu?: ReturnType<typeof useContextMenu>['onContextMenu']
    onKeyDown?: ReturnType<typeof useContextMenu>['onKeyDown']
  }) => ReactNode
}) {
  const ws = useWorkspace()
  const items = view ? [pinEntry(ws, taskId, view)] : []
  const context = useContextMenu(label, items)
  if (!view) return children({})
  return (
    <>
      {children({
        action: (
          <Menu
            label={label}
            align="end"
            icon={<Ellipsis size={14} />}
            items={items}
            className="size-6 flex-none justify-center p-0 text-muted-foreground"
          />
        ),
        draggable: true,
        onDragStart: (event) => startPinDrag(event, view),
        onDragEnd: endPinDrag,
        onContextMenu: context.onContextMenu,
        onKeyDown: context.onKeyDown,
      })}
      {context.menu}
    </>
  )
}

/** Closes the pinned tab around it; null outside one. */
export const PinnedTab = createContext<(() => void) | null>(null)

/** For a note that what a tab shows is gone: takes the pinned tab away. */
export function UnpinGone() {
  const unpin = useContext(PinnedTab)
  return unpin ? (
    <Button variant="secondary" size="sm" onClick={unpin}>
      {t('Unpin')}
    </Button>
  ) : null
}
