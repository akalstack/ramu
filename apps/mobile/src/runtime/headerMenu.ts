/** One row of a header menu, as a screen describes it. */
export type HeaderMenuRow = {
  label: string
  onPress(): void
  destructive?: boolean
  disabled?: boolean
  /** An SF Symbol name; anything else is left out. */
  icon?: unknown
  /** Consecutive rows sharing a section are one inline group, divided from the next like an iOS menu section. */
  section?: string
  /** Consecutive rows sharing a submenu open from one row of their section. */
  submenu?: { title: string; icon?: unknown }
}

/** The shape `MenuView` (UIMenu) takes. */
export type NativeMenuAction = {
  id: string
  title: string
  image?: string
  attributes?: { destructive?: boolean; disabled?: boolean }
  displayInline?: boolean
  subactions?: NativeMenuAction[]
}

const symbol = (icon: unknown) => (typeof icon === 'string' && icon ? icon : undefined)

/**
 * A header menu's rows as a UIMenu tree, grouped the way the native toolbar menu groups them (sections inline, a
 * submenu's rows under one row), with `run` to call the row a chosen id names. Ids are positions, so they are unique
 * even when two rows share a label.
 */
export function nativeMenu(rows: readonly HeaderMenuRow[]): { actions: NativeMenuAction[]; run(id: string): void } {
  const handlers = new Map<string, () => void>()
  let next = 0
  const leaf = (row: HeaderMenuRow): NativeMenuAction => {
    const id = `a${next++}`
    handlers.set(id, row.onPress)
    const image = symbol(row.icon)
    const attributes = {
      ...(row.destructive ? { destructive: true } : null),
      ...(row.disabled ? { disabled: true } : null),
    }
    return {
      id,
      title: row.label,
      ...(image ? { image } : null),
      ...(Object.keys(attributes).length ? { attributes } : null),
    }
  }
  const items = (list: readonly HeaderMenuRow[]): NativeMenuAction[] => {
    const runs: HeaderMenuRow[][] = []
    for (const row of list) {
      const last = runs.at(-1)
      if (last && (last[0]!.submenu?.title ?? '') === (row.submenu?.title ?? '')) last.push(row)
      else runs.push([row])
    }
    return runs.flatMap((run) => {
      const submenu = run[0]!.submenu
      if (!submenu) return run.map(leaf)
      const image = symbol(submenu.icon)
      return [{ id: `s${next++}`, title: submenu.title, ...(image ? { image } : null), subactions: run.map(leaf) }]
    })
  }
  const sections: { section?: string; rows: HeaderMenuRow[] }[] = []
  for (const row of rows) {
    const last = sections.at(-1)
    if (last && row.section !== undefined && last.section === row.section) last.rows.push(row)
    else sections.push({ section: row.section, rows: [row] })
  }
  const actions = sections.flatMap((group) =>
    group.section === undefined
      ? items(group.rows)
      : [{ id: `g${next++}`, title: '', displayInline: true, subactions: items(group.rows) }],
  )
  return { actions, run: (id) => handlers.get(id)?.() }
}
