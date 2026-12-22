import { createCn } from 'cn/config'

/** The theme's own font sizes: every `--text-*` in ui.css. `classMerge.test.ts` fails when the two differ. */
const THEME_TEXT_SIZES = ['micro', 'caption', 'badge', 'control', 'body', 'chat', 'large', 'heading', 'hero']

/**
 * What `import { cn } from 'cn'` resolves to in this app (the alias is in the desktop's Vite config, vitest.config.ts and
 * tsconfig.json). The package knows only Tailwind's own size names and takes `text-caption` for a colour, so a size and a
 * colour together would lose one of them. The theme's sizes set no line height, unlike Tailwind's, so they are a group
 * of their own that replaces another size and leaves `leading-*` alone.
 */
export const cn = createCn<'theme-text-size'>({
  extend: {
    classGroups: { 'theme-text-size': [{ text: THEME_TEXT_SIZES }] },
    conflictingClassGroups: { 'theme-text-size': ['font-size'], 'font-size': ['theme-text-size'] },
    conflictingClassGroupModifiers: { 'theme-text-size': ['leading'] },
  },
})
