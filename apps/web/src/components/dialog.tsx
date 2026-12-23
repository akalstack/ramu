import { useCallback, useInsertionEffect, useRef, type ComponentProps, type Ref } from 'react'
import {
  AlertDialog as NativeAlertDialog,
  AlertDialogContent as NativeAlertDialogContent,
} from '@/components/ui/alert-dialog'
import { Dialog as NativeDialog, DialogContent as NativeDialogContent } from '@/components/ui/dialog'
import { closeDialog, openDialog } from '../lib/dialogMotion'

export { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
export {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

/** Plays a dialog's opening when its popup is added to the page and its closing when it is taken away. */
function useDialogMotion(ref: Ref<HTMLDivElement> | undefined) {
  const popup = useRef<HTMLDivElement | null>(null)
  // An insertion effect, because its cleanup runs only when the dialog is really removed (a layout effect's also runs
  // when a page inside it suspends), and before React takes the elements off the page.
  useInsertionEffect(
    () => () => {
      if (popup.current) closeDialog(popup.current)
    },
    [],
  )
  return useCallback(
    (node: HTMLDivElement | null) => {
      if (node && node !== popup.current) openDialog(node)
      popup.current = node
      if (typeof ref === 'function') return ref(node)
      if (ref) ref.current = node
    },
    [ref],
  )
}

interface MotionProps {
  /** A list the keyboard opens many times a day, such as the command menu: a key shows and hides it at once. */
  quick?: boolean
  /** Covers most of the window, as Settings does, so it moves less. */
  large?: boolean
}
const motionAttributes = ({ quick, large }: MotionProps) => ({
  'data-quick': quick ? '' : undefined,
  'data-large': large ? '' : undefined,
})

/** A dialog. One kept by its parent with `open={false}` is removed like any other, so all of them close the same way. */
export function Dialog({ open, ...props }: ComponentProps<typeof NativeDialog>) {
  return open === false ? null : <NativeDialog open={open} {...props} />
}

export function DialogContent({
  ref,
  quick,
  large,
  ...props
}: ComponentProps<typeof NativeDialogContent> & MotionProps & { ref?: Ref<HTMLDivElement> }) {
  return <NativeDialogContent ref={useDialogMotion(ref)} {...motionAttributes({ quick, large })} {...props} />
}

/** A question that needs an answer: it does not close on a press outside. */
export function AlertDialog({ open, ...props }: ComponentProps<typeof NativeAlertDialog>) {
  return open === false ? null : <NativeAlertDialog open={open} {...props} />
}

export function AlertDialogContent({
  ref,
  ...props
}: ComponentProps<typeof NativeAlertDialogContent> & { ref?: Ref<HTMLDivElement> }) {
  return <NativeAlertDialogContent ref={useDialogMotion(ref)} {...props} />
}
