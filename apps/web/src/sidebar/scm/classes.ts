import { GHOST_ICON_BUTTON_CLASS } from '@/components/button-classes'
// Tailwind class strings shared by several Changes components.

/** Compact ghost icon button used for row and header actions. */
export const ICON_BUTTON = GHOST_ICON_BUTTON_CLASS

export const CARET =
  "caret [&.open]:[transform:rotate(90deg)] [:is(.tool-group,_.tool)_>_[data-slot='collapsible-trigger']:is(:hover,_:focus-visible)_&]:opacity-100 [:is(.tool-group,_.tool)[data-open]_>_[data-slot='collapsible-trigger']_>_&]:[transform:rotate(90deg)] text-muted-foreground flex-none [transition:transform_0.15s_var(--ease)]"

export const SCM_COUNT =
  'scm-count ml-auto text-muted-foreground inline-flex items-center justify-center min-w-[18px] h-[18px] p-[0_4px] rounded-(--radius-row) bg-accent text-caption leading-[18px]'

export const SUB_TITLE =
  'sub-title tabular-nums flex justify-between items-center text-muted-foreground text-control m-[12px_2px_4px]'

export const GROUP_TOGGLE =
  'scm-group-toggle [&:hover]:text-foreground [&:hover]:bg-transparent [&:hover:not(:disabled)]:bg-transparent [&:hover:not(:disabled)]:[border:0] [&:hover:not(:disabled)]:text-foreground [&:focus-visible]:bg-transparent [&:focus-visible]:[border:0] [&:focus-visible]:text-foreground [&_>_.caret]:flex-none [&_>_.caret]:w-[13px] flex items-center flex-1 gap-1.5 min-w-0 p-0 [border:0] bg-transparent text-muted-foreground text-left text-control h-7 min-h-7 [border-radius:0] font-medium leading-[18px] justify-start'

/** Shared by file rows and conflict rows. */
export const CHANGE_ROW =
  'change-row [&:hover]:bg-hover [&_button.icon]:w-[var(--action-compact)] [&_button.icon]:h-[var(--action-compact)] [&_button.icon]:bg-transparent [&_button.icon]:[border:none] [&_button.icon]:text-muted-foreground [&_button.icon]:opacity-0 [&:hover_button.icon]:opacity-100 [&_button.icon:focus-visible]:opacity-100 [&_button.icon:hover:not(:disabled)]:bg-accent [&_button.icon:hover:not(:disabled)]:text-foreground [&:hover_.change-actions]:flex [&:focus-within_.change-actions]:flex'

/** How the file names, folders and letters of change rows lay out. */
export const CHANGE_LIST =
  'change-list [&_.change-name]:min-w-0 [&_.change-name]:overflow-hidden [&_.change-name]:flex-auto [&_.change-name]:whitespace-nowrap [&_.change-base]:text-foreground [&_.change-base]:flex-initial [&_.change-base]:max-w-[none] [&_.change-base]:min-w-0 [&_.change-base]:overflow-hidden [&_.change-base]:text-ellipsis [&_.change-base]:whitespace-nowrap [&_.change-dir]:overflow-hidden [&_.change-dir]:text-ellipsis [&_.change-dir]:text-muted-foreground [&_.change-dir]:[flex:1_1_0] [&_.change-dir]:min-w-0 [&_.change-dir]:whitespace-nowrap [&_.change-dir]:text-caption [&_.change-row_>_.letter]:flex-none [&_.change-row_>_.letter]:w-[18px] [&_.change-row_>_.letter]:mr-1 [&_.change-row_>_.letter]:font-semibold'
