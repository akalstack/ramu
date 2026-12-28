import { Children, cloneElement, Fragment, isValidElement, useState, type ComponentProps, type ReactNode } from 'react'
import { listHasSearch } from '@ramu/shared/search/listSearch'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { ListSearch } from './ListSearch'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Sheet, T } from './ui'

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

/** Options drawn at first, and added by each Show more: a repository can have thousands of branches. */
const STEP = 100

/** The first `limit` options, still under their groups' headings, and the chosen one wherever it is. */
function firstOptions(children: ReactNode, limit: number): ReactNode[] {
  let left = limit
  const take = (nodes: ReactNode): ReactNode[] =>
    Children.toArray(nodes).flatMap<ReactNode>((child) => {
      if (!isValidElement<Parent>(child)) return [child]
      if (child.type === SheetOption)
        return left-- > 0 || (child.props as ComponentProps<typeof SheetOption>).selected ? [child] : []
      if (child.type === Fragment) return take(child.props.children)
      if (child.type !== SheetGroup) return [child]
      const rows = take(child.props.children)
      return rows.length ? [cloneElement(child, undefined, rows)] : []
    })
  return take(children)
}

/** What a pick list draws for its search: what it finds, else the list, a long one by its first options. */
function usePickList(children: ReactNode, searched: boolean) {
  const say = useSay()
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(STEP)
  const listed = searched && query.trim() ? optionsFound(children, query) : children
  const options = optionsIn(listed)
  const shut = () => {
    if (query) setQuery('')
    if (count !== STEP) setCount(STEP)
  }
  return {
    query,
    shut,
    search: (text: string) => {
      setQuery(text)
      setCount(STEP)
    },
    list:
      options === 0 && searched && query.trim() ? (
        <NoMatches />
      ) : options > count ? (
        <>
          {firstOptions(listed, count)}
          <Button
            kind="ghost"
            title={say('Show {0} more', { 0: Math.min(STEP, options - count) })}
            onPress={() => setCount(count + STEP)}
          />
        </>
      ) : (
        listed
      ),
  }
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
  const long = !plain && listHasSearch(optionsIn(children))
  const { query, search, shut, list } = usePickList(children, long)
  if (!sheet.open) shut()
  return (
    <Sheet {...sheet} search={long ? { value: query, onChangeText: search, placeholder: say('Search…') } : undefined}>
      {list}
    </Sheet>
  )
}

/** One group of such a list where more than the list is on the sheet or page: its search field sits on the group. */
export function PickGroup({ children, title, right, footer }: ComponentProps<typeof SheetGroup>) {
  const say = useSay()
  const long = listHasSearch(optionsIn(children))
  const { query, search, list } = usePickList(children, long)
  return (
    <SheetGroup title={title} right={right} footer={footer}>
      {long ? (
        <ListSearch
          value={query}
          onChangeText={search}
          label={say('Search…')}
          style={{ marginHorizontal: space.s, marginTop: space.s, marginBottom: space.s }}
        />
      ) : null}
      {list}
    </SheetGroup>
  )
}
