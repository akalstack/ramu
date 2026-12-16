import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_FALLBACKS,
  MAX_MODEL_SETS,
  MAX_SET_STEPS,
  addModelSet,
  addSetStep,
  chooseDefaultSet,
  chooseDefaultStep,
  fallbackStepFor,
  moveItem,
  nextFallback,
  removeModelSet,
  removeSetStep,
  renameModelSet,
  setStepFor,
  withSetSteps,
} from '../src/runtime/modelSets.ts'

const step = (id, model = 'm', provider = 'codex') => ({ id, name: id, provider, model, effort: 'high' })
const prefs = () => ({
  sets: [
    { id: 'a', name: 'A', steps: [step('a1'), step('a2')] },
    { id: 'b', name: 'B', steps: [step('b1')] },
  ],
  defaultSetId: 'a',
  defaultStepId: 'a2',
  defaultModel: { provider: 'codex', model: 'm', effort: null },
})
const model = (id, provider = 'codex', extra = {}) => ({
  id,
  provider,
  name: id.toUpperCase(),
  efforts: ['low', 'high'],
  defaultEffort: 'low',
  isDefault: false,
  ...extra,
})
const catalogs = [{ provider: 'codex', models: [model('m'), model('n')] }]

test('move up and down stay inside the list, and an edge move changes nothing', () => {
  assert.deepEqual(moveItem(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b'])
  assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c'])
  assert.deepEqual(moveItem(['a', 'b'], 0, -1), ['a', 'b'])
  assert.deepEqual(moveItem(['a', 'b'], 1, 1), ['a', 'b'])
})

test('Add fallback picks the first model not in the order, and stops at the host’s limit', () => {
  const chain = [fallbackStepFor(model('m'), 'x')]
  assert.equal(nextFallback(chain, [model('m'), model('n')], 'y').model, 'n')
  // The same model again only with a login no other row pairs it with.
  assert.equal(nextFallback(chain, [model('m')], 'y'), null)
  const config = { codex: { binary: '', accounts: [{ id: 'work' }] } }
  assert.equal(nextFallback(chain, [model('m')], 'y', config).accountId, 'default')
  const full = Array.from({ length: MAX_FALLBACKS }, (_, i) => fallbackStepFor(model(`m${i}`), `s${i}`))
  assert.equal(nextFallback(full, [model('n')], 'y'), null)
  assert.equal(nextFallback([], [], 'y'), null)
})

test('a fallback keeps its id and effort where the new model offers it, and Fast only on a fast model', () => {
  const before = { id: 'keep', provider: 'codex', model: 'm', effort: 'high', serviceTier: 'fast' }
  assert.deepEqual(fallbackStepFor(model('n', 'codex', { serviceTiers: ['fast'] }), 'new', before), {
    id: 'keep',
    provider: 'codex',
    model: 'n',
    effort: 'high',
    serviceTier: 'fast',
  })
  const plain = fallbackStepFor(
    model('n', 'claude-code', { efforts: ['medium'], defaultEffort: 'medium' }),
    'new',
    before,
  )
  assert.equal(plain.effort, 'medium')
  assert.equal(plain.serviceTier, 'standard')
})

test('a set step changing model is renamed for it, and drops another provider’s login', () => {
  const previous = { ...step('s'), accountId: 'work' }
  const same = setStepFor(model('n'), previous, catalogs)
  assert.equal(same.name, 'N High')
  assert.equal(same.accountId, 'work')
  const other = setStepFor(model('o', 'claude-code'), previous, catalogs, 'low')
  assert.equal(other.accountId, undefined)
  assert.equal(other.effort, 'low')
  assert.ok(other.name.length > 0)
})

test('steps keep the default step valid and every set at one to twenty steps', () => {
  const removed = removeSetStep(prefs(), 'a', 'a2')
  assert.deepEqual(
    removed.sets[0].steps.map((entry) => entry.id),
    ['a1'],
  )
  assert.equal(removed.defaultStepId, 'a1')
  // The last step stays.
  assert.equal(removeSetStep(prefs(), 'b', 'b1').sets[1].steps.length, 1)
  const added = addSetStep(prefs(), 'b', 'b2')
  assert.deepEqual(added.sets[1].steps.at(-1), { ...step('b1'), id: 'b2' })
  const full = withSetSteps(
    prefs(),
    'b',
    Array.from({ length: MAX_SET_STEPS }, (_, i) => step(`f${i}`)),
  )
  assert.equal(addSetStep(full, 'b', 'more'), full)
  assert.equal(withSetSteps(prefs(), 'a', []).sets[0].steps.length, 2)
})

test('sets are added from a copy, removed with the default moving on, and named within the host’s bounds', () => {
  const added = addModelSet(prefs(), 'a', { set: 'c', step: 'c1' })
  assert.deepEqual(added.sets.at(-1), { id: 'c', name: 'New set', steps: [{ ...step('a1'), id: 'c1' }] })
  const many = {
    ...prefs(),
    sets: Array.from({ length: MAX_MODEL_SETS }, (_, i) => ({ id: `s${i}`, name: 'S', steps: [step(`t${i}`)] })),
  }
  assert.equal(addModelSet(many, 's0', { set: 'x', step: 'y' }), many)
  const removed = removeModelSet(prefs(), 'a')
  assert.equal(removed.defaultSetId, 'b')
  assert.equal(removed.defaultStepId, 'b1')
  const one = removeModelSet(removed, 'b')
  assert.equal(one, removed, 'the last set stays')
  assert.equal(renameModelSet(prefs(), 'a', '  Fast  ').sets[0].name, 'Fast')
  assert.equal(renameModelSet(prefs(), 'a', '   '), null)
  assert.equal(renameModelSet(prefs(), 'a', 'x'.repeat(81)), null)
})

test('choosing the default set or step clears a directly chosen default model', () => {
  const set = chooseDefaultSet(prefs(), 'b')
  assert.equal(set.defaultSetId, 'b')
  assert.equal(set.defaultStepId, 'b1')
  assert.equal('defaultModel' in set, false)
  const chosen = chooseDefaultStep(prefs(), 'a1')
  assert.equal(chosen.defaultStepId, 'a1')
  assert.equal('defaultModel' in chosen, false)
  // A step outside the default set is not a default.
  assert.equal(chooseDefaultStep(prefs(), 'b1').defaultStepId, 'a2')
})
