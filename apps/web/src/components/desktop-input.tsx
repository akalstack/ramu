import type { ComponentProps } from 'react'
import { cn } from 'cn'
import { Input as PrimitiveInput } from './ui/input'
import { Textarea as PrimitiveTextarea } from './ui/textarea'

/**
 * Ramu's text fields. Every field is filled, never outlined: the quiet `--field` fill, control-size text
 * and a placeholder in the third text colour. Focus draws the neutral `--line-2` edge with no glow; an invalid field
 * (`aria-invalid`) takes the error edge; a disabled one fades to 40% like a button.
 *
 * | Size      | Height | Sides | Sits beside                                                       |
 * | --------- | ------ | ----- | ----------------------------------------------------------------- |
 * | `default` | 32     | 10    | Forms, dialogs and settings; an `lg` button or `icon` button      |
 * | `sm`      | 28     | 10    | Toolbars and filter rows; a default button, chip or dropdown      |
 * | `inline`  | row    | —     | Renaming in place inside a row or title: no box of its own height |
 *
 * Every field has the 8px control corner (`--radius-control`), like the buttons beside it, search fields included
 * (`SearchField`).
 * A textarea is the same field, 64px tall at least, with 8px above and below. Labels stack 6px above their field in
 * caption text (styles.css); help and error text sit below in caption text, the error in `text-bad`.
 */
const FIELD =
  'w-full min-w-0 border-transparent bg-(--field) text-[length:var(--font-control)] md:text-[length:var(--font-control)] leading-5 text-foreground shadow-none placeholder:text-text-3 focus-visible:border-line-2 focus-visible:ring-0 disabled:opacity-40 aria-invalid:border-bad aria-invalid:ring-0'

/**
 * The page rules in styles.css size every input in a form outside a layer, so a size here is marked important to stay
 * the same in a dialog, a settings page and a toolbar.
 */
const INPUT_SIZES = {
  default: 'h-8! min-h-8! rounded-(--radius-control)! px-2.5 py-0!',
  sm: 'h-7! min-h-7! rounded-(--radius-control)! px-2.5 py-0!',
  inline: 'rounded-(--radius-s)',
} as const

/** A one-line text field with the upstream input's ref, accessibility props and Settings field state. */
export function Input({
  className,
  size = 'default',
  ...props
}: Omit<ComponentProps<typeof PrimitiveInput>, 'size'> & { size?: keyof typeof INPUT_SIZES }) {
  return <PrimitiveInput data-size={size} className={cn(FIELD, INPUT_SIZES[size], className)} {...props} />
}

/** A multi-line text field; it grows with its text from 64px unless a caller sets its height. */
export function Textarea({ className, ...props }: ComponentProps<typeof PrimitiveTextarea>) {
  return <PrimitiveTextarea className={cn(FIELD, 'min-h-16 rounded-(--radius-s) px-2.5 py-2', className)} {...props} />
}
