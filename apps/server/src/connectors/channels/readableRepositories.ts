import { groupReaderKey } from '@ramu/shared/chatRepositories'

const REPOSITORIES = 'channel-people-repositories'
const REPOSITORIES_KEPT = 100

interface Saved {
  people: Record<string, string[]>
  groups: Record<string, string[]>
}

/**
 * The repositories the owner opened to people who can ask: to one person on all their accounts, or to whoever may ask in
 * one group, only there. Nobody has any until the owner picks one.
 */
export class ReadableRepositories {
  constructor(
    private readonly getState: <T>(key: string, fallback: T) => T,
    private readonly setState: (key: string, value: unknown) => void,
  ) {}

  private all(): Saved {
    return this.getState<Saved>(REPOSITORIES, { people: {}, groups: {} })
  }

  ofPerson(personId: string): string[] {
    return this.all().people[personId] ?? []
  }

  ofGroup(channelId: string, groupId: string): string[] {
    return this.all().groups[groupReaderKey(channelId, groupId)] ?? []
  }

  groups(): Record<string, string[]> {
    return this.all().groups
  }

  change(kind: keyof Saved, key: string, repositoryId: string, on: boolean) {
    const all = this.all()
    const { [key]: before = [], ...rest } = all[kind]
    const others = before.filter((id) => id !== repositoryId)
    if (on && others.length >= REPOSITORIES_KEPT) throw new Error('That is too many repositories.')
    const next = on ? [...others, repositoryId] : others
    this.setState(REPOSITORIES, { ...all, [kind]: next.length ? { ...rest, [key]: next } : rest })
  }

  /** One person's two entries become one, which reads what either could. */
  merge(intoId: string, fromId: string) {
    const all = this.all()
    const { [fromId]: from, ...people } = all.people
    if (!from) return
    people[intoId] = [...new Set([...(people[intoId] ?? []), ...from])]
    this.setState(REPOSITORIES, { ...all, people })
  }

  /** Only people who can still ask and groups still allowed keep any, so allowing one again starts with none. */
  keep(canAsk: (personId: string) => boolean, allowed: (groupKey: string) => boolean) {
    const all = this.all()
    const kept = (entries: Record<string, string[]>, keeps: (key: string) => boolean) =>
      Object.fromEntries(Object.entries(entries).filter(([key]) => keeps(key)))
    const next = { people: kept(all.people, canAsk), groups: kept(all.groups, allowed) }
    const size = ({ people, groups }: Saved) => Object.keys(people).length + Object.keys(groups).length
    if (size(next) < size(all)) this.setState(REPOSITORIES, next)
  }
}
