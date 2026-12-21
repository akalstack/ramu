import { providerAccountOrder, providerName } from '@ramu/shared/providers/providers'
import { Button } from '@/components/desktop-button'
import { Check } from '@/icons'
import { t, useLanguage } from '../i18n'
import { LoginPicker } from '../models/LoginPicker'
import { useAppSettings } from '../settings/AppSettings'
import type { DefaultModelChoice } from './defaultModel'
import { Group, Row } from './parts'

/**
 * The model new threads start on with the login it uses, for a provider with several, and one optional model to
 * continue on at a usage limit. Both have a default, so Continue works without touching them.
 */
export function ModelSetup({
  model,
  modelName,
  onLogin,
  fallback,
  fallbackName,
  answer,
  onAnswer,
}: {
  model: DefaultModelChoice
  modelName: string
  onLogin(accountId: string | undefined): void
  /** Null leaves the limit question out. */
  fallback: DefaultModelChoice | null
  fallbackName: string
  answer: 'add' | 'skip' | null
  onAnswer(answer: 'add' | 'skip' | null): void
}) {
  useLanguage()
  const { providerBinaries } = useAppSettings().preferences
  const several = !!model.model && providerAccountOrder(providerBinaries, model.provider).length > 1
  if (!several && !fallback) return null
  return (
    <section className="flex flex-col gap-2" aria-labelledby="onboarding-model">
      <h3 id="onboarding-model" className="m-0 mt-1 text-caption font-medium text-(--text-3)">
        {t('Model')}
      </h3>
      <Group>
        {several && (
          <Row title={modelName} help={t('New threads start on this model')}>
            <LoginPicker
              label={t('Login')}
              provider={model.provider}
              model={model.model}
              accountId={model.accountId}
              onChange={onLogin}
              className="w-[240px] flex-none"
            />
          </Row>
        )}
        {fallback && (
          <Row
            title={t('When a usage limit is reached')}
            help={
              answer === 'skip'
                ? t('Skipped. Ramu keeps its own order.')
                : t('Continue on {0} with {1}', { 0: fallbackName, 1: providerName(fallback.provider) })
            }
          >
            {answer === null ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => onAnswer('skip')}>
                  {t('Skip')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => onAnswer('add')}>
                  {t('Add')}
                </Button>
              </>
            ) : (
              <>
                {answer === 'add' && (
                  <span role="status" className="flex items-center gap-1 text-caption text-(--text-3)">
                    <Check size={13} />
                    {t('Added')}
                  </span>
                )}
                <Button size="sm" variant="ghost" onClick={() => onAnswer(null)}>
                  {t('Undo')}
                </Button>
              </>
            )}
          </Row>
        )}
      </Group>
      <p className="m-0 text-caption text-(--text-3)">{t('You can change this later in Settings › Models.')}</p>
    </section>
  )
}
