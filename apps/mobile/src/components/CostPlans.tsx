import { View } from 'react-native'
import type { CostSummary, PlanValue, UnpricedPlan } from '@ramu/shared/usageCost'
import { planRow } from '@ramu/shared/usage/planRow'
import { useSay } from '../i18n'
import { TEXT_SCALE, font, space, useTheme } from '../theme'
import { CutText } from './CutText'
import { ProviderIcon } from './Logos'
import { Card, MarkedBar, T } from './ui'

const DIGITS = { fontVariant: ['tabular-nums' as const] }
/** Room for the dot between two parts of a line. */
const DOT = 12

/** The dot before a part of a wrapping line; at a line's start it lies outside the line, which clips it. */
function Dot() {
  return (
    <T size={font.caption} tone="text2" style={{ width: DOT, textAlign: 'center' }} accessible={false}>
      ·
    </T>
  )
}

/** Each plan's work at API prices against what the plan cost for the days it was used, as on the desktop. */
export function CostPlans({
  summary,
  named,
  locale,
  money,
  local,
}: {
  summary: Pick<CostSummary, 'plans' | 'unpricedPlans'>
  /** The login's name, while names are shown and its provider has more than one. */
  named: (plan: PlanValue | UnpricedPlan) => string | null | undefined
  locale: string
  money: (usd: number) => string
  local: (usd: number) => string | null
}) {
  const say = useSay()
  const { c, textSize } = useTheme()
  return (
    <Card style={{ marginHorizontal: space.l, padding: space.m, gap: space.xl }}>
      {[...summary.plans, ...summary.unpricedPlans].map((plan) => {
        const row = planRow(plan, { login: named(plan), locale, money, say })
        const color = !row.bar ? c.text2 : row.bar.paid ? c.ok : c.need
        const converted = local(plan.valueUsd)
        return (
          <View key={`${plan.provider}:${plan.accountId}`} style={{ flexDirection: 'row', gap: space.s }}>
            <View style={{ paddingTop: 2 }}>
              <ProviderIcon provider={plan.provider} size={16} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: space.s }}>
              {/* The saving goes under the plan where large text leaves no room beside it. */}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: space.xs }}>
                <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 150 * TEXT_SCALE[textSize], minWidth: 0 }}>
                  <T size={font.cardTitle} weight="500" style={DIGITS}>
                    {[row.name, row.price].filter(Boolean).join(' · ')}
                  </T>
                  <View style={{ overflow: 'hidden' }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginLeft: -DOT }}>
                      <View style={{ flexDirection: 'row', maxWidth: '100%' }}>
                        {row.login ? (
                          <>
                            <Dot />
                            {/* Cut before its end, so two addresses at one company still differ; a tap shows it whole. */}
                            <CutText size={font.caption} tone="text2" ellipsizeMode="middle">
                              {row.login}
                            </CutText>
                          </>
                        ) : null}
                        <Dot />
                        <T size={font.caption} tone="text2" style={{ flexShrink: 0 }}>
                          {row.days}
                        </T>
                      </View>
                      {row.note ? (
                        <View style={{ flexDirection: 'row', maxWidth: '100%' }}>
                          <Dot />
                          <T size={font.caption} tone="text2" style={{ flexShrink: 1 }}>
                            {row.note}
                          </T>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>
                <View style={{ marginLeft: 'auto', maxWidth: '100%', alignItems: 'flex-end' }}>
                  <T
                    size={row.bar ? font.cardTitle : font.caption}
                    weight={row.bar ? '600' : '400'}
                    style={{ color, ...DIGITS }}
                  >
                    {row.outcome}
                  </T>
                  {row.multiple ? (
                    <T size={font.caption} style={{ color, ...DIGITS }}>
                      {row.multiple}
                    </T>
                  ) : null}
                </View>
              </View>
              {row.bar ? <MarkedBar value={row.bar.value} mark={row.bar.mark} color={color} /> : null}
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: row.cost ? 'space-between' : 'flex-end',
                  columnGap: space.m,
                }}
              >
                {row.cost ? (
                  <T size={font.caption} tone="text2" style={DIGITS}>
                    {row.cost}
                  </T>
                ) : null}
                <T size={font.caption} tone="text2" style={DIGITS}>
                  {[row.work, converted].filter(Boolean).join(' · ')}
                </T>
              </View>
            </View>
          </View>
        )
      })}
    </Card>
  )
}
