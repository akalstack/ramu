/**
 * Real threads Ramu's chat started in one project on 2026-12-07, titles and first messages as stored, for the "A
 * running thread already does this" match. The host-picker fix was running when the other two were asked for.
 */
export const hostPicker = {
  title: 'Fix clipped host picker in Ramu sidebar',
  brief: `Bug: In the desktop app's Ramu section, the host picker above "Main chat" in the sidebar list (\`apps/web/src/ramu/RamuList.tsx\`, the \`<Menu standard ...>\` passed as \`title\` to \`SectionList\`) renders wrong: its background box is cut off on the left with square corners, the text is jammed against the box's left edge, and it doesn't line up with the rows below (screenshot: "This host ⌄" with a filled box starting a few px right of where the 'Main chat' row starts). It also seems to show a filled background when it isn't hovered.

Likely cause (verify): \`SectionList\` in \`apps/web/src/navigation/SectionLayout.tsx\` wraps \`title\` in \`<h2 className="... truncate ...">\`. \`truncate\` sets overflow:hidden, so the trigger's \`-ml-2\` (and its left padding/rounded corner) gets clipped. Also check whether \`Menu\`'s \`standard\` NativeButton (apps/web/src/Menu.tsx ~line 126-133) adds a default fill/background or font size that overrides the className, and why it looks filled at rest (maybe \`on\`/aria-expanded or focus staying after the menu closes).

Fix it so the picker: is not clipped, has its hover background with rounded corners on both sides, its text lines up horizontally with the row text/icons below (or the list's usual left edge), uses the same font size as the other section headings, and has no background at rest (only hover/open). Keep long host names truncating with an ellipsis. Make sure first to pull the latest origin/main (the local main was 69 commits behind).

Check it visually in the running app or a dev build with at least two connected hosts (the picker only shows when more than one host is reachable), in both light and dark themes, and run the web typecheck/lint/tests for touched files. Commit on a branch; do not open a PR unless asked.

Started by the agent in the thread "Ramu".
The person's request there: "why ramu UI like this? fix it and is it good to merge host selection like thread to have all host or it not possible?"

<ramu-context>
This project's repositories are exactly: ramu (/Users/safar/.ramu/worktrees/ramu/fix-clipped-host-picker-in-ramu-sidebar/ramu). Treat only these as the project; other folders in the working directory (for example worktree copies) are not part of it unless the user names them.
</ramu-context>`,
}

export const groupedSidebar = {
  title: "Ramu sidebar: list every host's chats grouped by host",
  brief: `Goal: replace the host-picker dropdown at the top of Ramu's sidebar list (\`apps/web/src/ramu/RamuList.tsx\`, the \`<Menu standard ...>\` passed as \`title\` to \`SectionList\`, shown when more than one host is reachable) with a list grouped by host, the way the threads sidebar already shows every host.

Desired layout when 2+ hosts are connected:
\`\`\`
<Host A name> (this host first)
  Main chat
  topics / folders / Channels of host A
  New topic
<Host B name>
  Main chat
  topics of host B
\`\`\`
With one host, keep today's list unchanged (no host heading).

Why grouped, not merged: each host's main chat and topics live on that host and its chat agent works on that host's files, so they stay separate conversations.

Notes:
- Pull the latest origin/main first (the local main was well behind).
- Today the list reads the selected host only: \`useHost()\`, \`useRamuChat\`, the topics query from App.tsx (\`ramuTopics\` passed as \`topics\`), \`useTopicFolders(host.id)\`, \`useChannelKinds(host.id)\`. Each group needs those per host. Use the per-host query keys (\`ipcQueryKeyOn(hostId, ...)\`, \`queryInvokerFor(hostId)\`), and see how the threads sidebar and \`useNeedsYouModel({ everyHost: true })\` / \`topicNeedsYou(model, hostId)\` already handle several hosts.
- Clicking a row on another host switches to that host and opens that chat, as the dropdown does now (\`useHostSelection().select(hostId, { kind: 'ramu' })\`, then \`selectTopic(hostId, topicId)\`). The selected row highlights only on the host on screen.
- Each host group can collapse. Remember the collapsed state per host, and start hosts other than the one on screen collapsed when they have nothing that needs the person. A collapsed heading still shows the red needs-you dot.
- Drag-and-drop, the topic menus, New topic and write access (\`useHostWriteAccess\`) must act on that group's own host. If that's awkward to do safely, allow drag only within the host on screen and say so.
- Offline or unreachable hosts: leave them out, or show a dimmed heading. Either is fine, but no errors.
- A separate thread is fixing the clipped host-picker styling in the same file. If its branch lands first, rebase; this change removes that picker anyway.
- Keep the mobile app out of scope unless it shares this component.

Done when: with two connected hosts, the Ramu sidebar shows both hosts' Main chat and topics grouped under host headings; clicking another host's chat opens it; needs-you dots show per host; with one host, nothing changes. Check it visually in a dev build or the app (light and dark), add or adjust focused tests for the grouping logic, run web typecheck, lint and tests. Commit on a branch; do not open a PR unless asked.

This is the part "Ramu sidebar: list every host's chats grouped by host" of one request across projects: "Ramu sidebar: list every host's chats grouped by host". Push your branch, run the project's checks and open a pull request when it is done.`,
}

export const splitCardLayout = {
  title: 'Tidy the thread start card (SplitCard) layout',
  brief: `Fix the layout of the card Ramu's chat shows when it proposes threads to start (\`apps/web/src/ramu/SplitCard.tsx\` on origin/main; pull the latest origin/main first, local main is behind). Here is what the person saw for a single proposed thread that matched a running one:

\`\`\`
[icon] Ramu sidebar: list every host's chats grouped by host              Not started
 │ Ramu sidebar: list every host's chats grouped by host              Not started │
 │ ramu                                                                   │
 │ (!) A running thread already does this: Fix clipped ...   [Reply] [Start anyway] │
 │ [Edit]                                                                 │
 Choose Reply or Start anyway first.                                [Start all] (disabled)
\`\`\`

Problems to fix:
1. With a single part, the title and "Not started" appear twice (card header and the inner part box). A one-part card should show the thread once: no nested box, or no duplicate header.
2. "Start all" makes no sense for one thread. Say "Start", or let Reply / Start anyway be the final action itself, so the person doesn't have to click twice (choose, then Start all).
3. Reply and Start anyway are styled as large warning-colored text links that don't look like buttons, and they don't match the Edit button's style. Use the app's normal small button variants (for example Reply as the primary action, Start anyway as ghost/secondary), with the warning line as plain text beside its icon.
4. Edit sits alone on its own row, unaligned with the other actions. Put it in the same action row, or in the part's header.
5. Long warning text should wrap or truncate without pushing the buttons off. Check a narrow chat column.

Keep the multi-part card (several threads with dependencies) working and readable. Its header, the per-part rows and "Start all" stay where several parts exist. Follow the app's existing design tokens and components (\`@/components/ui/button\`, text-caption, etc.).

Check it visually: one part without a match, one part matching a running thread, and several parts. Use both light and dark themes and a narrow width, via a dev build, the running app or a storybook/test render if one exists. Add or adjust focused tests if the component has them, then run web typecheck, lint and tests. Commit on a branch; do not open a PR unless asked.`,
}

/** Started while the start card layout fix ran, and held against it. */
export const stopFalseMatches = {
  title: "Stop false 'a running thread already does this' matches",
  brief: `Bug: starting a thread in Ramu's chat is often held as "A running thread already does this: <X>" when the work is unrelated. Today, with "Fix clipped host picker in Ramu sidebar" running, these all matched a running thread:
- "Ramu sidebar: list every host's chats grouped by host" (debatable)
- "Tidy the thread start card (SplitCard) layout", your own thread (clearly wrong)
- "Stop false 'a running thread already does this' matches", which matched your thread (clearly wrong)

Where: \`apps/server/src/background/workSplits.ts\` \`matching(projectId, prompt)\` (around line 331) does \`briefsMatch(prompt, brief) || briefsMatch(prompt, task.title)\`. \`briefsMatch\` in \`packages/shared/src/workCards.ts\` (around line 662) returns true when 60% of the smaller word set (words of 3+ letters minus a few stop words) is in the larger one.

Likely causes (verify with tests):
1. Comparing a long new prompt with a running thread's short title: a 6-word title is almost always mostly contained in a long prompt about the same area.
2. Boilerplate words shared by most briefs (pull, origin, main, commit, branch, typecheck, lint, tests, visually, light, dark, theme, project name) inflate overlap.

Fix it so that the same request reworded still matches, but distinct work in the same project or area doesn't:
- Compare title with title and prompt with brief, never a long prompt with a short title.
- Use a symmetric measure (Jaccard, or containment required in both directions).
- Ignore words common to most briefs, or weight rare words more.
- Require a minimum count of shared meaningful words.

Add regression tests with the real cases above in the \`briefsMatch\` tests (packages/shared/test) and \`apps/server/test/workSplits.test.ts\`. Also check the mobile mirror (\`apps/mobile/src/runtime/ramuMentions.ts\`) and keep \`docs/contributing/thread-lifecycle.md\` accurate.

Also check why a held card sometimes doesn't render in the chat: the person never saw the card for the third request above. Fix that if it's in the card code you're already touching; otherwise report what you found.

Run typecheck, lint and tests for the touched packages. Don't open a PR unless asked.`,
}

/** The host-picker fix asked for again in other words, as Ramu's chat would when the person repeats the request. */
export const hostPickerAgain = {
  title: 'Ramu sidebar host picker is clipped',
  brief: `The host picker at the top of the Ramu sidebar list (\`apps/web/src/ramu/RamuList.tsx\`) is clipped on the left: its hover box has square corners and its text touches the box's edge. \`SectionList\` wraps the title in an h2 with \`truncate\`, which hides the trigger's negative margin. Make the picker unclipped with rounded hover corners on both sides, line its text up with the rows below, use the section heading font size, and show no background at rest. Long host names keep truncating. Check it in light and dark themes with two connected hosts.`,
}
