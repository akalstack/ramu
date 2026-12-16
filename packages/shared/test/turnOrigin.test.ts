import { expect, it } from 'vitest'
import { reportTurn, type TurnMessage } from '../src/chat/turnOrigin'

const parent = (steered = false): TurnMessage => ({
  from: { kind: 'thread-message', taskId: 'p' },
  text: 'Brief',
  ...(steered ? { steered: true } : {}),
})
const person = (steered = false): TurnMessage => ({ text: 'Hi', ...(steered ? { steered: true } : {}) })
const goal: TurnMessage = { text: 'Work toward this Ramu goal: {}' }

it('says nothing when no turn is recorded', () => {
  expect(reportTurn([], 'p')).toEqual({ origin: null, personChanged: false })
})

it('gives the turn to whoever started it', () => {
  expect(reportTurn([parent()], 'p').origin).toBe('parent')
  expect(reportTurn([parent(), person()], 'p').origin).toBe('person')
  expect(reportTurn([parent(), person(), parent()], 'p').origin).toBe('parent')
})

it('keeps a parent turn the parent’s when the person steers it, and says so', () => {
  expect(reportTurn([parent(), person(true)], 'p')).toEqual({ origin: 'parent', personChanged: true })
})

it('lets only the first turn report when the person steers and then queues a message', () => {
  expect(reportTurn([parent(), person(true)], 'p').origin).toBe('parent')
  expect(reportTurn([parent(), person(true), person()], 'p').origin).toBe('person')
})

it('treats a message to an idle thread as a person’s turn', () => {
  expect(reportTurn([parent(), person()], 'p')).toEqual({ origin: 'person', personChanged: false })
})

it('lets a goal continuation and notices inherit the turn before', () => {
  expect(reportTurn([parent(), goal], 'p').origin).toBe('parent')
  expect(reportTurn([parent(), person(), goal], 'p').origin).toBe('person')
  const ramu: TurnMessage = { from: { kind: 'ramu' }, text: 'x' }
  expect(reportTurn([parent(), person(), ramu], 'p').origin).toBe('person')
})

it('notes a person’s turn between two parent turns', () => {
  expect(reportTurn([parent(), person(), parent()], 'p')).toEqual({ origin: 'parent', personChanged: true })
  expect(reportTurn([parent(), parent()], 'p').personChanged).toBe(false)
})

it('ignores joined updates and messages from other threads as the parent', () => {
  const other: TurnMessage = { from: { kind: 'thread-message', taskId: 'x' }, text: 'Hey' }
  expect(reportTurn([parent(), other], 'p').origin).toBe('parent')
  expect(reportTurn([parent(), { ...person(true), joined: true }], 'p').personChanged).toBe(false)
})
