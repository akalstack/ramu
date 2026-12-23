import { createContext, Fragment, useContext, useEffect, useState, type ReactNode } from 'react'

// What a closing sheet shows on its way down. No React Native in here.

/** How long a closed sheet keeps its content, so its dismissal animation finishes before it goes. */
export const KEEP_CLOSED_SHEET_MS = 700

/** True for a sheet its screen no longer draws, which `SheetSlot` keeps while it slides away. */
const SheetLeaving = createContext(false)

/**
 * Around a sheet its screen draws only while it is open: `<SheetSlot>{form ? <FormSheet … /> : null}</SheetSlot>`. A
 * sheet taken away together with its state would vanish from the screen instead of sliding down.
 */
export function SheetSlot({ children }: { children: ReactNode }) {
  const present = !!children
  const [shown, setShown] = useState({ content: children, present, opening: 0 })
  if (present ? shown.content !== children || !shown.present : shown.present)
    setShown({
      content: present ? children : shown.content,
      present,
      // Each opening starts afresh, also one that comes while the sheet before it is still leaving.
      opening: present && !shown.present ? shown.opening + 1 : shown.opening,
    })
  const [kept, setKept] = useState(present)
  useEffect(() => {
    if (present) return setKept(true)
    const timer = setTimeout(() => setKept(false), KEEP_CLOSED_SHEET_MS)
    return () => clearTimeout(timer)
  }, [present])
  if (!present && !kept) return null
  return (
    <SheetLeaving.Provider key={shown.opening} value={!present}>
      {shown.content}
    </SheetLeaving.Provider>
  )
}

/**
 * What a sheet shows: while it slides away, what it showed when it was open. Most sheets are about something picked (a
 * row, a message), and closing lets go of that at once, which left them empty on their way down.
 */
export function useSheetContent<P extends { open: boolean; onClose: () => void; children?: ReactNode }>(given: P): P {
  const leaving = useContext(SheetLeaving)
  const open = given.open && !leaving
  const [shown, setShown] = useState({ given, open, opening: 0 })
  if (open ? shown.given !== given || !shown.open : shown.open)
    setShown({
      given: open ? given : shown.given,
      open,
      opening: open && !shown.open ? shown.opening + 1 : shown.opening,
    })
  const { children } = shown.given
  return {
    ...shown.given,
    open,
    onClose: given.onClose,
    // A field in a sheet opened for another item must not keep what was typed for the one before.
    children: children && <Fragment key={shown.opening}>{children}</Fragment>,
  }
}
