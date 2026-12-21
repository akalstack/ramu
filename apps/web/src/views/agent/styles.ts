/** Tailwind class strings shared by the agent view's components. Keep each one whole so Tailwind can still find its tokens. */

export { GHOST_TEXT_BUTTON_CLASS, GHOST_ICON_BUTTON_CLASS as ICON_BUTTON_CLASS } from '@/components/button-classes'

/** A row in the queued-messages list: always one line. */
export const QUEUED_MESSAGE_CLASS =
  'queued-message flex items-center text-control gap-2 min-h-8 [&_button]:flex-none [&_.queued-text]:flex-1 [&_.queued-text]:min-w-0 [&_.queued-text]:truncate [&_.queued-text]:text-foreground [&_.queued-mode]:flex-none [&_.queued-mode]:whitespace-nowrap [&_.queued-mode]:text-caption [&_.queued-mode]:text-muted-foreground'

/**
 * The "Working" status line. With the space above it, it is as tall as a finished reply's actions, so when those take its
 * place the conversation does not move.
 */
export const WORKING_CLASS =
  'working [&_.shimmer]:text-chat [&_.shimmer]:leading-[inherit] text-chat leading-[inherit] -mt-1 h-6 flex items-center'

/** Disclosure caret (right arrow) that turns down when its collapsible is open. */
export const CARET_CLASS =
  "caret [&.open]:[transform:rotate(90deg)] [:is(.tool-group,_.tool)_>_[data-slot='collapsible-trigger']:is(:hover,_:focus-visible)_&]:opacity-100 [:is(.tool-group,_.tool)[data-open]_>_[data-slot='collapsible-trigger']_>_&]:opacity-100 [:is(.tool-group,_.tool)[data-open]_>_[data-slot='collapsible-trigger']_>_&]:[transform:rotate(90deg)] text-muted-foreground flex-none [transition:opacity_0.15s_var(--ease),_transform_0.15s_var(--ease)] motion-reduce:transition-none"

/** Leading icon of a tool row. */
export const TOOL_ICON_CLASS = 'tool-icon flex-none text-muted-foreground'
/** A failed call differs only by this faint tint on its mark; its words and output read like any other's. */
export const TOOL_FAILED_ICON_CLASS = `${TOOL_ICON_CLASS} text-bad/60`

/** One-line summary text of a tool row. */
export const TOOL_SUMMARY_CLASS =
  'tool-summary overflow-hidden text-ellipsis whitespace-nowrap min-w-0 font-sans text-chat text-inherit flex-initial'

/** A command, path or pattern inside a tool row's words: the code face at inline code's size, in the row's colour. */
export const TOOL_CODE_CLASS = 'tool-code font-mono text-[length:var(--prose-reply-code)] tracking-normal'

/**
 * Collapsible panel in the transcript, the same for one call, a group and a command's note. It opens at its full height
 * and fades in, and closes at once: the transcript is a virtualized list, so a growing height would make it measure
 * the row and move every row below it on each frame, which stutters in a long thread.
 */
export const TOOL_DISCLOSURE_PANEL_CLASS =
  'tool-disclosure-panel [&[data-starting-style]]:opacity-0 motion-safe:[transition:opacity_120ms_var(--ease)]'

/** A request the agent waits on (an approval, a secret, an MCP form): filled and borderless, as every card is. */
export const REQUEST_CARD_CLASS = 'card rounded-(--radius-m) bg-fill p-[12px_14px]'

/** Card holding a tool call body. */
export const TOOL_CARD_CLASS =
  'tool-card [&_.tool-output]:m-0 [&_.tool-output]:[border:0] [&_.tool-output]:[border-radius:0] [&_.tool-output]:bg-transparent [&_.tool-output]:p-[6px_12px_10px] [&_.tool-output]:max-h-[260px] [&_.tool-output]:text-caption [&_.tool-output]:whitespace-pre-wrap [&_.tool-output]:[overflow-wrap:anywhere] [&_.tool-output]:text-muted-foreground m-[6px_0_8px] rounded-(--radius-m) bg-fill overflow-hidden'

/** The small heading over each part of an opened tool: what it was given, and what it gave back. */
export const TOOL_SECTION_LABEL_CLASS = 'text-caption font-medium text-muted-foreground'

/**
 * The user's bubble (a shadcn Bubble `secondary` supplies the fill); `msg user` keeps selection and quoting working. Its
 * line height is a reply's, so a message and its answer read at one rhythm.
 */
export const USER_BUBBLE_CLASS =
  'msg user whitespace-pre-wrap rounded-[calc(var(--radius-l)_-_2px)] rounded-br-(--radius-xs) bg-(--bubble)! px-3 py-2 text-chat leading-[1.62] tracking-[-0.006em] text-(--text)!'

/** Message bubble base: add `user`, `assistant` or `error text-bad`. An answer's text sits in a `MarkdownText` inside it. */
export const MSG_CLASS =
  'msg [&.user]:self-end [&.user]:whitespace-pre-wrap [&.user]:max-w-[78%] [&.user]:mt-[18px] [&.user]:w-[fit-content] [&.user]:[background:var(--msg-bubble,var(--sunken))] [&.user]:[--color-muted-foreground:var(--msg-bubble-text-2,var(--text-2))] [&.user]:[--color-text-2:var(--msg-bubble-text-2,var(--text-2))] [&.user]:[--color-text-3:var(--msg-bubble-text-3,var(--text-3))] [&.user]:[border:0] [&.user]:[box-shadow:inset_0_0_0_1px_var(--line)] [&.user]:text-chat [&.user]:leading-[1.62] [&.user]:p-[8px_12px] [&.user]:[border-radius:14px_14px_var(--radius-xs)_14px] [&.user]:tracking-[-0.006em] [&.user]:[color:var(--text)] [&.assistant]:relative [&.meta]:text-caption [&.meta]:text-muted-foreground [&.error]:text-bad [&.assistant:hover_.msg-actions]:opacity-100 [&.user_.muted.small.block]:mt-0.5 [&.user_.muted.small.block]:[color:rgb(var(--ink)_/_0.7)] [.msg-wrap.user_&.user]:max-w-full [.msg-wrap.user_&.user]:mt-3.5 [&.assistant_.msg-actions]:mt-2 break-words'

/** A horizontal rule with a centred label. */
export const CONVERSATION_SEPARATOR_CLASS =
  "conversation-separator [&::before]:[content:''] [&::before]:h-px [&::before]:flex-1 [&::before]:min-w-4 [&::before]:[background:var(--line)] [&::after]:[content:''] [&::after]:h-px [&::after]:flex-1 [&::after]:min-w-4 [&::after]:[background:var(--line)] [&_small]:block [&_small]:text-muted-foreground [&_small]:text-caption [&_small]:mt-[3px] [&::before]:mt-[9px] [&::after]:mt-[9px] flex items-start gap-3 m-[20px_0] text-caption text-center text-muted-foreground"

/** A panel beside the chat. */
export const SIDE_PANEL_CLASS =
  'agent-panel absolute inset-[0_0_0_auto] z-6 w-[min(440px,_100%)] flex flex-col bg-surface [box-shadow:-16px_0_32px_rgba(0,_0,_0,_0.28)] [animation:fade_0.12s_var(--ease)] [box-sizing:border-box] min-w-0 max-w-full overflow-hidden [border-left:var(--pane-border-width)_solid_var(--pane-border-color)]'

/** Header row of the sub-agent and aside panels. */
export const PANEL_HEADER_CLASS =
  'agent-panel-header [&_>_.small-icon]:flex-none flex items-center gap-1.5 min-h-10 p-[4px_8px_4px_12px] flex-none pr-2 [border-bottom:0]'

/** Title text in a panel header. */
export const PANEL_TITLE_CLASS =
  'agent-panel-title [.aside-panel_&]:flex-none min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-semibold'

/** Small section label inside a panel. */
export const PANEL_LABEL_CLASS =
  'agent-panel-label block mb-1 text-muted-foreground text-caption font-semibold tracking-[0.02em] [text-transform:uppercase]'

/** Scrolling body of a panel. */
export const PANEL_BODY_CLASS =
  'agent-panel-body [&_.msg-wrap.user]:self-end [&_.msg-wrap.user]:max-w-[90%] [&_.msg-wrap.user_.msg.user]:mt-0 [&_>_*]:min-w-0 [&_>_*]:max-w-full [&_>_*]:flex-none [&_>_*]:[overflow-wrap:anywhere] flex-1 min-h-0 overflow-auto scroll-fade-y flex flex-col gap-2.5 p-[14px_14px_28px]'

/** A sub-agent's conversation in the panel, drawn as a transcript list: the panel body's text rules and padding. */
export const PANEL_TRANSCRIPT_CLASS =
  'agent-panel-body [&_.msg-wrap.user]:self-end [&_.msg-wrap.user]:max-w-[90%] [&_.msg-wrap.user_.msg.user]:mt-0 [&_[data-transcript-row]]:[overflow-wrap:anywhere] flex-1 min-h-0 scroll-fade-y [--scroll-fade-b-size:16px] px-3.5 outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--line)]'

/** A half of the selection split button. */
export const SELECTION_ACTION_CLASS =
  'bg-fill hover:bg-fill-hover selection-action [&:hover:not(:disabled)]:bg-hover [&:hover:not(:disabled)]:[border:0] [&_svg]:text-muted-foreground h-[26px] min-h-[26px] gap-1.5 p-[0_10px] [border:0] rounded-full bg-transparent text-foreground text-control whitespace-nowrap'

/** Quote line inside an aside row. */
/** A quiet line at the end of a turn; add `error text-bad` for a failure. */
export const TURN_END_CLASS =
  'turn-end [&_svg]:text-ok [&_svg]:flex-none [&_svg]:w-3.5 [&_svg]:h-3.5 [&_svg]:p-0.5 [&_svg]:rounded-full [&_svg]:[background:var(--ok-wash)] [&.error_svg]:text-bad [&.error_svg]:[background:var(--bad-wash)] [&.chat-note]:m-[8px_0] [&.chat-note_svg]:text-muted-foreground [&_.muted]:ml-auto [&_.muted]:tabular-nums [&.error]:[border-top:none] [&.error]:text-bad flex items-center text-caption text-muted-foreground gap-2 p-[6px_0_2px] [border-top:1px_solid_var(--line)] mt-1'

/**
 * The toolbar row above a chat, always one line. It hides itself while it holds nothing but its spacer.
 */
export const AGENT_HEADER_CLASS =
  'agent-header [&_.path]:flex-1 [&:not(:has(>_:not(.grow)))]:hidden [&_.grow]:hidden [&_.state]:mr-auto [&_.small]:gap-1.5 [&_.small]:text-muted-foreground [&_>_*]:flex-none [&_>_*]:whitespace-nowrap flex items-center flex-none text-control min-w-0 justify-end h-auto min-h-[36px] p-[4px_10px_0] gap-1.5 flex-nowrap overflow-hidden pb-1'

/**
 * A scroller whose message box lies over its foot (`COMPOSER_OVER_CLASS`): the scroller and its bar run to the bottom of
 * the pane, and its content fades out over the 16px above the box, so nothing shows behind or under it. What is brought
 * into view lands above the box. The scroller ends its content with `--composer-inset` of room and that fade.
 */
export const UNDER_COMPOSER_CLASS =
  'scroll-fade-y [--scroll-fade-mask:linear-gradient(to_bottom,transparent_0,#000_var(--scroll-fade-t,_0px),#000_calc(100%_-_var(--composer-inset,_0px)_-_16px),transparent_calc(100%_-_var(--composer-inset,_0px)))] scroll-pb-[var(--composer-inset,_0px)]'

/**
 * A message box laid over the foot of its conversation; its height goes to the scroller through `composerInset`. The
 * empty space beside the box belongs to the conversation, which scrolls and takes presses there, while the gap around
 * the box inside its column does not reach the faded text behind it. It stops 10px short of the pane's edges, so however
 * narrow the pane, it never covers the scrollbar.
 */
export const COMPOSER_OVER_CLASS =
  "absolute inset-x-2.5 bottom-0 z-1 pointer-events-none [&>*]:pointer-events-auto before:absolute before:inset-0 before:-z-1 before:mx-auto before:max-w-(--chat-column-width) before:pointer-events-auto before:content-['']"

/** The transcript's scrolling area and its reading column. The column is padded 12px above, rows 14px apart. */
export const TRANSCRIPT_VIEWPORT_CLASS = `${UNDER_COMPOSER_CLASS} pl-6 pr-[calc(24px_+_var(--summary-inset,_0px))] outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--line)]`
export const TRANSCRIPT_COLUMN_CLASS = 'transcript-col mx-auto max-w-[var(--chat-column-width)]'

/** The strip over the transcript's foot that holds a chat's message box. */
export const COMPOSER_DOCK_CLASS = `${COMPOSER_OVER_CLASS} composer-dock [&_.error]:mb-1.5 [&_.error]:text-control p-[0_calc(6px_+_var(--chat-scrollbar-width,_0px))_10px_6px]`

/**
 * A row of the starting thread's transcript is laid out at its real size from its first frame. The scroller's rows
 * otherwise start at an estimated height until drawn, which showed a message just sent 160px tall for one frame before
 * it snapped into place.
 */
export const LIVE_ITEM_CLASS = '[content-visibility:visible]'

/** A one-line row that opens below, as a thought or an event the transcript reports: muted, with its caret on hover. */
export const DISCLOSURE_ROW_CLASS =
  "tool-group [&_>_[data-slot='collapsible-trigger']]:cursor-pointer [&_>_[data-slot='collapsible-trigger']]:[list-style:none] [&_>_[data-slot='collapsible-trigger']]:font-normal [&_>_[data-slot='collapsible-trigger']]:[transition:background_0.12s_var(--ease),_border-color_0.12s_var(--ease)] [&_>_[data-slot='collapsible-trigger']]:flex [&_>_[data-slot='collapsible-trigger']]:items-center [&_>_[data-slot='collapsible-trigger']]:justify-start [&_>_[data-slot='collapsible-trigger']]:gap-2 [&_>_[data-slot='collapsible-trigger']]:h-auto [&_>_[data-slot='collapsible-trigger']]:min-h-0 [&_>_[data-slot='collapsible-trigger']]:p-[3px_0] [&_>_[data-slot='collapsible-trigger']]:[border:0] [&_>_[data-slot='collapsible-trigger']]:[border-radius:0] [&_>_[data-slot='collapsible-trigger']]:bg-transparent [&_>_[data-slot='collapsible-trigger']]:text-muted-foreground [&_>_[data-slot='collapsible-trigger']]:text-chat [&_>_[data-slot='collapsible-trigger']::-webkit-details-marker]:hidden [&_>_[data-slot='collapsible-trigger']:hover]:bg-transparent [&_>_[data-slot='collapsible-trigger']:hover]:[border:0] [&_>_[data-slot='collapsible-trigger']:hover]:text-muted-foreground [&[data-open]_>_summary_.caret]:[transform:rotate(90deg)] [&[data-open]_>_summary]:bg-transparent [&[data-open]_>_summary]:[border:0] [&[data-open]_>_summary]:text-muted-foreground [&_>_[data-slot='collapsible-trigger']_.caret]:m-0 [&_>_[data-slot='collapsible-trigger']_.caret]:opacity-0 [&_>_[data-slot='collapsible-trigger']_.caret]:[transition:opacity_0.15s_var(--ease),_transform_0.15s_var(--ease)] text-control text-muted-foreground"

/**
 * A quiet link beside a work row's line that the person can press: muted words with no fill or border at rest, which
 * underline and darken on hover and show a faint rounded fill while hovered or pressed. The focus ring stays for the keyboard.
 */
export const WORK_ROW_TAG_CLASS =
  'tool-state -my-1 h-auto flex-none rounded-(--radius-s) border-0 bg-transparent px-1.5 py-1 text-caption font-normal text-muted-foreground underline-offset-2 hover:bg-hover hover:text-foreground hover:underline focus-visible:bg-hover focus-visible:text-foreground focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring/50 aria-busy:pointer-events-none aria-busy:text-muted-foreground aria-busy:no-underline aria-busy:hover:bg-transparent'

/**
 * A sent message and its row of time and actions, stacked at the right. The row keeps its height while hidden, so
 * showing it on hover moves nothing. The host's copy and the pending one share this, so neither shifts on the swap.
 */
export const SENT_MESSAGE_CLASS = 'mt-3.5 data-[align=end]:flex-col items-end gap-1'
