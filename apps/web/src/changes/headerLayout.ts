/** Below this pane width the header's view options fold into its "…" menu so the bar stays on one row. */
export const COMPACT_HEADER_PX = 640

/** Whether the Changes header is too narrow for every action beside the scope picker. */
export const compactHeader = (width: number) => width < COMPACT_HEADER_PX
