import { useEffect, useState } from 'react'
import { Platform, View } from 'react-native'
import { useRouter } from 'expo-router'
import { GROUP_NAME_MAX } from '@ramu/shared/chat/projectGroups'
import { keepEdits, tidies, tidyChanges, tidyPlan, type TidyPlan } from '@ramu/shared/chat/tidyUp'
import { shortHostName } from '@ramu/shared/hostLabel'
import { LoadingLine } from '../components/LoadingLine'
import { Header, PageScrollView, Screen } from '../components/Screen'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { Button, IconButton, Notice, Sheet, T, TextField } from '../components/ui'
import { useSay } from '../i18n'
import { ArrowRight, CircleAlert, LayoutList } from '../icons'
import { confirmArchive } from '../components/threadRoutines'
import { applyTidyUp, askTidyUp, newGroupId, type TidyAnswer } from '../runtime/projectGroups'
import { useLatestStore, useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space } from '../theme'

/**
 * A preview of the groups a small model suggests from the projects' names. Nothing changes until Apply: a group can be
 * renamed, a project sent to another one, and any change unticked.
 */
export default function TidyUpScreen() {
  const say = useSay()
  const router = useRouter()
  const latest = useLatestStore()
  const { computers } = useStore()
  // Asked once as the page opens, and again only on Try again.
  const [attempt, setAttempt] = useState(0)
  const [answer, setAnswer] = useState<TidyAnswer | null>(null)
  const [change, setChange] = useState(false)
  const [plan, setPlan] = useState<TidyPlan<Chat> | null>(null)
  const [moving, setMoving] = useState<Chat | null>(null)
  useEffect(() => {
    let current = true
    void askTidyUp(latest).then((next) => {
      if (!current) return
      setAnswer(next)
      setPlan(tidyPlan(next.projects, next.suggested, false))
    })
    return () => {
      current = false
    }
  }, [attempt, latest])

  const retry = () => {
    setAnswer(null)
    setPlan(null)
    setChange(false)
    setAttempt(attempt + 1)
  }
  const allowChange = () => {
    if (!answer || !plan) return
    setChange(!change)
    setPlan(keepEdits(tidyPlan(answer.projects, answer.suggested, !change), plan))
  }
  const setRow = (project: Chat, patch: { on?: boolean; to?: string }) => {
    if (plan) setPlan({ ...plan, rows: plan.rows.map((row) => (row.project === project ? { ...row, ...patch } : row)) })
  }
  const setName = (key: string, name: string) => {
    if (plan) setPlan({ ...plan, groups: plan.groups.map((group) => (group.key === key ? { ...group, name } : group)) })
  }
  const setArchive = (project: Chat, on: boolean) => {
    if (plan)
      setPlan({ ...plan, archive: plan.archive.map((entry) => (entry.project === project ? { ...entry, on } : entry)) })
  }
  const failed = answer !== null && answer.suggested.length === 0
  const shown = plan ? plan.groups.filter((group) => plan.rows.some((row) => row.to === group.key)) : []
  const ready =
    !!plan && !!answer && !failed && shown.every((group) => group.name.trim()) && tidies(plan, answer.projects)
  const apply = () => {
    if (!plan || !answer) return
    router.back()
    applyTidyUp(
      latest,
      tidyChanges(plan, answer.projects, { newId: newGroupId, at: Date.now() }),
      plan.archive.filter((entry) => entry.on).map((entry) => entry.project),
      (projects) => confirmArchive(latest, projects),
    )
  }
  const hostName = (id: string) => shortHostName(computers.find((host) => host.id === id)?.name ?? id)
  const target = moving && plan ? plan.rows.find((row) => row.project === moving)?.to : undefined
  return (
    <Screen>
      <Header title={say('Tidy up projects')} />
      <PageScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: space.l,
          gap: space.l,
          paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2,
        }}
      >
        {answer ? null : <LoadingLine label={say('Sorting your projects by name…')} />}
        {failed ? (
          <Notice
            tone="bad"
            icon={CircleAlert}
            title={say('Tidy up could not suggest groups')}
            actions={<Button size="sm" kind="secondary" title={say('Try again')} onPress={retry} />}
          >
            {say('Nothing was changed. You can still group projects from their menus.')}
          </Notice>
        ) : null}
        {answer?.notes.map(({ host, text }) => (
          <T key={host} size={font.caption} tone="text2">
            {computers.length > 1 ? `${hostName(host)}: ${text}` : text}
          </T>
        ))}
        {plan && !failed ? (
          <>
            <T size={font.caption} tone="text2">
              {plan.rows.length
                ? say('Nothing changes until you apply it. Only names were sent to the model.')
                : say('Your projects need no other groups.')}
            </T>
            {answer?.projects.some((project) => project.group) ? (
              <SheetGroup>
                <SheetOption
                  multiple
                  selected={change}
                  title={say('May also change the groups I made')}
                  onPress={allowChange}
                />
              </SheetGroup>
            ) : null}
            {shown.map((group) => (
              <View key={group.key} style={{ gap: space.s }}>
                <TextField
                  accessibilityLabel={say('Group name')}
                  value={group.name}
                  maxLength={GROUP_NAME_MAX}
                  onChangeText={(name) => setName(group.key, name)}
                />
                <SheetGroup>
                  {plan.rows
                    .filter((row) => row.to === group.key)
                    .map(({ project, on }) => (
                      <SheetOption
                        key={project.id}
                        multiple
                        selected={on}
                        title={project.title}
                        help={project.group ? say('from {0}', { 0: project.group.name }) : undefined}
                        trailing={
                          plan.groups.length > 1 ? (
                            <IconButton
                              icon={ArrowRight}
                              size={32}
                              label={say('Group for {0}', { 0: project.title })}
                              onPress={() => setMoving(project)}
                            />
                          ) : undefined
                        }
                        onPress={() => setRow(project, { on: !on })}
                      />
                    ))}
                </SheetGroup>
              </View>
            ))}
            {plan.archive.length ? (
              <View style={{ gap: space.s }}>
                <T size={font.caption} tone="text2">
                  {say('Could be archived')}
                </T>
                <SheetGroup>
                  {plan.archive.map(({ project, on }) => (
                    <SheetOption
                      key={project.id}
                      multiple
                      selected={on}
                      title={project.title}
                      onPress={() => setArchive(project, !on)}
                    />
                  ))}
                </SheetGroup>
              </View>
            ) : null}
            <Button title={say('Apply')} disabled={!ready} onPress={apply} />
          </>
        ) : null}
      </PageScrollView>
      <Sheet open={!!moving} onClose={() => setMoving(null)} title={moving?.title ?? ''} fit>
        <SheetGroup>
          {(plan?.groups ?? [])
            .filter((group) => group.key !== moving?.group?.id)
            .map((group) => (
              <SheetOption
                key={group.key}
                icon={LayoutList}
                title={group.name}
                selected={target === group.key}
                onPress={() => {
                  if (moving) setRow(moving, { to: group.key })
                  setMoving(null)
                }}
              />
            ))}
        </SheetGroup>
      </Sheet>
    </Screen>
  )
}
