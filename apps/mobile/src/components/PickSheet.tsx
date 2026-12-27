import { Children, cloneElement, Fragment, isValidElement, useState, type ComponentProps, type ReactNode } from 'react'
import { listHasSearch } from '@ramu/shared/search/listSearch'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { ListSearch } from './ListSearch'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T } from './ui'

type Parent = { children?: ReactNode }

/** The options in what a sheet holds, in groups or not. */
function optionsIn(children: ReactNode): number {
  return Children.toArray(children).reduce<number>((count, child) => {
    if (!isValidElement<Parent>(child)) return count
    return count + (child.type === SheetOption ? 1 : optionsIn(child.props.children))
  }, 0)
}

/** Only the options `query` finds, still under their groups' headings. */
function optionsFound(children: ReactNode, query: string): ReactNode[] {
  return Children.toArray(children).flatMap<ReactNode>((child) => {
    if (!isValidElement<Parent>(child)) return []
    if (child.type === SheetOption) {
      const { title, help } = child.props as ComponentProps<typeof SheetOption>
      return matchesWords(`${title} ${help ?? ''}`, query) ? [child] : []
    }
    if (child.type === Fragment) return optionsFound(child.props.children, query)
    if (child.type !== SheetGroup) return []
    const rows = optionsFound(child.props.children, query)
    return rows.length ? [cloneElement(child, undefined, rows)] : []
  })
}

function NoMatches() {
  const say = useSay()
  return (
    <T
      size={font.control}
      tone="text2"
      accessibilityLiveRegion="polite"
      style={{ paddingHorizontal: space.l, paddingVertical: space.m }}
    >
      {say('No matches')}
    </T>
  )
}

/**
 * A sheet to pick one of a list that grows with the person's data: repositories, hosts, branches, sign-ins. Once the
 * list is long it has a search field over it, as the desktop's dropdowns do; a short one looks as any sheet does.
 */
export function PickSheet({
  children,
  plain = false,
  ...sheet
}: Omit<ComponentProps<typeof Sheet>, 'search'> & {
  /** Never a search field: a fixed choice longer than a short list, such as a scale of numbers. */
  plain?: boolean
}) {
  const say = useSay()
  const [query, setQuery] = useState('')
  if (!sheet.open && query) setQuery('')
  const long = !plain && listHasSearch(optionsIn(children))
  const found = long && query.trim() ? optionsFound(children, query) : null
  return (
    <Sheet {...sheet} search={long ? { value: query, onChangeText: setQuery, placeholder: say('Search…') } : undefined}>
      {found ? found.length ? found : <NoMatches /> : children}
    </Sheet>
  )
}

/** One group of such a list where more than the list is on the sheet or page: its search field sits on the group. */
export function PickGroup({ children, title, right, footer }: ComponentProps<typeof SheetGroup>) {
  const say = useSay()
  const [query, setQuery] = useState('')
  const long = listHasSearch(optionsIn(children))
  const found = long && query.trim() ? optionsFound(children, query) : null
  return (
    <SheetGroup title={title} right={right} footer={footer}>
      {long ? (
        <ListSearch
          value={query}
          onChangeText={setQuery}
          label={say('Search…')}
          style={{ marginHorizontal: space.s, marginTop: space.s, marginBottom: space.s }}
        />
      ) : null}
      {found ? found.length ? found : <NoMatches /> : children}
    </SheetGroup>
  )
}
