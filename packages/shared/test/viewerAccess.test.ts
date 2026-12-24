import { expect, it } from 'vitest'
import { viewerMayInvoke } from '../src/viewerAccess'

it.each([
  'background.status',
  'agent.changes',
  'agent.replyPermission',
  'agent.replyQuestion',
  'agent.replyElicitation',
  'agent.questionDraft',
  'agent.elicitationDraft',
  'agent.dismissQuestion',
  'settings.app.snapshot',
  'routines.list',
  'threads.held',
  'reviews.get',
  'computer.session',
  'notifications.register',
  'artifacts.list',
  'artifacts.document',
  // Share links: a viewer opens one, and adds records or edits text only when the link allows it.
  'artifacts.openShare',
  'artifacts.shareCall',
  'artifacts.shareEditSource',
])('keeps viewer read/request-answer access for %s', (method) => expect(viewerMayInvoke(method)).toBe(true))

it.each([
  // The screen needs Computer use, which a viewer never holds.
  'computer.frame',
  'computer.rtcOffer',
  'agent.submit',
  'agent.stop',
  'agent.goal.control',
  'agent.messageTask',
  'aside.ask',
  'tasks.delete',
  'tasks.deleteArchived',
  'threads.keep',
  'threads.discardHeld',
  'threads.stopReporting',
  'threads.follow',
  'projects.rename',
  'files.get',
  'git.status',
  'remote.status',
  'settings.app.patch',
  'computer.input',
  'computer.grant',
  'newMethod.get',
  'artifacts.delete',
  'artifacts.call',
  'artifacts.editSource',
  'pages.openShare',
])('never infers viewer access for %s', (method) => expect(viewerMayInvoke(method)).toBe(false))
