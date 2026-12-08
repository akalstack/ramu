/** Tailwind class strings shared by the review components. */
export const ICON_BUTTON_CLASS =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center small-icon p-0 size-(--action-compact)'
export const TEXT_BUTTON_CLASS =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover small text-caption'
export const DISCUSSION_COUNT_CLASS =
  'review-discussion-count text-brand bg-brand-wash p-[0_5px] rounded-(--radius-xs) text-[length:11px]'
/** A review comment or the form writing one: a raised card with a hairline inside, its header a 32px line. */
export const NOTE_CLASS =
  'review-note [&_>_header]:flex [&_>_header]:items-center [&_>_header]:gap-2 [&_>_header]:min-h-6 [&_>_header]:text-caption [&_>_header]:text-text-3 [&:hover_.review-note-actions]:opacity-100 [&_>_p]:m-[4px_0_0] [&_>_p]:text-control [&_>_p]:leading-[1.5] [&_>_p]:whitespace-pre-wrap [&_>_p]:[overflow-wrap:anywhere] [&.ai_>_p]:text-muted-foreground [&.editing]:p-[6px_10px_8px] [&.editing_textarea]:block [&.editing_textarea]:w-full [&.editing_textarea]:text-control [&.editing_textarea]:leading-[1.5] [&.editing_textarea]:m-[6px_0_4px] [&.editing_textarea]:p-[8px_10px] [&.editing_textarea]:bg-transparent [&.editing_textarea]:[border:0] [&.editing_textarea]:rounded-(--radius-s) [&.editing_textarea]:[box-shadow:inset_0_0_0_1px_var(--line-2)] [&.editing_textarea]:resize-none [&.editing_textarea]:[field-sizing:content] [&.editing_textarea]:min-h-[52px] [&.editing_textarea]:max-h-[280px] [&.editing_textarea:focus-visible]:[outline:0] [&.editing_textarea:focus-visible]:[box-shadow:inset_0_0_0_1px_var(--text-3)] [.review-inline-body_&]:m-[6px_0] relative m-[8px_0] p-[6px_12px_10px] rounded-(--radius-m) bg-raised shadow-[inset_0_0_0_1px_var(--line-2)] overflow-hidden'
/** Where a comment sits ("Lines 40–42"): a small chip, a button when it scrolls to those lines. */
export const WHERE_CLASS =
  'review-note-where inline-flex h-5 items-center px-1.5 [border:0] rounded-(--radius-chip) bg-transparent text-text-2 text-micro shadow-[inset_0_0_0_1px_var(--line)] cursor-pointer [&:hover:not(:disabled)]:bg-hover [&:is(span)]:cursor-default'
/** A `Dropdown` drawn as a chip (24px, 6px corner, hairline inside), for pickers in the review's toolbar and dock. */
export const DROPDOWN_CHIP_CLASS =
  'control-btn h-7! min-h-7! px-2.5! rounded-(--radius-chip)! bg-hover! shadow-none! text-muted-foreground hover:bg-fill-hover! hover:text-foreground'
