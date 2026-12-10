/**
 * Every provider decides whether to use a skill on its own from the description alone, so a description that only says
 * what the skill does ("Reviews a change for security problems") is rarely matched to a task; one that names the
 * requests or situations that call for it is.
 */
export const SKILL_TRIGGER_RULE =
  'Write the description as the trigger agents match a task against: start with "Use when" and name the requests or situations that call for it (such as "Use when cutting a release or publishing the phone apps."), not what the skill does.'

/** Whether a skill's description says when to use it, the text providers match a task against. */
export function hasSkillTrigger(description: string): boolean {
  return (
    /^\s*(?:use|run|invoke|apply|load|read)\b[^.]*?\b(?:when|whenever|if|before|after|for|on)\b/i.test(description) ||
    /^\s*(?:when|whenever|if|before|after)\b/i.test(description) ||
    /\b(?:use (?:it |this )?(?:when|whenever|if)|trigger(?:s|ed)? (?:by|on|when))\b/i.test(description)
  )
}
