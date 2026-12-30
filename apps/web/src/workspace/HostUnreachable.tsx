import { LoadingLine } from '@/components/loading-line'
import { ChevronDown, Settings2 } from '@/icons'
import { noOtherHostNote } from '@ramu/shared/hostSwitch'
import { Button } from '@/components/desktop-button'
import { Menu } from '../Menu'
import { t, useLanguage } from '../i18n'
import { statusText, StatusDot, useComputers } from './computers'

/**
 * In place of what a page cannot show while its host is down: why, and the ways on from here. Another host is only ever
 * chosen by the person.
 */
export function HostUnreachable({
  hostId,
  message,
  onChoose,
  note: extra,
}: {
  hostId: string
  message: string
  onChoose: (host: string) => void
  /** What choosing another host gives up, when there is something. */
  note?: string
}) {
  useLanguage()
  const others = (useComputers()?.computers ?? []).filter(
    (computer) => computer.id !== hostId && computer.status !== 'rejected',
  )
  const connecting = useComputers()?.computers.find((computer) => computer.id === hostId)?.status === 'connecting'
  if (connecting) return <LoadingLine label={t('Connecting…')} />
  const connected = others.filter((computer) => computer.status === 'connected')
  const note = noOtherHostNote(others.map((computer) => computer.status === 'connected'))
  return (
    <div role="status" className="flex flex-col items-start gap-2">
      <p className="m-0 text-control text-muted-foreground [overflow-wrap:anywhere]">
        {[message, note && t(note), extra].filter(Boolean).join(' ')}
      </p>
      {connected.length ? (
        <Menu
          label={t('Choose another host')}
          className="inline-flex h-7 items-center gap-1.5 px-2.5 text-control"
          icon={
            <>
              {t('Choose another host')}
              <ChevronDown size={12} />
            </>
          }
          items={others.map((computer) => ({
            key: computer.id,
            disabled: computer.status !== 'connected',
            label: (
              <>
                <StatusDot status={computer.status} />
                {computer.name}
                {computer.status === 'connected' ? null : ` · ${statusText(computer.status)}`}
              </>
            ),
            onSelect: () => onChoose(computer.id),
          }))}
        />
      ) : (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'remote' } }))}
        >
          <Settings2 data-icon="inline-start" />
          {t('Manage hosts…')}
        </Button>
      )}
    </div>
  )
}
